import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAppTheme } from '@theme/theme';

export type ListCardVariant = 'default' | 'tinted' | 'outlined';

export interface ListCardProps {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
  padding?: 'sm' | 'md';
  variant?: ListCardVariant;
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Elevated/bordered card container aligned to RUVILO Violet Light & Dark Ledger tokens (`RED-003.3`).
 */
export function ListCard({
  children,
  onPress,
  onLongPress,
  selected = false,
  disabled = false,
  padding = 'md',
  variant = 'default',
  accessibilityLabel,
  testID,
}: ListCardProps) {
  const { tokens } = useAppTheme();
  const pad = padding === 'sm' ? tokens.spacing.mdCompact : tokens.spacing.md;
  const bg = selected
    ? tokens.colors.primarySoft
    : variant === 'tinted'
      ? tokens.colors.surfaceTint
      : tokens.colors.card;
  const elevationStyle = variant === 'outlined' ? tokens.elevation.none : tokens.elevation.card;

  const baseStyle = {
    backgroundColor: bg,
    borderColor: selected ? tokens.colors.borderFocus : tokens.colors.border,
    borderWidth: selected ? 1.5 : 1,
    borderRadius: tokens.radius.card,
    padding: pad,
    minHeight: tokens.minTouchTargetDp,
    opacity: disabled ? 0.55 : 1,
    ...elevationStyle,
  };

  if (!onPress && !onLongPress) {
    return (
      <View testID={testID} style={baseStyle}>
        {children}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.touchable,
        baseStyle,
        pressed && !disabled
          ? {
              backgroundColor: tokens.colors.surfacePressed,
              transform: [{ scale: 0.99 }],
            }
          : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touchable: {
    width: '100%',
  },
});
