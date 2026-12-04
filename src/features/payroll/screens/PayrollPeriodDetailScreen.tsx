import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  PAYROLL_PAYMENT_METHODS,
  type PaymentMethod,
  type PayrollItemDetailEntry,
  type PayrollPeriodDetailResult,
  type PayrollStatus,
} from '@features/payroll/domain/payrollPolicy';
import { formatStandardWorkMinutesLabel, getSalaryTypeLabel } from '@features/salary/domain/salaryPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  ConfirmationModal,
  CurrencyInput,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  SelectDropdown,
  StatusPill,
  ToastBanner,
  type SelectOption,
} from '@shared/components';
import {
  formatDisplayIsoDate,
  getHumanStatusMeta,
  type UiStatusTone,
} from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PayrollPeriodDetail'>;

const PAYMENT_METHOD_OPTIONS: Array<SelectOption<PaymentMethod>> = [
  { value: 'CASH', label: 'Cash Drawer' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK', label: 'Bank Transfer' },
  { value: 'CARD', label: 'Card' },
];

function resolvePayrollBadge(status: PayrollStatus): { label: string; tone: UiStatusTone } {
  if (status === 'CANCELLED') return { label: 'Cancelled', tone: 'neutral' };
  if (status === 'REVERSED') return { label: 'Reversed', tone: 'danger' };
  return getHumanStatusMeta(status);
}

export function PayrollPeriodDetailScreen({ route, navigation }: Props) {
  const { periodId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const minorDecimals = activeCurrency === 'JPY' ? 0 : 2;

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
  const [manualAdjAmountPaise, setManualAdjAmountPaise] = useState<MoneyPaise | null>(toMoneyPaise(0));
  const [manualOtPaise, setManualOtPaise] = useState<MoneyPaise | null>(toMoneyPaise(0));
  const [customAdvCapEnabled, setCustomAdvCapEnabled] = useState(false);
  const [customAdvCapPaise, setCustomAdvCapPaise] = useState<MoneyPaise | null>(toMoneyPaise(0));
  const [advanceCapsByEmployeeId, setAdvanceCapsByEmployeeId] = useState<Record<string, number>>({});

  // Pay Salary installment sheet
  const [payingEntry, setPayingEntry] = useState<PayrollItemDetailEntry | null>(null);
  const [payAmountPaise, setPayAmountPaise] = useState<MoneyPaise | null>(null);
  const [payDate, setPayDate] = useState<string>(todayLocalBusinessDate());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('BANK');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Reversal modal (payment, item, or period)
  const [reversalTarget, setReversalTarget] = useState<
    | { kind: 'PAYMENT'; salaryPaymentId: string; title: string }
    | { kind: 'ITEM'; payrollItemId: string; title: string }
    | { kind: 'PERIOD'; title: string }
    | null
  >(null);
  const [reversalReason, setReversalReason] = useState('');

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
    const unsub = navigation.addListener('focus', () => {
      loadDetail().catch(() => undefined);
    });
    return unsub;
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update draft item.');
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
    setPayingEntry(entry);
    setPayAmountPaise(entry.item.remainingPayablePaise);
    setPayDate(todayLocalBusinessDate());
    setPayMethod(PAYROLL_PAYMENT_METHODS[2]); // BANK default, changeable cleanly
    setPayRef('');
    setPayNotes('');
  };

  const handleSubmitPayment = async () => {
    if (busy || !payingEntry) return;
    if (payAmountPaise === null || payAmountPaise <= 0) {
      setErrorMsg('Enter a salary payment amount greater than zero.');
      return;
    }
    setBusy(true);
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record salary payout.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteReversal = async () => {
    if (busy || !detail || !reversalTarget) return;
    if (!reversalReason.trim()) {
      setErrorMsg('A clear reversal reason is required.');
      return;
    }
    setBusy(true);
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete reversal.');
    } finally {
      setBusy(false);
    }
  };

  const isDraft =
    detail?.period.status === 'DRAFT' || detail?.period.status === 'CALCULATED';
  const isArchived = detail?.isArchivedBusiness ?? false;
  const closedMonthSet = new Set(detail?.closedMonths ?? []);
  const payMonthClosed = closedMonthSet.has(payDate.slice(0, 7) as PeriodMonth);
  const canFinalize =
    Boolean(isDraft && !isArchived && detail && detail.items.length > 0 && allBlockedReasons.length === 0);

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
            {detail?.period.periodLabel ?? 'Payroll Run'}
          </Text>
          {detail ? (
            <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
              {formatDisplayIsoDate(detail.period.periodStartDate)} –{' '}
              {formatDisplayIsoDate(detail.period.periodEndDate)}
            </Text>
          ) : null}
        </View>

        <View style={{ minWidth: 64, alignItems: 'flex-end' }}>
          {detail ? (
            <StatusPill
              label={
                resolvePayrollBadge(
                  detail.period.status === 'CANCELLED' &&
                    detail.items.some((i) => i.item.status === 'REVERSED')
                    ? 'REVERSED'
                    : detail.period.status
                ).label
              }
              tone={
                resolvePayrollBadge(
                  detail.period.status === 'CANCELLED' &&
                    detail.items.some((i) => i.item.status === 'REVERSED')
                    ? 'REVERSED'
                    : detail.period.status
                ).tone
              }
            />
          ) : null}
        </View>
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
          <LoadingSkeleton variant="metric" count={2} />
          <LoadingSkeleton variant="listRow" count={4} />
        </View>
      ) : !detail ? (
        <View style={{ flex: 1, justifyContent: 'center', padding: tokens.spacing.md }}>
          <EmptyState
            title="Payroll Period Unavailable"
            description={errorMsg ?? 'Could not load this payroll period.'}
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.md,
            paddingBottom: tokens.spacing.xl,
          }}
          keyboardShouldPersistTaps="handled"
        >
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

          {/* Period Totals & Controls */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                  Period Summary ({detail.totals.itemCount} Staff)
                </Text>
                {detail.period.finalizedAtUtc ? (
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                    Finalized {formatDisplayIsoDate(detail.period.finalizedAtUtc.slice(0, 10))}
                  </Text>
                ) : null}
              </View>

              <View style={styles.totalsGrid}>
                <TotalBox
                  label="Gross Pay"
                  value={formatMinorUnits(detail.totals.grossPayPaise, activeCurrency)}
                />
                <TotalBox
                  label="Adv. Deducted"
                  value={formatMinorUnits(detail.totals.advanceDeductionPaise, activeCurrency)}
                />
                <TotalBox
                  label="Net Payable"
                  value={formatMinorUnits(detail.totals.netPayablePaise, activeCurrency)}
                />
                <TotalBox
                  label="Paid"
                  value={formatMinorUnits(detail.totals.paidPaise, activeCurrency)}
                />
                <TotalBox
                  label="Remaining"
                  value={formatMinorUnits(detail.totals.remainingPayablePaise, activeCurrency)}
                />
              </View>

              {allBlockedReasons.length > 0 && isDraft ? (
                <ToastBanner
                  visible
                  tone="warning"
                  title="Action Needed Before Finalizing"
                  message={allBlockedReasons[0]}
                />
              ) : null}

              {!isArchived && isDraft ? (
                <View style={{ gap: 8 }}>
                  <View style={styles.btnPair}>
                    <View style={{ flex: 1 }}>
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
                    <View style={{ flex: 1 }}>
                      <AppButton
                        title="Finalize Payroll"
                        variant="primary"
                        disabled={!canFinalize || busy}
                        onPress={() => setConfirmFinalizeOpen(true)}
                        testID="payroll-finalize-btn"
                      />
                    </View>
                  </View>
                  <AppButton
                    title="Discard Draft Period"
                    variant="ghost"
                    disabled={busy}
                    onPress={() => setConfirmDiscardOpen(true)}
                    testID="payroll-discard-btn"
                  />
                </View>
              ) : !isArchived &&
                (detail.period.status === 'FINALIZED' ||
                  detail.period.status === 'PARTIALLY_PAID' ||
                  detail.period.status === 'FULLY_PAID') ? (
                <AppButton
                  title="Reverse Entire Payroll Period"
                  variant="destructive"
                  disabled={busy}
                  onPress={() => {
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
          </ListCard>

          {/* Employee Payroll Cards */}
          {detail.items.length === 0 ? (
            <EmptyState
              title="No Eligible Employees"
              description="No active or in-range staff had configured salary structures covering these dates."
            />
          ) : (
            detail.items.map((entry) => {
              const { item } = entry;
              const itemBadge = resolvePayrollBadge(item.status);
              const isItemFinalized =
                item.status === 'FINALIZED' ||
                item.status === 'PARTIALLY_PAID' ||
                item.status === 'FULLY_PAID';

              return (
                <ListCard key={item.id} padding="md">
                  <View style={{ gap: 10 }}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: 16,
                            fontWeight: '700',
                          }}
                        >
                          {item.employeeNameSnapshot}
                        </Text>
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                          {item.employeeCodeSnapshot} · {getSalaryTypeLabel(item.salaryTypeSnapshot)} ·{' '}
                          {formatStandardWorkMinutesLabel(item.standardWorkMinutesSnapshot)}
                        </Text>
                      </View>
                      <StatusPill label={itemBadge.label} tone={itemBadge.tone} />
                    </View>

                    {/* Attendance summary */}
                    <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                      Present {item.presentDays} · Absent {item.absentDays} · Half {item.halfDays} ·
                      Paid Leave {item.paidLeaveDays} · Unpaid Leave {item.unpaidLeaveDays} · Hol{' '}
                      {item.holidayDays} · OT {item.overtimeMinutes}m
                    </Text>

                    {/* Unmarked days highlight (W3-Q6) */}
                    {entry.unmarkedActiveDates.length > 0 && isDraft ? (
                      <View
                        style={[
                          styles.warnBox,
                          {
                            backgroundColor: tokens.colors.surfaceElevated,
                            borderColor: tokens.colors.warning,
                            borderRadius: tokens.radius.md,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{ color: tokens.colors.warning, fontSize: 12, fontWeight: '700' }}
                          >
                            {entry.unmarkedActiveDates.length} Unmarked Active Day(s)
                          </Text>
                          <Text style={{ color: tokens.colors.textSecondary, fontSize: 11 }}>
                            First: {formatDisplayIsoDate(entry.unmarkedActiveDates[0])}
                            {entry.hasMonthlySegment ? ' (Required for Monthly finalization)' : ''}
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

                    {/* Mid-period salary revision segments (W3-F7-Q1 / W3-F7-Q2) */}
                    {entry.segments.length > 1 ? (
                      <View
                        style={[
                          styles.segmentBox,
                          {
                            backgroundColor: tokens.colors.surfaceElevated,
                            borderColor: tokens.colors.border,
                            borderRadius: tokens.radius.sm,
                          },
                        ]}
                      >
                        <Text
                          style={{ color: tokens.colors.primary, fontSize: 11, fontWeight: '700' }}
                        >
                          Mid-Period Revision Split ({entry.segments.length} segments)
                        </Text>
                        {entry.segments.map((seg, idx) => (
                          <Text
                            key={`${seg.versionNumber}-${seg.segmentStartDate}-${idx}`}
                            style={{ color: tokens.colors.textSecondary, fontSize: 11 }}
                          >
                            v{seg.versionNumber} ({formatDisplayIsoDate(seg.segmentStartDate)} –{' '}
                            {formatDisplayIsoDate(seg.segmentEndDate)}, {seg.activeDays}/
                            {seg.daysInMonth}d): Base{' '}
                            {formatMinorUnits(seg.basicEarnedPaise, activeCurrency)}
                          </Text>
                        ))}
                      </View>
                    ) : null}

                    {/* Money Breakdown */}
                    <View style={styles.totalsGrid}>
                      <TotalBox
                        label="Basic Earned"
                        value={formatMinorUnits(item.basicEarnedPaise, activeCurrency)}
                      />
                      <TotalBox
                        label="Allowances"
                        value={formatMinorUnits(entry.proratedAllowancesPaise, activeCurrency)}
                      />
                      <TotalBox
                        label="Overtime"
                        value={formatMinorUnits(item.overtimePayPaise, activeCurrency)}
                      />
                      <TotalBox
                        label="Std. Ded."
                        value={formatMinorUnits(item.standardDeductionPaise, activeCurrency)}
                      />
                      {item.controlledAdjustmentPaise !== 0 ? (
                        <TotalBox
                          label="Att. Corr. Adj."
                          value={formatMinorUnits(item.controlledAdjustmentPaise, activeCurrency)}
                        />
                      ) : null}
                      {item.manualAdjustmentPaise !== 0 ? (
                        <TotalBox
                          label="Manual Adj."
                          value={formatMinorUnits(item.manualAdjustmentPaise, activeCurrency)}
                        />
                      ) : null}
                      <TotalBox
                        label="Advance Ded."
                        value={formatMinorUnits(item.advanceDeductionPaise, activeCurrency)}
                      />
                      <TotalBox
                        label="Net Payable"
                        value={formatMinorUnits(item.netPayablePaise, activeCurrency)}
                        highlightColor={
                          item.netPayablePaise < 0 ? tokens.colors.error : tokens.colors.primary
                        }
                      />
                      <TotalBox
                        label="Paid / Rem."
                        value={`${formatMinorUnits(item.paidPaise, activeCurrency)} / ${formatMinorUnits(
                          item.remainingPayablePaise,
                          activeCurrency
                        )}`}
                      />
                    </View>

                    {entry.item.status === 'REVERSED' && entry.item.reversalReason ? (
                      <Text style={{ color: tokens.colors.error, fontSize: 11 }}>
                        Reversed: {entry.item.reversalReason}
                      </Text>
                    ) : null}

                    {/* Draft edit button */}
                    {isDraft && !isArchived ? (
                      <AppButton
                        title="Edit Adj. / Manual OT / Advance Cap"
                        variant="outline"
                        size="md"
                        disabled={busy}
                        onPress={() => openEditDraftSheet(entry)}
                      />
                    ) : null}

                    {/* Finalized / Payout actions */}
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
                            />
                          </View>
                        ) : null}
                        {!isArchived ? (
                          <View style={{ flex: 1 }}>
                            <AppButton
                              title="Reverse"
                              variant="ghost"
                              size="md"
                              disabled={busy}
                              onPress={() => {
                                setReversalReason('');
                                setReversalTarget({
                                  kind: 'ITEM',
                                  payrollItemId: item.id,
                                  title: `Reverse Payroll for ${item.employeeNameSnapshot}?`,
                                });
                              }}
                            />
                          </View>
                        ) : null}
                      </View>
                    ) : item.status === 'REVERSED' ? (
                      <AppButton
                        title="View Reversed Payslip Audit"
                        variant="ghost"
                        size="md"
                        onPress={() => navigation.navigate('SalarySlip', { payrollItemId: item.id })}
                      />
                    ) : null}

                    {/* Installment Payout History */}
                    {entry.payments.length > 0 ? (
                      <View
                        style={[
                          styles.segmentBox,
                          {
                            backgroundColor: tokens.colors.surfaceElevated,
                            borderColor: tokens.colors.border,
                            borderRadius: tokens.radius.sm,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: tokens.colors.textSecondary,
                            fontSize: 11,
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
                                  fontSize: 12,
                                  fontWeight: '600',
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {formatMinorUnits(pay.amountPaise, activeCurrency)} ·{' '}
                                {pay.paymentMethod} · {formatDisplayIsoDate(pay.paymentDate)}
                                {pay.status === 'REVERSED' ? ' (Reversed)' : ''}
                              </Text>
                              {pay.referenceNo ? (
                                <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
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
                  style={{ color: tokens.colors.textSecondary, fontSize: 13, fontWeight: '700' }}
                >
                  Excluded Staff ({detail.ineligibleEmployees.length})
                </Text>
                {detail.ineligibleEmployees.map((ex) => (
                  <Text key={ex.employeeId} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                    • {ex.employeeName} ({ex.employeeCode}): {ex.reason}
                  </Text>
                ))}
              </View>
            </ListCard>
          ) : null}
        </ScrollView>
      )}

      {/* Draft Adjustment / Manual OT / Advance Cap Sheet */}
      <BottomSheetModal
        visible={Boolean(editingEntry)}
        title={
          editingEntry
            ? `Adjust Draft — ${editingEntry.item.employeeNameSnapshot}`
            : 'Adjust Draft'
        }
        onClose={() => {
          if (!busy) setEditingEntry(null);
        }}
      >
        {editingEntry ? (
          <View style={{ gap: 12 }}>
            <View style={styles.btnPair}>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="+ Bonus / Addition"
                  size="md"
                  variant={manualAdjSign === 'ADD' ? 'primary' : 'outline'}
                  onPress={() => setManualAdjSign('ADD')}
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="- Deduction"
                  size="md"
                  variant={manualAdjSign === 'DEDUCT' ? 'destructive' : 'outline'}
                  onPress={() => setManualAdjSign('DEDUCT')}
                />
              </View>
            </View>

            <CurrencyInput
              label={`Manual Adjustment (${manualAdjSign === 'ADD' ? 'Bonus' : 'Deduction'})`}
              amountPaise={manualAdjAmountPaise}
              onChangePaise={setManualAdjAmountPaise}
              currencyCode={activeCurrency}
              minorUnitsDecimals={minorDecimals}
              allowZero
            />

            {editingEntry.item.overtimeRateTypeSnapshot === 'MANUAL' ? (
              <CurrencyInput
                label={`Manual Overtime Pay (${editingEntry.item.overtimeMinutes} logged mins)`}
                amountPaise={manualOtPaise}
                onChangePaise={setManualOtPaise}
                currencyCode={activeCurrency}
                minorUnitsDecimals={minorDecimals}
                allowZero
              />
            ) : null}

            {editingEntry.openAdvances.length > 0 ? (
              <View style={{ gap: 8 }}>
                <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                  Open Advances Total:{' '}
                  {formatMinorUnits(
                    toMoneyPaise(
                      editingEntry.openAdvances.reduce((s, a) => s + a.outstandingPaise, 0)
                    ),
                    activeCurrency
                  )}
                </Text>
                <View style={styles.btnPair}>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Auto FIFO"
                      size="md"
                      variant={!customAdvCapEnabled ? 'primary' : 'outline'}
                      onPress={() => setCustomAdvCapEnabled(false)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Custom Cap"
                      size="md"
                      variant={customAdvCapEnabled ? 'primary' : 'outline'}
                      onPress={() => setCustomAdvCapEnabled(true)}
                    />
                  </View>
                </View>
                {customAdvCapEnabled ? (
                  <CurrencyInput
                    label="Maximum Advance Deduction Cap"
                    amountPaise={customAdvCapPaise}
                    onChangePaise={setCustomAdvCapPaise}
                    currencyCode={activeCurrency}
                    minorUnitsDecimals={minorDecimals}
                    allowZero
                  />
                ) : null}
              </View>
            ) : null}

            <AppButton
              title={busy ? 'Updating...' : 'Apply to Draft'}
              loading={busy}
              onPress={() => {
                handleSaveDraftEdit().catch(() => undefined);
              }}
            />
          </View>
        ) : null}
      </BottomSheetModal>

      {/* Pay Salary Installment Sheet */}
      <BottomSheetModal
        visible={Boolean(payingEntry)}
        title={
          payingEntry
            ? `Pay Salary — ${payingEntry.item.employeeNameSnapshot}`
            : 'Pay Salary'
        }
        onClose={() => {
          if (!busy) setPayingEntry(null);
        }}
      >
        {payingEntry ? (
          <View style={{ gap: 12 }}>
            <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
              Remaining Balance:{' '}
              {formatMinorUnits(payingEntry.item.remainingPayablePaise, activeCurrency)}
            </Text>

            {payMonthClosed ? (
              <ToastBanner
                visible
                tone="warning"
                title="Closed Accounting Month (OD-007)"
                message={`Period ${payDate.slice(0, 7)} is closed. Pick a date in an open month or reopen ${payDate.slice(0, 7)} in Month Close (SCR-21).`}
              />
            ) : null}

            <CurrencyInput
              label="Installment Amount"
              amountPaise={payAmountPaise}
              onChangePaise={setPayAmountPaise}
              currencyCode={activeCurrency}
              minorUnitsDecimals={minorDecimals}
              allowZero={false}
              required
            />

            <DatePickerField
              label="Payment Date"
              valueIsoDate={payDate}
              onChangeIsoDate={setPayDate}
              required
            />

            <SelectDropdown
              label="Payment Method"
              value={payMethod}
              options={PAYMENT_METHOD_OPTIONS}
              onSelect={setPayMethod}
              required
            />

            <AppInput
              label="Reference No. (Optional)"
              value={payRef}
              onChangeText={setPayRef}
              placeholder="UPI / NEFT / Voucher #"
            />

            <AppInput
              label="Notes (Optional)"
              value={payNotes}
              onChangeText={setPayNotes}
              placeholder="Installment note"
            />

            <AppButton
              title={busy ? 'Recording Payout...' : 'Confirm Salary Payout'}
              loading={busy}
              disabled={payMonthClosed}
              onPress={() => {
                handleSubmitPayment().catch(() => undefined);
              }}
            />
          </View>
        ) : null}
      </BottomSheetModal>

      {/* Reversal Reason Sheet */}
      <BottomSheetModal
        visible={Boolean(reversalTarget)}
        title={reversalTarget?.title ?? 'Confirm Reversal'}
        onClose={() => {
          if (!busy) setReversalTarget(null);
        }}
      >
        <View style={{ gap: 12 }}>
          <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            Audit history is never deleted. Reversal restores linked advances/adjustments and marks
            any completed payouts/expenses REVERSED (blocked if payouts fall in a Closed month per
            W3-F7-Q3).
          </Text>
          <AppInput
            label="Reversal Reason"
            value={reversalReason}
            onChangeText={setReversalReason}
            placeholder="Explain why this payroll record is being reversed"
            required
          />
          <AppButton
            title={busy ? 'Reversing...' : 'Confirm Reversal'}
            variant="destructive"
            loading={busy}
            onPress={() => {
              handleExecuteReversal().catch(() => undefined);
            }}
          />
        </View>
      </BottomSheetModal>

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
    </SafeAreaView>
  );
}

function TotalBox({
  label,
  value,
  highlightColor,
}: {
  label: string;
  value: string;
  highlightColor?: string;
}) {
  const { tokens } = useAppTheme();
  return (
    <View style={styles.totalBox}>
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>{label}</Text>
      <Text
        style={{
          color: highlightColor ?? tokens.colors.textPrimary,
          fontSize: 13,
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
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
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  btnPair: {
    flexDirection: 'row',
    gap: 8,
  },
  totalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  totalBox: {
    minWidth: '45%',
    gap: 2,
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
});
