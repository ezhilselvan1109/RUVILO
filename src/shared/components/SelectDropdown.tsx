import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';
import { AppIcon } from './AppIcon';
import { AppInput } from './AppInput';
import { BottomSheetModal } from './BottomSheetModal';
import { EmptyState } from './EmptyState';
import { StatusPill } from './StatusPill';

export interface SelectOption<T extends string = string> {
  label: string;
  value: T;
  subtitle?: string;
  badge?: string;
}

export interface SelectDropdownProps<T extends string = string> {
  label: string;
  value: T | null;
  options: Array<SelectOption<T>>;
  onSelect: (val: T) => void;
  searchable?: boolean;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  required?: boolean;
  testID?: string;
}

export function SelectDropdown<T extends string = string>({
  label,
  value,
  options,
  onSelect,
  searchable,
  placeholder = 'Select an option',
  error,
  disabled = false,
  required = false,
  testID,
}: SelectDropdownProps<T>) {
  const { tokens } = useAppTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const showSearch = searchable ?? options.length > 6;
  const selectedOption = options.find((opt) => opt.value === value) ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subtitle && o.subtitle.toLowerCase().includes(q))
    );
  }, [options, query]);

  return (
    <View style={{ width: '100%' }}>
      <Text
        style={{
          color: error ? tokens.colors.error : tokens.colors.textSecondary,
          fontSize: tokens.typography.labelMd.fontSize,
          fontWeight: tokens.typography.labelMd.fontWeight,
          marginBottom: tokens.spacing.xs,
        }}
      >
        {label}
        {required ? <Text style={{ color: tokens.colors.error }}> *</Text> : null}
      </Text>

      <Pressable
        testID={testID}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${selectedOption ? selectedOption.label : placeholder}`}
        accessibilityState={{ disabled }}
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
        style={({ pressed }) => [
          styles.trigger,
          {
            minHeight: 52,
            borderRadius: tokens.radius.input,
            borderWidth: error ? 1.75 : 1,
            borderColor: error ? tokens.colors.error : tokens.colors.border,
            backgroundColor: disabled
              ? tokens.colors.surfaceAlt
              : pressed
                ? tokens.colors.surfacePressed
                : tokens.colors.inputBackground,
            paddingHorizontal: tokens.spacing.mdCompact,
            opacity: disabled ? 0.55 : 1,
          },
        ]}
      >
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            color: disabled
              ? tokens.colors.textDisabled
              : selectedOption
                ? tokens.colors.textPrimary
                : tokens.colors.textMuted,
            fontSize: tokens.typography.body.fontSize,
          }}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </Text>
        <AppIcon
          name="chevronDown"
          size={18}
          color={disabled ? tokens.colors.textDisabled : tokens.colors.textSecondary}
        />
      </Pressable>

      {error ? (
        <Text style={{ color: tokens.colors.error, fontSize: tokens.typography.captionSm.fontSize, marginTop: 5 }}>
          {error}
        </Text>
      ) : null}

      <BottomSheetModal
        visible={open}
        title={label}
        subtitle={`${options.length} available`}
        onClose={() => setOpen(false)}
      >
        {showSearch ? (
          <AppInput
            label="Filter"
            value={query}
            onChangeText={setQuery}
            placeholder="Type to search..."
          />
        ) : null}

        {filtered.length === 0 ? (
          <EmptyState
            title="No matching options"
            description="Adjust your search filter to see available items."
          />
        ) : (
          <View style={{ gap: 8 }}>
            {filtered.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <Pressable
                  key={opt.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    onSelect(opt.value);
                    setOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.optionRow,
                    {
                      minHeight: 52,
                      borderRadius: tokens.radius.md,
                      borderColor: isSelected ? tokens.colors.borderFocus : tokens.colors.border,
                      backgroundColor: isSelected
                        ? tokens.colors.primarySoft
                        : pressed
                          ? tokens.colors.surfacePressed
                          : tokens.colors.surfaceElevated,
                      paddingHorizontal: tokens.spacing.mdCompact,
                      paddingVertical: tokens.spacing.sm,
                    },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.bodyMd.fontSize,
                        fontWeight: isSelected ? '700' : '500',
                      }}
                    >
                      {opt.label}
                    </Text>
                    {opt.subtitle ? (
                      <Text
                        style={{
                          color: tokens.colors.textMuted,
                          fontSize: tokens.typography.captionSm.fontSize,
                        }}
                      >
                        {opt.subtitle}
                      </Text>
                    ) : null}
                  </View>

                  {opt.badge ? <StatusPill label={opt.badge} tone="info" /> : null}
                  {isSelected ? <AppIcon name="check" size={18} color={tokens.colors.primary} /> : null}
                </Pressable>
              );
            })}
          </View>
        )}
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    gap: 8,
  },
});
