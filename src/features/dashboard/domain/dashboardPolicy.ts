import { parseBusinessDate, type BusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise, toNonNegativePaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import type { PaymentMethod } from '@core/domain/PaymentMethod';
import { ValidationError } from '@core/errors/AppError';
import type { AttendanceStatus } from '@features/attendance/domain/attendancePolicy';
import {
  computeCashAndChannelSummary,
  type CashAndChannelSummary,
  type CashDirection,
  type PaymentRecordSourceType,
  type PeriodPaymentAggregateRow,
} from '@features/cash/domain/cashPolicy';

export type DashboardActivityType =
  | 'INCOME'
  | 'EXPENSE'
  | 'SALARY_PAYMENT'
  | 'CASH_ADJUSTMENT'
  | 'SALARY_ADVANCE'
  | 'ADVANCE_REPAYMENT';

export interface DashboardTodayAttendanceInput {
  readonly status: AttendanceStatus;
  readonly isPaid: boolean;
}

export interface DashboardAttendanceSummary {
  readonly referenceDate: BusinessDate;
  readonly activeEmployeeCount: number;
  readonly markedCount: number;
  readonly unmarkedCount: number;
  readonly presentCount: number;
  readonly absentCount: number;
  readonly halfDayCount: number;
  readonly leaveCount: number;
  readonly paidLeaveCount: number;
  readonly unpaidLeaveCount: number;
  readonly holidayCount: number;
}

export interface DashboardOpenAdvancesSummary {
  readonly openAdvanceCount: number;
  readonly totalOutstandingPaise: MoneyPaise;
}

export interface DashboardRecentActivityInput {
  readonly id: string;
  readonly activityType: DashboardActivityType;
  readonly direction: CashDirection;
  readonly title: string;
  readonly subtitle: string | null;
  readonly paymentMethod: PaymentMethod;
  readonly amountPaise: number;
  readonly transactionDate: BusinessDate;
  readonly createdAtUtc: string;
  readonly status: 'ACTIVE' | 'POSTED' | 'COMPLETED' | 'APPLIED' | 'REVERSED' | 'DELETED' | 'CANCELLED';
}

export interface DashboardRecentActivityItem {
  readonly id: string;
  readonly activityType: DashboardActivityType;
  readonly direction: CashDirection;
  readonly title: string;
  readonly subtitle: string | null;
  readonly paymentMethod: PaymentMethod;
  readonly amountPaise: MoneyPaise;
  readonly transactionDate: BusinessDate;
  readonly createdAtUtc: string;
}

export interface DashboardPeriodInputs {
  readonly paymentAggregates: readonly PeriodPaymentAggregateRow[];
  readonly activeIncomePaise: number;
  readonly nonSalaryExpensePaise: number;
  readonly paidSalaryExpensePaise: number;
}

export interface ComputeDashboardSnapshotParams {
  readonly referenceToday: BusinessDate;
  readonly activeEmployeeCount: number;
  readonly todayAttendanceRows: readonly DashboardTodayAttendanceInput[];
  readonly cumulativeNetByMethod: Partial<Record<PaymentMethod, number>>;
  readonly todayTotals: DashboardPeriodInputs;
  readonly monthTotals: DashboardPeriodInputs;
  readonly payableSalariesPaise: number;
  readonly openAdvanceCount: number;
  readonly openAdvanceOutstandingPaise: number;
  readonly recentActivities: readonly DashboardRecentActivityInput[];
  readonly recentLimit?: number;
}

export interface DashboardSnapshot {
  readonly referenceToday: BusinessDate;
  readonly monthStartDate: BusinessDate;
  readonly attendance: DashboardAttendanceSummary;
  readonly todaySummary: CashAndChannelSummary;
  readonly monthSummary: CashAndChannelSummary;
  readonly openAdvances: DashboardOpenAdvancesSummary;
  readonly recentActivities: readonly DashboardRecentActivityItem[];
  readonly hasEmptyBusinessData: boolean;
}

export const DEFAULT_DASHBOARD_RECENT_LIMIT = 10;
export const MAX_DASHBOARD_RECENT_LIMIT = 50;

function assertNonNegativeInteger(value: number, fieldName: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(`${fieldName} must be a non-negative integer (got ${value}).`);
  }
  return value;
}

/**
 * Computes today's operational attendance summary across active staff (`FR-DASH-001`),
 * deriving `unmarkedCount` strictly from active roster vs marked rows without silent Present defaults.
 */
export function computeDashboardAttendanceSummary(params: {
  referenceDate: BusinessDate;
  activeEmployeeCount: number;
  todayRows: readonly DashboardTodayAttendanceInput[];
}): DashboardAttendanceSummary {
  const referenceDate = parseBusinessDate(params.referenceDate);
  const activeEmployeeCount = assertNonNegativeInteger(
    params.activeEmployeeCount,
    'Active employee count'
  );

  let presentCount = 0;
  let absentCount = 0;
  let halfDayCount = 0;
  let leaveCount = 0;
  let paidLeaveCount = 0;
  let unpaidLeaveCount = 0;
  let holidayCount = 0;

  for (const row of params.todayRows) {
    switch (row.status) {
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
        if (row.isPaid) {
          paidLeaveCount += 1;
        } else {
          unpaidLeaveCount += 1;
        }
        break;
      case 'HOLIDAY':
        holidayCount += 1;
        break;
      default: {
        const exhaustiveCheck: never = row.status;
        throw new ValidationError(`Unsupported attendance status: ${String(exhaustiveCheck)}`);
      }
    }
  }

  const markedCount = params.todayRows.length;
  const unmarkedCount = Math.max(0, activeEmployeeCount - markedCount);

  return {
    referenceDate,
    activeEmployeeCount,
    markedCount,
    unmarkedCount,
    presentCount,
    absentCount,
    halfDayCount,
    leaveCount,
    paidLeaveCount,
    unpaidLeaveCount,
    holidayCount,
  };
}

const VALID_ACTIVE_ACTIVITY_STATUSES = new Set<DashboardRecentActivityInput['status']>([
  'ACTIVE',
  'POSTED',
  'COMPLETED',
  'APPLIED',
]);

/**
 * Filters out reversed/deleted ledger rows and deterministically orders up to `limit`
 * recent business activities newest-first (`FR-DASH-002`).
 */
export function normalizeRecentDashboardActivities(
  rawItems: readonly DashboardRecentActivityInput[],
  limit = DEFAULT_DASHBOARD_RECENT_LIMIT
): readonly DashboardRecentActivityItem[] {
  if (!Number.isInteger(limit) || limit <= 0 || limit > MAX_DASHBOARD_RECENT_LIMIT) {
    throw new ValidationError(
      `Dashboard recent activity limit must be an integer between 1 and ${MAX_DASHBOARD_RECENT_LIMIT}.`
    );
  }

  const activeOnly: DashboardRecentActivityItem[] = [];
  for (const item of rawItems) {
    if (!VALID_ACTIVE_ACTIVITY_STATUSES.has(item.status)) {
      continue;
    }
    const cleanTitle = item.title.trim();
    if (!cleanTitle) {
      continue;
    }
    activeOnly.push({
      id: item.id.trim(),
      activityType: item.activityType,
      direction: item.direction,
      title: cleanTitle,
      subtitle: item.subtitle?.trim() ? item.subtitle.trim() : null,
      paymentMethod: item.paymentMethod,
      amountPaise: toNonNegativePaise(item.amountPaise),
      transactionDate: parseBusinessDate(item.transactionDate),
      createdAtUtc: item.createdAtUtc,
    });
  }

  activeOnly.sort((a, b) => {
    if (a.transactionDate !== b.transactionDate) {
      return a.transactionDate > b.transactionDate ? -1 : 1;
    }
    if (a.createdAtUtc !== b.createdAtUtc) {
      return a.createdAtUtc > b.createdAtUtc ? -1 : 1;
    }
    return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
  });

  return activeOnly.slice(0, limit);
}

/**
 * Pure `W4-F2` Dashboard snapshot aggregator (`FR-DASH-001`–`002`, `AC-DASH-001`, `FIN-REC-001`).
 * Delegates cash/channel/P&L/payable math to `computeCashAndChannelSummary` so money & profit
 * equations remain strictly unified across Money (`SCR-17`) and Dashboard (`SCR-07`).
 */
export function computeDashboardSnapshot(
  params: ComputeDashboardSnapshotParams
): DashboardSnapshot {
  const referenceToday = parseBusinessDate(params.referenceToday);
  const monthStartDate = `${referenceToday.slice(0, 7)}-01` as BusinessDate;

  const attendance = computeDashboardAttendanceSummary({
    referenceDate: referenceToday,
    activeEmployeeCount: params.activeEmployeeCount,
    todayRows: params.todayAttendanceRows,
  });

  const payableSalariesPaise = assertNonNegativeInteger(
    params.payableSalariesPaise,
    'Payable salaries'
  );

  const todaySummary = computeCashAndChannelSummary({
    asOfDate: referenceToday,
    startDate: referenceToday,
    endDate: referenceToday,
    cumulativeNetByMethod: params.cumulativeNetByMethod,
    periodPaymentAggregates: params.todayTotals.paymentAggregates,
    activeIncomePaise: assertNonNegativeInteger(
      params.todayTotals.activeIncomePaise,
      'Today active income'
    ),
    nonSalaryExpensePaise: assertNonNegativeInteger(
      params.todayTotals.nonSalaryExpensePaise,
      'Today non-salary expense'
    ),
    paidSalaryExpensePaise: assertNonNegativeInteger(
      params.todayTotals.paidSalaryExpensePaise,
      'Today paid salary expense'
    ),
    payableSalariesPaise,
  });

  const monthSummary = computeCashAndChannelSummary({
    asOfDate: referenceToday,
    startDate: monthStartDate,
    endDate: referenceToday,
    cumulativeNetByMethod: params.cumulativeNetByMethod,
    periodPaymentAggregates: params.monthTotals.paymentAggregates,
    activeIncomePaise: assertNonNegativeInteger(
      params.monthTotals.activeIncomePaise,
      'Monthly active income'
    ),
    nonSalaryExpensePaise: assertNonNegativeInteger(
      params.monthTotals.nonSalaryExpensePaise,
      'Monthly non-salary expense'
    ),
    paidSalaryExpensePaise: assertNonNegativeInteger(
      params.monthTotals.paidSalaryExpensePaise,
      'Monthly paid salary expense'
    ),
    payableSalariesPaise,
  });

  const openAdvanceCount = assertNonNegativeInteger(
    params.openAdvanceCount,
    'Open advance count'
  );
  const totalOutstandingPaise = toNonNegativePaise(params.openAdvanceOutstandingPaise);

  const recentActivities = normalizeRecentDashboardActivities(
    params.recentActivities,
    params.recentLimit ?? DEFAULT_DASHBOARD_RECENT_LIMIT
  );

  const hasChannelActivity =
    todaySummary.physicalCashBalancePaise !== 0 ||
    todaySummary.channelClosingNetPaise.upiPaise !== 0 ||
    todaySummary.channelClosingNetPaise.bankPaise !== 0 ||
    todaySummary.channelClosingNetPaise.cardPaise !== 0 ||
    monthSummary.finRec.totalActiveIncomePaise !== 0 ||
    monthSummary.finRec.nonSalaryExpensePaise !== 0 ||
    monthSummary.finRec.paidSalaryExpensePaise !== 0;

  const hasEmptyBusinessData =
    attendance.activeEmployeeCount === 0 &&
    !hasChannelActivity &&
    payableSalariesPaise === 0 &&
    openAdvanceCount === 0 &&
    totalOutstandingPaise === 0 &&
    recentActivities.length === 0;

  return {
    referenceToday,
    monthStartDate,
    attendance,
    todaySummary,
    monthSummary,
    openAdvances: {
      openAdvanceCount,
      totalOutstandingPaise,
    },
    recentActivities,
    hasEmptyBusinessData,
  };
}

export type { PeriodPaymentAggregateRow, PaymentRecordSourceType, CashDirection };
export { toMoneyPaise };
