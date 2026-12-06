import type {
  ExpenseDetailRecord,
  ExpenseListItem,
} from '@features/expenses/domain/expensePolicy';
import type { TransactionStatusBadgeKind, UiStatusTone } from '@shared/utils/uiFormatters';

export function resolveExpenseTransactionBadge(
  item: Pick<ExpenseListItem, 'status' | 'isSalaryLinked' | 'isClosedMonth' | 'attachment'>
): TransactionStatusBadgeKind | undefined {
  if (item.status === 'REVERSED') return 'REVERSED';
  if (item.isSalaryLinked) return 'SALARY_LINKED';
  if (item.isClosedMonth) return 'CLOSED_MONTH';
  if (item.attachment) return 'HAS_RECEIPT';
  return undefined;
}

export function resolveExpenseDetailStatusPill(
  detail: Pick<ExpenseDetailRecord, 'status' | 'isSalaryLinked' | 'isClosedMonth'>
): { label: string; tone: UiStatusTone } {
  if (detail.status === 'REVERSED') {
    return { label: 'Reversed', tone: 'danger' };
  }
  if (detail.isSalaryLinked) {
    return { label: 'Salary Payout', tone: 'info' };
  }
  if (detail.isClosedMonth) {
    return { label: 'Closed Month', tone: 'neutral' };
  }
  return { label: 'Active', tone: 'success' };
}

export function formatExpenseAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
