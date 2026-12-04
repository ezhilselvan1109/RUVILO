import { StyleSheet, Text, View } from 'react-native';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import {
  DEFAULT_HALF_DAY_RATIO_BPS,
  DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
  defaultProrationBasisForSalaryType,
  formatBpsAsMultiplierInput,
  getProrationBasisLabel,
  getSalaryTypeLabel,
  MAX_STANDARD_WORK_MINUTES_PER_DAY,
  MIN_STANDARD_WORK_MINUTES_PER_DAY,
  parseMultiplierInputToBps,
  parsePercentInputToBps,
  type CompensationConfigInput,
  type OvertimeRateType,
  type ProrationBasis,
  type SalaryType,
} from '@features/salary/domain/salaryPolicy';
import {
  AppInput,
  CurrencyInput,
  SelectDropdown,
  type SelectOption,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export const SALARY_TYPE_OPTIONS: Array<SelectOption<SalaryType>> = [
  {
    value: 'MONTHLY',
    label: 'Monthly Salary',
    subtitle: 'Calendar-day absence proration (OD-003)',
  },
  {
    value: 'DAILY',
    label: 'Daily Rate',
    subtitle: 'Earned per worked day & paid holiday/leave',
  },
  {
    value: 'HOURLY',
    label: 'Hourly Rate',
    subtitle: 'Earned per worked hour',
  },
  {
    value: 'FIXED',
    label: 'Fixed Salary',
    subtitle: 'No automatic absence proration by default (OD-003)',
  },
];

export const OVERTIME_OPTIONS: Array<SelectOption<OvertimeRateType>> = [
  {
    value: 'NONE',
    label: 'No Overtime',
    subtitle: 'Overtime minutes do not add extra pay',
  },
  {
    value: 'FIXED_HOURLY',
    label: 'Fixed Hourly Rate',
    subtitle: 'Flat currency rate per overtime hour',
  },
  {
    value: 'MULTIPLIER',
    label: 'Multiplier (e.g. 1.5x)',
    subtitle: 'Multiple applied during overtime payroll calculation',
  },
  {
    value: 'MANUAL',
    label: 'Manual in Payroll',
    subtitle: 'Owner enters manual overtime pay on payroll draft',
  },
];

export const FIXED_PRORATION_OPTIONS: Array<SelectOption<ProrationBasis>> = [
  {
    value: 'NONE',
    label: 'No Auto Absence Proration (Default)',
    subtitle: 'Recommended default per OD-003 Hybrid policy',
  },
  {
    value: 'CALENDAR_DAYS',
    label: 'Calendar Days Proration',
    subtitle: 'Explicitly opt this Fixed salary into calendar-day deduction',
  },
];

export function formatOvertimeSummary(
  rateType: OvertimeRateType,
  rateValue: number,
  currencyCode: string
): string {
  switch (rateType) {
    case 'NONE':
      return 'No Overtime';
    case 'MANUAL':
      return 'Manual in Payroll';
    case 'FIXED_HOURLY':
      return `${formatMinorUnits(toMoneyPaise(rateValue), currencyCode)} / hr`;
    case 'MULTIPLIER':
      return `${formatBpsAsMultiplierInput(rateValue)}x Hourly`;
  }
}

export function getMinorDecimals(currencyCode: string): number {
  return currencyCode === 'JPY' ? 0 : 2;
}

export interface CompensationFormValues {
  salaryType: SalaryType;
  baseAmountPaise: MoneyPaise | null;
  allowancesPaise: MoneyPaise | null;
  standardDeductionsPaise: MoneyPaise | null;
  halfDayPercentText: string;
  overtimeRateType: OvertimeRateType;
  overtimeFixedPaise: MoneyPaise | null;
  overtimeMultiplierText: string;
  prorationBasis: ProrationBasis;
  standardWorkMinutesText: string;
}

export function buildValidatedCompensationPayload(
  values: CompensationFormValues
): { ok: true; payload: CompensationConfigInput } | { ok: false; error: string } {
  if (values.baseAmountPaise === null || values.baseAmountPaise <= 0) {
    return { ok: false, error: 'Enter a base salary amount greater than zero.' };
  }

  let halfDayRatioBps = DEFAULT_HALF_DAY_RATIO_BPS;
  if (values.salaryType !== 'HOURLY') {
    const parsedPct = parsePercentInputToBps(values.halfDayPercentText);
    if (!parsedPct.ok) {
      return { ok: false, error: parsedPct.error };
    }
    halfDayRatioBps = parsedPct.bps;
  }

  let overtimeRateValue = 0;
  if (values.overtimeRateType === 'FIXED_HOURLY') {
    if (values.overtimeFixedPaise === null || values.overtimeFixedPaise <= 0) {
      return {
        ok: false,
        error: 'Enter a fixed hourly overtime rate greater than zero.',
      };
    }
    overtimeRateValue = values.overtimeFixedPaise;
  } else if (values.overtimeRateType === 'MULTIPLIER') {
    const parsedMult = parseMultiplierInputToBps(values.overtimeMultiplierText);
    if (!parsedMult.ok) {
      return { ok: false, error: parsedMult.error };
    }
    overtimeRateValue = parsedMult.bps;
  }

  const trimmedStdMinutes = values.standardWorkMinutesText.trim();
  const standardWorkMinutesPerDay =
    trimmedStdMinutes.length === 0
      ? DEFAULT_STANDARD_WORK_MINUTES_PER_DAY
      : /^\d+$/.test(trimmedStdMinutes)
        ? Number(trimmedStdMinutes)
        : NaN;
  if (
    !Number.isInteger(standardWorkMinutesPerDay) ||
    standardWorkMinutesPerDay < MIN_STANDARD_WORK_MINUTES_PER_DAY ||
    standardWorkMinutesPerDay > MAX_STANDARD_WORK_MINUTES_PER_DAY
  ) {
    return {
      ok: false,
      error: `Standard work minutes/day must be a whole number between ${MIN_STANDARD_WORK_MINUTES_PER_DAY} and ${MAX_STANDARD_WORK_MINUTES_PER_DAY}.`,
    };
  }

  return {
    ok: true,
    payload: {
      salaryType: values.salaryType,
      baseAmountPaise: values.baseAmountPaise,
      allowancesPaise: values.allowancesPaise ?? 0,
      standardDeductionsPaise: values.standardDeductionsPaise ?? 0,
      halfDayRatioBps,
      overtimeRateType: values.overtimeRateType,
      overtimeRateValue,
      prorationBasis: values.prorationBasis,
      standardWorkMinutesPerDay,
    },
  };
}

export function CompensationFieldsSection({
  currencyCode,
  disabled,
  values,
  onChange,
  testIdPrefix = 'salary',
}: {
  currencyCode: string;
  disabled: boolean;
  values: CompensationFormValues;
  onChange: (updater: (prev: CompensationFormValues) => CompensationFormValues) => void;
  testIdPrefix?: string;
}) {
  const { tokens } = useAppTheme();
  const minorDecimals = getMinorDecimals(currencyCode);

  return (
    <View style={{ gap: 12 }}>
      <SelectDropdown
        label="Salary Type"
        value={values.salaryType}
        options={SALARY_TYPE_OPTIONS}
        onSelect={(nextType) =>
          onChange((prev) => ({
            ...prev,
            salaryType: nextType,
            prorationBasis: defaultProrationBasisForSalaryType(nextType),
          }))
        }
        disabled={disabled}
        required
        testID={`${testIdPrefix}-type-select`}
      />

      <CurrencyInput
        label={`Base ${getSalaryTypeLabel(values.salaryType)} Amount`}
        amountPaise={values.baseAmountPaise}
        onChangePaise={(nextVal) =>
          onChange((prev) => ({ ...prev, baseAmountPaise: nextVal }))
        }
        currencyCode={currencyCode}
        minorUnitsDecimals={minorDecimals}
        allowZero={false}
        required
        editable={!disabled}
        helperText={
          values.salaryType === 'MONTHLY'
            ? 'Full monthly basic pay prorated by calendar days.'
            : values.salaryType === 'DAILY'
              ? 'Per-day wage rate multiplied by paid worked days.'
              : values.salaryType === 'HOURLY'
                ? 'Hourly wage rate for worked hours.'
                : 'Fixed monthly package; unprorated for absences by default.'
        }
        testID={`${testIdPrefix}-base-input`}
      />

      <CurrencyInput
        label="Monthly / Period Allowances (Optional)"
        amountPaise={values.allowancesPaise}
        onChangePaise={(nextVal) =>
          onChange((prev) => ({ ...prev, allowancesPaise: nextVal }))
        }
        currencyCode={currencyCode}
        minorUnitsDecimals={minorDecimals}
        allowZero
        editable={!disabled}
        testID={`${testIdPrefix}-allowances-input`}
      />

      <CurrencyInput
        label="Standard Recurring Deductions (Optional)"
        amountPaise={values.standardDeductionsPaise}
        onChangePaise={(nextVal) =>
          onChange((prev) => ({ ...prev, standardDeductionsPaise: nextVal }))
        }
        currencyCode={currencyCode}
        minorUnitsDecimals={minorDecimals}
        allowZero
        editable={!disabled}
        testID={`${testIdPrefix}-deductions-input`}
      />

      {values.salaryType !== 'HOURLY' ? (
        <AppInput
          label="Half-Day Pay Ratio (%)"
          value={values.halfDayPercentText}
          onChangeText={(text) =>
            onChange((prev) => ({ ...prev, halfDayPercentText: text }))
          }
          keyboardType="decimal-pad"
          editable={!disabled}
          placeholder="50"
          helperText="Stored as integer basis points (e.g. 50% = 5000 bps) per OD-011."
          testID={`${testIdPrefix}-halfday-input`}
        />
      ) : null}

      <AppInput
        label="Standard Work Minutes / Day"
        value={values.standardWorkMinutesText}
        onChangeText={(text) =>
          onChange((prev) => ({ ...prev, standardWorkMinutesText: text }))
        }
        keyboardType="number-pad"
        editable={!disabled}
        placeholder={String(DEFAULT_STANDARD_WORK_MINUTES_PER_DAY)}
        helperText="Daily shift minutes (default 480 min = 8h; used for Hourly & Multiplier OT)."
        testID={`${testIdPrefix}-std-work-minutes-input`}
      />

      <SelectDropdown
        label="Overtime Calculation Rule (OD-011)"
        value={values.overtimeRateType}
        options={OVERTIME_OPTIONS}
        onSelect={(nextOtType) =>
          onChange((prev) => ({ ...prev, overtimeRateType: nextOtType }))
        }
        disabled={disabled}
        testID={`${testIdPrefix}-ot-type-select`}
      />

      {values.overtimeRateType === 'FIXED_HOURLY' ? (
        <CurrencyInput
          label="Overtime Hourly Rate"
          amountPaise={values.overtimeFixedPaise}
          onChangePaise={(nextVal) =>
            onChange((prev) => ({ ...prev, overtimeFixedPaise: nextVal }))
          }
          currencyCode={currencyCode}
          minorUnitsDecimals={minorDecimals}
          allowZero={false}
          required
          editable={!disabled}
          helperText="Fixed pay rate added per 60 overtime minutes."
          testID={`${testIdPrefix}-ot-fixed-input`}
        />
      ) : null}

      {values.overtimeRateType === 'MULTIPLIER' ? (
        <AppInput
          label="Overtime Multiplier (e.g. 1.5)"
          value={values.overtimeMultiplierText}
          onChangeText={(text) =>
            onChange((prev) => ({ ...prev, overtimeMultiplierText: text }))
          }
          keyboardType="decimal-pad"
          required
          editable={!disabled}
          placeholder="1.5"
          helperText="Stored as basis points (e.g. 1.5x = 15000 bps)."
          testID={`${testIdPrefix}-ot-multiplier-input`}
        />
      ) : null}

      {values.salaryType === 'FIXED' ? (
        <SelectDropdown
          label="Absence Proration Policy (OD-003)"
          value={values.prorationBasis}
          options={FIXED_PRORATION_OPTIONS}
          onSelect={(nextBasis) =>
            onChange((prev) => ({ ...prev, prorationBasis: nextBasis }))
          }
          disabled={disabled}
          testID={`${testIdPrefix}-proration-select`}
        />
      ) : (
        <View
          style={[
            styles.policyNotice,
            {
              backgroundColor: tokens.colors.surfaceElevated,
              borderColor: tokens.colors.border,
              borderRadius: tokens.radius.md,
            },
          ]}
        >
          <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
            Absence Proration Policy (OD-003)
          </Text>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 13 }}>
            {getProrationBasisLabel(values.prorationBasis)}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  policyNotice: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
});
