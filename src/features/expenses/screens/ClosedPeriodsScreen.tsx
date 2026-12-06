import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import {
  parsePeriodMonth,
  todayLocalBusinessDate,
  type PeriodMonth,
} from '@core/domain/BusinessDate';
import { useSessionStore } from '@core/session/SessionStore';
import {
  validatePeriodCloseNotes,
  validatePeriodUnlockReason,
  type ClosedPeriodWithLogs,
} from '@features/expenses/domain/expensePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  BottomSheetModal,
  EmptyState,
  FilterChipGroup,
  GradientHeader,
  IconButton,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  StatusPill,
  ToastBanner,
  type FilterChipOption,
} from '@shared/components';
import { formatDisplayPeriodMonth } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'ClosedPeriods'>;

function getRecentMonths(referenceIsoDate: string, count = 4): PeriodMonth[] {
  const yyyyBase = Number(referenceIsoDate.slice(0, 4)) || new Date().getFullYear();
  const mmBase = Number(referenceIsoDate.slice(5, 7)) || new Date().getMonth() + 1;
  const months: PeriodMonth[] = [];
  for (let i = 0; i < count; i += 1) {
    const dt = new Date(yyyyBase, mmBase - 1 - i, 1);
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
  const isLocked = useSessionStore((s) => s.isLocked);

  const todayIso = useMemo(() => todayLocalBusinessDate(), []);
  const defaultMonth = useMemo(() => todayIso.slice(0, 7) as PeriodMonth, [todayIso]);
  const quickMonthChoices = useMemo(() => getRecentMonths(todayIso, 4), [todayIso]);
  const quickMonthOptions = useMemo<ReadonlyArray<FilterChipOption<string>>>(
    () =>
      quickMonthChoices.map((m) => ({
        value: m,
        label: formatDisplayPeriodMonth(m),
        testID: `quick-month-${m}`,
      })),
    [quickMonthChoices]
  );

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [loading, setLoading] = useState(
    !isLocked && Boolean(activeOwnerId && activeBusinessId)
  );
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [periods, setPeriods] = useState<ClosedPeriodWithLogs[]>([]);

  const [selectedMonthText, setSelectedMonthText] = useState<string>(defaultMonth);
  const [closeModalMonth, setCloseModalMonth] = useState<PeriodMonth | null>(null);
  const [closeNotes, setCloseNotes] = useState('');
  const [closeModalError, setCloseModalError] = useState<string | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);

  const [unlockModalMonth, setUnlockModalMonth] = useState<PeriodMonth | null>(null);
  const [unlockReason, setUnlockReason] = useState('');
  const [unlockModalError, setUnlockModalError] = useState<string | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);

  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  const requestIdRef = useRef(0);
  const prevScopeRef = useRef({ activeOwnerId, activeBusinessId });

  useEffect(() => {
    const prev = prevScopeRef.current;
    if (prev.activeOwnerId === activeOwnerId && prev.activeBusinessId === activeBusinessId) {
      return;
    }
    prevScopeRef.current = { activeOwnerId, activeBusinessId };
    setSelectedMonthText(defaultMonth);
    setCloseModalMonth(null);
    setUnlockModalMonth(null);
  }, [activeOwnerId, activeBusinessId, defaultMonth]);

  const loadPeriods = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    if (isLocked || !activeOwnerId || !activeBusinessId) {
      setPeriods([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const res = await getAppContainer().periodClosingUseCases.listPeriodsWithAuditLogs();
      if (reqId !== requestIdRef.current) return;
      setIsArchivedBusiness(res.isArchivedBusiness);
      setPeriods(res.periods);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Periods',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [isLocked, activeOwnerId, activeBusinessId]);

  useEffect(() => {
    loadPeriods().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadPeriods().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadPeriods, navigation]);

  const openCloseConfirm = () => {
    try {
      const validMonth = parsePeriodMonth(selectedMonthText.trim());
      setCloseNotes('');
      setCloseModalError(null);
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
    setCloseModalError(null);
    try {
      const validNotes = validatePeriodCloseNotes(closeNotes);
      setCloseBusy(true);
      await getAppContainer().periodClosingUseCases.closeMonth(closeModalMonth, validNotes);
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
      setCloseModalError(err instanceof Error ? err.message : String(err));
    } finally {
      setCloseBusy(false);
    }
  };

  const handleConfirmUnlockMonth = async () => {
    if (!unlockModalMonth || unlockBusy) return;
    setUnlockModalError(null);
    try {
      const validReason = validatePeriodUnlockReason(unlockReason);
      setUnlockBusy(true);
      await getAppContainer().periodClosingUseCases.reopenMonth(unlockModalMonth, validReason);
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
      setUnlockModalError(err instanceof Error ? err.message : String(err));
    } finally {
      setUnlockBusy(false);
    }
  };

  const closedCount = useMemo(
    () => periods.filter((p) => p.status === 'CLOSED').length,
    [periods]
  );
  const reopenedCount = useMemo(
    () => periods.filter((p) => p.status === 'REOPENED').length,
    [periods]
  );
  const totalAuditEvents = useMemo(
    () => periods.reduce((acc, p) => acc + p.logs.length, 0),
    [periods]
  );

  return (
    <View style={[styles.root, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar
          barStyle="light-content"
          backgroundColor={tokens.colors.primaryGradient[0]}
        />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        title="Closed Periods"
        subtitle={`${activeBusinessName ?? 'Business'} · Month close control (OD-007)`}
        onBack={() => navigation.goBack()}
        rightSlot={
          !isArchivedBusiness ? (
            <IconButton
              icon="lock"
              variant="headerTranslucent"
              accessibilityLabel="Close selected accounting month"
              onPress={openCloseConfirm}
              testID="header-close-month-btn"
            />
          ) : undefined
        }
      />

      <PageSurface scrollable keyboardAware safeBottom>
        {toast.visible ? (
          <ToastBanner
            visible
            tone={toast.tone}
            title={toast.title}
            message={toast.message}
            onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
            testID="closed-periods-toast"
          />
        ) : null}

        {isArchivedBusiness ? (
          <ToastBanner
            visible
            tone="warning"
            title="Archived Business (OD-001)"
            message="Archived business periods are strictly read-only."
            testID="closed-periods-archived-banner"
          />
        ) : null}

        <ToastBanner
          visible
          tone="info"
          title="Explicit Closing Policy (OD-007 Option B)"
          message="Months remain Open until explicitly closed by the owner. Viewing or exporting reports never closes a month automatically. Closing locks direct Income and Expense mutations; reopening requires a mandatory written reason."
        />

        {/* Real Summary Strip matching 3-column period KPI strip */}
        <View style={styles.kpiRow}>
          <View
            style={[
              styles.kpiTile,
              {
                borderColor: tokens.colors.border,
                backgroundColor: tokens.colors.surfaceTint,
                borderRadius: tokens.radius.medium,
              },
            ]}
          >
            <AppIcon name="lock" size={16} color={tokens.colors.primary} />
            <Text
              style={{
                color: tokens.colors.textPrimary,
                fontSize: tokens.typography.h2.fontSize,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {closedCount}
            </Text>
            <Text style={{ color: tokens.colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
              Closed
            </Text>
          </View>

          <View
            style={[
              styles.kpiTile,
              {
                borderColor: tokens.colors.border,
                backgroundColor: tokens.colors.warningBg,
                borderRadius: tokens.radius.medium,
              },
            ]}
          >
            <AppIcon name="refresh" size={16} color={tokens.colors.warning} />
            <Text
              style={{
                color: tokens.colors.textPrimary,
                fontSize: tokens.typography.h2.fontSize,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {reopenedCount}
            </Text>
            <Text style={{ color: tokens.colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
              Reopened
            </Text>
          </View>

          <View
            style={[
              styles.kpiTile,
              {
                borderColor: tokens.colors.border,
                backgroundColor: tokens.colors.infoBg,
                borderRadius: tokens.radius.medium,
              },
            ]}
          >
            <AppIcon name="shield" size={16} color={tokens.colors.info} />
            <Text
              style={{
                color: tokens.colors.textPrimary,
                fontSize: tokens.typography.h2.fontSize,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {totalAuditEvents}
            </Text>
            <Text style={{ color: tokens.colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
              Audit Logs
            </Text>
          </View>
        </View>

        {!isArchivedBusiness ? (
          <ListCard padding="md" variant="tinted">
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Close Accounting Month"
                subtitle="Months default to Open until closed explicitly"
              />

              <FilterChipGroup
                scrollable
                options={quickMonthOptions}
                value={quickMonthChoices.includes(selectedMonthText as PeriodMonth) ? selectedMonthText : ''}
                onChange={setSelectedMonthText}
                testID="close-period-quick-chips"
              />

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
                leftIcon="lock"
                onPress={openCloseConfirm}
                testID="open-close-month-modal-btn"
              />
            </View>
          </ListCard>
        ) : null}

        <SectionHeader
          title="Closing & Audit History"
          subtitle={`${periods.length} recorded period${periods.length === 1 ? '' : 's'}`}
        />

        {loading ? (
          <View testID="closed-periods-loading">
            <LoadingSkeleton variant="detail" count={2} />
          </View>
        ) : periods.length === 0 ? (
          <EmptyState
            icon="lock"
            title="All Months Currently Open"
            description="No months have been closed for this business yet. Closing a month protects both Income and Expense entries from direct edits or deletes."
          />
        ) : (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            {periods.map((period) => {
              const isClosed = period.status === 'CLOSED';
              return (
                <ListCard
                  key={period.id}
                  padding="md"
                  testID={`closed-period-card-${period.periodMonth}`}
                >
                  <View style={{ gap: tokens.spacing.sm }}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: tokens.typography.h2.fontSize,
                            fontWeight: '700',
                          }}
                        >
                          {formatDisplayPeriodMonth(period.periodMonth)}
                        </Text>
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                          Period {period.periodMonth}
                        </Text>
                      </View>
                      <StatusPill
                        label={isClosed ? 'Closed' : 'Reopened'}
                        tone={isClosed ? 'neutral' : 'warning'}
                      />
                    </View>

                    <View>
                      <KeyValueRow
                        label="Closed On"
                        value={period.closedAtUtc.slice(0, 10)}
                      />
                      {period.reopenedAtUtc ? (
                        <KeyValueRow
                          label="Last Unlocked"
                          value={period.reopenedAtUtc.slice(0, 10)}
                        />
                      ) : null}
                      <KeyValueRow
                        label="Close Notes"
                        value={period.notes ?? 'None'}
                        showDivider={false}
                      />
                    </View>

                    {!isArchivedBusiness ? (
                      isClosed ? (
                        <AppButton
                          title="Controlled Unlock (Reopen)"
                          variant="outline"
                          size="md"
                          onPress={() => {
                            setUnlockReason('');
                            setUnlockModalError(null);
                            setUnlockModalMonth(period.periodMonth);
                          }}
                          testID={`unlock-period-${period.periodMonth}-btn`}
                        />
                      ) : (
                        <AppButton
                          title="Re-Close Month"
                          variant="secondary"
                          size="md"
                          leftIcon="lock"
                          onPress={() => {
                            setCloseNotes('');
                            setCloseModalError(null);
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
                            backgroundColor: tokens.colors.surfaceAlt,
                            borderRadius: tokens.radius.medium,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: tokens.colors.textSecondary,
                            fontSize: 12,
                            fontWeight: '700',
                          }}
                        >
                          Unlock & Re-Close Audit Trail ({period.logs.length})
                        </Text>
                        {period.logs.map((log) => (
                          <View
                            key={log.id}
                            style={[
                              styles.auditItem,
                              { borderTopColor: tokens.colors.divider },
                            ]}
                          >
                            <View style={styles.rowBetween}>
                              <StatusPill
                                label={log.action === 'REOPENED' ? 'Unlocked' : 'Re-Closed'}
                                tone={log.action === 'REOPENED' ? 'warning' : 'neutral'}
                              />
                              <Text
                                style={{
                                  color: tokens.colors.textMuted,
                                  fontSize: 11,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {log.actedAtUtc.slice(0, 16).replace('T', ' ')} UTC
                              </Text>
                            </View>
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
      </PageSurface>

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
        <View style={{ gap: tokens.spacing.sm }}>
          {closeModalError ? (
            <ToastBanner
              visible
              tone="error"
              title="Close Month Failed"
              message={closeModalError}
              onDismiss={() => setCloseModalError(null)}
              testID="close-period-error-banner"
            />
          ) : null}
          <AppInput
            label="Close Notes (Optional)"
            value={closeNotes}
            onChangeText={setCloseNotes}
            placeholder="e.g. Monthly books reconciled"
            testID="close-period-notes-input"
          />
          <View style={styles.btnPair}>
            <View style={styles.flexHalf}>
              <AppButton
                title="Cancel"
                variant="secondary"
                size="lg"
                disabled={closeBusy}
                onPress={() => setCloseModalMonth(null)}
              />
            </View>
            <View style={styles.flexHalf}>
              <AppButton
                title="Confirm Month Close"
                variant="primary"
                size="lg"
                loading={closeBusy}
                onPress={() => {
                  handleConfirmCloseMonth().catch(() => undefined);
                }}
                testID="confirm-close-month-btn"
              />
            </View>
          </View>
        </View>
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
        <View style={{ gap: tokens.spacing.sm }}>
          {unlockModalError ? (
            <ToastBanner
              visible
              tone="error"
              title="Controlled Unlock Failed"
              message={unlockModalError}
              onDismiss={() => setUnlockModalError(null)}
              testID="unlock-period-error-banner"
            />
          ) : null}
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
          <View style={styles.btnPair}>
            <View style={styles.flexHalf}>
              <AppButton
                title="Cancel"
                variant="secondary"
                size="lg"
                disabled={unlockBusy}
                onPress={() => setUnlockModalMonth(null)}
              />
            </View>
            <View style={styles.flexHalf}>
              <AppButton
                title="Unlock Period with Audit Log"
                variant="destructive"
                size="lg"
                loading={unlockBusy}
                onPress={() => {
                  handleConfirmUnlockMonth().catch(() => undefined);
                }}
                testID="confirm-unlock-month-btn"
              />
            </View>
          </View>
        </View>
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiTile: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  auditBox: {
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  auditItem: {
    borderTopWidth: 1,
    paddingTop: 6,
    gap: 4,
  },
  btnPair: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  flexHalf: {
    flexGrow: 1,
    flexBasis: 140,
  },
});
