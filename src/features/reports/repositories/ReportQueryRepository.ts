import type { BusinessDate } from '@core/domain/BusinessDate';
import type { PaymentMethod } from '@core/domain/PaymentMethod';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { SqlBindValue, SQLiteConnection } from '@database/types';
import type { AdvanceStatus } from '@features/advances/domain/advancePolicy';
import type {
  CashDirection,
  PaymentRecordSourceType,
  PeriodPaymentAggregateRow,
} from '@features/cash/domain/cashPolicy';
import type { EmployeeStatus } from '@features/employees/domain/employeePolicy';
import type { PayrollStatus } from '@features/payroll/domain/payrollPolicy';
import type { SalaryType } from '@features/salary/domain/salaryPolicy';
import {
  buildAttendanceReport,
  buildCashFlowReport,
  buildEmployeeReport,
  buildExpenseReport,
  buildIncomeReport,
  buildSalaryAdvanceReport,
  buildSalaryPayrollReport,
  validateReportDateRange,
  type AttendanceReportResult,
  type BreakdownAggregateInput,
  type CashFlowReportResult,
  type ChannelAggregateInput,
  type DailyCashMovementInput,
  type EmployeeReportResult,
  type ExpenseReportResult,
  type ExpenseReportScope,
  type IncomeReportResult,
  type ReportBusinessStatus,
  type ReportDateRange,
  type ReportScopeMetadata,
  type SalaryAdvanceReportResult,
  type SalaryPayrollReportResult,
} from '../domain/reportPolicy';

export const DEFAULT_REPORT_ENTRY_LIMIT = 500;
export const MAX_REPORT_ENTRY_LIMIT = 5000;

export type SalaryReportStatusFilter =
  | 'FINALIZED_AND_PAID'
  | 'ALL_NON_CANCELLED'
  | 'FINALIZED_ONLY'
  | 'PARTIALLY_PAID'
  | 'FULLY_PAID';

export type AdvanceReportStatusFilter = 'ALL' | 'OPEN' | 'FULLY_REPAID' | 'CANCELLED';

export interface IncomeReportFilter {
  readonly categoryId?: string;
  readonly paymentMethod?: PaymentMethod;
  readonly entryLimit?: number;
}

export interface ExpenseReportFilter {
  readonly expenseScope?: ExpenseReportScope;
  readonly categoryId?: string;
  readonly paymentMethod?: PaymentMethod;
  readonly entryLimit?: number;
}

export interface CashFlowReportOptions {
  readonly includeDailyRollups?: boolean;
}

export interface EmployeeReportFilter {
  readonly status?: EmployeeStatus | 'ALL';
  readonly search?: string;
}

export interface AttendanceReportFilter {
  readonly employeeScope?: EmployeeStatus | 'ALL';
  readonly employeeId?: string;
}

export interface SalaryPayrollReportFilter {
  readonly statusFilter?: SalaryReportStatusFilter;
  readonly employeeId?: string;
}

export interface SalaryAdvanceReportFilter {
  readonly statusFilter?: AdvanceReportStatusFilter;
  readonly employeeId?: string;
}

export interface ReportQueryRepository {
  getIncomeReport(
    scope: TenantScope,
    dateRange: ReportDateRange,
    filter?: IncomeReportFilter
  ): Promise<IncomeReportResult>;

  getExpenseReport(
    scope: TenantScope,
    dateRange: ReportDateRange,
    filter?: ExpenseReportFilter
  ): Promise<ExpenseReportResult>;

  getCashFlowReport(
    scope: TenantScope,
    dateRange: ReportDateRange,
    options?: CashFlowReportOptions
  ): Promise<CashFlowReportResult>;

  getEmployeeReport(
    scope: TenantScope,
    dateRange: ReportDateRange,
    filter?: EmployeeReportFilter
  ): Promise<EmployeeReportResult>;

  getAttendanceReport(
    scope: TenantScope,
    dateRange: ReportDateRange,
    filter?: AttendanceReportFilter
  ): Promise<AttendanceReportResult>;

  getSalaryPayrollReport(
    scope: TenantScope,
    dateRange: ReportDateRange,
    filter?: SalaryPayrollReportFilter
  ): Promise<SalaryPayrollReportResult>;

  getSalaryAdvanceReport(
    scope: TenantScope,
    dateRange: ReportDateRange,
    filter?: SalaryAdvanceReportFilter
  ): Promise<SalaryAdvanceReportResult>;
}

interface BusinessHeaderSqlRow {
  readonly id: string;
  readonly owner_id: string;
  readonly name: string;
  readonly status: ReportBusinessStatus;
  readonly currency_code: string;
}

interface IncomeTotalsSqlRow {
  readonly active_paise: number | null;
  readonly active_count: number | null;
  readonly reversed_count: number | null;
}

interface ExpenseTotalsSqlRow {
  readonly non_salary_paise: number | null;
  readonly paid_salary_paise: number | null;
  readonly active_count: number | null;
  readonly reversed_count: number | null;
}

interface CategoryAggSqlRow {
  readonly category_id: string;
  readonly category_name: string;
  readonly amount_paise: number | null;
  readonly entry_count: number | null;
}

interface ChannelAggSqlRow {
  readonly payment_method: PaymentMethod;
  readonly amount_paise: number | null;
  readonly entry_count: number | null;
}

interface TransactionEntrySqlRow {
  readonly id: string;
  readonly transaction_date: BusinessDate;
  readonly category_name: string;
  readonly payment_method: PaymentMethod;
  readonly description: string | null;
  readonly amount_paise: number;
  readonly salary_payment_id?: string | null;
}

interface OpeningCashSqlRow {
  readonly opening_cash_paise: number | null;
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

interface DailyCashSqlRow {
  readonly date: BusinessDate;
  readonly cash_inflow_paise: number | null;
  readonly cash_outflow_paise: number | null;
}

interface PayableSalariesSqlRow {
  readonly payable_paise: number | null;
}

interface EmployeeReportSqlRow {
  readonly employee_id: string;
  readonly employee_code: string;
  readonly full_name: string;
  readonly role_title: string | null;
  readonly status: EmployeeStatus;
  readonly joining_date: BusinessDate;
  readonly exit_date: BusinessDate | null;
  readonly salary_type: SalaryType | null;
  readonly open_advance_count: number | null;
  readonly open_advance_outstanding_paise: number | null;
}

interface AttendanceAggSqlRow {
  readonly employee_id: string;
  readonly employee_code: string;
  readonly full_name: string;
  readonly employee_status: EmployeeStatus;
  readonly joining_date: BusinessDate;
  readonly exit_date: BusinessDate | null;
  readonly present_count: number | null;
  readonly absent_count: number | null;
  readonly half_day_count: number | null;
  readonly paid_leave_count: number | null;
  readonly unpaid_leave_count: number | null;
  readonly holiday_count: number | null;
  readonly overtime_minutes: number | null;
  readonly marked_in_effective_window: number | null;
}

interface AttendanceCorrectionCountSqlRow {
  readonly employee_id: string;
  readonly correction_count: number | null;
}

interface SalaryPayrollSqlRow {
  readonly payroll_item_id: string;
  readonly payroll_period_id: string;
  readonly period_label: string;
  readonly period_start_date: BusinessDate;
  readonly period_end_date: BusinessDate;
  readonly period_status: PayrollStatus;
  readonly employee_id: string;
  readonly employee_code_snapshot: string;
  readonly employee_name_snapshot: string;
  readonly status: PayrollStatus;
  readonly finalized_at_utc: string | null;
  readonly basic_earned_paise: number;
  readonly overtime_pay_paise: number;
  readonly gross_pay_paise: number;
  readonly unpaid_deduction_paise: number;
  readonly standard_deduction_paise: number;
  readonly controlled_adjustment_paise: number;
  readonly manual_adjustment_paise: number;
  readonly advance_deduction_paise: number;
  readonly net_payable_paise: number;
  readonly paid_paise: number;
  readonly remaining_payable_paise: number;
}

interface SalaryAdvanceSqlRow {
  readonly advance_id: string;
  readonly employee_id: string;
  readonly employee_code: string;
  readonly employee_name: string;
  readonly issue_date: BusinessDate;
  readonly payment_method: PaymentMethod;
  readonly status: AdvanceStatus;
  readonly principal_paise: number;
  readonly repaid_amount_paise: number;
  readonly outstanding_paise: number;
  readonly manual_repaid_paise: number | null;
  readonly payroll_deducted_paise: number | null;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function parseEntryLimit(rawLimit: number | undefined): number {
  const resolved = rawLimit ?? DEFAULT_REPORT_ENTRY_LIMIT;
  if (!Number.isInteger(resolved) || resolved <= 0 || resolved > MAX_REPORT_ENTRY_LIMIT) {
    throw new ValidationError(
      `Report entry limit must be an integer between 1 and ${MAX_REPORT_ENTRY_LIMIT}.`
    );
  }
  return resolved;
}

function daysBetweenInclusive(startDate: BusinessDate, endDate: BusinessDate): number {
  if (endDate < startDate) {
    return 0;
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.floor((endMs - startMs) / 86_400_000) + 1;
}

function mapCategories(rows: readonly CategoryAggSqlRow[]): BreakdownAggregateInput[] {
  return rows.map((r) => ({
    key: r.category_id,
    label: r.category_name,
    amountPaise: Number(r.amount_paise ?? 0),
    count: Number(r.entry_count ?? 0),
  }));
}

function mapChannels(rows: readonly ChannelAggSqlRow[]): ChannelAggregateInput[] {
  return rows.map((r) => ({
    method: r.payment_method,
    amountPaise: Number(r.amount_paise ?? 0),
    count: Number(r.entry_count ?? 0),
  }));
}

function buildTransactionFiltersSql(
  alias: string,
  filter?: { categoryId?: string; paymentMethod?: PaymentMethod }
): { clause: string; params: SqlBindValue[] } {
  const parts: string[] = [];
  const params: SqlBindValue[] = [];
  if (filter?.categoryId) {
    parts.push(` AND ${alias}.category_id = ?`);
    params.push(filter.categoryId);
  }
  if (filter?.paymentMethod) {
    parts.push(` AND ${alias}.payment_method = ?`);
    params.push(filter.paymentMethod);
  }
  return { clause: parts.join(''), params };
}

function resolveSalaryStatusSql(filter: SalaryReportStatusFilter): string {
  switch (filter) {
    case 'FINALIZED_ONLY':
      return ` AND pi.status = 'FINALIZED' AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID')`;
    case 'PARTIALLY_PAID':
      return ` AND pi.status = 'PARTIALLY_PAID' AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID')`;
    case 'FULLY_PAID':
      return ` AND pi.status = 'FULLY_PAID' AND pp.status IN ('PARTIALLY_PAID', 'FULLY_PAID')`;
    case 'ALL_NON_CANCELLED':
      return ` AND pi.status NOT IN ('CANCELLED', 'REVERSED') AND pp.status != 'CANCELLED'`;
    case 'FINALIZED_AND_PAID':
    default:
      return ` AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID') AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')`;
  }
}

function resolveAdvanceStatusSql(filter: AdvanceReportStatusFilter): string {
  switch (filter) {
    case 'OPEN':
      return ` AND sa.status IN ('CREATED', 'PARTIALLY_REPAID')`;
    case 'FULLY_REPAID':
      return ` AND sa.status = 'FULLY_REPAID'`;
    case 'CANCELLED':
      return ` AND sa.status IN ('CANCELLED', 'REVERSED')`;
    case 'ALL':
    default:
      return '';
  }
}

/**
 * Strictly read-only (`SELECT` only) SQLite repository implementing all 7 `SCR-22`
 * business report aggregations (`F11-T03`).
 * Enforces `(business_id, owner_id)` tenant isolation, preserves `OD-001` archived
 * readability, `OD-007` period immutability, `FIN-REC-001` metric separation,
 * and batched queries without N+1 round-trips.
 */
export class SQLiteReportQueryRepository implements ReportQueryRepository {
  constructor(private readonly db: SQLiteConnection) {}

  private async resolveValidatedScope(
    rawScope: TenantScope,
    rawRange: ReportDateRange
  ): Promise<ReportScopeMetadata> {
    const scope = assertValidTenantScope(rawScope);
    const dateRange = validateReportDateRange({
      preset: rawRange.preset,
      startDate: rawRange.startDate,
      endDate: rawRange.endDate,
      periodMonth: rawRange.periodMonth,
    });

    const business = await this.db.getFirstAsync<BusinessHeaderSqlRow>(
      `SELECT id, owner_id, name, status, currency_code
       FROM businesses
       WHERE id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    if (!business) {
      throw new TenantIsolationError(
        'Business not found for the active owner (cross-tenant report access denied).'
      );
    }

    return {
      ownerId: business.owner_id,
      businessId: business.id,
      businessName: business.name,
      businessStatus: business.status,
      currencyCode: business.currency_code,
      dateRange,
    };
  }

  async getIncomeReport(
    rawScope: TenantScope,
    rawRange: ReportDateRange,
    filter?: IncomeReportFilter
  ): Promise<IncomeReportResult> {
    const scope = await this.resolveValidatedScope(rawScope, rawRange);
    const entryLimit = parseEntryLimit(filter?.entryLimit);
    const extra = buildTransactionFiltersSql('it', filter);
    const baseParams: SqlBindValue[] = [
      scope.businessId,
      scope.ownerId,
      scope.dateRange.startDate,
      scope.dateRange.endDate,
      ...extra.params,
    ];

    const [totalsRow, categoryRows, channelRows, entryRows] = await Promise.all([
      this.db.getFirstAsync<IncomeTotalsSqlRow>(
        `SELECT
           COALESCE(SUM(CASE WHEN it.status = 'ACTIVE' THEN it.amount_paise ELSE 0 END), 0) AS active_paise,
           COALESCE(SUM(CASE WHEN it.status = 'ACTIVE' THEN 1 ELSE 0 END), 0) AS active_count,
           COALESCE(SUM(CASE WHEN it.status = 'REVERSED' THEN 1 ELSE 0 END), 0) AS reversed_count
         FROM income_transactions it
         WHERE it.business_id = ?
           AND it.owner_id = ?
           AND it.transaction_date >= ?
           AND it.transaction_date <= ?${extra.clause};`,
        baseParams
      ),
      this.db.getAllAsync<CategoryAggSqlRow>(
        `SELECT
           it.category_id AS category_id,
           ic.name AS category_name,
           COALESCE(SUM(it.amount_paise), 0) AS amount_paise,
           COUNT(*) AS entry_count
         FROM income_transactions it
         INNER JOIN income_categories ic
           ON ic.id = it.category_id AND ic.business_id = it.business_id
         WHERE it.business_id = ?
           AND it.owner_id = ?
           AND it.status = 'ACTIVE'
           AND it.transaction_date >= ?
           AND it.transaction_date <= ?${extra.clause}
         GROUP BY it.category_id, ic.name;`,
        baseParams
      ),
      this.db.getAllAsync<ChannelAggSqlRow>(
        `SELECT
           it.payment_method AS payment_method,
           COALESCE(SUM(it.amount_paise), 0) AS amount_paise,
           COUNT(*) AS entry_count
         FROM income_transactions it
         WHERE it.business_id = ?
           AND it.owner_id = ?
           AND it.status = 'ACTIVE'
           AND it.transaction_date >= ?
           AND it.transaction_date <= ?${extra.clause}
         GROUP BY it.payment_method;`,
        baseParams
      ),
      this.db.getAllAsync<TransactionEntrySqlRow>(
        `SELECT
           it.id AS id,
           it.transaction_date AS transaction_date,
           ic.name AS category_name,
           it.payment_method AS payment_method,
           it.description AS description,
           it.amount_paise AS amount_paise
         FROM income_transactions it
         INNER JOIN income_categories ic
           ON ic.id = it.category_id AND ic.business_id = it.business_id
         WHERE it.business_id = ?
           AND it.owner_id = ?
           AND it.status = 'ACTIVE'
           AND it.transaction_date >= ?
           AND it.transaction_date <= ?${extra.clause}
         ORDER BY it.transaction_date DESC, it.created_at_utc DESC, it.id DESC
         LIMIT ?;`,
        [...baseParams, entryLimit]
      ),
    ]);

    return buildIncomeReport({
      scope,
      totalActiveIncomePaise: Number(totalsRow?.active_paise ?? 0),
      activeEntryCount: Number(totalsRow?.active_count ?? 0),
      reversedCount: Number(totalsRow?.reversed_count ?? 0),
      categories: mapCategories(categoryRows),
      channels: mapChannels(channelRows),
      entries: entryRows.map((row) => ({
        id: row.id,
        transactionDate: row.transaction_date,
        categoryName: row.category_name,
        paymentMethod: row.payment_method,
        description: row.description?.trim() ?? '',
        amountPaise: row.amount_paise as never,
      })),
    });
  }

  async getExpenseReport(
    rawScope: TenantScope,
    rawRange: ReportDateRange,
    filter?: ExpenseReportFilter
  ): Promise<ExpenseReportResult> {
    const scope = await this.resolveValidatedScope(rawScope, rawRange);
    const expenseScope = filter?.expenseScope ?? 'ALL';
    const entryLimit = parseEntryLimit(filter?.entryLimit);
    const extra = buildTransactionFiltersSql('et', filter);
    const scopeSql =
      expenseScope === 'NON_SALARY_OPEX'
        ? ' AND et.salary_payment_id IS NULL'
        : expenseScope === 'PAID_SALARIES'
          ? ' AND et.salary_payment_id IS NOT NULL'
          : '';
    const baseParams: SqlBindValue[] = [
      scope.businessId,
      scope.ownerId,
      scope.dateRange.startDate,
      scope.dateRange.endDate,
      ...extra.params,
    ];

    const [totalsRow, categoryRows, channelRows, entryRows] = await Promise.all([
      this.db.getFirstAsync<ExpenseTotalsSqlRow>(
        `SELECT
           COALESCE(SUM(CASE WHEN et.status = 'ACTIVE' AND et.salary_payment_id IS NULL THEN et.amount_paise ELSE 0 END), 0) AS non_salary_paise,
           COALESCE(SUM(CASE WHEN et.status = 'ACTIVE' AND et.salary_payment_id IS NOT NULL THEN et.amount_paise ELSE 0 END), 0) AS paid_salary_paise,
           COALESCE(SUM(CASE WHEN et.status = 'ACTIVE' THEN 1 ELSE 0 END), 0) AS active_count,
           COALESCE(SUM(CASE WHEN et.status = 'REVERSED' THEN 1 ELSE 0 END), 0) AS reversed_count
         FROM expense_transactions et
         WHERE et.business_id = ?
           AND et.owner_id = ?
           AND et.transaction_date >= ?
           AND et.transaction_date <= ?${extra.clause}${scopeSql};`,
        baseParams
      ),
      this.db.getAllAsync<CategoryAggSqlRow>(
        `SELECT
           et.category_id AS category_id,
           ec.name AS category_name,
           COALESCE(SUM(et.amount_paise), 0) AS amount_paise,
           COUNT(*) AS entry_count
         FROM expense_transactions et
         INNER JOIN expense_categories ec
           ON ec.id = et.category_id AND ec.business_id = et.business_id
         WHERE et.business_id = ?
           AND et.owner_id = ?
           AND et.status = 'ACTIVE'
           AND et.transaction_date >= ?
           AND et.transaction_date <= ?${extra.clause}${scopeSql}
         GROUP BY et.category_id, ec.name;`,
        baseParams
      ),
      this.db.getAllAsync<ChannelAggSqlRow>(
        `SELECT
           et.payment_method AS payment_method,
           COALESCE(SUM(et.amount_paise), 0) AS amount_paise,
           COUNT(*) AS entry_count
         FROM expense_transactions et
         WHERE et.business_id = ?
           AND et.owner_id = ?
           AND et.status = 'ACTIVE'
           AND et.transaction_date >= ?
           AND et.transaction_date <= ?${extra.clause}${scopeSql}
         GROUP BY et.payment_method;`,
        baseParams
      ),
      this.db.getAllAsync<TransactionEntrySqlRow>(
        `SELECT
           et.id AS id,
           et.transaction_date AS transaction_date,
           ec.name AS category_name,
           et.payment_method AS payment_method,
           COALESCE(NULLIF(TRIM(et.vendor_name), ''), et.description) AS description,
           et.amount_paise AS amount_paise,
           et.salary_payment_id AS salary_payment_id
         FROM expense_transactions et
         INNER JOIN expense_categories ec
           ON ec.id = et.category_id AND ec.business_id = et.business_id
         WHERE et.business_id = ?
           AND et.owner_id = ?
           AND et.status = 'ACTIVE'
           AND et.transaction_date >= ?
           AND et.transaction_date <= ?${extra.clause}${scopeSql}
         ORDER BY et.transaction_date DESC, et.created_at_utc DESC, et.id DESC
         LIMIT ?;`,
        [...baseParams, entryLimit]
      ),
    ]);

    return buildExpenseReport({
      scope,
      expenseScope,
      nonSalaryExpensePaise: Number(totalsRow?.non_salary_paise ?? 0),
      paidSalaryExpensePaise: Number(totalsRow?.paid_salary_paise ?? 0),
      activeEntryCount: Number(totalsRow?.active_count ?? 0),
      reversedCount: Number(totalsRow?.reversed_count ?? 0),
      categories: mapCategories(categoryRows),
      channels: mapChannels(channelRows),
      entries: entryRows.map((row) => ({
        id: row.id,
        transactionDate: row.transaction_date,
        categoryName: row.category_name,
        paymentMethod: row.payment_method,
        description: row.description?.trim() ?? '',
        amountPaise: row.amount_paise as never,
        salaryPaymentId: row.salary_payment_id ?? null,
        isSalaryLinked: row.salary_payment_id !== null && row.salary_payment_id !== undefined,
      })),
    });
  }

  async getCashFlowReport(
    rawScope: TenantScope,
    rawRange: ReportDateRange,
    options?: CashFlowReportOptions
  ): Promise<CashFlowReportResult> {
    const scope = await this.resolveValidatedScope(rawScope, rawRange);
    const { startDate, endDate } = scope.dateRange;
    const includeDaily = options?.includeDailyRollups ?? true;

    const [
      openingCashRow,
      cumulativeChannelRows,
      periodPaymentRows,
      incomeTotalRow,
      expenseTotalRow,
      payableRow,
      dailyCashRows,
    ] = await Promise.all([
      this.db.getFirstAsync<OpeningCashSqlRow>(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount_paise ELSE -amount_paise END), 0) AS opening_cash_paise
         FROM payment_records
         WHERE business_id = ?
           AND owner_id = ?
           AND payment_method = 'CASH'
           AND status = 'POSTED'
           AND transaction_date < ?;`,
        [scope.businessId, scope.ownerId, startDate]
      ),
      this.db.getAllAsync<CumulativeChannelSqlRow>(
        `SELECT payment_method,
                COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount_paise ELSE -amount_paise END), 0) AS net_paise
         FROM payment_records
         WHERE business_id = ?
           AND owner_id = ?
           AND status = 'POSTED'
           AND transaction_date <= ?
         GROUP BY payment_method;`,
        [scope.businessId, scope.ownerId, endDate]
      ),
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
        [scope.businessId, scope.ownerId, startDate, endDate]
      ),
      this.db.getFirstAsync<{ active_paise: number | null }>(
        `SELECT COALESCE(SUM(amount_paise), 0) AS active_paise
         FROM income_transactions
         WHERE business_id = ?
           AND owner_id = ?
           AND status = 'ACTIVE'
           AND transaction_date >= ?
           AND transaction_date <= ?;`,
        [scope.businessId, scope.ownerId, startDate, endDate]
      ),
      this.db.getFirstAsync<{ non_salary_paise: number | null; paid_salary_paise: number | null }>(
        `SELECT
           COALESCE(SUM(CASE WHEN salary_payment_id IS NULL THEN amount_paise ELSE 0 END), 0) AS non_salary_paise,
           COALESCE(SUM(CASE WHEN salary_payment_id IS NOT NULL THEN amount_paise ELSE 0 END), 0) AS paid_salary_paise
         FROM expense_transactions
         WHERE business_id = ?
           AND owner_id = ?
           AND status = 'ACTIVE'
           AND transaction_date >= ?
           AND transaction_date <= ?;`,
        [scope.businessId, scope.ownerId, startDate, endDate]
      ),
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
        [scope.businessId, scope.ownerId, endDate]
      ),
      includeDaily
        ? this.db.getAllAsync<DailyCashSqlRow>(
            `SELECT transaction_date AS date,
                    COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount_paise ELSE 0 END), 0) AS cash_inflow_paise,
                    COALESCE(SUM(CASE WHEN direction = 'OUTFLOW' THEN amount_paise ELSE 0 END), 0) AS cash_outflow_paise
             FROM payment_records
             WHERE business_id = ?
               AND owner_id = ?
               AND payment_method = 'CASH'
               AND status = 'POSTED'
               AND transaction_date >= ?
               AND transaction_date <= ?
             GROUP BY transaction_date
             ORDER BY transaction_date ASC;`,
            [scope.businessId, scope.ownerId, startDate, endDate]
          )
        : Promise.resolve([] as DailyCashSqlRow[]),
    ]);

    const cumulativeNetByMethod: Partial<Record<PaymentMethod, number>> = {};
    for (const row of cumulativeChannelRows) {
      cumulativeNetByMethod[row.payment_method] = Number(row.net_paise ?? 0);
    }

    const periodPaymentAggregates: PeriodPaymentAggregateRow[] = periodPaymentRows.map((row) => ({
      paymentMethod: row.payment_method,
      direction: row.direction,
      sourceType: row.source_type,
      totalPaise: Number(row.total_paise ?? 0),
    }));

    const dailyMovements: DailyCashMovementInput[] | undefined = includeDaily
      ? dailyCashRows.map((d) => ({
          date: d.date,
          cashInflowPaise: Number(d.cash_inflow_paise ?? 0),
          cashOutflowPaise: Number(d.cash_outflow_paise ?? 0),
        }))
      : undefined;

    return buildCashFlowReport({
      scope,
      openingCashBalancePaise: Number(openingCashRow?.opening_cash_paise ?? 0),
      cumulativeNetByMethod,
      periodPaymentAggregates,
      activeIncomePaise: Number(incomeTotalRow?.active_paise ?? 0),
      nonSalaryExpensePaise: Number(expenseTotalRow?.non_salary_paise ?? 0),
      paidSalaryExpensePaise: Number(expenseTotalRow?.paid_salary_paise ?? 0),
      payableSalariesPaise: Number(payableRow?.payable_paise ?? 0),
      dailyMovements,
    });
  }

  async getEmployeeReport(
    rawScope: TenantScope,
    rawRange: ReportDateRange,
    filter?: EmployeeReportFilter
  ): Promise<EmployeeReportResult> {
    const scope = await this.resolveValidatedScope(rawScope, rawRange);
    const params: SqlBindValue[] = [scope.businessId, scope.businessId, scope.ownerId];
    let filterSql = '';

    if (filter?.status && filter.status !== 'ALL') {
      filterSql += ` AND e.status = ?`;
      params.push(filter.status);
    }
    const trimmedSearch = filter?.search?.trim() ?? '';
    if (trimmedSearch.length > 0) {
      const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
      filterSql += ` AND (e.full_name LIKE ? ESCAPE '\\' OR e.employee_code LIKE ? ESCAPE '\\' OR COALESCE(e.role_title, '') LIKE ? ESCAPE '\\')`;
      params.push(pattern, pattern, pattern);
    }

    const rows = await this.db.getAllAsync<EmployeeReportSqlRow>(
      `SELECT
         e.id AS employee_id,
         e.employee_code AS employee_code,
         e.full_name AS full_name,
         COALESCE(e.role_title, '') AS role_title,
         e.status AS status,
         e.joining_date AS joining_date,
         e.exit_date AS exit_date,
         ss.salary_type AS salary_type,
         COALESCE(adv.open_count, 0) AS open_advance_count,
         COALESCE(adv.open_outstanding_paise, 0) AS open_advance_outstanding_paise
       FROM employees e
       LEFT JOIN salary_structures ss
         ON ss.employee_id = e.id AND ss.business_id = e.business_id
       LEFT JOIN (
         SELECT sa.employee_id AS employee_id,
                COUNT(*) AS open_count,
                COALESCE(SUM(sa.outstanding_paise), 0) AS open_outstanding_paise
         FROM salary_advances sa
         WHERE sa.business_id = ?
           AND sa.status IN ('CREATED', 'PARTIALLY_REPAID')
           AND sa.outstanding_paise > 0
         GROUP BY sa.employee_id
       ) adv ON adv.employee_id = e.id
       WHERE e.business_id = ?
         AND e.owner_id = ?${filterSql}
       ORDER BY CASE WHEN e.status = 'ACTIVE' THEN 0 ELSE 1 END, e.full_name ASC, e.employee_code ASC;`,
      params
    );

    return buildEmployeeReport({
      scope,
      rows: rows.map((r) => ({
        employeeId: r.employee_id,
        employeeCode: r.employee_code,
        fullName: r.full_name,
        roleTitle: r.role_title ?? '',
        status: r.status,
        joiningDate: r.joining_date,
        exitDate: r.exit_date,
        salaryType: r.salary_type ?? null,
        openAdvanceCount: Number(r.open_advance_count ?? 0),
        openAdvanceOutstandingPaise: Number(r.open_advance_outstanding_paise ?? 0),
      })),
    });
  }

  async getAttendanceReport(
    rawScope: TenantScope,
    rawRange: ReportDateRange,
    filter?: AttendanceReportFilter
  ): Promise<AttendanceReportResult> {
    const scope = await this.resolveValidatedScope(rawScope, rawRange);
    const { startDate, endDate } = scope.dateRange;

    const empFilterParts: string[] = [];
    const empFilterParams: SqlBindValue[] = [];
    if (filter?.employeeScope && filter.employeeScope !== 'ALL') {
      empFilterParts.push(' AND e.status = ?');
      empFilterParams.push(filter.employeeScope);
    }
    if (filter?.employeeId) {
      empFilterParts.push(' AND e.id = ?');
      empFilterParams.push(filter.employeeId);
    }
    const empFilterSql = empFilterParts.join('');

    const corrFilterSql = filter?.employeeId ? ' AND employee_id = ?' : '';
    const corrParams: SqlBindValue[] = [scope.businessId, startDate, endDate];
    if (filter?.employeeId) {
      corrParams.push(filter.employeeId);
    }

    const [aggRows, correctionRows] = await Promise.all([
      this.db.getAllAsync<AttendanceAggSqlRow>(
        `SELECT
           e.id AS employee_id,
           e.employee_code AS employee_code,
           e.full_name AS full_name,
           e.status AS employee_status,
           e.joining_date AS joining_date,
           e.exit_date AS exit_date,
           COALESCE(SUM(CASE WHEN a.status = 'PRESENT' THEN 1 ELSE 0 END), 0) AS present_count,
           COALESCE(SUM(CASE WHEN a.status = 'ABSENT' THEN 1 ELSE 0 END), 0) AS absent_count,
           COALESCE(SUM(CASE WHEN a.status = 'HALF_DAY' THEN 1 ELSE 0 END), 0) AS half_day_count,
           COALESCE(SUM(CASE WHEN a.status = 'LEAVE' AND a.is_paid = 1 THEN 1 ELSE 0 END), 0) AS paid_leave_count,
           COALESCE(SUM(CASE WHEN a.status = 'LEAVE' AND a.is_paid = 0 THEN 1 ELSE 0 END), 0) AS unpaid_leave_count,
           COALESCE(SUM(CASE WHEN a.status = 'HOLIDAY' THEN 1 ELSE 0 END), 0) AS holiday_count,
           COALESCE(SUM(a.overtime_minutes), 0) AS overtime_minutes,
           COALESCE(SUM(
             CASE
               WHEN a.id IS NOT NULL
                 AND a.attendance_date >= MAX(?, e.joining_date)
                 AND a.attendance_date <= CASE WHEN e.exit_date IS NULL THEN ? ELSE MIN(?, e.exit_date) END
               THEN 1
               ELSE 0
             END
           ), 0) AS marked_in_effective_window
         FROM employees e
         LEFT JOIN attendance a
           ON a.business_id = e.business_id
          AND a.employee_id = e.id
          AND a.attendance_date >= ?
          AND a.attendance_date <= ?
         WHERE e.business_id = ?
           AND e.owner_id = ?${empFilterSql}
         GROUP BY e.id, e.employee_code, e.full_name, e.status, e.joining_date, e.exit_date
         ORDER BY CASE WHEN e.status = 'ACTIVE' THEN 0 ELSE 1 END, e.full_name ASC, e.employee_code ASC;`,
        [startDate, endDate, endDate, startDate, endDate, scope.businessId, scope.ownerId, ...empFilterParams]
      ),
      this.db.getAllAsync<AttendanceCorrectionCountSqlRow>(
        `SELECT employee_id, COUNT(*) AS correction_count
         FROM attendance_correction_history
         WHERE business_id = ?
           AND attendance_date >= ?
           AND attendance_date <= ?${corrFilterSql}
         GROUP BY employee_id;`,
        corrParams
      ),
    ]);

    const correctionByEmp = new Map<string, number>();
    for (const cr of correctionRows) {
      correctionByEmp.set(cr.employee_id, Number(cr.correction_count ?? 0));
    }

    return buildAttendanceReport({
      scope,
      rows: aggRows.map((row) => {
        const effStart = row.joining_date > startDate ? row.joining_date : startDate;
        const effEnd = row.exit_date && row.exit_date < endDate ? row.exit_date : endDate;
        const expectedDays = daysBetweenInclusive(effStart, effEnd);
        const markedInWindow = Number(row.marked_in_effective_window ?? 0);
        const unmarkedDaysCount = Math.max(0, expectedDays - markedInWindow);

        return {
          employeeId: row.employee_id,
          employeeCode: row.employee_code,
          fullName: row.full_name,
          employeeStatus: row.employee_status,
          presentCount: Number(row.present_count ?? 0),
          absentCount: Number(row.absent_count ?? 0),
          halfDayCount: Number(row.half_day_count ?? 0),
          paidLeaveCount: Number(row.paid_leave_count ?? 0),
          unpaidLeaveCount: Number(row.unpaid_leave_count ?? 0),
          holidayCount: Number(row.holiday_count ?? 0),
          overtimeMinutes: Number(row.overtime_minutes ?? 0),
          unmarkedDaysCount,
          correctionCount: correctionByEmp.get(row.employee_id) ?? 0,
        };
      }),
    });
  }

  async getSalaryPayrollReport(
    rawScope: TenantScope,
    rawRange: ReportDateRange,
    filter?: SalaryPayrollReportFilter
  ): Promise<SalaryPayrollReportResult> {
    const scope = await this.resolveValidatedScope(rawScope, rawRange);
    const { startDate, endDate } = scope.dateRange;
    const statusFilter = filter?.statusFilter ?? 'FINALIZED_AND_PAID';
    const statusSql = resolveSalaryStatusSql(statusFilter);
    const params: SqlBindValue[] = [scope.businessId, scope.ownerId, scope.businessId, endDate, startDate];
    let empSql = '';
    if (filter?.employeeId) {
      empSql = ' AND pi.employee_id = ?';
      params.push(filter.employeeId);
    }

    // Reads frozen snapshot fields directly from payroll_items (FR-REPORT-002 / AC-REPORT-002).
    // Never joins or recalculates historical rows from current salary_structures.
    const rows = await this.db.getAllAsync<SalaryPayrollSqlRow>(
      `SELECT
         pi.id AS payroll_item_id,
         pi.payroll_period_id AS payroll_period_id,
         pp.period_label AS period_label,
         pp.period_start_date AS period_start_date,
         pp.period_end_date AS period_end_date,
         pp.status AS period_status,
         pi.employee_id AS employee_id,
         pi.employee_code_snapshot AS employee_code_snapshot,
         pi.employee_name_snapshot AS employee_name_snapshot,
         pi.status AS status,
         pi.finalized_at_utc AS finalized_at_utc,
         pi.basic_earned_paise AS basic_earned_paise,
         pi.overtime_pay_paise AS overtime_pay_paise,
         pi.gross_pay_paise AS gross_pay_paise,
         pi.unpaid_deduction_paise AS unpaid_deduction_paise,
         pi.standard_deduction_paise AS standard_deduction_paise,
         pi.controlled_adjustment_paise AS controlled_adjustment_paise,
         pi.manual_adjustment_paise AS manual_adjustment_paise,
         pi.advance_deduction_paise AS advance_deduction_paise,
         pi.net_payable_paise AS net_payable_paise,
         pi.paid_paise AS paid_paise,
         MAX(pi.net_payable_paise - pi.paid_paise, 0) AS remaining_payable_paise
       FROM payroll_items pi
       INNER JOIN payroll_periods pp
         ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
       WHERE pp.business_id = ?
         AND pp.owner_id = ?
         AND pi.business_id = ?
         AND pp.period_start_date <= ?
         AND pp.period_end_date >= ?${statusSql}${empSql}
       ORDER BY pp.period_start_date DESC, pi.employee_name_snapshot ASC, pi.employee_code_snapshot ASC;`,
      params
    );

    return buildSalaryPayrollReport({
      scope,
      rows: rows.map((r) => ({
        payrollItemId: r.payroll_item_id,
        payrollPeriodId: r.payroll_period_id,
        periodLabel: r.period_label,
        periodStartDate: r.period_start_date,
        periodEndDate: r.period_end_date,
        periodStatus: r.period_status,
        employeeId: r.employee_id,
        employeeCodeSnapshot: r.employee_code_snapshot,
        employeeNameSnapshot: r.employee_name_snapshot,
        status: r.status,
        finalizedAtUtc: r.finalized_at_utc,
        basicEarnedPaise: Number(r.basic_earned_paise),
        overtimePayPaise: Number(r.overtime_pay_paise),
        grossPayPaise: Number(r.gross_pay_paise),
        unpaidDeductionPaise: Number(r.unpaid_deduction_paise),
        standardDeductionPaise: Number(r.standard_deduction_paise),
        controlledAdjustmentPaise: Number(r.controlled_adjustment_paise),
        manualAdjustmentPaise: Number(r.manual_adjustment_paise),
        advanceDeductionPaise: Number(r.advance_deduction_paise),
        netPayablePaise: Number(r.net_payable_paise),
        paidPaise: Number(r.paid_paise),
        remainingPayablePaise: Number(r.remaining_payable_paise),
      })),
    });
  }

  async getSalaryAdvanceReport(
    rawScope: TenantScope,
    rawRange: ReportDateRange,
    filter?: SalaryAdvanceReportFilter
  ): Promise<SalaryAdvanceReportResult> {
    const scope = await this.resolveValidatedScope(rawScope, rawRange);
    const { startDate, endDate } = scope.dateRange;
    const statusFilter = filter?.statusFilter ?? 'ALL';
    const statusSql = resolveAdvanceStatusSql(statusFilter);
    const params: SqlBindValue[] = [scope.businessId, scope.businessId, scope.ownerId, startDate, endDate];
    let empSql = '';
    if (filter?.employeeId) {
      empSql = ' AND sa.employee_id = ?';
      params.push(filter.employeeId);
    }

    const rows = await this.db.getAllAsync<SalaryAdvanceSqlRow>(
      `SELECT
         sa.id AS advance_id,
         sa.employee_id AS employee_id,
         e.employee_code AS employee_code,
         e.full_name AS employee_name,
         sa.issue_date AS issue_date,
         sa.payment_method AS payment_method,
         sa.status AS status,
         sa.advance_amount_paise AS principal_paise,
         sa.repaid_amount_paise AS repaid_amount_paise,
         sa.outstanding_paise AS outstanding_paise,
         COALESCE(rep.manual_repaid_paise, 0) AS manual_repaid_paise,
         COALESCE(rep.payroll_deducted_paise, 0) AS payroll_deducted_paise
       FROM salary_advances sa
       INNER JOIN employees e
         ON e.id = sa.employee_id AND e.business_id = sa.business_id
       LEFT JOIN (
         SELECT salary_advance_id,
                COALESCE(SUM(CASE WHEN repayment_source = 'MANUAL' THEN amount_paise ELSE 0 END), 0) AS manual_repaid_paise,
                COALESCE(SUM(CASE WHEN repayment_source = 'PAYROLL_DEDUCTION' THEN amount_paise ELSE 0 END), 0) AS payroll_deducted_paise
         FROM advance_repayments
         WHERE business_id = ?
           AND status = 'APPLIED'
         GROUP BY salary_advance_id
       ) rep ON rep.salary_advance_id = sa.id
       WHERE sa.business_id = ?
         AND e.owner_id = ?
         AND sa.issue_date >= ?
         AND sa.issue_date <= ?${statusSql}${empSql}
       ORDER BY sa.issue_date DESC, sa.created_at_utc DESC, sa.id DESC;`,
      params
    );

    return buildSalaryAdvanceReport({
      scope,
      rows: rows.map((r) => ({
        advanceId: r.advance_id,
        employeeId: r.employee_id,
        employeeCode: r.employee_code,
        employeeName: r.employee_name,
        issueDate: r.issue_date,
        paymentMethod: r.payment_method,
        status: r.status,
        principalPaise: Number(r.principal_paise),
        manualRepaidPaise: Number(r.manual_repaid_paise ?? 0),
        payrollDeductedPaise: Number(r.payroll_deducted_paise ?? 0),
        repaidPaise: Number(r.repaid_amount_paise),
        outstandingPaise: Number(r.outstanding_paise),
      })),
    });
  }
}
