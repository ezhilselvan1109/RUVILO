import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';

export interface FilterChipOption<T extends string = string> {
  label: string;
  value: T;
  count?: number;
  disabled?: boolean;
  testID?: string;
}

export interface FilterChipGroupProps<T extends string = string> {
  options: ReadonlyArray<FilterChipOption<T>>;
  value: T;
  onChange: (value: T) => void;
  scrollable?: boolean;
  testID?: string;
}

/**
 * Reusable pill filter chip strip (`All (12)`, `Active (10)`, `Inactive (2)`)
 * matching RUVILO reference screens with >= 48 dp touch targets (`RED-003.6`).
 */
export function FilterChipGroup<T extends string = string>({
  options,
  value,
  onChange,
  scrollable = false,
  testID,
}: FilterChipGroupProps<T>) {
  const { tokens } = useAppTheme();

  const chips = options.map((opt) => {
    const selected = opt.value === value;
    const isDisabled = Boolean(opt.disabled);
    const displayLabel = opt.count !== undefined ? `${opt.label} (${opt.count})` : opt.label;
    return (
      <Pressable
        key={opt.value}
        testID={opt.testID}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={displayLabel}
        accessibilityState={{ selected, disabled: isDisabled }}
        onPress={() => onChange(opt.value)}
        style={({ pressed }) => [
          styles.chip,
          !scrollable ? styles.flexChip : null,
          {
            minHeight: tokens.minTouchTargetDp,
            borderRadius: tokens.radius.pill,
            borderColor: selected ? tokens.colors.primary : tokens.colors.border,
            backgroundColor: selected
              ? tokens.colors.primary
              : pressed && !isDisabled
                ? tokens.colors.surfacePressed
                : tokens.colors.surface,
            paddingHorizontal: tokens.spacing.mdCompact,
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
          {displayLabel}
        </Text>
      </Pressable>
    );
  });

  if (scrollable) {
    return (
      <ScrollView
        testID={testID}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollRow}
      >
        {chips}
      </ScrollView>
    );
  }

  return (
    <View testID={testID} style={styles.wrapRow}>
      {chips}
    </View>
  );
}

const styles = StyleSheet.create({
  scrollRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  wrapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flexChip: {
    flexGrow: 1,
  },
});
