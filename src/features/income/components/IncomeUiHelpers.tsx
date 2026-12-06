import type {
  IncomeDetailRecord,
  IncomeListItem,
  IncomePaymentMethod,
} from '@features/income/domain/incomePolicy';
import type { TransactionStatusBadgeKind, UiStatusTone } from '@shared/utils/uiFormatters';
import type { RuviloDesignTokens } from '@theme/theme';

export function resolveIncomeTransactionBadge(
  item: Pick<IncomeListItem, 'status' | 'isClosedMonth' | 'attachment'>
): TransactionStatusBadgeKind | undefined {
  if (item.status === 'REVERSED') return 'REVERSED';
  if (item.isClosedMonth) return 'CLOSED_MONTH';
  if (item.attachment) return 'HAS_RECEIPT';
  return undefined;
}

export function resolveIncomeDetailStatusPill(
  detail: Pick<IncomeDetailRecord, 'status' | 'isClosedMonth'>
): { label: string; tone: UiStatusTone } {
  if (detail.status === 'REVERSED') {
    return { label: 'Reversed', tone: 'danger' };
  }
  if (detail.isClosedMonth) {
    return { label: 'Closed Month', tone: 'neutral' };
  }
  return { label: 'Active', tone: 'success' };
}

export function formatAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function resolveChannelDotColor(
  tokens: RuviloDesignTokens,
  method: IncomePaymentMethod
): string {
  switch (method) {
    case 'CASH':
      return tokens.colors.channels.cash;
    case 'UPI':
      return tokens.colors.channels.upi;
    case 'BANK':
      return tokens.colors.channels.bank;
    case 'CARD':
      return tokens.colors.channels.card;
  }
}
