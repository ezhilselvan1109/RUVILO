import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  PayrollKpiTile,
  resolvePayrollBadge,
} from '@features/payroll/components/PayrollUiHelpers';
import {
  getMonthBoundaries,
  type EmployeePayrollSlipSummary,
  type PayrollPeriodSummary,
} from '@features/payroll/domain/payrollPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  BottomSheetModal,
  DatePickerField,
  EmptyState,
  FilterChipGroup,
  GradientHeader,
  IconButton,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, formatDisplayPeriodMonth } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PayrollPeriods'>;
type PeriodStatusFilter = 'ALL' | 'DRAFT' | 'FINALIZED' | 'PAID' | 'CLOSED_OR_REVERSED';

export function PayrollPeriodsScreen({ navigation, route }: Props) {
  const filterEmployeeId = route.params?.employeeId;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [statusFilter, setStatusFilter] = useState<PeriodStatusFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [periods, setPeriods] = useState<PayrollPeriodSummary[]>([]);
  const [employeeSlips, setEmployeeSlips] = useState<EmployeePayrollSlipSummary[]>([]);
  const [employeeName, setEmployeeName] = useState<string | null>(null);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create period modal state
  const currentMonth = todayLocalBusinessDate().slice(0, 7);
  const defaultBounds = getMonthBoundaries(currentMonth as never);
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [periodMonthText, setPeriodMonthText] = useState(currentMonth);
  const [startDate, setStartDate] = useState<string>(defaultBounds.startDate);
  const [endDate, setEndDate] = useState<string>(defaultBounds.endDate);
  const [periodLabel, setPeriodLabel] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    setStatusFilter('ALL');
    setShowCreateSheet(false);
    setCreateError(null);
  }, [activeOwnerId, activeBusinessId]);

  const loadData = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setPeriods([]);
      setEmployeeSlips([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const [listRes, slips, empDetail] = await Promise.all([
        container.payrollUseCases.listPayrollPeriods(),
        filterEmployeeId
          ? container.payrollUseCases.listEmployeePayrollSlips(filterEmployeeId)
          : Promise.resolve([]),
        filterEmployeeId
          ? container.employeeUseCases.getEmployeeDetail(filterEmployeeId).catch(() => null)
          : Promise.resolve(null),
      ]);
      setPeriods(listRes.items);
      setIsArchivedBusiness(listRes.isArchivedBusiness);
      setEmployeeSlips(slips);
      setEmployeeName(empDetail?.employee.fullName ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load payroll periods.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, filterEmployeeId]);

  useEffect(() => {
    loadData().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadData().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadData, navigation]);

  const handleApplyMonthShortcut = (rawMonth: string) => {
    setPeriodMonthText(rawMonth);
    if (/^\d{4}-\d{2}$/.test(rawMonth.trim())) {
      try {
        const bounds = getMonthBoundaries(rawMonth.trim() as never);
        setStartDate(bounds.startDate);
        setEndDate(bounds.endDate);
        setPeriodLabel(formatDisplayPeriodMonth(rawMonth.trim()));
      } catch {
        // Wait for complete valid YYYY-MM entry
      }
    }
  };

  const openCreateModal = () => {
    setCreateError(null);
    setShowCreateSheet(true);
  };

  const handleCreateDraft = async () => {
    if (creating || isArchivedBusiness) return;
    setCreating(true);
    setCreateError(null);
    setErrorMsg(null);
    try {
      const detail = await getAppContainer().payrollUseCases.createPayrollDraft({
        periodLabel: periodLabel.trim() || undefined,
        periodStartDate: startDate,
        periodEndDate: endDate,
      });
      setShowCreateSheet(false);
      navigation.navigate('PayrollPeriodDetail', { periodId: detail.period.id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create payroll draft.';
      setCreateError(msg);
      setErrorMsg(msg);
    } finally {
      setCreating(false);
    }
  };

  const totals = useMemo(() => {
    let totalNet = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let draftCount = 0;
    let finalizedCount = 0;
    let paidCount = 0;

    for (const p of periods) {
      const st = p.period.status;
      if (st === 'DRAFT' || st === 'CALCULATED') draftCount += 1;
      if (st === 'FINALIZED' || st === 'PARTIALLY_PAID') finalizedCount += 1;
      if (st === 'FULLY_PAID') paidCount += 1;
      if (st !== 'REVERSED' && st !== 'CANCELLED') {
        totalNet += p.totalNetPayablePaise;
        totalPaid += p.totalPaidPaise;
        totalRemaining += p.totalRemainingPayablePaise;
      }
    }
    return {
      totalNet,
      totalPaid,
      totalRemaining,
      draftCount,
      finalizedCount,
      paidCount,
    };
  }, [periods]);

  const filteredPeriods = useMemo(() => {
    if (statusFilter === 'ALL') return periods;
    return periods.filter((item) => {
      const st = item.period.status;
      if (statusFilter === 'DRAFT') return st === 'DRAFT' || st === 'CALCULATED';
      if (statusFilter === 'FINALIZED') return st === 'FINALIZED' || st === 'PARTIALLY_PAID';
      if (statusFilter === 'PAID') return st === 'FULLY_PAID';
      return st === 'CANCELLED' || st === 'REVERSED';
    });
  }, [periods, statusFilter]);

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar
          barStyle="light-content"
          backgroundColor={tokens.colors.primaryGradient[0]}
          translucent={false}
        />
      ) : null}

      <GradientHeader
        title={filterEmployeeId ? 'Employee Payslips & Payroll' : 'Payroll Periods'}
        subtitle={
          employeeName
            ? `${employeeName} · ${activeBusinessName ?? 'Business'}`
            : `${activeBusinessName ?? 'Business'} · Manage payroll runs & payout`
        }
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Go back"
        rightSlot={
          !isArchivedBusiness && !filterEmployeeId ? (
            <IconButton
              icon="plus"
              variant="headerTranslucent"
              size="md"
              accessibilityLabel="New payroll run"
              onPress={openCreateModal}
              testID="open-create-payroll-btn"
            />
          ) : undefined
        }
      />

      <PageSurface scrollable={false} safeBottom>
        {loading ? (
          <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
            <LoadingSkeleton variant="metric" count={2} />
            <LoadingSkeleton variant="listRow" count={4} />
          </View>
        ) : (
          <FlatList
            data={filteredPeriods}
            keyExtractor={(item) => item.period.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: tokens.spacing.md,
              gap: tokens.spacing.mdCompact,
              paddingBottom: tokens.spacing.xl,
            }}
            ListHeaderComponent={
              <View style={{ gap: tokens.spacing.mdCompact }}>
                {isArchivedBusiness ? (
                  <ToastBanner
                    visible
                    tone="warning"
                    title="Archived Business (OD-001)"
                    message="Historical payroll runs and slips are read-only on archived businesses."
                  />
                ) : null}

                {errorMsg ? (
                  <ToastBanner
                    visible
                    tone="error"
                    title="Payroll Notice"
                    message={errorMsg}
                    onDismiss={() => setErrorMsg(null)}
                  />
                ) : null}

                {filterEmployeeId ? (
                  <ListCard padding="md" testID="employee-slips-card">
                    <View style={{ gap: tokens.spacing.sm }}>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: tokens.typography.h3.fontSize,
                          fontWeight: '700',
                        }}
                      >
                        Finalized Payslips ({employeeSlips.length})
                      </Text>
                      {employeeSlips.length === 0 ? (
                        <Text
                          style={{
                            color: tokens.colors.textMuted,
                            fontSize: tokens.typography.bodySmall.fontSize,
                          }}
                        >
                          No finalized payslips exist for this employee yet.
                        </Text>
                      ) : (
                        employeeSlips.map((slip) => {
                          const badge = resolvePayrollBadge(slip.status);
                          return (
                            <Pressable
                              key={slip.payrollItemId}
                              accessibilityRole="button"
                              accessibilityLabel={`View payslip for ${slip.periodLabel}`}
                              testID={`employee-slip-row-${slip.payrollItemId}`}
                              onPress={() =>
                                navigation.navigate('SalarySlip', {
                                  payrollItemId: slip.payrollItemId,
                                })
                              }
                              style={({ pressed }) => [
                                styles.slipCard,
                                {
                                  minHeight: tokens.minTouchTargetDp,
                                  backgroundColor: pressed
                                    ? tokens.colors.surfacePressed
                                    : tokens.colors.surfaceAlt,
                                  borderColor: tokens.colors.border,
                                  borderRadius: tokens.radius.md,
                                },
                              ]}
                            >
                              <View style={styles.rowBetween}>
                                <Text
                                  style={{
                                    color: tokens.colors.textPrimary,
                                    fontSize: tokens.typography.body.fontSize,
                                    fontWeight: '700',
                                  }}
                                >
                                  {slip.periodLabel}
                                </Text>
                                <StatusPill label={badge.label} tone={badge.tone} />
                              </View>
                              <View style={styles.rowBetween}>
                                <Text
                                  style={{
                                    color: tokens.colors.textMuted,
                                    fontSize: tokens.typography.captionSm.fontSize,
                                  }}
                                >
                                  {formatDisplayIsoDate(slip.periodStartDate)} –{' '}
                                  {formatDisplayIsoDate(slip.periodEndDate)}
                                </Text>
                                <Text
                                  style={{
                                    color: tokens.colors.textPrimary,
                                    fontSize: tokens.typography.bodyLg.fontSize,
                                    fontWeight: '700',
                                    fontVariant: ['tabular-nums'],
                                  }}
                                >
                                  Net {formatMinorUnits(slip.netPayablePaise, activeCurrency)}
                                </Text>
                              </View>
                              <Text
                                style={{
                                  color: tokens.colors.primary,
                                  fontSize: tokens.typography.captionSm.fontSize,
                                  fontWeight: '600',
                                }}
                              >
                                Tap to view protected payslip →
                              </Text>
                            </Pressable>
                          );
                        })
                      )}
                    </View>
                  </ListCard>
                ) : null}

                {/* Period KPI Strip */}
                <View style={{ gap: tokens.spacing.sm }} testID="payroll-kpi-strip">
                  <View style={styles.metricRow}>
                    <PayrollKpiTile label="PERIODS" value={String(periods.length)} tone="primary" />
                    <PayrollKpiTile
                      label="TOTAL PAYABLE"
                      value={formatMinorUnits(toMoneyPaise(totals.totalNet), activeCurrency)}
                      tone="info"
                    />
                  </View>
                  <View style={styles.metricRow}>
                    <PayrollKpiTile
                      label="PAID"
                      value={formatMinorUnits(toMoneyPaise(totals.totalPaid), activeCurrency)}
                      tone="success"
                    />
                    <PayrollKpiTile
                      label="REMAINING"
                      value={formatMinorUnits(toMoneyPaise(totals.totalRemaining), activeCurrency)}
                      tone={totals.totalRemaining > 0 ? 'warning' : 'neutral'}
                    />
                  </View>
                </View>

                {!isArchivedBusiness ? (
                  <AppButton
                    title="+ New Payroll Run (Monthly or Custom Range)"
                    variant="primary"
                    onPress={openCreateModal}
                    testID="create-payroll-primary-btn"
                  />
                ) : null}

                <FilterChipGroup<PeriodStatusFilter>
                  scrollable
                  testID="payroll-status-filter-group"
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    {
                      value: 'ALL',
                      label: 'All',
                      count: periods.length,
                      testID: 'payroll-filter-ALL',
                    },
                    {
                      value: 'DRAFT',
                      label: 'Draft',
                      count: totals.draftCount,
                      testID: 'payroll-filter-DRAFT',
                    },
                    {
                      value: 'FINALIZED',
                      label: 'Finalized',
                      count: totals.finalizedCount,
                      testID: 'payroll-filter-FINALIZED',
                    },
                    {
                      value: 'PAID',
                      label: 'Paid',
                      count: totals.paidCount,
                      testID: 'payroll-filter-PAID',
                    },
                    {
                      value: 'CLOSED_OR_REVERSED',
                      label: 'Reversed',
                      testID: 'payroll-filter-REVERSED',
                    },
                  ]}
                />

                <SectionHeader
                  title="Business Payroll Periods"
                  subtitle={`${filteredPeriods.length} shown`}
                />
              </View>
            }
            ListEmptyComponent={
              <EmptyState
                icon="payroll"
                title={
                  periods.length === 0 ? 'No Payroll Runs Yet' : 'No Matching Payroll Periods'
                }
                description={
                  periods.length === 0
                    ? 'Initiate a manual monthly or custom payroll period offline (OD-006). Attendance & open advances stay draft-previewed until you finalize.'
                    : 'Switch status filters to view other draft, finalized, or paid payroll periods.'
                }
                actionLabel={
                  periods.length === 0 && !isArchivedBusiness ? 'Start First Payroll Run' : undefined
                }
                onAction={
                  periods.length === 0 && !isArchivedBusiness ? openCreateModal : undefined
                }
              />
            }
            renderItem={({ item }) => {
              const badge = resolvePayrollBadge(
                item.period.status === 'CANCELLED' && item.reversedItemCount > 0
                  ? 'REVERSED'
                  : item.period.status
              );
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open payroll period ${item.period.periodLabel}`}
                  testID={`payroll-period-card-${item.period.id}`}
                  onPress={() =>
                    navigation.navigate('PayrollPeriodDetail', { periodId: item.period.id })
                  }
                  style={({ pressed }) => ({
                    minHeight: tokens.minTouchTargetDp,
                    opacity: pressed ? 0.92 : 1,
                  })}
                >
                  <ListCard padding="md">
                    <View style={{ gap: tokens.spacing.sm }}>
                      <View style={styles.rowBetween}>
                        <View style={styles.periodTitleWrap}>
                          <View
                            style={[
                              styles.periodIconBox,
                              {
                                backgroundColor: tokens.colors.primarySoft,
                                borderRadius: tokens.radius.small,
                              },
                            ]}
                          >
                            <AppIcon name="calendar" size={18} color={tokens.colors.primary} />
                          </View>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text
                              numberOfLines={1}
                              style={{
                                color: tokens.colors.textPrimary,
                                fontSize: tokens.typography.h3.fontSize,
                                fontWeight: '700',
                              }}
                            >
                              {item.period.periodLabel}
                            </Text>
                            <Text
                              style={{
                                color: tokens.colors.textMuted,
                                fontSize: tokens.typography.captionSm.fontSize,
                              }}
                            >
                              {formatDisplayIsoDate(item.period.periodStartDate)} –{' '}
                              {formatDisplayIsoDate(item.period.periodEndDate)} · {item.itemCount}{' '}
                              staff
                            </Text>
                          </View>
                        </View>
                        <View style={styles.trailWrap}>
                          <StatusPill label={badge.label} tone={badge.tone} />
                          <AppIcon name="chevronRight" size={16} color={tokens.colors.textMuted} />
                        </View>
                      </View>

                      <View
                        style={[
                          styles.summaryBand,
                          {
                            backgroundColor: tokens.colors.surfaceAlt,
                            borderColor: tokens.colors.border,
                            borderRadius: tokens.radius.sm,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              color: tokens.colors.textMuted,
                              fontSize: tokens.typography.overlineXs.fontSize,
                            }}
                          >
                            Net Payable
                          </Text>
                          <Text
                            style={{
                              color: tokens.colors.textPrimary,
                              fontSize: tokens.typography.bodySmall.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatMinorUnits(item.totalNetPayablePaise, activeCurrency)}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              color: tokens.colors.textMuted,
                              fontSize: tokens.typography.overlineXs.fontSize,
                            }}
                          >
                            Paid
                          </Text>
                          <Text
                            style={{
                              color: tokens.colors.success,
                              fontSize: tokens.typography.bodySmall.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatMinorUnits(item.totalPaidPaise, activeCurrency)}
                          </Text>
                        </View>
                        <View style={{ flex: 1, alignItems: 'flex-end' }}>
                          <Text
                            style={{
                              color: tokens.colors.textMuted,
                              fontSize: tokens.typography.overlineXs.fontSize,
                            }}
                          >
                            Remaining
                          </Text>
                          <Text
                            style={{
                              color:
                                item.totalRemainingPayablePaise > 0
                                  ? tokens.colors.warning
                                  : tokens.colors.textSecondary,
                              fontSize: tokens.typography.bodySmall.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatMinorUnits(item.totalRemainingPayablePaise, activeCurrency)}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </ListCard>
                </Pressable>
              );
            }}
          />
        )}
      </PageSurface>

      <BottomSheetModal
        visible={showCreateSheet}
        maxHeightRatio={0.9}
        title="New Payroll Period Draft (OD-006)"
        subtitle="Offline preview from attendance, salary history & open advances"
        onClose={() => {
          if (!creating) setShowCreateSheet(false);
        }}
      >
        <View style={{ gap: 12 }}>
          <ToastBanner
            visible
            tone="info"
            title="Preview Only Until Finalized"
            message="No financial or advance deductions post until you explicitly Finalize this period."
          />

          <AppInput
            label="Quick Month Shortcut (YYYY-MM)"
            value={periodMonthText}
            onChangeText={handleApplyMonthShortcut}
            placeholder="2026-12"
            helperText="Updates Start Date, End Date & Label automatically for that calendar month."
            editable={!creating}
            testID="payroll-month-shortcut-input"
          />

          <DatePickerField
            label="Period Start Date"
            valueIsoDate={startDate}
            onChangeIsoDate={setStartDate}
            disabled={creating}
            required
            testID="payroll-start-date"
          />

          <DatePickerField
            label="Period End Date"
            valueIsoDate={endDate}
            onChangeIsoDate={setEndDate}
            minDate={startDate}
            disabled={creating}
            required
            testID="payroll-end-date"
          />

          <AppInput
            label="Period Label (Optional)"
            value={periodLabel}
            onChangeText={setPeriodLabel}
            placeholder="e.g. Dec 2026 or Weekly Run #1"
            editable={!creating}
            testID="payroll-label-input"
          />

          {createError ? (
            <ToastBanner
              visible
              tone="error"
              title="Cannot Create Payroll Draft"
              message={createError}
              onDismiss={() => setCreateError(null)}
            />
          ) : null}

          <View style={styles.sheetActionRow}>
            <View style={{ flex: 1 }}>
              <AppButton
                title="Cancel"
                variant="secondary"
                disabled={creating}
                onPress={() => setShowCreateSheet(false)}
                testID="cancel-create-payroll-btn"
              />
            </View>
            <View style={{ flex: 1.5 }}>
              <AppButton
                title={creating ? 'Calculating...' : 'Calculate Draft'}
                loading={creating}
                disabled={creating}
                onPress={() => {
                  handleCreateDraft().catch(() => undefined);
                }}
                testID="confirm-create-payroll-btn"
              />
            </View>
          </View>
        </View>
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  metricRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  periodTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  periodIconBox: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trailWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  summaryBand: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  slipCard: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  sheetActionRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 4,
  },
});
