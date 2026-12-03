import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  AttendanceBoardItem,
  AttendanceStatus,
  DailyAttendanceSummary,
} from '@features/attendance/domain/attendancePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  AttendanceRow,
  BottomSheetModal,
  ConfirmationModal,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AttendanceBoard'>;

type BoardFilter = 'ALL' | 'UNMARKED' | 'MARKED';

const BOARD_FILTERS: ReadonlyArray<{ key: BoardFilter; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'UNMARKED', label: 'Unmarked' },
  { key: 'MARKED', label: 'Marked' },
];

export function AttendanceBoardScreen({ route, navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);

  const [selectedDate, setSelectedDate] = useState<string>(
    route.params?.initialDate ?? todayLocalBusinessDate()
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [boardFilter, setBoardFilter] = useState<BoardFilter>('ALL');

  const [items, setItems] = useState<AttendanceBoardItem[]>([]);
  const [summary, setSummary] = useState<DailyAttendanceSummary>({
    totalEmployees: 0,
    markedCount: 0,
    unmarkedCount: 0,
    presentCount: 0,
    absentCount: 0,
    halfDayCount: 0,
    leaveCount: 0,
    paidLeaveCount: 0,
    unpaidLeaveCount: 0,
    holidayCount: 0,
    totalOvertimeMinutes: 0,
  });
  const [finalizedPeriods, setFinalizedPeriods] = useState<string[]>([]);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Explicit Paid vs Unpaid Leave sheet (`OD-012`)
  const [leavePromptItem, setLeavePromptItem] = useState<AttendanceBoardItem | null>(null);

  // Overtime & Notes editor modal
  const [otModalItem, setOtModalItem] = useState<AttendanceBoardItem | null>(null);
  const [otMinutesText, setOtMinutesText] = useState('0');
  const [otNotesText, setOtNotesText] = useState('');

  // Mandatory reason modal for finalized-period edits (`OD-002`)
  const [reasonModalAction, setReasonModalAction] = useState<{
    title: string;
    subtitle: string;
    onSubmitReason: (reason: string) => Promise<void>;
  } | null>(null);
  const [correctionReasonText, setCorrectionReasonText] = useState('');

  // Bulk overwrite confirmation modal
  const [confirmBulkAllPresent, setConfirmBulkAllPresent] = useState(false);

  // Reset search/filter cleanly whenever tenant switches (`FR-OWNER-004`/`FR-BUSINESS-003`)
  useEffect(() => {
    setSearchQuery('');
    setBoardFilter('ALL');
  }, [activeOwnerId, activeBusinessId]);

  const loadBoard = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setItems([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getAppContainer().attendanceUseCases.getDailyBoard({
        attendanceDate: selectedDate,
        searchQuery,
      });
      setItems(res.items);
      setSummary(res.summary);
      setFinalizedPeriods(res.finalizedPeriodLabels);
      setIsArchivedBusiness(res.isArchivedBusiness);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load attendance board.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, selectedDate, searchQuery]);

  useEffect(() => {
    loadBoard().catch(() => undefined);
  }, [loadBoard]);

  const filteredItems = useMemo(() => {
    if (boardFilter === 'UNMARKED') return items.filter((i) => i.record === null);
    if (boardFilter === 'MARKED') return items.filter((i) => i.record !== null);
    return items;
  }, [items, boardFilter]);

  const commitEmployeeAttendance = useCallback(
    async (params: {
      item: AttendanceBoardItem;
      status: AttendanceStatus;
      isPaid?: boolean;
      overtimeMinutes?: number;
      notes?: string | null;
      reason?: string | null;
    }) => {
      if (saving || isArchivedBusiness) return;
      const { item, status, isPaid, overtimeMinutes, notes, reason } = params;
      const existing = item.record;

      // Require explicit correction reason when finalized payroll covers this date (`OD-002`)
      if (item.finalizedPayrollItemId && !(reason && reason.trim().length > 0)) {
        setCorrectionReasonText('');
        setReasonModalAction({
          title: `Finalized Payroll Edit (${item.employeeCode})`,
          subtitle: `${selectedDate} belongs to a finalized payroll period. Enter a correction reason to log audit history and carry-forward adjustment.`,
          onSubmitReason: async (enteredReason) => {
            await commitEmployeeAttendance({ ...params, reason: enteredReason });
          },
        });
        return;
      }

      setSaving(true);
      setErrorMsg(null);
      setSuccessMsg(null);
      try {
        const useCases = getAppContainer().attendanceUseCases;
        if (!existing) {
          await useCases.markSingleAttendance({
            employeeId: item.employeeId,
            attendanceDate: selectedDate,
            status,
            isPaid,
            overtimeMinutes: overtimeMinutes ?? 0,
            notes: notes ?? null,
            reason: reason ?? null,
          });
          setSuccessMsg(`Marked ${item.employeeName} (${status.replace('_', ' ')}).`);
        } else {
          const res = await useCases.correctAttendanceWithAudit({
            employeeId: item.employeeId,
            attendanceDate: selectedDate,
            status,
            isPaid,
            overtimeMinutes: overtimeMinutes ?? existing.overtimeMinutes,
            notes: notes !== undefined ? notes : existing.notes,
            reason: reason ?? 'Owner attendance update',
          });
          setSuccessMsg(
            res.adjustmentPaise !== null
              ? `Corrected ${item.employeeName}. Audit log + carry-forward payroll adjustment recorded (finalized payroll unchanged).`
              : `Updated attendance for ${item.employeeName} with audit log.`
          );
        }
        await loadBoard();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to save attendance.');
      } finally {
        setSaving(false);
      }
    },
    [saving, isArchivedBusiness, selectedDate, loadBoard]
  );

  const handleSelectStatus = (item: AttendanceBoardItem, nextStatus: AttendanceStatus) => {
    if (isArchivedBusiness || saving) return;

    // OD-012: Leave must be explicitly classified Paid or Unpaid — never assume!
    if (nextStatus === 'LEAVE') {
      setLeavePromptItem(item);
      return;
    }

    // OD-012: Holiday defaults to Paid unless user later toggles it
    const isPaid = nextStatus === 'HOLIDAY' ? true : undefined;
    commitEmployeeAttendance({
      item,
      status: nextStatus,
      isPaid,
      overtimeMinutes: item.record?.overtimeMinutes ?? 0,
      notes: item.record?.notes ?? null,
    }).catch(() => undefined);
  };

  const handleTogglePaid = (item: AttendanceBoardItem, paid: boolean) => {
    if (!item.record || isArchivedBusiness || saving) return;
    if (item.record.status !== 'LEAVE' && item.record.status !== 'HOLIDAY') return;
    commitEmployeeAttendance({
      item,
      status: item.record.status,
      isPaid: paid,
      overtimeMinutes: item.record.overtimeMinutes,
      notes: item.record.notes,
    }).catch(() => undefined);
  };

  const handleOpenOvertime = (item: AttendanceBoardItem) => {
    if (!item.record) {
      setErrorMsg(`Select an attendance status for ${item.employeeName} before setting overtime.`);
      return;
    }
    setOtModalItem(item);
    setOtMinutesText(String(item.record.overtimeMinutes));
    setOtNotesText(item.record.notes ?? '');
  };

  const handleSaveOvertime = async () => {
    if (!otModalItem?.record) return;
    const mins = Number(otMinutesText.trim() || '0');
    if (!Number.isInteger(mins) || mins < 0 || mins > 1440) {
      setErrorMsg('Overtime minutes must be a whole number from 0 to 1440.');
      return;
    }
    const targetItem = otModalItem;
    setOtModalItem(null);
    await commitEmployeeAttendance({
      item: targetItem,
      status: targetItem.record!.status,
      isPaid: targetItem.record!.isPaid,
      overtimeMinutes: mins,
      notes: otNotesText.trim() || null,
    });
  };

  const executeBulkPresent = async (onlyUnmarked: boolean, reason?: string) => {
    if (saving || isArchivedBusiness) return;
    const eligible = items.filter((it) => {
      if (it.employeeStatus !== 'ACTIVE') return false;
      if (selectedDate < it.joiningDate) return false;
      if (onlyUnmarked && it.record !== null) return false;
      return true;
    });
    if (eligible.length === 0) {
      setSuccessMsg('No eligible active employees to mark for this date.');
      return;
    }

    const needsReason = eligible.some((e) => e.finalizedPayrollItemId !== null);
    if (needsReason && !reason?.trim()) {
      setCorrectionReasonText('');
      setReasonModalAction({
        title: 'Finalized Payroll Bulk Update',
        subtitle: `This date overlaps a finalized payroll period (${finalizedPeriods.join(', ')}). Enter an audit reason for batch updates.`,
        onSubmitReason: async (enteredReason) => {
          await executeBulkPresent(onlyUnmarked, enteredReason);
        },
      });
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await getAppContainer().attendanceUseCases.bulkMarkAttendance({
        attendanceDate: selectedDate,
        entries: eligible.map((it) => ({
          employeeId: it.employeeId,
          status: 'PRESENT',
          isPaid: true,
          overtimeMinutes: it.record?.overtimeMinutes ?? 0,
          notes: it.record?.notes ?? null,
          reason: reason ?? 'Bulk marked Present',
        })),
      });
      setSuccessMsg(
        `Bulk save complete: ${res.createdCount} marked, ${res.updatedCount} corrected${
          res.adjustmentsCreated > 0 ? `, ${res.adjustmentsCreated} payroll adjustments logged` : ''
        }.`
      );
      await loadBoard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk attendance save failed.');
    } finally {
      setSaving(false);
    }
  };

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
          Daily Attendance
        </Text>
        <AppButton
          title="History"
          variant="ghost"
          fullWidth={false}
          onPress={() =>
            navigation.navigate('AttendanceHistory', {
              periodMonth: selectedDate.slice(0, 7),
            })
          }
        />
      </View>

      {!activeBusinessId ? (
        <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
          <EmptyState
            title="No Active Business"
            description="Select an active business before managing daily attendance."
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (
        <FlatList
          data={loading ? [] : filteredItems}
          keyExtractor={(item) => item.employeeId}
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.sm,
            paddingBottom: 36,
          }}
          initialNumToRender={14}
          maxToRenderPerBatch={20}
          windowSize={9}
          ListHeaderComponent={
            <View style={{ gap: tokens.spacing.sm, marginBottom: tokens.spacing.xs }}>
              <ToastBanner
                visible={Boolean(errorMsg)}
                tone="error"
                title="Attendance Error"
                message={errorMsg ?? undefined}
                onDismiss={() => setErrorMsg(null)}
              />
              <ToastBanner
                visible={Boolean(successMsg)}
                tone="success"
                title="Saved Offline"
                message={successMsg ?? undefined}
                durationMs={3500}
                onDismiss={() => setSuccessMsg(null)}
              />

              {isArchivedBusiness ? (
                <ToastBanner
                  visible
                  tone="warning"
                  title="Archived Business (Read-Only)"
                  message="Archived businesses permit inspecting past attendance only (OD-001)."
                />
              ) : null}

              {finalizedPeriods.length > 0 ? (
                <ToastBanner
                  visible
                  tone="warning"
                  title={`Finalized Payroll Period (${finalizedPeriods.join(', ')})`}
                  message="Finalized payroll snapshots stay immutable. Any edits on this date record audit history and carry-forward adjustments (OD-002)."
                />
              ) : null}

              <ListCard padding="md">
                <View style={{ gap: 10 }}>
                  <DatePickerField
                    label={`Attendance Date · ${activeBusinessName ?? 'Business'}`}
                    valueIsoDate={selectedDate}
                    onChangeIsoDate={(nextDate) => {
                      setSuccessMsg(null);
                      setErrorMsg(null);
                      setSelectedDate(nextDate);
                    }}
                  />

                  <View style={styles.summaryStrip}>
                    <Text style={{ color: tokens.colors.textPrimary, fontSize: 13, fontWeight: '700' }}>
                      Marked {summary.markedCount} / {summary.totalEmployees} · Unmarked {summary.unmarkedCount}
                    </Text>
                    <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                      P {summary.presentCount} · A {summary.absentCount} · H {summary.halfDayCount} · L {summary.leaveCount} ({summary.paidLeaveCount}P/{summary.unpaidLeaveCount}U) · Hol {summary.holidayCount} · OT {summary.totalOvertimeMinutes}m
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <AppButton
                        title="Mark Unmarked Present"
                        variant="primary"
                        size="md"
                        loading={saving}
                        disabled={isArchivedBusiness || summary.unmarkedCount === 0}
                        onPress={() => executeBulkPresent(true).catch(() => undefined)}
                        testID="bulk-mark-unmarked-btn"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AppButton
                        title="All Present"
                        variant="secondary"
                        size="md"
                        disabled={isArchivedBusiness || saving || items.length === 0}
                        onPress={() => setConfirmBulkAllPresent(true)}
                        testID="bulk-mark-all-btn"
                      />
                    </View>
                  </View>
                </View>
              </ListCard>

              <AppInput
                label="Search Team on Board"
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search by name or employee code"
              />

              <View style={styles.filterRow}>
                {BOARD_FILTERS.map((f) => {
                  const selected = boardFilter === f.key;
                  const count =
                    f.key === 'ALL'
                      ? summary.totalEmployees
                      : f.key === 'UNMARKED'
                        ? summary.unmarkedCount
                        : summary.markedCount;
                  return (
                    <Pressable
                      key={f.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Board filter ${f.label} (${count})`}
                      onPress={() => setBoardFilter(f.key)}
                      style={[
                        styles.filterChip,
                        {
                          minHeight: tokens.minTouchTargetDp,
                          borderRadius: tokens.radius.md,
                          borderColor: selected ? tokens.colors.borderFocus : tokens.colors.border,
                          backgroundColor: selected ? tokens.colors.primarySoft : tokens.colors.surface,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: selected ? tokens.colors.primary : tokens.colors.textSecondary,
                          fontSize: 13,
                          fontWeight: selected ? '700' : '600',
                        }}
                      >
                        {f.label} ({count})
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
                title={
                  items.length === 0
                    ? 'No Active Staff on Attendance Roster'
                    : 'No Matching Attendance Rows'
                }
                description={
                  items.length === 0
                    ? 'Register active employees in Team Directory first to record daily attendance.'
                    : 'Adjust your search text or Marked/Unmarked filter.'
                }
                actionLabel={items.length === 0 ? 'Go Back to Team' : 'Show All Rows'}
                onAction={() => {
                  if (items.length === 0) navigation.goBack();
                  else {
                    setSearchQuery('');
                    setBoardFilter('ALL');
                  }
                }}
              />
            )
          }
          renderItem={({ item }) => (
            <AttendanceRow
              employeeName={item.employeeName}
              employeeCode={
                item.correctionCount > 0
                  ? `${item.employeeCode} · Edited ${item.correctionCount}x`
                  : item.employeeCode
              }
              status={item.record?.status ?? null}
              isPaid={item.record?.isPaid ?? false}
              overtimeMinutes={item.record?.overtimeMinutes ?? 0}
              isLockedPeriod={item.finalizedPayrollItemId !== null}
              onSelectStatus={(nextStatus) => handleSelectStatus(item, nextStatus)}
              onTogglePaidLeave={(paid) => handleTogglePaid(item, paid)}
              onEditOvertime={() => handleOpenOvertime(item)}
              testID={`attendance-row-${item.employeeCode}`}
            />
          )}
        />
      )}

      {/* Explicit Leave Paid vs Unpaid Classification Sheet (`OD-012` Option A) */}
      <BottomSheetModal
        visible={leavePromptItem !== null}
        title="Classify Leave (OD-012)"
        subtitle={
          leavePromptItem
            ? `Specify whether ${leavePromptItem.employeeName}'s leave on ${selectedDate} is Paid or Unpaid.`
            : undefined
        }
        onClose={() => setLeavePromptItem(null)}
      >
        <View style={{ gap: 12 }}>
          <AppButton
            title="Paid Leave (Full Pay)"
            variant="primary"
            onPress={() => {
              const target = leavePromptItem;
              setLeavePromptItem(null);
              if (target) {
                commitEmployeeAttendance({
                  item: target,
                  status: 'LEAVE',
                  isPaid: true,
                  overtimeMinutes: target.record?.overtimeMinutes ?? 0,
                  notes: target.record?.notes ?? null,
                }).catch(() => undefined);
              }
            }}
          />
          <AppButton
            title="Unpaid Leave (Deductible)"
            variant="secondary"
            onPress={() => {
              const target = leavePromptItem;
              setLeavePromptItem(null);
              if (target) {
                commitEmployeeAttendance({
                  item: target,
                  status: 'LEAVE',
                  isPaid: false,
                  overtimeMinutes: target.record?.overtimeMinutes ?? 0,
                  notes: target.record?.notes ?? null,
                }).catch(() => undefined);
              }
            }}
          />
        </View>
      </BottomSheetModal>

      {/* Overtime Minutes & Notes Sheet */}
      <BottomSheetModal
        visible={otModalItem !== null}
        title={`Overtime & Notes · ${otModalItem?.employeeCode ?? ''}`}
        subtitle={otModalItem ? `${otModalItem.employeeName} · ${selectedDate}` : undefined}
        onClose={() => setOtModalItem(null)}
      >
        <View style={{ gap: 12 }}>
          <AppInput
            label="Overtime Minutes"
            value={otMinutesText}
            onChangeText={setOtMinutesText}
            keyboardType="number-pad"
            placeholder="0"
          />
          <AppInput
            label="Attendance Notes (Optional)"
            value={otNotesText}
            onChangeText={setOtNotesText}
            placeholder="Shift remark or reason"
            multiline
          />
          <AppButton
            title="Save Overtime & Notes"
            loading={saving}
            onPress={() => handleSaveOvertime().catch(() => undefined)}
          />
        </View>
      </BottomSheetModal>

      {/* Mandatory Correction Reason Modal for Finalized Payroll Periods (`OD-002`) */}
      <BottomSheetModal
        visible={reasonModalAction !== null}
        title={reasonModalAction?.title ?? 'Correction Reason Required'}
        subtitle={reasonModalAction?.subtitle}
        onClose={() => setReasonModalAction(null)}
      >
        <View style={{ gap: 12 }}>
          <AppInput
            label="Correction Reason"
            value={correctionReasonText}
            onChangeText={setCorrectionReasonText}
            placeholder="e.g. Biometric log mismatch verified by supervisor"
            required
          />
          <AppButton
            title="Apply Correction & Log Adjustment"
            loading={saving}
            onPress={() => {
              const reason = correctionReasonText.trim();
              if (!reason) {
                setErrorMsg('Please enter a non-empty reason for finalized payroll corrections.');
                return;
              }
              const action = reasonModalAction;
              setReasonModalAction(null);
              action?.onSubmitReason(reason).catch(() => undefined);
            }}
          />
        </View>
      </BottomSheetModal>

      <ConfirmationModal
        visible={confirmBulkAllPresent}
        tone="warning"
        title="Mark All Active Staff Present?"
        description={`This will set all ${items.filter((i) => i.employeeStatus === 'ACTIVE' && selectedDate >= i.joiningDate).length} eligible employees to Present on ${selectedDate}, logging correction history for any existing rows modified.`}
        confirmLabel="Mark All Present"
        loading={saving}
        onCancel={() => setConfirmBulkAllPresent(false)}
        onConfirm={() => {
          setConfirmBulkAllPresent(false);
          executeBulkPresent(false).catch(() => undefined);
        }}
      />
    </SafeAreaView>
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
  summaryStrip: { gap: 4 },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterChip: {
    flex: 1,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
});
