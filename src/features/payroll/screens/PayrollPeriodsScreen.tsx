import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  getMonthBoundaries,
  type EmployeePayrollSlipSummary,
  type PayrollPeriodSummary,
  type PayrollStatus,
} from '@features/payroll/domain/payrollPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  MetricCard,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import {
  formatDisplayIsoDate,
  formatDisplayPeriodMonth,
  getHumanStatusMeta,
  type UiStatusTone,
} from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PayrollPeriods'>;

function resolvePayrollBadge(status: PayrollStatus): { label: string; tone: UiStatusTone } {
  if (status === 'CANCELLED') return { label: 'Cancelled', tone: 'neutral' };
  if (status === 'REVERSED') return { label: 'Reversed', tone: 'danger' };
  return getHumanStatusMeta(status);
}

export function PayrollPeriodsScreen({ navigation, route }: Props) {
  const filterEmployeeId = route.params?.employeeId;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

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
    const unsub = navigation.addListener('focus', () => {
      loadData().catch(() => undefined);
    });
    return unsub;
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

  const handleCreateDraft = async () => {
    if (creating || isArchivedBusiness) return;
    setCreating(true);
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create payroll draft.');
    } finally {
      setCreating(false);
    }
  };

  const totalRemainingAllPaise = periods.reduce(
    (sum, p) =>
      sum +
      (p.period.status === 'REVERSED' || p.period.status === 'CANCELLED'
        ? 0
        : p.totalRemainingPayablePaise),
    0
  );

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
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
          <Text
            style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}
            numberOfLines={1}
          >
            {filterEmployeeId ? 'Employee Payslips & Payroll' : 'Payroll Runs'}
          </Text>
          {activeBusinessName ? (
            <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }} numberOfLines={1}>
              {employeeName ? `${employeeName} · ${activeBusinessName}` : activeBusinessName}
            </Text>
          ) : null}
        </View>

        <View style={{ minWidth: 64, alignItems: 'flex-end' }}>
          {!isArchivedBusiness && !filterEmployeeId ? (
            <AppButton
              title="+ Run"
              size="md"
              fullWidth={false}
              onPress={() => setShowCreateSheet(true)}
              testID="open-create-payroll-btn"
            />
          ) : null}
        </View>
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
          <LoadingSkeleton variant="metric" count={2} />
          <LoadingSkeleton variant="listRow" count={4} />
        </View>
      ) : (
        <FlatList
          data={periods}
          keyExtractor={(item) => item.period.id}
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.md,
            paddingBottom: tokens.spacing.xl,
          }}
          ListHeaderComponent={
            <View style={{ gap: tokens.spacing.md }}>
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
                <ListCard padding="md">
                  <View style={{ gap: 10 }}>
                    <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                      Finalized Payslips ({employeeSlips.length})
                    </Text>
                    {employeeSlips.length === 0 ? (
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>
                        No finalized payslips exist for this employee yet.
                      </Text>
                    ) : (
                      employeeSlips.map((slip) => {
                        const badge = resolvePayrollBadge(slip.status);
                        return (
                          <Pressable
                            key={slip.payrollItemId}
                            accessibilityRole="button"
                            onPress={() =>
                              navigation.navigate('SalarySlip', {
                                payrollItemId: slip.payrollItemId,
                              })
                            }
                            style={({ pressed }) => [
                              styles.slipCard,
                              {
                                backgroundColor: pressed
                                  ? tokens.colors.surfacePressed
                                  : tokens.colors.surfaceElevated,
                                borderColor: tokens.colors.border,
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
                                {slip.periodLabel}
                              </Text>
                              <StatusPill label={badge.label} tone={badge.tone} />
                            </View>
                            <View style={styles.rowBetween}>
                              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                                {formatDisplayIsoDate(slip.periodStartDate)} –{' '}
                                {formatDisplayIsoDate(slip.periodEndDate)}
                              </Text>
                              <Text
                                style={{
                                  color: tokens.colors.textPrimary,
                                  fontSize: 15,
                                  fontWeight: '700',
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                Net {formatMinorUnits(slip.netPayablePaise, activeCurrency)}
                              </Text>
                            </View>
                            <Text style={{ color: tokens.colors.primary, fontSize: 12, fontWeight: '600' }}>
                              Tap to view protected payslip →
                            </Text>
                          </Pressable>
                        );
                      })
                    )}
                  </View>
                </ListCard>
              ) : null}

              <View style={styles.metricRow}>
                <View style={{ flex: 1 }}>
                  <MetricCard
                    compact
                    title="Payroll Periods"
                    formattedAmount={String(periods.length)}
                    subtitle="Draft & Finalized runs"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <MetricCard
                    compact
                    title="Unpaid Payable"
                    formattedAmount={formatMinorUnits(
                      toMoneyPaise(totalRemainingAllPaise),
                      activeCurrency
                    )}
                    subtitle="Pending salary settlement"
                    accentColor={
                      totalRemainingAllPaise > 0 ? tokens.colors.warning : tokens.colors.success
                    }
                  />
                </View>
              </View>

              {!isArchivedBusiness ? (
                <AppButton
                  title="+ New Payroll Run (Monthly or Custom Range)"
                  variant="primary"
                  onPress={() => setShowCreateSheet(true)}
                  testID="create-payroll-primary-btn"
                />
              ) : null}

              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, fontWeight: '700' }}>
                Business Payroll Periods
              </Text>
            </View>
          }
          ListEmptyComponent={
            <EmptyState
              iconGlyph="₹"
              title="No Payroll Runs Yet"
              description="Initiate a manual monthly or custom payroll period offline (`OD-006`). Attendance & open advances stay draft-previewed until you finalize."
              actionLabel={!isArchivedBusiness ? 'Start First Payroll Run' : undefined}
              onAction={!isArchivedBusiness ? () => setShowCreateSheet(true) : undefined}
            />
          }
          renderItem={({ item }) => {
            const badge = resolvePayrollBadge(
              item.period.status === 'CANCELLED' && item.reversedItemCount > 0
                ? 'REVERSED'
                : item.period.status
            );
            return (
              <ListCard padding="md">
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    navigation.navigate('PayrollPeriodDetail', { periodId: item.period.id })
                  }
                  style={{ gap: 8 }}
                >
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 16,
                          fontWeight: '700',
                        }}
                      >
                        {item.period.periodLabel}
                      </Text>
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                        {formatDisplayIsoDate(item.period.periodStartDate)} –{' '}
                        {formatDisplayIsoDate(item.period.periodEndDate)} · {item.itemCount} staff
                      </Text>
                    </View>
                    <StatusPill label={badge.label} tone={badge.tone} />
                  </View>

                  <View style={styles.summaryRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                        Net Payable
                      </Text>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 14,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatMinorUnits(item.totalNetPayablePaise, activeCurrency)}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>Paid</Text>
                      <Text
                        style={{
                          color: tokens.colors.success,
                          fontSize: 14,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatMinorUnits(item.totalPaidPaise, activeCurrency)}
                      </Text>
                    </View>
                    <View style={{ flex: 1, alignItems: 'flex-end' }}>
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                        Remaining
                      </Text>
                      <Text
                        style={{
                          color:
                            item.totalRemainingPayablePaise > 0
                              ? tokens.colors.warning
                              : tokens.colors.textSecondary,
                          fontSize: 14,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatMinorUnits(item.totalRemainingPayablePaise, activeCurrency)}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              </ListCard>
            );
          }}
        />
      )}

      <BottomSheetModal
        visible={showCreateSheet}
        title="New Payroll Period Draft (OD-006)"
        onClose={() => {
          if (!creating) setShowCreateSheet(false);
        }}
      >
        <View style={{ gap: 12 }}>
          <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            Calculations run strictly offline from attendance, salary history, pending adjustments,
            and open advances. No financial or advance deduction posts until you Finalize.
          </Text>

          <AppInput
            label="Quick Month Shortcut (YYYY-MM)"
            value={periodMonthText}
            onChangeText={handleApplyMonthShortcut}
            placeholder="2026-12"
            helperText="Updates Start Date, End Date & Label automatically for that calendar month."
            testID="payroll-month-shortcut-input"
          />

          <DatePickerField
            label="Period Start Date"
            valueIsoDate={startDate}
            onChangeIsoDate={setStartDate}
            required
            testID="payroll-start-date"
          />

          <DatePickerField
            label="Period End Date"
            valueIsoDate={endDate}
            onChangeIsoDate={setEndDate}
            minDate={startDate}
            required
            testID="payroll-end-date"
          />

          <AppInput
            label="Period Label (Optional)"
            value={periodLabel}
            onChangeText={setPeriodLabel}
            placeholder="e.g. Dec 2026 or Weekly Run #1"
            testID="payroll-label-input"
          />

          <AppButton
            title={creating ? 'Calculating Payroll...' : 'Calculate Draft Payroll'}
            loading={creating}
            onPress={() => {
              handleCreateDraft().catch(() => undefined);
            }}
            testID="confirm-create-payroll-btn"
          />
        </View>
      </BottomSheetModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  backBtn: {
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  metricRow: {
    flexDirection: 'row',
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slipCard: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
});
