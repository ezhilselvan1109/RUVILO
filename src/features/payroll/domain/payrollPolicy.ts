import { parseBusinessDate, type BusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { roundHalfUpBigInt, toMoneyPaise, toNonNegativePaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import { getCalendarDaysInMonth, type AttendanceStatus } from '@features/attendance/domain/attendancePolicy';
import { allocateAdvanceDeductionsFifo, type OpenAdvanceAllocationInput } from '@features/advances/domain/advancePolicy';
import type { EmployeeStatus } from '@features/employees/domain/employeePolicy';
import {
  computeOvertimePayPaise,
  DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
  type OvertimeRateType,
  type ProrationBasis,
  type SalaryStructureHistoryRecord,
  type SalaryType,
} from '@features/salary/domain/salaryPolicy';

export const PAYROLL_STATUSES = [
  'DRAFT',
  'CALCULATED',
  'FINALIZED',
  'PARTIALLY_PAID',
  'FULLY_PAID',
  'CANCELLED',
  'REVERSED',
] as const;

export type PayrollStatus = (typeof PAYROLL_STATUSES)[number];

export const PAYROLL_PAYMENT_STATUSES = ['COMPLETED', 'REVERSED'] as const;
export type PayrollPaymentStatus = (typeof PAYROLL_PAYMENT_STATUSES)[number];

export const PAYROLL_PAYMENT_METHODS = ['CASH', 'UPI', 'BANK', 'CARD'] as const;
export type PaymentMethod = (typeof PAYROLL_PAYMENT_METHODS)[number];

export const MAX_PAYROLL_RANGE_DAYS = 366;
export const MAX_PAYROLL_LABEL_LENGTH = 80;
export const MAX_PAYROLL_REASON_LENGTH = 300;
export const MAX_PAYROLL_REFERENCE_LENGTH = 80;
export const MAX_PAYROLL_NOTES_LENGTH = 300;

const VALID_PAYROLL_TRANSITIONS: Record<PayrollStatus, readonly PayrollStatus[]> = {
  DRAFT: ['CALCULATED', 'CANCELLED'],
  CALCULATED: ['CALCULATED', 'FINALIZED', 'CANCELLED'],
  FINALIZED: ['PARTIALLY_PAID', 'FULLY_PAID', 'REVERSED'],
  PARTIALLY_PAID: ['FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REVERSED'],
  FULLY_PAID: ['FINALIZED', 'PARTIALLY_PAID', 'REVERSED'],
  CANCELLED: [],
  REVERSED: [],
};

export function canTransitionPayrollStatus(from: PayrollStatus, to: PayrollStatus): boolean {
  return VALID_PAYROLL_TRANSITIONS[from].includes(to);
}

export function assertValidPayrollTransition(
  from: PayrollStatus,
  to: PayrollStatus,
  contextLabel = 'payroll item'
): void {
  if (!canTransitionPayrollStatus(from, to)) {
    throw new DomainRuleError(
      `Invalid ${contextLabel} state transition from ${from} to ${to}.`
    );
  }
}

export function isFinalizedOrPaidStatus(status: PayrollStatus): boolean {
  return status === 'FINALIZED' || status === 'PARTIALLY_PAID' || status === 'FULLY_PAID';
}

export interface PayrollEmployeeInput {
  id: string;
  employeeCode: string;
  fullName: string;
  roleTitle: string | null;
  status: EmployeeStatus;
  joiningDate: BusinessDate;
  exitDate: BusinessDate | null;
}

export interface PayrollAttendanceDayInput {
  attendanceDate: BusinessDate;
  status: AttendanceStatus;
  isPaid: boolean;
  overtimeMinutes: number;
}

export interface PayrollPendingAdjustmentInput {
  id: string;
  amountPaise: number;
  reason: string;
  attendanceDate: BusinessDate;
}

export interface PayrollSalarySegmentBreakdown {
  versionNumber: number;
  segmentStartDate: BusinessDate;
  segmentEndDate: BusinessDate;
  month: PeriodMonth;
  daysInMonth: number;
  activeDays: number;
  salaryType: SalaryType;
  baseAmountPaise: MoneyPaise;
  allowancesConfiguredPaise: MoneyPaise;
  standardDeductionsConfiguredPaise: MoneyPaise;
  halfDayRatioBps: number;
  overtimeRateType: OvertimeRateType;
  overtimeRateValue: number;
  prorationBasis: ProrationBasis;
  standardWorkMinutesPerDay: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidayDays: number;
  overtimeMinutes: number;
  basicEarnedPaise: MoneyPaise;
  unpaidDeductionPaise: MoneyPaise;
  proratedAllowancesPaise: MoneyPaise;
  proratedStandardDeductionsPaise: MoneyPaise;
  overtimePayPaise: MoneyPaise;
}

export interface CalculatedPayrollItemResult {
  eligible: boolean;
  ineligibleReason: string | null;
  employeeId: string;
  employeeNameSnapshot: string;
  employeeCodeSnapshot: string;
  periodEndSnapshot: SalaryStructureHistoryRecord | null;
  segments: PayrollSalarySegmentBreakdown[];
  presentDays: number;
  absentDays: number;
  halfDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidayDays: number;
  overtimeMinutes: number;
  activeCalendarDays: number;
  unmarkedActiveDates: BusinessDate[];
  hasMonthlySegment: boolean;
  blockedForFinalizationReasons: string[];
  basicEarnedPaise: MoneyPaise;
  overtimePayPaise: MoneyPaise;
  manualOvertimePayPaise: MoneyPaise;
  proratedAllowancesPaise: MoneyPaise;
  grossPayPaise: MoneyPaise;
  unpaidDeductionPaise: MoneyPaise;
  standardDeductionPaise: MoneyPaise;
  controlledAdjustmentPaise: MoneyPaise;
  manualAdjustmentPaise: MoneyPaise;
  advanceDeductionPaise: MoneyPaise;
  advanceAllocations: Array<{
    salaryAdvanceId: string;
    allocatedPaise: MoneyPaise;
    remainingOutstandingPaise: MoneyPaise;
  }>;
  netPayablePaise: MoneyPaise;
}

export interface CalculateEmployeePayrollParams {
  employee: PayrollEmployeeInput;
  periodStartDate: BusinessDate;
  periodEndDate: BusinessDate;
  salaryHistory: readonly SalaryStructureHistoryRecord[];
  attendanceRecords: readonly PayrollAttendanceDayInput[];
  pendingAdjustments: readonly PayrollPendingAdjustmentInput[];
  openAdvances: readonly OpenAdvanceAllocationInput[];
  manualAdjustmentPaise?: number;
  manualOvertimePayPaise?: number;
  advanceDeductionCapPaise?: number | null;
  advanceOverridesByAdvanceId?: Readonly<Record<string, number>>;
}

export interface PayrollPeriodRecord {
  id: string;
  businessId: string;
  ownerId: string;
  periodLabel: string;
  periodStartDate: BusinessDate;
  periodEndDate: BusinessDate;
  status: PayrollStatus;
  finalizedAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface PayrollItemRecord {
  id: string;
  businessId: string;
  payrollPeriodId: string;
  employeeId: string;
  employeeNameSnapshot: string;
  employeeCodeSnapshot: string;
  salaryTypeSnapshot: SalaryType;
  baseAmountSnapshotPaise: MoneyPaise;
  allowancesSnapshotPaise: MoneyPaise;
  standardDeductionsSnapshotPaise: MoneyPaise;
  halfDayRatioBpsSnapshot: number;
  overtimeRateTypeSnapshot: OvertimeRateType;
  overtimeRateValueSnapshot: number;
  prorationBasisSnapshot: ProrationBasis;
  standardWorkMinutesSnapshot: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidayDays: number;
  overtimeMinutes: number;
  basicEarnedPaise: MoneyPaise;
  overtimePayPaise: MoneyPaise;
  grossPayPaise: MoneyPaise;
  unpaidDeductionPaise: MoneyPaise;
  standardDeductionPaise: MoneyPaise;
  controlledAdjustmentPaise: MoneyPaise;
  manualAdjustmentPaise: MoneyPaise;
  advanceDeductionPaise: MoneyPaise;
  netPayablePaise: MoneyPaise;
  paidPaise: MoneyPaise;
  remainingPayablePaise: MoneyPaise;
  status: PayrollStatus;
  finalizedAtUtc: string | null;
  reversedAtUtc: string | null;
  reversalReason: string | null;
  reversesId: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface SalaryPaymentRecord {
  id: string;
  businessId: string;
  payrollItemId: string;
  employeeId: string;
  paymentDate: BusinessDate;
  paymentMethod: PaymentMethod;
  amountPaise: MoneyPaise;
  referenceNo: string | null;
  notes: string | null;
  status: PayrollPaymentStatus;
  reversedAtUtc: string | null;
  reversalReason: string | null;
  reversesId: string | null;
  createdAtUtc: string;
  linkedExpenseId: string | null;
}

export interface NormalizedPayrollPeriodInput {
  periodLabel: string;
  periodStartDate: BusinessDate;
  periodEndDate: BusinessDate;
}

export interface NormalizedSalaryPaymentInput {
  payrollItemId: string;
  paymentDate: BusinessDate;
  paymentMethod: PaymentMethod;
  amountPaise: MoneyPaise;
  referenceNo: string | null;
  notes: string | null;
}

export interface PayrollPeriodSummary {
  period: PayrollPeriodRecord;
  itemCount: number;
  activeItemCount: number;
  reversedItemCount: number;
  totalNetPayablePaise: MoneyPaise;
  totalPaidPaise: MoneyPaise;
  totalRemainingPayablePaise: MoneyPaise;
}

export interface PayrollPeriodListResult {
  isArchivedBusiness: boolean;
  items: PayrollPeriodSummary[];
}

export interface PayrollItemAppliedAdvanceLink {
  repaymentId: string;
  salaryAdvanceId: string;
  issueDate: BusinessDate;
  amountPaise: MoneyPaise;
  status: 'APPLIED' | 'REVERSED';
  notes: string | null;
}

export interface PayrollItemAdjustmentLink {
  id: string;
  attendanceDate: BusinessDate;
  amountPaise: MoneyPaise;
  reason: string;
  status: 'PENDING' | 'APPLIED' | 'CANCELLED';
}

export interface PayrollItemDetailEntry {
  item: PayrollItemRecord;
  segments: PayrollSalarySegmentBreakdown[];
  proratedAllowancesPaise: MoneyPaise;
  unmarkedActiveDates: BusinessDate[];
  hasMonthlySegment: boolean;
  blockedForFinalizationReasons: string[];
  adjustments: PayrollItemAdjustmentLink[];
  openAdvances: OpenAdvanceAllocationInput[];
  appliedAdvances: PayrollItemAppliedAdvanceLink[];
  payments: SalaryPaymentRecord[];
}

export interface PayrollPeriodDetailResult {
  isArchivedBusiness: boolean;
  closedMonths: PeriodMonth[];
  period: PayrollPeriodRecord;
  items: PayrollItemDetailEntry[];
  ineligibleEmployees: Array<{
    employeeId: string;
    employeeName: string;
    employeeCode: string;
    reason: string;
  }>;
  totals: {
    itemCount: number;
    grossPayPaise: MoneyPaise;
    advanceDeductionPaise: MoneyPaise;
    netPayablePaise: MoneyPaise;
    paidPaise: MoneyPaise;
    remainingPayablePaise: MoneyPaise;
  };
}

export interface EmployeePayrollSlipSummary {
  payrollItemId: string;
  payrollPeriodId: string;
  periodLabel: string;
  periodStartDate: BusinessDate;
  periodEndDate: BusinessDate;
  salaryTypeSnapshot: SalaryType;
  netPayablePaise: MoneyPaise;
  paidPaise: MoneyPaise;
  remainingPayablePaise: MoneyPaise;
  status: PayrollStatus;
  finalizedAtUtc: string | null;
}

export interface SalarySlipDetailResult {
  isArchivedBusiness: boolean;
  businessName: string;
  currencyCode: string;
  closedMonths: PeriodMonth[];
  period: PayrollPeriodRecord;
  entry: PayrollItemDetailEntry;
}

function addDaysUtcIso(date: BusinessDate, deltaDays: number): BusinessDate {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yyyy = String(dt.getUTCFullYear());
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}` as BusinessDate;
}

export function listCalendarDatesInclusive(
  startDate: BusinessDate,
  endDate: BusinessDate
): BusinessDate[] {
  const result: BusinessDate[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    result.push(cursor);
    if (result.length > MAX_PAYROLL_RANGE_DAYS) {
      throw new ValidationError(
        `Payroll period range cannot exceed ${MAX_PAYROLL_RANGE_DAYS} days.`
      );
    }
    cursor = addDaysUtcIso(cursor, 1);
  }
  return result;
}

export function countCalendarDaysInclusive(
  startDate: BusinessDate,
  endDate: BusinessDate
): number {
  const [y1, m1, d1] = startDate.split('-').map(Number);
  const [y2, m2, d2] = endDate.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.floor((t2 - t1) / 86_400_000) + 1;
}

export function getMonthBoundaries(month: PeriodMonth): {
  startDate: BusinessDate;
  endDate: BusinessDate;
  daysInMonth: number;
} {
  const daysInMonth = getCalendarDaysInMonth(month);
  return {
    startDate: `${month}-01` as BusinessDate,
    endDate: `${month}-${String(daysInMonth).padStart(2, '0')}` as BusinessDate,
    daysInMonth,
  };
}

export function splitRangeByCalendarMonths(
  startDate: BusinessDate,
  endDate: BusinessDate
): Array<{
  month: PeriodMonth;
  startDate: BusinessDate;
  endDate: BusinessDate;
  daysInMonth: number;
}> {
  if (startDate > endDate) {
    return [];
  }
  const result: Array<{
    month: PeriodMonth;
    startDate: BusinessDate;
    endDate: BusinessDate;
    daysInMonth: number;
  }> = [];
  let year = Number(startDate.slice(0, 4));
  let monthNum = Number(startDate.slice(5, 7));

  while (true) {
    const month = `${year}-${String(monthNum).padStart(2, '0')}` as PeriodMonth;
    const bounds = getMonthBoundaries(month);
    if (bounds.startDate > endDate) {
      break;
    }
    const segStart = startDate > bounds.startDate ? startDate : bounds.startDate;
    const segEnd = endDate < bounds.endDate ? endDate : bounds.endDate;
    if (segStart <= segEnd) {
      result.push({
        month,
        startDate: segStart,
        endDate: segEnd,
        daysInMonth: bounds.daysInMonth,
      });
    }
    if (monthNum === 12) {
      year += 1;
      monthNum = 1;
    } else {
      monthNum += 1;
    }
  }
  return result;
}

export function validatePayrollPeriodInput(params: {
  periodLabel?: string;
  periodStartDate: string;
  periodEndDate: string;
}): NormalizedPayrollPeriodInput {
  const periodStartDate = parseBusinessDate(params.periodStartDate.trim());
  const periodEndDate = parseBusinessDate(params.periodEndDate.trim());
  if (periodStartDate > periodEndDate) {
    throw new ValidationError('Payroll period start date cannot be after end date.');
  }
  const span = countCalendarDaysInclusive(periodStartDate, periodEndDate);
  if (span > MAX_PAYROLL_RANGE_DAYS) {
    throw new ValidationError(
      `Payroll period range cannot exceed ${MAX_PAYROLL_RANGE_DAYS} calendar days.`
    );
  }

  const trimmedLabel = (params.periodLabel ?? '').trim();
  const periodLabel = trimmedLabel || formatDefaultPeriodLabel(periodStartDate, periodEndDate);
  if (periodLabel.length > MAX_PAYROLL_LABEL_LENGTH) {
    throw new ValidationError(
      `Payroll period label must be ${MAX_PAYROLL_LABEL_LENGTH} characters or fewer.`
    );
  }

  return { periodLabel, periodStartDate, periodEndDate };
}

export function formatDefaultPeriodLabel(
  periodStartDate: BusinessDate,
  periodEndDate: BusinessDate
): string {
  const startMonth = periodStartDate.slice(0, 7) as PeriodMonth;
  const bounds = getMonthBoundaries(startMonth);
  if (periodStartDate === bounds.startDate && periodEndDate === bounds.endDate) {
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const mIdx = Number(startMonth.slice(5, 7)) - 1;
    return `${monthNames[mIdx] ?? startMonth.slice(5, 7)} ${startMonth.slice(0, 4)}`;
  }
  return `${periodStartDate} to ${periodEndDate}`;
}

export function validatePayrollReason(rawReason: string, actionLabel: string): string {
  const trimmed = rawReason.trim();
  if (!trimmed) {
    throw new ValidationError(`${actionLabel} reason is required.`);
  }
  if (trimmed.length > MAX_PAYROLL_REASON_LENGTH) {
    throw new ValidationError(
      `${actionLabel} reason must be ${MAX_PAYROLL_REASON_LENGTH} characters or fewer.`
    );
  }
  return trimmed;
}

export function validateSalaryPaymentInput(params: {
  payrollItemId: string;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  amountPaise: number;
  remainingPayablePaise: MoneyPaise;
  referenceNo?: string | null;
  notes?: string | null;
}): NormalizedSalaryPaymentInput {
  const payrollItemId = params.payrollItemId.trim();
  if (!payrollItemId) {
    throw new ValidationError('Payroll item selection is required for salary payment.');
  }
  const paymentDate = parseBusinessDate(params.paymentDate.trim());
  const validMethods: readonly PaymentMethod[] = ['CASH', 'UPI', 'BANK', 'CARD'];
  if (!validMethods.includes(params.paymentMethod)) {
    throw new ValidationError(`Unsupported payment method: ${params.paymentMethod}`);
  }
  if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
    throw new ValidationError('Salary payment amount must be greater than zero.');
  }
  const amountPaise = toMoneyPaise(params.amountPaise);
  if (amountPaise > params.remainingPayablePaise) {
    throw new DomainRuleError(
      'Salary payment amount cannot exceed the remaining unpaid balance (OD-005).'
    );
  }

  const refTrimmed = params.referenceNo?.trim() ?? '';
  if (refTrimmed.length > MAX_PAYROLL_REFERENCE_LENGTH) {
    throw new ValidationError(
      `Payment reference must be ${MAX_PAYROLL_REFERENCE_LENGTH} characters or fewer.`
    );
  }
  const notesTrimmed = params.notes?.trim() ?? '';
  if (notesTrimmed.length > MAX_PAYROLL_NOTES_LENGTH) {
    throw new ValidationError(
      `Payment notes must be ${MAX_PAYROLL_NOTES_LENGTH} characters or fewer.`
    );
  }

  return {
    payrollItemId,
    paymentDate,
    paymentMethod: params.paymentMethod,
    amountPaise,
    referenceNo: refTrimmed.length > 0 ? refTrimmed : null,
    notes: notesTrimmed.length > 0 ? notesTrimmed : null,
  };
}

function getAttendanceCounters(
  dates: readonly BusinessDate[],
  attendanceByDate: ReadonlyMap<BusinessDate, PayrollAttendanceDayInput>,
  halfDayRatioBps: number
): {
  presentDays: number;
  absentDays: number;
  halfDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidayDays: number;
  overtimeMinutes: number;
  paidFactorBpsSum: number;
  unpaidFactorBpsSum: number;
  unmarkedDates: BusinessDate[];
} {
  let presentDays = 0;
  let absentDays = 0;
  let halfDays = 0;
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let holidayDays = 0;
  let overtimeMinutes = 0;
  let paidFactorBpsSum = 0;
  let unpaidFactorBpsSum = 0;
  const unmarkedDates: BusinessDate[] = [];

  for (const d of dates) {
    const rec = attendanceByDate.get(d);
    if (!rec) {
      unmarkedDates.push(d);
      continue;
    }
    overtimeMinutes += rec.overtimeMinutes;
    switch (rec.status) {
      case 'PRESENT':
        presentDays += 1;
        paidFactorBpsSum += 10000;
        break;
      case 'ABSENT':
        absentDays += 1;
        unpaidFactorBpsSum += 10000;
        break;
      case 'HALF_DAY':
        halfDays += 1;
        paidFactorBpsSum += halfDayRatioBps;
        unpaidFactorBpsSum += 10000 - halfDayRatioBps;
        break;
      case 'LEAVE':
        if (rec.isPaid) {
          paidLeaveDays += 1;
          paidFactorBpsSum += 10000;
        } else {
          unpaidLeaveDays += 1;
          unpaidFactorBpsSum += 10000;
        }
        break;
      case 'HOLIDAY':
        holidayDays += 1;
        if (rec.isPaid) {
          paidFactorBpsSum += 10000;
        } else {
          unpaidFactorBpsSum += 10000;
        }
        break;
    }
  }

  return {
    presentDays,
    absentDays,
    halfDays,
    paidLeaveDays,
    unpaidLeaveDays,
    holidayDays,
    overtimeMinutes,
    paidFactorBpsSum,
    unpaidFactorBpsSum,
    unmarkedDates,
  };
}

function calculateSingleSegment(params: {
  revision: SalaryStructureHistoryRecord;
  segmentStartDate: BusinessDate;
  segmentEndDate: BusinessDate;
  month: PeriodMonth;
  daysInMonth: number;
  attendanceByDate: ReadonlyMap<BusinessDate, PayrollAttendanceDayInput>;
}): { breakdown: PayrollSalarySegmentBreakdown; unmarkedDates: BusinessDate[] } {
  const { revision, segmentStartDate, segmentEndDate, month, daysInMonth, attendanceByDate } =
    params;
  const segDates = listCalendarDatesInclusive(segmentStartDate, segmentEndDate);
  const activeDays = segDates.length;
  const stdWorkMinutes =
    revision.standardWorkMinutesPerDay > 0
      ? revision.standardWorkMinutesPerDay
      : DEFAULT_STANDARD_WORK_MINUTES_PER_DAY;

  const counters = getAttendanceCounters(segDates, attendanceByDate, revision.halfDayRatioBps);

  // W3-F7-Q2: Prorate configured allowances and standard deductions when activeDays != daysInMonth.
  const proratedAllowancesPaise = toMoneyPaise(
    activeDays === daysInMonth
      ? revision.allowancesPaise
      : roundHalfUpBigInt(
          BigInt(revision.allowancesPaise) * BigInt(activeDays),
          BigInt(daysInMonth)
        )
  );
  const proratedStandardDeductionsPaise = toMoneyPaise(
    activeDays === daysInMonth
      ? revision.standardDeductionsPaise
      : roundHalfUpBigInt(
          BigInt(revision.standardDeductionsPaise) * BigInt(activeDays),
          BigInt(daysInMonth)
        )
  );

  let basicEarnedPaise = 0;
  let unpaidDeductionPaise = 0;

  if (revision.salaryType === 'MONTHLY' || revision.salaryType === 'FIXED') {
    const segmentFullBase =
      activeDays === daysInMonth
        ? revision.baseAmountPaise
        : roundHalfUpBigInt(
            BigInt(revision.baseAmountPaise) * BigInt(activeDays),
            BigInt(daysInMonth)
          );

    const appliesAbsenceProration =
      revision.salaryType === 'MONTHLY' || revision.prorationBasis === 'CALENDAR_DAYS';
    if (appliesAbsenceProration && counters.unpaidFactorBpsSum > 0) {
      const rawDeduction = roundHalfUpBigInt(
        BigInt(revision.baseAmountPaise) * BigInt(counters.unpaidFactorBpsSum),
        BigInt(daysInMonth) * 10000n
      );
      unpaidDeductionPaise = Math.min(segmentFullBase, Math.max(0, rawDeduction));
    }
    basicEarnedPaise = segmentFullBase - unpaidDeductionPaise;
  } else if (revision.salaryType === 'DAILY') {
    basicEarnedPaise = roundHalfUpBigInt(
      BigInt(revision.baseAmountPaise) * BigInt(counters.paidFactorBpsSum),
      10000n
    );
  } else {
    // HOURLY (W3-Q5): paid days earn standardWorkMinutesPerDay, half-days earn halfDayRatioBps fraction
    basicEarnedPaise = roundHalfUpBigInt(
      BigInt(revision.baseAmountPaise) *
        BigInt(stdWorkMinutes) *
        BigInt(counters.paidFactorBpsSum),
      60n * 10000n
    );
  }

  const overtimePayPaise = toMoneyPaise(
    computeOvertimePayPaise({
      overtimeMinutes: counters.overtimeMinutes,
      salaryType: revision.salaryType,
      baseAmountPaise: revision.baseAmountPaise,
      overtimeRateType: revision.overtimeRateType,
      overtimeRateValue: revision.overtimeRateValue,
      standardWorkMinutesPerDay: stdWorkMinutes,
      daysInMonth,
    })
  );

  return {
    breakdown: {
      versionNumber: revision.versionNumber,
      segmentStartDate,
      segmentEndDate,
      month,
      daysInMonth,
      activeDays,
      salaryType: revision.salaryType,
      baseAmountPaise: revision.baseAmountPaise,
      allowancesConfiguredPaise: revision.allowancesPaise,
      standardDeductionsConfiguredPaise: revision.standardDeductionsPaise,
      halfDayRatioBps: revision.halfDayRatioBps,
      overtimeRateType: revision.overtimeRateType,
      overtimeRateValue: revision.overtimeRateValue,
      prorationBasis: revision.prorationBasis,
      standardWorkMinutesPerDay: stdWorkMinutes,
      presentDays: counters.presentDays,
      absentDays: counters.absentDays,
      halfDays: counters.halfDays,
      paidLeaveDays: counters.paidLeaveDays,
      unpaidLeaveDays: counters.unpaidLeaveDays,
      holidayDays: counters.holidayDays,
      overtimeMinutes: counters.overtimeMinutes,
      basicEarnedPaise: toMoneyPaise(basicEarnedPaise),
      unpaidDeductionPaise: toMoneyPaise(unpaidDeductionPaise),
      proratedAllowancesPaise,
      proratedStandardDeductionsPaise,
      overtimePayPaise,
    },
    unmarkedDates: counters.unmarkedDates,
  };
}

/**
 * Computes complete payroll preview/snapshot totals for one employee over
 * `[periodStartDate, periodEndDate]` enforcing W3-Q5..Q7 and W3-F7-Q1..Q2 rules.
 */
export function calculateEmployeePayroll(
  params: CalculateEmployeePayrollParams
): CalculatedPayrollItemResult {
  const { employee, periodStartDate, periodEndDate } = params;

  const empStart =
    employee.joiningDate > periodStartDate ? employee.joiningDate : periodStartDate;
  const empEnd =
    employee.exitDate && employee.exitDate < periodEndDate ? employee.exitDate : periodEndDate;

  if (empStart > empEnd) {
    return buildIneligibleResult(
      employee,
      `Employee is outside active employment dates (${employee.joiningDate} – ${employee.exitDate ?? 'Present'}).`
    );
  }

  const orderedHistory = [...params.salaryHistory].sort(
    (a, b) => a.versionNumber - b.versionNumber
  );
  if (orderedHistory.length === 0) {
    return buildIneligibleResult(employee, 'No salary structure configured for this employee.');
  }

  const attendanceByDate = new Map<BusinessDate, PayrollAttendanceDayInput>();
  for (const att of params.attendanceRecords) {
    if (att.attendanceDate >= empStart && att.attendanceDate <= empEnd) {
      attendanceByDate.set(att.attendanceDate, att);
    }
  }

  const monthSlices = splitRangeByCalendarMonths(empStart, empEnd);
  const segments: PayrollSalarySegmentBreakdown[] = [];
  const unmarkedActiveDates: BusinessDate[] = [];
  let periodEndSnapshot: SalaryStructureHistoryRecord | null = null;

  for (const mSlice of monthSlices) {
    for (const rev of orderedHistory) {
      const revStart = rev.effectiveFromDate;
      const revEnd = rev.effectiveToDate ?? ('9999-12-31' as BusinessDate);
      const segStart = mSlice.startDate > revStart ? mSlice.startDate : revStart;
      const segEnd = mSlice.endDate < revEnd ? mSlice.endDate : revEnd;
      if (segStart > segEnd) {
        continue;
      }

      const calculated = calculateSingleSegment({
        revision: rev,
        segmentStartDate: segStart,
        segmentEndDate: segEnd,
        month: mSlice.month,
        daysInMonth: mSlice.daysInMonth,
        attendanceByDate,
      });
      segments.push(calculated.breakdown);
      unmarkedActiveDates.push(...calculated.unmarkedDates);
      periodEndSnapshot = rev;
    }
  }

  if (segments.length === 0 || !periodEndSnapshot) {
    return buildIneligibleResult(
      employee,
      `Salary structure effective date does not cover active dates (${empStart} – ${empEnd}).`
    );
  }

  let presentDays = 0;
  let absentDays = 0;
  let halfDays = 0;
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let holidayDays = 0;
  let overtimeMinutes = 0;
  let activeCalendarDays = 0;
  let basicEarnedSum = 0;
  let unpaidDeductionSum = 0;
  let proratedAllowancesSum = 0;
  let proratedStdDeductionsSum = 0;
  let autoOvertimeSum = 0;
  let hasMonthlySegment = false;

  for (const seg of segments) {
    presentDays += seg.presentDays;
    absentDays += seg.absentDays;
    halfDays += seg.halfDays;
    paidLeaveDays += seg.paidLeaveDays;
    unpaidLeaveDays += seg.unpaidLeaveDays;
    holidayDays += seg.holidayDays;
    overtimeMinutes += seg.overtimeMinutes;
    activeCalendarDays += seg.activeDays;
    basicEarnedSum += seg.basicEarnedPaise;
    unpaidDeductionSum += seg.unpaidDeductionPaise;
    proratedAllowancesSum += seg.proratedAllowancesPaise;
    proratedStdDeductionsSum += seg.proratedStandardDeductionsPaise;
    autoOvertimeSum += seg.overtimePayPaise;
    if (seg.salaryType === 'MONTHLY') {
      hasMonthlySegment = true;
    }
  }

  const manualOtInput = params.manualOvertimePayPaise ?? 0;
  const hasManualOtRule = segments.some((s) => s.overtimeRateType === 'MANUAL');
  const manualOvertimePayPaise = hasManualOtRule ? toNonNegativePaise(manualOtInput) : toMoneyPaise(0);
  const overtimePayPaise = toMoneyPaise(autoOvertimeSum + manualOvertimePayPaise);

  const grossPayPaise = toMoneyPaise(basicEarnedSum + proratedAllowancesSum + overtimePayPaise);
  const standardDeductionPaise = toMoneyPaise(proratedStdDeductionsSum);
  const controlledAdjustmentPaise = toMoneyPaise(
    params.pendingAdjustments.reduce((acc, item) => acc + item.amountPaise, 0)
  );
  const manualAdjustmentPaise = toMoneyPaise(params.manualAdjustmentPaise ?? 0);

  const availableNetBeforeAdvances =
    grossPayPaise - standardDeductionPaise + controlledAdjustmentPaise + manualAdjustmentPaise;
  const maxDeductibleCap =
    params.advanceDeductionCapPaise !== undefined && params.advanceDeductionCapPaise !== null
      ? Math.max(0, Math.min(params.advanceDeductionCapPaise, Math.max(0, availableNetBeforeAdvances)))
      : Math.max(0, availableNetBeforeAdvances);

  const advanceAllocation = allocateAdvanceDeductionsFifo(
    params.openAdvances,
    toMoneyPaise(maxDeductibleCap),
    params.advanceOverridesByAdvanceId
  );

  const netPayablePaise = toMoneyPaise(
    availableNetBeforeAdvances - advanceAllocation.totalAllocatedPaise
  );

  const blockedForFinalizationReasons: string[] = [];
  if (hasMonthlySegment && unmarkedActiveDates.length > 0) {
    blockedForFinalizationReasons.push(
      `${unmarkedActiveDates.length} unmarked active day(s) must be recorded in Attendance before finalizing MONTHLY payroll (W3-Q6).`
    );
  }
  if (netPayablePaise < 0) {
    blockedForFinalizationReasons.push(
      'Net payable cannot be negative at finalization (W3-Q7). Review deductions or adjustments.'
    );
  }

  return {
    eligible: true,
    ineligibleReason: null,
    employeeId: employee.id,
    employeeNameSnapshot: employee.fullName,
    employeeCodeSnapshot: employee.employeeCode,
    periodEndSnapshot,
    segments,
    presentDays,
    absentDays,
    halfDays,
    paidLeaveDays,
    unpaidLeaveDays,
    holidayDays,
    overtimeMinutes,
    activeCalendarDays,
    unmarkedActiveDates,
    hasMonthlySegment,
    blockedForFinalizationReasons,
    basicEarnedPaise: toMoneyPaise(basicEarnedSum),
    overtimePayPaise,
    manualOvertimePayPaise,
    proratedAllowancesPaise: toMoneyPaise(proratedAllowancesSum),
    grossPayPaise,
    unpaidDeductionPaise: toMoneyPaise(unpaidDeductionSum),
    standardDeductionPaise,
    controlledAdjustmentPaise,
    manualAdjustmentPaise,
    advanceDeductionPaise: advanceAllocation.totalAllocatedPaise,
    advanceAllocations: advanceAllocation.allocations.map((a) => ({
      salaryAdvanceId: a.advanceId,
      allocatedPaise: a.allocatedPaise,
      remainingOutstandingPaise: a.remainingOutstandingPaise,
    })),
    netPayablePaise,
  };
}

function buildIneligibleResult(
  employee: PayrollEmployeeInput,
  reason: string
): CalculatedPayrollItemResult {
  const zero = toMoneyPaise(0);
  return {
    eligible: false,
    ineligibleReason: reason,
    employeeId: employee.id,
    employeeNameSnapshot: employee.fullName,
    employeeCodeSnapshot: employee.employeeCode,
    periodEndSnapshot: null,
    segments: [],
    presentDays: 0,
    absentDays: 0,
    halfDays: 0,
    paidLeaveDays: 0,
    unpaidLeaveDays: 0,
    holidayDays: 0,
    overtimeMinutes: 0,
    activeCalendarDays: 0,
    unmarkedActiveDates: [],
    hasMonthlySegment: false,
    blockedForFinalizationReasons: [reason],
    basicEarnedPaise: zero,
    overtimePayPaise: zero,
    manualOvertimePayPaise: zero,
    proratedAllowancesPaise: zero,
    grossPayPaise: zero,
    unpaidDeductionPaise: zero,
    standardDeductionPaise: zero,
    controlledAdjustmentPaise: zero,
    manualAdjustmentPaise: zero,
    advanceDeductionPaise: zero,
    advanceAllocations: [],
    netPayablePaise: zero,
  };
}
