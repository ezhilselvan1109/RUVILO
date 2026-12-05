import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  formatDisplayIsoDate,
  formatSignedCurrency,
  getTransactionBadgeMeta,
  type TransactionStatusBadgeKind,
} from '@shared/utils/uiFormatters';
import { useAppTheme, type RuviloDesignTokens } from '@theme/theme';
import { AppIcon, type AppIconName } from './AppIcon';
import { StatusPill } from './StatusPill';

export type PaymentChannelMethod = 'CASH' | 'UPI' | 'BANK' | 'CARD';

export interface TransactionRowProps {
  title: string;
  categoryName: string;
  dateIso: string;
  amountPaise: number;
  currencyCode: string;
  direction: 'INFLOW' | 'OUTFLOW';
  paymentMethod: PaymentChannelMethod;
  statusBadge?: TransactionStatusBadgeKind;
  iconName?: AppIconName;
  onPress: () => void;
  testID?: string;
}

const METHOD_META: Record<PaymentChannelMethod, { label: string; key: 'cash' | 'upi' | 'bank' | 'card' }> = {
  CASH: { label: 'Cash', key: 'cash' },
  UPI: { label: 'UPI', key: 'upi' },
  BANK: { label: 'Bank', key: 'bank' },
  CARD: { label: 'Card', key: 'card' },
};

function getChannelColor(tokens: RuviloDesignTokens, method: PaymentChannelMethod): string {
  return tokens.colors.channels[METHOD_META[method].key];
}

/**
 * Unified Income/Expense/Advance/Payment row (`RED-003.7`).
 * Features tinted leading icon container, channel indicator dot, right-aligned
 * tabular numerals, and explicit human-readable status pills.
 */
export function TransactionRow({
  title,
  categoryName,
  dateIso,
  amountPaise,
  currencyCode,
  direction,
  paymentMethod,
  statusBadge,
  iconName = 'wallet',
  onPress,
  testID,
}: TransactionRowProps) {
  const { tokens } = useAppTheme();
  const isReversed = statusBadge === 'REVERSED';
  const badgeMeta = statusBadge ? getTransactionBadgeMeta(statusBadge) : null;
  const formattedAmount = formatSignedCurrency(amountPaise, direction, currencyCode);
  const channelColor = getChannelColor(tokens, paymentMethod);
  const amountColor = isReversed
    ? tokens.colors.textMuted
    : direction === 'INFLOW'
      ? tokens.colors.success
      : tokens.colors.error;
  const iconColor = isReversed ? tokens.colors.textMuted : tokens.colors.primary;

  let displayDate = dateIso;
  try {
    displayDate = formatDisplayIsoDate(dateIso);
  } catch {
    displayDate = dateIso;
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${categoryName}, ${METHOD_META[paymentMethod].label}, ${formattedAmount}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        tokens.elevation.card,
        {
          minHeight: 64,
          borderRadius: tokens.radius.card,
          borderColor: tokens.colors.border,
          backgroundColor: pressed ? tokens.colors.surfacePressed : tokens.colors.card,
          paddingHorizontal: tokens.spacing.mdCompact,
          paddingVertical: tokens.spacing.sm,
          opacity: isReversed ? 0.72 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.iconBox,
          {
            backgroundColor: isReversed ? tokens.colors.surfaceAlt : tokens.colors.surfaceTint,
            borderRadius: tokens.radius.medium,
          },
        ]}
      >
        <AppIcon name={iconName} size={18} color={iconColor} />
      </View>

      <View style={styles.leftCol}>
        <Text
          numberOfLines={1}
          style={[
            styles.title,
            {
              color: isReversed ? tokens.colors.textMuted : tokens.colors.textPrimary,
              fontSize: tokens.typography.body.fontSize,
              textDecorationLine: isReversed ? 'line-through' : 'none',
            },
          ]}
        >
          {title}
        </Text>

        <View style={styles.metaRow}>
          <View style={[styles.dot, { backgroundColor: channelColor }]} />
          <Text
            numberOfLines={1}
            style={{
              color: tokens.colors.textMuted,
              fontSize: tokens.typography.captionSm.fontSize,
              fontVariant: ['tabular-nums'],
            }}
          >
            {METHOD_META[paymentMethod].label} · {categoryName} · {displayDate}
          </Text>
        </View>
      </View>

      <View style={styles.rightCol}>
        <Text
          style={[
            styles.amount,
            {
              color: amountColor,
              fontSize: tokens.typography.body.fontSize,
              textDecorationLine: isReversed ? 'line-through' : 'none',
            },
          ]}
        >
          {formattedAmount}
        </Text>
        {badgeMeta ? <StatusPill label={badgeMeta.label} tone={badgeMeta.tone} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    gap: 10,
  },
  iconBox: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leftCol: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  amount: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
