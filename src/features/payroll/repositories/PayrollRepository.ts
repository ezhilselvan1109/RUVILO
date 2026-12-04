import { nowUtcIso, type BusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import {
  DomainRuleError,
  TenantIsolationError,
  ValidationError,
} from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SQLiteConnection } from '@database/types';
import type { AttendanceStatus } from '@features/attendance/domain/attendancePolicy';
import type { OpenAdvanceAllocationInput } from '@features/advances/domain/advancePolicy';
import type { EmployeeStatus } from '@features/employees/domain/employeePolicy';
import {
  DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
  type OvertimeRateType,
  type ProrationBasis,
  type SalaryStructureHistoryRecord,
  type SalaryType,
} from '@features/salary/domain/salaryPolicy';
import {
  mapSalaryHistoryRow,
  type SalaryHistoryDbRow,
} from '@features/salary/repositories/SalaryStructureRepository';
import {
  assertValidPayrollTransition,
  calculateEmployeePayroll,
  type CalculatedPayrollItemResult,
  type EmployeePayrollSlipSummary,
  type NormalizedPayrollPeriodInput,
  type NormalizedSalaryPaymentInput,
  type PaymentMethod,
  type PayrollAttendanceDayInput,
  type PayrollEmployeeInput,
  type PayrollItemAdjustmentLink,
  type PayrollItemAppliedAdvanceLink,
  type PayrollItemDetailEntry,
  type PayrollItemRecord,
  type PayrollPendingAdjustmentInput,
  type PayrollPeriodDetailResult,
  type PayrollPeriodListResult,
  type PayrollPeriodRecord,
  type PayrollPeriodSummary,
  type PayrollStatus,
  type SalaryPaymentRecord,
  type SalarySlipDetailResult,
} from '../domain/payrollPolicy';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';

interface PayrollPeriodDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  period_label: string;
  period_start_date: string;
  period_end_date: string;
  status: PayrollStatus;
  finalized_at_utc: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

interface PayrollItemDbRow {
  id: string;
  business_id: string;
  payroll_period_id: string;
  employee_id: string;
  employee_name_snapshot: string;
  employee_code_snapshot: string;
  salary_type_snapshot: SalaryType;
  base_amount_snapshot_paise: number;
  allowances_snapshot_paise: number;
  standard_deductions_snapshot_paise: number;
  half_day_ratio_bps_snapshot: number;
  overtime_rate_type_snapshot: OvertimeRateType;
  overtime_rate_value_snapshot: number;
  proration_basis_snapshot: ProrationBasis;
  standard_work_minutes_snapshot: number;
  present_days: number;
  absent_days: number;
  half_days: number;
  paid_leave_days: number;
  unpaid_leave_days: number;
  holiday_days: number;
  overtime_minutes: number;
  basic_earned_paise: number;
  overtime_pay_paise: number;
  gross_pay_paise: number;
  unpaid_deduction_paise: number;
  standard_deduction_paise: number;
  controlled_adjustment_paise: number;
  manual_adjustment_paise: number;
  advance_deduction_paise: number;
  net_payable_paise: number;
  paid_paise: number;
  status: PayrollStatus;
  finalized_at_utc: string | null;
  reversed_at_utc: string | null;
  reversal_reason: string | null;
  reverses_id: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

interface SalaryPaymentDbRow {
  id: string;
  business_id: string;
  payroll_item_id: string;
  employee_id: string;
  payment_date: string;
  payment_method: PaymentMethod;
  amount_paise: number;
  reference_no: string | null;
  notes: string | null;
  status: 'COMPLETED' | 'REVERSED';
  reversed_at_utc: string | null;
  reversal_reason: string | null;
  reverses_id: string | null;
  created_at_utc: string;
  linked_expense_id: string | null;
}

interface PeriodSummaryRow extends PayrollPeriodDbRow {
  item_count: number;
  total_net_payable_paise: number | null;
  total_paid_paise: number | null;
  active_item_count: number;
  reversed_item_count: number;
}

export interface PayrollAdvanceBridge {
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
  ): Promise<unknown>;
  reversePayrollDeductionInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    params: {
      repaymentId: string;
      reason: string;
    }
  ): Promise<unknown>;
}

export type {
  EmployeePayrollSlipSummary,
  PayrollItemAdjustmentLink,
  PayrollItemAppliedAdvanceLink,
  PayrollItemDetailEntry,
  PayrollPeriodDetailResult,
  PayrollPeriodListResult,
  PayrollPeriodSummary,
  SalarySlipDetailResult,
};

function mapPeriodRow(row: PayrollPeriodDbRow): PayrollPeriodRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    ownerId: row.owner_id,
    periodLabel: row.period_label,
    periodStartDate: row.period_start_date as BusinessDate,
    periodEndDate: row.period_end_date as BusinessDate,
    status: row.status,
    finalizedAtUtc: row.finalized_at_utc,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

function mapItemRow(row: PayrollItemDbRow): PayrollItemRecord {
  const net = toMoneyPaise(row.net_payable_paise);
  const paid = toMoneyPaise(row.paid_paise);
  return {
    id: row.id,
    businessId: row.business_id,
    payrollPeriodId: row.payroll_period_id,
    employeeId: row.employee_id,
    employeeNameSnapshot: row.employee_name_snapshot,
    employeeCodeSnapshot: row.employee_code_snapshot,
    salaryTypeSnapshot: row.salary_type_snapshot,
    baseAmountSnapshotPaise: toMoneyPaise(row.base_amount_snapshot_paise),
    allowancesSnapshotPaise: toMoneyPaise(row.allowances_snapshot_paise),
    standardDeductionsSnapshotPaise: toMoneyPaise(row.standard_deductions_snapshot_paise),
    halfDayRatioBpsSnapshot: row.half_day_ratio_bps_snapshot,
    overtimeRateTypeSnapshot: row.overtime_rate_type_snapshot,
    overtimeRateValueSnapshot: row.overtime_rate_value_snapshot,
    prorationBasisSnapshot: row.proration_basis_snapshot,
    standardWorkMinutesSnapshot:
      row.standard_work_minutes_snapshot ?? DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
    presentDays: row.present_days,
    absentDays: row.absent_days,
    halfDays: row.half_days,
    paidLeaveDays: row.paid_leave_days,
    unpaidLeaveDays: row.unpaid_leave_days,
    holidayDays: row.holiday_days,
    overtimeMinutes: row.overtime_minutes,
    basicEarnedPaise: toMoneyPaise(row.basic_earned_paise),
    overtimePayPaise: toMoneyPaise(row.overtime_pay_paise),
    grossPayPaise: toMoneyPaise(row.gross_pay_paise),
    unpaidDeductionPaise: toMoneyPaise(row.unpaid_deduction_paise),
    standardDeductionPaise: toMoneyPaise(row.standard_deduction_paise),
    controlledAdjustmentPaise: toMoneyPaise(row.controlled_adjustment_paise),
    manualAdjustmentPaise: toMoneyPaise(row.manual_adjustment_paise),
    advanceDeductionPaise: toMoneyPaise(row.advance_deduction_paise),
    netPayablePaise: net,
    paidPaise: paid,
    remainingPayablePaise: toMoneyPaise(Math.max(0, net - paid)),
    status: row.status,
    finalizedAtUtc: row.finalized_at_utc,
    reversedAtUtc: row.reversed_at_utc,
    reversalReason: row.reversal_reason,
    reversesId: row.reverses_id,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

function mapSalaryPaymentRow(row: SalaryPaymentDbRow): SalaryPaymentRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    payrollItemId: row.payroll_item_id,
    employeeId: row.employee_id,
    paymentDate: row.payment_date as BusinessDate,
    paymentMethod: row.payment_method,
    amountPaise: toMoneyPaise(row.amount_paise),
    referenceNo: row.reference_no,
    notes: row.notes,
    status: row.status,
    reversedAtUtc: row.reversed_at_utc,
    reversalReason: row.reversal_reason,
    reversesId: row.reverses_id,
    createdAtUtc: row.created_at_utc,
    linkedExpenseId: row.linked_expense_id,
  };
}

export interface PayrollRepository {
  listPeriods(scope: TenantScope): Promise<PayrollPeriodListResult>;
  listEmployeePayrollSlips(
    scope: TenantScope,
    employeeId: string
  ): Promise<EmployeePayrollSlipSummary[]>;
  getPeriodDetail(scope: TenantScope, periodId: string): Promise<PayrollPeriodDetailResult>;
  getSalarySlipDetail(scope: TenantScope, payrollItemId: string): Promise<SalarySlipDetailResult>;
  createAndCalculatePeriodDraft(
    scope: TenantScope,
    params: {
      periodId: string;
      input: NormalizedPayrollPeriodInput;
      nextId: () => Promise<string>;
    }
  ): Promise<PayrollPeriodDetailResult>;
  recalculateDraftPeriod(
    scope: TenantScope,
    params: {
      periodId: string;
      nextId: () => Promise<string>;
    }
  ): Promise<PayrollPeriodDetailResult>;
  updateDraftItemOverrides(
    scope: TenantScope,
    params: {
      payrollItemId: string;
      manualAdjustmentPaise: number;
      manualOvertimePayPaise: number;
      advanceDeductionCapPaise?: number | null;
    }
  ): Promise<PayrollPeriodDetailResult>;
  discardDraftPeriod(scope: TenantScope, periodId: string): Promise<void>;
  finalizePeriod(
    scope: TenantScope,
    params: {
      periodId: string;
      advanceCapsByEmployeeId?: Readonly<Record<string, number>>;
      advanceOverridesByEmployeeId?: Readonly<Record<string, Record<string, number>>>;
      nextId: () => Promise<string>;
    }
  ): Promise<PayrollPeriodDetailResult>;
  recordSalaryPayment(
    scope: TenantScope,
    params: {
      salaryPaymentId: string;
      expenseId: string;
      paymentRecordId: string;
      input: NormalizedSalaryPaymentInput;
    }
  ): Promise<PayrollPeriodDetailResult>;
  reverseSalaryPayment(
    scope: TenantScope,
    params: {
      salaryPaymentId: string;
      reason: string;
    }
  ): Promise<PayrollPeriodDetailResult>;
  reversePayrollItem(
    scope: TenantScope,
    params: {
      payrollItemId: string;
      reason: string;
    }
  ): Promise<PayrollPeriodDetailResult>;
  reversePayrollPeriod(
    scope: TenantScope,
    params: {
      periodId: string;
      reason: string;
    }
  ): Promise<PayrollPeriodDetailResult>;
}

interface BatchCalculationContext {
  employees: PayrollEmployeeInput[];
  historyByEmployee: Map<string, SalaryStructureHistoryRecord[]>;
  attendanceByEmployee: Map<string, PayrollAttendanceDayInput[]>;
  pendingAdjustmentsByEmployee: Map<string, PayrollPendingAdjustmentInput[]>;
  openAdvancesByEmployee: Map<string, OpenAdvanceAllocationInput[]>;
}

export class SQLitePayrollRepository implements PayrollRepository {
  constructor(
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly advanceRepo: PayrollAdvanceBridge,
    private readonly utcNow: () => string = () => nowUtcIso()
  ) {}

  private async verifyBusinessScope(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<{ isArchived: boolean; name: string; currencyCode: string }> {
    const biz = await conn.getFirstAsync<{
      status: 'ACTIVE' | 'ARCHIVED';
      name: string;
      currency_code: string;
    }>(
      `SELECT status, name, currency_code
       FROM businesses
       WHERE id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    if (!biz) {
      throw new TenantIsolationError(
        `Business ${scope.businessId} does not belong to active owner ${scope.ownerId}.`
      );
    }
    return {
      isArchived: biz.status === 'ARCHIVED',
      name: biz.name,
      currencyCode: biz.currency_code,
    };
  }

  private async assertBusinessEditable(conn: SQLiteConnection, scope: TenantScope): Promise<void> {
    const biz = await this.verifyBusinessScope(conn, scope);
    if (biz.isArchived) {
      throw new DomainRuleError(
        'Archived businesses are read-only (OD-001). Payroll cannot be created, modified, finalized, paid, or reversed.'
      );
    }
  }

  private async loadPeriodInScope(
    conn: SQLiteConnection,
    scope: TenantScope,
    periodId: string
  ): Promise<PayrollPeriodDbRow> {
    const row = await conn.getFirstAsync<PayrollPeriodDbRow>(
      `SELECT * FROM payroll_periods
       WHERE id = ? AND business_id = ? AND owner_id = ?;`,
      [periodId.trim(), scope.businessId, scope.ownerId]
    );
    if (!row) {
      throw new TenantIsolationError(
        'Payroll period was not found inside the active owner and business workspace.'
      );
    }
    return row;
  }

  private async loadClosedMonths(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<PeriodMonth[]> {
    const rows = await conn.getAllAsync<{ period_month: PeriodMonth }>(
      `SELECT period_month FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND status = 'CLOSED'
       ORDER BY period_month DESC;`,
      [scope.businessId, scope.ownerId]
    );
    return rows.map((r) => r.period_month);
  }

  private async assertDateNotInClosedMonth(
    conn: SQLiteConnection,
    scope: TenantScope,
    dateIso: BusinessDate,
    actionLabel: string
  ): Promise<void> {
    const month = dateIso.slice(0, 7) as PeriodMonth;
    const row = await conn.getFirstAsync<{ status: string }>(
      `SELECT status FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND period_month = ?;`,
      [scope.businessId, scope.ownerId, month]
    );
    if (row && row.status === 'CLOSED') {
      throw new DomainRuleError(
        `Period ${month} is closed (OD-007). ${actionLabel} is blocked; reopen the period in Month Close (SCR-21) first.`
      );
    }
  }

  /**
   * 5 indexed SQL queries loading all staff, salary revisions, attendance, pending OD-002
   * adjustments, and open advances for the entire business (`NFR-PERF-002`: 100+ employees <= 1.5s).
   */
  private async loadBatchCalculationContext(
    conn: SQLiteConnection,
    scope: TenantScope,
    periodStartDate: BusinessDate,
    periodEndDate: BusinessDate
  ): Promise<BatchCalculationContext> {
    const [empRows, histRows, attRows, adjRows, advRows] = await Promise.all([
      conn.getAllAsync<{
        id: string;
        employee_code: string;
        full_name: string;
        role_title: string | null;
        status: EmployeeStatus;
        joining_date: string;
        exit_date: string | null;
      }>(
        `SELECT id, employee_code, full_name, role_title, status, joining_date, exit_date
         FROM employees
         WHERE business_id = ? AND owner_id = ?
         ORDER BY full_name ASC, employee_code ASC;`,
        [scope.businessId, scope.ownerId]
      ),
      conn.getAllAsync<SalaryHistoryDbRow>(
        `SELECT * FROM salary_structure_history
         WHERE business_id = ?
         ORDER BY employee_id ASC, version_number ASC;`,
        [scope.businessId]
      ),
      conn.getAllAsync<{
        employee_id: string;
        attendance_date: string;
        status: AttendanceStatus;
        is_paid: number;
        overtime_minutes: number;
      }>(
        `SELECT employee_id, attendance_date, status, is_paid, overtime_minutes
         FROM attendance
         WHERE business_id = ? AND attendance_date >= ? AND attendance_date <= ?
         ORDER BY employee_id ASC, attendance_date ASC;`,
        [scope.businessId, periodStartDate, periodEndDate]
      ),
      conn.getAllAsync<{
        id: string;
        employee_id: string;
        adjustment_amount_paise: number;
        reason: string;
        attendance_date: string;
      }>(
        `SELECT pa.id, pa.employee_id, pa.adjustment_amount_paise, pa.reason, ach.attendance_date
         FROM payroll_adjustments pa
         INNER JOIN attendance_correction_history ach
           ON ach.id = pa.attendance_correction_id AND ach.business_id = pa.business_id
         WHERE pa.business_id = ? AND pa.status = 'PENDING'
         ORDER BY ach.attendance_date ASC, pa.created_at_utc ASC;`,
        [scope.businessId]
      ),
      conn.getAllAsync<{
        id: string;
        employee_id: string;
        issue_date: string;
        created_at_utc: string;
        outstanding_paise: number;
      }>(
        `SELECT id, employee_id, issue_date, created_at_utc, outstanding_paise
         FROM salary_advances
         WHERE business_id = ?
           AND status IN ('CREATED', 'PARTIALLY_REPAID')
           AND outstanding_paise > 0
         ORDER BY issue_date ASC, created_at_utc ASC, id ASC;`,
        [scope.businessId]
      ),
    ]);

    const employees: PayrollEmployeeInput[] = empRows.map((r) => ({
      id: r.id,
      employeeCode: r.employee_code,
      fullName: r.full_name,
      roleTitle: r.role_title,
      status: r.status,
      joiningDate: r.joining_date as BusinessDate,
      exitDate: (r.exit_date ?? null) as BusinessDate | null,
    }));

    const historyByEmployee = new Map<string, SalaryStructureHistoryRecord[]>();
    for (const row of histRows) {
      const mapped = mapSalaryHistoryRow(row);
      const bucket = historyByEmployee.get(mapped.employeeId);
      if (bucket) bucket.push(mapped);
      else historyByEmployee.set(mapped.employeeId, [mapped]);
    }

    const attendanceByEmployee = new Map<string, PayrollAttendanceDayInput[]>();
    for (const row of attRows) {
      const mapped: PayrollAttendanceDayInput = {
        attendanceDate: row.attendance_date as BusinessDate,
        status: row.status,
        isPaid: row.is_paid === 1,
        overtimeMinutes: row.overtime_minutes,
      };
      const bucket = attendanceByEmployee.get(row.employee_id);
      if (bucket) bucket.push(mapped);
      else attendanceByEmployee.set(row.employee_id, [mapped]);
    }

    const pendingAdjustmentsByEmployee = new Map<string, PayrollPendingAdjustmentInput[]>();
    for (const row of adjRows) {
      const mapped: PayrollPendingAdjustmentInput = {
        id: row.id,
        amountPaise: row.adjustment_amount_paise,
        reason: row.reason,
        attendanceDate: row.attendance_date as BusinessDate,
      };
      const bucket = pendingAdjustmentsByEmployee.get(row.employee_id);
      if (bucket) bucket.push(mapped);
      else pendingAdjustmentsByEmployee.set(row.employee_id, [mapped]);
    }

    const openAdvancesByEmployee = new Map<string, OpenAdvanceAllocationInput[]>();
    for (const row of advRows) {
      const mapped: OpenAdvanceAllocationInput = {
        advanceId: row.id,
        issueDate: row.issue_date as BusinessDate,
        createdAtUtc: row.created_at_utc,
        outstandingPaise: toMoneyPaise(row.outstanding_paise),
      };
      const bucket = openAdvancesByEmployee.get(row.employee_id);
      if (bucket) bucket.push(mapped);
      else openAdvancesByEmployee.set(row.employee_id, [mapped]);
    }

    return {
      employees,
      historyByEmployee,
      attendanceByEmployee,
      pendingAdjustmentsByEmployee,
      openAdvancesByEmployee,
    };
  }

  private async buildPeriodDetailInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    periodRow: PayrollPeriodDbRow,
    bizMeta: { isArchived: boolean }
  ): Promise<PayrollPeriodDetailResult> {
    const period = mapPeriodRow(periodRow);
    const [closedMonths, itemRows, paymentRows, appliedAdjRows, appliedAdvRows, ctx] =
      await Promise.all([
        this.loadClosedMonths(conn, scope),
        conn.getAllAsync<PayrollItemDbRow>(
          `SELECT * FROM payroll_items
           WHERE business_id = ? AND payroll_period_id = ?
           ORDER BY employee_name_snapshot ASC, employee_code_snapshot ASC;`,
          [scope.businessId, period.id]
        ),
        conn.getAllAsync<SalaryPaymentDbRow>(
          `SELECT sp.*,
                  (SELECT e.id FROM expense_transactions e
                   WHERE e.salary_payment_id = sp.id AND e.business_id = sp.business_id
                   LIMIT 1) AS linked_expense_id
           FROM salary_payments sp
           INNER JOIN payroll_items pi ON pi.id = sp.payroll_item_id AND pi.business_id = sp.business_id
           WHERE sp.business_id = ? AND pi.payroll_period_id = ?
           ORDER BY sp.payment_date DESC, sp.created_at_utc DESC;`,
          [scope.businessId, period.id]
        ),
        conn.getAllAsync<{
          id: string;
          target_payroll_item_id: string | null;
          adjustment_amount_paise: number;
          reason: string;
          status: 'PENDING' | 'APPLIED' | 'CANCELLED';
          attendance_date: string;
        }>(
          `SELECT pa.id, pa.target_payroll_item_id, pa.adjustment_amount_paise, pa.reason, pa.status, ach.attendance_date
           FROM payroll_adjustments pa
           INNER JOIN attendance_correction_history ach
             ON ach.id = pa.attendance_correction_id AND ach.business_id = pa.business_id
           WHERE pa.business_id = ?
             AND pa.target_payroll_item_id IN (
               SELECT id FROM payroll_items WHERE business_id = ? AND payroll_period_id = ?
             )
           ORDER BY ach.attendance_date ASC;`,
          [scope.businessId, scope.businessId, period.id]
        ),
        conn.getAllAsync<{
          repayment_id: string;
          payroll_item_id: string;
          salary_advance_id: string;
          issue_date: string;
          amount_paise: number;
          status: 'APPLIED' | 'REVERSED';
          notes: string | null;
        }>(
          `SELECT ar.id AS repayment_id,
                  ar.payroll_item_id,
                  ar.salary_advance_id,
                  sa.issue_date,
                  ar.amount_paise,
                  ar.status,
                  ar.notes
           FROM advance_repayments ar
           INNER JOIN salary_advances sa
             ON sa.id = ar.salary_advance_id AND sa.business_id = ar.business_id
           WHERE ar.business_id = ?
             AND ar.repayment_source = 'PAYROLL_DEDUCTION'
             AND ar.payroll_item_id IN (
               SELECT id FROM payroll_items WHERE business_id = ? AND payroll_period_id = ?
             )
           ORDER BY sa.issue_date ASC, ar.created_at_utc ASC;`,
          [scope.businessId, scope.businessId, period.id]
        ),
        this.loadBatchCalculationContext(
          conn,
          scope,
          period.periodStartDate,
          period.periodEndDate
        ),
      ]);

    const employeeById = new Map(ctx.employees.map((e) => [e.id, e]));
    const paymentsByItem = new Map<string, SalaryPaymentRecord[]>();
    for (const row of paymentRows) {
      const mapped = mapSalaryPaymentRow(row);
      const list = paymentsByItem.get(mapped.payrollItemId);
      if (list) list.push(mapped);
      else paymentsByItem.set(mapped.payrollItemId, [mapped]);
    }

    const appliedAdjByItem = new Map<string, PayrollItemAdjustmentLink[]>();
    for (const row of appliedAdjRows) {
      if (!row.target_payroll_item_id) continue;
      const mapped: PayrollItemAdjustmentLink = {
        id: row.id,
        attendanceDate: row.attendance_date as BusinessDate,
        amountPaise: toMoneyPaise(row.adjustment_amount_paise),
        reason: row.reason,
        status: row.status,
      };
      const list = appliedAdjByItem.get(row.target_payroll_item_id);
      if (list) list.push(mapped);
      else appliedAdjByItem.set(row.target_payroll_item_id, [mapped]);
    }

    const appliedAdvByItem = new Map<string, PayrollItemAppliedAdvanceLink[]>();
    for (const row of appliedAdvRows) {
      const mapped: PayrollItemAppliedAdvanceLink = {
        repaymentId: row.repayment_id,
        salaryAdvanceId: row.salary_advance_id,
        issueDate: row.issue_date as BusinessDate,
        amountPaise: toMoneyPaise(row.amount_paise),
        status: row.status,
        notes: row.notes,
      };
      const list = appliedAdvByItem.get(row.payroll_item_id);
      if (list) list.push(mapped);
      else appliedAdvByItem.set(row.payroll_item_id, [mapped]);
    }

    const items: PayrollItemDetailEntry[] = [];
    const includedEmployeeIds = new Set<string>();
    let grossTotal = 0;
    let advTotal = 0;
    let netTotal = 0;
    let paidTotal = 0;
    let remainingTotal = 0;

    for (const rawItem of itemRows) {
      const item = mapItemRow(rawItem);
      includedEmployeeIds.add(item.employeeId);
      const emp = employeeById.get(item.employeeId);
      const pendingAdj = ctx.pendingAdjustmentsByEmployee.get(item.employeeId) ?? [];
      const openAdv = ctx.openAdvancesByEmployee.get(item.employeeId) ?? [];

      const computedMeta: CalculatedPayrollItemResult | null = emp
        ? calculateEmployeePayroll({
            employee: emp,
            periodStartDate: period.periodStartDate,
            periodEndDate: period.periodEndDate,
            salaryHistory: ctx.historyByEmployee.get(item.employeeId) ?? [],
            attendanceRecords: ctx.attendanceByEmployee.get(item.employeeId) ?? [],
            pendingAdjustments: pendingAdj,
            openAdvances: openAdv,
            manualAdjustmentPaise: item.manualAdjustmentPaise,
            manualOvertimePayPaise:
              item.overtimeRateTypeSnapshot === 'MANUAL' ? item.overtimePayPaise : 0,
          })
        : null;

      const isDraft = item.status === 'DRAFT' || item.status === 'CALCULATED';
      const draftBlockedReasons = isDraft ? [...(computedMeta?.blockedForFinalizationReasons ?? [])] : [];
      if (isDraft && item.netPayablePaise < 0 && !draftBlockedReasons.some((r) => r.includes('W3-Q7'))) {
        draftBlockedReasons.push(
          'Net payable cannot be negative at finalization (W3-Q7). Review deductions or adjustments.'
        );
      }

      const proratedAllowancesPaise = toMoneyPaise(
        Math.max(0, item.grossPayPaise - item.basicEarnedPaise - item.overtimePayPaise)
      );

      if (item.status !== 'REVERSED' && item.status !== 'CANCELLED') {
        grossTotal += item.grossPayPaise;
        advTotal += item.advanceDeductionPaise;
        netTotal += item.netPayablePaise;
        paidTotal += item.paidPaise;
        remainingTotal += item.remainingPayablePaise;
      }

      items.push({
        item,
        segments: computedMeta?.segments ?? [],
        proratedAllowancesPaise,
        unmarkedActiveDates: isDraft ? computedMeta?.unmarkedActiveDates ?? [] : [],
        hasMonthlySegment:
          computedMeta?.hasMonthlySegment ?? item.salaryTypeSnapshot === 'MONTHLY',
        blockedForFinalizationReasons: draftBlockedReasons,
        adjustments: isDraft
          ? pendingAdj.map((a) => ({
              id: a.id,
              attendanceDate: a.attendanceDate,
              amountPaise: toMoneyPaise(a.amountPaise),
              reason: a.reason,
              status: 'PENDING' as const,
            }))
          : appliedAdjByItem.get(item.id) ?? [],
        openAdvances: isDraft ? openAdv : [],
        appliedAdvances: appliedAdvByItem.get(item.id) ?? [],
        payments: paymentsByItem.get(item.id) ?? [],
      });
    }

    const ineligibleEmployees: PayrollPeriodDetailResult['ineligibleEmployees'] = [];
    if (period.status === 'DRAFT' || period.status === 'CALCULATED') {
      for (const emp of ctx.employees) {
        if (includedEmployeeIds.has(emp.id)) continue;
        const preview = calculateEmployeePayroll({
          employee: emp,
          periodStartDate: period.periodStartDate,
          periodEndDate: period.periodEndDate,
          salaryHistory: ctx.historyByEmployee.get(emp.id) ?? [],
          attendanceRecords: ctx.attendanceByEmployee.get(emp.id) ?? [],
          pendingAdjustments: [],
          openAdvances: [],
        });
        if (!preview.eligible && preview.ineligibleReason) {
          ineligibleEmployees.push({
            employeeId: emp.id,
            employeeName: emp.fullName,
            employeeCode: emp.employeeCode,
            reason: preview.ineligibleReason,
          });
        }
      }
    }

    return {
      isArchivedBusiness: bizMeta.isArchived,
      closedMonths,
      period,
      items,
      ineligibleEmployees,
      totals: {
        itemCount: items.length,
        grossPayPaise: toMoneyPaise(grossTotal),
        advanceDeductionPaise: toMoneyPaise(advTotal),
        netPayablePaise: toMoneyPaise(netTotal),
        paidPaise: toMoneyPaise(paidTotal),
        remainingPayablePaise: toMoneyPaise(remainingTotal),
      },
    };
  }

  private async insertCalculatedItemInConn(
    conn: SQLiteConnection,
    params: {
      itemId: string;
      businessId: string;
      periodId: string;
      calc: CalculatedPayrollItemResult;
      now: string;
    }
  ): Promise<void> {
    const snap = params.calc.periodEndSnapshot!;
    await conn.runAsync(
      `INSERT INTO payroll_items (
        id, business_id, payroll_period_id, employee_id,
        employee_name_snapshot, employee_code_snapshot,
        salary_type_snapshot, base_amount_snapshot_paise,
        allowances_snapshot_paise, standard_deductions_snapshot_paise,
        half_day_ratio_bps_snapshot, overtime_rate_type_snapshot,
        overtime_rate_value_snapshot, proration_basis_snapshot,
        standard_work_minutes_snapshot,
        present_days, absent_days, half_days, paid_leave_days,
        unpaid_leave_days, holiday_days, overtime_minutes,
        basic_earned_paise, overtime_pay_paise, gross_pay_paise,
        unpaid_deduction_paise, standard_deduction_paise,
        controlled_adjustment_paise, manual_adjustment_paise,
        advance_deduction_paise, net_payable_paise, paid_paise,
        status, finalized_at_utc, reversed_at_utc, reversal_reason,
        reverses_id, created_at_utc, updated_at_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'CALCULATED', NULL, NULL, NULL, NULL, ?, ?);`,
      [
        params.itemId,
        params.businessId,
        params.periodId,
        params.calc.employeeId,
        params.calc.employeeNameSnapshot,
        params.calc.employeeCodeSnapshot,
        snap.salaryType,
        snap.baseAmountPaise,
        snap.allowancesPaise,
        snap.standardDeductionsPaise,
        snap.halfDayRatioBps,
        snap.overtimeRateType,
        snap.overtimeRateValue,
        snap.prorationBasis,
        snap.standardWorkMinutesPerDay,
        params.calc.presentDays,
        params.calc.absentDays,
        params.calc.halfDays,
        params.calc.paidLeaveDays,
        params.calc.unpaidLeaveDays,
        params.calc.holidayDays,
        params.calc.overtimeMinutes,
        params.calc.basicEarnedPaise,
        params.calc.overtimePayPaise,
        params.calc.grossPayPaise,
        params.calc.unpaidDeductionPaise,
        params.calc.standardDeductionPaise,
        params.calc.controlledAdjustmentPaise,
        params.calc.manualAdjustmentPaise,
        params.calc.advanceDeductionPaise,
        params.calc.netPayablePaise,
        params.now,
        params.now,
      ]
    );
  }

  private async updateDraftCalculatedItemInConn(
    conn: SQLiteConnection,
    params: {
      itemId: string;
      businessId: string;
      calc: CalculatedPayrollItemResult;
      now: string;
    }
  ): Promise<void> {
    const snap = params.calc.periodEndSnapshot!;
    await conn.runAsync(
      `UPDATE payroll_items
       SET employee_name_snapshot = ?,
           employee_code_snapshot = ?,
           salary_type_snapshot = ?,
           base_amount_snapshot_paise = ?,
           allowances_snapshot_paise = ?,
           standard_deductions_snapshot_paise = ?,
           half_day_ratio_bps_snapshot = ?,
           overtime_rate_type_snapshot = ?,
           overtime_rate_value_snapshot = ?,
           proration_basis_snapshot = ?,
           standard_work_minutes_snapshot = ?,
           present_days = ?,
           absent_days = ?,
           half_days = ?,
           paid_leave_days = ?,
           unpaid_leave_days = ?,
           holiday_days = ?,
           overtime_minutes = ?,
           basic_earned_paise = ?,
           overtime_pay_paise = ?,
           gross_pay_paise = ?,
           unpaid_deduction_paise = ?,
           standard_deduction_paise = ?,
           controlled_adjustment_paise = ?,
           manual_adjustment_paise = ?,
           advance_deduction_paise = ?,
           net_payable_paise = ?,
           status = 'CALCULATED',
           updated_at_utc = ?
       WHERE id = ? AND business_id = ? AND status IN ('DRAFT', 'CALCULATED');`,
      [
        params.calc.employeeNameSnapshot,
        params.calc.employeeCodeSnapshot,
        snap.salaryType,
        snap.baseAmountPaise,
        snap.allowancesPaise,
        snap.standardDeductionsPaise,
        snap.halfDayRatioBps,
        snap.overtimeRateType,
        snap.overtimeRateValue,
        snap.prorationBasis,
        snap.standardWorkMinutesPerDay,
        params.calc.presentDays,
        params.calc.absentDays,
        params.calc.halfDays,
        params.calc.paidLeaveDays,
        params.calc.unpaidLeaveDays,
        params.calc.holidayDays,
        params.calc.overtimeMinutes,
        params.calc.basicEarnedPaise,
        params.calc.overtimePayPaise,
        params.calc.grossPayPaise,
        params.calc.unpaidDeductionPaise,
        params.calc.standardDeductionPaise,
        params.calc.controlledAdjustmentPaise,
        params.calc.manualAdjustmentPaise,
        params.calc.advanceDeductionPaise,
        params.calc.netPayablePaise,
        params.now,
        params.itemId,
        params.businessId,
      ]
    );
  }

  private async syncPeriodStatusFromItemsInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    periodId: string,
    now: string
  ): Promise<void> {
    const items = await conn.getAllAsync<{
      status: PayrollStatus;
      net_payable_paise: number;
      paid_paise: number;
    }>(
      `SELECT status, net_payable_paise, paid_paise
       FROM payroll_items
       WHERE business_id = ? AND payroll_period_id = ?;`,
      [scope.businessId, periodId]
    );

    const liveItems = items.filter((i) => i.status !== 'CANCELLED' && i.status !== 'REVERSED');
    let nextPeriodStatus: PayrollStatus;
    if (liveItems.length === 0) {
      nextPeriodStatus = 'CANCELLED';
    } else {
      const anyPaid = liveItems.some(
        (i) =>
          i.paid_paise > 0 || i.status === 'PARTIALLY_PAID' || i.status === 'FULLY_PAID'
      );
      const allSettled = liveItems.every(
        (i) => i.status === 'FULLY_PAID' || i.paid_paise >= i.net_payable_paise
      );
      if (!anyPaid) {
        nextPeriodStatus = 'FINALIZED';
      } else if (allSettled) {
        nextPeriodStatus = 'FULLY_PAID';
      } else {
        nextPeriodStatus = 'PARTIALLY_PAID';
      }
    }

    await conn.runAsync(
      `UPDATE payroll_periods
       SET status = ?, updated_at_utc = ?
       WHERE id = ? AND business_id = ? AND owner_id = ?;`,
      [nextPeriodStatus, now, periodId, scope.businessId, scope.ownerId]
    );
  }

  async listPeriods(rawScope: TenantScope): Promise<PayrollPeriodListResult> {
    const scope = assertValidTenantScope(rawScope);
    const biz = await this.verifyBusinessScope(this.db, scope);
    const rows = await this.db.getAllAsync<PeriodSummaryRow>(
      `SELECT pp.*,
              COUNT(pi.id) AS item_count,
              SUM(CASE WHEN pi.status NOT IN ('REVERSED', 'CANCELLED') THEN pi.net_payable_paise ELSE 0 END) AS total_net_payable_paise,
              SUM(CASE WHEN pi.status NOT IN ('REVERSED', 'CANCELLED') THEN pi.paid_paise ELSE 0 END) AS total_paid_paise,
              SUM(CASE WHEN pi.status NOT IN ('REVERSED', 'CANCELLED') THEN 1 ELSE 0 END) AS active_item_count,
              SUM(CASE WHEN pi.status = 'REVERSED' THEN 1 ELSE 0 END) AS reversed_item_count
       FROM payroll_periods pp
       LEFT JOIN payroll_items pi
         ON pi.payroll_period_id = pp.id AND pi.business_id = pp.business_id
       WHERE pp.business_id = ? AND pp.owner_id = ?
       GROUP BY pp.id
       ORDER BY pp.period_start_date DESC, pp.created_at_utc DESC;`,
      [scope.businessId, scope.ownerId]
    );

    return {
      isArchivedBusiness: biz.isArchived,
      items: rows.map((row) => {
        const net = Number(row.total_net_payable_paise ?? 0);
        const paid = Number(row.total_paid_paise ?? 0);
        return {
          period: mapPeriodRow(row),
          itemCount: row.item_count,
          activeItemCount: row.active_item_count ?? 0,
          reversedItemCount: row.reversed_item_count ?? 0,
          totalNetPayablePaise: toMoneyPaise(net),
          totalPaidPaise: toMoneyPaise(paid),
          totalRemainingPayablePaise: toMoneyPaise(Math.max(0, net - paid)),
        };
      }),
    };
  }

  async listEmployeePayrollSlips(
    rawScope: TenantScope,
    employeeId: string
  ): Promise<EmployeePayrollSlipSummary[]> {
    const scope = assertValidTenantScope(rawScope);
    await this.verifyBusinessScope(this.db, scope);
    const trimmedId = employeeId.trim();
    if (!trimmedId) {
      throw new ValidationError('Employee ID is required.');
    }

    const rows = await this.db.getAllAsync<{
      payroll_item_id: string;
      payroll_period_id: string;
      period_label: string;
      period_start_date: string;
      period_end_date: string;
      salary_type_snapshot: SalaryType;
      net_payable_paise: number;
      paid_paise: number;
      status: PayrollStatus;
      finalized_at_utc: string | null;
    }>(
      `SELECT pi.id AS payroll_item_id,
              pi.payroll_period_id,
              pp.period_label,
              pp.period_start_date,
              pp.period_end_date,
              pi.salary_type_snapshot,
              pi.net_payable_paise,
              pi.paid_paise,
              pi.status,
              pi.finalized_at_utc
       FROM payroll_items pi
       INNER JOIN payroll_periods pp
         ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
       WHERE pi.business_id = ?
         AND pp.owner_id = ?
         AND pi.employee_id = ?
         AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REVERSED')
       ORDER BY pp.period_start_date DESC, pi.created_at_utc DESC;`,
      [scope.businessId, scope.ownerId, trimmedId]
    );

    return rows.map((row) => ({
      payrollItemId: row.payroll_item_id,
      payrollPeriodId: row.payroll_period_id,
      periodLabel: row.period_label,
      periodStartDate: row.period_start_date as BusinessDate,
      periodEndDate: row.period_end_date as BusinessDate,
      salaryTypeSnapshot: row.salary_type_snapshot,
      netPayablePaise: toMoneyPaise(row.net_payable_paise),
      paidPaise: toMoneyPaise(row.paid_paise),
      remainingPayablePaise: toMoneyPaise(Math.max(0, row.net_payable_paise - row.paid_paise)),
      status: row.status,
      finalizedAtUtc: row.finalized_at_utc,
    }));
  }

  async getPeriodDetail(
    rawScope: TenantScope,
    periodId: string
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const bizMeta = await this.verifyBusinessScope(this.db, scope);
    const periodRow = await this.loadPeriodInScope(this.db, scope, periodId);
    return this.buildPeriodDetailInConn(this.db, scope, periodRow, bizMeta);
  }

  async getSalarySlipDetail(
    rawScope: TenantScope,
    payrollItemId: string
  ): Promise<SalarySlipDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const bizMeta = await this.verifyBusinessScope(this.db, scope);
    const itemRow = await this.db.getFirstAsync<{ payroll_period_id: string }>(
      `SELECT pi.payroll_period_id
       FROM payroll_items pi
       INNER JOIN payroll_periods pp
         ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
       WHERE pi.id = ? AND pi.business_id = ? AND pp.owner_id = ?;`,
      [payrollItemId.trim(), scope.businessId, scope.ownerId]
    );
    if (!itemRow) {
      throw new TenantIsolationError(
        'Salary slip record was not found inside the active business workspace.'
      );
    }

    const detail = await this.getPeriodDetail(scope, itemRow.payroll_period_id);
    const entry = detail.items.find((i) => i.item.id === payrollItemId.trim());
    if (!entry) {
      throw new DomainRuleError('Salary slip entry could not be resolved.');
    }

    return {
      isArchivedBusiness: detail.isArchivedBusiness,
      businessName: bizMeta.name,
      currencyCode: bizMeta.currencyCode,
      closedMonths: detail.closedMonths,
      period: detail.period,
      entry,
    };
  }

  async createAndCalculatePeriodDraft(
    rawScope: TenantScope,
    params: {
      periodId: string;
      input: NormalizedPayrollPeriodInput;
      nextId: () => Promise<string>;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);

      const overlapping = await conn.getFirstAsync<{
        period_label: string;
        status: PayrollStatus;
      }>(
        `SELECT period_label, status
         FROM payroll_periods
         WHERE business_id = ?
           AND owner_id = ?
           AND status NOT IN ('CANCELLED', 'REVERSED')
           AND period_start_date <= ?
           AND period_end_date >= ?
         LIMIT 1;`,
        [
          scope.businessId,
          scope.ownerId,
          params.input.periodEndDate,
          params.input.periodStartDate,
        ]
      );
      if (overlapping) {
        throw new DomainRuleError(
          `Payroll period overlaps with existing ${overlapping.status} period "${overlapping.period_label}".`
        );
      }

      const exactReversed = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM payroll_periods
         WHERE business_id = ? AND period_start_date = ? AND period_end_date = ?;`,
        [scope.businessId, params.input.periodStartDate, params.input.periodEndDate]
      );
      if (exactReversed) {
        throw new DomainRuleError(
          'An audited historical payroll period already exists for those exact dates.'
        );
      }

      const ctx = await this.loadBatchCalculationContext(
        conn,
        scope,
        params.input.periodStartDate,
        params.input.periodEndDate
      );

      const calculatedEligible: Array<{ itemId: string; calc: CalculatedPayrollItemResult }> = [];
      for (const emp of ctx.employees) {
        const calc = calculateEmployeePayroll({
          employee: emp,
          periodStartDate: params.input.periodStartDate,
          periodEndDate: params.input.periodEndDate,
          salaryHistory: ctx.historyByEmployee.get(emp.id) ?? [],
          attendanceRecords: ctx.attendanceByEmployee.get(emp.id) ?? [],
          pendingAdjustments: ctx.pendingAdjustmentsByEmployee.get(emp.id) ?? [],
          openAdvances: ctx.openAdvancesByEmployee.get(emp.id) ?? [],
        });
        if (calc.eligible) {
          calculatedEligible.push({
            itemId: await params.nextId(),
            calc,
          });
        }
      }

      const initialStatus: PayrollStatus =
        calculatedEligible.length > 0 ? 'CALCULATED' : 'DRAFT';

      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?);`,
        [
          params.periodId,
          scope.businessId,
          scope.ownerId,
          params.input.periodLabel,
          params.input.periodStartDate,
          params.input.periodEndDate,
          initialStatus,
          now,
          now,
        ]
      );

      for (const row of calculatedEligible) {
        await this.insertCalculatedItemInConn(conn, {
          itemId: row.itemId,
          businessId: scope.businessId,
          periodId: params.periodId,
          calc: row.calc,
          now,
        });
      }

      const periodRow = await this.loadPeriodInScope(conn, scope, params.periodId);
      return this.buildPeriodDetailInConn(conn, scope, periodRow, { isArchived: false });
    });
  }

  async recalculateDraftPeriod(
    rawScope: TenantScope,
    params: {
      periodId: string;
      nextId: () => Promise<string>;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);
      const periodRow = await this.loadPeriodInScope(conn, scope, params.periodId);
      if (periodRow.status !== 'DRAFT' && periodRow.status !== 'CALCULATED') {
        throw new DomainRuleError(
          `Only DRAFT or CALCULATED periods can be recalculated (current status: ${periodRow.status}).`
        );
      }

      const startDate = periodRow.period_start_date as BusinessDate;
      const endDate = periodRow.period_end_date as BusinessDate;
      const [existingRows, ctx] = await Promise.all([
        conn.getAllAsync<PayrollItemDbRow>(
          `SELECT * FROM payroll_items
           WHERE business_id = ? AND payroll_period_id = ?;`,
          [scope.businessId, periodRow.id]
        ),
        this.loadBatchCalculationContext(conn, scope, startDate, endDate),
      ]);

      const existingByEmp = new Map(existingRows.map((r) => [r.employee_id, r]));
      const processedEmpIds = new Set<string>();
      let eligibleCount = 0;

      for (const emp of ctx.employees) {
        const prev = existingByEmp.get(emp.id);
        const calc = calculateEmployeePayroll({
          employee: emp,
          periodStartDate: startDate,
          periodEndDate: endDate,
          salaryHistory: ctx.historyByEmployee.get(emp.id) ?? [],
          attendanceRecords: ctx.attendanceByEmployee.get(emp.id) ?? [],
          pendingAdjustments: ctx.pendingAdjustmentsByEmployee.get(emp.id) ?? [],
          openAdvances: ctx.openAdvancesByEmployee.get(emp.id) ?? [],
          manualAdjustmentPaise: prev?.manual_adjustment_paise ?? 0,
          manualOvertimePayPaise:
            prev?.overtime_rate_type_snapshot === 'MANUAL' ? prev.overtime_pay_paise : 0,
        });

        if (calc.eligible) {
          eligibleCount += 1;
          processedEmpIds.add(emp.id);
          if (prev) {
            await this.updateDraftCalculatedItemInConn(conn, {
              itemId: prev.id,
              businessId: scope.businessId,
              calc,
              now,
            });
          } else {
            await this.insertCalculatedItemInConn(conn, {
              itemId: await params.nextId(),
              businessId: scope.businessId,
              periodId: periodRow.id,
              calc,
              now,
            });
          }
        }
      }

      for (const prev of existingRows) {
        if (!processedEmpIds.has(prev.employee_id)) {
          await conn.runAsync(
            `DELETE FROM payroll_items
             WHERE id = ? AND business_id = ? AND status IN ('DRAFT', 'CALCULATED');`,
            [prev.id, scope.businessId]
          );
        }
      }

      const nextStatus: PayrollStatus = eligibleCount > 0 ? 'CALCULATED' : 'DRAFT';
      await conn.runAsync(
        `UPDATE payroll_periods
         SET status = ?, updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [nextStatus, now, periodRow.id, scope.businessId, scope.ownerId]
      );

      const refreshed = await this.loadPeriodInScope(conn, scope, periodRow.id);
      return this.buildPeriodDetailInConn(conn, scope, refreshed, { isArchived: false });
    });
  }

  async updateDraftItemOverrides(
    rawScope: TenantScope,
    params: {
      payrollItemId: string;
      manualAdjustmentPaise: number;
      manualOvertimePayPaise: number;
      advanceDeductionCapPaise?: number | null;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);

      const existing = await conn.getFirstAsync<PayrollItemDbRow>(
        `SELECT pi.*
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pi.id = ? AND pi.business_id = ? AND pp.owner_id = ?;`,
        [params.payrollItemId.trim(), scope.businessId, scope.ownerId]
      );
      if (!existing) {
        throw new TenantIsolationError(
          'Payroll draft item was not found in the active business workspace.'
        );
      }
      if (existing.status !== 'DRAFT' && existing.status !== 'CALCULATED') {
        throw new DomainRuleError(
          'Cannot edit adjustments or deductions after payroll has been finalized.'
        );
      }

      const periodRow = await this.loadPeriodInScope(conn, scope, existing.payroll_period_id);
      const startDate = periodRow.period_start_date as BusinessDate;
      const endDate = periodRow.period_end_date as BusinessDate;
      const ctx = await this.loadBatchCalculationContext(conn, scope, startDate, endDate);
      const emp = ctx.employees.find((e) => e.id === existing.employee_id);
      if (!emp) {
        throw new DomainRuleError('Employee record missing for draft recalculation.');
      }

      const calc = calculateEmployeePayroll({
        employee: emp,
        periodStartDate: startDate,
        periodEndDate: endDate,
        salaryHistory: ctx.historyByEmployee.get(emp.id) ?? [],
        attendanceRecords: ctx.attendanceByEmployee.get(emp.id) ?? [],
        pendingAdjustments: ctx.pendingAdjustmentsByEmployee.get(emp.id) ?? [],
        openAdvances: ctx.openAdvancesByEmployee.get(emp.id) ?? [],
        manualAdjustmentPaise: params.manualAdjustmentPaise,
        manualOvertimePayPaise: params.manualOvertimePayPaise,
        advanceDeductionCapPaise: params.advanceDeductionCapPaise,
      });
      if (!calc.eligible) {
        throw new DomainRuleError(calc.ineligibleReason ?? 'Employee is not eligible in this period.');
      }

      await this.updateDraftCalculatedItemInConn(conn, {
        itemId: existing.id,
        businessId: scope.businessId,
        calc,
        now,
      });

      return this.buildPeriodDetailInConn(conn, scope, periodRow, { isArchived: false });
    });
  }

  async discardDraftPeriod(rawScope: TenantScope, periodId: string): Promise<void> {
    const scope = assertValidTenantScope(rawScope);

    await this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);
      const periodRow = await this.loadPeriodInScope(conn, scope, periodId);
      if (periodRow.status !== 'DRAFT' && periodRow.status !== 'CALCULATED') {
        throw new DomainRuleError(
          `Only unfinalized DRAFT or CALCULATED periods can be discarded cleanly (W3-Q8). Use Reversal for ${periodRow.status} periods.`
        );
      }

      const finalizedChild = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM payroll_items
         WHERE business_id = ?
           AND payroll_period_id = ?
           AND status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REVERSED')
         LIMIT 1;`,
        [scope.businessId, periodRow.id]
      );
      if (finalizedChild) {
        throw new DomainRuleError(
          'Cannot discard payroll period because finalized or reversed items exist.'
        );
      }

      await conn.runAsync(
        `DELETE FROM payroll_items WHERE business_id = ? AND payroll_period_id = ?;`,
        [scope.businessId, periodRow.id]
      );
      await conn.runAsync(
        `DELETE FROM payroll_periods WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [periodRow.id, scope.businessId, scope.ownerId]
      );
    });
  }

  async finalizePeriod(
    rawScope: TenantScope,
    params: {
      periodId: string;
      advanceCapsByEmployeeId?: Readonly<Record<string, number>>;
      advanceOverridesByEmployeeId?: Readonly<Record<string, Record<string, number>>>;
      nextId: () => Promise<string>;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);
      const periodRow = await this.loadPeriodInScope(conn, scope, params.periodId);

      if (periodRow.status !== 'DRAFT' && periodRow.status !== 'CALCULATED') {
        throw new DomainRuleError(
          `Payroll period "${periodRow.period_label}" is already ${periodRow.status} and cannot be finalized again.`
        );
      }

      const startDate = periodRow.period_start_date as BusinessDate;
      const endDate = periodRow.period_end_date as BusinessDate;

      const existingRows = await conn.getAllAsync<PayrollItemDbRow>(
        `SELECT * FROM payroll_items
         WHERE business_id = ? AND payroll_period_id = ?
         ORDER BY employee_name_snapshot ASC;`,
        [scope.businessId, periodRow.id]
      );
      if (existingRows.length === 0) {
        throw new DomainRuleError(
          'Cannot finalize an empty payroll period with zero eligible employees.'
        );
      }

      const ctx = await this.loadBatchCalculationContext(conn, scope, startDate, endDate);
      const employeeById = new Map(ctx.employees.map((e) => [e.id, e]));

      for (const draftRow of existingRows) {
        assertValidPayrollTransition(draftRow.status, 'FINALIZED', 'payroll item');

        const emp = employeeById.get(draftRow.employee_id);
        if (!emp) {
          throw new DomainRuleError(
            `Employee "${draftRow.employee_name_snapshot}" is missing from active scope.`
          );
        }

        const openAdvances = await this.advanceRepo.listOpenAdvancesForEmployeeInConn(
          conn,
          scope,
          emp.id
        );
        const pendingAdjs = ctx.pendingAdjustmentsByEmployee.get(emp.id) ?? [];
        const overridesForEmp = params.advanceOverridesByEmployeeId?.[emp.id];
        const explicitCap = params.advanceCapsByEmployeeId?.[emp.id];

        const finalCalc = calculateEmployeePayroll({
          employee: emp,
          periodStartDate: startDate,
          periodEndDate: endDate,
          salaryHistory: ctx.historyByEmployee.get(emp.id) ?? [],
          attendanceRecords: ctx.attendanceByEmployee.get(emp.id) ?? [],
          pendingAdjustments: pendingAdjs,
          openAdvances,
          manualAdjustmentPaise: draftRow.manual_adjustment_paise,
          manualOvertimePayPaise:
            draftRow.overtime_rate_type_snapshot === 'MANUAL' ? draftRow.overtime_pay_paise : 0,
          advanceDeductionCapPaise: explicitCap,
          advanceOverridesByAdvanceId: overridesForEmp,
        });

        if (!finalCalc.eligible || !finalCalc.periodEndSnapshot) {
          throw new DomainRuleError(
            `${emp.fullName}: ${finalCalc.ineligibleReason ?? 'Not eligible for payroll finalization.'}`
          );
        }
        if (finalCalc.blockedForFinalizationReasons.length > 0) {
          throw new DomainRuleError(
            `${emp.fullName}: ${finalCalc.blockedForFinalizationReasons[0]}`
          );
        }

        const snap = finalCalc.periodEndSnapshot;
        await conn.runAsync(
          `UPDATE payroll_items
           SET employee_name_snapshot = ?,
               employee_code_snapshot = ?,
               salary_type_snapshot = ?,
               base_amount_snapshot_paise = ?,
               allowances_snapshot_paise = ?,
               standard_deductions_snapshot_paise = ?,
               half_day_ratio_bps_snapshot = ?,
               overtime_rate_type_snapshot = ?,
               overtime_rate_value_snapshot = ?,
               proration_basis_snapshot = ?,
               standard_work_minutes_snapshot = ?,
               present_days = ?,
               absent_days = ?,
               half_days = ?,
               paid_leave_days = ?,
               unpaid_leave_days = ?,
               holiday_days = ?,
               overtime_minutes = ?,
               basic_earned_paise = ?,
               overtime_pay_paise = ?,
               gross_pay_paise = ?,
               unpaid_deduction_paise = ?,
               standard_deduction_paise = ?,
               controlled_adjustment_paise = ?,
               manual_adjustment_paise = ?,
               advance_deduction_paise = ?,
               net_payable_paise = ?,
               status = 'FINALIZED',
               finalized_at_utc = ?,
               updated_at_utc = ?
           WHERE id = ? AND business_id = ? AND status IN ('DRAFT', 'CALCULATED');`,
          [
            finalCalc.employeeNameSnapshot,
            finalCalc.employeeCodeSnapshot,
            snap.salaryType,
            snap.baseAmountPaise,
            snap.allowancesPaise,
            snap.standardDeductionsPaise,
            snap.halfDayRatioBps,
            snap.overtimeRateType,
            snap.overtimeRateValue,
            snap.prorationBasis,
            snap.standardWorkMinutesPerDay,
            finalCalc.presentDays,
            finalCalc.absentDays,
            finalCalc.halfDays,
            finalCalc.paidLeaveDays,
            finalCalc.unpaidLeaveDays,
            finalCalc.holidayDays,
            finalCalc.overtimeMinutes,
            finalCalc.basicEarnedPaise,
            finalCalc.overtimePayPaise,
            finalCalc.grossPayPaise,
            finalCalc.unpaidDeductionPaise,
            finalCalc.standardDeductionPaise,
            finalCalc.controlledAdjustmentPaise,
            finalCalc.manualAdjustmentPaise,
            finalCalc.advanceDeductionPaise,
            finalCalc.netPayablePaise,
            now,
            now,
            draftRow.id,
            scope.businessId,
          ]
        );

        for (const adj of pendingAdjs) {
          await conn.runAsync(
            `UPDATE payroll_adjustments
             SET target_payroll_item_id = ?, status = 'APPLIED', updated_at_utc = ?
             WHERE id = ? AND business_id = ? AND status = 'PENDING';`,
            [draftRow.id, now, adj.id, scope.businessId]
          );
        }

        let appliedAdvSum = 0;
        for (const alloc of finalCalc.advanceAllocations) {
          if (alloc.allocatedPaise <= 0) continue;
          const repaymentId = await params.nextId();
          await this.advanceRepo.applyPayrollDeductionInConn(conn, scope, {
            repaymentId,
            salaryAdvanceId: alloc.salaryAdvanceId,
            payrollItemId: draftRow.id,
            repaymentDate: endDate,
            amountPaise: alloc.allocatedPaise,
            notes: `Payroll deduction (${periodRow.period_label})`,
          });
          appliedAdvSum += alloc.allocatedPaise;
        }
        if (appliedAdvSum !== finalCalc.advanceDeductionPaise) {
          throw new DomainRuleError(
            `Advance deduction invariant mismatch for ${emp.fullName}: applied=${appliedAdvSum}, expected=${finalCalc.advanceDeductionPaise}.`
          );
        }
      }

      await conn.runAsync(
        `UPDATE payroll_periods
         SET status = 'FINALIZED',
             finalized_at_utc = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [now, now, periodRow.id, scope.businessId, scope.ownerId]
      );

      const finalizedPeriod = await this.loadPeriodInScope(conn, scope, periodRow.id);
      return this.buildPeriodDetailInConn(conn, scope, finalizedPeriod, { isArchived: false });
    });
  }

  async recordSalaryPayment(
    rawScope: TenantScope,
    params: {
      salaryPaymentId: string;
      expenseId: string;
      paymentRecordId: string;
      input: NormalizedSalaryPaymentInput;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);
      await this.assertDateNotInClosedMonth(
        conn,
        scope,
        params.input.paymentDate,
        'salary payout'
      );

      const itemRow = await conn.getFirstAsync<PayrollItemDbRow>(
        `SELECT pi.*
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pi.id = ? AND pi.business_id = ? AND pp.owner_id = ?;`,
        [params.input.payrollItemId, scope.businessId, scope.ownerId]
      );
      if (!itemRow) {
        throw new TenantIsolationError(
          'Payroll item was not found inside the active business workspace.'
        );
      }
      if (itemRow.status !== 'FINALIZED' && itemRow.status !== 'PARTIALLY_PAID') {
        throw new DomainRuleError(
          `Only FINALIZED or PARTIALLY_PAID payroll items can accept payments (current: ${itemRow.status}).`
        );
      }

      const periodRow = await this.loadPeriodInScope(conn, scope, itemRow.payroll_period_id);
      const remaining = itemRow.net_payable_paise - itemRow.paid_paise;
      if (remaining <= 0) {
        throw new DomainRuleError('This payroll item is already fully settled.');
      }
      if (params.input.amountPaise > remaining) {
        throw new DomainRuleError(
          'Salary payment amount cannot exceed the remaining unpaid balance (OD-005).'
        );
      }

      const salaryCatRow = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM expense_categories
         WHERE business_id = ?
           AND (system_code = 'SALARY_PAYMENTS' OR LOWER(TRIM(name)) = 'salary payments')
           AND status = 'ACTIVE'
         LIMIT 1;`,
        [scope.businessId]
      );
      if (!salaryCatRow) {
        throw new DomainRuleError(
          'Active system expense category SALARY_PAYMENTS is missing in this business.'
        );
      }

      const nextPaid = itemRow.paid_paise + params.input.amountPaise;
      const nextItemStatus: PayrollStatus =
        nextPaid >= itemRow.net_payable_paise ? 'FULLY_PAID' : 'PARTIALLY_PAID';
      assertValidPayrollTransition(itemRow.status, nextItemStatus, 'payroll item payout');

      await conn.runAsync(
        `INSERT INTO salary_payments (
          id, business_id, payroll_item_id, employee_id, payment_date,
          payment_method, amount_paise, reference_no, notes,
          status, reversed_at_utc, reversal_reason, reverses_id, created_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', NULL, NULL, NULL, ?);`,
        [
          params.salaryPaymentId,
          scope.businessId,
          itemRow.id,
          itemRow.employee_id,
          params.input.paymentDate,
          params.input.paymentMethod,
          params.input.amountPaise,
          params.input.referenceNo,
          params.input.notes,
          now,
        ]
      );

      const desc = `Salary payout (${periodRow.period_label}) — ${itemRow.employee_code_snapshot}${
        params.input.notes ? ` · ${params.input.notes}` : ''
      }`;

      await conn.runAsync(
        `INSERT INTO expense_transactions (
          id, business_id, owner_id, category_id, salary_payment_id,
          transaction_date, amount_paise, payment_method, vendor_name, description,
          status, deleted_at_utc, reversed_at_utc, reversal_reason, reverses_id,
          created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', NULL, NULL, NULL, NULL, ?, ?);`,
        [
          params.expenseId,
          scope.businessId,
          scope.ownerId,
          salaryCatRow.id,
          params.salaryPaymentId,
          params.input.paymentDate,
          params.input.amountPaise,
          params.input.paymentMethod,
          itemRow.employee_name_snapshot,
          desc,
          now,
          now,
        ]
      );

      await conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id,
          direction, payment_method, amount_paise, transaction_date,
          status, reversed_at_utc, reversal_reason, reverses_id, created_at_utc
        ) VALUES (?, ?, ?, 'EXPENSE', ?, 'OUTFLOW', ?, ?, ?, 'POSTED', NULL, NULL, NULL, ?);`,
        [
          params.paymentRecordId,
          scope.businessId,
          scope.ownerId,
          params.expenseId,
          params.input.paymentMethod,
          params.input.amountPaise,
          params.input.paymentDate,
          now,
        ]
      );

      await conn.runAsync(
        `UPDATE payroll_items
         SET paid_paise = ?, status = ?, updated_at_utc = ?
         WHERE id = ? AND business_id = ?;`,
        [nextPaid, nextItemStatus, now, itemRow.id, scope.businessId]
      );

      await this.syncPeriodStatusFromItemsInConn(conn, scope, periodRow.id, now);
      const updatedPeriod = await this.loadPeriodInScope(conn, scope, periodRow.id);
      return this.buildPeriodDetailInConn(conn, scope, updatedPeriod, { isArchived: false });
    });
  }

  private async reverseCompletedPaymentInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    payment: SalaryPaymentDbRow,
    reason: string,
    now: string
  ): Promise<void> {
    await this.assertDateNotInClosedMonth(
      conn,
      scope,
      payment.payment_date as BusinessDate,
      `reversing salary payment dated ${payment.payment_date}`
    );

    const revPay = await conn.runAsync(
      `UPDATE salary_payments
       SET status = 'REVERSED', reversed_at_utc = ?, reversal_reason = ?
       WHERE id = ? AND business_id = ? AND status = 'COMPLETED';`,
      [now, reason, payment.id, scope.businessId]
    );
    if (revPay.changes === 0) {
      throw new DomainRuleError('Salary payment was already reversed.');
    }

    const linkedExp = await conn.getFirstAsync<{ id: string }>(
      `SELECT id FROM expense_transactions
       WHERE salary_payment_id = ? AND business_id = ? AND owner_id = ? AND status = 'ACTIVE'
       LIMIT 1;`,
      [payment.id, scope.businessId, scope.ownerId]
    );
    if (!linkedExp) {
      throw new DomainRuleError('Linked salary expense transaction is missing for atomic reversal.');
    }

    await conn.runAsync(
      `UPDATE expense_transactions
       SET status = 'REVERSED', reversed_at_utc = ?, reversal_reason = ?, updated_at_utc = ?
       WHERE id = ? AND business_id = ? AND owner_id = ?;`,
      [now, reason, now, linkedExp.id, scope.businessId, scope.ownerId]
    );

    const revLedger = await conn.runAsync(
      `UPDATE payment_records
       SET status = 'REVERSED', reversed_at_utc = ?, reversal_reason = ?
       WHERE source_type = 'EXPENSE'
         AND source_id = ?
         AND business_id = ?
         AND owner_id = ?
         AND status = 'POSTED';`,
      [now, reason, linkedExp.id, scope.businessId, scope.ownerId]
    );
    if (revLedger.changes === 0) {
      throw new DomainRuleError('Linked cash payment ledger entry is missing for atomic reversal.');
    }
  }

  async reverseSalaryPayment(
    rawScope: TenantScope,
    params: {
      salaryPaymentId: string;
      reason: string;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);

      const payment = await conn.getFirstAsync<SalaryPaymentDbRow>(
        `SELECT sp.*, NULL AS linked_expense_id
         FROM salary_payments sp
         INNER JOIN payroll_items pi ON pi.id = sp.payroll_item_id AND pi.business_id = sp.business_id
         INNER JOIN payroll_periods pp ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE sp.id = ? AND sp.business_id = ? AND pp.owner_id = ?;`,
        [params.salaryPaymentId.trim(), scope.businessId, scope.ownerId]
      );
      if (!payment) {
        throw new TenantIsolationError(
          'Salary payment record was not found inside the active business workspace.'
        );
      }
      if (payment.status !== 'COMPLETED') {
        throw new DomainRuleError('Only COMPLETED salary payments can be reversed.');
      }

      const itemRow = await conn.getFirstAsync<PayrollItemDbRow>(
        `SELECT * FROM payroll_items WHERE id = ? AND business_id = ?;`,
        [payment.payroll_item_id, scope.businessId]
      );
      if (!itemRow) {
        throw new DomainRuleError('Parent payroll item not found.');
      }

      await this.reverseCompletedPaymentInConn(conn, scope, payment, params.reason, now);

      const sumRow = await conn.getFirstAsync<{ completed_paid: number | null }>(
        `SELECT COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN amount_paise ELSE 0 END), 0) AS completed_paid
         FROM salary_payments
         WHERE payroll_item_id = ? AND business_id = ?;`,
        [itemRow.id, scope.businessId]
      );
      const nextPaid = Number(sumRow?.completed_paid ?? 0);
      const nextStatus: PayrollStatus =
        nextPaid >= itemRow.net_payable_paise && nextPaid > 0
          ? 'FULLY_PAID'
          : nextPaid > 0
            ? 'PARTIALLY_PAID'
            : 'FINALIZED';
      assertValidPayrollTransition(itemRow.status, nextStatus, 'payroll item payout reversal');

      await conn.runAsync(
        `UPDATE payroll_items
         SET paid_paise = ?, status = ?, updated_at_utc = ?
         WHERE id = ? AND business_id = ?;`,
        [nextPaid, nextStatus, now, itemRow.id, scope.businessId]
      );

      await this.syncPeriodStatusFromItemsInConn(conn, scope, itemRow.payroll_period_id, now);
      const updatedPeriod = await this.loadPeriodInScope(conn, scope, itemRow.payroll_period_id);
      return this.buildPeriodDetailInConn(conn, scope, updatedPeriod, { isArchived: false });
    });
  }

  private async reverseSingleItemInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    itemRow: PayrollItemDbRow,
    reason: string,
    now: string
  ): Promise<void> {
    assertValidPayrollTransition(itemRow.status, 'REVERSED', 'payroll item');

    const payments = await conn.getAllAsync<SalaryPaymentDbRow>(
      `SELECT *, NULL AS linked_expense_id FROM salary_payments
       WHERE payroll_item_id = ? AND business_id = ? AND status = 'COMPLETED';`,
      [itemRow.id, scope.businessId]
    );
    for (const p of payments) {
      await this.reverseCompletedPaymentInConn(conn, scope, p, reason, now);
    }

    const appliedRepayments = await conn.getAllAsync<{ id: string }>(
      `SELECT id FROM advance_repayments
       WHERE payroll_item_id = ? AND business_id = ?
         AND repayment_source = 'PAYROLL_DEDUCTION'
         AND status = 'APPLIED';`,
      [itemRow.id, scope.businessId]
    );
    for (const rep of appliedRepayments) {
      await this.advanceRepo.reversePayrollDeductionInConn(conn, scope, {
        repaymentId: rep.id,
        reason,
      });
    }

    // Restore OD-002 controlled adjustments linked to this item back to PENDING
    await conn.runAsync(
      `UPDATE payroll_adjustments
       SET target_payroll_item_id = NULL, status = 'PENDING', updated_at_utc = ?
       WHERE target_payroll_item_id = ? AND business_id = ? AND status = 'APPLIED';`,
      [now, itemRow.id, scope.businessId]
    );

    await conn.runAsync(
      `UPDATE payroll_items
       SET paid_paise = 0,
           status = 'REVERSED',
           reversed_at_utc = ?,
           reversal_reason = ?,
           updated_at_utc = ?
       WHERE id = ? AND business_id = ?;`,
      [now, reason, now, itemRow.id, scope.businessId]
    );
  }

  async reversePayrollItem(
    rawScope: TenantScope,
    params: {
      payrollItemId: string;
      reason: string;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);

      const itemRow = await conn.getFirstAsync<PayrollItemDbRow>(
        `SELECT pi.*
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pi.id = ? AND pi.business_id = ? AND pp.owner_id = ?;`,
        [params.payrollItemId.trim(), scope.businessId, scope.ownerId]
      );
      if (!itemRow) {
        throw new TenantIsolationError(
          'Payroll item was not found inside the active business workspace.'
        );
      }

      await this.reverseSingleItemInConn(conn, scope, itemRow, params.reason, now);
      await this.syncPeriodStatusFromItemsInConn(conn, scope, itemRow.payroll_period_id, now);
      const updatedPeriod = await this.loadPeriodInScope(conn, scope, itemRow.payroll_period_id);
      return this.buildPeriodDetailInConn(conn, scope, updatedPeriod, { isArchived: false });
    });
  }

  async reversePayrollPeriod(
    rawScope: TenantScope,
    params: {
      periodId: string;
      reason: string;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessEditable(conn, scope);
      const periodRow = await this.loadPeriodInScope(conn, scope, params.periodId);

      if (
        periodRow.status !== 'FINALIZED' &&
        periodRow.status !== 'PARTIALLY_PAID' &&
        periodRow.status !== 'FULLY_PAID'
      ) {
        throw new DomainRuleError(
          `Only FINALIZED or PAID payroll periods can be reversed (current: ${periodRow.status}).`
        );
      }

      const items = await conn.getAllAsync<PayrollItemDbRow>(
        `SELECT * FROM payroll_items
         WHERE business_id = ? AND payroll_period_id = ?
           AND status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID');`,
        [scope.businessId, periodRow.id]
      );
      if (items.length === 0) {
        throw new DomainRuleError('No active finalized payroll items remain to reverse.');
      }

      for (const item of items) {
        await this.reverseSingleItemInConn(conn, scope, item, params.reason, now);
      }

      await this.syncPeriodStatusFromItemsInConn(conn, scope, periodRow.id, now);
      const updatedPeriod = await this.loadPeriodInScope(conn, scope, periodRow.id);
      return this.buildPeriodDetailInConn(conn, scope, updatedPeriod, { isArchived: false });
    });
  }
}
