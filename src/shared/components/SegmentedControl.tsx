import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';

export interface SegmentedControlOption<T extends string = string> {
  label: string;
  value: T;
  disabled?: boolean;
  testID?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  options: ReadonlyArray<SegmentedControlOption<T>>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * Reusable pill-segmented toggle control matching RUVILO reference tabs
 * (e.g. Details / Summary, Components / Assigned Employees) (`RED-003.6`).
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  disabled = false,
  testID,
}: SegmentedControlProps<T>) {
  const { tokens } = useAppTheme();

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.track,
        {
          backgroundColor: tokens.colors.surfaceTint,
          borderColor: tokens.colors.border,
          borderRadius: tokens.radius.medium,
          padding: tokens.spacing.xs,
        },
      ]}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        const isDisabled = disabled || Boolean(opt.disabled);
        return (
          <Pressable
            key={opt.value}
            testID={opt.testID}
            disabled={isDisabled}
            accessibilityRole="tab"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected, disabled: isDisabled }}
            onPress={() => onChange(opt.value)}
            style={({ pressed }) => [
              styles.segment,
              {
                minHeight: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.small,
                backgroundColor: selected
                  ? tokens.colors.primary
                  : pressed && !isDisabled
                    ? tokens.colors.surfacePressed
                    : 'transparent',
                opacity: isDisabled ? 0.5 : 1,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={{
                color: selected ? tokens.colors.primaryText : tokens.colors.textSecondary,
                fontSize: tokens.typography.label.fontSize,
                fontWeight: selected ? '700' : '600',
                fontVariant: ['tabular-nums'],
              }}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 4,
    width: '100%',
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
});
