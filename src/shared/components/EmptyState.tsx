import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';
import { AppIcon, type AppIconName } from './AppIcon';

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: AppIconName;
  iconGlyph?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  testID?: string;
}

/**
 * Centered empty-state card with tinted lavender icon emblem (`RED-003.9`).
 */
export function EmptyState({
  title,
  description,
  icon = 'info',
  iconGlyph,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  testID,
}: EmptyStateProps) {
  const { tokens } = useAppTheme();

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        tokens.elevation.card,
        {
          backgroundColor: tokens.colors.card,
          borderRadius: tokens.radius.card,
          borderColor: tokens.colors.border,
          padding: tokens.spacing.lg,
          gap: tokens.spacing.sm,
        },
      ]}
    >
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: tokens.colors.surfaceTint,
            borderColor: tokens.colors.border,
          },
        ]}
      >
        {iconGlyph ? (
          <Text style={[styles.glyph, { color: tokens.colors.primary }]}>{iconGlyph}</Text>
        ) : (
          <AppIcon name={icon} size={22} color={tokens.colors.primary} />
        )}
      </View>

      <Text
        style={[
          styles.title,
          {
            color: tokens.colors.textPrimary,
            fontSize: tokens.typography.h3.fontSize,
            fontWeight: tokens.typography.h3.fontWeight,
          },
        ]}
      >
        {title}
      </Text>

      <Text
        style={[
          styles.description,
          {
            color: tokens.colors.textMuted,
            fontSize: tokens.typography.bodySmall.fontSize,
            lineHeight: tokens.typography.bodySmall.lineHeight,
          },
        ]}
      >
        {description}
      </Text>

      {actionLabel && onAction ? (
        <View style={[styles.actions, { marginTop: tokens.spacing.xs, gap: tokens.spacing.sm }]}>
          <AppButton title={actionLabel} onPress={onAction} variant="primary" />
          {secondaryActionLabel && onSecondaryAction ? (
            <AppButton
              title={secondaryActionLabel}
              onPress={onSecondaryAction}
              variant="outline"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    alignItems: 'center',
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: 20, fontWeight: '700' },
  title: { textAlign: 'center' },
  description: { textAlign: 'center' },
  actions: { width: '100%' },
});
