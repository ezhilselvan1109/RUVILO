import { parseBusinessDate, parsePeriodMonth, type BusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { ValidationError } from '@core/errors/AppError';
import type { EmployeeStatus } from '@features/employees/domain/employeePolicy';

export const ATTENDANCE_STATUSES = [
  'PRESENT',
  'ABSENT',
  'HALF_DAY',
  'LEAVE',
  'HOLIDAY',
] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface AttendanceRecord {
  id: string;
  businessId: string;
  employeeId: string;
  attendanceDate: BusinessDate;
  status: AttendanceStatus;
  isPaid: boolean;
  overtimeMinutes: number;
  notes: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface AttendanceCorrectionRecord {
  id: string;
  businessId: string;
  attendanceId: string;
  employeeId: string;
  attendanceDate: BusinessDate;
  previousStatus: string;
  newStatus: AttendanceStatus;
  previousIsPaid: boolean;
  newIsPaid: boolean;
  previousOvertimeMinutes: number;
  newOvertimeMinutes: number;
  reason: string;
  coveredByFinalizedPayrollItemId: string | null;
  correctedAtUtc: string;
  adjustmentAmountPaise?: number | null;
}

export interface AttendanceBoardItem {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  roleTitle: string | null;
  employeeStatus: EmployeeStatus;
  joiningDate: BusinessDate;
  exitDate: BusinessDate | null;
  record: AttendanceRecord | null;
  finalizedPayrollItemId: string | null;
  correctionCount: number;
}

export interface DailyAttendanceSummary {
  totalEmployees: number;
  markedCount: number;
  unmarkedCount: number;
  presentCount: number;
  absentCount: number;
  halfDayCount: number;
  leaveCount: number;
  paidLeaveCount: number;
  unpaidLeaveCount: number;
  holidayCount: number;
  totalOvertimeMinutes: number;
}

export interface MonthlyAttendanceSummary {
  periodMonth: PeriodMonth;
  totalDaysInMonth: number;
  markedDays: number;
  unmarkedDays: number;
  presentCount: number;
  absentCount: number;
  halfDayCount: number;
  leaveCount: number;
  paidLeaveCount: number;
  unpaidLeaveCount: number;
  holidayCount: number;
  totalOvertimeMinutes: number;
}

export interface FinalizedPayrollSnapshotForDelta {
  payrollItemId: string;
  salaryType: 'MONTHLY' | 'DAILY' | 'HOURLY' | 'FIXED';
  baseAmountPaise: number;
  halfDayRatioBps: number;
  overtimeRateType: 'NONE' | 'FIXED_HOURLY' | 'MULTIPLIER' | 'MANUAL';
  overtimeRateValue: number;
  prorationBasis: 'CALENDAR_DAYS' | 'NONE';
}

export interface AttendanceHistoryEntry {
  record: AttendanceRecord;
  employeeName: string;
  employeeCode: string;
  employeeStatus: EmployeeStatus;
  corrections: AttendanceCorrectionRecord[];
}

export function isValidAttendanceStatus(raw: string): raw is AttendanceStatus {
  return (ATTENDANCE_STATUSES as readonly string[]).includes(raw);
}

export function parseAttendanceStatus(raw: string): AttendanceStatus {
  const normalized = raw.trim().toUpperCase();
  if (!isValidAttendanceStatus(normalized)) {
    throw new ValidationError(
      `Unsupported attendance status "${raw}". Allowed: PRESENT, ABSENT, HALF_DAY, LEAVE, HOLIDAY.`
    );
  }
  return normalized;
}

/**
 * Enforces OD-012 Option A:
 * - HOLIDAY is paid by default (unless explicitly toggled unpaid).
 * - LEAVE MUST be explicitly classified as paid (true) or unpaid (false).
 * - PRESENT and HALF_DAY are paid work statuses; ABSENT is unpaid.
 */
export function resolveAttendancePaidFlag(
  status: AttendanceStatus,
  explicitIsPaid?: boolean | null
): boolean {
  switch (status) {
    case 'PRESENT':
    case 'HALF_DAY':
      return true;
    case 'ABSENT':
      return false;
    case 'HOLIDAY':
      return typeof explicitIsPaid === 'boolean' ? explicitIsPaid : true;
    case 'LEAVE':
      if (typeof explicitIsPaid !== 'boolean') {
        throw new ValidationError(
          'Leave attendance must be explicitly classified as Paid or Unpaid (OD-012).'
        );
      }
      return explicitIsPaid;
  }
}

export function validateOvertimeMinutes(rawMinutes: number): number {
  if (!Number.isInteger(rawMinutes) || rawMinutes < 0 || rawMinutes > 1440) {
    throw new ValidationError(
      'Overtime minutes must be a whole number between 0 and 1440.'
    );
  }
  return rawMinutes;
}

export function validateAttendanceReason(
  rawReason: string | undefined | null,
  required: boolean
): string {
  const trimmed = rawReason?.trim() ?? '';
  if (required && trimmed.length === 0) {
    throw new ValidationError(
      'Correction reason is required when modifying attendance covered by finalized payroll (OD-002).'
    );
  }
  if (trimmed.length > 300) {
    throw new ValidationError('Attendance reason/notes must be 300 characters or fewer.');
  }
  return trimmed || 'Owner attendance update';
}

export function normalizeOptionalNotes(raw?: string | null): string | null {
  const trimmed = raw?.trim() ?? '';
  if (trimmed.length > 300) {
    throw new ValidationError('Attendance notes must be 300 characters or fewer.');
  }
  return trimmed.length === 0 ? null : trimmed;
}

export function validateAttendanceDateForEmployee(params: {
  attendanceDateRaw: string;
  joiningDate: BusinessDate;
  exitDate: BusinessDate | null;
  employeeStatus: EmployeeStatus;
  allowBeforeJoiningDate?: boolean;
  isUpdatingExistingHistoricalRecord?: boolean;
}): BusinessDate {
  const attendanceDate = parseBusinessDate(params.attendanceDateRaw.trim());

  if (!params.isUpdatingExistingHistoricalRecord && params.employeeStatus === 'INACTIVE') {
    throw new ValidationError(
      'Cannot record new attendance for an Inactive employee. Reactivate the employee or inspect history.'
    );
  }

  if (!params.allowBeforeJoiningDate && attendanceDate < params.joiningDate) {
    throw new ValidationError(
      `Attendance date (${attendanceDate}) precedes employee joining date (${params.joiningDate}).`
    );
  }

  if (params.exitDate && attendanceDate > params.exitDate && !params.isUpdatingExistingHistoricalRecord) {
    throw new ValidationError(
      `Attendance date (${attendanceDate}) is after employee exit date (${params.exitDate}).`
    );
  }

  return attendanceDate;
}

export function getCalendarDaysInMonth(dateOrMonth: BusinessDate | PeriodMonth): number {
  const year = Number(dateOrMonth.slice(0, 4));
  const month = Number(dateOrMonth.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function roundHalfUpSigned(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator === 0) return 0;
  const sign = numerator < 0 ? -1 : 1;
  const absNum = Math.abs(numerator);
  return sign * Math.floor((absNum + denominator / 2) / denominator);
}

function attendancePayFactorBps(
  status: AttendanceStatus | 'UNMARKED',
  isPaid: boolean,
  halfDayRatioBps: number
): number {
  switch (status) {
    case 'PRESENT':
      return 10000;
    case 'HOLIDAY':
    case 'LEAVE':
      return isPaid ? 10000 : 0;
    case 'HALF_DAY':
      return halfDayRatioBps;
    case 'ABSENT':
    case 'UNMARKED':
    default:
      return 0;
  }
}

/**
 * Computes controlled carry-forward payroll pay delta (OD-002 Option C) against
 * a frozen finalized payroll snapshot without mutating finalized payroll_items.
 */
export function computeControlledPayrollDeltaPaise(params: {
  snapshot: FinalizedPayrollSnapshotForDelta;
  attendanceDate: BusinessDate;
  previousStatus: AttendanceStatus | 'UNMARKED';
  previousIsPaid: boolean;
  previousOvertimeMinutes: number;
  newStatus: AttendanceStatus;
  newIsPaid: boolean;
  newOvertimeMinutes: number;
}): number {
  const { snapshot, attendanceDate } = params;
  const prevBps = attendancePayFactorBps(
    params.previousStatus,
    params.previousIsPaid,
    snapshot.halfDayRatioBps
  );
  const nextBps = attendancePayFactorBps(
    params.newStatus,
    params.newIsPaid,
    snapshot.halfDayRatioBps
  );

  let baseDelta = 0;
  if (prevBps !== nextBps) {
    if (snapshot.salaryType === 'DAILY') {
      const prevPay = roundHalfUpSigned(snapshot.baseAmountPaise * prevBps, 10000);
      const nextPay = roundHalfUpSigned(snapshot.baseAmountPaise * nextBps, 10000);
      baseDelta = nextPay - prevPay;
    } else if (
      (snapshot.salaryType === 'MONTHLY' || snapshot.salaryType === 'FIXED') &&
      snapshot.prorationBasis === 'CALENDAR_DAYS'
    ) {
      const daysInMonth = getCalendarDaysInMonth(attendanceDate);
      const prevPay = roundHalfUpSigned(snapshot.baseAmountPaise * prevBps, daysInMonth * 10000);
      const nextPay = roundHalfUpSigned(snapshot.baseAmountPaise * nextBps, daysInMonth * 10000);
      baseDelta = nextPay - prevPay;
    }
  }

  let otDelta = 0;
  const diffOtMinutes = params.newOvertimeMinutes - params.previousOvertimeMinutes;
  if (diffOtMinutes !== 0) {
    if (snapshot.overtimeRateType === 'FIXED_HOURLY') {
      otDelta = roundHalfUpSigned(diffOtMinutes * snapshot.overtimeRateValue, 60);
    } else if (snapshot.overtimeRateType === 'MULTIPLIER' && snapshot.salaryType === 'HOURLY') {
      otDelta = roundHalfUpSigned(
        diffOtMinutes * snapshot.baseAmountPaise * snapshot.overtimeRateValue,
        60 * 10000
      );
    }
  }

  return baseDelta + otDelta;
}

export function summarizeDailyBoard(items: readonly AttendanceBoardItem[]): DailyAttendanceSummary {
  let markedCount = 0;
  let presentCount = 0;
  let absentCount = 0;
  let halfDayCount = 0;
  let leaveCount = 0;
  let paidLeaveCount = 0;
  let unpaidLeaveCount = 0;
  let holidayCount = 0;
  let totalOvertimeMinutes = 0;

  for (const item of items) {
    const rec = item.record;
    if (!rec) continue;
    markedCount += 1;
    totalOvertimeMinutes += rec.overtimeMinutes;
    switch (rec.status) {
      case 'PRESENT':
        presentCount += 1;
        break;
      case 'ABSENT':
        absentCount += 1;
        break;
      case 'HALF_DAY':
        halfDayCount += 1;
        break;
      case 'LEAVE':
        leaveCount += 1;
        if (rec.isPaid) paidLeaveCount += 1;
        else unpaidLeaveCount += 1;
        break;
      case 'HOLIDAY':
        holidayCount += 1;
        break;
    }
  }

  return {
    totalEmployees: items.length,
    markedCount,
    unmarkedCount: Math.max(0, items.length - markedCount),
    presentCount,
    absentCount,
    halfDayCount,
    leaveCount,
    paidLeaveCount,
    unpaidLeaveCount,
    holidayCount,
    totalOvertimeMinutes,
  };
}

export function summarizeMonthlyAttendance(
  periodMonthRaw: string,
  records: readonly AttendanceRecord[],
  expectedDaySlots?: number
): MonthlyAttendanceSummary {
  const periodMonth = parsePeriodMonth(periodMonthRaw.trim());
  const totalDaysInMonth = getCalendarDaysInMonth(periodMonth);
  const slotTotal = expectedDaySlots ?? totalDaysInMonth;

  let presentCount = 0;
  let absentCount = 0;
  let halfDayCount = 0;
  let leaveCount = 0;
  let paidLeaveCount = 0;
  let unpaidLeaveCount = 0;
  let holidayCount = 0;
  let totalOvertimeMinutes = 0;

  const uniqueDates = new Set<string>();
  for (const rec of records) {
    if (!rec.attendanceDate.startsWith(periodMonth)) continue;
    uniqueDates.add(`${rec.employeeId}:${rec.attendanceDate}`);
    totalOvertimeMinutes += rec.overtimeMinutes;
    switch (rec.status) {
      case 'PRESENT':
        presentCount += 1;
        break;
      case 'ABSENT':
        absentCount += 1;
        break;
      case 'HALF_DAY':
        halfDayCount += 1;
        break;
      case 'LEAVE':
        leaveCount += 1;
        if (rec.isPaid) paidLeaveCount += 1;
        else unpaidLeaveCount += 1;
        break;
      case 'HOLIDAY':
        holidayCount += 1;
        break;
    }
  }

  const markedDays = uniqueDates.size;

  return {
    periodMonth,
    totalDaysInMonth,
    markedDays,
    unmarkedDays: Math.max(0, slotTotal - markedDays),
    presentCount,
    absentCount,
    halfDayCount,
    leaveCount,
    paidLeaveCount,
    unpaidLeaveCount,
    holidayCount,
    totalOvertimeMinutes,
  };
}
