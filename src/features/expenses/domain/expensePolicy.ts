import {
  parseBusinessDate,
  parsePeriodMonth,
  type BusinessDate,
  type PeriodMonth,
} from '@core/domain/BusinessDate';
import { toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';

export type ExpensePaymentMethod = 'CASH' | 'UPI' | 'BANK' | 'CARD';
export type ExpenseStatus = 'ACTIVE' | 'REVERSED' | 'DELETED';
export type ClosedPeriodStatus = 'CLOSED' | 'REOPENED';
export type PeriodUnlockAction = 'REOPENED' | 'RECLOSED';

export const SALARY_PAYMENTS_SYSTEM_CODE = 'SALARY_PAYMENTS';

export const EXPENSE_PAYMENT_METHODS: ReadonlyArray<{
  value: ExpensePaymentMethod;
  label: string;
}> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK', label: 'Bank' },
  { value: 'CARD', label: 'Card' },
];

const VALID_METHODS = new Set<ExpensePaymentMethod>(['CASH', 'UPI', 'BANK', 'CARD']);

export const MAX_EXPENSE_VENDOR_LENGTH = 100;
export const MAX_EXPENSE_DESCRIPTION_LENGTH = 300;
export const MAX_EXPENSE_REVERSAL_REASON_LENGTH = 240;
export const MAX_PERIOD_UNLOCK_REASON_LENGTH = 240;
export const MAX_PERIOD_CLOSE_NOTES_LENGTH = 240;

export interface ExpenseCategoryItem {
  readonly id: string;
  readonly businessId: string;
  readonly name: string;
  readonly systemCode: string | null;
  readonly isSystemDefault: boolean;
  readonly status: 'ACTIVE' | 'INACTIVE';
}

export interface ExpenseAttachmentRecord {
  readonly id: string;
  readonly businessId: string;
  readonly ownerId: string;
  readonly entityType: 'EXPENSE';
  readonly entityId: string;
  readonly relativePath: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Hex: string;
  readonly createdAtUtc: string;
}

export interface ExpenseRecord {
  readonly id: string;
  readonly businessId: string;
  readonly ownerId: string;
  readonly categoryId: string;
  readonly categoryName: string;
  readonly categorySystemCode: string | null;
  readonly salaryPaymentId: string | null;
  readonly isSalaryLinked: boolean;
  readonly transactionDate: BusinessDate;
  readonly amountPaise: MoneyPaise;
  readonly paymentMethod: ExpensePaymentMethod;
  readonly vendorName: string | null;
  readonly description: string | null;
  readonly status: ExpenseStatus;
  readonly deletedAtUtc: string | null;
  readonly reversedAtUtc: string | null;
  readonly reversalReason: string | null;
  readonly reversesId: string | null;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface ExpenseListItem extends ExpenseRecord {
  readonly attachment: ExpenseAttachmentRecord | null;
  readonly isClosedMonth: boolean;
}

export interface ExpenseDetailRecord extends ExpenseListItem {
  readonly isArchivedBusiness: boolean;
  readonly replacedOriginal: ExpenseRecord | null;
  readonly replacementRecord: ExpenseRecord | null;
}

export interface ClosedPeriodRecord {
  readonly id: string;
  readonly businessId: string;
  readonly periodMonth: PeriodMonth;
  readonly status: ClosedPeriodStatus;
  readonly closedAtUtc: string;
  readonly reopenedAtUtc: string | null;
  readonly notes: string | null;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface PeriodUnlockLogRecord {
  readonly id: string;
  readonly closedPeriodId: string;
  readonly businessId: string;
  readonly ownerId: string;
  readonly action: PeriodUnlockAction;
  readonly reason: string;
  readonly actedAtUtc: string;
}

export interface ClosedPeriodWithLogs extends ClosedPeriodRecord {
  readonly logs: PeriodUnlockLogRecord[];
}

export interface RawExpenseInput {
  readonly categoryId: string;
  readonly transactionDate: string;
  readonly amountPaise: number;
  readonly paymentMethod: ExpensePaymentMethod;
  readonly vendorName?: string | null;
  readonly description?: string | null;
}

export interface NormalizedExpenseInput {
  readonly categoryId: string;
  readonly transactionDate: BusinessDate;
  readonly periodMonth: PeriodMonth;
  readonly amountPaise: MoneyPaise;
  readonly paymentMethod: ExpensePaymentMethod;
  readonly vendorName: string | null;
  readonly description: string | null;
}

export function getExpensePaymentMethodLabel(method: ExpensePaymentMethod): string {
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

export function toExpensePeriodMonthFromDate(dateIso: BusinessDate): PeriodMonth {
  return parsePeriodMonth(dateIso.slice(0, 7));
}

export function isProtectedSalaryCategory(category: {
  systemCode?: string | null;
}): boolean {
  return category.systemCode === SALARY_PAYMENTS_SYSTEM_CODE;
}

export function assertSelectableManualExpenseCategory(category: {
  systemCode?: string | null;
  status?: 'ACTIVE' | 'INACTIVE';
}): void {
  if (isProtectedSalaryCategory(category)) {
    throw new DomainRuleError(
      'The system Salary Payments category is reserved for Payroll payouts and cannot be used for manual expenses.'
    );
  }
  if (category.status && category.status !== 'ACTIVE') {
    throw new DomainRuleError('Cannot assign a disabled expense category.');
  }
}

export function assertExpenseMutableForManualOperation(expense: {
  salaryPaymentId: string | null;
  status: ExpenseStatus;
}): void {
  // Check payroll linkage BEFORE period checks so AC-EXPENSE-002 applies in open & reopened months alike.
  if (expense.salaryPaymentId !== null) {
    throw new DomainRuleError(
      'Payroll-linked salary expenses cannot be edited, deleted, or manually reversed here. Reverse the salary payout from Payroll instead.'
    );
  }
  if (expense.status === 'DELETED') {
    throw new DomainRuleError('Deleted expense records cannot be modified.');
  }
}

export function validateExpenseInput(raw: RawExpenseInput): NormalizedExpenseInput {
  const categoryId = raw.categoryId.trim();
  if (!categoryId) {
    throw new ValidationError('Expense category is required.');
  }

  const transactionDate = parseBusinessDate(raw.transactionDate.trim());
  const periodMonth = toExpensePeriodMonthFromDate(transactionDate);

  if (!Number.isInteger(raw.amountPaise) || raw.amountPaise <= 0) {
    throw new ValidationError('Expense amount must be greater than zero.');
  }
  const amountPaise = toMoneyPaise(raw.amountPaise);

  const normalizedMethod = String(raw.paymentMethod ?? '').trim().toUpperCase() as ExpensePaymentMethod;
  if (!VALID_METHODS.has(normalizedMethod)) {
    throw new ValidationError(`Unsupported payment method: ${String(raw.paymentMethod)}`);
  }

  const vendorRaw = (raw.vendorName ?? '').trim();
  if (vendorRaw.length > MAX_EXPENSE_VENDOR_LENGTH) {
    throw new ValidationError(
      `Vendor or payee name must be ${MAX_EXPENSE_VENDOR_LENGTH} characters or fewer.`
    );
  }

  const descRaw = (raw.description ?? '').trim();
  if (descRaw.length > MAX_EXPENSE_DESCRIPTION_LENGTH) {
    throw new ValidationError(
      `Notes/description must be ${MAX_EXPENSE_DESCRIPTION_LENGTH} characters or fewer.`
    );
  }

  return {
    categoryId,
    transactionDate,
    periodMonth,
    amountPaise,
    paymentMethod: normalizedMethod,
    vendorName: vendorRaw.length === 0 ? null : vendorRaw,
    description: descRaw.length === 0 ? null : descRaw,
  };
}

export function validateExpenseReversalReason(rawReason: string): string {
  const reason = rawReason.trim();
  if (!reason) {
    throw new ValidationError('A reversal reason is required for auditability (OD-007).');
  }
  if (reason.length > MAX_EXPENSE_REVERSAL_REASON_LENGTH) {
    throw new ValidationError(
      `Reversal reason must be ${MAX_EXPENSE_REVERSAL_REASON_LENGTH} characters or fewer.`
    );
  }
  return reason;
}

export function validatePeriodUnlockReason(rawReason: string): string {
  const reason = rawReason.trim();
  if (!reason) {
    throw new ValidationError(
      'An explicit written reason is required to unlock a closed month (OD-007 Option B).'
    );
  }
  if (reason.length > MAX_PERIOD_UNLOCK_REASON_LENGTH) {
    throw new ValidationError(
      `Unlock reason must be ${MAX_PERIOD_UNLOCK_REASON_LENGTH} characters or fewer.`
    );
  }
  return reason;
}

export function validatePeriodCloseNotes(rawNotes?: string | null): string | null {
  const notes = (rawNotes ?? '').trim();
  if (!notes) {
    return null;
  }
  if (notes.length > MAX_PERIOD_CLOSE_NOTES_LENGTH) {
    throw new ValidationError(
      `Close notes must be ${MAX_PERIOD_CLOSE_NOTES_LENGTH} characters or fewer.`
    );
  }
  return notes;
}
