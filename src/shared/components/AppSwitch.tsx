import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';

export interface AppSwitchProps {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

export function AppSwitch({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
  testID,
}: AppSwitchProps) {
  const { tokens } = useAppTheme();

  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [
        styles.row,
        {
          minHeight: 56,
          paddingVertical: tokens.spacing.sm,
          paddingHorizontal: tokens.spacing.sm,
          borderRadius: tokens.radius.md,
          backgroundColor: pressed && !disabled ? tokens.colors.surfacePressed : 'transparent',
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <View style={styles.textCol}>
        <Text
          style={[
            styles.label,
            { color: tokens.colors.textPrimary, fontSize: tokens.typography.bodyMd.fontSize },
          ]}
        >
          {label}
        </Text>
        {description ? (
          <Text
            style={[
              styles.description,
              { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSm.fontSize },
            ]}
          >
            {description}
          </Text>
        ) : null}
      </View>

      <View
        style={[
          styles.track,
          {
            backgroundColor: value ? tokens.colors.primary : tokens.colors.surfaceAlt,
            borderColor: value ? tokens.colors.primary : tokens.colors.border,
          },
        ]}
      >
        <View
          style={[
            styles.thumb,
            {
              backgroundColor: tokens.colors.primaryText,
              transform: [{ translateX: value ? 20 : 0 }],
            },
          ]}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontWeight: '600',
  },
  description: {
    lineHeight: 17,
  },
  track: {
    width: 48,
    height: 28,
    borderRadius: 999,
    borderWidth: 1,
    padding: 3,
    justifyContent: 'center',
  },
  thumb: {
    width: 20,
    height: 20,
    borderRadius: 999,
  },
});
