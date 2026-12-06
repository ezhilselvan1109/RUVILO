import { useCallback, useEffect, useMemo, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { parseBusinessDate, todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  buildValidatedCompensationPayload,
  CompensationFieldsSection,
  formatOvertimeSummary,
  type CompensationFormValues,
} from '@features/salary/components/CompensationFieldsSection';
import {
  DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
  formatBpsAsMultiplierInput,
  formatBpsAsPercentInput,
  formatStandardWorkMinutesLabel,
  getOvertimeRuleLabel,
  getProrationBasisLabel,
  getSalaryTypeLabel,
  shiftBusinessDateByDays,
  type EmployeeSalaryOverview,
  type SalaryStructureHistoryRecord,
} from '@features/salary/domain/salaryPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  CodeBadge,
  ConfirmationModal,
  DatePickerField,
  EmptyState,
  FilterChipGroup,
  GradientHeader,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryStructure'>;
type ComponentFilter = 'ALL' | 'EARNINGS' | 'DEDUCTIONS';

const INITIAL_COMP_VALUES: CompensationFormValues = {
  salaryType: 'MONTHLY',
  baseAmountPaise: null,
  allowancesPaise: toMoneyPaise(0),
  standardDeductionsPaise: toMoneyPaise(0),
  halfDayPercentText: '50',
  overtimeRateType: 'NONE',
  overtimeFixedPaise: toMoneyPaise(0),
  overtimeMultiplierText: '1.5',
  prorationBasis: 'CALENDAR_DAYS',
  standardWorkMinutesText: String(DEFAULT_STANDARD_WORK_MINUTES_PER_DAY),
};

export function SalaryStructureScreen({ route, navigation }: Props) {
  const { employeeId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [overview, setOverview] = useState<EmployeeSalaryOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmRevisionOpen, setConfirmRevisionOpen] = useState(false);
  const [componentFilter, setComponentFilter] = useState<ComponentFilter>('ALL');

  const [compValues, setCompValues] = useState<CompensationFormValues>(INITIAL_COMP_VALUES);
  const [effectiveFromDate, setEffectiveFromDate] = useState<string>(todayLocalBusinessDate());

  // Historical effective-date check state
  const [lookupDate, setLookupDate] = useState<string>(todayLocalBusinessDate());
  const [lookupResult, setLookupResult] = useState<SalaryStructureHistoryRecord | null | undefined>(
    undefined
  );

  useEffect(() => {
    const unsubFocus = navigation.addListener('focus', () => setIsScreenFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setIsScreenFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [navigation]);

  const populateFormFromOverview = useCallback((loaded: EmployeeSalaryOverview) => {
    const cur = loaded.currentStructure;
    const today = todayLocalBusinessDate();

    if (!cur) {
      setCompValues(INITIAL_COMP_VALUES);
      setEffectiveFromDate(
        loaded.latestFinalizedPeriodEndDate && loaded.latestFinalizedPeriodEndDate >= today
          ? shiftBusinessDateByDays(loaded.latestFinalizedPeriodEndDate, 1)
          : today
      );
      return;
    }

    setCompValues({
      salaryType: cur.salaryType,
      baseAmountPaise: cur.baseAmountPaise,
      allowancesPaise: cur.allowancesPaise,
      standardDeductionsPaise: cur.standardDeductionsPaise,
      halfDayPercentText: formatBpsAsPercentInput(cur.halfDayRatioBps),
      overtimeRateType: cur.overtimeRateType,
      overtimeFixedPaise:
        cur.overtimeRateType === 'FIXED_HOURLY'
          ? toMoneyPaise(cur.overtimeRateValue)
          : toMoneyPaise(0),
      overtimeMultiplierText:
        cur.overtimeRateType === 'MULTIPLIER'
          ? formatBpsAsMultiplierInput(cur.overtimeRateValue)
          : '1.5',
      prorationBasis: cur.prorationBasis,
      standardWorkMinutesText: String(cur.standardWorkMinutesPerDay),
    });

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
    const checked = buildValidatedCompensationPayload(compValues);
    if (!checked.ok) {
      return checked;
    }
    return {
      ok: true as const,
      payload: {
        ...checked.payload,
        employeeId,
        effectiveFromDate,
      },
    };
  }, [compValues, employeeId, effectiveFromDate]);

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
  const netPeriodPreviewPaise: MoneyPaise | null = current
    ? toMoneyPaise(
        current.baseAmountPaise + current.allowancesPaise - current.standardDeductionsPaise
      )
    : null;

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar barStyle="light-content" backgroundColor={tokens.colors.primaryGradient[0]} />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        overlapBottom
        title="Salary Structure"
        subtitle={
          overview
            ? `${overview.employee.fullName} (${overview.employee.employeeCode})`
            : 'Manage employee salary components'
        }
        backAccessibilityLabel="Go back"
        onBack={() => navigation.goBack()}
        rightSlot={
          current ? (
            <StatusPill label={`v${current.currentVersion}`} tone="info" />
          ) : (
            <StatusPill label="Unset" tone="neutral" />
          )
        }
      />

      {loading ? (
        <PageSurface overlapHeader safeBottom>
          <LoadingSkeleton variant="detail" count={2} />
        </PageSurface>
      ) : !overview ? (
        <PageSurface scrollable={false} overlapHeader safeBottom>
          <View style={styles.centerWrap}>
            <EmptyState
              title="Salary Workspace Unavailable"
              description={errorMsg ?? 'Select an active business and employee to configure salary.'}
              actionLabel="Go Back"
              onAction={() => navigation.goBack()}
            />
          </View>
        </PageSurface>
      ) : (
        <PageSurface scrollable keyboardAware overlapHeader safeBottom>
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

          {/* Current Salary Snapshot Card with Earnings vs Deductions Component Filter */}
          <ListCard padding="md" testID="salary-current-summary-card">
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Current Active Salary"
                subtitle={`${overview.employee.roleTitle ?? 'Staff Member'} · Joined ${formatDisplayIsoDate(
                  overview.employee.joiningDate
                )}`}
                rightSlot={
                  <StatusPill
                    label={getHumanStatusMeta(overview.employee.status).label}
                    tone={getHumanStatusMeta(overview.employee.status).tone}
                  />
                }
              />

              {current ? (
                <>
                  {/* Tinted Earnings & Deductions Summary Strip */}
                  <View style={styles.kpiRow}>
                    <View
                      style={[
                        styles.kpiTile,
                        {
                          backgroundColor: tokens.colors.successBg,
                          borderColor: tokens.colors.success,
                          borderRadius: tokens.radius.medium,
                        },
                      ]}
                    >
                      <Text style={{ color: tokens.colors.success, fontSize: 11, fontWeight: '600' }}>
                        Base + Allow
                      </Text>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={{
                          color: tokens.colors.success,
                          fontSize: 13,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatMinorUnits(
                          toMoneyPaise(current.baseAmountPaise + current.allowancesPaise),
                          activeCurrencyCode
                        )}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.kpiTile,
                        {
                          backgroundColor: tokens.colors.errorBg,
                          borderColor: tokens.colors.error,
                          borderRadius: tokens.radius.medium,
                        },
                      ]}
                    >
                      <Text style={{ color: tokens.colors.error, fontSize: 11, fontWeight: '600' }}>
                        Deductions
                      </Text>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={{
                          color: tokens.colors.error,
                          fontSize: 13,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatMinorUnits(current.standardDeductionsPaise, activeCurrencyCode)}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.kpiTile,
                        {
                          backgroundColor: tokens.colors.surfaceTint,
                          borderColor: tokens.colors.primary,
                          borderRadius: tokens.radius.medium,
                        },
                      ]}
                    >
                      <Text style={{ color: tokens.colors.primary, fontSize: 11, fontWeight: '600' }}>
                        Net Rate Ref
                      </Text>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={{
                          color: tokens.colors.primary,
                          fontSize: 13,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {netPeriodPreviewPaise !== null
                          ? formatMinorUnits(netPeriodPreviewPaise, activeCurrencyCode)
                          : '—'}
                      </Text>
                    </View>
                  </View>

                  <FilterChipGroup<ComponentFilter>
                    value={componentFilter}
                    onChange={setComponentFilter}
                    testID="salary-component-filters"
                    options={[
                      { label: 'All', value: 'ALL', testID: 'salary-comp-all' },
                      { label: 'Earnings', value: 'EARNINGS', testID: 'salary-comp-earnings' },
                      {
                        label: 'Deductions & Rules',
                        value: 'DEDUCTIONS',
                        testID: 'salary-comp-deductions',
                      },
                    ]}
                  />

                  <View>
                    {componentFilter !== 'DEDUCTIONS' ? (
                      <>
                        <KeyValueRow
                          label="Salary Type"
                          value={`${getSalaryTypeLabel(current.salaryType)} (v${current.currentVersion})`}
                        />
                        <KeyValueRow
                          label="Base Amount"
                          value={formatMinorUnits(current.baseAmountPaise, activeCurrencyCode)}
                          valueTone="success"
                          boldValue
                        />
                        <KeyValueRow
                          label="Allowances"
                          value={formatMinorUnits(current.allowancesPaise, activeCurrencyCode)}
                          valueTone="success"
                        />
                        <KeyValueRow
                          label="Half-Day Ratio"
                          value={`${formatBpsAsPercentInput(current.halfDayRatioBps)}% (${current.halfDayRatioBps} bps)`}
                        />
                        <KeyValueRow
                          label="Overtime Rule"
                          value={formatOvertimeSummary(
                            current.overtimeRateType,
                            current.overtimeRateValue,
                            activeCurrencyCode
                          )}
                          showDivider={componentFilter === 'ALL'}
                        />
                      </>
                    ) : null}

                    {componentFilter !== 'EARNINGS' ? (
                      <>
                        <KeyValueRow
                          label="Standard Deductions"
                          value={formatMinorUnits(current.standardDeductionsPaise, activeCurrencyCode)}
                          valueTone="danger"
                          boldValue
                        />
                        <KeyValueRow
                          label="Absence Policy (OD-003)"
                          value={getProrationBasisLabel(current.prorationBasis)}
                        />
                        <KeyValueRow
                          label="Work Shift / Day"
                          value={formatStandardWorkMinutesLabel(current.standardWorkMinutesPerDay)}
                          showDivider={componentFilter === 'ALL'}
                        />
                      </>
                    ) : null}

                    {componentFilter === 'ALL' ? (
                      <>
                        <KeyValueRow
                          label="Effective From"
                          value={formatDisplayIsoDate(current.effectiveFromDate)}
                        />
                        <KeyValueRow
                          label="Template Provenance"
                          value={
                            current.sourceTemplateName
                              ? `${current.sourceTemplateName} (v${current.sourceTemplateVersion ?? 1})`
                              : 'Custom Salary Configuration'
                          }
                          showDivider={Boolean(current.appliedAtUtc)}
                        />
                        {current.appliedAtUtc ? (
                          <KeyValueRow
                            label="Template Applied"
                            value={formatDisplayIsoDate(current.appliedAtUtc.slice(0, 10))}
                            showDivider={false}
                          />
                        ) : null}
                      </>
                    ) : null}
                  </View>
                </>
              ) : (
                <EmptyState
                  title="No Salary Configured Yet"
                  description="Set up the initial effective-dated salary structure below before payroll calculations."
                />
              )}
            </View>
          </ListCard>

          {/* Configure / Revise Salary Form */}
          <ListCard padding="md" testID="salary-structure-form-card">
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title={
                  current
                    ? `Create Salary Revision (v${nextVersionNumber})`
                    : 'Configure Initial Salary (v1)'
                }
                subtitle={
                  current
                    ? 'Closes prior version without altering historical rates or finalized payrolls'
                    : 'Stored in integer minor units (paise) and basis points (bps) strictly offline'
                }
              />

              <CompensationFieldsSection
                currencyCode={activeCurrencyCode}
                disabled={isReadOnly || saving}
                values={compValues}
                onChange={setCompValues}
                testIdPrefix="salary"
              />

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
                leftIcon="check"
                loading={saving}
                disabled={isReadOnly}
                onPress={handleSavePress}
                testID="salary-save-btn"
              />
            </View>
          </ListCard>

          {/* Effective-Date Lookup Inspector */}
          <ListCard padding="md" testID="salary-lookup-card">
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Check Effective Salary On Date"
                subtitle="Inspect which version applied on any payroll or business date"
              />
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
                      backgroundColor: tokens.colors.surfaceTint,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.medium,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={styles.versionBadgeRow}>
                      <AppIcon name="payroll" size={16} color={tokens.colors.primary} />
                      <Text style={{ color: tokens.colors.primary, fontSize: 13, fontWeight: '700' }}>
                        Version v{lookupResult.versionNumber} · {getSalaryTypeLabel(lookupResult.salaryType)}
                      </Text>
                    </View>
                    <StatusPill
                      label={lookupResult.effectiveToDate ? 'Historical' : 'Current'}
                      tone={lookupResult.effectiveToDate ? 'neutral' : 'success'}
                    />
                  </View>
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
          <ListCard padding="md" testID="salary-history-list-card">
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title={`Salary Revision History (${overview.history.length})`}
                subtitle="Immutable chronological audit log"
              />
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
                          backgroundColor: isActiveVersion
                            ? tokens.colors.surfaceTint
                            : tokens.colors.surfaceElevated,
                          borderColor: isActiveVersion
                            ? tokens.colors.primary
                            : tokens.colors.border,
                          borderRadius: tokens.radius.medium,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={styles.versionBadgeRow}>
                          <CodeBadge code={`v${rev.versionNumber}`} inactive={!isActiveVersion} />
                          <Text
                            style={{
                              color: tokens.colors.textPrimary,
                              fontSize: 14,
                              fontWeight: '700',
                            }}
                          >
                            {getSalaryTypeLabel(rev.salaryType)}
                          </Text>
                        </View>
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
        </PageSurface>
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
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  centerWrap: { flex: 1, justifyContent: 'center' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  versionBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 6,
  },
  kpiTile: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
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
