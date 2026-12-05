import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import { useAppTheme, type RuviloDesignTokens } from '@theme/theme';
import { AppIcon, type AppIconName } from './AppIcon';

export type IconButtonVariant = 'header' | 'headerTranslucent' | 'surface' | 'tinted' | 'ghost';

export interface IconButtonProps {
  icon: AppIconName;
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  variant?: IconButtonVariant;
  size?: 'md' | 'lg';
  iconSize?: number;
  iconColor?: string;
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
}

function resolveIconButtonPalette(tokens: RuviloDesignTokens, variant: IconButtonVariant) {
  switch (variant) {
    case 'header':
      return {
        bg: tokens.colors.surface,
        bgPressed: tokens.colors.surfacePressed,
        border: tokens.colors.headerBorder,
        icon: tokens.colors.primary,
        borderWidth: 1,
      };
    case 'headerTranslucent':
      return {
        bg: tokens.colors.headerSurface,
        bgPressed: tokens.colors.headerBorder,
        border: tokens.colors.headerBorder,
        icon: tokens.colors.headerText,
        borderWidth: 1,
      };
    case 'tinted':
      return {
        bg: tokens.colors.surfaceTint,
        bgPressed: tokens.colors.surfacePressed,
        border: tokens.colors.border,
        icon: tokens.colors.primary,
        borderWidth: 1,
      };
    case 'ghost':
      return {
        bg: 'transparent',
        bgPressed: tokens.colors.surfaceTint,
        border: 'transparent',
        icon: tokens.colors.textSecondary,
        borderWidth: 0,
      };
    case 'surface':
    default:
      return {
        bg: tokens.colors.surface,
        bgPressed: tokens.colors.surfacePressed,
        border: tokens.colors.border,
        icon: tokens.colors.textPrimary,
        borderWidth: 1,
      };
  }
}

/**
 * Accessible square/pill icon button guaranteeing >= 48 dp touch target (`RED-003.4`).
 */
export function IconButton({
  icon,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  variant = 'surface',
  size = 'md',
  iconSize = 20,
  iconColor,
  disabled = false,
  loading = false,
  testID,
}: IconButtonProps) {
  const { tokens } = useAppTheme();
  const palette = resolveIconButtonPalette(tokens, variant);
  const boxSize = size === 'lg' ? 52 : tokens.minTouchTargetDp;
  const isDisabled = disabled || loading;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          width: boxSize,
          height: boxSize,
          minWidth: tokens.minTouchTargetDp,
          minHeight: tokens.minTouchTargetDp,
          borderRadius: tokens.radius.button,
          borderWidth: palette.borderWidth,
          borderColor: palette.border,
          backgroundColor: pressed && !isDisabled ? palette.bgPressed : palette.bg,
          opacity: isDisabled ? 0.5 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={iconColor ?? palette.icon} />
      ) : (
        <AppIcon name={icon} size={iconSize} color={iconColor ?? palette.icon} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
