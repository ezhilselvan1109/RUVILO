import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AppIcon, type AppIconName } from './AppIcon';
import { StatusPill } from './StatusPill';

export interface SettingsRowProps {
  icon: AppIconName;
  title: string;
  subtitle?: string;
  badgeText?: string;
  badgeTone?: UiStatusTone;
  danger?: boolean;
  rightSlot?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * Reusable tinted-icon navigation/action row matching `RUVILO Settings Hub Screens.png`
 * (`RED-003.7`) with >= 48 dp touch targets.
 */
export function SettingsRow({
  icon,
  title,
  subtitle,
  badgeText,
  badgeTone = 'neutral',
  danger = false,
  rightSlot,
  onPress,
  disabled = false,
  testID,
}: SettingsRowProps) {
  const { tokens } = useAppTheme();
  const iconBg = danger ? tokens.colors.errorBg : tokens.colors.surfaceTint;
  const iconColor = danger ? tokens.colors.error : tokens.colors.primary;
  const cardBg = danger ? tokens.colors.errorBg : tokens.colors.card;
  const cardBorder = danger ? tokens.colors.error : tokens.colors.border;

  const inner = (
    <View style={styles.innerRow}>
      <View
        style={[
          styles.iconTile,
          {
            backgroundColor: iconBg,
            borderRadius: tokens.radius.medium,
          },
        ]}
      >
        <AppIcon name={icon} size={20} color={iconColor} />
      </View>

      <View style={styles.textCol}>
        <Text
          numberOfLines={1}
          style={{
            color: danger ? tokens.colors.error : tokens.colors.textPrimary,
            fontSize: tokens.typography.body.fontSize,
            fontWeight: '700',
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
              lineHeight: 17,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      <View style={styles.rightCol}>
        {badgeText ? <StatusPill label={badgeText} tone={badgeTone} /> : null}
        {rightSlot}
        {onPress && !rightSlot ? (
          <AppIcon
            name="chevronRight"
            size={18}
            color={danger ? tokens.colors.error : tokens.colors.textMuted}
          />
        ) : null}
      </View>
    </View>
  );

  const containerStyle = [
    styles.container,
    tokens.elevation.card,
    {
      minHeight: 58,
      backgroundColor: cardBg,
      borderColor: cardBorder,
      borderRadius: tokens.radius.card,
      paddingHorizontal: tokens.spacing.mdCompact,
      paddingVertical: tokens.spacing.sm,
      opacity: disabled ? 0.5 : 1,
    },
  ];

  if (!onPress) {
    return (
      <View testID={testID} style={containerStyle}>
        {inner}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={({ pressed }) => [
        ...containerStyle,
        pressed && !disabled ? { backgroundColor: tokens.colors.surfacePressed } : null,
      ]}
    >
      {inner}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    justifyContent: 'center',
  },
  innerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconTile: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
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
