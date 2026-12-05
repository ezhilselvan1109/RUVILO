import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme, type RuviloDesignTokens } from '@theme/theme';
import { AppIcon, type AppIconName } from './AppIcon';
import { LoadingSkeleton } from './LoadingSkeleton';
import { StatusPill } from './StatusPill';

export type MetricCardTint = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

export interface MetricCardProps {
  title: string;
  formattedAmount: string;
  subtitle?: string;
  badgeText?: string;
  badgeTone?: UiStatusTone;
  accentColor?: string;
  tint?: MetricCardTint;
  iconName?: AppIconName;
  onInfoPress?: () => void;
  onPress?: () => void;
  compact?: boolean;
  loading?: boolean;
  testID?: string;
}

function resolveMetricTint(tokens: RuviloDesignTokens, tint: MetricCardTint): {
  bg: string;
  border: string;
  iconBg: string;
  iconColor: string;
} {
  switch (tint) {
    case 'primary':
      return {
        bg: tokens.colors.surfaceTint,
        border: tokens.colors.border,
        iconBg: tokens.colors.primarySoft,
        iconColor: tokens.colors.primary,
      };
    case 'success':
      return {
        bg: tokens.colors.successBg,
        border: tokens.colors.success,
        iconBg: tokens.colors.surface,
        iconColor: tokens.colors.success,
      };
    case 'warning':
      return {
        bg: tokens.colors.warningBg,
        border: tokens.colors.warning,
        iconBg: tokens.colors.surface,
        iconColor: tokens.colors.warning,
      };
    case 'danger':
      return {
        bg: tokens.colors.errorBg,
        border: tokens.colors.error,
        iconBg: tokens.colors.surface,
        iconColor: tokens.colors.error,
      };
    case 'info':
      return {
        bg: tokens.colors.infoBg,
        border: tokens.colors.info,
        iconBg: tokens.colors.surface,
        iconColor: tokens.colors.info,
      };
    case 'default':
    default:
      return {
        bg: tokens.colors.card,
        border: tokens.colors.border,
        iconBg: tokens.colors.surfaceTint,
        iconColor: tokens.colors.primary,
      };
  }
}

/**
 * Financial & operational KPI metric card with tabular numerals and explicit
 * metric-distinction explainer trigger (`FIN-REC-001`, `RED-003.3`).
 */
export function MetricCard({
  title,
  formattedAmount,
  subtitle,
  badgeText,
  badgeTone = 'neutral',
  accentColor,
  tint = 'default',
  iconName,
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

  const tintPalette = resolveMetricTint(tokens, tint);

  const cardInner = (
    <View
      testID={testID}
      style={[
        styles.card,
        tokens.elevation.card,
        {
          backgroundColor: tintPalette.bg,
          borderColor: accentColor ?? tintPalette.border,
          borderRadius: tokens.radius.card,
          padding: compact ? tokens.spacing.mdCompact : tokens.spacing.md,
          gap: compact ? tokens.spacing.xs : 6,
        },
      ]}
    >
      <View style={styles.headerRow}>
        {iconName ? (
          <View
            style={[
              styles.iconWrap,
              {
                backgroundColor: tintPalette.iconBg,
                borderRadius: tokens.radius.small,
              },
            ]}
          >
            <AppIcon name={iconName} size={16} color={accentColor ?? tintPalette.iconColor} />
          </View>
        ) : null}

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
              <AppIcon name="info" size={14} color={tokens.colors.textSecondary} />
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
  iconWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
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
