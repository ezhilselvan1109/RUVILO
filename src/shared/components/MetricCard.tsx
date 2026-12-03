import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { LoadingSkeleton } from './LoadingSkeleton';
import { StatusPill } from './StatusPill';

export interface MetricCardProps {
  title: string;
  formattedAmount: string;
  subtitle?: string;
  badgeText?: string;
  badgeTone?: UiStatusTone;
  accentColor?: string;
  onInfoPress?: () => void;
  onPress?: () => void;
  compact?: boolean;
  loading?: boolean;
  testID?: string;
}

export function MetricCard({
  title,
  formattedAmount,
  subtitle,
  badgeText,
  badgeTone = 'neutral',
  accentColor,
  onInfoPress,
  onPress,
  compact = false,
  loading = false,
  testID,
}: MetricCardProps) {
  const { tokens } = useAppTheme();

  if (loading) {
    return <LoadingSkeleton variant="metric" count={1} />;
  }

  const cardInner = (
    <View
      testID={testID}
      style={[
        styles.card,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: accentColor ?? tokens.colors.border,
          borderRadius: tokens.radius.lg,
          padding: compact ? tokens.spacing.mdCompact : tokens.spacing.md,
          gap: compact ? tokens.spacing.xs : 6,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <Text
          numberOfLines={2}
          style={{
            flex: 1,
            color: tokens.colors.textSecondary,
            fontSize: tokens.typography.captionSm.fontSize,
            fontWeight: '600',
          }}
        >
          {title}
        </Text>

        {badgeText ? <StatusPill label={badgeText} tone={badgeTone} /> : null}

        {onInfoPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Explain ${title}`}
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
            <View
              style={[
                styles.infoCircle,
                {
                  borderColor: tokens.colors.border,
                  backgroundColor: tokens.colors.surfaceElevated,
                },
              ]}
            >
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                ?
              </Text>
            </View>
          </Pressable>
        ) : null}
      </View>

      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[
          styles.amount,
          {
            color: accentColor ?? tokens.colors.textPrimary,
            fontSize: compact ? tokens.typography.headingLg.fontSize : tokens.typography.displayHero.fontSize,
            lineHeight: compact ? tokens.typography.headingLg.lineHeight : tokens.typography.displayHero.lineHeight,
            fontWeight: '700',
          },
        ]}
      >
        {formattedAmount}
      </Text>

      {subtitle ? (
        <Text
          style={{
            color: tokens.colors.textMuted,
            fontSize: tokens.typography.captionSm.fontSize,
            lineHeight: 17,
          }}
        >
          {subtitle}
        </Text>
      ) : null}
    </View>
  );

  if (!onPress) {
    return cardInner;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title} ${formattedAmount}`}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1 })}
    >
      {cardInner}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  infoBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    margin: -10,
  },
  infoCircle: {
    width: 24,
    height: 24,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amount: {
    fontVariant: ['tabular-nums'],
  },
});
