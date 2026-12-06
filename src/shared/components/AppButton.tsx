import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type RuviloDesignTokens } from '@theme/theme';
import { AppIcon, type AppIconName } from './AppIcon';

export type AppButtonVariant =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'outline'
  | 'destructive'
  | 'ghost';
export type AppButtonSize = 'md' | 'lg';

export interface AppButtonProps {
  title: string;
  onPress: () => void;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  loading?: boolean;
  disabled?: boolean;
  leftGlyph?: string;
  leftIcon?: AppIconName;
  rightIcon?: AppIconName;
  fullWidth?: boolean;
  testID?: string;
  accessibilityHint?: string;
}

function resolveButtonPalette(tokens: RuviloDesignTokens, variant: AppButtonVariant) {
  switch (variant) {
    case 'primary':
      return {
        bg: tokens.colors.primary,
        bgPressed: tokens.colors.primaryPressed,
        border: tokens.colors.primary,
        text: tokens.colors.primaryText,
        borderWidth: 1,
      };
    case 'secondary':
      return {
        bg: tokens.colors.secondary,
        bgPressed: tokens.colors.surfacePressed,
        border: tokens.colors.border,
        text: tokens.colors.secondaryText,
        borderWidth: 1,
      };
    case 'outline':
      return {
        bg: tokens.colors.surface,
        bgPressed: tokens.colors.surfaceTint,
        border: tokens.colors.primary,
        text: tokens.colors.primary,
        borderWidth: 1,
      };
    case 'destructive':
      return {
        bg: tokens.colors.error,
        bgPressed: tokens.colors.error,
        border: tokens.colors.error,
        text: tokens.colors.primaryText,
        borderWidth: 1,
      };
    case 'tertiary':
    case 'ghost':
    default:
      return {
        bg: 'transparent',
        bgPressed: tokens.colors.surfaceTint,
        border: 'transparent',
        text: tokens.colors.primary,
        borderWidth: 0,
      };
  }
}

/**
 * Accessible RUVILO button primitive aligned with the Violet Light & Dark Ledger
 * token system (`RED-003.4`). Guarantees >= 48 dp touch targets.
 */
export function AppButton({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  leftGlyph,
  leftIcon,
  rightIcon,
  fullWidth = true,
  testID,
  accessibilityHint,
}: AppButtonProps) {
  const { tokens } = useAppTheme();
  const palette = resolveButtonPalette(tokens, variant);
  const isDisabled = disabled || loading;
  const minHeight = size === 'lg' ? 54 : tokens.minTouchTargetDp;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight,
          minWidth: tokens.minTouchTargetDp,
          borderRadius: tokens.radius.button,
          borderColor: palette.border,
          borderWidth: palette.borderWidth,
          backgroundColor: pressed && !isDisabled ? palette.bgPressed : palette.bg,
          paddingHorizontal: tokens.spacing.md,
          opacity: isDisabled ? 0.5 : 1,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          transform: pressed && !isDisabled ? [{ scale: 0.985 }] : undefined,
        },
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator size="small" color={palette.text} />
        ) : leftIcon ? (
          <AppIcon name={leftIcon} size={18} color={palette.text} />
        ) : leftGlyph ? (
          <Text style={[styles.glyph, { color: palette.text }]}>{leftGlyph}</Text>
        ) : null}

        <Text
          numberOfLines={1}
          style={[
            styles.label,
            {
              color: palette.text,
              fontSize:
                size === 'lg' ? tokens.typography.body.fontSize : tokens.typography.button.fontSize,
              fontWeight: tokens.typography.button.fontWeight,
            },
          ]}
        >
          {title}
        </Text>

        {!loading && rightIcon ? (
          <AppIcon name={rightIcon} size={18} color={palette.text} />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  glyph: {
    fontSize: 15,
    fontWeight: '700',
  },
  label: {
    textAlign: 'center',
  },
});
