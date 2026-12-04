import type { BusinessDate, PeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SqlBindValue, SQLiteConnection } from '@database/types';
import {
  assertAdvanceBalanceInvariant,
  assertAdvanceCanCancel,
  assertManualRepaymentCanReverse,
  computeRecomputedAdvanceFromAppliedSum,
  computeUpdatedAdvanceAfterRepayment,
  toAdvancePeriodMonth,
  type AdvancePaymentMethod,
  type AdvanceRepaymentRecord,
  type AdvanceStatus,
  type BusinessAdvanceSummary,
  type NormalizedCreateAdvanceInput,
  type NormalizedManualRepaymentInput,
  type OpenAdvanceAllocationInput,
  type RepaymentSource,
  type RepaymentStatus,
  type SalaryAdvanceDetailRecord,
  type SalaryAdvanceListItem,
} from '../domain/advancePolicy';

export type AdvanceListStatusFilter = 'OPEN' | 'SETTLED' | 'CANCELLED_OR_REVERSED' | 'ALL';

export interface AdvanceListFilter {
  employeeId?: string;
  statusFilter?: AdvanceListStatusFilter;
}

export interface AdvanceListResult {
  readonly summary: BusinessAdvanceSummary;
  readonly items: SalaryAdvanceListItem[];
  readonly closedPeriodMonths: PeriodMonth[];
}

export interface IssueAdvanceResult {
  readonly detail: SalaryAdvanceDetailRecord;
  readonly resultingPhysicalCashBalancePaise: MoneyPaise;
  readonly causedNegativeCashBalance: boolean;
}

interface AdvanceDbRow {
  id: string;
  business_id: string;
  employee_id: string;
  issue_date: string;
  payment_method: AdvancePaymentMethod;
  advance_amount_paise: number;
  repaid_amount_paise: number;
  outstanding_paise: number;
  status: AdvanceStatus;
  notes: string | null;
  created_at_utc: string;
  updated_at_utc: string;
  employee_name: string;
  employee_code: string;
  employee_status: 'ACTIVE' | 'INACTIVE';
  repayment_count: number;
}

interface RepaymentDbRow {
  id: string;
  business_id: string;
  salary_advance_id: string;
  payroll_item_id: string | null;
  repayment_source: RepaymentSource;
  repayment_date: string;
  payment_method: AdvancePaymentMethod | null;
  amount_paise: number;
  status: RepaymentStatus;
  reversed_at_utc: string | null;
  reversal_reason: string | null;
  reverses_id: string | null;
  notes: string | null;
  created_at_utc: string;
}

export interface AdvanceRepository {
  listAdvances(scope: TenantScope, filter?: AdvanceListFilter): Promise<AdvanceListResult>;
  getAdvanceDetail(scope: TenantScope, advanceId: string): Promise<SalaryAdvanceDetailRecord>;
  getPhysicalCashBalancePaise(scope: TenantScope): Promise<MoneyPaise>;
  createAdvance(
    scope: TenantScope,
    params: {
      advanceId: string;
      paymentRecordId: string;
      input: NormalizedCreateAdvanceInput;
    }
  ): Promise<IssueAdvanceResult>;
  recordManualRepayment(
    scope: TenantScope,
    params: {
      repaymentId: string;
      paymentRecordId: string;
      input: NormalizedManualRepaymentInput;
    }
  ): Promise<SalaryAdvanceDetailRecord>;
  cancelAdvance(
    scope: TenantScope,
    params: {
      advanceId: string;
      reason: string;
    }
  ): Promise<SalaryAdvanceDetailRecord>;
  reverseManualRepayment(
    scope: TenantScope,
    params: {
      repaymentId: string;
      reason: string;
    }
  ): Promise<SalaryAdvanceDetailRecord>;
  listOpenAdvancesForEmployeeInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    employeeId: string
  ): Promise<OpenAdvanceAllocationInput[]>;
  applyPayrollDeductionInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    params: {
      repaymentId: string;
      salaryAdvanceId: string;
      payrollItemId: string;
      repaymentDate: BusinessDate;
      amountPaise: MoneyPaise;
      notes?: string | null;
    }
  ): Promise<AdvanceRepaymentRecord>;
  reversePayrollDeductionInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    params: {
      repaymentId: string;
      reason: string;
    }
  ): Promise<AdvanceRepaymentRecord>;
}

function mapRepaymentRow(row: RepaymentDbRow): AdvanceRepaymentRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    salaryAdvanceId: row.salary_advance_id,
    payrollItemId: row.payroll_item_id,
    repaymentSource: row.repayment_source,
    repaymentDate: row.repayment_date as BusinessDate,
    paymentMethod: row.payment_method,
    amountPaise: toMoneyPaise(row.amount_paise),
    status: row.status,
    reversedAtUtc: row.reversed_at_utc,
    reversalReason: row.reversal_reason,
    reversesId: row.reverses_id,
    notes: row.notes,
    createdAtUtc: row.created_at_utc,
  };
}

function mapAdvanceListRow(
  row: AdvanceDbRow,
  closedMonths: ReadonlySet<PeriodMonth>
): SalaryAdvanceListItem {
  const issueDate = row.issue_date as BusinessDate;
  return {
    id: row.id,
    businessId: row.business_id,
    employeeId: row.employee_id,
    issueDate,
    paymentMethod: row.payment_method,
    advanceAmountPaise: toMoneyPaise(row.advance_amount_paise),
    repaidAmountPaise: toMoneyPaise(row.repaid_amount_paise),
    outstandingPaise: toMoneyPaise(row.outstanding_paise),
    status: row.status,
    notes: row.notes,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
    employeeName: row.employee_name,
    employeeCode: row.employee_code,
    employeeStatus: row.employee_status,
    isClosedMonth: closedMonths.has(toAdvancePeriodMonth(issueDate)),
    repaymentCount: Number(row.repayment_count ?? 0),
  };
}

export class SQLiteAdvanceRepository implements AdvanceRepository {
  constructor(
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly utcNow: () => string = () => new Date().toISOString()
  ) {}

  private async getBusinessStatusInConn(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<'ACTIVE' | 'ARCHIVED'> {
    const biz = await conn.getFirstAsync<{ id: string; status: 'ACTIVE' | 'ARCHIVED' }>(
      'SELECT id, status FROM businesses WHERE id = ? AND owner_id = ?;',
      [scope.businessId, scope.ownerId]
    );
    if (!biz) {
      throw new TenantIsolationError(
        `Business ${scope.businessId} does not belong to owner ${scope.ownerId}.`
      );
    }
    return biz.status;
  }

  private async assertEditableBusiness(conn: SQLiteConnection, scope: TenantScope): Promise<void> {
    const status = await this.getBusinessStatusInConn(conn, scope);
    if (status === 'ARCHIVED') {
      throw new DomainRuleError(
        'Archived business records are read-only (OD-001). Switch to an active business to record or modify salary advances.'
      );
    }
  }

  private async assertPeriodOpen(
    conn: SQLiteConnection,
    scope: TenantScope,
    dateIso: BusinessDate,
    actionLabel: string
  ): Promise<void> {
    const periodMonth = toAdvancePeriodMonth(dateIso);
    const closed = await conn.getFirstAsync<{ status: string }>(
      `SELECT status FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND period_month = ?;`,
      [scope.businessId, scope.ownerId, periodMonth]
    );
    if (closed && closed.status === 'CLOSED') {
      throw new DomainRuleError(
        `Period ${periodMonth} is closed (OD-007). Direct ${actionLabel} is blocked; reopen the period in Month Close (SCR-21) first.`
      );
    }
  }

  private async loadClosedMonthsSet(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<Set<PeriodMonth>> {
    const rows = await conn.getAllAsync<{ period_month: PeriodMonth }>(
      `SELECT period_month FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND status = 'CLOSED';`,
      [scope.businessId, scope.ownerId]
    );
    return new Set(rows.map((r) => r.period_month));
  }

  private async loadPhysicalCashBalanceInConn(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<MoneyPaise> {
    const row = await conn.getFirstAsync<{ net_cash_paise: number | null }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount_paise ELSE -amount_paise END), 0) AS net_cash_paise
       FROM payment_records
       WHERE business_id = ? AND owner_id = ? AND payment_method = 'CASH' AND status = 'POSTED';`,
      [scope.businessId, scope.ownerId]
    );
    return toMoneyPaise(Number(row?.net_cash_paise ?? 0));
  }

  private async loadAdvanceRowInScope(
    conn: SQLiteConnection,
    scope: TenantScope,
    advanceId: string
  ): Promise<AdvanceDbRow> {
    const trimmed = advanceId.trim();
    if (!trimmed) {
      throw new ValidationError('Salary advance ID is required.');
    }
    const row = await conn.getFirstAsync<AdvanceDbRow>(
      `SELECT sa.id, sa.business_id, sa.employee_id, sa.issue_date, sa.payment_method,
              sa.advance_amount_paise, sa.repaid_amount_paise, sa.outstanding_paise,
              sa.status, sa.notes, sa.created_at_utc, sa.updated_at_utc,
              e.full_name AS employee_name, e.employee_code AS employee_code, e.status AS employee_status,
              (SELECT COUNT(*) FROM advance_repayments ar
               WHERE ar.salary_advance_id = sa.id AND ar.business_id = sa.business_id) AS repayment_count
       FROM salary_advances sa
       INNER JOIN businesses b ON b.id = sa.business_id AND b.owner_id = ?
       INNER JOIN employees e ON e.id = sa.employee_id AND e.business_id = sa.business_id
       WHERE sa.id = ? AND sa.business_id = ?;`,
      [scope.ownerId, trimmed, scope.businessId]
    );
    if (!row) {
      throw new TenantIsolationError(
        'Salary advance record was not found in the active business workspace.'
      );
    }
    return row;
  }

  private async loadDetailInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    advanceId: string
  ): Promise<SalaryAdvanceDetailRecord> {
    const [bizStatus, closedMonths, row] = await Promise.all([
      this.getBusinessStatusInConn(conn, scope),
      this.loadClosedMonthsSet(conn, scope),
      this.loadAdvanceRowInScope(conn, scope, advanceId),
    ]);

    const [repaymentRows, paymentReversalRow] = await Promise.all([
      conn.getAllAsync<RepaymentDbRow>(
        `SELECT id, business_id, salary_advance_id, payroll_item_id, repayment_source,
                repayment_date, payment_method, amount_paise, status,
                reversed_at_utc, reversal_reason, reverses_id, notes, created_at_utc
         FROM advance_repayments
         WHERE salary_advance_id = ? AND business_id = ?
         ORDER BY repayment_date DESC, created_at_utc DESC, rowid DESC;`,
        [row.id, scope.businessId]
      ),
      row.status === 'CANCELLED' || row.status === 'REVERSED'
        ? conn.getFirstAsync<{ reversed_at_utc: string | null; reversal_reason: string | null }>(
            `SELECT reversed_at_utc, reversal_reason
             FROM payment_records
             WHERE source_type = 'SALARY_ADVANCE'
               AND source_id = ?
               AND business_id = ?
               AND owner_id = ?
               AND status = 'REVERSED'
             ORDER BY created_at_utc DESC LIMIT 1;`,
            [row.id, scope.businessId, scope.ownerId]
          )
        : Promise.resolve(null),
    ]);

    const mapped = mapAdvanceListRow(row, closedMonths);
    const isArchivedBusiness = bizStatus === 'ARCHIVED';
    const repayments = repaymentRows.map((repRow) => {
      const rep = mapRepaymentRow(repRow);
      return {
        ...rep,
        isClosedMonth: closedMonths.has(toAdvancePeriodMonth(rep.repaymentDate)),
        canReverse:
          !isArchivedBusiness &&
          rep.status === 'APPLIED' &&
          rep.repaymentSource === 'MANUAL' &&
          mapped.status !== 'CANCELLED' &&
          mapped.status !== 'REVERSED',
      };
    });

    return {
      ...mapped,
      isArchivedBusiness,
      canCancel: !isArchivedBusiness && mapped.status === 'CREATED' && mapped.repaidAmountPaise === 0,
      cancellationReason: paymentReversalRow?.reversal_reason ?? null,
      cancelledAtUtc: paymentReversalRow?.reversed_at_utc ?? null,
      repayments,
    };
  }

  async getPhysicalCashBalancePaise(rawScope: TenantScope): Promise<MoneyPaise> {
    const scope = assertValidTenantScope(rawScope);
    await this.getBusinessStatusInConn(this.db, scope);
    return this.loadPhysicalCashBalanceInConn(this.db, scope);
  }

  async listAdvances(
    rawScope: TenantScope,
    filter?: AdvanceListFilter
  ): Promise<AdvanceListResult> {
    const scope = assertValidTenantScope(rawScope);
    const [bizStatus, closedMonths, cashBalancePaise] = await Promise.all([
      this.getBusinessStatusInConn(this.db, scope),
      this.loadClosedMonthsSet(this.db, scope),
      this.loadPhysicalCashBalanceInConn(this.db, scope),
    ]);

    const employeeIdFilter = filter?.employeeId?.trim() || null;
    if (employeeIdFilter) {
      const empCheck = await this.db.getFirstAsync<{ id: string }>(
        `SELECT e.id FROM employees e
         INNER JOIN businesses b ON b.id = e.business_id AND b.owner_id = ?
         WHERE e.id = ? AND e.business_id = ?;`,
        [scope.ownerId, employeeIdFilter, scope.businessId]
      );
      if (!empCheck) {
        throw new TenantIsolationError(
          'Employee does not belong to the active business workspace.'
        );
      }
    }

    const summaryWhere = ['sa.business_id = ?'];
    const summaryParams: SqlBindValue[] = [scope.ownerId, scope.businessId];
    if (employeeIdFilter) {
      summaryWhere.push('sa.employee_id = ?');
      summaryParams.push(employeeIdFilter);
    }

    const listWhere = [...summaryWhere];
    const listParams: SqlBindValue[] = [...summaryParams];

    const statusFilter = filter?.statusFilter ?? 'ALL';
    if (statusFilter === 'OPEN') {
      listWhere.push(`sa.status IN ('CREATED', 'PARTIALLY_REPAID')`);
    } else if (statusFilter === 'SETTLED') {
      listWhere.push(`sa.status = 'FULLY_REPAID'`);
    } else if (statusFilter === 'CANCELLED_OR_REVERSED') {
      listWhere.push(`sa.status IN ('CANCELLED', 'REVERSED')`);
    }

    const [summaryRow, rows] = await Promise.all([
      this.db.getFirstAsync<{
        total_advances_count: number | null;
        open_advances_count: number | null;
        settled_advances_count: number | null;
        cancelled_or_reversed_count: number | null;
        total_issued_paise: number | null;
        total_repaid_paise: number | null;
        total_outstanding_paise: number | null;
      }>(
        `SELECT COUNT(*) AS total_advances_count,
                COALESCE(SUM(CASE WHEN sa.status IN ('CREATED', 'PARTIALLY_REPAID') THEN 1 ELSE 0 END), 0) AS open_advances_count,
                COALESCE(SUM(CASE WHEN sa.status = 'FULLY_REPAID' THEN 1 ELSE 0 END), 0) AS settled_advances_count,
                COALESCE(SUM(CASE WHEN sa.status IN ('CANCELLED', 'REVERSED') THEN 1 ELSE 0 END), 0) AS cancelled_or_reversed_count,
                COALESCE(SUM(CASE WHEN sa.status IN ('CREATED', 'PARTIALLY_REPAID', 'FULLY_REPAID') THEN sa.advance_amount_paise ELSE 0 END), 0) AS total_issued_paise,
                COALESCE(SUM(CASE WHEN sa.status IN ('CREATED', 'PARTIALLY_REPAID', 'FULLY_REPAID') THEN sa.repaid_amount_paise ELSE 0 END), 0) AS total_repaid_paise,
                COALESCE(SUM(CASE WHEN sa.status IN ('CREATED', 'PARTIALLY_REPAID') THEN sa.outstanding_paise ELSE 0 END), 0) AS total_outstanding_paise
         FROM salary_advances sa
         INNER JOIN businesses b ON b.id = sa.business_id AND b.owner_id = ?
         WHERE ${summaryWhere.join(' AND ')};`,
        summaryParams
      ),
      this.db.getAllAsync<AdvanceDbRow>(
        `SELECT sa.id, sa.business_id, sa.employee_id, sa.issue_date, sa.payment_method,
                sa.advance_amount_paise, sa.repaid_amount_paise, sa.outstanding_paise,
                sa.status, sa.notes, sa.created_at_utc, sa.updated_at_utc,
                e.full_name AS employee_name, e.employee_code AS employee_code, e.status AS employee_status,
                (SELECT COUNT(*) FROM advance_repayments ar
                 WHERE ar.salary_advance_id = sa.id AND ar.business_id = sa.business_id) AS repayment_count
         FROM salary_advances sa
         INNER JOIN businesses b ON b.id = sa.business_id AND b.owner_id = ?
         INNER JOIN employees e ON e.id = sa.employee_id AND e.business_id = sa.business_id
         WHERE ${listWhere.join(' AND ')}
         ORDER BY CASE WHEN sa.status IN ('CREATED', 'PARTIALLY_REPAID') THEN 0 ELSE 1 END ASC,
                  sa.issue_date DESC, sa.created_at_utc DESC, sa.rowid DESC;`,
        listParams
      ),
    ]);

    return {
      summary: {
        totalAdvancesCount: Number(summaryRow?.total_advances_count ?? 0),
        openAdvancesCount: Number(summaryRow?.open_advances_count ?? 0),
        settledAdvancesCount: Number(summaryRow?.settled_advances_count ?? 0),
        cancelledOrReversedCount: Number(summaryRow?.cancelled_or_reversed_count ?? 0),
        totalIssuedPaise: toMoneyPaise(Number(summaryRow?.total_issued_paise ?? 0)),
        totalRepaidPaise: toMoneyPaise(Number(summaryRow?.total_repaid_paise ?? 0)),
        totalOutstandingPaise: toMoneyPaise(Number(summaryRow?.total_outstanding_paise ?? 0)),
        physicalCashBalancePaise: cashBalancePaise,
        isArchivedBusiness: bizStatus === 'ARCHIVED',
      },
      items: rows.map((row) => mapAdvanceListRow(row, closedMonths)),
      closedPeriodMonths: Array.from(closedMonths).sort(),
    };
  }

  async getAdvanceDetail(
    rawScope: TenantScope,
    advanceId: string
  ): Promise<SalaryAdvanceDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    return this.loadDetailInConn(this.db, scope, advanceId);
  }

  async createAdvance(
    rawScope: TenantScope,
    params: {
      advanceId: string;
      paymentRecordId: string;
      input: NormalizedCreateAdvanceInput;
    }
  ): Promise<IssueAdvanceResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      await this.assertPeriodOpen(conn, scope, params.input.issueDate, 'salary advance creation');

      const employeeRow = await conn.getFirstAsync<{
        id: string;
        status: 'ACTIVE' | 'INACTIVE';
      }>(
        `SELECT e.id, e.status
         FROM employees e
         INNER JOIN businesses b ON b.id = e.business_id AND b.owner_id = ?
         WHERE e.id = ? AND e.business_id = ?;`,
        [scope.ownerId, params.input.employeeId, scope.businessId]
      );
      if (!employeeRow) {
        throw new TenantIsolationError(
          'Selected employee does not belong to the active business workspace.'
        );
      }
      if (employeeRow.status !== 'ACTIVE') {
        throw new DomainRuleError(
          'New salary advances cannot be issued to an inactive employee (W3-Q3 / FR-ADVANCE-001).'
        );
      }

      await conn.runAsync(
        `INSERT INTO salary_advances (
          id, business_id, employee_id, issue_date, payment_method,
          advance_amount_paise, repaid_amount_paise, outstanding_paise,
          status, notes, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'CREATED', ?, ?, ?);`,
        [
          params.advanceId,
          scope.businessId,
          params.input.employeeId,
          params.input.issueDate,
          params.input.paymentMethod,
          params.input.advanceAmountPaise,
          params.input.advanceAmountPaise,
          params.input.notes,
          now,
          now,
        ]
      );

      await conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id, direction,
          payment_method, amount_paise, transaction_date, status,
          reversed_at_utc, reversal_reason, reverses_id, created_at_utc
        ) VALUES (?, ?, ?, 'SALARY_ADVANCE', ?, 'OUTFLOW', ?, ?, ?, 'POSTED', NULL, NULL, NULL, ?);`,
        [
          params.paymentRecordId,
          scope.businessId,
          scope.ownerId,
          params.advanceId,
          params.input.paymentMethod,
          params.input.advanceAmountPaise,
          params.input.issueDate,
          now,
        ]
      );

      const [detail, resultingCash] = await Promise.all([
        this.loadDetailInConn(conn, scope, params.advanceId),
        this.loadPhysicalCashBalanceInConn(conn, scope),
      ]);

      return {
        detail,
        resultingPhysicalCashBalancePaise: resultingCash,
        causedNegativeCashBalance: params.input.paymentMethod === 'CASH' && resultingCash < 0,
      };
    });
  }

  async recordManualRepayment(
    rawScope: TenantScope,
    params: {
      repaymentId: string;
      paymentRecordId: string;
      input: NormalizedManualRepaymentInput;
    }
  ): Promise<SalaryAdvanceDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      await this.assertPeriodOpen(
        conn,
        scope,
        params.input.repaymentDate,
        'manual advance repayment'
      );

      const advance = await this.loadAdvanceRowInScope(conn, scope, params.input.salaryAdvanceId);
      const next = computeUpdatedAdvanceAfterRepayment(
        toMoneyPaise(advance.advance_amount_paise),
        toMoneyPaise(advance.repaid_amount_paise),
        toMoneyPaise(advance.outstanding_paise),
        advance.status,
        params.input.amountPaise
      );

      await conn.runAsync(
        `INSERT INTO advance_repayments (
          id, business_id, salary_advance_id, payroll_item_id, repayment_source,
          repayment_date, payment_method, amount_paise, status,
          reversed_at_utc, reversal_reason, reverses_id, notes, created_at_utc
        ) VALUES (?, ?, ?, NULL, 'MANUAL', ?, ?, ?, 'APPLIED', NULL, NULL, NULL, ?, ?);`,
        [
          params.repaymentId,
          scope.businessId,
          advance.id,
          params.input.repaymentDate,
          params.input.paymentMethod,
          params.input.amountPaise,
          params.input.notes,
          now,
        ]
      );

      const advUpdateRes = await conn.runAsync(
        `UPDATE salary_advances
         SET repaid_amount_paise = ?,
             outstanding_paise = ?,
             status = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND outstanding_paise = ?;`,
        [
          next.newRepaidPaise,
          next.newOutstandingPaise,
          next.newStatus,
          now,
          advance.id,
          scope.businessId,
          advance.outstanding_paise,
        ]
      );
      if (advUpdateRes.changes === 0) {
        throw new DomainRuleError('Salary advance balance changed concurrently; please retry.');
      }

      await conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id, direction,
          payment_method, amount_paise, transaction_date, status,
          reversed_at_utc, reversal_reason, reverses_id, created_at_utc
        ) VALUES (?, ?, ?, 'ADVANCE_REPAYMENT', ?, 'INFLOW', ?, ?, ?, 'POSTED', NULL, NULL, NULL, ?);`,
        [
          params.paymentRecordId,
          scope.businessId,
          scope.ownerId,
          params.repaymentId,
          params.input.paymentMethod,
          params.input.amountPaise,
          params.input.repaymentDate,
          now,
        ]
      );

      return this.loadDetailInConn(conn, scope, advance.id);
    });
  }

  async cancelAdvance(
    rawScope: TenantScope,
    params: {
      advanceId: string;
      reason: string;
    }
  ): Promise<SalaryAdvanceDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      const advance = await this.loadAdvanceRowInScope(conn, scope, params.advanceId);
      assertAdvanceCanCancel(advance.status, toMoneyPaise(advance.repaid_amount_paise));

      const appliedCountRow = await conn.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM advance_repayments
         WHERE salary_advance_id = ? AND business_id = ? AND status = 'APPLIED';`,
        [advance.id, scope.businessId]
      );
      if (Number(appliedCountRow?.cnt ?? 0) > 0) {
        throw new DomainRuleError(
          'Cannot cancel an advance that has active applied repayments (W3-Q2).'
        );
      }

      const originalPay = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM payment_records
         WHERE source_type = 'SALARY_ADVANCE'
           AND source_id = ?
           AND business_id = ?
           AND owner_id = ?
           AND status = 'POSTED';`,
        [advance.id, scope.businessId, scope.ownerId]
      );
      if (!originalPay) {
        throw new DomainRuleError(
          'Matching posted payment ledger record is missing for advance cancellation.'
        );
      }

      const cancelRes = await conn.runAsync(
        `UPDATE salary_advances
         SET status = 'CANCELLED',
             outstanding_paise = 0,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND status = 'CREATED' AND repaid_amount_paise = 0;`,
        [now, advance.id, scope.businessId]
      );
      if (cancelRes.changes === 0) {
        throw new DomainRuleError('Salary advance could not be cancelled atomically.');
      }

      const payRevRes = await conn.runAsync(
        `UPDATE payment_records
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = ?
         WHERE id = ? AND business_id = ? AND owner_id = ? AND status = 'POSTED';`,
        [now, params.reason, originalPay.id, scope.businessId, scope.ownerId]
      );
      if (payRevRes.changes === 0) {
        throw new DomainRuleError('Payment ledger reversal failed atomically during cancellation.');
      }

      return this.loadDetailInConn(conn, scope, advance.id);
    });
  }

  async reverseManualRepayment(
    rawScope: TenantScope,
    params: {
      repaymentId: string;
      reason: string;
    }
  ): Promise<SalaryAdvanceDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const trimmedRepId = params.repaymentId.trim();
    if (!trimmedRepId) {
      throw new ValidationError('Advance repayment ID is required.');
    }
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);

      const repRow = await conn.getFirstAsync<RepaymentDbRow>(
        `SELECT ar.id, ar.business_id, ar.salary_advance_id, ar.payroll_item_id,
                ar.repayment_source, ar.repayment_date, ar.payment_method, ar.amount_paise,
                ar.status, ar.reversed_at_utc, ar.reversal_reason, ar.reverses_id,
                ar.notes, ar.created_at_utc
         FROM advance_repayments ar
         INNER JOIN businesses b ON b.id = ar.business_id AND b.owner_id = ?
         WHERE ar.id = ? AND ar.business_id = ?;`,
        [scope.ownerId, trimmedRepId, scope.businessId]
      );
      if (!repRow) {
        throw new TenantIsolationError(
          'Advance repayment record was not found in the active business workspace.'
        );
      }

      const advance = await this.loadAdvanceRowInScope(conn, scope, repRow.salary_advance_id);
      assertManualRepaymentCanReverse(repRow.repayment_source, repRow.status, advance.status);

      const originalPay = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM payment_records
         WHERE source_type = 'ADVANCE_REPAYMENT'
           AND source_id = ?
           AND business_id = ?
           AND owner_id = ?
           AND status = 'POSTED';`,
        [repRow.id, scope.businessId, scope.ownerId]
      );
      if (!originalPay) {
        throw new DomainRuleError(
          'Matching posted payment ledger record is missing for repayment reversal.'
        );
      }

      const repRevRes = await conn.runAsync(
        `UPDATE advance_repayments
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = ?
         WHERE id = ? AND business_id = ? AND repayment_source = 'MANUAL' AND status = 'APPLIED';`,
        [now, params.reason, repRow.id, scope.businessId]
      );
      if (repRevRes.changes === 0) {
        throw new DomainRuleError('Manual repayment could not be reversed atomically.');
      }

      const payRevRes = await conn.runAsync(
        `UPDATE payment_records
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = ?
         WHERE id = ? AND business_id = ? AND owner_id = ? AND status = 'POSTED';`,
        [now, params.reason, originalPay.id, scope.businessId, scope.ownerId]
      );
      if (payRevRes.changes === 0) {
        throw new DomainRuleError(
          'Payment ledger reversal failed atomically during repayment reversal.'
        );
      }

      const sumRow = await conn.getFirstAsync<{ applied_sum: number | null }>(
        `SELECT COALESCE(SUM(CASE WHEN status = 'APPLIED' THEN amount_paise ELSE 0 END), 0) AS applied_sum
         FROM advance_repayments
         WHERE salary_advance_id = ? AND business_id = ?;`,
        [advance.id, scope.businessId]
      );
      const recomputed = computeRecomputedAdvanceFromAppliedSum(
        toMoneyPaise(advance.advance_amount_paise),
        toMoneyPaise(Number(sumRow?.applied_sum ?? 0))
      );

      assertAdvanceBalanceInvariant(
        toMoneyPaise(advance.advance_amount_paise),
        recomputed.repaidAmountPaise,
        recomputed.outstandingPaise,
        recomputed.status
      );

      await conn.runAsync(
        `UPDATE salary_advances
         SET repaid_amount_paise = ?,
             outstanding_paise = ?,
             status = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ?;`,
        [
          recomputed.repaidAmountPaise,
          recomputed.outstandingPaise,
          recomputed.status,
          now,
          advance.id,
          scope.businessId,
        ]
      );

      return this.loadDetailInConn(conn, scope, advance.id);
    });
  }

  /**
   * `FR-ADVANCE-003` primitive for future `W3-F7` payroll finalization.
   * Lists open advances ordered deterministically by `(issue_date ASC, created_at_utc ASC, id ASC)`.
   */
  async listOpenAdvancesForEmployeeInConn(
    conn: SQLiteConnection,
    rawScope: TenantScope,
    employeeId: string
  ): Promise<OpenAdvanceAllocationInput[]> {
    const scope = assertValidTenantScope(rawScope);
    const trimmedEmpId = employeeId.trim();
    if (!trimmedEmpId) {
      throw new ValidationError('Employee ID is required.');
    }

    const rows = await conn.getAllAsync<{
      id: string;
      issue_date: string;
      created_at_utc: string;
      outstanding_paise: number;
    }>(
      `SELECT sa.id, sa.issue_date, sa.created_at_utc, sa.outstanding_paise
       FROM salary_advances sa
       INNER JOIN businesses b ON b.id = sa.business_id AND b.owner_id = ?
       WHERE sa.business_id = ?
         AND sa.employee_id = ?
         AND sa.status IN ('CREATED', 'PARTIALLY_REPAID')
         AND sa.outstanding_paise > 0
       ORDER BY sa.issue_date ASC, sa.created_at_utc ASC, sa.id ASC;`,
      [scope.ownerId, scope.businessId, trimmedEmpId]
    );

    return rows.map((row) => ({
      advanceId: row.id,
      issueDate: row.issue_date as BusinessDate,
      createdAtUtc: row.created_at_utc,
      outstandingPaise: toMoneyPaise(row.outstanding_paise),
    }));
  }

  /**
   * `FR-ADVANCE-003` atomic deduction primitive consumed inside `W3-F7` payroll finalization.
   * Never inserts into `payment_records` (`FIN-REC-001` — no duplicate cash movement).
   * Protected against duplicate `(payroll_item_id, salary_advance_id)` deductions via `uq_adv_rep_payroll_applied`.
   */
  async applyPayrollDeductionInConn(
    conn: SQLiteConnection,
    rawScope: TenantScope,
    params: {
      repaymentId: string;
      salaryAdvanceId: string;
      payrollItemId: string;
      repaymentDate: BusinessDate;
      amountPaise: MoneyPaise;
      notes?: string | null;
    }
  ): Promise<AdvanceRepaymentRecord> {
    const scope = assertValidTenantScope(rawScope);
    await this.assertEditableBusiness(conn, scope);

    const payrollItemId = params.payrollItemId.trim();
    if (!payrollItemId) {
      throw new ValidationError('Payroll item ID is required for payroll advance deduction.');
    }

    const advance = await this.loadAdvanceRowInScope(conn, scope, params.salaryAdvanceId);
    const next = computeUpdatedAdvanceAfterRepayment(
      toMoneyPaise(advance.advance_amount_paise),
      toMoneyPaise(advance.repaid_amount_paise),
      toMoneyPaise(advance.outstanding_paise),
      advance.status,
      params.amountPaise
    );

    const now = this.utcNow();
    await conn.runAsync(
      `INSERT INTO advance_repayments (
        id, business_id, salary_advance_id, payroll_item_id, repayment_source,
        repayment_date, payment_method, amount_paise, status,
        reversed_at_utc, reversal_reason, reverses_id, notes, created_at_utc
      ) VALUES (?, ?, ?, ?, 'PAYROLL_DEDUCTION', ?, NULL, ?, 'APPLIED', NULL, NULL, NULL, ?, ?);`,
      [
        params.repaymentId,
        scope.businessId,
        advance.id,
        payrollItemId,
        params.repaymentDate,
        params.amountPaise,
        params.notes ?? null,
        now,
      ]
    );

    await conn.runAsync(
      `UPDATE salary_advances
       SET repaid_amount_paise = ?,
           outstanding_paise = ?,
           status = ?,
           updated_at_utc = ?
       WHERE id = ? AND business_id = ?;`,
      [
        next.newRepaidPaise,
        next.newOutstandingPaise,
        next.newStatus,
        now,
        advance.id,
        scope.businessId,
      ]
    );

    const created = await conn.getFirstAsync<RepaymentDbRow>(
      `SELECT id, business_id, salary_advance_id, payroll_item_id, repayment_source,
              repayment_date, payment_method, amount_paise, status,
              reversed_at_utc, reversal_reason, reverses_id, notes, created_at_utc
       FROM advance_repayments
       WHERE id = ? AND business_id = ?;`,
      [params.repaymentId, scope.businessId]
    );
    if (!created) {
      throw new DomainRuleError('Failed to verify persisted payroll advance deduction.');
    }
    return mapRepaymentRow(created);
  }

  /**
   * `FR-ADVANCE-003` / `W3-Q2` reversal primitive consumed exclusively by `W3-F7` payroll reversal.
   */
  async reversePayrollDeductionInConn(
    conn: SQLiteConnection,
    rawScope: TenantScope,
    params: {
      repaymentId: string;
      reason: string;
    }
  ): Promise<AdvanceRepaymentRecord> {
    const scope = assertValidTenantScope(rawScope);
    await this.assertEditableBusiness(conn, scope);

    const repRow = await conn.getFirstAsync<RepaymentDbRow>(
      `SELECT ar.id, ar.business_id, ar.salary_advance_id, ar.payroll_item_id,
              ar.repayment_source, ar.repayment_date, ar.payment_method, ar.amount_paise,
              ar.status, ar.reversed_at_utc, ar.reversal_reason, ar.reverses_id,
              ar.notes, ar.created_at_utc
       FROM advance_repayments ar
       INNER JOIN businesses b ON b.id = ar.business_id AND b.owner_id = ?
       WHERE ar.id = ? AND ar.business_id = ?;`,
      [scope.ownerId, params.repaymentId.trim(), scope.businessId]
    );
    if (!repRow) {
      throw new TenantIsolationError(
        'Payroll deduction repayment record was not found in the active business workspace.'
      );
    }
    if (repRow.repayment_source !== 'PAYROLL_DEDUCTION') {
      throw new DomainRuleError('Only PAYROLL_DEDUCTION repayments can use payroll deduction reversal.');
    }
    if (repRow.status !== 'APPLIED') {
      throw new DomainRuleError('Payroll deduction repayment has already been reversed.');
    }

    const advance = await this.loadAdvanceRowInScope(conn, scope, repRow.salary_advance_id);
    const now = this.utcNow();

    await conn.runAsync(
      `UPDATE advance_repayments
       SET status = 'REVERSED',
           reversed_at_utc = ?,
           reversal_reason = ?
       WHERE id = ? AND business_id = ? AND status = 'APPLIED';`,
      [now, params.reason, repRow.id, scope.businessId]
    );

    const sumRow = await conn.getFirstAsync<{ applied_sum: number | null }>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'APPLIED' THEN amount_paise ELSE 0 END), 0) AS applied_sum
       FROM advance_repayments
       WHERE salary_advance_id = ? AND business_id = ?;`,
      [advance.id, scope.businessId]
    );
    const recomputed = computeRecomputedAdvanceFromAppliedSum(
      toMoneyPaise(advance.advance_amount_paise),
      toMoneyPaise(Number(sumRow?.applied_sum ?? 0))
    );

    await conn.runAsync(
      `UPDATE salary_advances
       SET repaid_amount_paise = ?,
           outstanding_paise = ?,
           status = ?,
           updated_at_utc = ?
       WHERE id = ? AND business_id = ?;`,
      [
        recomputed.repaidAmountPaise,
        recomputed.outstandingPaise,
        recomputed.status,
        now,
        advance.id,
        scope.businessId,
      ]
    );

    const updated = await conn.getFirstAsync<RepaymentDbRow>(
      `SELECT id, business_id, salary_advance_id, payroll_item_id, repayment_source,
              repayment_date, payment_method, amount_paise, status,
              reversed_at_utc, reversal_reason, reverses_id, notes, created_at_utc
       FROM advance_repayments
       WHERE id = ? AND business_id = ?;`,
      [repRow.id, scope.businessId]
    );
    if (!updated) {
      throw new DomainRuleError('Failed to verify reversed payroll advance deduction.');
    }
    return mapRepaymentRow(updated);
  }
}
