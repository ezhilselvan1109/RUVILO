import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import {
  parsePeriodMonth,
  todayLocalBusinessDate,
  type PeriodMonth,
} from '@core/domain/BusinessDate';
import { useSessionStore } from '@core/session/SessionStore';
import type { ClosedPeriodWithLogs } from '@features/expenses/domain/expensePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayPeriodMonth } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'ClosedPeriods'>;

function getRecentMonths(count = 4): PeriodMonth[] {
  const now = new Date();
  const months: PeriodMonth[] = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yyyy = String(dt.getFullYear());
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    months.push(`${yyyy}-${mm}` as PeriodMonth);
  }
  return months;
}

export function ClosedPeriodsScreen({ navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);

  const defaultMonth = useMemo(() => todayLocalBusinessDate().slice(0, 7) as PeriodMonth, []);
  const quickMonthChoices = useMemo(() => getRecentMonths(4), []);

  const [loading, setLoading] = useState(true);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [periods, setPeriods] = useState<ClosedPeriodWithLogs[]>([]);

  const [selectedMonthText, setSelectedMonthText] = useState<string>(defaultMonth);
  const [closeModalMonth, setCloseModalMonth] = useState<PeriodMonth | null>(null);
  const [closeNotes, setCloseNotes] = useState('');
  const [closeBusy, setCloseBusy] = useState(false);

  const [unlockModalMonth, setUnlockModalMonth] = useState<PeriodMonth | null>(null);
  const [unlockReason, setUnlockReason] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  const loadPeriods = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setPeriods([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const res = await getAppContainer().periodClosingUseCases.listPeriodsWithAuditLogs();
      setIsArchivedBusiness(res.isArchivedBusiness);
      setPeriods(res.periods);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Periods',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId]);

  useEffect(() => {
    loadPeriods().catch(() => undefined);
    return navigation.addListener('focus', () => {
      loadPeriods().catch(() => undefined);
    });
  }, [loadPeriods, navigation]);

  const openCloseConfirm = () => {
    try {
      const validMonth = parsePeriodMonth(selectedMonthText.trim());
      setCloseNotes('');
      setCloseModalMonth(validMonth);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Invalid Period Month',
        message: err instanceof Error ? err.message : 'Use YYYY-MM format (e.g. 2026-11).',
      });
    }
  };

  const handleConfirmCloseMonth = async () => {
    if (!closeModalMonth || closeBusy) return;
    setCloseBusy(true);
    try {
      await getAppContainer().periodClosingUseCases.closeMonth(closeModalMonth, closeNotes);
      const closedLabel = formatDisplayPeriodMonth(closeModalMonth);
      setCloseModalMonth(null);
      setCloseNotes('');
      await loadPeriods();
      setToast({
        visible: true,
        tone: 'success',
        title: 'Month Closed (OD-007)',
        message: `${closedLabel} is now closed for direct Income and Expense edits/deletes.`,
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Close Month Failed',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setCloseBusy(false);
    }
  };

  const handleConfirmUnlockMonth = async () => {
    if (!unlockModalMonth || unlockBusy) return;
    setUnlockBusy(true);
    try {
      await getAppContainer().periodClosingUseCases.reopenMonth(unlockModalMonth, unlockReason);
      const reopenedLabel = formatDisplayPeriodMonth(unlockModalMonth);
      setUnlockModalMonth(null);
      setUnlockReason('');
      await loadPeriods();
      setToast({
        visible: true,
        tone: 'warning',
        title: 'Month Unlocked with Audit Log',
        message: `${reopenedLabel} is temporarily reopened and recorded in period unlock history.`,
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Controlled Unlock Failed',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setUnlockBusy(false);
    }
  };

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
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}>
            Month Close Control
          </Text>
          <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            {activeBusinessName ?? 'Business'} · OD-007 Option B
          </Text>
        </View>

        <View style={{ minWidth: 68 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md, paddingBottom: 32 }}
      >
        {toast.visible ? (
          <ToastBanner
            visible
            tone={toast.tone}
            title={toast.title}
            message={toast.message}
            onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
          />
        ) : null}

        {isArchivedBusiness ? (
          <ToastBanner
            visible
            tone="warning"
            title="Archived Business (OD-001)"
            message="Archived business periods are strictly read-only."
          />
        ) : null}

        <ToastBanner
          visible
          tone="info"
          title="Explicit Closing Policy (OD-007 Option B)"
          message="Months default to Open. Viewing or exporting reports never closes a month automatically. Closing locks direct Income and Expense mutations; reopening requires a written audit reason."
        />

        {!isArchivedBusiness ? (
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                Close Accounting Month
              </Text>
              <View style={styles.chipRow}>
                {quickMonthChoices.map((m) => {
                  const selected = selectedMonthText === m;
                  return (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      onPress={() => setSelectedMonthText(m)}
                      style={[
                        styles.monthChip,
                        {
                          minHeight: tokens.minTouchTargetDp,
                          borderRadius: tokens.radius.md,
                          borderColor: selected ? tokens.colors.borderFocus : tokens.colors.border,
                          backgroundColor: selected
                            ? tokens.colors.primarySoft
                            : tokens.colors.surfaceElevated,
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
                        {formatDisplayPeriodMonth(m)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <AppInput
                label="Month to Close (YYYY-MM)"
                value={selectedMonthText}
                onChangeText={setSelectedMonthText}
                placeholder="YYYY-MM"
                testID="close-period-month-input"
              />

              <AppButton
                title="Close Selected Month"
                variant="primary"
                onPress={openCloseConfirm}
                testID="open-close-month-modal-btn"
              />
            </View>
          </ListCard>
        ) : null}

        {loading ? (
          <LoadingSkeleton variant="detail" count={2} />
        ) : periods.length === 0 ? (
          <EmptyState
            iconGlyph="▤"
            title="All Months Currently Open"
            description="No months have been closed for this business yet. Closing a month protects both Income and Expense entries from direct edits or deletes."
          />
        ) : (
          <View style={{ gap: 12 }}>
            {periods.map((period) => {
              const isClosed = period.status === 'CLOSED';
              return (
                <ListCard key={period.id} padding="md">
                  <View style={{ gap: 10 }}>
                    <View style={styles.rowBetween}>
                      <View>
                        <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                          {formatDisplayPeriodMonth(period.periodMonth)}
                        </Text>
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                          {period.periodMonth} · Closed {period.closedAtUtc.slice(0, 10)}
                        </Text>
                      </View>
                      <StatusPill
                        label={isClosed ? 'Closed' : 'Reopened'}
                        tone={isClosed ? 'neutral' : 'warning'}
                      />
                    </View>

                    {period.notes ? (
                      <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                        Notes: {period.notes}
                      </Text>
                    ) : null}

                    {!isArchivedBusiness ? (
                      isClosed ? (
                        <AppButton
                          title="Controlled Unlock (Reopen)"
                          variant="outline"
                          size="md"
                          onPress={() => {
                            setUnlockReason('');
                            setUnlockModalMonth(period.periodMonth);
                          }}
                          testID={`unlock-period-${period.periodMonth}-btn`}
                        />
                      ) : (
                        <AppButton
                          title="Re-Close Month"
                          variant="secondary"
                          size="md"
                          onPress={() => {
                            setCloseNotes('');
                            setCloseModalMonth(period.periodMonth);
                          }}
                          testID={`reclose-period-${period.periodMonth}-btn`}
                        />
                      )
                    ) : null}

                    {period.logs.length > 0 ? (
                      <View
                        style={[
                          styles.auditBox,
                          {
                            borderColor: tokens.colors.border,
                            backgroundColor: tokens.colors.surfaceElevated,
                            borderRadius: tokens.radius.md,
                          },
                        ]}
                      >
                        <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                          Unlock & Re-Close Audit Trail ({period.logs.length})
                        </Text>
                        {period.logs.map((log) => (
                          <View key={log.id} style={{ gap: 2 }}>
                            <Text style={{ color: tokens.colors.textPrimary, fontSize: 12, fontWeight: '600' }}>
                              {log.action === 'REOPENED' ? 'Unlocked (Reopened)' : 'Re-Closed'} ·{' '}
                              {log.actedAtUtc.slice(0, 16).replace('T', ' ')} UTC
                            </Text>
                            <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                              Reason: {log.reason}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                        No unlock events recorded since initial close.
                      </Text>
                    )}
                  </View>
                </ListCard>
              );
            })}
          </View>
        )}
      </ScrollView>

      <BottomSheetModal
        visible={closeModalMonth !== null}
        title={
          closeModalMonth
            ? `Close ${formatDisplayPeriodMonth(closeModalMonth)}?`
            : 'Close Month'
        }
        subtitle="Locks direct Income and Expense creates, edits, and deletes for this month (OD-007)"
        onClose={() => setCloseModalMonth(null)}
      >
        <AppInput
          label="Close Notes (Optional)"
          value={closeNotes}
          onChangeText={setCloseNotes}
          placeholder="e.g. Monthly books reconciled"
          testID="close-period-notes-input"
        />
        <AppButton
          title="Confirm Month Close"
          variant="primary"
          loading={closeBusy}
          onPress={() => {
            handleConfirmCloseMonth().catch(() => undefined);
          }}
          testID="confirm-close-month-btn"
        />
      </BottomSheetModal>

      <BottomSheetModal
        visible={unlockModalMonth !== null}
        title={
          unlockModalMonth
            ? `Unlock ${formatDisplayPeriodMonth(unlockModalMonth)}?`
            : 'Controlled Unlock'
        }
        subtitle="Temporarily reopens this period and writes a permanent audit log entry"
        onClose={() => setUnlockModalMonth(null)}
      >
        <ToastBanner
          visible
          tone="warning"
          title="Audit Requirement (OD-007)"
          message="Reopening allows direct edits to past Income & Expense records in this month until you re-close it. A written reason is mandatory."
        />
        <AppInput
          label="Written Unlock Reason"
          value={unlockReason}
          onChangeText={setUnlockReason}
          placeholder="e.g. Missed supplier freight invoice correction"
          required
          testID="unlock-period-reason-input"
        />
        <AppButton
          title="Unlock Period with Audit Log"
          variant="destructive"
          loading={unlockBusy}
          onPress={() => {
            handleConfirmUnlockMonth().catch(() => undefined);
          }}
          testID="confirm-unlock-month-btn"
        />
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
    minWidth: 68,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  monthChip: {
    borderWidth: 1,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  auditBox: {
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
});
