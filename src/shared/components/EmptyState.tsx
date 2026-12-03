import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';

export interface EmptyStateProps {
  title: string;
  description: string;
  iconGlyph?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export function EmptyState({
  title,
  description,
  iconGlyph = '◫',
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
}: EmptyStateProps) {
  const { tokens } = useAppTheme();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.colors.surface,
          borderRadius: tokens.radius.lg,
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
            backgroundColor: tokens.colors.surfaceElevated,
            borderColor: tokens.colors.border,
          },
        ]}
      >
        <Text style={[styles.glyph, { color: tokens.colors.primary }]}>{iconGlyph}</Text>
      </View>

      <Text
        style={[
          styles.title,
          {
            color: tokens.colors.textPrimary,
            fontSize: tokens.typography.headingMd.fontSize,
            fontWeight: tokens.typography.headingMd.fontWeight,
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
            fontSize: tokens.typography.bodyMd.fontSize,
            lineHeight: tokens.typography.bodyMd.lineHeight,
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
