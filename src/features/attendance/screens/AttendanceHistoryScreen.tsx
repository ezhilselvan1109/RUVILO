import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  AttendanceHistoryEntry,
  AttendanceStatus,
  MonthlyAttendanceSummary,
} from '@features/attendance/domain/attendancePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  BottomSheetModal,
  CodeBadge,
  DatePickerField,
  EmptyState,
  FilterChipGroup,
  GradientHeader,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  SelectDropdown,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import {
  formatDisplayIsoDate,
  formatDisplayPeriodMonth,
  getAttendanceStatusMeta,
  getHumanStatusMeta,
} from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AttendanceHistory'>;

type HistoryStatusFilter = 'ALL' | AttendanceStatus;
type HistoryTabMode = 'DETAILS' | 'SUMMARY';

export function AttendanceHistoryScreen({ route, navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [periodMonth, setPeriodMonth] = useState<string>(
    route.params?.periodMonth ?? todayLocalBusinessDate().slice(0, 7)
  );
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    route.params?.employeeId ?? 'ALL'
  );
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>('ALL');
  const [viewTab, setViewTab] = useState<HistoryTabMode>('DETAILS');

  const [employeeOptions, setEmployeeOptions] = useState<
    Array<{ label: string; value: string; badge?: string }>
  >([{ label: 'All Employees (Active & Past)', value: 'ALL' }]);
  const [entries, setEntries] = useState<AttendanceHistoryEntry[]>([]);
  const [summary, setSummary] = useState<MonthlyAttendanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [inspectEntry, setInspectEntry] = useState<AttendanceHistoryEntry | null>(null);

  useEffect(() => {
    const unsubFocus = navigation.addListener('focus', () => setIsScreenFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setIsScreenFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [navigation]);

  useEffect(() => {
    if (!route.params?.employeeId) {
      setSelectedEmployeeId('ALL');
    }
    setStatusFilter('ALL');
  }, [activeOwnerId, activeBusinessId, route.params?.employeeId]);

  const loadHistory = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setEntries([]);
      setSummary(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const allStaff = await container.employeeUseCases.listEmployees({ status: 'ALL' });
      setEmployeeOptions([
        { label: 'All Employees (Active & Past)', value: 'ALL' },
        ...allStaff.map((e) => ({
          label: `${e.fullName} (${e.employeeCode})`,
          value: e.id,
          badge: e.status === 'INACTIVE' ? 'Inactive' : undefined,
        })),
      ]);

      const scopedEmpId = selectedEmployeeId === 'ALL' ? undefined : selectedEmployeeId;
      const daysInMonth = new Date(
        Date.UTC(Number(periodMonth.slice(0, 4)), Number(periodMonth.slice(5, 7)), 0)
      ).getUTCDate();
      const expectedSlots = scopedEmpId
        ? daysInMonth
        : Math.max(allStaff.length, 1) * daysInMonth;

      const res = await container.attendanceUseCases.getMonthlyAttendanceSummary({
        periodMonth,
        employeeId: scopedEmpId,
        status: statusFilter,
        expectedDaySlots: expectedSlots,
      });

      setSummary(res.summary);
      setEntries(res.entries);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load attendance history.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, periodMonth, selectedEmployeeId, statusFilter]);

  useEffect(() => {
    loadHistory().catch(() => undefined);
  }, [loadHistory]);

  const formattedOtHours = useMemo(() => {
    const mins = summary?.totalOvertimeMinutes ?? 0;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return hrs > 0 ? `${hrs}h ${rem}m` : `${rem}m`;
  }, [summary]);

  let formattedMonthLabel = periodMonth;
  try {
    formattedMonthLabel = formatDisplayPeriodMonth(periodMonth);
  } catch {
    formattedMonthLabel = periodMonth;
  }

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar barStyle="light-content" backgroundColor={tokens.colors.primaryGradient[0]} />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        overlapBottom
        title="Attendance History"
        subtitle={`${formattedMonthLabel} · Records & audit logs`}
        backAccessibilityLabel="Go back"
        onBack={() => navigation.goBack()}
      />

      {!activeBusinessId ? (
        <PageSurface scrollable={false} overlapHeader safeBottom>
          <View style={styles.centerWrap}>
            <EmptyState
              title="No Active Business"
              description="Select an active business to inspect historical attendance records."
              actionLabel="Go Back"
              onAction={() => navigation.goBack()}
            />
          </View>
        </PageSurface>
      ) : (
        <PageSurface
          scrollable={false}
          overlapHeader
          safeBottom
          contentContainerStyle={{ padding: 0, gap: 0 }}
        >
          <FlatList
            data={loading || viewTab === 'SUMMARY' ? [] : entries}
            keyExtractor={(item) => item.record.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: tokens.spacing.md,
              gap: tokens.spacing.sm,
              paddingBottom: tokens.spacing.xl,
            }}
            ListHeaderComponent={
              <View style={{ gap: tokens.spacing.sm, marginBottom: tokens.spacing.xs }}>
                <ToastBanner
                  visible={Boolean(errorMsg)}
                  tone="error"
                  title="History Error"
                  message={errorMsg ?? undefined}
                  onDismiss={() => setErrorMsg(null)}
                />

                {/* Month & Employee Scope Controls */}
                <ListCard padding="md" testID="attendance-history-filters-card">
                  <View style={{ gap: tokens.spacing.sm }}>
                    <DatePickerField
                      label="Month"
                      mode="month"
                      valueIsoDate={periodMonth}
                      onChangeIsoDate={setPeriodMonth}
                      testID="history-month-picker"
                    />
                    <SelectDropdown
                      label="Employee Scope"
                      value={selectedEmployeeId}
                      options={employeeOptions}
                      onSelect={setSelectedEmployeeId}
                      testID="history-employee-select"
                    />
                  </View>
                </ListCard>

                {/* Tinted Monthly KPI Overview */}
                {summary ? (
                  <ListCard padding="md" testID="attendance-history-summary-card">
                    <View style={{ gap: tokens.spacing.sm }}>
                      <SectionHeader
                        title={`Monthly Summary · ${formattedMonthLabel}`}
                        subtitle={`Marked ${summary.markedDays} days · Unmarked ${summary.unmarkedDays}`}
                      />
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
                          <Text
                            style={{
                              color: tokens.colors.success,
                              fontSize: tokens.typography.bodyLg.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {summary.presentCount}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: tokens.colors.success,
                              fontSize: tokens.typography.captionSm.fontSize,
                              fontWeight: '600',
                            }}
                          >
                            Present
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
                          <Text
                            style={{
                              color: tokens.colors.error,
                              fontSize: tokens.typography.bodyLg.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {summary.absentCount}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: tokens.colors.error,
                              fontSize: tokens.typography.captionSm.fontSize,
                              fontWeight: '600',
                            }}
                          >
                            Absent
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.kpiTile,
                            {
                              backgroundColor: tokens.colors.warningBg,
                              borderColor: tokens.colors.warning,
                              borderRadius: tokens.radius.medium,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: tokens.colors.warning,
                              fontSize: tokens.typography.bodyLg.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {summary.halfDayCount}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: tokens.colors.warning,
                              fontSize: tokens.typography.captionSm.fontSize,
                              fontWeight: '600',
                            }}
                          >
                            Half-Day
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
                          <Text
                            style={{
                              color: tokens.colors.primary,
                              fontSize: tokens.typography.bodyLg.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {summary.leaveCount}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: tokens.colors.primary,
                              fontSize: tokens.typography.captionSm.fontSize,
                              fontWeight: '600',
                            }}
                          >
                            Leave
                          </Text>
                        </View>
                      </View>

                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.captionSm.fontSize,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        Holiday: {summary.holidayCount} · Leave Breakdown: {summary.paidLeaveCount} Paid / {summary.unpaidLeaveCount} Unpaid · OT: {formattedOtHours}
                      </Text>
                    </View>
                  </ListCard>
                ) : null}

                {/* Details / Summary View Switcher (`RUVILO Attendance Management Screens.png`) */}
                <SegmentedControl<HistoryTabMode>
                  value={viewTab}
                  onChange={setViewTab}
                  testID="history-view-segmented"
                  options={[
                    { label: 'Details', value: 'DETAILS', testID: 'history-tab-details' },
                    { label: 'Summary', value: 'SUMMARY', testID: 'history-tab-summary' },
                  ]}
                />

                {viewTab === 'DETAILS' ? (
                  <>
                    <FilterChipGroup<HistoryStatusFilter>
                      scrollable
                      value={statusFilter}
                      onChange={setStatusFilter}
                      testID="history-status-filters"
                      options={[
                        { label: 'All', value: 'ALL', testID: 'history-filter-all' },
                        { label: 'Present', value: 'PRESENT', testID: 'history-filter-present' },
                        { label: 'Absent', value: 'ABSENT', testID: 'history-filter-absent' },
                        { label: 'Half-Day', value: 'HALF_DAY', testID: 'history-filter-halfday' },
                        { label: 'Leave', value: 'LEAVE', testID: 'history-filter-leave' },
                        { label: 'Holiday', value: 'HOLIDAY', testID: 'history-filter-holiday' },
                      ]}
                    />

                    <SectionHeader
                      title="Historical Records"
                      subtitle={
                        loading
                          ? 'Loading attendance logs...'
                          : `${entries.length} record${entries.length === 1 ? '' : 's'} matching filter`
                      }
                    />

                    {loading ? <LoadingSkeleton variant="listRow" count={4} /> : null}
                  </>
                ) : summary ? (
                  <ListCard padding="md" testID="history-monthly-breakdown-card">
                    <View style={{ gap: tokens.spacing.xs }}>
                      <SectionHeader
                        title="Monthly Breakdown Table"
                        subtitle={`${formattedMonthLabel} · SQLite aggregated counts`}
                      />
                      <KeyValueRow label="Period Month" value={formattedMonthLabel} />
                      <KeyValueRow label="Marked Days" value={String(summary.markedDays)} boldValue />
                      <KeyValueRow label="Unmarked Days" value={String(summary.unmarkedDays)} />
                      <KeyValueRow label="Present" value={String(summary.presentCount)} valueTone="success" />
                      <KeyValueRow label="Absent" value={String(summary.absentCount)} valueTone="danger" />
                      <KeyValueRow label="Half-Day" value={String(summary.halfDayCount)} valueTone="warning" />
                      <KeyValueRow
                        label="Leave (Paid / Unpaid)"
                        value={`${summary.leaveCount} (${summary.paidLeaveCount}P / ${summary.unpaidLeaveCount}U)`}
                      />
                      <KeyValueRow label="Holiday" value={String(summary.holidayCount)} valueTone="info" />
                      <KeyValueRow label="Total Overtime" value={formattedOtHours} showDivider={false} boldValue />
                    </View>
                  </ListCard>
                ) : loading ? (
                  <LoadingSkeleton variant="detail" count={2} />
                ) : null}
              </View>
            }
            ListEmptyComponent={
              loading || viewTab === 'SUMMARY' ? null : (
                <EmptyState
                  title="No Attendance Records Found"
                  description="No saved attendance records match this month, employee, or status filter."
                  actionLabel="Open Daily Attendance Board"
                  onAction={() => navigation.navigate('AttendanceBoard', {})}
                />
              )
            }
            renderItem={({ item }) => {
              const meta = getAttendanceStatusMeta(item.record.status);
              const empStatusMeta = getHumanStatusMeta(item.employeeStatus);
              return (
                <ListCard
                  onPress={() => setInspectEntry(item)}
                  accessibilityLabel={`${item.employeeName} on ${item.record.attendanceDate}, ${meta.label}`}
                  padding="md"
                  testID={`history-entry-${item.record.id}`}
                >
                  <View style={styles.entryRow}>
                    <CodeBadge
                      code={item.employeeCode}
                      inactive={item.employeeStatus === 'INACTIVE'}
                    />
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={styles.titleRow}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: tokens.typography.body.fontSize,
                            fontWeight: '700',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatDisplayIsoDate(item.record.attendanceDate)}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: tokens.colors.textSecondary,
                            fontSize: tokens.typography.bodySmall.fontSize,
                            flexShrink: 1,
                          }}
                        >
                          · {item.employeeName}
                        </Text>
                      </View>
                      <Text
                        style={{
                          color: tokens.colors.textMuted,
                          fontSize: tokens.typography.captionSm.fontSize,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {item.record.status === 'LEAVE' || item.record.status === 'HOLIDAY'
                          ? item.record.isPaid
                            ? 'Paid'
                            : 'Unpaid'
                          : item.record.isPaid
                            ? 'Paid Workday'
                            : 'Unpaid Absence'}
                        {item.record.overtimeMinutes > 0 ? ` · OT ${item.record.overtimeMinutes}m` : ''}
                        {item.corrections.length > 0 ? ` · Corrections: ${item.corrections.length}` : ''}
                      </Text>
                      {item.employeeStatus === 'INACTIVE' ? (
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                          Staff Status: {empStatusMeta.label} (History preserved)
                        </Text>
                      ) : null}
                    </View>
                    <StatusPill label={meta.label} tone={meta.tone} />
                  </View>
                </ListCard>
              );
            }}
          />
        </PageSurface>
      )}

      {/* Attendance Correction Audit & Adjustment Sheet */}
      <BottomSheetModal
        visible={inspectEntry !== null}
        title="Attendance & Audit Details"
        subtitle={
          inspectEntry
            ? `${inspectEntry.employeeName} (${inspectEntry.employeeCode}) · ${formatDisplayIsoDate(
                inspectEntry.record.attendanceDate
              )}`
            : undefined
        }
        onClose={() => setInspectEntry(null)}
      >
        {inspectEntry ? (
          <View style={{ gap: tokens.spacing.sm }}>
            <KeyValueRow
              label="Current Status"
              value={getAttendanceStatusMeta(inspectEntry.record.status).label}
              valueTone={getAttendanceStatusMeta(inspectEntry.record.status).tone}
            />
            <KeyValueRow
              label="Pay Classification"
              value={inspectEntry.record.isPaid ? 'Paid' : 'Unpaid'}
            />
            <KeyValueRow
              label="Overtime"
              value={`${inspectEntry.record.overtimeMinutes}m`}
              showDivider={Boolean(inspectEntry.record.notes)}
            />
            {inspectEntry.record.notes ? (
              <KeyValueRow label="Notes" value={inspectEntry.record.notes} showDivider={false} />
            ) : null}

            <SectionHeader
              title={`Correction Audit Trail (${inspectEntry.corrections.length})`}
              subtitle="Finalized payroll snapshots stay immutable across corrections"
            />
            {inspectEntry.corrections.length === 0 ? (
              <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>
                No post-entry corrections recorded.
              </Text>
            ) : (
              inspectEntry.corrections.map((c) => (
                <View
                  key={c.id}
                  style={[
                    styles.auditCard,
                    {
                      backgroundColor: tokens.colors.surfaceElevated,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.medium,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: 13,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {c.previousStatus} → {c.newStatus} ({c.newIsPaid ? 'Paid' : 'Unpaid'}, OT {c.newOvertimeMinutes}m)
                  </Text>
                  <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                    Reason: {c.reason}
                  </Text>
                  {typeof c.adjustmentAmountPaise === 'number' ? (
                    <Text
                      style={{
                        color: tokens.colors.warning,
                        fontSize: 12,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      Carry-Forward Payroll Adjustment:{' '}
                      {formatMinorUnits(toMoneyPaise(c.adjustmentAmountPaise), activeCurrencyCode)}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </View>
        ) : null}
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  centerWrap: { flex: 1, justifyContent: 'center' },
  kpiRow: {
    flexDirection: 'row',
    gap: 6,
  },
  kpiTile: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 2,
  },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  auditCard: { borderWidth: 1, padding: 10, gap: 4 },
});
