import { StyleSheet, Text, View } from 'react-native';
import type { PayrollStatus } from '@features/payroll/domain/payrollPolicy';
import { getHumanStatusMeta, type UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

export function resolvePayrollBadge(status: PayrollStatus): { label: string; tone: UiStatusTone } {
  if (status === 'CANCELLED') return { label: 'Cancelled', tone: 'neutral' };
  if (status === 'REVERSED') return { label: 'Reversed', tone: 'danger' };
  return getHumanStatusMeta(status);
}

export interface PayrollKpiTileProps {
  label: string;
  value: string;
  tone?: 'primary' | 'success' | 'warning' | 'info' | 'neutral';
}

export function PayrollKpiTile({ label, value, tone = 'neutral' }: PayrollKpiTileProps) {
  const { tokens } = useAppTheme();

  const palette = (() => {
    switch (tone) {
      case 'primary':
        return { bg: tokens.colors.surfaceTint, text: tokens.colors.primary };
      case 'success':
        return { bg: tokens.colors.successBg, text: tokens.colors.success };
      case 'warning':
        return { bg: tokens.colors.warningBg, text: tokens.colors.warning };
      case 'info':
        return { bg: tokens.colors.infoBg, text: tokens.colors.info };
      default:
        return { bg: tokens.colors.surfaceAlt, text: tokens.colors.textPrimary };
    }
  })();

  return (
    <View
      style={[
        styles.tile,
        {
          backgroundColor: palette.bg,
          borderColor: tokens.colors.border,
          borderRadius: tokens.radius.md,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        style={{
          color: tokens.colors.textMuted,
          fontSize: tokens.typography.overlineXs.fontSize,
          fontWeight: '700',
        }}
      >
        {label}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[
          styles.tileValue,
          {
            color: palette.text,
            fontSize: tokens.typography.bodyLg.fontSize,
          },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 3,
  },
  tileValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
