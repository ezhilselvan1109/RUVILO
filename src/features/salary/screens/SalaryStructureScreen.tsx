import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { parseBusinessDate, todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  DEFAULT_HALF_DAY_RATIO_BPS,
  DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
  defaultProrationBasisForSalaryType,
  formatBpsAsMultiplierInput,
  formatBpsAsPercentInput,
  formatStandardWorkMinutesLabel,
  getOvertimeRuleLabel,
  getProrationBasisLabel,
  getSalaryTypeLabel,
  MAX_STANDARD_WORK_MINUTES_PER_DAY,
  MIN_STANDARD_WORK_MINUTES_PER_DAY,
  parseMultiplierInputToBps,
  parsePercentInputToBps,
  shiftBusinessDateByDays,
  type EmployeeSalaryOverview,
  type OvertimeRateType,
  type ProrationBasis,
  type SalaryStructureHistoryRecord,
  type SalaryType,
} from '@features/salary/domain/salaryPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  ConfirmationModal,
  CurrencyInput,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  SelectDropdown,
  StatusPill,
  ToastBanner,
  type SelectOption,
} from '@shared/components';
import { useKeyboardOverlap } from '@shared/hooks/useKeyboardOverlap';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryStructure'>;

const SALARY_TYPE_OPTIONS: Array<SelectOption<SalaryType>> = [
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

const OVERTIME_OPTIONS: Array<SelectOption<OvertimeRateType>> = [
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

const FIXED_PRORATION_OPTIONS: Array<SelectOption<ProrationBasis>> = [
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

function formatOvertimeSummary(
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

function getMinorDecimals(currencyCode: string): number {
  return currencyCode === 'JPY' ? 0 : 2;
}

export function SalaryStructureScreen({ route, navigation }: Props) {
  const { employeeId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const { keyboardOverlapPadding, onContainerLayout } = useKeyboardOverlap(true);

  const [overview, setOverview] = useState<EmployeeSalaryOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmRevisionOpen, setConfirmRevisionOpen] = useState(false);

  // Form state
  const [salaryType, setSalaryType] = useState<SalaryType>('MONTHLY');
  const [baseAmountPaise, setBaseAmountPaise] = useState<MoneyPaise | null>(null);
  const [allowancesPaise, setAllowancesPaise] = useState<MoneyPaise | null>(toMoneyPaise(0));
  const [standardDeductionsPaise, setStandardDeductionsPaise] = useState<MoneyPaise | null>(
    toMoneyPaise(0)
  );
  const [halfDayPercentText, setHalfDayPercentText] = useState<string>('50');
  const [overtimeRateType, setOvertimeRateType] = useState<OvertimeRateType>('NONE');
  const [overtimeFixedPaise, setOvertimeFixedPaise] = useState<MoneyPaise | null>(toMoneyPaise(0));
  const [overtimeMultiplierText, setOvertimeMultiplierText] = useState<string>('1.5');
  const [prorationBasis, setProrationBasis] = useState<ProrationBasis>('CALENDAR_DAYS');
  const [standardWorkMinutesText, setStandardWorkMinutesText] = useState<string>(
    String(DEFAULT_STANDARD_WORK_MINUTES_PER_DAY)
  );
  const [effectiveFromDate, setEffectiveFromDate] = useState<string>(todayLocalBusinessDate());

  // Historical effective-date check state
  const [lookupDate, setLookupDate] = useState<string>(todayLocalBusinessDate());
  const [lookupResult, setLookupResult] = useState<SalaryStructureHistoryRecord | null | undefined>(
    undefined
  );

  const minorDecimals = getMinorDecimals(activeCurrencyCode);

  const populateFormFromOverview = useCallback((loaded: EmployeeSalaryOverview) => {
    const cur = loaded.currentStructure;
    const today = todayLocalBusinessDate();

    if (!cur) {
      setSalaryType('MONTHLY');
      setBaseAmountPaise(null);
      setAllowancesPaise(toMoneyPaise(0));
      setStandardDeductionsPaise(toMoneyPaise(0));
      setHalfDayPercentText('50');
      setOvertimeRateType('NONE');
      setOvertimeFixedPaise(toMoneyPaise(0));
      setOvertimeMultiplierText('1.5');
      setProrationBasis('CALENDAR_DAYS');
      setStandardWorkMinutesText(String(DEFAULT_STANDARD_WORK_MINUTES_PER_DAY));
      setEffectiveFromDate(
        loaded.latestFinalizedPeriodEndDate && loaded.latestFinalizedPeriodEndDate >= today
          ? shiftBusinessDateByDays(loaded.latestFinalizedPeriodEndDate, 1)
          : today
      );
      return;
    }

    setSalaryType(cur.salaryType);
    setBaseAmountPaise(cur.baseAmountPaise);
    setAllowancesPaise(cur.allowancesPaise);
    setStandardDeductionsPaise(cur.standardDeductionsPaise);
    setHalfDayPercentText(formatBpsAsPercentInput(cur.halfDayRatioBps));
    setOvertimeRateType(cur.overtimeRateType);
    if (cur.overtimeRateType === 'FIXED_HOURLY') {
      setOvertimeFixedPaise(toMoneyPaise(cur.overtimeRateValue));
    } else {
      setOvertimeFixedPaise(toMoneyPaise(0));
    }
    if (cur.overtimeRateType === 'MULTIPLIER') {
      setOvertimeMultiplierText(formatBpsAsMultiplierInput(cur.overtimeRateValue));
    } else {
      setOvertimeMultiplierText('1.5');
    }
    setProrationBasis(cur.prorationBasis);
    setStandardWorkMinutesText(String(cur.standardWorkMinutesPerDay));

    const minAllowedStart =
      loaded.latestFinalizedPeriodEndDate &&
      loaded.latestFinalizedPeriodEndDate > cur.effectiveFromDate
        ? loaded.latestFinalizedPeriodEndDate
        : cur.effectiveFromDate;
    const suggestedNext =
      today > minAllowedStart ? today : shiftBusinessDateByDays(minAllowedStart, 1);
    setEffectiveFromDate(suggestedNext);
  }, []);

  const loadData = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setOverview(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const loaded = await getAppContainer().salaryUseCases.getEmployeeSalaryOverview(employeeId);
      setOverview(loaded);
      populateFormFromOverview(loaded);
      const effectiveOnLookup = await getAppContainer().salaryUseCases.getEffectiveSalaryForDate(
        employeeId,
        lookupDate
      );
      setLookupResult(effectiveOnLookup);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load salary configuration.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, employeeId, lookupDate, populateFormFromOverview]);

  useEffect(() => {
    loadData().catch(() => undefined);
  }, [loadData]);

  const handleSalaryTypeChange = (nextType: SalaryType) => {
    setSalaryType(nextType);
    setProrationBasis(defaultProrationBasisForSalaryType(nextType));
  };

  const handleLookupDateChange = async (nextDate: string) => {
    setLookupDate(nextDate);
    try {
      const match = await getAppContainer().salaryUseCases.getEffectiveSalaryForDate(
        employeeId,
        nextDate
      );
      setLookupResult(match);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to look up effective salary.');
    }
  };

  const validatedInputOrError = useMemo(() => {
    if (baseAmountPaise === null || baseAmountPaise <= 0) {
      return { ok: false as const, error: 'Enter a base salary amount greater than zero.' };
    }

    let halfDayBps = DEFAULT_HALF_DAY_RATIO_BPS;
    if (salaryType !== 'HOURLY') {
      const parsedPct = parsePercentInputToBps(halfDayPercentText);
      if (!parsedPct.ok) {
        return { ok: false as const, error: parsedPct.error };
      }
      halfDayBps = parsedPct.bps;
    }

    let overtimeRateValue = 0;
    if (overtimeRateType === 'FIXED_HOURLY') {
      if (overtimeFixedPaise === null || overtimeFixedPaise <= 0) {
        return {
          ok: false as const,
          error: 'Enter a fixed hourly overtime rate greater than zero.',
        };
      }
      overtimeRateValue = overtimeFixedPaise;
    } else if (overtimeRateType === 'MULTIPLIER') {
      const parsedMult = parseMultiplierInputToBps(overtimeMultiplierText);
      if (!parsedMult.ok) {
        return { ok: false as const, error: parsedMult.error };
      }
      overtimeRateValue = parsedMult.bps;
    }

    const trimmedStdMin = standardWorkMinutesText.trim();
    const standardWorkMinutesPerDay =
      trimmedStdMin.length === 0
        ? DEFAULT_STANDARD_WORK_MINUTES_PER_DAY
        : /^\d+$/.test(trimmedStdMin)
          ? Number(trimmedStdMin)
          : NaN;
    if (
      !Number.isInteger(standardWorkMinutesPerDay) ||
      standardWorkMinutesPerDay < MIN_STANDARD_WORK_MINUTES_PER_DAY ||
      standardWorkMinutesPerDay > MAX_STANDARD_WORK_MINUTES_PER_DAY
    ) {
      return {
        ok: false as const,
        error: `Standard work minutes/day must be a whole number between ${MIN_STANDARD_WORK_MINUTES_PER_DAY} and ${MAX_STANDARD_WORK_MINUTES_PER_DAY}.`,
      };
    }

    return {
      ok: true as const,
      payload: {
        employeeId,
        salaryType,
        baseAmountPaise,
        allowancesPaise: allowancesPaise ?? 0,
        standardDeductionsPaise: standardDeductionsPaise ?? 0,
        halfDayRatioBps: halfDayBps,
        overtimeRateType,
        overtimeRateValue,
        prorationBasis,
        standardWorkMinutesPerDay,
        effectiveFromDate,
      },
    };
  }, [
    employeeId,
    salaryType,
    baseAmountPaise,
    allowancesPaise,
    standardDeductionsPaise,
    halfDayPercentText,
    overtimeRateType,
    overtimeFixedPaise,
    overtimeMultiplierText,
    prorationBasis,
    standardWorkMinutesText,
    effectiveFromDate,
  ]);

  const executeSave = async () => {
    if (!overview || saving) return;
    if (!validatedInputOrError.ok) {
      setErrorMsg(validatedInputOrError.error);
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const result = await getAppContainer().salaryUseCases.upsertSalaryStructure(
        validatedInputOrError.payload
      );
      await loadData();
      setSuccessMsg(
        result.isRevision
          ? `Saved Revision v${result.revision.versionNumber} effective ${formatDisplayIsoDate(result.revision.effectiveFromDate)}. Prior versions and finalized payrolls remain unchanged.`
          : `Saved Initial Salary Configuration (v1) effective ${formatDisplayIsoDate(result.revision.effectiveFromDate)}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save salary structure.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePress = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!validatedInputOrError.ok) {
      setErrorMsg(validatedInputOrError.error);
      return;
    }
    if (overview?.currentStructure) {
      setConfirmRevisionOpen(true);
    } else {
      executeSave().catch(() => undefined);
    }
  };

  const isArchived = overview?.isArchivedBusiness ?? false;
  const isInactiveEmployee = overview?.employee.status === 'INACTIVE';
  const isReadOnly = isArchived || isInactiveEmployee;
  const current = overview?.currentStructure ?? null;
  const minEffectiveDate = useMemo(() => {
    if (!overview) return undefined;
    const candidates: string[] = [];
    if (overview.currentStructure) {
      candidates.push(shiftBusinessDateByDays(overview.currentStructure.effectiveFromDate, 1));
    }
    if (overview.latestFinalizedPeriodEndDate) {
      candidates.push(shiftBusinessDateByDays(overview.latestFinalizedPeriodEndDate, 1));
    }
    if (candidates.length === 0) return undefined;
    return candidates.sort()[candidates.length - 1];
  }, [overview]);

  const nextVersionNumber = (current?.currentVersion ?? 0) + 1;

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
      onLayout={onContainerLayout}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: tokens.colors.surface, borderBottomColor: tokens.colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [
            styles.backBtn,
            {
              minHeight: tokens.minTouchTargetDp,
              backgroundColor: pressed ? tokens.colors.surfacePressed : 'transparent',
              borderRadius: tokens.radius.sm,
            },
          ]}
        >
          <Text style={{ color: tokens.colors.primary, fontSize: 15, fontWeight: '600' }}>
            ← Back
          </Text>
        </Pressable>

        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}>
            Salary Structure
          </Text>
          {overview ? (
            <Text
              numberOfLines={1}
              style={{ color: tokens.colors.textMuted, fontSize: 12 }}
            >
              {overview.employee.fullName} ({overview.employee.employeeCode})
            </Text>
          ) : null}
        </View>

        <View style={{ minWidth: 68, alignItems: 'flex-end' }}>
          {current ? (
            <StatusPill label={`v${current.currentVersion}`} tone="info" />
          ) : (
            <StatusPill label="Unset" tone="neutral" />
          )}
        </View>
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.md }}>
          <LoadingSkeleton variant="detail" count={2} />
        </View>
      ) : !overview ? (
        <View style={{ padding: tokens.spacing.md }}>
          <EmptyState
            iconGlyph="₹"
            title="Salary Workspace Unavailable"
            description={errorMsg ?? 'Select an active business and employee to configure salary.'}
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.md,
            paddingBottom: keyboardOverlapPadding + 28,
          }}
        >
          <ToastBanner
            visible={Boolean(errorMsg)}
            tone="error"
            title="Salary Configuration Error"
            message={errorMsg ?? undefined}
            onDismiss={() => setErrorMsg(null)}
          />
          <ToastBanner
            visible={Boolean(successMsg)}
            tone="success"
            title="Salary Saved Offline"
            message={successMsg ?? undefined}
            onDismiss={() => setSuccessMsg(null)}
          />

          {isArchived ? (
            <ToastBanner
              visible
              tone="warning"
              title="Archived Business (OD-001)"
              message="Archived businesses are strictly read-only. Historical salary revisions remain inspectable."
            />
          ) : isInactiveEmployee ? (
            <ToastBanner
              visible
              tone="warning"
              title="Inactive Employee"
              message="Salary cannot be created or revised while an employee is Inactive. Reactivate them in Employee Profile first."
            />
          ) : null}

          {overview.latestFinalizedPeriodEndDate ? (
            <ToastBanner
              visible
              tone="info"
              title="Finalized Payroll Protection (FR-SALARY-002)"
              message={`Finalized payroll exists through ${formatDisplayIsoDate(overview.latestFinalizedPeriodEndDate)}. Revisions must start after that date and leave finalized snapshots untouched.`}
            />
          ) : null}

          {/* Current Salary Snapshot Card */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                    Current Active Salary
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                    {overview.employee.roleTitle ?? 'Staff Member'} · Joined{' '}
                    {formatDisplayIsoDate(overview.employee.joiningDate)}
                  </Text>
                </View>
                <StatusPill
                  label={getHumanStatusMeta(overview.employee.status).label}
                  tone={getHumanStatusMeta(overview.employee.status).tone}
                />
              </View>

              {current ? (
                <View style={styles.summaryGrid}>
                  <SummaryMetric
                    label="Salary Type"
                    value={`${getSalaryTypeLabel(current.salaryType)} (v${current.currentVersion})`}
                  />
                  <SummaryMetric
                    label="Effective From"
                    value={formatDisplayIsoDate(current.effectiveFromDate)}
                  />
                  <SummaryMetric
                    label="Base Amount"
                    value={formatMinorUnits(current.baseAmountPaise, activeCurrencyCode)}
                    tabular
                  />
                  <SummaryMetric
                    label="Allowances"
                    value={formatMinorUnits(current.allowancesPaise, activeCurrencyCode)}
                    tabular
                  />
                  <SummaryMetric
                    label="Std. Deductions"
                    value={formatMinorUnits(current.standardDeductionsPaise, activeCurrencyCode)}
                    tabular
                  />
                  <SummaryMetric
                    label="Half-Day Ratio"
                    value={`${formatBpsAsPercentInput(current.halfDayRatioBps)}% (${current.halfDayRatioBps} bps)`}
                    tabular
                  />
                  <SummaryMetric
                    label="Overtime Rule"
                    value={formatOvertimeSummary(
                      current.overtimeRateType,
                      current.overtimeRateValue,
                      activeCurrencyCode
                    )}
                  />
                  <SummaryMetric
                    label="Absence Policy (OD-003)"
                    value={getProrationBasisLabel(current.prorationBasis)}
                  />
                  <SummaryMetric
                    label="Work Shift / Day"
                    value={formatStandardWorkMinutesLabel(current.standardWorkMinutesPerDay)}
                    tabular
                  />
                  <SummaryMetric
                    label="Template Provenance"
                    value={
                      current.sourceTemplateName
                        ? `${current.sourceTemplateName} (v${current.sourceTemplateVersion ?? 1})`
                        : 'Custom Salary Configuration'
                    }
                  />
                  {current.appliedAtUtc ? (
                    <SummaryMetric
                      label="Template Applied"
                      value={formatDisplayIsoDate(current.appliedAtUtc.slice(0, 10))}
                    />
                  ) : null}
                </View>
              ) : (
                <EmptyState
                  iconGlyph="₹"
                  title="No Salary Configured Yet"
                  description="Set up the initial effective-dated salary structure below before payroll calculations."
                />
              )}
            </View>
          </ListCard>

          {/* Configure / Revise Salary Form */}
          <ListCard padding="md">
            <View style={{ gap: 12 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                {current
                  ? `Create Salary Revision (v${nextVersionNumber})`
                  : 'Configure Initial Salary (v1)'}
              </Text>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                {current
                  ? 'Saving a revision closes the prior version without overwriting historical rates or finalized payrolls.'
                  : 'Configured in integer minor units (paise) and basis points (bps) strictly offline.'}
              </Text>

              <SelectDropdown
                label="Salary Type"
                value={salaryType}
                options={SALARY_TYPE_OPTIONS}
                onSelect={handleSalaryTypeChange}
                disabled={isReadOnly || saving}
                required
                testID="salary-type-select"
              />

              <CurrencyInput
                label={`Base ${getSalaryTypeLabel(salaryType)} Amount`}
                amountPaise={baseAmountPaise}
                onChangePaise={setBaseAmountPaise}
                currencyCode={activeCurrencyCode}
                minorUnitsDecimals={minorDecimals}
                allowZero={false}
                required
                editable={!isReadOnly && !saving}
                helperText={
                  salaryType === 'MONTHLY'
                    ? 'Full monthly basic pay prorated by calendar days.'
                    : salaryType === 'DAILY'
                      ? 'Per-day wage rate multiplied by paid worked days.'
                      : salaryType === 'HOURLY'
                        ? 'Hourly wage rate for worked hours.'
                        : 'Fixed monthly package; unprorated for absences by default.'
                }
                testID="salary-base-input"
              />

              <CurrencyInput
                label="Monthly / Period Allowances (Optional)"
                amountPaise={allowancesPaise}
                onChangePaise={setAllowancesPaise}
                currencyCode={activeCurrencyCode}
                minorUnitsDecimals={minorDecimals}
                allowZero
                editable={!isReadOnly && !saving}
                testID="salary-allowances-input"
              />

              <CurrencyInput
                label="Standard Recurring Deductions (Optional)"
                amountPaise={standardDeductionsPaise}
                onChangePaise={setStandardDeductionsPaise}
                currencyCode={activeCurrencyCode}
                minorUnitsDecimals={minorDecimals}
                allowZero
                editable={!isReadOnly && !saving}
                testID="salary-deductions-input"
              />

              {salaryType !== 'HOURLY' ? (
                <AppInput
                  label="Half-Day Pay Ratio (%)"
                  value={halfDayPercentText}
                  onChangeText={setHalfDayPercentText}
                  keyboardType="decimal-pad"
                  editable={!isReadOnly && !saving}
                  placeholder="50"
                  helperText="Stored as integer basis points (e.g. 50% = 5000 bps) per OD-011."
                  testID="salary-halfday-input"
                />
              ) : null}

              <AppInput
                label="Standard Work Minutes / Day"
                value={standardWorkMinutesText}
                onChangeText={setStandardWorkMinutesText}
                keyboardType="number-pad"
                editable={!isReadOnly && !saving}
                placeholder={String(DEFAULT_STANDARD_WORK_MINUTES_PER_DAY)}
                helperText="Daily shift minutes (default 480 min = 8h; used for Hourly & Multiplier OT)."
                testID="salary-std-work-minutes-input"
              />

              <SelectDropdown
                label="Overtime Calculation Rule (OD-011)"
                value={overtimeRateType}
                options={OVERTIME_OPTIONS}
                onSelect={setOvertimeRateType}
                disabled={isReadOnly || saving}
                testID="salary-ot-type-select"
              />

              {overtimeRateType === 'FIXED_HOURLY' ? (
                <CurrencyInput
                  label="Overtime Hourly Rate"
                  amountPaise={overtimeFixedPaise}
                  onChangePaise={setOvertimeFixedPaise}
                  currencyCode={activeCurrencyCode}
                  minorUnitsDecimals={minorDecimals}
                  allowZero={false}
                  required
                  editable={!isReadOnly && !saving}
                  helperText="Fixed pay rate added per 60 overtime minutes."
                  testID="salary-ot-fixed-input"
                />
              ) : null}

              {overtimeRateType === 'MULTIPLIER' ? (
                <AppInput
                  label="Overtime Multiplier (e.g. 1.5)"
                  value={overtimeMultiplierText}
                  onChangeText={setOvertimeMultiplierText}
                  keyboardType="decimal-pad"
                  required
                  editable={!isReadOnly && !saving}
                  placeholder="1.5"
                  helperText="Stored as basis points (e.g. 1.5x = 15000 bps)."
                  testID="salary-ot-multiplier-input"
                />
              ) : null}

              {salaryType === 'FIXED' ? (
                <SelectDropdown
                  label="Absence Proration Policy (OD-003)"
                  value={prorationBasis}
                  options={FIXED_PRORATION_OPTIONS}
                  onSelect={setProrationBasis}
                  disabled={isReadOnly || saving}
                  testID="salary-proration-select"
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
                    {getProrationBasisLabel(prorationBasis)}
                  </Text>
                </View>
              )}

              <DatePickerField
                label="Effective From Date"
                valueIsoDate={effectiveFromDate}
                onChangeIsoDate={setEffectiveFromDate}
                minDate={minEffectiveDate}
                disabled={isReadOnly || saving}
                required
                testID="salary-effective-date"
              />

              <AppButton
                title={
                  current
                    ? `Save New Revision (v${nextVersionNumber})`
                    : 'Save Initial Salary Structure'
                }
                loading={saving}
                disabled={isReadOnly}
                onPress={handleSavePress}
                testID="salary-save-btn"
              />
            </View>
          </ListCard>

          {/* Effective-Date Lookup Inspector */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                Check Effective Salary On Date
              </Text>
              <DatePickerField
                label="Payroll / Business Reference Date"
                valueIsoDate={lookupDate}
                onChangeIsoDate={(nextDate) => {
                  handleLookupDateChange(nextDate).catch(() => undefined);
                }}
                testID="salary-lookup-date"
              />
              {lookupResult ? (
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
                  <Text style={{ color: tokens.colors.primary, fontSize: 13, fontWeight: '700' }}>
                    Version v{lookupResult.versionNumber} · {getSalaryTypeLabel(lookupResult.salaryType)}
                  </Text>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: 14,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    Base {formatMinorUnits(lookupResult.baseAmountPaise, activeCurrencyCode)} · Allow{' '}
                    {formatMinorUnits(lookupResult.allowancesPaise, activeCurrencyCode)} · Ded{' '}
                    {formatMinorUnits(lookupResult.standardDeductionsPaise, activeCurrencyCode)}
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                    Window: {formatDisplayIsoDate(lookupResult.effectiveFromDate)} –{' '}
                    {lookupResult.effectiveToDate
                      ? formatDisplayIsoDate(lookupResult.effectiveToDate)
                      : 'Present'}
                  </Text>
                </View>
              ) : (
                <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>
                  No salary structure was active on {formatDisplayIsoDate(lookupDate)}.
                </Text>
              )}
            </View>
          </ListCard>

          {/* Chronological Revision History Timeline */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                Salary Revision History ({overview.history.length})
              </Text>
              {overview.history.length === 0 ? (
                <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>
                  No salary revisions recorded yet.
                </Text>
              ) : (
                overview.history.map((rev) => {
                  const isActiveVersion = rev.effectiveToDate === null;
                  return (
                    <View
                      key={rev.id}
                      style={[
                        styles.historyRow,
                        {
                          backgroundColor: tokens.colors.surfaceElevated,
                          borderColor: isActiveVersion
                            ? tokens.colors.primary
                            : tokens.colors.border,
                          borderRadius: tokens.radius.md,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: 14,
                            fontWeight: '700',
                          }}
                        >
                          v{rev.versionNumber} · {getSalaryTypeLabel(rev.salaryType)}
                        </Text>
                        <StatusPill
                          label={isActiveVersion ? 'Current' : 'Historical'}
                          tone={isActiveVersion ? 'success' : 'neutral'}
                        />
                      </View>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 15,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        Base {formatMinorUnits(rev.baseAmountPaise, activeCurrencyCode)} · Allow{' '}
                        {formatMinorUnits(rev.allowancesPaise, activeCurrencyCode)} · Ded{' '}
                        {formatMinorUnits(rev.standardDeductionsPaise, activeCurrencyCode)}
                      </Text>
                      <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                        Half-Day {formatBpsAsPercentInput(rev.halfDayRatioBps)}% · Shift{' '}
                        {formatStandardWorkMinutesLabel(rev.standardWorkMinutesPerDay)} · OT:{' '}
                        {formatOvertimeSummary(
                          rev.overtimeRateType,
                          rev.overtimeRateValue,
                          activeCurrencyCode
                        )}{' '}
                        · {getOvertimeRuleLabel(rev.overtimeRateType)}
                      </Text>
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                        {getProrationBasisLabel(rev.prorationBasis)} · Effective{' '}
                        {formatDisplayIsoDate(rev.effectiveFromDate)} –{' '}
                        {rev.effectiveToDate
                          ? formatDisplayIsoDate(rev.effectiveToDate)
                          : 'Present'}
                      </Text>
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                        {rev.sourceTemplateName
                          ? `Template Source: ${rev.sourceTemplateName} (v${rev.sourceTemplateVersion ?? 1})${
                              rev.appliedAtUtc
                                ? ` · Applied ${formatDisplayIsoDate(rev.appliedAtUtc.slice(0, 10))}`
                                : ''
                            }`
                          : 'Custom Salary Revision'}
                      </Text>
                    </View>
                  );
                })
              )}
            </View>
          </ListCard>
        </ScrollView>
      )}

      <ConfirmationModal
        visible={confirmRevisionOpen}
        tone="info"
        title={`Save Salary Revision v${nextVersionNumber}?`}
        description={`This creates immutable version v${nextVersionNumber} effective ${formatDisplayIsoDate(effectiveFromDate)} and closes v${current?.currentVersion ?? 1} on ${formatDisplayIsoDate(shiftBusinessDateByDays(parseBusinessDate(effectiveFromDate || todayLocalBusinessDate()), -1))}. Finalized payroll records never change.`}
        confirmLabel={`Save Revision v${nextVersionNumber}`}
        loading={saving}
        onCancel={() => setConfirmRevisionOpen(false)}
        onConfirm={() => {
          setConfirmRevisionOpen(false);
          executeSave().catch(() => undefined);
        }}
      />
    </SafeAreaView>
  );
}

function SummaryMetric({
  label,
  value,
  tabular = false,
}: {
  label: string;
  value: string;
  tabular?: boolean;
}) {
  const { tokens } = useAppTheme();
  return (
    <View style={styles.summaryCell}>
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>{label}</Text>
      <Text
        style={{
          color: tokens.colors.textPrimary,
          fontSize: 13,
          fontWeight: '600',
          fontVariant: tabular ? ['tabular-nums'] : undefined,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: {
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  summaryCell: {
    width: '47%',
    gap: 2,
  },
  policyNotice: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  historyRow: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
});
