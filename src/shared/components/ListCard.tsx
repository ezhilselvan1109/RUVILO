import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAppTheme } from '@theme/theme';

export interface ListCardProps {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
  padding?: 'sm' | 'md';
  accessibilityLabel?: string;
  testID?: string;
}

export function ListCard({
  children,
  onPress,
  onLongPress,
  selected = false,
  disabled = false,
  padding = 'md',
  accessibilityLabel,
  testID,
}: ListCardProps) {
  const { tokens } = useAppTheme();
  const pad = padding === 'sm' ? tokens.spacing.mdCompact : tokens.spacing.md;
  const baseStyle = {
    backgroundColor: selected ? tokens.colors.primarySoft : tokens.colors.surface,
    borderColor: selected ? tokens.colors.borderFocus : tokens.colors.border,
    borderWidth: selected ? 1.5 : 1,
    borderRadius: tokens.radius.lg,
    padding: pad,
    minHeight: tokens.minTouchTargetDp,
    opacity: disabled ? 0.55 : 1,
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
