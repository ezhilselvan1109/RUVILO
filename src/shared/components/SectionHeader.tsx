import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';
import { AppIcon } from './AppIcon';

export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  onInfoPress?: () => void;
  infoAccessibilityLabel?: string;
  rightSlot?: ReactNode;
  testID?: string;
}

/**
 * Reusable section title bar with optional supporting copy, info trigger,
 * or trailing action (`RED-003.3`).
 */
export function SectionHeader({
  title,
  subtitle,
  actionLabel,
  onAction,
  onInfoPress,
  infoAccessibilityLabel,
  rightSlot,
  testID,
}: SectionHeaderProps) {
  const { tokens } = useAppTheme();

  return (
    <View testID={testID} style={styles.row}>
      <View style={styles.textCol}>
        <Text
          numberOfLines={1}
          style={{
            color: tokens.colors.textPrimary,
            fontSize: tokens.typography.h3.fontSize,
            lineHeight: tokens.typography.h3.lineHeight,
            fontWeight: tokens.typography.h3.fontWeight,
          }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={2}
            style={{
              color: tokens.colors.textMuted,
              fontSize: tokens.typography.caption.fontSize,
              lineHeight: tokens.typography.caption.lineHeight,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      <View style={styles.rightCol}>
        {onInfoPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={infoAccessibilityLabel ?? `Information about ${title}`}
            onPress={onInfoPress}
            style={({ pressed }) => [
              styles.infoBtn,
              {
                minWidth: tokens.minTouchTargetDp,
                minHeight: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.pill,
                backgroundColor: pressed ? tokens.colors.surfacePressed : 'transparent',
              },
            ]}
          >
            <AppIcon name="info" size={18} color={tokens.colors.textSecondary} />
          </Pressable>
        ) : null}

        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            onPress={onAction}
            style={({ pressed }) => [
              styles.actionBtn,
              {
                minHeight: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.small,
                backgroundColor: pressed ? tokens.colors.surfacePressed : 'transparent',
                paddingHorizontal: tokens.spacing.sm,
              },
            ]}
          >
            <Text
              style={{
                color: tokens.colors.primary,
                fontSize: tokens.typography.label.fontSize,
                fontWeight: '600',
              }}
            >
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}

        {rightSlot}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  rightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  infoBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
