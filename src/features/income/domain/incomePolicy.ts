import {
  parseBusinessDate,
  parsePeriodMonth,
  type BusinessDate,
  type PeriodMonth,
} from '@core/domain/BusinessDate';
import { toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { ValidationError } from '@core/errors/AppError';

export type IncomePaymentMethod = 'CASH' | 'UPI' | 'BANK' | 'CARD';
export type IncomeStatus = 'ACTIVE' | 'REVERSED' | 'DELETED';

export interface IncomeCategoryItem {
  readonly id: string;
  readonly businessId: string;
  readonly name: string;
  readonly isSystemDefault: boolean;
  readonly status: 'ACTIVE' | 'INACTIVE';
}

export const INCOME_PAYMENT_METHODS: ReadonlyArray<{
  value: IncomePaymentMethod;
  label: string;
}> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK', label: 'Bank' },
  { value: 'CARD', label: 'Card' },
];

const VALID_METHODS = new Set<IncomePaymentMethod>(['CASH', 'UPI', 'BANK', 'CARD']);

export const MAX_INCOME_REFERENCE_LENGTH = 80;
export const MAX_INCOME_DESCRIPTION_LENGTH = 300;
export const MAX_REVERSAL_REASON_LENGTH = 240;

export interface IncomeAttachmentRecord {
  readonly id: string;
  readonly businessId: string;
  readonly ownerId: string;
  readonly entityType: 'INCOME';
  readonly entityId: string;
  readonly relativePath: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Hex: string;
  readonly createdAtUtc: string;
}

export interface IncomeRecord {
  readonly id: string;
  readonly businessId: string;
  readonly ownerId: string;
  readonly categoryId: string;
  readonly categoryName: string;
  readonly transactionDate: BusinessDate;
  readonly amountPaise: MoneyPaise;
  readonly paymentMethod: IncomePaymentMethod;
  readonly referenceNo: string | null;
  readonly description: string | null;
  readonly status: IncomeStatus;
  readonly deletedAtUtc: string | null;
  readonly reversedAtUtc: string | null;
  readonly reversalReason: string | null;
  readonly reversesId: string | null;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface IncomeListItem extends IncomeRecord {
  readonly attachment: IncomeAttachmentRecord | null;
  readonly isClosedMonth: boolean;
}

export interface IncomeDetailRecord extends IncomeListItem {
  readonly isArchivedBusiness: boolean;
  readonly replacedOriginal: IncomeRecord | null;
  readonly replacementRecord: IncomeRecord | null;
}

export interface ChannelTotals {
  readonly cashPaise: MoneyPaise;
  readonly upiPaise: MoneyPaise;
  readonly bankPaise: MoneyPaise;
  readonly cardPaise: MoneyPaise;
}

export interface FinRecMetricsSummary {
  readonly asOfDate: BusinessDate;
  readonly startDate: BusinessDate | null;
  readonly endDate: BusinessDate | null;
  /** Physical drawer liquidity strictly from CASH inflows minus CASH outflows. */
  readonly physicalCashBalancePaise: MoneyPaise;
  /** Cumulative channel net balances across CASH, UPI, BANK, CARD as of `asOfDate`. */
  readonly channelNetPaise: ChannelTotals;
  /** Active inflows aggregated per channel for the requested window (or all dates). */
  readonly channelInflowsPaise: ChannelTotals;
  readonly totalActiveIncomePaise: MoneyPaise;
  readonly nonSalaryExpensePaise: MoneyPaise;
  readonly paidSalaryExpensePaise: MoneyPaise;
  readonly operatingSurplusPaise: MoneyPaise;
  readonly cashBasisNetProfitPaise: MoneyPaise;
  readonly payableSalariesPaise: MoneyPaise;
}

export interface RawIncomeInput {
  categoryId: string;
  transactionDate: string;
  amountPaise: number;
  paymentMethod: string;
  referenceNo?: string | null;
  description?: string | null;
}

export interface NormalizedIncomeInput {
  readonly categoryId: string;
  readonly transactionDate: BusinessDate;
  readonly periodMonth: PeriodMonth;
  readonly amountPaise: MoneyPaise;
  readonly paymentMethod: IncomePaymentMethod;
  readonly referenceNo: string | null;
  readonly description: string | null;
}

export function getPaymentMethodLabel(method: IncomePaymentMethod): string {
  switch (method) {
    case 'CASH':
      return 'Cash';
    case 'UPI':
      return 'UPI';
    case 'BANK':
      return 'Bank';
    case 'CARD':
      return 'Card';
  }
}

export function toPeriodMonthFromDate(date: BusinessDate): PeriodMonth {
  return parsePeriodMonth(date.slice(0, 7));
}

export function validateIncomeInput(input: RawIncomeInput): NormalizedIncomeInput {
  const categoryId = input.categoryId.trim();
  if (!categoryId) {
    throw new ValidationError('Income category is required.');
  }

  const transactionDate = parseBusinessDate(input.transactionDate.trim());
  const periodMonth = toPeriodMonthFromDate(transactionDate);

  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new ValidationError('Income amount must be greater than zero.');
  }
  const amountPaise = toMoneyPaise(input.amountPaise);

  const method = input.paymentMethod.trim().toUpperCase() as IncomePaymentMethod;
  if (!VALID_METHODS.has(method)) {
    throw new ValidationError('Payment method must be Cash, UPI, Bank, or Card.');
  }

  const refRaw = input.referenceNo?.trim() ?? '';
  if (refRaw.length > MAX_INCOME_REFERENCE_LENGTH) {
    throw new ValidationError(
      `Reference number must be ${MAX_INCOME_REFERENCE_LENGTH} characters or fewer.`
    );
  }

  const descRaw = input.description?.trim() ?? '';
  if (descRaw.length > MAX_INCOME_DESCRIPTION_LENGTH) {
    throw new ValidationError(
      `Description must be ${MAX_INCOME_DESCRIPTION_LENGTH} characters or fewer.`
    );
  }

  return {
    categoryId,
    transactionDate,
    periodMonth,
    amountPaise,
    paymentMethod: method,
    referenceNo: refRaw.length === 0 ? null : refRaw,
    description: descRaw.length === 0 ? null : descRaw,
  };
}

export function validateReversalReason(rawReason: string): string {
  const reason = rawReason.trim();
  if (!reason) {
    throw new ValidationError('A reversal reason is required for auditability (OD-007).');
  }
  if (reason.length > MAX_REVERSAL_REASON_LENGTH) {
    throw new ValidationError(
      `Reversal reason must be ${MAX_REVERSAL_REASON_LENGTH} characters or fewer.`
    );
  }
  return reason;
}

export interface PostedPaymentAggregateInput {
  readonly paymentMethod: IncomePaymentMethod;
  readonly direction: 'INFLOW' | 'OUTFLOW';
  readonly sourceType:
    | 'INCOME'
    | 'EXPENSE'
    | 'SALARY_ADVANCE'
    | 'ADVANCE_REPAYMENT'
    | 'CASH_ADJUSTMENT';
  readonly amountPaise: number;
  readonly transactionDate: BusinessDate;
}

/**
 * Pure FIN-REC-001 calculation (`financial-data-design.md` §4.1):
 * Keeps Physical Cash Balance (`CASH` inflows - outflows), channel totals,
 * Operating Surplus, Cash-Basis Net Profit, and Payable Salaries strictly separated.
 */
export function computeFinRecSummary(params: {
  asOfDate: BusinessDate;
  startDate: BusinessDate | null;
  endDate: BusinessDate | null;
  postedPayments: readonly PostedPaymentAggregateInput[];
  activeIncomePaise: number;
  nonSalaryExpensePaise: number;
  paidSalaryExpensePaise: number;
  payableSalariesPaise: number;
}): FinRecMetricsSummary {
  const netByMethod: Record<IncomePaymentMethod, number> = {
    CASH: 0,
    UPI: 0,
    BANK: 0,
    CARD: 0,
  };
  const inflowByMethod: Record<IncomePaymentMethod, number> = {
    CASH: 0,
    UPI: 0,
    BANK: 0,
    CARD: 0,
  };

  for (const row of params.postedPayments) {
    const signed = row.direction === 'INFLOW' ? row.amountPaise : -row.amountPaise;
    if (row.transactionDate <= params.asOfDate) {
      netByMethod[row.paymentMethod] += signed;
    }
    const inPeriod =
      (!params.startDate || row.transactionDate >= params.startDate) &&
      (!params.endDate || row.transactionDate <= params.endDate);
    if (inPeriod && row.direction === 'INFLOW' && row.sourceType === 'INCOME') {
      inflowByMethod[row.paymentMethod] += row.amountPaise;
    }
  }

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
    physicalCashBalancePaise: toMoneyPaise(netByMethod.CASH),
    channelNetPaise: {
      cashPaise: toMoneyPaise(netByMethod.CASH),
      upiPaise: toMoneyPaise(netByMethod.UPI),
      bankPaise: toMoneyPaise(netByMethod.BANK),
      cardPaise: toMoneyPaise(netByMethod.CARD),
    },
    channelInflowsPaise: {
      cashPaise: toMoneyPaise(inflowByMethod.CASH),
      upiPaise: toMoneyPaise(inflowByMethod.UPI),
      bankPaise: toMoneyPaise(inflowByMethod.BANK),
      cardPaise: toMoneyPaise(inflowByMethod.CARD),
    },
    totalActiveIncomePaise,
    nonSalaryExpensePaise,
    paidSalaryExpensePaise,
    operatingSurplusPaise,
    cashBasisNetProfitPaise,
    payableSalariesPaise: toMoneyPaise(params.payableSalariesPaise),
  };
}
