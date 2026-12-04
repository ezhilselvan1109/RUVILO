import {
  parseBusinessDate,
  parsePeriodMonth,
  type BusinessDate,
  type PeriodMonth,
} from '@core/domain/BusinessDate';
import {
  addPaise,
  subtractPaise,
  toMoneyPaise,
  toNonNegativePaise,
  toPositivePaise,
  type MoneyPaise,
} from '@core/domain/MoneyPaise';
import { PAYMENT_METHODS, type PaymentMethod } from '@core/domain/PaymentMethod';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';

export type AdvancePaymentMethod = PaymentMethod;

export type AdvanceStatus =
  | 'CREATED'
  | 'PARTIALLY_REPAID'
  | 'FULLY_REPAID'
  | 'CANCELLED'
  | 'REVERSED';

export type ActiveAdvanceStatus = 'CREATED' | 'PARTIALLY_REPAID' | 'FULLY_REPAID';
export type RepaymentSource = 'MANUAL' | 'PAYROLL_DEDUCTION';
export type RepaymentStatus = 'APPLIED' | 'REVERSED';

export const MAX_ADVANCE_NOTES_LENGTH = 240;
export const MIN_ADVANCE_REVERSAL_REASON_LENGTH = 3;
export const MAX_ADVANCE_REVERSAL_REASON_LENGTH = 240;

export const ADVANCE_PAYMENT_METHODS: ReadonlyArray<{
  value: AdvancePaymentMethod;
  label: string;
}> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK', label: 'Bank' },
  { value: 'CARD', label: 'Card' },
];

const VALID_METHODS = new Set<string>(PAYMENT_METHODS);

export interface SalaryAdvanceRecord {
  readonly id: string;
  readonly businessId: string;
  readonly employeeId: string;
  readonly issueDate: BusinessDate;
  readonly paymentMethod: AdvancePaymentMethod;
  readonly advanceAmountPaise: MoneyPaise;
  readonly repaidAmountPaise: MoneyPaise;
  readonly outstandingPaise: MoneyPaise;
  readonly status: AdvanceStatus;
  readonly notes: string | null;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface AdvanceRepaymentRecord {
  readonly id: string;
  readonly businessId: string;
  readonly salaryAdvanceId: string;
  readonly payrollItemId: string | null;
  readonly repaymentSource: RepaymentSource;
  readonly repaymentDate: BusinessDate;
  readonly paymentMethod: AdvancePaymentMethod | null;
  readonly amountPaise: MoneyPaise;
  readonly status: RepaymentStatus;
  readonly reversedAtUtc: string | null;
  readonly reversalReason: string | null;
  readonly reversesId: string | null;
  readonly notes: string | null;
  readonly createdAtUtc: string;
}

export interface SalaryAdvanceListItem extends SalaryAdvanceRecord {
  readonly employeeName: string;
  readonly employeeCode: string;
  readonly employeeStatus: 'ACTIVE' | 'INACTIVE';
  readonly isClosedMonth: boolean;
  readonly repaymentCount: number;
}

export interface SalaryAdvanceDetailRecord extends SalaryAdvanceListItem {
  readonly isArchivedBusiness: boolean;
  readonly canCancel: boolean;
  readonly cancellationReason: string | null;
  readonly cancelledAtUtc: string | null;
  readonly repayments: ReadonlyArray<
    AdvanceRepaymentRecord & {
      readonly isClosedMonth: boolean;
      readonly canReverse: boolean;
    }
  >;
}

export interface BusinessAdvanceSummary {
  readonly totalAdvancesCount: number;
  readonly openAdvancesCount: number;
  readonly settledAdvancesCount: number;
  readonly cancelledOrReversedCount: number;
  readonly totalIssuedPaise: MoneyPaise;
  readonly totalRepaidPaise: MoneyPaise;
  readonly totalOutstandingPaise: MoneyPaise;
  readonly physicalCashBalancePaise: MoneyPaise;
  readonly isArchivedBusiness: boolean;
}

export interface RawCreateAdvanceInput {
  employeeId: string;
  issueDate: string;
  paymentMethod: string;
  advanceAmountPaise: number;
  notes?: string | null;
}

export interface NormalizedCreateAdvanceInput {
  readonly employeeId: string;
  readonly issueDate: BusinessDate;
  readonly periodMonth: PeriodMonth;
  readonly paymentMethod: AdvancePaymentMethod;
  readonly advanceAmountPaise: MoneyPaise;
  readonly notes: string | null;
}

export interface RawManualRepaymentInput {
  salaryAdvanceId: string;
  repaymentDate: string;
  paymentMethod: string;
  amountPaise: number;
  notes?: string | null;
}

export interface NormalizedManualRepaymentInput {
  readonly salaryAdvanceId: string;
  readonly repaymentDate: BusinessDate;
  readonly periodMonth: PeriodMonth;
  readonly paymentMethod: AdvancePaymentMethod;
  readonly amountPaise: MoneyPaise;
  readonly notes: string | null;
}

export interface OpenAdvanceAllocationInput {
  readonly advanceId: string;
  readonly issueDate: BusinessDate;
  readonly createdAtUtc: string;
  readonly outstandingPaise: MoneyPaise;
}

export interface AllocatedAdvanceDeduction {
  readonly advanceId: string;
  readonly allocatedPaise: MoneyPaise;
  readonly remainingOutstandingPaise: MoneyPaise;
}

export interface AdvanceAllocationResult {
  readonly totalAllocatedPaise: MoneyPaise;
  readonly allocations: ReadonlyArray<AllocatedAdvanceDeduction>;
}

export function normalizeAdvancePaymentMethod(rawMethod: string): AdvancePaymentMethod {
  const normalized = rawMethod.trim().toUpperCase();
  if (!VALID_METHODS.has(normalized)) {
    throw new ValidationError(
      `Invalid payment method "${rawMethod}". Allowed channels: Cash, UPI, Bank, Card.`
    );
  }
  return normalized as AdvancePaymentMethod;
}

export function toAdvancePeriodMonth(dateIso: BusinessDate): PeriodMonth {
  return parsePeriodMonth(dateIso.slice(0, 7));
}

export function normalizeAdvanceNotes(rawNotes?: string | null): string | null {
  const trimmed = rawNotes?.trim() ?? '';
  if (trimmed.length > MAX_ADVANCE_NOTES_LENGTH) {
    throw new ValidationError(`Notes must be ${MAX_ADVANCE_NOTES_LENGTH} characters or fewer.`);
  }
  return trimmed.length === 0 ? null : trimmed;
}

export function validateCreateAdvanceInput(
  input: RawCreateAdvanceInput
): NormalizedCreateAdvanceInput {
  const employeeId = input.employeeId.trim();
  if (!employeeId) {
    throw new ValidationError('Employee selection is required to issue a salary advance.');
  }

  const issueDate = parseBusinessDate(input.issueDate.trim());
  const periodMonth = toAdvancePeriodMonth(issueDate);
  const paymentMethod = normalizeAdvancePaymentMethod(input.paymentMethod);

  if (!Number.isSafeInteger(input.advanceAmountPaise) || input.advanceAmountPaise <= 0) {
    throw new ValidationError('Salary advance amount must be a positive amount greater than zero.');
  }
  const advanceAmountPaise = toPositivePaise(input.advanceAmountPaise);
  const notes = normalizeAdvanceNotes(input.notes);

  return {
    employeeId,
    issueDate,
    periodMonth,
    paymentMethod,
    advanceAmountPaise,
    notes,
  };
}

export function validateManualRepaymentInput(
  input: RawManualRepaymentInput
): NormalizedManualRepaymentInput {
  const salaryAdvanceId = input.salaryAdvanceId.trim();
  if (!salaryAdvanceId) {
    throw new ValidationError('Salary advance ID is required for repayment.');
  }

  const repaymentDate = parseBusinessDate(input.repaymentDate.trim());
  const periodMonth = toAdvancePeriodMonth(repaymentDate);
  const paymentMethod = normalizeAdvancePaymentMethod(input.paymentMethod);

  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new ValidationError('Repayment amount must be a positive amount greater than zero.');
  }
  const amountPaise = toPositivePaise(input.amountPaise);
  const notes = normalizeAdvanceNotes(input.notes);

  return {
    salaryAdvanceId,
    repaymentDate,
    periodMonth,
    paymentMethod,
    amountPaise,
    notes,
  };
}

export function validateAdvanceReversalReason(rawReason: string): string {
  const trimmed = rawReason.trim();
  if (trimmed.length < MIN_ADVANCE_REVERSAL_REASON_LENGTH) {
    throw new ValidationError(
      `A reversal/cancellation reason of at least ${MIN_ADVANCE_REVERSAL_REASON_LENGTH} characters is required.`
    );
  }
  if (trimmed.length > MAX_ADVANCE_REVERSAL_REASON_LENGTH) {
    throw new ValidationError(
      `Reversal reason must be ${MAX_ADVANCE_REVERSAL_REASON_LENGTH} characters or fewer.`
    );
  }
  return trimmed;
}

export function deriveActiveAdvanceStatus(
  advanceAmountPaise: MoneyPaise,
  appliedRepaidPaise: MoneyPaise
): ActiveAdvanceStatus {
  const total = toPositivePaise(advanceAmountPaise);
  const repaid = toNonNegativePaise(appliedRepaidPaise);

  if (repaid > total) {
    throw new DomainRuleError('Total repaid amount cannot exceed the issued salary advance amount.');
  }
  if (repaid === 0) {
    return 'CREATED';
  }
  if (repaid === total) {
    return 'FULLY_REPAID';
  }
  return 'PARTIALLY_REPAID';
}

export function assertAdvanceBalanceInvariant(
  advanceAmountPaise: MoneyPaise,
  repaidAmountPaise: MoneyPaise,
  outstandingPaise: MoneyPaise,
  status: AdvanceStatus
): void {
  const total = toPositivePaise(advanceAmountPaise);
  const repaid = toNonNegativePaise(repaidAmountPaise);
  const outstanding = toNonNegativePaise(outstandingPaise);

  if (status === 'CANCELLED') {
    if (repaid !== 0 || outstanding !== 0) {
      throw new DomainRuleError(
        'Cancelled advance invariant violated: repaid and outstanding balances must equal zero.'
      );
    }
    return;
  }

  if (status === 'REVERSED') {
    if (outstanding !== 0) {
      throw new DomainRuleError(
        'Reversed advance invariant violated: outstanding balance must equal zero.'
      );
    }
    return;
  }

  if (addPaise(repaid, outstanding) !== total) {
    throw new DomainRuleError(
      `Advance balance invariant violated: repaid (${repaid}) + outstanding (${outstanding}) != advance (${total}).`
    );
  }

  const expectedStatus = deriveActiveAdvanceStatus(total, repaid);
  if (expectedStatus !== status) {
    throw new DomainRuleError(
      `Advance status invariant violated: expected ${expectedStatus} for repaid ${repaid}/${total}, found ${status}.`
    );
  }
}

export function computeUpdatedAdvanceAfterRepayment(
  advanceAmountPaise: MoneyPaise,
  currentRepaidPaise: MoneyPaise,
  currentOutstandingPaise: MoneyPaise,
  currentStatus: AdvanceStatus,
  repaymentDeltaPaise: MoneyPaise
): {
  readonly newRepaidPaise: MoneyPaise;
  readonly newOutstandingPaise: MoneyPaise;
  readonly newStatus: ActiveAdvanceStatus;
} {
  if (currentStatus !== 'CREATED' && currentStatus !== 'PARTIALLY_REPAID') {
    throw new DomainRuleError(
      `Cannot apply repayment to advance in status ${currentStatus}. Only open advances accept repayments.`
    );
  }

  assertAdvanceBalanceInvariant(
    advanceAmountPaise,
    currentRepaidPaise,
    currentOutstandingPaise,
    currentStatus
  );

  const delta = toPositivePaise(repaymentDeltaPaise);
  if (delta > currentOutstandingPaise) {
    throw new DomainRuleError(
      'Repayment amount exceeds remaining outstanding advance balance (FR-ADVANCE-002).'
    );
  }

  const newRepaidPaise = addPaise(currentRepaidPaise, delta);
  const newOutstandingPaise = subtractPaise(currentOutstandingPaise, delta);
  const newStatus = deriveActiveAdvanceStatus(advanceAmountPaise, newRepaidPaise);

  return {
    newRepaidPaise,
    newOutstandingPaise,
    newStatus,
  };
}

export function computeRecomputedAdvanceFromAppliedSum(
  advanceAmountPaise: MoneyPaise,
  sumAppliedRepaidPaise: MoneyPaise
): {
  readonly repaidAmountPaise: MoneyPaise;
  readonly outstandingPaise: MoneyPaise;
  readonly status: ActiveAdvanceStatus;
} {
  const total = toPositivePaise(advanceAmountPaise);
  const repaid = toNonNegativePaise(sumAppliedRepaidPaise);
  if (repaid > total) {
    throw new DomainRuleError(
      'Sum of applied repayments exceeds issued salary advance amount.'
    );
  }
  const outstandingPaise = subtractPaise(total, repaid);
  const status = deriveActiveAdvanceStatus(total, repaid);
  return {
    repaidAmountPaise: repaid,
    outstandingPaise,
    status,
  };
}

export function assertAdvanceCanCancel(
  status: AdvanceStatus,
  repaidAmountPaise: MoneyPaise
): void {
  if (status !== 'CREATED' || repaidAmountPaise > 0) {
    throw new DomainRuleError(
      'Only advances with zero repayments (status Open / CREATED) can be cancelled (W3-Q2). Reverse any manual repayments first.'
    );
  }
}

export function assertManualRepaymentCanReverse(
  repaymentSource: RepaymentSource,
  repaymentStatus: RepaymentStatus,
  advanceStatus: AdvanceStatus
): void {
  if (repaymentStatus !== 'APPLIED') {
    throw new DomainRuleError('Repayment has already been reversed.');
  }
  if (repaymentSource === 'PAYROLL_DEDUCTION') {
    throw new DomainRuleError(
      'Payroll-deducted repayments cannot be manually reversed here (W3-Q2). Reverse via finalized payroll in Wave 3 Feature 7.'
    );
  }
  if (advanceStatus === 'CANCELLED' || advanceStatus === 'REVERSED') {
    throw new DomainRuleError(`Cannot reverse repayment on a ${advanceStatus} advance.`);
  }
}

export function willCashAdvanceCauseNegativeBalance(
  paymentMethod: AdvancePaymentMethod,
  currentCashBalancePaise: MoneyPaise,
  advanceAmountPaise: MoneyPaise
): boolean {
  if (paymentMethod !== 'CASH') {
    return false;
  }
  return subtractPaise(currentCashBalancePaise, advanceAmountPaise) < 0;
}

/**
 * Deterministic FIFO allocation helper (`FR-ADVANCE-003`, `OD-004`, `W3-Q7`):
 * - Orders open advances deterministically by `(issueDate ASC, createdAtUtc ASC, advanceId ASC)`.
 * - Caps total deduction at `min(sumOutstanding, max(0, maxDeductiblePaise))`.
 * - Supports explicit per-advance overrides in `[0, advance.outstandingPaise]` while ensuring
 *   the sum of overrides does not exceed `maxDeductiblePaise`.
 */
export function allocateAdvanceDeductionsFifo(
  openAdvances: readonly OpenAdvanceAllocationInput[],
  maxDeductiblePaise: MoneyPaise,
  overridesByAdvanceId?: Readonly<Record<string, number>>
): AdvanceAllocationResult {
  const cap = Math.max(0, toMoneyPaise(maxDeductiblePaise));

  const sorted = [...openAdvances]
    .filter((item) => toNonNegativePaise(item.outstandingPaise) > 0)
    .sort((a, b) => {
      if (a.issueDate !== b.issueDate) {
        return a.issueDate.localeCompare(b.issueDate);
      }
      if (a.createdAtUtc !== b.createdAtUtc) {
        return a.createdAtUtc.localeCompare(b.createdAtUtc);
      }
      return a.advanceId.localeCompare(b.advanceId);
    });

  if (overridesByAdvanceId !== undefined) {
    const byId = new Map(sorted.map((item) => [item.advanceId, item]));
    for (const [overrideId, rawAmount] of Object.entries(overridesByAdvanceId)) {
      const target = byId.get(overrideId);
      if (!target) {
        throw new DomainRuleError(
          `Advance override references unknown or already-settled advance ${overrideId}.`
        );
      }
      const overrideVal = toNonNegativePaise(rawAmount);
      if (overrideVal > target.outstandingPaise) {
        throw new DomainRuleError(
          `Advance deduction override for ${overrideId} exceeds remaining outstanding balance.`
        );
      }
    }

    const allocations: AllocatedAdvanceDeduction[] = [];
    let runningTotal = 0;

    for (const item of sorted) {
      const hasOverride = Object.prototype.hasOwnProperty.call(
        overridesByAdvanceId,
        item.advanceId
      );
      if (!hasOverride) {
        continue;
      }
      const requested = toNonNegativePaise(overridesByAdvanceId[item.advanceId]);
      if (requested === 0) {
        continue;
      }
      runningTotal = toMoneyPaise(runningTotal + requested);
      if (runningTotal > cap) {
        throw new DomainRuleError(
          'Total overridden advance deductions exceed maximum net payable capacity (W3-Q7).'
        );
      }
      allocations.push({
        advanceId: item.advanceId,
        allocatedPaise: requested,
        remainingOutstandingPaise: subtractPaise(item.outstandingPaise, requested),
      });
    }

    return {
      totalAllocatedPaise: toMoneyPaise(runningTotal),
      allocations,
    };
  }

  let remainingCap = cap;
  let totalAllocated = 0;
  const allocations: AllocatedAdvanceDeduction[] = [];

  for (const item of sorted) {
    if (remainingCap <= 0) {
      break;
    }
    const take = Math.min(item.outstandingPaise, remainingCap);
    if (take > 0) {
      const allocatedPaise = toMoneyPaise(take);
      totalAllocated = toMoneyPaise(totalAllocated + allocatedPaise);
      remainingCap = toMoneyPaise(remainingCap - allocatedPaise);
      allocations.push({
        advanceId: item.advanceId,
        allocatedPaise,
        remainingOutstandingPaise: subtractPaise(item.outstandingPaise, allocatedPaise),
      });
    }
  }

  return {
    totalAllocatedPaise: toMoneyPaise(totalAllocated),
    allocations,
  };
}
