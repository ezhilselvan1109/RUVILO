import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import {
  formatDisplayIsoDate,
  formatDisplayPeriodMonth,
  validateIsoDateWithinBounds,
} from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { BottomSheetModal } from './BottomSheetModal';

export interface DatePickerFieldProps {
  label: string;
  valueIsoDate: string;
  onChangeIsoDate: (isoDate: string) => void;
  mode?: 'date' | 'month';
  minDate?: string;
  maxDate?: string;
  error?: string;
  disabled?: boolean;
  required?: boolean;
  testID?: string;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function DatePickerField({
  label,
  valueIsoDate,
  onChangeIsoDate,
  mode = 'date',
  minDate,
  maxDate,
  error,
  disabled = false,
  required = false,
  testID,
}: DatePickerFieldProps) {
  const { tokens } = useAppTheme();
  const [open, setOpen] = useState(false);
  const [localError, setLocalError] = useState<string | undefined>(undefined);

  const today = todayLocalBusinessDate();
  const initialYear = Number((valueIsoDate || today).slice(0, 4)) || Number(today.slice(0, 4));
  const initialMonth = Number((valueIsoDate || today).slice(5, 7)) || Number(today.slice(5, 7));

  const [cursorYear, setCursorYear] = useState(initialYear);
  const [cursorMonth, setCursorMonth] = useState(initialMonth);

  const displayText = useMemo(() => {
    if (!valueIsoDate) return mode === 'month' ? 'Select month' : 'Select date';
    try {
      return mode === 'month'
        ? formatDisplayPeriodMonth(valueIsoDate)
        : formatDisplayIsoDate(valueIsoDate);
    } catch {
      return valueIsoDate;
    }
  }, [valueIsoDate, mode]);

  const daysInMonth = useMemo(
    () => new Date(Date.UTC(cursorYear, cursorMonth, 0)).getUTCDate(),
    [cursorYear, cursorMonth]
  );

  const commitValue = (candidate: string) => {
    const checked = validateIsoDateWithinBounds(candidate, mode, minDate, maxDate);
    if (!checked.ok) {
      setLocalError(checked.error);
      return;
    }
    setLocalError(undefined);
    onChangeIsoDate(checked.value);
    setOpen(false);
  };

  const shiftMonth = (delta: number) => {
    let nextMonth = cursorMonth + delta;
    let nextYear = cursorYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setCursorYear(nextYear);
    setCursorMonth(nextMonth);
  };

  const combinedError = error ?? localError;

  return (
    <View style={{ width: '100%' }}>
      <Text
        style={{
          color: combinedError ? tokens.colors.error : tokens.colors.textSecondary,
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
        accessibilityLabel={`${label}, ${displayText}`}
        accessibilityState={{ disabled }}
        onPress={() => {
          setCursorYear(initialYear);
          setCursorMonth(initialMonth);
          setOpen(true);
        }}
        style={({ pressed }) => [
          styles.trigger,
          {
            minHeight: 52,
            borderRadius: tokens.radius.input,
            borderWidth: combinedError ? 1.75 : 1,
            borderColor: combinedError ? tokens.colors.error : tokens.colors.border,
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
        <View style={styles.triggerLeft}>
          <AppIcon
            name="calendar"
            size={18}
            color={disabled ? tokens.colors.textDisabled : tokens.colors.primary}
          />
          <Text
            style={{
              color: disabled
                ? tokens.colors.textDisabled
                : valueIsoDate
                  ? tokens.colors.textPrimary
                  : tokens.colors.textMuted,
              fontSize: tokens.typography.body.fontSize,
              fontVariant: ['tabular-nums'],
            }}
          >
            {displayText}
          </Text>
        </View>
        <AppIcon
          name="chevronDown"
          size={18}
          color={disabled ? tokens.colors.textDisabled : tokens.colors.textSecondary}
        />
      </Pressable>

      {combinedError ? (
        <Text style={{ color: tokens.colors.error, fontSize: tokens.typography.captionSm.fontSize, marginTop: 5 }}>
          {combinedError}
        </Text>
      ) : null}

      <BottomSheetModal
        visible={open}
        title={label}
        subtitle={mode === 'month' ? 'Choose accounting month' : 'Choose calendar date'}
        onClose={() => setOpen(false)}
      >
        {mode === 'month' ? (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <View style={styles.navRow}>
              <AppButton title="‹ Prev Year" fullWidth={false} variant="outline" onPress={() => setCursorYear((y) => y - 1)} />
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                {cursorYear}
              </Text>
              <AppButton title="Next Year ›" fullWidth={false} variant="outline" onPress={() => setCursorYear((y) => y + 1)} />
            </View>

            <View style={styles.monthGrid}>
              {MONTH_SHORT.map((mName, idx) => {
                const mm = String(idx + 1).padStart(2, '0');
                const ym = `${cursorYear}-${mm}`;
                const selected = valueIsoDate === ym;
                return (
                  <Pressable
                    key={ym}
                    accessibilityRole="button"
                    accessibilityLabel={`${mName} ${cursorYear}`}
                    accessibilityState={{ selected }}
                    onPress={() => commitValue(ym)}
                    style={[
                      styles.monthCell,
                      {
                        minHeight: tokens.minTouchTargetDp,
                        borderRadius: tokens.radius.md,
                        borderColor: selected ? tokens.colors.primary : tokens.colors.border,
                        backgroundColor: selected ? tokens.colors.primary : tokens.colors.surfaceElevated,
                      },
                    ]}
                  >
                    <Text style={{ color: selected ? tokens.colors.primaryText : tokens.colors.textPrimary, fontWeight: '600' }}>
                      {mName}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <View style={styles.navRow}>
              <AppButton title="‹" fullWidth={false} variant="outline" onPress={() => shiftMonth(-1)} />
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                {MONTH_SHORT[cursorMonth - 1]} {cursorYear}
              </Text>
              <AppButton title="›" fullWidth={false} variant="outline" onPress={() => shiftMonth(1)} />
            </View>

            <View style={styles.dayGrid}>
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                const iso = `${cursorYear}-${String(cursorMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const selected = valueIsoDate === iso;
                return (
                  <Pressable
                    key={iso}
                    accessibilityRole="button"
                    accessibilityLabel={iso}
                    accessibilityState={{ selected }}
                    onPress={() => commitValue(iso)}
                    style={[
                      styles.dayCell,
                      {
                        minWidth: tokens.minTouchTargetDp,
                        minHeight: tokens.minTouchTargetDp,
                        borderRadius: tokens.radius.md,
                        borderColor: selected ? tokens.colors.primary : tokens.colors.border,
                        backgroundColor: selected ? tokens.colors.primary : tokens.colors.surfaceElevated,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: selected ? tokens.colors.primaryText : tokens.colors.textPrimary,
                        fontWeight: '600',
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <AppButton
              title={`Select Today (${today})`}
              variant="secondary"
              onPress={() => commitValue(today)}
            />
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
  triggerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  monthCell: {
    width: '31%',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  dayCell: {
    width: '13%',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
