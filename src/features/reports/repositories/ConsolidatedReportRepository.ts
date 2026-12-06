import { TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { SqlBindValue, SQLiteConnection } from '@database/types';
import {
  buildConsolidatedOwnerReport,
  validateReportDateRange,
  type ConsolidatedBusinessMetricInput,
  type ConsolidatedOwnerReportResult,
  type ReportBusinessStatus,
  type ReportDateRange,
} from '../domain/reportPolicy';

export interface ConsolidatedReportQueryOptions {
  readonly selectedBusinessIds?: readonly string[];
}

export interface ConsolidatedReportRepository {
  getConsolidatedOwnerReport(
    ownerId: string,
    dateRange: ReportDateRange,
    options?: ConsolidatedReportQueryOptions
  ): Promise<ConsolidatedOwnerReportResult>;
}

interface OwnerHeaderSqlRow {
  readonly id: string;
  readonly display_name: string;
}

interface OwnedBusinessSqlRow {
  readonly id: string;
  readonly owner_id: string;
  readonly name: string;
  readonly status: ReportBusinessStatus;
  readonly currency_code: string;
}

interface IncomeByBusinessSqlRow {
  readonly business_id: string;
  readonly active_income_paise: number | null;
}

interface ExpenseByBusinessSqlRow {
  readonly business_id: string;
  readonly non_salary_paise: number | null;
  readonly paid_salary_paise: number | null;
}

interface CashBalanceByBusinessSqlRow {
  readonly business_id: string;
  readonly ending_cash_paise: number | null;
}

interface PayableSalariesByBusinessSqlRow {
  readonly business_id: string;
  readonly payable_paise: number | null;
}

interface PayrollNetByBusinessSqlRow {
  readonly business_id: string;
  readonly payroll_net_payable_paise: number | null;
}

interface AdvanceOutstandingByBusinessSqlRow {
  readonly business_id: string;
  readonly open_advance_outstanding_paise: number | null;
}

function buildInPlaceholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function validateOwnerId(rawOwnerId: string): string {
  if (typeof rawOwnerId !== 'string' || rawOwnerId.trim().length === 0) {
    throw new ValidationError('ownerId is required for consolidated reports.');
  }
  return rawOwnerId.trim();
}

/**
 * Strictly read-only (`SELECT` only) SQLite repository implementing `SCR-23`
 * Owner Consolidated Reports (`W4-F11-T04`).
 *
 * Enforces fail-closed `owner_id` isolation, supports `ACTIVE` and `ARCHIVED`
 * businesses (`OD-001`), rejects foreign-owner `selectedBusinessIds` with
 * `TenantIsolationError`, executes batched `GROUP BY business_id` queries
 * without N+1 loops, and delegates strict `OD-010` per-currency aggregation
 * to `buildConsolidatedOwnerReport()`.
 */
export class SQLiteConsolidatedReportRepository implements ConsolidatedReportRepository {
  constructor(private readonly db: SQLiteConnection) {}

  async getConsolidatedOwnerReport(
    rawOwnerId: string,
    rawRange: ReportDateRange,
    options?: ConsolidatedReportQueryOptions
  ): Promise<ConsolidatedOwnerReportResult> {
    const ownerId = validateOwnerId(rawOwnerId);
    const dateRange = validateReportDateRange({
      preset: rawRange.preset,
      startDate: rawRange.startDate,
      endDate: rawRange.endDate,
      periodMonth: rawRange.periodMonth,
    });

    const [ownerRow, ownedBusinesses] = await Promise.all([
      this.db.getFirstAsync<OwnerHeaderSqlRow>(
        `SELECT id, display_name
         FROM owners
         WHERE id = ?;`,
        [ownerId]
      ),
      this.db.getAllAsync<OwnedBusinessSqlRow>(
        `SELECT id, owner_id, name, status, currency_code
         FROM businesses
         WHERE owner_id = ?
           AND status IN ('ACTIVE', 'ARCHIVED')
         ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, name ASC, id ASC;`,
        [ownerId]
      ),
    ]);

    if (!ownerRow) {
      throw new TenantIsolationError(
        `Owner ${ownerId} not found for consolidated report access.`
      );
    }

    const ownedMap = new Map<string, OwnedBusinessSqlRow>();
    for (const biz of ownedBusinesses) {
      ownedMap.set(biz.id, biz);
    }

    let selectedBusinesses: OwnedBusinessSqlRow[];
    let normalizedSelectedIds: string[] | undefined;

    if (options?.selectedBusinessIds !== undefined) {
      const seen = new Set<string>();
      selectedBusinesses = [];
      normalizedSelectedIds = [];

      for (const rawSelectedId of options.selectedBusinessIds) {
        const selectedId = typeof rawSelectedId === 'string' ? rawSelectedId.trim() : '';
        if (selectedId.length === 0 || !ownedMap.has(selectedId)) {
          throw new TenantIsolationError(
            `Selected business ${rawSelectedId} does not belong to owner ${ownerId}.`
          );
        }
        if (!seen.has(selectedId)) {
          seen.add(selectedId);
          normalizedSelectedIds.push(selectedId);
          selectedBusinesses.push(ownedMap.get(selectedId)!);
        }
      }
    } else {
      selectedBusinesses = ownedBusinesses;
    }

    if (selectedBusinesses.length === 0) {
      return buildConsolidatedOwnerReport({
        ownerId: ownerRow.id,
        ownerName: ownerRow.display_name,
        dateRange,
        businesses: [],
        selectedBusinessIds: normalizedSelectedIds,
      });
    }

    const businessIds = selectedBusinesses.map((b) => b.id);
    const inClause = buildInPlaceholders(businessIds.length);
    const { startDate, endDate } = dateRange;

    const rangeParams: SqlBindValue[] = [ownerId, ...businessIds, startDate, endDate];
    const asOfEndParams: SqlBindValue[] = [ownerId, ...businessIds, endDate];

    const [
      incomeRows,
      expenseRows,
      cashBalanceRows,
      payableSalaryRows,
      payrollNetRows,
      advanceOutstandingRows,
    ] = await Promise.all([
      this.db.getAllAsync<IncomeByBusinessSqlRow>(
        `SELECT business_id,
                COALESCE(SUM(amount_paise), 0) AS active_income_paise
         FROM income_transactions
         WHERE owner_id = ?
           AND business_id IN (${inClause})
           AND status = 'ACTIVE'
           AND transaction_date >= ?
           AND transaction_date <= ?
         GROUP BY business_id;`,
        rangeParams
      ),
      this.db.getAllAsync<ExpenseByBusinessSqlRow>(
        `SELECT business_id,
                COALESCE(SUM(CASE WHEN salary_payment_id IS NULL THEN amount_paise ELSE 0 END), 0) AS non_salary_paise,
                COALESCE(SUM(CASE WHEN salary_payment_id IS NOT NULL THEN amount_paise ELSE 0 END), 0) AS paid_salary_paise
         FROM expense_transactions
         WHERE owner_id = ?
           AND business_id IN (${inClause})
           AND status = 'ACTIVE'
           AND transaction_date >= ?
           AND transaction_date <= ?
         GROUP BY business_id;`,
        rangeParams
      ),
      this.db.getAllAsync<CashBalanceByBusinessSqlRow>(
        `SELECT business_id,
                COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount_paise ELSE -amount_paise END), 0) AS ending_cash_paise
         FROM payment_records
         WHERE owner_id = ?
           AND business_id IN (${inClause})
           AND payment_method = 'CASH'
           AND status = 'POSTED'
           AND transaction_date <= ?
         GROUP BY business_id;`,
        asOfEndParams
      ),
      this.db.getAllAsync<PayableSalariesByBusinessSqlRow>(
        `SELECT pi.business_id AS business_id,
                COALESCE(SUM(MAX(pi.net_payable_paise - pi.paid_paise, 0)), 0) AS payable_paise
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pp.owner_id = ?
           AND pi.business_id IN (${inClause})
           AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID')
           AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID')
           AND pp.period_end_date <= ?
         GROUP BY pi.business_id;`,
        asOfEndParams
      ),
      this.db.getAllAsync<PayrollNetByBusinessSqlRow>(
        `SELECT pi.business_id AS business_id,
                COALESCE(SUM(pi.net_payable_paise), 0) AS payroll_net_payable_paise
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pp.owner_id = ?
           AND pi.business_id IN (${inClause})
           AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
           AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
           AND pp.period_start_date <= ?
           AND pp.period_end_date >= ?
         GROUP BY pi.business_id;`,
        [ownerId, ...businessIds, endDate, startDate]
      ),
      this.db.getAllAsync<AdvanceOutstandingByBusinessSqlRow>(
        `SELECT sa.business_id AS business_id,
                COALESCE(SUM(sa.outstanding_paise), 0) AS open_advance_outstanding_paise
         FROM salary_advances sa
         INNER JOIN businesses b
           ON b.id = sa.business_id AND b.owner_id = ?
         WHERE sa.business_id IN (${inClause})
           AND sa.status IN ('CREATED', 'PARTIALLY_REPAID')
           AND sa.outstanding_paise > 0
           AND sa.issue_date <= ?
         GROUP BY sa.business_id;`,
        asOfEndParams
      ),
    ]);

    const incomeByBiz = new Map<string, number>();
    for (const row of incomeRows) {
      incomeByBiz.set(row.business_id, Number(row.active_income_paise ?? 0));
    }

    const expenseByBiz = new Map<string, { nonSalary: number; paidSalary: number }>();
    for (const row of expenseRows) {
      expenseByBiz.set(row.business_id, {
        nonSalary: Number(row.non_salary_paise ?? 0),
        paidSalary: Number(row.paid_salary_paise ?? 0),
      });
    }

    const cashByBiz = new Map<string, number>();
    for (const row of cashBalanceRows) {
      cashByBiz.set(row.business_id, Number(row.ending_cash_paise ?? 0));
    }

    const payableByBiz = new Map<string, number>();
    for (const row of payableSalaryRows) {
      payableByBiz.set(row.business_id, Number(row.payable_paise ?? 0));
    }

    const payrollNetByBiz = new Map<string, number>();
    for (const row of payrollNetRows) {
      payrollNetByBiz.set(row.business_id, Number(row.payroll_net_payable_paise ?? 0));
    }

    const advanceByBiz = new Map<string, number>();
    for (const row of advanceOutstandingRows) {
      advanceByBiz.set(row.business_id, Number(row.open_advance_outstanding_paise ?? 0));
    }

    const metricInputs: ConsolidatedBusinessMetricInput[] = selectedBusinesses.map((biz) => {
      const expense = expenseByBiz.get(biz.id);
      return {
        ownerId: biz.owner_id,
        businessId: biz.id,
        businessName: biz.name,
        businessStatus: biz.status,
        currencyCode: biz.currency_code,
        activeIncomePaise: incomeByBiz.get(biz.id) ?? 0,
        nonSalaryExpensePaise: expense?.nonSalary ?? 0,
        paidSalaryExpensePaise: expense?.paidSalary ?? 0,
        endingCashBalancePaise: cashByBiz.get(biz.id) ?? 0,
        payableSalariesPaise: payableByBiz.get(biz.id) ?? 0,
        payrollNetPayablePaise: payrollNetByBiz.get(biz.id) ?? 0,
        openAdvanceOutstandingPaise: advanceByBiz.get(biz.id) ?? 0,
      };
    });

    return buildConsolidatedOwnerReport({
      ownerId: ownerRow.id,
      ownerName: ownerRow.display_name,
      dateRange,
      businesses: metricInputs,
      selectedBusinessIds: normalizedSelectedIds,
    });
  }
}
