import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { resolveToneColors } from './StatusPill';

export interface KeyValueRowProps {
  label: string;
  value?: string;
  valueTone?: UiStatusTone;
  rightSlot?: ReactNode;
  showDivider?: boolean;
  boldValue?: boolean;
  testID?: string;
}

/**
 * Key-value detail row with right-aligned tabular numerals and optional hairline
 * divider (`RED-003.7`), matching RUVILO detail & salary slip cards.
 */
export function KeyValueRow({
  label,
  value,
  valueTone,
  rightSlot,
  showDivider = true,
  boldValue = false,
  testID,
}: KeyValueRowProps) {
  const { tokens } = useAppTheme();
  const valueColor = valueTone
    ? resolveToneColors(tokens, valueTone).text
    : tokens.colors.textPrimary;

  return (
    <View
      testID={testID}
      style={[
        styles.row,
        {
          borderBottomWidth: showDivider ? 1 : 0,
          borderBottomColor: tokens.colors.divider,
          paddingVertical: tokens.spacing.sm,
        },
      ]}
    >
      <Text
        numberOfLines={2}
        style={[
          styles.label,
          {
            color: tokens.colors.textSecondary,
            fontSize: tokens.typography.bodySmall.fontSize,
          },
        ]}
      >
        {label}
      </Text>

      <View style={styles.rightCol}>
        {rightSlot}
        {value !== undefined ? (
          <Text
            style={[
              styles.value,
              {
                color: valueColor,
                fontSize: tokens.typography.bodySmall.fontSize,
                fontWeight: boldValue ? '700' : '600',
              },
            ]}
          >
            {value}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  label: {
    flex: 1,
  },
  rightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexShrink: 1,
    gap: 6,
  },
  value: {
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
