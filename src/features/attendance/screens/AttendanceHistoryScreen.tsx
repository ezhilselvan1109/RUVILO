import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  AppButton,
  BottomSheetModal,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  SelectDropdown,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import {
  formatDisplayIsoDate,
  getAttendanceStatusMeta,
  getHumanStatusMeta,
} from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AttendanceHistory'>;

type HistoryStatusFilter = 'ALL' | AttendanceStatus;

const STATUS_FILTERS: ReadonlyArray<{ key: HistoryStatusFilter; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'PRESENT', label: 'Present' },
  { key: 'ABSENT', label: 'Absent' },
  { key: 'HALF_DAY', label: 'Half-Day' },
  { key: 'LEAVE', label: 'Leave' },
  { key: 'HOLIDAY', label: 'Holiday' },
];

export function AttendanceHistoryScreen({ route, navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);

  const [periodMonth, setPeriodMonth] = useState<string>(
    route.params?.periodMonth ?? todayLocalBusinessDate().slice(0, 7)
  );
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    route.params?.employeeId ?? 'ALL'
  );
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>('ALL');

  const [employeeOptions, setEmployeeOptions] = useState<
    Array<{ label: string; value: string; badge?: string }>
  >([{ label: 'All Employees (Active & Past)', value: 'ALL' }]);
  const [entries, setEntries] = useState<AttendanceHistoryEntry[]>([]);
  const [summary, setSummary] = useState<MonthlyAttendanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [inspectEntry, setInspectEntry] = useState<AttendanceHistoryEntry | null>(null);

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

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: tokens.colors.surface, borderBottomColor: tokens.colors.border },
        ]}
      >
        <AppButton title="← Back" variant="ghost" fullWidth={false} onPress={() => navigation.goBack()} />
        <Text style={{ color: tokens.colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
          Attendance History
        </Text>
        <View style={{ width: 64 }} />
      </View>

      <FlatList
        data={loading ? [] : entries}
        keyExtractor={(item) => item.record.id}
        contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.sm, paddingBottom: 36 }}
        ListHeaderComponent={
          <View style={{ gap: tokens.spacing.sm, marginBottom: tokens.spacing.xs }}>
            <ToastBanner
              visible={Boolean(errorMsg)}
              tone="error"
              title="History Error"
              message={errorMsg ?? undefined}
              onDismiss={() => setErrorMsg(null)}
            />

            <ListCard padding="md">
              <View style={{ gap: 10 }}>
                <DatePickerField
                  label="Month"
                  mode="month"
                  valueIsoDate={periodMonth}
                  onChangeIsoDate={setPeriodMonth}
                />
                <SelectDropdown
                  label="Employee Scope"
                  value={selectedEmployeeId}
                  options={employeeOptions}
                  onSelect={setSelectedEmployeeId}
                />
              </View>
            </ListCard>

            {summary ? (
              <ListCard padding="md">
                <View style={{ gap: 8 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                    Monthly Summary · {summary.periodMonth}
                  </Text>
                  <View style={styles.summaryGrid}>
                    <SummaryCell label="Present" value={String(summary.presentCount)} />
                    <SummaryCell label="Absent" value={String(summary.absentCount)} />
                    <SummaryCell label="Half-Day" value={String(summary.halfDayCount)} />
                    <SummaryCell
                      label="Leave (P/U)"
                      value={`${summary.leaveCount} (${summary.paidLeaveCount}P / ${summary.unpaidLeaveCount}U)`}
                    />
                    <SummaryCell label="Holiday" value={String(summary.holidayCount)} />
                    <SummaryCell label="Overtime" value={formattedOtHours} />
                    <SummaryCell label="Marked Days" value={String(summary.markedDays)} />
                    <SummaryCell label="Unmarked Days" value={String(summary.unmarkedDays)} />
                  </View>
                </View>
              </ListCard>
            ) : null}

            <View style={styles.filterWrap}>
              {STATUS_FILTERS.map((f) => {
                const selected = statusFilter === f.key;
                return (
                  <Pressable
                    key={f.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setStatusFilter(f.key)}
                    style={[
                      styles.chip,
                      {
                        minHeight: 40,
                        borderRadius: tokens.radius.pill,
                        borderColor: selected ? tokens.colors.borderFocus : tokens.colors.border,
                        backgroundColor: selected ? tokens.colors.primarySoft : tokens.colors.surface,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: selected ? tokens.colors.primary : tokens.colors.textSecondary,
                        fontSize: 12,
                        fontWeight: selected ? '700' : '600',
                      }}
                    >
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {loading ? <LoadingSkeleton variant="listRow" count={4} /> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? null : (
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
            >
              <View style={styles.entryRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.titleRow}>
                    <Text style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                      {formatDisplayIsoDate(item.record.attendanceDate)}
                    </Text>
                    <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                      · {item.employeeName} ({item.employeeCode})
                    </Text>
                  </View>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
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
          <View style={{ gap: 10 }}>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '700' }}>
              Current Status: {getAttendanceStatusMeta(inspectEntry.record.status).label}{' '}
              ({inspectEntry.record.isPaid ? 'Paid' : 'Unpaid'}) · OT {inspectEntry.record.overtimeMinutes}m
            </Text>
            {inspectEntry.record.notes ? (
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                Notes: {inspectEntry.record.notes}
              </Text>
            ) : null}

            <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '700', marginTop: 6 }}>
              Correction Audit Trail ({inspectEntry.corrections.length})
            </Text>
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
                    },
                  ]}
                >
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 13, fontWeight: '700' }}>
                    {c.previousStatus} → {c.newStatus} ({c.newIsPaid ? 'Paid' : 'Unpaid'}, OT {c.newOvertimeMinutes}m)
                  </Text>
                  <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                    Reason: {c.reason}
                  </Text>
                  {typeof c.adjustmentAmountPaise === 'number' ? (
                    <Text style={{ color: tokens.colors.warning, fontSize: 12, fontWeight: '700' }}>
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
    </SafeAreaView>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  const { tokens } = useAppTheme();
  return (
    <View
      style={[
        styles.summaryCell,
        { backgroundColor: tokens.colors.surfaceElevated, borderColor: tokens.colors.border },
      ]}
    >
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>{label}</Text>
      <Text style={{ color: tokens.colors.textPrimary, fontSize: 13, fontWeight: '700' }}>{value}</Text>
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
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  summaryCell: {
    width: '48%',
    borderWidth: 1,
    borderRadius: 10,
    padding: 8,
    gap: 2,
  },
  filterWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  entryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  auditCard: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 4 },
});
