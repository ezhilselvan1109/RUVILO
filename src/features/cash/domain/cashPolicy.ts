import {
  parseBusinessDate,
  parsePeriodMonth,
  todayLocalBusinessDate,
  type BusinessDate,
  type PeriodMonth,
} from '@core/domain/BusinessDate';
import { toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import type { PaymentMethod } from '@core/domain/PaymentMethod';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';

export type CashAdjustmentType =
  | 'OPENING_BALANCE'
  | 'OWNER_DEPOSIT'
  | 'OWNER_WITHDRAWAL'
  | 'DRAWER_CORRECTION';

export type CashDirection = 'INFLOW' | 'OUTFLOW';
export type CashAdjustmentStatus = 'ACTIVE' | 'REVERSED';
export type CashPeriodPreset = 'TODAY' | 'THIS_MONTH' | 'ALL_TIME' | 'CUSTOM';

export type PaymentRecordSourceType =
  | 'INCOME'
  | 'EXPENSE'
  | 'SALARY_ADVANCE'
  | 'ADVANCE_REPAYMENT'
  | 'CASH_ADJUSTMENT';

export const MAX_CASH_NOTES_LENGTH = 240;
export const MAX_CASH_REVERSAL_REASON_LENGTH = 240;

export const CASH_ADJUSTMENT_TYPE_META: ReadonlyArray<{
  value: CashAdjustmentType;
  label: string;
  fixedDirection: CashDirection | null;
  helperText: string;
}> = [
  {
    value: 'OPENING_BALANCE',
    label: 'Opening Cash Balance',
    fixedDirection: 'INFLOW',
    helperText: 'Initial physical till balance (at most one active per business)',
  },
  {
    value: 'OWNER_DEPOSIT',
    label: 'Owner Deposit',
    fixedDirection: 'INFLOW',
    helperText: 'Owner cash added into drawer (excluded from P&L income)',
  },
  {
    value: 'OWNER_WITHDRAWAL',
    label: 'Owner Withdrawal',
    fixedDirection: 'OUTFLOW',
    helperText: 'Owner cash taken from drawer (excluded from P&L expense)',
  },
  {
    value: 'DRAWER_CORRECTION',
    label: 'Drawer Correction',
    fixedDirection: null,
    helperText: 'Physical cash count reconciliation (+ Inflow or - Outflow)',
  },
];

const VALID_ADJUSTMENT_TYPES = new Set<CashAdjustmentType>([
  'OPENING_BALANCE',
  'OWNER_DEPOSIT',
  'OWNER_WITHDRAWAL',
  'DRAWER_CORRECTION',
]);

export interface CashAdjustmentRecord {
  readonly id: string;
  readonly businessId: string;
  readonly ownerId: string;
  readonly adjustmentType: CashAdjustmentType;
  readonly direction: CashDirection;
  readonly paymentMethod: 'CASH';
  readonly amountPaise: MoneyPaise;
  readonly adjustmentDate: BusinessDate;
  readonly notes: string | null;
  readonly status: CashAdjustmentStatus;
  readonly reversedAtUtc: string | null;
  readonly reversalReason: string | null;
  readonly reversesId: string | null;
  readonly createdAtUtc: string;
}

export interface CashAdjustmentListItem extends CashAdjustmentRecord {
  readonly isClosedMonth: boolean;
}

export interface CashAdjustmentDetailRecord extends CashAdjustmentListItem {
  readonly isArchivedBusiness: boolean;
  readonly replacedOriginal: CashAdjustmentRecord | null;
  readonly replacementRecord: CashAdjustmentRecord | null;
}

export interface RawCashAdjustmentInput {
  adjustmentType: string;
  direction?: string;
  paymentMethod?: string;
  amountPaise: number;
  adjustmentDate: string;
  notes?: string | null;
}

export interface NormalizedCashAdjustmentInput {
  readonly adjustmentType: CashAdjustmentType;
  readonly direction: CashDirection;
  readonly paymentMethod: 'CASH';
  readonly amountPaise: MoneyPaise;
  readonly adjustmentDate: BusinessDate;
  readonly periodMonth: PeriodMonth;
  readonly notes: string | null;
}

export interface ChannelFlowBreakdown {
  readonly inflowsPaise: MoneyPaise;
  readonly outflowsPaise: MoneyPaise;
  readonly netPaise: MoneyPaise;
}

export interface AllChannelFlowTotals {
  readonly CASH: ChannelFlowBreakdown;
  readonly UPI: ChannelFlowBreakdown;
  readonly BANK: ChannelFlowBreakdown;
  readonly CARD: ChannelFlowBreakdown;
}

export interface SimpleChannelAmounts {
  readonly cashPaise: MoneyPaise;
  readonly upiPaise: MoneyPaise;
  readonly bankPaise: MoneyPaise;
  readonly cardPaise: MoneyPaise;
}

export interface CashDrawerPeriodBreakdown {
  readonly cashReceivedPaise: MoneyPaise;
  readonly cashPaidPaise: MoneyPaise;
  readonly periodCashNetPaise: MoneyPaise;
  readonly openingAndDrawerInflowsPaise: MoneyPaise;
  readonly drawerOutflowsPaise: MoneyPaise;
  readonly operatingCashInflowsPaise: MoneyPaise;
  readonly operatingCashOutflowsPaise: MoneyPaise;
  readonly advanceRepaymentCashInflowsPaise: MoneyPaise;
  readonly advanceCashOutflowsPaise: MoneyPaise;
}

export interface CashFinRecMetrics {
  readonly totalActiveIncomePaise: MoneyPaise;
  readonly nonSalaryExpensePaise: MoneyPaise;
  readonly paidSalaryExpensePaise: MoneyPaise;
  readonly operatingSurplusPaise: MoneyPaise;
  readonly cashBasisNetProfitPaise: MoneyPaise;
  readonly payableSalariesPaise: MoneyPaise;
}

export interface CashAndChannelSummary {
  readonly asOfDate: BusinessDate;
  readonly startDate: BusinessDate | null;
  readonly endDate: BusinessDate | null;
  /** Cumulative physical drawer balance (`CASH` inflows - outflows <= `asOfDate`). */
  readonly physicalCashBalancePaise: MoneyPaise;
  /** Owner Q5: Non-blocking flag indicating drawer cash is below zero. */
  readonly hasNegativeCashBalance: boolean;
  /** Cumulative closing net balance per channel (`<= asOfDate`). */
  readonly channelClosingNetPaise: SimpleChannelAmounts;
  /** All-source Inflow / Outflow / Net movement per channel within `[startDate, endDate]`. */
  readonly channels: AllChannelFlowTotals;
  /** Period active Income inflows per channel (`source_type = 'INCOME'`). */
  readonly incomeChannelInflowsPaise: SimpleChannelAmounts;
  /** Period physical cash drawer source breakdown. */
  readonly cashBreakdown: CashDrawerPeriodBreakdown;
  /** Distinct `FIN-REC-001` Option A financial recognition metrics. */
  readonly finRec: CashFinRecMetrics;
}

export interface PeriodPaymentAggregateRow {
  readonly paymentMethod: PaymentMethod;
  readonly direction: CashDirection;
  readonly sourceType: PaymentRecordSourceType;
  readonly totalPaise: number;
}

export function toCashPeriodMonthFromDate(date: BusinessDate): PeriodMonth {
  return parsePeriodMonth(date.slice(0, 7));
}

export function getCashAdjustmentTypeLabel(type: CashAdjustmentType): string {
  switch (type) {
    case 'OPENING_BALANCE':
      return 'Opening Cash';
    case 'OWNER_DEPOSIT':
      return 'Owner Deposit';
    case 'OWNER_WITHDRAWAL':
      return 'Owner Withdrawal';
    case 'DRAWER_CORRECTION':
      return 'Drawer Correction';
  }
}

export function getLockedDirectionForType(type: CashAdjustmentType): CashDirection | null {
  switch (type) {
    case 'OPENING_BALANCE':
    case 'OWNER_DEPOSIT':
      return 'INFLOW';
    case 'OWNER_WITHDRAWAL':
      return 'OUTFLOW';
    case 'DRAWER_CORRECTION':
      return null;
  }
}

export function validateCashAdjustmentInput(
  input: RawCashAdjustmentInput
): NormalizedCashAdjustmentInput {
  const adjustmentType = input.adjustmentType.trim().toUpperCase() as CashAdjustmentType;
  if (!VALID_ADJUSTMENT_TYPES.has(adjustmentType)) {
    throw new ValidationError(
      'Adjustment type must be Opening Balance, Owner Deposit, Owner Withdrawal, or Drawer Correction.'
    );
  }

  // OD-014 & ARCH-FIX-001 §F: Cash adjustments are strictly CASH-only.
  if (input.paymentMethod !== undefined) {
    const methodNormalized = input.paymentMethod.trim().toUpperCase();
    if (methodNormalized !== 'CASH') {
      throw new DomainRuleError(
        'Cash drawer adjustments strictly support payment method CASH only (OD-014).'
      );
    }
  }

  const rawDir = input.direction?.trim().toUpperCase();
  const lockedDirection = getLockedDirectionForType(adjustmentType);
  let resolvedDirection: CashDirection;

  if (lockedDirection !== null) {
    if (rawDir !== undefined && rawDir.length > 0 && rawDir !== lockedDirection) {
      throw new DomainRuleError(
        `${getCashAdjustmentTypeLabel(adjustmentType)} must use direction ${lockedDirection}.`
      );
    }
    resolvedDirection = lockedDirection;
  } else {
    if (rawDir !== 'INFLOW' && rawDir !== 'OUTFLOW') {
      throw new ValidationError('Drawer Correction requires direction INFLOW or OUTFLOW.');
    }
    resolvedDirection = rawDir;
  }

  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new ValidationError('Cash adjustment amount must be greater than zero.');
  }
  const amountPaise = toMoneyPaise(input.amountPaise);

  const adjustmentDate = parseBusinessDate(input.adjustmentDate.trim());
  const periodMonth = toCashPeriodMonthFromDate(adjustmentDate);

  const notesRaw = input.notes?.trim() ?? '';
  if (notesRaw.length > MAX_CASH_NOTES_LENGTH) {
    throw new ValidationError(`Notes must be ${MAX_CASH_NOTES_LENGTH} characters or fewer.`);
  }

  return {
    adjustmentType,
    direction: resolvedDirection,
    paymentMethod: 'CASH',
    amountPaise,
    adjustmentDate,
    periodMonth,
    notes: notesRaw.length === 0 ? null : notesRaw,
  };
}

export function validateCashReversalReason(rawReason: string): string {
  const reason = rawReason.trim();
  if (!reason) {
    throw new ValidationError('A reversal reason is required for auditability (OD-007).');
  }
  if (reason.length > MAX_CASH_REVERSAL_REASON_LENGTH) {
    throw new ValidationError(
      `Reversal reason must be ${MAX_CASH_REVERSAL_REASON_LENGTH} characters or fewer.`
    );
  }
  return reason;
}

export function resolveCashPeriodRange(
  preset: CashPeriodPreset,
  customRange?: { startDate?: string; endDate?: string },
  referenceToday?: BusinessDate
): {
  preset: CashPeriodPreset;
  asOfDate: BusinessDate;
  startDate: BusinessDate | null;
  endDate: BusinessDate | null;
} {
  const today = referenceToday ?? todayLocalBusinessDate();

  if (preset === 'TODAY') {
    return {
      preset,
      asOfDate: today,
      startDate: today,
      endDate: today,
    };
  }

  if (preset === 'THIS_MONTH') {
    const yyyy = Number(today.slice(0, 4));
    const mm = Number(today.slice(5, 7));
    const lastDay = new Date(Date.UTC(yyyy, mm, 0)).getUTCDate();
    const monthPrefix = today.slice(0, 7);
    const startDate = parseBusinessDate(`${monthPrefix}-01`);
    const endDate = parseBusinessDate(`${monthPrefix}-${String(lastDay).padStart(2, '0')}`);
    return {
      preset,
      asOfDate: endDate,
      startDate,
      endDate,
    };
  }

  if (preset === 'ALL_TIME') {
    return {
      preset,
      asOfDate: '9999-12-31' as BusinessDate,
      startDate: null,
      endDate: null,
    };
  }

  const startRaw = customRange?.startDate?.trim() ?? '';
  const endRaw = customRange?.endDate?.trim() ?? '';
  if (!startRaw || !endRaw) {
    throw new ValidationError('Custom period filter requires both start date and end date.');
  }
  const startDate = parseBusinessDate(startRaw);
  const endDate = parseBusinessDate(endRaw);
  if (startDate > endDate) {
    throw new ValidationError('Start date cannot be after end date.');
  }

  return {
    preset: 'CUSTOM',
    asOfDate: endDate,
    startDate,
    endDate,
  };
}

/**
 * Pure Cash & Channel + `FIN-REC-001` Option A calculator (`OD-014`, `FR-CASH-001`, `FR-CASH-002`).
 * Supports pre-aggregated SQLite `GROUP BY` rows (`O(1)` memory) for scalability up to 100k+ txns.
 */
export function computeCashAndChannelSummary(params: {
  asOfDate: BusinessDate;
  startDate: BusinessDate | null;
  endDate: BusinessDate | null;
  cumulativeNetByMethod: Partial<Record<PaymentMethod, number>>;
  periodPaymentAggregates: readonly PeriodPaymentAggregateRow[];
  activeIncomePaise: number;
  nonSalaryExpensePaise: number;
  paidSalaryExpensePaise: number;
  payableSalariesPaise: number;
}): CashAndChannelSummary {
  const closingCash = toMoneyPaise(params.cumulativeNetByMethod.CASH ?? 0);
  const closingUpi = toMoneyPaise(params.cumulativeNetByMethod.UPI ?? 0);
  const closingBank = toMoneyPaise(params.cumulativeNetByMethod.BANK ?? 0);
  const closingCard = toMoneyPaise(params.cumulativeNetByMethod.CARD ?? 0);

  const inflows: Record<PaymentMethod, number> = { CASH: 0, UPI: 0, BANK: 0, CARD: 0 };
  const outflows: Record<PaymentMethod, number> = { CASH: 0, UPI: 0, BANK: 0, CARD: 0 };
  const incomeInflows: Record<PaymentMethod, number> = { CASH: 0, UPI: 0, BANK: 0, CARD: 0 };

  let openingAndDrawerInflows = 0;
  let drawerOutflows = 0;
  let operatingCashInflows = 0;
  let operatingCashOutflows = 0;
  let advanceRepaymentCashInflows = 0;
  let advanceCashOutflows = 0;

  for (const agg of params.periodPaymentAggregates) {
    if (!Number.isInteger(agg.totalPaise) || agg.totalPaise < 0) {
      throw new ValidationError('Channel aggregate monetary amount must be a non-negative integer.');
    }

    if (agg.direction === 'INFLOW') {
      inflows[agg.paymentMethod] += agg.totalPaise;
      if (agg.sourceType === 'INCOME') {
        incomeInflows[agg.paymentMethod] += agg.totalPaise;
      }
      if (agg.paymentMethod === 'CASH') {
        if (agg.sourceType === 'CASH_ADJUSTMENT') {
          openingAndDrawerInflows += agg.totalPaise;
        } else if (agg.sourceType === 'INCOME') {
          operatingCashInflows += agg.totalPaise;
        } else if (agg.sourceType === 'ADVANCE_REPAYMENT') {
          advanceRepaymentCashInflows += agg.totalPaise;
        }
      }
    } else {
      outflows[agg.paymentMethod] += agg.totalPaise;
      if (agg.paymentMethod === 'CASH') {
        if (agg.sourceType === 'CASH_ADJUSTMENT') {
          drawerOutflows += agg.totalPaise;
        } else if (agg.sourceType === 'EXPENSE') {
          operatingCashOutflows += agg.totalPaise;
        } else if (agg.sourceType === 'SALARY_ADVANCE') {
          advanceCashOutflows += agg.totalPaise;
        }
      }
    }
  }

  const makeChannelBreakdown = (method: PaymentMethod): ChannelFlowBreakdown => ({
    inflowsPaise: toMoneyPaise(inflows[method]),
    outflowsPaise: toMoneyPaise(outflows[method]),
    netPaise: toMoneyPaise(inflows[method] - outflows[method]),
  });

  const totalActiveIncomePaise = toMoneyPaise(params.activeIncomePaise);
  const nonSalaryExpensePaise = toMoneyPaise(params.nonSalaryExpensePaise);
  const paidSalaryExpensePaise = toMoneyPaise(params.paidSalaryExpensePaise);
  const operatingSurplusPaise = toMoneyPaise(
    totalActiveIncomePaise - (nonSalaryExpensePaise + paidSalaryExpensePaise)
  );
  const cashBasisNetProfitPaise = toMoneyPaise(
    totalActiveIncomePaise - nonSalaryExpensePaise - paidSalaryExpensePaise
  );

  return {
    asOfDate: params.asOfDate,
    startDate: params.startDate,
    endDate: params.endDate,
    physicalCashBalancePaise: closingCash,
    hasNegativeCashBalance: closingCash < 0,
    channelClosingNetPaise: {
      cashPaise: closingCash,
      upiPaise: closingUpi,
      bankPaise: closingBank,
      cardPaise: closingCard,
    },
    channels: {
      CASH: makeChannelBreakdown('CASH'),
      UPI: makeChannelBreakdown('UPI'),
      BANK: makeChannelBreakdown('BANK'),
      CARD: makeChannelBreakdown('CARD'),
    },
    incomeChannelInflowsPaise: {
      cashPaise: toMoneyPaise(incomeInflows.CASH),
      upiPaise: toMoneyPaise(incomeInflows.UPI),
      bankPaise: toMoneyPaise(incomeInflows.BANK),
      cardPaise: toMoneyPaise(incomeInflows.CARD),
    },
    cashBreakdown: {
      cashReceivedPaise: toMoneyPaise(inflows.CASH),
      cashPaidPaise: toMoneyPaise(outflows.CASH),
      periodCashNetPaise: toMoneyPaise(inflows.CASH - outflows.CASH),
      openingAndDrawerInflowsPaise: toMoneyPaise(openingAndDrawerInflows),
      drawerOutflowsPaise: toMoneyPaise(drawerOutflows),
      operatingCashInflowsPaise: toMoneyPaise(operatingCashInflows),
      operatingCashOutflowsPaise: toMoneyPaise(operatingCashOutflows),
      advanceRepaymentCashInflowsPaise: toMoneyPaise(advanceRepaymentCashInflows),
      advanceCashOutflowsPaise: toMoneyPaise(advanceCashOutflows),
    },
    finRec: {
      totalActiveIncomePaise,
      nonSalaryExpensePaise,
      paidSalaryExpensePaise,
      operatingSurplusPaise,
      cashBasisNetProfitPaise,
      payableSalariesPaise: toMoneyPaise(params.payableSalariesPaise),
    },
  };
}
