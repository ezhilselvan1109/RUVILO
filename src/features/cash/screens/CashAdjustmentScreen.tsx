import { useCallback, useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  CASH_ADJUSTMENT_TYPE_META,
  getCashAdjustmentTypeLabel,
  getLockedDirectionForType,
  type CashAdjustmentDetailRecord,
  type CashAdjustmentListItem,
  type CashAdjustmentType,
  type CashDirection,
} from '@features/cash/domain/cashPolicy';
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
  MetricCard,
  StatusPill,
  ToastBanner,
  TransactionRow,
} from '@shared/components';
import { formatDisplayIsoDate, formatSignedCurrency } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'CashAdjustment'>;

export function CashAdjustmentScreen({ navigation, route }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

  const [loading, setLoading] = useState(true);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [items, setItems] = useState<CashAdjustmentListItem[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [hasActiveOpening, setHasActiveOpening] = useState(false);
  const [physicalCashPaise, setPhysicalCashPaise] = useState<MoneyPaise>(toMoneyPaise(0));
  const [closedMonths, setClosedMonths] = useState<Set<string>>(new Set());
  const [showReversed, setShowReversed] = useState(true);

  // Entry form state
  const [formType, setFormType] = useState<CashAdjustmentType>(
    route.params?.initialType ?? 'OPENING_BALANCE'
  );
  const [formDirection, setFormDirection] = useState<CashDirection>('INFLOW');
  const [formAmountPaise, setFormAmountPaise] = useState<MoneyPaise | null>(null);
  const [formDate, setFormDate] = useState<string>(todayLocalBusinessDate());
  const [formNotes, setFormNotes] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);

  // Detail & Reversal / Reverse & Replace modal state
  const [selectedDetail, setSelectedDetail] = useState<CashAdjustmentDetailRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [replaceMode, setReplaceMode] = useState(false);
  const [repType, setRepType] = useState<CashAdjustmentType>('OWNER_DEPOSIT');
  const [repDirection, setRepDirection] = useState<CashDirection>('INFLOW');
  const [repAmountPaise, setRepAmountPaise] = useState<MoneyPaise | null>(null);
  const [repDate, setRepDate] = useState<string>(todayLocalBusinessDate());
  const [repNotes, setRepNotes] = useState('');
  const [confirmReverseOpen, setConfirmReverseOpen] = useState(false);
  const [reverseBusy, setReverseBusy] = useState(false);

  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  const loadData = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setItems([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const res = await getAppContainer().cashUseCases.listCashAdjustments({
        includeReversed: showReversed,
      });
      setIsArchivedBusiness(res.isArchivedBusiness);
      setItems(res.items);
      setActiveCount(res.activeCount);
      setHasActiveOpening(res.hasActiveOpeningBalance);
      setPhysicalCashPaise(res.physicalCashBalancePaise);
      setClosedMonths(new Set(res.closedPeriodMonths));
      if (res.hasActiveOpeningBalance && !route.params?.initialType) {
        setFormType((prev) => (prev === 'OPENING_BALANCE' ? 'OWNER_DEPOSIT' : prev));
      }
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Cash Adjustments',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, showReversed, route.params?.initialType]);

  useEffect(() => {
    loadData().catch(() => undefined);
  }, [loadData]);

  // Keep locked directions aligned on type change
  useEffect(() => {
    const locked = getLockedDirectionForType(formType);
    if (locked !== null) {
      setFormDirection(locked);
    }
  }, [formType]);

  useEffect(() => {
    const locked = getLockedDirectionForType(repType);
    if (locked !== null) {
      setRepDirection(locked);
    }
  }, [repType]);

  const handleSave = async () => {
    if (saveBusy) return;
    if (!formAmountPaise || formAmountPaise <= 0) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Invalid Amount',
        message: 'Enter a valid cash amount greater than zero.',
      });
      return;
    }

    setSaveBusy(true);
    try {
      const saved = await getAppContainer().cashUseCases.recordCashAdjustment({
        adjustmentType: formType,
        direction: formDirection,
        paymentMethod: 'CASH',
        amountPaise: formAmountPaise,
        adjustmentDate: formDate,
        notes: formNotes,
      });

      setFormAmountPaise(null);
      setFormNotes('');
      await loadData();
      setToast({
        visible: true,
        tone: 'success',
        title: `${getCashAdjustmentTypeLabel(saved.adjustmentType)} Saved`,
        message: 'Physical Cash Balance updated (excluded from Operating Surplus & Cash-Basis Net Profit).',
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Save Cash Adjustment',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaveBusy(false);
    }
  };

  const handleSelectRow = async (item: CashAdjustmentListItem) => {
    setDetailLoading(true);
    try {
      const detail = await getAppContainer().cashUseCases.getCashAdjustmentDetail(item.id);
      setSelectedDetail(detail);
      setReverseReason('');
      setReplaceMode(false);
      setRepType(detail.adjustmentType);
      setRepDirection(detail.direction);
      setRepAmountPaise(detail.amountPaise);
      setRepDate(todayLocalBusinessDate());
      setRepNotes(detail.notes ?? '');
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Adjustment Detail',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleConfirmReverse = async () => {
    if (!selectedDetail || reverseBusy) return;
    if (!reverseReason.trim()) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Audit Reason Required',
        message: 'Provide a written reason before reversing a cash adjustment (OD-007).',
      });
      setConfirmReverseOpen(false);
      return;
    }
    if (replaceMode && (!repAmountPaise || repAmountPaise <= 0)) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Invalid Replacement Amount',
        message: 'Enter a valid replacement amount greater than zero.',
      });
      setConfirmReverseOpen(false);
      return;
    }

    setReverseBusy(true);
    try {
      await getAppContainer().cashUseCases.reverseCashAdjustment(selectedDetail.id, {
        reason: reverseReason,
        replacement: replaceMode
          ? {
              adjustmentType: repType,
              direction: repDirection,
              paymentMethod: 'CASH',
              amountPaise: repAmountPaise as MoneyPaise,
              adjustmentDate: repDate,
              notes: repNotes,
            }
          : undefined,
      });

      setConfirmReverseOpen(false);
      setSelectedDetail(null);
      await loadData();
      setToast({
        visible: true,
        tone: 'success',
        title: replaceMode ? 'Adjustment Reversed & Replaced' : 'Cash Adjustment Reversed',
        message: 'Audit trail recorded and Physical Cash Balance recalculated.',
      });
    } catch (err) {
      setConfirmReverseOpen(false);
      setToast({
        visible: true,
        tone: 'error',
        title: 'Reversal Blocked',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setReverseBusy(false);
    }
  };

  const selectedDateClosedMonth = formDate.length >= 7 && closedMonths.has(formDate.slice(0, 7));
  const lockedFormDirection = getLockedDirectionForType(formType);
  const lockedRepDirection = getLockedDirectionForType(repType);
  const isNegativeBalance = physicalCashPaise < 0;

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
    >
      {/* Top Bar */}
      <View
        style={[
          styles.headerBar,
          { backgroundColor: tokens.colors.surface, borderBottomColor: tokens.colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to Money Overview"
          onPress={() => navigation.goBack()}
          style={[styles.backBtn, { minHeight: tokens.minTouchTargetDp }]}
          testID="cash-adjustment-back-btn"
        >
          <Text style={{ color: tokens.colors.primary, fontSize: 16, fontWeight: '700' }}>
            ← Back
          </Text>
        </Pressable>

        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={1}
            style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}
          >
            Cash Adjustments
          </Text>
          <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            {activeBusinessName ?? 'Business'} · CASH Drawer Only ({activeCurrency})
          </Text>
        </View>

        <StatusPill label="Cash Only" tone="success" />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'android' ? undefined : 'padding'}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.md,
            paddingBottom: 36,
          }}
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

          {/* OD-014 Non-P&L Notice */}
          <ToastBanner
            visible
            tone="info"
            title="Excluded from Operating Surplus & Cash-Basis Net Profit (OD-014)"
            message="Opening cash, owner till deposits, withdrawals, and drawer corrections strictly adjust physical CASH only and never change business P&L."
          />

          {isArchivedBusiness ? (
            <ToastBanner
              visible
              tone="warning"
              title="Archived Business (OD-001)"
              message="This business is read-only. Historical cash drawer entries can be inspected, not added or reversed."
            />
          ) : null}

          {isNegativeBalance ? (
            <ToastBanner
              visible
              tone="warning"
              title="Negative Physical Cash Balance"
              message={`Current drawer balance is ${formatMinorUnits(physicalCashPaise, activeCurrency)}. Record Opening Cash Balance or an Owner Deposit if cash is physically present.`}
            />
          ) : null}

          {loading ? (
            <LoadingSkeleton variant="detail" count={2} />
          ) : (
            <>
              <MetricCard
                title="Physical Cash Balance"
                formattedAmount={formatMinorUnits(physicalCashPaise, activeCurrency)}
                subtitle={`${activeCount} active cash adjustment${activeCount === 1 ? '' : 's'} · Opening Cash: ${hasActiveOpening ? 'Set (Active)' : 'Not Set'}`}
                badgeText={isNegativeBalance ? 'Below Zero' : 'Cash Drawer'}
                badgeTone={isNegativeBalance ? 'warning' : 'success'}
                accentColor={isNegativeBalance ? tokens.colors.warning : tokens.colors.channels.cash}
                testID="cash-adjustment-balance-card"
              />

              {/* Add Cash Drawer Movement Form */}
              {!isArchivedBusiness ? (
                <ListCard padding="md">
                  <View style={{ gap: 12 }}>
                    <View style={styles.rowBetween}>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 16,
                          fontWeight: '700',
                        }}
                      >
                        Record Cash Drawer Movement
                      </Text>
                      <StatusPill label="CASH Only" tone="neutral" />
                    </View>

                    {/* Adjustment Type Selector */}
                    <View style={{ gap: 6 }}>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: 13,
                          fontWeight: '600',
                        }}
                      >
                        Adjustment Type *
                      </Text>
                      <View style={styles.chipWrap}>
                        {CASH_ADJUSTMENT_TYPE_META.map((opt) => {
                          const selected = formType === opt.value;
                          return (
                            <Pressable
                              key={opt.value}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              testID={`cash-type-${opt.value}`}
                              onPress={() => setFormType(opt.value)}
                              style={[
                                styles.chip,
                                {
                                  minHeight: tokens.minTouchTargetDp,
                                  borderRadius: tokens.radius.pill,
                                  borderColor: selected
                                    ? tokens.colors.primary
                                    : tokens.colors.border,
                                  backgroundColor: selected
                                    ? tokens.colors.surfaceElevated
                                    : tokens.colors.surface,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  color: selected
                                    ? tokens.colors.primary
                                    : tokens.colors.textPrimary,
                                  fontSize: 13,
                                  fontWeight: selected ? '700' : '600',
                                }}
                              >
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                        {
                          CASH_ADJUSTMENT_TYPE_META.find((m) => m.value === formType)
                            ?.helperText
                        }
                      </Text>
                    </View>

                    {formType === 'OPENING_BALANCE' && hasActiveOpening ? (
                      <ToastBanner
                        visible
                        tone="warning"
                        title="Active Opening Cash Already Exists"
                        message="Only one active Opening Cash Balance is permitted per business. Tap your active Opening Cash entry below to Reverse & Replace it."
                      />
                    ) : null}

                    {/* Direction Indicator / Toggle */}
                    <View style={{ gap: 6 }}>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: 13,
                          fontWeight: '600',
                        }}
                      >
                        Cash Flow Direction *
                      </Text>
                      {lockedFormDirection !== null ? (
                        <View
                          style={[
                            styles.lockedDirBox,
                            {
                              borderColor: tokens.colors.border,
                              backgroundColor: tokens.colors.surfaceElevated,
                              borderRadius: tokens.radius.md,
                            },
                          ]}
                        >
                          <StatusPill
                            label={
                              lockedFormDirection === 'INFLOW'
                                ? '+ Cash Inflow (Locked)'
                                : '− Cash Outflow (Locked)'
                            }
                            tone={lockedFormDirection === 'INFLOW' ? 'success' : 'danger'}
                          />
                          <Text style={{ color: tokens.colors.textMuted, fontSize: 12, flex: 1 }}>
                            Direction is locked for {getCashAdjustmentTypeLabel(formType)}
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.rowGap}>
                          {(['INFLOW', 'OUTFLOW'] as const).map((dir) => {
                            const selected = formDirection === dir;
                            return (
                              <Pressable
                                key={dir}
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                                testID={`cash-dir-${dir}`}
                                onPress={() => setFormDirection(dir)}
                                style={[
                                  styles.dirChip,
                                  {
                                    minHeight: tokens.minTouchTargetDp,
                                    borderRadius: tokens.radius.md,
                                    borderColor: selected
                                      ? dir === 'INFLOW'
                                        ? tokens.colors.success
                                        : tokens.colors.error
                                      : tokens.colors.border,
                                    backgroundColor: selected
                                      ? tokens.colors.surfaceElevated
                                      : tokens.colors.surface,
                                  },
                                ]}
                              >
                                <Text
                                  style={{
                                    color: selected
                                      ? dir === 'INFLOW'
                                        ? tokens.colors.success
                                        : tokens.colors.error
                                      : tokens.colors.textPrimary,
                                    fontSize: 13,
                                    fontWeight: '700',
                                  }}
                                >
                                  {dir === 'INFLOW' ? '+ Inflow (Count Up)' : '− Outflow (Shortage)'}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      )}
                    </View>

                    <CurrencyInput
                      label="Amount"
                      amountPaise={formAmountPaise}
                      onChangePaise={setFormAmountPaise}
                      currencyCode={activeCurrency}
                      allowZero={false}
                      required
                      testID="cash-adjustment-amount-input"
                    />

                    <DatePickerField
                      label="Adjustment Date"
                      valueIsoDate={formDate}
                      onChangeIsoDate={setFormDate}
                      required
                      error={
                        selectedDateClosedMonth
                          ? `Month ${formDate.slice(0, 7)} is CLOSED (OD-007). Reopen month in SCR-21 or select an open date.`
                          : undefined
                      }
                      testID="cash-adjustment-date-input"
                    />

                    <AppInput
                      label="Notes (Optional)"
                      value={formNotes}
                      onChangeText={setFormNotes}
                      placeholder="e.g. Morning float, Owner till withdrawal"
                      maxLength={240}
                      testID="cash-adjustment-notes-input"
                    />

                    <AppButton
                      title="Save Cash Drawer Movement"
                      variant="primary"
                      loading={saveBusy}
                      disabled={
                        saveBusy ||
                        selectedDateClosedMonth ||
                        (formType === 'OPENING_BALANCE' && hasActiveOpening)
                      }
                      onPress={() => {
                        handleSave().catch(() => undefined);
                      }}
                      testID="cash-save-adjustment-btn"
                    />
                  </View>
                </ListCard>
              ) : null}

              {/* Cash Drawer Ledger History */}
              <ListCard padding="md">
                <View style={{ gap: 10 }}>
                  <View style={styles.rowBetween}>
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: 16,
                        fontWeight: '700',
                      }}
                    >
                      Cash Drawer Ledger ({items.length})
                    </Text>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setShowReversed((v) => !v)}
                      style={[
                        styles.filterBtn,
                        {
                          minHeight: tokens.minTouchTargetDp,
                          borderColor: tokens.colors.border,
                          borderRadius: tokens.radius.sm,
                        },
                      ]}
                      testID="cash-toggle-reversed-btn"
                    >
                      <Text style={{ color: tokens.colors.primary, fontSize: 12, fontWeight: '700' }}>
                        {showReversed ? 'Hide Reversed' : 'Show Reversed'}
                      </Text>
                    </Pressable>
                  </View>

                  {items.length === 0 ? (
                    <EmptyState
                      iconGlyph="₹"
                      title="No Cash Adjustments Yet"
                      description="Set your Opening Cash Balance or record Owner Deposits, Withdrawals, or Drawer Corrections."
                    />
                  ) : (
                    <View style={{ gap: 8 }}>
                      {items.map((item) => (
                        <TransactionRow
                          key={item.id}
                          title={item.notes || getCashAdjustmentTypeLabel(item.adjustmentType)}
                          categoryName={getCashAdjustmentTypeLabel(item.adjustmentType)}
                          dateIso={item.adjustmentDate}
                          amountPaise={item.amountPaise}
                          currencyCode={activeCurrency}
                          direction={item.direction}
                          paymentMethod="CASH"
                          statusBadge={
                            item.status === 'REVERSED'
                              ? 'REVERSED'
                              : item.isClosedMonth
                                ? 'CLOSED_MONTH'
                                : undefined
                          }
                          onPress={() => {
                            handleSelectRow(item).catch(() => undefined);
                          }}
                          testID={`cash-row-${item.id}`}
                        />
                      ))}
                    </View>
                  )}
                </View>
              </ListCard>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Detail & Controlled Reversal Bottom Sheet */}
      <BottomSheetModal
        visible={selectedDetail !== null}
        title={
          selectedDetail
            ? getCashAdjustmentTypeLabel(selectedDetail.adjustmentType)
            : 'Cash Adjustment'
        }
        subtitle={
          selectedDetail
            ? `CASH Only · ${formatDisplayIsoDate(selectedDetail.adjustmentDate)}`
            : undefined
        }
        onClose={() => {
          if (!reverseBusy) setSelectedDetail(null);
        }}
      >
        {detailLoading || !selectedDetail ? (
          <LoadingSkeleton variant="detail" count={1} />
        ) : (
          <View style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <Text
                style={{
                  color:
                    selectedDetail.direction === 'INFLOW'
                      ? tokens.colors.success
                      : tokens.colors.error,
                  fontSize: 22,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {formatSignedCurrency(
                  selectedDetail.amountPaise,
                  selectedDetail.direction,
                  activeCurrency
                )}
              </Text>
              <StatusPill
                label={selectedDetail.status === 'REVERSED' ? 'Reversed' : 'Active'}
                tone={selectedDetail.status === 'REVERSED' ? 'danger' : 'success'}
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                Payment Method: CASH (Non-P&L Drawer Adjustment)
              </Text>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                Notes: {selectedDetail.notes ?? 'None'}
              </Text>
              {selectedDetail.reversesId ? (
                <Text style={{ color: tokens.colors.info, fontSize: 12, fontWeight: '600' }}>
                  Replaces prior adjustment ID: {selectedDetail.reversesId}
                </Text>
              ) : null}
              {selectedDetail.status === 'REVERSED' ? (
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
                  <Text style={{ color: tokens.colors.error, fontSize: 12, fontWeight: '700' }}>
                    Reversed Audit Reason: {selectedDetail.reversalReason}
                  </Text>
                  {selectedDetail.replacementRecord ? (
                    <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                      Replaced by {getCashAdjustmentTypeLabel(selectedDetail.replacementRecord.adjustmentType)} ({formatSignedCurrency(selectedDetail.replacementRecord.amountPaise, selectedDetail.replacementRecord.direction, activeCurrency)} on {selectedDetail.replacementRecord.adjustmentDate})
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>

            {selectedDetail.status === 'ACTIVE' && !isArchivedBusiness ? (
              <View style={{ gap: 10 }}>
                <AppInput
                  label="Reversal Audit Reason *"
                  value={reverseReason}
                  onChangeText={setReverseReason}
                  placeholder="e.g. Miscounted morning till float"
                  maxLength={240}
                  testID="cash-reversal-reason-input"
                />

                <View style={styles.rowGap}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setReplaceMode(false)}
                    style={[
                      styles.dirChip,
                      {
                        minHeight: tokens.minTouchTargetDp,
                        borderRadius: tokens.radius.md,
                        borderColor: !replaceMode ? tokens.colors.primary : tokens.colors.border,
                        backgroundColor: !replaceMode
                          ? tokens.colors.surfaceElevated
                          : tokens.colors.surface,
                      },
                    ]}
                    testID="cash-mode-reverse-only"
                  >
                    <Text
                      style={{
                        color: !replaceMode ? tokens.colors.primary : tokens.colors.textPrimary,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    >
                      Reverse Only
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setReplaceMode(true)}
                    style={[
                      styles.dirChip,
                      {
                        minHeight: tokens.minTouchTargetDp,
                        borderRadius: tokens.radius.md,
                        borderColor: replaceMode ? tokens.colors.primary : tokens.colors.border,
                        backgroundColor: replaceMode
                          ? tokens.colors.surfaceElevated
                          : tokens.colors.surface,
                      },
                    ]}
                    testID="cash-mode-reverse-replace"
                  >
                    <Text
                      style={{
                        color: replaceMode ? tokens.colors.primary : tokens.colors.textPrimary,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    >
                      Reverse & Replace
                    </Text>
                  </Pressable>
                </View>

                {replaceMode ? (
                  <View style={{ gap: 8 }}>
                    <View style={styles.chipWrap}>
                      {CASH_ADJUSTMENT_TYPE_META.map((opt) => {
                        const selected = repType === opt.value;
                        return (
                          <Pressable
                            key={opt.value}
                            accessibilityRole="button"
                            onPress={() => setRepType(opt.value)}
                            style={[
                              styles.chip,
                              {
                                minHeight: tokens.minTouchTargetDp,
                                borderRadius: tokens.radius.pill,
                                borderColor: selected
                                  ? tokens.colors.primary
                                  : tokens.colors.border,
                                backgroundColor: selected
                                  ? tokens.colors.surfaceElevated
                                  : tokens.colors.surface,
                              },
                            ]}
                          >
                            <Text
                              style={{
                                color: selected
                                  ? tokens.colors.primary
                                  : tokens.colors.textPrimary,
                                fontSize: 12,
                                fontWeight: '600',
                              }}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    {lockedRepDirection === null ? (
                      <View style={styles.rowGap}>
                        {(['INFLOW', 'OUTFLOW'] as const).map((dir) => (
                          <Pressable
                            key={dir}
                            accessibilityRole="button"
                            onPress={() => setRepDirection(dir)}
                            style={[
                              styles.dirChip,
                              {
                                minHeight: tokens.minTouchTargetDp,
                                borderRadius: tokens.radius.md,
                                borderColor:
                                  repDirection === dir
                                    ? tokens.colors.primary
                                    : tokens.colors.border,
                              },
                            ]}
                          >
                            <Text style={{ color: tokens.colors.textPrimary, fontSize: 12, fontWeight: '700' }}>
                              {dir}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    ) : null}

                    <CurrencyInput
                      label="Replacement Amount"
                      amountPaise={repAmountPaise}
                      onChangePaise={setRepAmountPaise}
                      currencyCode={activeCurrency}
                      allowZero={false}
                      required
                      testID="cash-replacement-amount-input"
                    />

                    <DatePickerField
                      label="Replacement Date (Must be open month)"
                      valueIsoDate={repDate}
                      onChangeIsoDate={setRepDate}
                      required
                      testID="cash-replacement-date-input"
                    />

                    <AppInput
                      label="Replacement Notes"
                      value={repNotes}
                      onChangeText={setRepNotes}
                      maxLength={240}
                    />
                  </View>
                ) : null}

                <AppButton
                  title={
                    replaceMode ? 'Reverse & Save Replacement' : 'Create Auditable Reversal'
                  }
                  variant="destructive"
                  onPress={() => setConfirmReverseOpen(true)}
                  testID="cash-trigger-reverse-btn"
                />
              </View>
            ) : null}
          </View>
        )}
      </BottomSheetModal>

      <ConfirmationModal
        visible={confirmReverseOpen}
        tone="danger"
        title={replaceMode ? 'Reverse & Replace Cash Adjustment?' : 'Reverse Cash Adjustment?'}
        description={
          replaceMode
            ? `This atomically marks the original movement as REVERSED ("${reverseReason.trim() || 'reason required'}") and posts a linked replacement (${repDate}).`
            : `This marks the movement as REVERSED ("${reverseReason.trim() || 'reason required'}") and recalculates Physical Cash Balance.`
        }
        confirmLabel={replaceMode ? 'Reverse & Replace' : 'Confirm Reversal'}
        loading={reverseBusy}
        onCancel={() => setConfirmReverseOpen(false)}
        onConfirm={() => {
          handleConfirmReverse().catch(() => undefined);
        }}
        testID="cash-confirm-reverse-modal"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  headerBar: {
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 10,
  },
  backBtn: {
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  dirChip: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lockedDirBox: {
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterBtn: {
    borderWidth: 1,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  auditBox: {
    borderWidth: 1,
    padding: 10,
    gap: 4,
    marginTop: 4,
  },
});
