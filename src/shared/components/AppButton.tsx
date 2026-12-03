import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type RuviloDesignTokens } from '@theme/theme';

export type AppButtonVariant = 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost';
export type AppButtonSize = 'md' | 'lg';

export interface AppButtonProps {
  title: string;
  onPress: () => void;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  loading?: boolean;
  disabled?: boolean;
  leftGlyph?: string;
  fullWidth?: boolean;
  testID?: string;
  accessibilityHint?: string;
}

function resolveButtonPalette(tokens: RuviloDesignTokens, variant: AppButtonVariant) {
  switch (variant) {
    case 'primary':
      return {
        bg: tokens.colors.primary,
        bgPressed: tokens.colors.borderFocus,
        border: tokens.colors.primary,
        text: tokens.colors.primaryText,
      };
    case 'secondary':
      return {
        bg: tokens.colors.surfaceElevated,
        bgPressed: tokens.colors.surfacePressed,
        border: tokens.colors.border,
        text: tokens.colors.textPrimary,
      };
    case 'outline':
      return {
        bg: 'transparent',
        bgPressed: tokens.colors.primarySoft,
        border: tokens.colors.border,
        text: tokens.colors.textPrimary,
      };
    case 'destructive':
      return {
        bg: tokens.colors.error,
        bgPressed: '#DC2626',
        border: tokens.colors.error,
        text: '#FFFFFF',
      };
    case 'ghost':
    default:
      return {
        bg: 'transparent',
        bgPressed: tokens.colors.surfaceElevated,
        border: 'transparent',
        text: tokens.colors.primary,
      };
  }
}

export function AppButton({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  leftGlyph,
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
          borderRadius: tokens.radius.md,
          borderColor: palette.border,
          borderWidth: variant === 'ghost' ? 0 : 1,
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
        ) : leftGlyph ? (
          <Text style={[styles.glyph, { color: palette.text }]}>{leftGlyph}</Text>
        ) : null}
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            {
              color: palette.text,
              fontSize: size === 'lg' ? tokens.typography.bodyLg.fontSize : tokens.typography.bodyMd.fontSize,
              fontWeight: '600',
            },
          ]}
        >
          {title}
        </Text>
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
