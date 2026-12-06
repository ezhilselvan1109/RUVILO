import { StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme, type RuviloDesignTokens } from '@theme/theme';
import { AppIcon, type AppIconName } from './AppIcon';

export function resolveToneColors(
  tokens: RuviloDesignTokens,
  tone: UiStatusTone
): { text: string; bg: string; border: string } {
  switch (tone) {
    case 'success':
      return { text: tokens.colors.success, bg: tokens.colors.successBg, border: tokens.colors.success };
    case 'warning':
      return { text: tokens.colors.warning, bg: tokens.colors.warningBg, border: tokens.colors.warning };
    case 'danger':
      return { text: tokens.colors.error, bg: tokens.colors.errorBg, border: tokens.colors.error };
    case 'info':
      return { text: tokens.colors.info, bg: tokens.colors.infoBg, border: tokens.colors.info };
    case 'neutral':
    default:
      return {
        text: tokens.colors.textSecondary,
        bg: tokens.colors.surfaceElevated,
        border: tokens.colors.border,
      };
  }
}

export interface StatusPillProps {
  label: string;
  tone?: UiStatusTone;
  prefixSymbol?: string;
  iconName?: AppIconName;
  testID?: string;
}

/**
 * Human-readable status badge pairing semantic hue, optional icon/symbol,
 * and explicit label text (`RED-003.6`). Never relies on color alone.
 */
export function StatusPill({
  label,
  tone = 'neutral',
  prefixSymbol,
  iconName,
  testID,
}: StatusPillProps) {
  const { tokens } = useAppTheme();
  const palette = resolveToneColors(tokens, tone);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={[
        styles.pill,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: tokens.radius.pill,
          paddingHorizontal: tokens.spacing.sm,
          paddingVertical: 4,
        },
      ]}
    >
      {iconName ? <AppIcon name={iconName} size={12} color={palette.text} /> : null}
      <Text
        style={[
          styles.label,
          {
            color: palette.text,
            fontSize: tokens.typography.captionSm.fontSize,
            fontWeight: tokens.typography.labelMd.fontWeight,
          },
        ]}
      >
        {prefixSymbol ? `${prefixSymbol} ${label}` : label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    borderWidth: 1,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  label: {
    includeFontPadding: false,
    fontVariant: ['tabular-nums'],
  },
});
