import { useCallback, useEffect, useMemo, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import { PayrollDraftAdjustSheet } from '@features/payroll/components/PayrollDraftAdjustSheet';
import {
  PaySalarySheet,
  PayrollReversalSheet,
  type PayrollReversalTarget,
} from '@features/payroll/components/PayrollPayoutAndReversalSheets';
import {
  PayrollKpiTile,
  resolvePayrollBadge,
} from '@features/payroll/components/PayrollUiHelpers';
import {
  PAYROLL_PAYMENT_METHODS,
  type PaymentMethod,
  type PayrollItemDetailEntry,
  type PayrollPeriodDetailResult,
} from '@features/payroll/domain/payrollPolicy';
import {
  formatStandardWorkMinutesLabel,
  getSalaryTypeLabel,
} from '@features/salary/domain/salaryPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  CodeBadge,
  ConfirmationModal,
  EmptyState,
  GradientHeader,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PayrollPeriodDetail'>;
type DetailTab = 'EMPLOYEES' | 'SUMMARY';

export function PayrollPeriodDetailScreen({ route, navigation }: Props) {
  const { periodId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);
  const minorDecimals = activeCurrency === 'JPY' ? 0 : 2;

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [activeTab, setActiveTab] = useState<DetailTab>('EMPLOYEES');
  const [searchQuery, setSearchQuery] = useState('');
  const [detail, setDetail] = useState<PayrollPeriodDetailResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Confirmations
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  // Draft edit sheet
  const [editingEntry, setEditingEntry] = useState<PayrollItemDetailEntry | null>(null);
  const [manualAdjSign, setManualAdjSign] = useState<'ADD' | 'DEDUCT'>('ADD');
  const [manualAdjAmountPaise, setManualAdjAmountPaise] = useState<MoneyPaise | null>(
    toMoneyPaise(0)
  );
  const [manualOtPaise, setManualOtPaise] = useState<MoneyPaise | null>(toMoneyPaise(0));
  const [customAdvCapEnabled, setCustomAdvCapEnabled] = useState(false);
  const [customAdvCapPaise, setCustomAdvCapPaise] = useState<MoneyPaise | null>(toMoneyPaise(0));
  const [advanceCapsByEmployeeId, setAdvanceCapsByEmployeeId] = useState<Record<string, number>>(
    {}
  );
  const [draftEditError, setDraftEditError] = useState<string | null>(null);

  // Pay Salary installment sheet
  const [payingEntry, setPayingEntry] = useState<PayrollItemDetailEntry | null>(null);
  const [payAmountPaise, setPayAmountPaise] = useState<MoneyPaise | null>(null);
  const [payDate, setPayDate] = useState<string>(todayLocalBusinessDate());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('BANK');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payError, setPayError] = useState<string | null>(null);

  // Reversal modal (payment, item, or period)
  const [reversalTarget, setReversalTarget] = useState<PayrollReversalTarget | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalError, setReversalError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setDetail(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getAppContainer().payrollUseCases.getPeriodDetail(periodId);
      setDetail(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load payroll period.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, periodId]);

  useEffect(() => {
    loadDetail().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadDetail().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadDetail, navigation]);

  const allBlockedReasons = useMemo(() => {
    if (!detail) return [];
    const list: string[] = [];
    for (const entry of detail.items) {
      for (const reason of entry.blockedForFinalizationReasons) {
        list.push(`${entry.item.employeeNameSnapshot}: ${reason}`);
      }
    }
    return list;
  }, [detail]);

  const filteredItems = useMemo(() => {
    if (!detail) return [];
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return detail.items;
    return detail.items.filter(
      (entry) =>
        entry.item.employeeNameSnapshot.toLowerCase().includes(needle) ||
        entry.item.employeeCodeSnapshot.toLowerCase().includes(needle)
    );
  }, [detail, searchQuery]);

  const handleRecalculate = async () => {
    if (busy || !detail || detail.isArchivedBusiness) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await getAppContainer().payrollUseCases.recalculateDraftPeriod(detail.period.id);
      setDetail(res);
      setSuccessMsg('Recalculated draft from latest attendance, salary history & open advances.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to recalculate payroll draft.');
    } finally {
      setBusy(false);
    }
  };

  const openEditDraftSheet = (entry: PayrollItemDetailEntry) => {
    setDraftEditError(null);
    setEditingEntry(entry);
    const existingAdj = entry.item.manualAdjustmentPaise;
    setManualAdjSign(existingAdj < 0 ? 'DEDUCT' : 'ADD');
    setManualAdjAmountPaise(toMoneyPaise(Math.abs(existingAdj)));
    setManualOtPaise(
      entry.item.overtimeRateTypeSnapshot === 'MANUAL'
        ? entry.item.overtimePayPaise
        : toMoneyPaise(0)
    );
    const storedCap = advanceCapsByEmployeeId[entry.item.employeeId];
    if (storedCap !== undefined) {
      setCustomAdvCapEnabled(true);
      setCustomAdvCapPaise(toMoneyPaise(storedCap));
    } else {
      setCustomAdvCapEnabled(false);
      setCustomAdvCapPaise(entry.item.advanceDeductionPaise);
    }
  };

  const handleSaveDraftEdit = async () => {
    if (busy || !editingEntry) return;
    setBusy(true);
    setDraftEditError(null);
    setErrorMsg(null);
    try {
      const absAdj = manualAdjAmountPaise ?? 0;
      const signedAdj = manualAdjSign === 'DEDUCT' ? -absAdj : absAdj;
      const capVal = customAdvCapEnabled ? (customAdvCapPaise ?? 0) : null;

      const res = await getAppContainer().payrollUseCases.updateDraftItemOverrides({
        payrollItemId: editingEntry.item.id,
        manualAdjustmentPaise: signedAdj,
        manualOvertimePayPaise: manualOtPaise ?? 0,
        advanceDeductionCapPaise: capVal,
      });

      setAdvanceCapsByEmployeeId((prev) => {
        const next = { ...prev };
        if (capVal === null) {
          delete next[editingEntry.item.employeeId];
        } else {
          next[editingEntry.item.employeeId] = capVal;
        }
        return next;
      });

      setDetail(res);
      setEditingEntry(null);
      setSuccessMsg(`Updated draft values for ${editingEntry.item.employeeNameSnapshot}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update draft item.';
      setDraftEditError(msg);
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmFinalize = async () => {
    if (busy || !detail) return;
    setConfirmFinalizeOpen(false);
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await getAppContainer().payrollUseCases.finalizePayrollPeriod(detail.period.id, {
        advanceCapsByEmployeeId:
          Object.keys(advanceCapsByEmployeeId).length > 0 ? advanceCapsByEmployeeId : undefined,
      });
      setDetail(res);
      setSuccessMsg(
        `Finalized "${res.period.periodLabel}". Salary snapshots, adjustments, and advance deductions are now locked.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to finalize payroll period.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDiscard = async () => {
    if (busy || !detail) return;
    setConfirmDiscardOpen(false);
    setBusy(true);
    setErrorMsg(null);
    try {
      await getAppContainer().payrollUseCases.discardDraftPeriod(detail.period.id);
      navigation.goBack();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to discard payroll draft.');
      setBusy(false);
    }
  };

  const openPaySheet = (entry: PayrollItemDetailEntry) => {
    setPayError(null);
    setPayingEntry(entry);
    setPayAmountPaise(entry.item.remainingPayablePaise);
    setPayDate(todayLocalBusinessDate());
    setPayMethod(PAYROLL_PAYMENT_METHODS[2]);
    setPayRef('');
    setPayNotes('');
  };

  const handleSubmitPayment = async () => {
    if (busy || !payingEntry) return;
    if (payAmountPaise === null || payAmountPaise <= 0) {
      setPayError('Enter a salary payment amount greater than zero.');
      return;
    }
    setBusy(true);
    setPayError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await getAppContainer().payrollUseCases.recordSalaryPayment({
        payrollItemId: payingEntry.item.id,
        paymentDate: payDate,
        paymentMethod: payMethod,
        amountPaise: payAmountPaise,
        referenceNo: payRef.trim() || null,
        notes: payNotes.trim() || null,
      });
      setDetail(res);
      setPayingEntry(null);
      setSuccessMsg(
        `Recorded salary payout for ${payingEntry.item.employeeNameSnapshot} (linked expense & cash flow updated).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to record salary payout.';
      setPayError(msg);
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteReversal = async () => {
    if (busy || !detail || !reversalTarget) return;
    if (!reversalReason.trim()) {
      setReversalError('A clear reversal reason is required.');
      return;
    }
    setBusy(true);
    setReversalError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const uc = getAppContainer().payrollUseCases;
      let res: PayrollPeriodDetailResult;
      if (reversalTarget.kind === 'PAYMENT') {
        res = await uc.reverseSalaryPayment(reversalTarget.salaryPaymentId, reversalReason);
      } else if (reversalTarget.kind === 'ITEM') {
        res = await uc.reversePayrollItem(reversalTarget.payrollItemId, reversalReason);
      } else {
        res = await uc.reversePayrollPeriod(detail.period.id, reversalReason);
      }
      setDetail(res);
      setReversalTarget(null);
      setReversalReason('');
      setSuccessMsg('Reversal completed atomically.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete reversal.';
      setReversalError(msg);
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const isDraft = detail?.period.status === 'DRAFT' || detail?.period.status === 'CALCULATED';
  const isArchived = detail?.isArchivedBusiness ?? false;
  const closedMonthSet = new Set(detail?.closedMonths ?? []);
  const payMonthClosed = closedMonthSet.has(payDate.slice(0, 7) as PeriodMonth);
  const canFinalize = Boolean(
    isDraft && !isArchived && detail && detail.items.length > 0 && allBlockedReasons.length === 0
  );

  const periodBadge = detail
    ? resolvePayrollBadge(
        detail.period.status === 'CANCELLED' &&
          detail.items.some((i) => i.item.status === 'REVERSED')
          ? 'REVERSED'
          : detail.period.status
      )
    : null;

  const stickyFooter =
    !loading && detail && !isArchived && isDraft ? (
      <View style={styles.footerRow}>
        <View style={styles.footerSecondary}>
          <AppButton
            title="Recalculate"
            variant="secondary"
            disabled={busy}
            onPress={() => {
              handleRecalculate().catch(() => undefined);
            }}
            testID="payroll-recalculate-btn"
          />
        </View>
        <View style={styles.footerPrimary}>
          <AppButton
            title="Finalize Payroll"
            variant="primary"
            disabled={!canFinalize || busy}
            onPress={() => setConfirmFinalizeOpen(true)}
            testID="payroll-finalize-btn"
          />
        </View>
      </View>
    ) : undefined;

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
        title={detail?.period.periodLabel ?? 'Payroll Period Detail'}
        subtitle={
          detail
            ? `${formatDisplayIsoDate(detail.period.periodStartDate)} – ${formatDisplayIsoDate(detail.period.periodEndDate)}`
            : 'Period overview'
        }
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Go back"
        rightSlot={
          periodBadge ? <StatusPill label={periodBadge.label} tone={periodBadge.tone} /> : undefined
        }
      />

      <PageSurface
        scrollable={Boolean(!loading && detail)}
        keyboardAware
        safeBottom
        stickyFooter={stickyFooter}
      >
        {loading ? (
          <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
            <LoadingSkeleton variant="metric" count={2} />
            <LoadingSkeleton variant="listRow" count={4} />
          </View>
        ) : !detail ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="payroll"
              title="Payroll Period Unavailable"
              description={errorMsg ?? 'Could not load this payroll period.'}
              actionLabel="Go Back"
              onAction={() => navigation.goBack()}
            />
          </View>
        ) : (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            {isArchived ? (
              <ToastBanner
                visible
                tone="warning"
                title="Archived Business (OD-001)"
                message="Payroll drafts, finalization, payouts, and reversals are strictly disabled."
              />
            ) : null}

            {errorMsg ? (
              <ToastBanner
                visible
                tone="error"
                title="Payroll Action Failed"
                message={errorMsg}
                onDismiss={() => setErrorMsg(null)}
              />
            ) : null}

            {successMsg ? (
              <ToastBanner
                visible
                tone="success"
                title="Payroll Updated"
                message={successMsg}
                onDismiss={() => setSuccessMsg(null)}
              />
            ) : null}

            {allBlockedReasons.length > 0 && isDraft ? (
              <ToastBanner
                visible
                tone="warning"
                title="Action Needed Before Finalizing"
                message={allBlockedReasons[0]}
              />
            ) : null}

            {/* Period Overview 4-KPI Strip */}
            <ListCard padding="md" testID="payroll-period-kpi-card">
              <View style={{ gap: tokens.spacing.sm }}>
                <View style={styles.rowBetween}>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.h3.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    Period Totals ({detail.totals.itemCount} Staff)
                  </Text>
                  {detail.period.finalizedAtUtc ? (
                    <Text
                      style={{
                        color: tokens.colors.textMuted,
                        fontSize: tokens.typography.overlineXs.fontSize,
                      }}
                    >
                      Finalized {formatDisplayIsoDate(detail.period.finalizedAtUtc.slice(0, 10))}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.kpiRow}>
                  <PayrollKpiTile
                    label="STAFF"
                    value={String(detail.totals.itemCount)}
                    tone="neutral"
                  />
                  <PayrollKpiTile
                    label="NET PAYABLE"
                    value={formatMinorUnits(detail.totals.netPayablePaise, activeCurrency)}
                    tone="primary"
                  />
                </View>
                <View style={styles.kpiRow}>
                  <PayrollKpiTile
                    label="PAID"
                    value={formatMinorUnits(detail.totals.paidPaise, activeCurrency)}
                    tone="success"
                  />
                  <PayrollKpiTile
                    label="REMAINING"
                    value={formatMinorUnits(detail.totals.remainingPayablePaise, activeCurrency)}
                    tone={detail.totals.remainingPayablePaise > 0 ? 'warning' : 'neutral'}
                  />
                </View>
              </View>
            </ListCard>

            <SegmentedControl<DetailTab>
              testID="payroll-detail-tabs"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                {
                  value: 'EMPLOYEES',
                  label: `Employee Payroll (${detail.items.length})`,
                  testID: 'payroll-tab-employees',
                },
                {
                  value: 'SUMMARY',
                  label: 'Summary',
                  testID: 'payroll-tab-summary',
                },
              ]}
            />

            {activeTab === 'EMPLOYEES' ? (
              <View style={{ gap: tokens.spacing.mdCompact }}>
                {detail.items.length > 0 ? (
                  <AppInput
                    label="Search Employees"
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Search employee (name, code)..."
                    leftAdornment={
                      <AppIcon name="search" size={18} color={tokens.colors.textMuted} />
                    }
                    testID="payroll-emp-search-input"
                  />
                ) : null}

                {filteredItems.length === 0 ? (
                  <EmptyState
                    icon="users"
                    title={
                      detail.items.length === 0
                        ? 'No Eligible Employees'
                        : 'No Matching Employees'
                    }
                    description={
                      detail.items.length === 0
                        ? 'No active or in-range staff had configured salary structures covering these dates.'
                        : 'Try clearing your employee search query.'
                    }
                  />
                ) : (
                  filteredItems.map((entry) => {
                    const { item } = entry;
                    const itemBadge = resolvePayrollBadge(item.status);
                    const isItemFinalized =
                      item.status === 'FINALIZED' ||
                      item.status === 'PARTIALLY_PAID' ||
                      item.status === 'FULLY_PAID';

                    return (
                      <ListCard key={item.id} padding="md" testID={`payroll-item-card-${item.id}`}>
                        <View style={{ gap: tokens.spacing.sm }}>
                          <View style={styles.rowBetween}>
                            <View style={{ flex: 1, gap: 4 }}>
                              <View style={styles.titleRow}>
                                <CodeBadge
                                  code={item.employeeCodeSnapshot}
                                  inactive={item.status === 'REVERSED'}
                                />
                                <Text
                                  numberOfLines={2}
                                  style={{
                                    color: tokens.colors.textPrimary,
                                    fontSize: tokens.typography.h3.fontSize,
                                    fontWeight: '700',
                                    flexShrink: 1,
                                  }}
                                >
                                  {item.employeeNameSnapshot}
                                </Text>
                              </View>
                              <Text
                                style={{
                                  color: tokens.colors.textMuted,
                                  fontSize: tokens.typography.captionSm.fontSize,
                                }}
                              >
                                {getSalaryTypeLabel(item.salaryTypeSnapshot)} ·{' '}
                                {formatStandardWorkMinutesLabel(item.standardWorkMinutesSnapshot)}
                              </Text>
                            </View>
                            <StatusPill label={itemBadge.label} tone={itemBadge.tone} />
                          </View>

                          {/* Attendance Snapshot Band */}
                          <View
                            style={[
                              styles.attBand,
                              {
                                backgroundColor: tokens.colors.surfaceAlt,
                                borderColor: tokens.colors.border,
                                borderRadius: tokens.radius.sm,
                              },
                            ]}
                          >
                            <Text
                              style={{
                                color: tokens.colors.textSecondary,
                                fontSize: tokens.typography.captionSm.fontSize,
                                fontVariant: ['tabular-nums'],
                              }}
                            >
                              Present {item.presentDays} · Absent {item.absentDays} · Half{' '}
                              {item.halfDays} · Paid Leave {item.paidLeaveDays} · Unpaid Leave{' '}
                              {item.unpaidLeaveDays} · Hol {item.holidayDays} · OT{' '}
                              {item.overtimeMinutes}m
                            </Text>
                          </View>

                          {entry.unmarkedActiveDates.length > 0 && isDraft ? (
                            <View
                              style={[
                                styles.warnBox,
                                {
                                  backgroundColor: tokens.colors.warningBg,
                                  borderColor: tokens.colors.warning,
                                  borderRadius: tokens.radius.md,
                                },
                              ]}
                            >
                              <View style={{ flex: 1 }}>
                                <Text
                                  style={{
                                    color: tokens.colors.warning,
                                    fontSize: tokens.typography.captionSm.fontSize,
                                    fontWeight: '700',
                                  }}
                                >
                                  {entry.unmarkedActiveDates.length} Unmarked Active Day(s)
                                </Text>
                                <Text
                                  style={{
                                    color: tokens.colors.textSecondary,
                                    fontSize: tokens.typography.overlineXs.fontSize,
                                  }}
                                >
                                  First: {formatDisplayIsoDate(entry.unmarkedActiveDates[0])}
                                  {entry.hasMonthlySegment
                                    ? ' (Required for Monthly finalization)'
                                    : ''}
                                </Text>
                              </View>
                              <AppButton
                                title="Mark Attendance"
                                size="md"
                                variant="secondary"
                                fullWidth={false}
                                onPress={() =>
                                  navigation.navigate('AttendanceBoard', {
                                    initialDate: entry.unmarkedActiveDates[0],
                                  })
                                }
                              />
                            </View>
                          ) : null}

                          {entry.segments.length > 1 ? (
                            <View
                              style={[
                                styles.segmentBox,
                                {
                                  backgroundColor: tokens.colors.surfaceTint,
                                  borderColor: tokens.colors.border,
                                  borderRadius: tokens.radius.sm,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  color: tokens.colors.primary,
                                  fontSize: tokens.typography.overlineXs.fontSize,
                                  fontWeight: '700',
                                }}
                              >
                                Mid-Period Revision Split ({entry.segments.length} segments)
                              </Text>
                              {entry.segments.map((seg, idx) => (
                                <Text
                                  key={`${seg.versionNumber}-${seg.segmentStartDate}-${idx}`}
                                  style={{
                                    color: tokens.colors.textSecondary,
                                    fontSize: tokens.typography.overlineXs.fontSize,
                                    fontVariant: ['tabular-nums'],
                                  }}
                                >
                                  v{seg.versionNumber} (
                                  {formatDisplayIsoDate(seg.segmentStartDate)} –{' '}
                                  {formatDisplayIsoDate(seg.segmentEndDate)}, {seg.activeDays}/
                                  {seg.daysInMonth}d): Base{' '}
                                  {formatMinorUnits(seg.basicEarnedPaise, activeCurrency)}
                                </Text>
                              ))}
                            </View>
                          ) : null}

                          {/* Financial Hierarchy: Earnings -> Deductions & Advance -> Net Payable */}
                          <View>
                            <KeyValueRow
                              label="Basic Earned"
                              value={formatMinorUnits(item.basicEarnedPaise, activeCurrency)}
                            />
                            <KeyValueRow
                              label="Allowances"
                              value={formatMinorUnits(
                                entry.proratedAllowancesPaise,
                                activeCurrency
                              )}
                              valueTone="success"
                            />
                            <KeyValueRow
                              label="Overtime"
                              value={formatMinorUnits(item.overtimePayPaise, activeCurrency)}
                              valueTone="success"
                            />
                            <KeyValueRow
                              label="Gross Salary"
                              value={formatMinorUnits(item.grossPayPaise, activeCurrency)}
                              boldValue
                            />
                            {item.unpaidDeductionPaise > 0 ? (
                              <KeyValueRow
                                label="Unpaid Absence (Info)"
                                value={`-${formatMinorUnits(
                                  item.unpaidDeductionPaise,
                                  activeCurrency
                                )}`}
                                valueTone="warning"
                              />
                            ) : null}
                            <KeyValueRow
                              label="Std. Deductions"
                              value={`-${formatMinorUnits(
                                item.standardDeductionPaise,
                                activeCurrency
                              )}`}
                              valueTone="danger"
                            />
                            {item.controlledAdjustmentPaise !== 0 ? (
                              <KeyValueRow
                                label="Att. Corr. Adj."
                                value={formatMinorUnits(
                                  item.controlledAdjustmentPaise,
                                  activeCurrency
                                )}
                              />
                            ) : null}
                            {item.manualAdjustmentPaise !== 0 ? (
                              <KeyValueRow
                                label="Manual Adj."
                                value={formatMinorUnits(
                                  item.manualAdjustmentPaise,
                                  activeCurrency
                                )}
                              />
                            ) : null}
                            <KeyValueRow
                              label="Advance Deduction"
                              value={`-${formatMinorUnits(
                                item.advanceDeductionPaise,
                                activeCurrency
                              )}`}
                              valueTone={item.advanceDeductionPaise > 0 ? 'warning' : 'neutral'}
                            />
                            <KeyValueRow
                              label="Net Payable"
                              value={formatMinorUnits(item.netPayablePaise, activeCurrency)}
                              valueTone={item.netPayablePaise < 0 ? 'danger' : 'info'}
                              boldValue
                            />
                            <KeyValueRow
                              label="Paid / Remaining"
                              value={`${formatMinorUnits(item.paidPaise, activeCurrency)} / ${formatMinorUnits(
                                item.remainingPayablePaise,
                                activeCurrency
                              )}`}
                              valueTone={
                                item.remainingPayablePaise > 0 ? 'warning' : 'success'
                              }
                              showDivider={false}
                            />
                          </View>

                          {entry.item.status === 'REVERSED' && entry.item.reversalReason ? (
                            <ToastBanner
                              visible
                              tone="error"
                              title="Reversed"
                              message={entry.item.reversalReason}
                            />
                          ) : null}

                          {isDraft && !isArchived ? (
                            <AppButton
                              title="Edit Adj. / Manual OT / Advance Cap"
                              variant="outline"
                              size="md"
                              disabled={busy}
                              onPress={() => openEditDraftSheet(entry)}
                              testID={`payroll-edit-item-${item.id}`}
                            />
                          ) : null}

                          {isItemFinalized ? (
                            <View style={styles.btnPair}>
                              <View style={{ flex: 1 }}>
                                <AppButton
                                  title="View Payslip"
                                  variant="secondary"
                                  size="md"
                                  onPress={() =>
                                    navigation.navigate('SalarySlip', { payrollItemId: item.id })
                                  }
                                  testID={`payroll-view-slip-${item.id}`}
                                />
                              </View>
                              {!isArchived && item.remainingPayablePaise > 0 ? (
                                <View style={{ flex: 1 }}>
                                  <AppButton
                                    title="Pay Salary"
                                    variant="primary"
                                    size="md"
                                    disabled={busy}
                                    onPress={() => openPaySheet(entry)}
                                    testID={`payroll-pay-item-${item.id}`}
                                  />
                                </View>
                              ) : null}
                              {!isArchived ? (
                                <View style={{ flex: 0.9 }}>
                                  <AppButton
                                    title="Reverse"
                                    variant="ghost"
                                    size="md"
                                    disabled={busy}
                                    onPress={() => {
                                      setReversalError(null);
                                      setReversalReason('');
                                      setReversalTarget({
                                        kind: 'ITEM',
                                        payrollItemId: item.id,
                                        title: `Reverse Payroll for ${item.employeeNameSnapshot}?`,
                                      });
                                    }}
                                    testID={`payroll-reverse-item-${item.id}`}
                                  />
                                </View>
                              ) : null}
                            </View>
                          ) : item.status === 'REVERSED' ? (
                            <AppButton
                              title="View Reversed Payslip Audit"
                              variant="ghost"
                              size="md"
                              onPress={() =>
                                navigation.navigate('SalarySlip', { payrollItemId: item.id })
                              }
                              testID={`payroll-view-slip-${item.id}`}
                            />
                          ) : null}

                          {entry.payments.length > 0 ? (
                            <View
                              style={[
                                styles.segmentBox,
                                {
                                  backgroundColor: tokens.colors.surfaceAlt,
                                  borderColor: tokens.colors.border,
                                  borderRadius: tokens.radius.sm,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  color: tokens.colors.textSecondary,
                                  fontSize: tokens.typography.overlineXs.fontSize,
                                  fontWeight: '700',
                                }}
                              >
                                Salary Payouts ({entry.payments.length})
                              </Text>
                              {entry.payments.map((pay) => (
                                <View key={pay.id} style={styles.rowBetween}>
                                  <View style={{ flex: 1 }}>
                                    <Text
                                      style={{
                                        color:
                                          pay.status === 'REVERSED'
                                            ? tokens.colors.textMuted
                                            : tokens.colors.textPrimary,
                                        fontSize: tokens.typography.captionSm.fontSize,
                                        fontWeight: '600',
                                        fontVariant: ['tabular-nums'],
                                      }}
                                    >
                                      {formatMinorUnits(pay.amountPaise, activeCurrency)} ·{' '}
                                      {pay.paymentMethod} ·{' '}
                                      {formatDisplayIsoDate(pay.paymentDate)}
                                      {pay.status === 'REVERSED' ? ' (Reversed)' : ''}
                                    </Text>
                                    {pay.referenceNo ? (
                                      <Text
                                        style={{
                                          color: tokens.colors.textMuted,
                                          fontSize: tokens.typography.overlineXs.fontSize,
                                        }}
                                      >
                                        Ref: {pay.referenceNo}
                                      </Text>
                                    ) : null}
                                  </View>
                                  {!isArchived && pay.status === 'COMPLETED' ? (
                                    <AppButton
                                      title="Reverse Payout"
                                      size="md"
                                      variant="ghost"
                                      fullWidth={false}
                                      onPress={() => {
                                        setReversalError(null);
                                        setReversalReason('');
                                        setReversalTarget({
                                          kind: 'PAYMENT',
                                          salaryPaymentId: pay.id,
                                          title: `Reverse payout of ${formatMinorUnits(
                                            pay.amountPaise,
                                            activeCurrency
                                          )}?`,
                                        });
                                      }}
                                      testID={`payroll-reverse-payment-${pay.id}`}
                                    />
                                  ) : null}
                                </View>
                              ))}
                            </View>
                          ) : null}
                        </View>
                      </ListCard>
                    );
                  })
                )}

                {detail.ineligibleEmployees.length > 0 ? (
                  <ListCard padding="md">
                    <View style={{ gap: 6 }}>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.label.fontSize,
                          fontWeight: '700',
                        }}
                      >
                        Excluded Staff ({detail.ineligibleEmployees.length})
                      </Text>
                      {detail.ineligibleEmployees.map((ex) => (
                        <Text
                          key={ex.employeeId}
                          style={{
                            color: tokens.colors.textMuted,
                            fontSize: tokens.typography.captionSm.fontSize,
                          }}
                        >
                          • {ex.employeeName} ({ex.employeeCode}): {ex.reason}
                        </Text>
                      ))}
                    </View>
                  </ListCard>
                ) : null}
              </View>
            ) : (
              <View style={{ gap: tokens.spacing.mdCompact }} testID="payroll-summary-panel">
                <ListCard padding="md">
                  <SectionHeader title="Payroll Period Summary" />
                  <View style={{ marginTop: tokens.spacing.xs }}>
                    <KeyValueRow
                      label="Eligible Staff"
                      value={String(detail.totals.itemCount)}
                    />
                    <KeyValueRow
                      label="Gross Earnings"
                      value={formatMinorUnits(detail.totals.grossPayPaise, activeCurrency)}
                      boldValue
                    />
                    <KeyValueRow
                      label="Total Advance Recovered"
                      value={`-${formatMinorUnits(
                        detail.totals.advanceDeductionPaise,
                        activeCurrency
                      )}`}
                      valueTone="warning"
                    />
                    <KeyValueRow
                      label="Net Payable"
                      value={formatMinorUnits(detail.totals.netPayablePaise, activeCurrency)}
                      valueTone="info"
                      boldValue
                    />
                    <KeyValueRow
                      label="Paid to Date"
                      value={formatMinorUnits(detail.totals.paidPaise, activeCurrency)}
                      valueTone="success"
                    />
                    <KeyValueRow
                      label="Remaining Balance"
                      value={formatMinorUnits(
                        detail.totals.remainingPayablePaise,
                        activeCurrency
                      )}
                      valueTone={detail.totals.remainingPayablePaise > 0 ? 'warning' : 'success'}
                      showDivider={false}
                    />
                  </View>
                </ListCard>

                {!isArchived && isDraft ? (
                  <AppButton
                    title="Discard Draft Period"
                    variant="destructive"
                    disabled={busy}
                    onPress={() => setConfirmDiscardOpen(true)}
                    testID="payroll-discard-btn"
                  />
                ) : !isArchived &&
                  (detail.period.status === 'FINALIZED' ||
                    detail.period.status === 'PARTIALLY_PAID' ||
                    detail.period.status === 'FULLY_PAID') ? (
                  <AppButton
                    title="Reverse Entire Payroll Period"
                    variant="destructive"
                    disabled={busy}
                    onPress={() => {
                      setReversalError(null);
                      setReversalReason('');
                      setReversalTarget({
                        kind: 'PERIOD',
                        title: `Reverse "${detail.period.periodLabel}"?`,
                      });
                    }}
                    testID="payroll-reverse-period-btn"
                  />
                ) : null}
              </View>
            )}
          </View>
        )}
      </PageSurface>

      {/* Draft Adjustment / Manual OT / Advance Cap Sheet */}
      <PayrollDraftAdjustSheet
        entry={editingEntry}
        currencyCode={activeCurrency}
        minorDecimals={minorDecimals}
        busy={busy}
        manualAdjSign={manualAdjSign}
        onChangeAdjSign={setManualAdjSign}
        manualAdjAmountPaise={manualAdjAmountPaise}
        onChangeAdjAmountPaise={setManualAdjAmountPaise}
        manualOtPaise={manualOtPaise}
        onChangeManualOtPaise={setManualOtPaise}
        customAdvCapEnabled={customAdvCapEnabled}
        onChangeCustomAdvCapEnabled={setCustomAdvCapEnabled}
        customAdvCapPaise={customAdvCapPaise}
        onChangeCustomAdvCapPaise={setCustomAdvCapPaise}
        error={draftEditError}
        onDismissError={() => setDraftEditError(null)}
        onCancel={() => {
          if (!busy) {
            setDraftEditError(null);
            setEditingEntry(null);
          }
        }}
        onSubmit={() => {
          handleSaveDraftEdit().catch(() => undefined);
        }}
      />

      {/* Pay Salary Installment Sheet */}
      <PaySalarySheet
        entry={payingEntry}
        currencyCode={activeCurrency}
        minorDecimals={minorDecimals}
        busy={busy}
        amountPaise={payAmountPaise}
        onChangeAmountPaise={setPayAmountPaise}
        paymentDate={payDate}
        onChangePaymentDate={setPayDate}
        paymentMethod={payMethod}
        onChangePaymentMethod={setPayMethod}
        referenceNo={payRef}
        onChangeReferenceNo={setPayRef}
        notes={payNotes}
        onChangeNotes={setPayNotes}
        payMonthClosed={payMonthClosed}
        error={payError}
        onDismissError={() => setPayError(null)}
        onCancel={() => {
          if (!busy) {
            setPayError(null);
            setPayingEntry(null);
          }
        }}
        onSubmit={() => {
          handleSubmitPayment().catch(() => undefined);
        }}
      />

      {/* Reversal Reason Sheet */}
      <PayrollReversalSheet
        target={reversalTarget}
        reason={reversalReason}
        onChangeReason={setReversalReason}
        busy={busy}
        error={reversalError}
        onDismissError={() => setReversalError(null)}
        onCancel={() => {
          if (!busy) {
            setReversalError(null);
            setReversalTarget(null);
          }
        }}
        onConfirm={() => {
          handleExecuteReversal().catch(() => undefined);
        }}
      />

      <ConfirmationModal
        visible={confirmFinalizeOpen}
        tone="info"
        title="Finalize Payroll Period?"
        description="Finalizing freezes immutable salary snapshots, marks applied attendance adjustments as APPLIED, and deducts allocated salary advances atomically."
        confirmLabel="Finalize Now"
        cancelLabel="Review Draft"
        onCancel={() => setConfirmFinalizeOpen(false)}
        onConfirm={() => {
          handleConfirmFinalize().catch(() => undefined);
        }}
      />

      <ConfirmationModal
        visible={confirmDiscardOpen}
        tone="danger"
        title="Discard Unfinalized Draft?"
        description="This removes the draft payroll period cleanly (no advances or expenses were touched yet), freeing these dates for a new payroll run."
        confirmLabel="Discard Draft"
        cancelLabel="Keep Draft"
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          handleConfirmDiscard().catch(() => undefined);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  emptyWrap: {
    flex: 1,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  attBand: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  btnPair: {
    flexDirection: 'row',
    gap: 8,
  },
  warnBox: {
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  segmentBox: {
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  footerSecondary: {
    flex: 1,
  },
  footerPrimary: {
    flex: 1.5,
  },
});
