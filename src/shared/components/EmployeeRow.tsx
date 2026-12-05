import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AppIcon } from './AppIcon';
import { CodeBadge } from './CodeBadge';
import { StatusPill } from './StatusPill';

export interface EmployeeRowProps {
  employeeCode: string;
  fullName: string;
  subtitle?: string;
  metadataLine?: string;
  statusLabel: string;
  statusTone?: UiStatusTone;
  inactive?: boolean;
  onPress: () => void;
  testID?: string;
}

/**
 * Text-only employee row matching `Purple Employee Directory and Profile UI.png`
 * (`RED-003.7`). Uses `CodeBadge` and explicitly avoids employee photos/initials.
 */
export function EmployeeRow({
  employeeCode,
  fullName,
  subtitle,
  metadataLine,
  statusLabel,
  statusTone = 'success',
  inactive = false,
  onPress,
  testID,
}: EmployeeRowProps) {
  const { tokens } = useAppTheme();

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${fullName}, ${employeeCode}, ${statusLabel}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        tokens.elevation.card,
        {
          minHeight: 68,
          borderRadius: tokens.radius.card,
          borderColor: tokens.colors.border,
          backgroundColor: pressed ? tokens.colors.surfacePressed : tokens.colors.card,
          paddingHorizontal: tokens.spacing.mdCompact,
          paddingVertical: tokens.spacing.mdCompact,
          opacity: inactive ? 0.8 : 1,
        },
      ]}
    >
      <CodeBadge code={employeeCode} inactive={inactive} />

      <View style={styles.textCol}>
        <Text
          numberOfLines={1}
          style={{
            color: tokens.colors.textPrimary,
            fontSize: tokens.typography.body.fontSize,
            fontWeight: '700',
          }}
        >
          {fullName}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={1}
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.caption.fontSize,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
        {metadataLine ? (
          <Text
            numberOfLines={1}
            style={{
              color: tokens.colors.textMuted,
              fontSize: tokens.typography.captionSm.fontSize,
              fontVariant: ['tabular-nums'],
            }}
          >
            {metadataLine}
          </Text>
        ) : null}
      </View>

      <View style={styles.rightCol}>
        <StatusPill label={statusLabel} tone={statusTone} />
        <AppIcon name="chevronRight" size={18} color={tokens.colors.textMuted} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 10,
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  rightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
