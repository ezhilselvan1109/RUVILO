import {
  parseBusinessDate,
  todayLocalBusinessDate,
  type BusinessDate,
} from '@core/domain/BusinessDate';
import type { PaymentMethod } from '@core/domain/PaymentMethod';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { SQLiteConnection } from '@database/types';
import type { AttendanceStatus } from '@features/attendance/domain/attendancePolicy';
import {
  getCashAdjustmentTypeLabel,
  type CashAdjustmentType,
  type CashDirection,
  type PaymentRecordSourceType,
  type PeriodPaymentAggregateRow,
} from '@features/cash/domain/cashPolicy';
import {
  computeDashboardSnapshot,
  DEFAULT_DASHBOARD_RECENT_LIMIT,
  MAX_DASHBOARD_RECENT_LIMIT,
  type DashboardActivityType,
  type DashboardRecentActivityInput,
  type DashboardSnapshot,
  type DashboardTodayAttendanceInput,
} from '../domain/dashboardPolicy';

export interface GetDashboardSnapshotOptions {
  readonly referenceToday?: BusinessDate;
  readonly recentLimit?: number;
}

export interface DashboardSnapshotQueryResult extends DashboardSnapshot {
  readonly isArchivedBusiness: boolean;
}

export interface DashboardSummaryQueryRepository {
  getDashboardSnapshot(
    scope: TenantScope,
    options?: GetDashboardSnapshotOptions
  ): Promise<DashboardSnapshotQueryResult>;
}

interface BusinessScopeRow {
  readonly id: string;
  readonly status: 'ACTIVE' | 'ARCHIVED';
}

interface CountRow {
  readonly cnt: number | null;
}

interface TodayAttendanceSqlRow {
  readonly status: AttendanceStatus;
  readonly is_paid: number;
}

interface CumulativeChannelSqlRow {
  readonly payment_method: PaymentMethod;
  readonly net_paise: number | null;
}

interface PeriodPaymentAggSqlRow {
  readonly payment_method: PaymentMethod;
  readonly direction: CashDirection;
  readonly source_type: PaymentRecordSourceType;
  readonly total_paise: number | null;
}

interface IncomeTodayMonthSqlRow {
  readonly today_paise: number | null;
  readonly month_paise: number | null;
}

interface ExpenseTodayMonthSqlRow {
  readonly today_non_salary_paise: number | null;
  readonly today_paid_salary_paise: number | null;
  readonly month_non_salary_paise: number | null;
  readonly month_paid_salary_paise: number | null;
}

interface PayableSalariesSqlRow {
  readonly payable_paise: number | null;
}

interface OpenAdvanceAggSqlRow {
  readonly open_count: number | null;
  readonly total_outstanding_paise: number | null;
}

interface RecentActivitySqlRow {
  readonly id: string;
  readonly activity_type: DashboardActivityType;
  readonly direction: CashDirection;
  readonly raw_title: string | null;
  readonly adjustment_type: CashAdjustmentType | null;
  readonly subtitle: string | null;
  readonly payment_method: PaymentMethod;
  readonly amount_paise: number;
  readonly transaction_date: BusinessDate;
  readonly created_at_utc: string;
  readonly status: DashboardRecentActivityInput['status'];
}

function mapPeriodPaymentAggregates(
  rows: readonly PeriodPaymentAggSqlRow[]
): PeriodPaymentAggregateRow[] {
  return rows.map((row) => ({
    paymentMethod: row.payment_method,
    direction: row.direction,
    sourceType: row.source_type,
    totalPaise: Number(row.total_paise ?? 0),
  }));
}

function mapRecentActivityTitle(row: RecentActivitySqlRow): string {
  if (row.activity_type === 'CASH_ADJUSTMENT' && row.adjustment_type) {
    return getCashAdjustmentTypeLabel(row.adjustment_type);
  }
  const trimmed = row.raw_title?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : row.activity_type;
}

/**
 * SQLite read-only repository powering `W4-F2` Full Dashboard Metrics (`SCR-07`).
 * Enforces strict `(owner_id, business_id)` tenant isolation, supports read-only
 * `ARCHIVED` business inspection (`OD-001`), excludes reversed/deleted/cancelled records,
 * and batches all dashboard aggregations into 10 parallel SQLite queries (`NFR-PERF-001`).
 */
export class SQLiteDashboardSummaryQueryRepository implements DashboardSummaryQueryRepository {
  constructor(private readonly db: SQLiteConnection) {}

  async getDashboardSnapshot(
    rawScope: TenantScope,
    options?: GetDashboardSnapshotOptions
  ): Promise<DashboardSnapshotQueryResult> {
    const scope = assertValidTenantScope(rawScope);
    const referenceToday = options?.referenceToday
      ? parseBusinessDate(options.referenceToday)
      : todayLocalBusinessDate();
    const recentLimit = options?.recentLimit ?? DEFAULT_DASHBOARD_RECENT_LIMIT;

    if (!Number.isInteger(recentLimit) || recentLimit <= 0 || recentLimit > MAX_DASHBOARD_RECENT_LIMIT) {
      throw new ValidationError(
        `Dashboard recent activity limit must be an integer between 1 and ${MAX_DASHBOARD_RECENT_LIMIT}.`
      );
    }

    const businessRow = await this.db.getFirstAsync<BusinessScopeRow>(
      `SELECT id, status
       FROM businesses
       WHERE id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    if (!businessRow) {
      throw new TenantIsolationError(
        'Business not found for the active owner (cross-tenant access denied).'
      );
    }

    const monthStartDate = `${referenceToday.slice(0, 7)}-01` as BusinessDate;

    const [
      activeEmpRow,
      todayAttRows,
      cumulativeChannelRows,
      todayPayAggRows,
      monthPayAggRows,
      incomeAggRow,
      expenseAggRow,
      payableRow,
      advanceAggRow,
      recentRows,
    ] = await Promise.all([
      // 1. Active roster + anyone with attendance already marked on referenceToday
      this.db.getFirstAsync<CountRow>(
        `SELECT COUNT(*) AS cnt
         FROM employees e
         WHERE e.business_id = ?
           AND e.owner_id = ?
           AND (
             e.status = 'ACTIVE'
             OR EXISTS (
               SELECT 1
               FROM attendance ax
               WHERE ax.business_id = e.business_id
                 AND ax.employee_id = e.id
                 AND ax.attendance_date = ?
             )
           );`,
        [scope.businessId, scope.ownerId, referenceToday]
      ),

      // 2. Today's marked attendance statuses
      this.db.getAllAsync<TodayAttendanceSqlRow>(
        `SELECT a.status, a.is_paid
         FROM attendance a
         INNER JOIN employees e
           ON e.id = a.employee_id AND e.business_id = a.business_id
         WHERE a.business_id = ?
           AND e.owner_id = ?
           AND a.attendance_date = ?;`,
        [scope.businessId, scope.ownerId, referenceToday]
      ),

      // 3. Cumulative closing channel net balances (all POSTED movements <= referenceToday)
      this.db.getAllAsync<CumulativeChannelSqlRow>(
        `SELECT payment_method,
                COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount_paise ELSE -amount_paise END), 0) AS net_paise
         FROM payment_records
         WHERE business_id = ?
           AND owner_id = ?
           AND status = 'POSTED'
           AND transaction_date <= ?
         GROUP BY payment_method;`,
        [scope.businessId, scope.ownerId, referenceToday]
      ),

      // 4. Today's posted payment_records breakdown by method, direction, source_type
      this.db.getAllAsync<PeriodPaymentAggSqlRow>(
        `SELECT payment_method,
                direction,
                source_type,
                COALESCE(SUM(amount_paise), 0) AS total_paise
         FROM payment_records
         WHERE business_id = ?
           AND owner_id = ?
           AND status = 'POSTED'
           AND transaction_date = ?
         GROUP BY payment_method, direction, source_type;`,
        [scope.businessId, scope.ownerId, referenceToday]
      ),

      // 5. Current calendar month posted payment_records breakdown [monthStartDate, referenceToday]
      this.db.getAllAsync<PeriodPaymentAggSqlRow>(
        `SELECT payment_method,
                direction,
                source_type,
                COALESCE(SUM(amount_paise), 0) AS total_paise
         FROM payment_records
         WHERE business_id = ?
           AND owner_id = ?
           AND status = 'POSTED'
           AND transaction_date >= ?
           AND transaction_date <= ?
         GROUP BY payment_method, direction, source_type;`,
        [scope.businessId, scope.ownerId, monthStartDate, referenceToday]
      ),

      // 6. Active income totals for Today and Current Month (`FIN-REC-001`)
      this.db.getFirstAsync<IncomeTodayMonthSqlRow>(
        `SELECT
           COALESCE(SUM(CASE WHEN transaction_date = ? THEN amount_paise ELSE 0 END), 0) AS today_paise,
           COALESCE(SUM(amount_paise), 0) AS month_paise
         FROM income_transactions
         WHERE business_id = ?
           AND owner_id = ?
           AND status = 'ACTIVE'
           AND transaction_date >= ?
           AND transaction_date <= ?;`,
        [referenceToday, scope.businessId, scope.ownerId, monthStartDate, referenceToday]
      ),

      // 7. Active non-salary OpEx and paid salary expense totals for Today and Current Month (`FIN-REC-001`)
      this.db.getFirstAsync<ExpenseTodayMonthSqlRow>(
        `SELECT
           COALESCE(SUM(CASE WHEN transaction_date = ? AND salary_payment_id IS NULL THEN amount_paise ELSE 0 END), 0) AS today_non_salary_paise,
           COALESCE(SUM(CASE WHEN transaction_date = ? AND salary_payment_id IS NOT NULL THEN amount_paise ELSE 0 END), 0) AS today_paid_salary_paise,
           COALESCE(SUM(CASE WHEN salary_payment_id IS NULL THEN amount_paise ELSE 0 END), 0) AS month_non_salary_paise,
           COALESCE(SUM(CASE WHEN salary_payment_id IS NOT NULL THEN amount_paise ELSE 0 END), 0) AS month_paid_salary_paise
         FROM expense_transactions
         WHERE business_id = ?
           AND owner_id = ?
           AND status = 'ACTIVE'
           AND transaction_date >= ?
           AND transaction_date <= ?;`,
        [
          referenceToday,
          referenceToday,
          scope.businessId,
          scope.ownerId,
          monthStartDate,
          referenceToday,
        ]
      ),

      // 8. Unpaid finalized payroll obligations (`Payable Salaries` up to referenceToday)
      this.db.getFirstAsync<PayableSalariesSqlRow>(
        `SELECT COALESCE(SUM(MAX(pi.net_payable_paise - pi.paid_paise, 0)), 0) AS payable_paise
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pi.business_id = ?
           AND pp.owner_id = ?
           AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID')
           AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID')
           AND pp.period_end_date <= ?;`,
        [scope.businessId, scope.ownerId, referenceToday]
      ),

      // 9. Open advances summary (`CREATED` / `PARTIALLY_REPAID` with outstanding > 0)
      this.db.getFirstAsync<OpenAdvanceAggSqlRow>(
        `SELECT
           COUNT(*) AS open_count,
           COALESCE(SUM(sa.outstanding_paise), 0) AS total_outstanding_paise
         FROM salary_advances sa
         INNER JOIN businesses b
           ON b.id = sa.business_id AND b.owner_id = ?
         WHERE sa.business_id = ?
           AND sa.status IN ('CREATED', 'PARTIALLY_REPAID')
           AND sa.outstanding_paise > 0;`,
        [scope.ownerId, scope.businessId]
      ),

      // 10. Top-K recent active business activities across 6 transaction types (bounded per arm)
      this.db.getAllAsync<RecentActivitySqlRow>(
        `SELECT *
         FROM (
           SELECT * FROM (
             SELECT
               it.id AS id,
               'INCOME' AS activity_type,
               'INFLOW' AS direction,
               ic.name AS raw_title,
               NULL AS adjustment_type,
               COALESCE(NULLIF(TRIM(it.description), ''), NULLIF(TRIM(it.reference_no), '')) AS subtitle,
               it.payment_method AS payment_method,
               it.amount_paise AS amount_paise,
               it.transaction_date AS transaction_date,
               it.created_at_utc AS created_at_utc,
               it.status AS status
             FROM income_transactions it
             INNER JOIN income_categories ic
               ON ic.id = it.category_id AND ic.business_id = it.business_id
             WHERE it.business_id = ?
               AND it.owner_id = ?
               AND it.status = 'ACTIVE'
               AND it.transaction_date <= ?
             ORDER BY it.transaction_date DESC, it.created_at_utc DESC, it.id DESC
             LIMIT ?
           )
           UNION ALL
           SELECT * FROM (
             SELECT
               et.id AS id,
               CASE WHEN et.salary_payment_id IS NULL THEN 'EXPENSE' ELSE 'SALARY_PAYMENT' END AS activity_type,
               'OUTFLOW' AS direction,
               CASE WHEN et.salary_payment_id IS NULL THEN ec.name ELSE COALESCE(emp.full_name, ec.name) END AS raw_title,
               NULL AS adjustment_type,
               CASE
                 WHEN et.salary_payment_id IS NULL
                   THEN COALESCE(NULLIF(TRIM(et.vendor_name), ''), NULLIF(TRIM(et.description), ''))
                 ELSE COALESCE(NULLIF(TRIM(et.description), ''), 'Salary Payment')
               END AS subtitle,
               et.payment_method AS payment_method,
               et.amount_paise AS amount_paise,
               et.transaction_date AS transaction_date,
               et.created_at_utc AS created_at_utc,
               et.status AS status
             FROM expense_transactions et
             INNER JOIN expense_categories ec
               ON ec.id = et.category_id AND ec.business_id = et.business_id
             LEFT JOIN salary_payments sp
               ON sp.id = et.salary_payment_id AND sp.business_id = et.business_id
             LEFT JOIN employees emp
               ON emp.id = sp.employee_id AND emp.business_id = sp.business_id
             WHERE et.business_id = ?
               AND et.owner_id = ?
               AND et.status = 'ACTIVE'
               AND et.transaction_date <= ?
             ORDER BY et.transaction_date DESC, et.created_at_utc DESC, et.id DESC
             LIMIT ?
           )
           UNION ALL
           SELECT * FROM (
             SELECT
               ca.id AS id,
               'CASH_ADJUSTMENT' AS activity_type,
               ca.direction AS direction,
               ca.adjustment_type AS raw_title,
               ca.adjustment_type AS adjustment_type,
               NULLIF(TRIM(COALESCE(ca.notes, '')), '') AS subtitle,
               ca.payment_method AS payment_method,
               ca.amount_paise AS amount_paise,
               ca.adjustment_date AS transaction_date,
               ca.created_at_utc AS created_at_utc,
               ca.status AS status
             FROM cash_adjustments ca
             WHERE ca.business_id = ?
               AND ca.owner_id = ?
               AND ca.status = 'ACTIVE'
               AND ca.adjustment_date <= ?
             ORDER BY ca.adjustment_date DESC, ca.created_at_utc DESC, ca.id DESC
             LIMIT ?
           )
           UNION ALL
           SELECT * FROM (
             SELECT
               sa.id AS id,
               'SALARY_ADVANCE' AS activity_type,
               'OUTFLOW' AS direction,
               e.full_name AS raw_title,
               NULL AS adjustment_type,
               COALESCE(NULLIF(TRIM(sa.notes), ''), 'Salary Advance') AS subtitle,
               sa.payment_method AS payment_method,
               sa.advance_amount_paise AS amount_paise,
               sa.issue_date AS transaction_date,
               sa.created_at_utc AS created_at_utc,
               CASE
                 WHEN sa.status IN ('CREATED', 'PARTIALLY_REPAID', 'FULLY_REPAID') THEN 'ACTIVE'
                 ELSE sa.status
               END AS status
             FROM salary_advances sa
             INNER JOIN employees e
               ON e.id = sa.employee_id AND e.business_id = sa.business_id
             WHERE sa.business_id = ?
               AND e.owner_id = ?
               AND sa.status IN ('CREATED', 'PARTIALLY_REPAID', 'FULLY_REPAID')
               AND sa.issue_date <= ?
             ORDER BY sa.issue_date DESC, sa.created_at_utc DESC, sa.id DESC
             LIMIT ?
           )
           UNION ALL
           SELECT * FROM (
             SELECT
               ar.id AS id,
               'ADVANCE_REPAYMENT' AS activity_type,
               'INFLOW' AS direction,
               e.full_name AS raw_title,
               NULL AS adjustment_type,
               COALESCE(NULLIF(TRIM(ar.notes), ''), 'Advance Repayment') AS subtitle,
               ar.payment_method AS payment_method,
               ar.amount_paise AS amount_paise,
               ar.repayment_date AS transaction_date,
               ar.created_at_utc AS created_at_utc,
               ar.status AS status
             FROM advance_repayments ar
             INNER JOIN salary_advances sa
               ON sa.id = ar.salary_advance_id AND sa.business_id = ar.business_id
             INNER JOIN employees e
               ON e.id = sa.employee_id AND e.business_id = sa.business_id
             WHERE ar.business_id = ?
               AND e.owner_id = ?
               AND ar.status = 'APPLIED'
               AND ar.repayment_source = 'MANUAL'
               AND ar.payment_method IS NOT NULL
               AND ar.repayment_date <= ?
             ORDER BY ar.repayment_date DESC, ar.created_at_utc DESC, ar.id DESC
             LIMIT ?
           )
         )
         ORDER BY transaction_date DESC, created_at_utc DESC, id DESC
         LIMIT ?;`,
        [
          scope.businessId,
          scope.ownerId,
          referenceToday,
          recentLimit,
          scope.businessId,
          scope.ownerId,
          referenceToday,
          recentLimit,
          scope.businessId,
          scope.ownerId,
          referenceToday,
          recentLimit,
          scope.businessId,
          scope.ownerId,
          referenceToday,
          recentLimit,
          scope.businessId,
          scope.ownerId,
          referenceToday,
          recentLimit,
          recentLimit,
        ]
      ),
    ]);

    const todayAttendanceRows: DashboardTodayAttendanceInput[] = todayAttRows.map((row) => ({
      status: row.status,
      isPaid: row.is_paid === 1,
    }));

    const cumulativeNetByMethod: Partial<Record<PaymentMethod, number>> = {};
    for (const row of cumulativeChannelRows) {
      cumulativeNetByMethod[row.payment_method] = Number(row.net_paise ?? 0);
    }

    const recentActivities: DashboardRecentActivityInput[] = recentRows.map((row) => ({
      id: row.id,
      activityType: row.activity_type,
      direction: row.direction,
      title: mapRecentActivityTitle(row),
      subtitle: row.subtitle,
      paymentMethod: row.payment_method,
      amountPaise: Number(row.amount_paise),
      transactionDate: row.transaction_date,
      createdAtUtc: row.created_at_utc,
      status: row.status,
    }));

    const snapshot = computeDashboardSnapshot({
      referenceToday,
      activeEmployeeCount: Number(activeEmpRow?.cnt ?? 0),
      todayAttendanceRows,
      cumulativeNetByMethod,
      todayTotals: {
        paymentAggregates: mapPeriodPaymentAggregates(todayPayAggRows),
        activeIncomePaise: Number(incomeAggRow?.today_paise ?? 0),
        nonSalaryExpensePaise: Number(expenseAggRow?.today_non_salary_paise ?? 0),
        paidSalaryExpensePaise: Number(expenseAggRow?.today_paid_salary_paise ?? 0),
      },
      monthTotals: {
        paymentAggregates: mapPeriodPaymentAggregates(monthPayAggRows),
        activeIncomePaise: Number(incomeAggRow?.month_paise ?? 0),
        nonSalaryExpensePaise: Number(expenseAggRow?.month_non_salary_paise ?? 0),
        paidSalaryExpensePaise: Number(expenseAggRow?.month_paid_salary_paise ?? 0),
      },
      payableSalariesPaise: Number(payableRow?.payable_paise ?? 0),
      openAdvanceCount: Number(advanceAggRow?.open_count ?? 0),
      openAdvanceOutstandingPaise: Number(advanceAggRow?.total_outstanding_paise ?? 0),
      recentActivities,
      recentLimit,
    });

    return {
      ...snapshot,
      isArchivedBusiness: businessRow.status === 'ARCHIVED',
    };
  }
}
