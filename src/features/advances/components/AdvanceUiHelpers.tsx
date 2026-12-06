import { StyleSheet, Text, View } from 'react-native';
import {
  ADVANCE_PAYMENT_METHODS,
  type AdvancePaymentMethod,
  type AdvanceStatus,
} from '@features/advances/domain/advancePolicy';
import { FilterChipGroup } from '@shared/components';
import { getHumanStatusMeta, type UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

export function resolveAdvanceBadge(status: AdvanceStatus): {
  label: string;
  tone: UiStatusTone;
} {
  if (status === 'CREATED' || status === 'PARTIALLY_REPAID' || status === 'FULLY_REPAID') {
    return getHumanStatusMeta(status);
  }
  if (status === 'CANCELLED') {
    return { label: 'Cancelled', tone: 'neutral' };
  }
  return { label: 'Reversed', tone: 'danger' };
}

export function getAdvanceMethodLabel(method: AdvancePaymentMethod | null): string {
  if (!method) return 'Payroll';
  if (method === 'CASH') return 'Cash';
  if (method === 'UPI') return 'UPI';
  if (method === 'BANK') return 'Bank';
  return 'Card';
}

export interface AdvanceChannelSelectorProps {
  label: string;
  value: AdvancePaymentMethod;
  onChange: (method: AdvancePaymentMethod) => void;
  disabled?: boolean;
  testIdPrefix: string;
}

/**
 * Shared 4-channel selector (Cash, UPI, Bank, Card) reused across Issue & Repayment sheets.
 */
export function AdvanceChannelSelector({
  label,
  value,
  onChange,
  disabled = false,
  testIdPrefix,
}: AdvanceChannelSelectorProps) {
  const { tokens } = useAppTheme();

  return (
    <View style={styles.wrap}>
      <Text
        style={{
          color: tokens.colors.textSecondary,
          fontSize: tokens.typography.label.fontSize,
          fontWeight: '600',
        }}
      >
        {label}
      </Text>
      <FilterChipGroup<AdvancePaymentMethod>
        testID={`${testIdPrefix}-group`}
        value={value}
        onChange={(next) => {
          if (!disabled) onChange(next);
        }}
        options={ADVANCE_PAYMENT_METHODS.map((m) => ({
          value: m.value,
          label: m.label,
          disabled,
          testID: `${testIdPrefix}-${m.value}`,
        }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
});
