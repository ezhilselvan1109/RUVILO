import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, StatusBar, StyleSheet, Text, View } from 'react-native';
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
  AppIcon,
  AppInput,
  AttendanceRow,
  BottomSheetModal,
  ConfirmationModal,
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
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AttendanceBoard'>;

type BoardFilter = 'ALL' | 'UNMARKED' | 'MARKED';

function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return isoDate;
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function AttendanceBoardScreen({ route, navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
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

  useEffect(() => {
    const unsubFocus = navigation.addListener('focus', () => setIsScreenFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setIsScreenFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [navigation]);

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
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar barStyle="light-content" backgroundColor={tokens.colors.primaryGradient[0]} />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        overlapBottom
        title="Attendance"
        subtitle={`${activeBusinessName ?? 'Business'} · Mark & manage daily attendance`}
        backAccessibilityLabel="Go back"
        onBack={() => navigation.goBack()}
        rightSlot={
          <IconButton
            icon="calendar"
            variant="headerTranslucent"
            accessibilityLabel="View Attendance History"
            onPress={() =>
              navigation.navigate('AttendanceHistory', {
                periodMonth: selectedDate.slice(0, 7),
              })
            }
            testID="attendance-history-nav-btn"
          />
        }
      />

      {!activeBusinessId ? (
        <PageSurface scrollable={false} overlapHeader safeBottom>
          <View style={styles.centerWrap}>
            <EmptyState
              title="No Active Business"
              description="Select an active business before managing daily attendance."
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
            data={loading ? [] : filteredItems}
            keyExtractor={(item) => item.employeeId}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: tokens.spacing.md,
              gap: tokens.spacing.sm,
              paddingBottom: tokens.spacing.xl,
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

                {/* Date Stepper Card + Summary KPI Grid */}
                <ListCard padding="md" testID="attendance-board-summary-card">
                  <View style={{ gap: tokens.spacing.sm }}>
                    <View style={styles.dateStepperRow}>
                      <IconButton
                        icon="chevronLeft"
                        variant="tinted"
                        accessibilityLabel="Previous day"
                        onPress={() => {
                          setSuccessMsg(null);
                          setErrorMsg(null);
                          setSelectedDate((d) => shiftIsoDateDays(d, -1));
                        }}
                        testID="attendance-prev-day-btn"
                      />
                      <View style={{ flex: 1 }}>
                        <DatePickerField
                          label={`Attendance Date · ${activeBusinessName ?? 'Business'}`}
                          valueIsoDate={selectedDate}
                          onChangeIsoDate={(nextDate) => {
                            setSuccessMsg(null);
                            setErrorMsg(null);
                            setSelectedDate(nextDate);
                          }}
                          testID="attendance-date-picker"
                        />
                      </View>
                      <IconButton
                        icon="chevronRight"
                        variant="tinted"
                        accessibilityLabel="Next day"
                        onPress={() => {
                          setSuccessMsg(null);
                          setErrorMsg(null);
                          setSelectedDate((d) => shiftIsoDateDays(d, 1));
                        }}
                        testID="attendance-next-day-btn"
                      />
                    </View>

                    {/* 4-Tile Tinted Daily Summary (`Present`, `Absent`, `Half-Day`, `Leave`) */}
                    <View style={styles.summaryTilesRow}>
                      <View
                        style={[
                          styles.summaryTile,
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
                          styles.summaryTile,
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
                          styles.summaryTile,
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
                          styles.summaryTile,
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

                    <View
                      style={[
                        styles.metaStrip,
                        {
                          backgroundColor: tokens.colors.surfaceElevated,
                          borderColor: tokens.colors.divider,
                          borderRadius: tokens.radius.small,
                        },
                      ]}
                    >
                      <StatusPill
                        label={`Marked ${summary.markedCount} / ${summary.totalEmployees}`}
                        tone={summary.unmarkedCount === 0 && summary.totalEmployees > 0 ? 'success' : 'info'}
                      />
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.captionSm.fontSize,
                          fontVariant: ['tabular-nums'],
                          flexShrink: 1,
                        }}
                      >
                        Paid/Unpaid L {summary.paidLeaveCount}P/{summary.unpaidLeaveCount}U · Hol {summary.holidayCount} · OT {summary.totalOvertimeMinutes}m
                      </Text>
                    </View>

                    <View style={styles.bulkBtnRow}>
                      <View style={styles.bulkBtnItem}>
                        <AppButton
                          title="Mark Unmarked Present"
                          leftIcon="check"
                          variant="primary"
                          size="md"
                          loading={saving}
                          disabled={isArchivedBusiness || summary.unmarkedCount === 0}
                          onPress={() => executeBulkPresent(true).catch(() => undefined)}
                          testID="bulk-mark-unmarked-btn"
                        />
                      </View>
                      <View style={styles.bulkBtnItem}>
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

                <FilterChipGroup<BoardFilter>
                  value={boardFilter}
                  onChange={setBoardFilter}
                  testID="attendance-board-filters"
                  options={[
                    { label: 'All', value: 'ALL', count: summary.totalEmployees, testID: 'board-filter-all' },
                    {
                      label: 'Unmarked',
                      value: 'UNMARKED',
                      count: summary.unmarkedCount,
                      testID: 'board-filter-unmarked',
                    },
                    { label: 'Marked', value: 'MARKED', count: summary.markedCount, testID: 'board-filter-marked' },
                  ]}
                />

                <AppInput
                  label="Search Team on Board"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search by name, code, or role..."
                  leftAdornment={<AppIcon name="search" size={18} color={tokens.colors.textMuted} />}
                  testID="attendance-search-input"
                />

                <SectionHeader
                  title="Daily Roster"
                  subtitle="Present, Absent, Half-Day, Leave (Paid/Unpaid), Holiday & OT"
                />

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
                employeeCode={item.employeeCode}
                roleTitle={item.roleTitle}
                correctionCount={item.correctionCount}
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
        </PageSurface>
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
            testID="leave-paid-btn"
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
            testID="leave-unpaid-btn"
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
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  centerWrap: { flex: 1, justifyContent: 'center' },
  dateStepperRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  summaryTilesRow: {
    flexDirection: 'row',
    gap: 6,
  },
  summaryTile: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 2,
  },
  metaStrip: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  bulkBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  bulkBtnItem: {
    flexGrow: 1,
    minWidth: 150,
  },
});
