import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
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
  AppIcon,
  AppInput,
  BottomSheetModal,
  ConfirmationModal,
  CurrencyInput,
  DatePickerField,
  EmptyState,
  FilterChipGroup,
  GradientHeader,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  MetricCard,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  StateBanner,
  StatusPill,
  ToastBanner,
  TransactionRow,
  type FilterChipOption,
} from '@shared/components';
import { formatDisplayIsoDate, formatSignedCurrency } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'CashAdjustment'>;
type ReversalMode = 'reverse' | 'replace';

const ADJUSTMENT_TYPE_OPTIONS: ReadonlyArray<FilterChipOption<CashAdjustmentType>> =
  CASH_ADJUSTMENT_TYPE_META.map((opt) => ({
    value: opt.value,
    label: opt.label,
    testID: `cash-type-${opt.value}`,
  }));

const REPLACEMENT_TYPE_OPTIONS: ReadonlyArray<FilterChipOption<CashAdjustmentType>> =
  CASH_ADJUSTMENT_TYPE_META.map((opt) => ({
    value: opt.value,
    label: opt.label,
    testID: `cash-rep-type-${opt.value}`,
  }));

export function CashAdjustmentScreen({ navigation, route }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const requestIdRef = useRef(0);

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
    const requestId = ++requestIdRef.current;
    if (isLocked || !activeOwnerId || !activeBusinessId) {
      setItems([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const res = await getAppContainer().cashUseCases.listCashAdjustments({
        includeReversed: showReversed,
      });
      if (requestIdRef.current !== requestId || useSessionStore.getState().isLocked) {
        return;
      }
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
      if (requestIdRef.current !== requestId) return;
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Cash Adjustments',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (requestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [isLocked, activeOwnerId, activeBusinessId, showReversed, route.params?.initialType]);

  useEffect(() => {
    loadData().catch(() => undefined);
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadData]);

  useEffect(() => {
    if (typeof navigation.addListener !== 'function') return;
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadData().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [navigation, loadData]);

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
        message:
          'Physical Cash Balance updated (excluded from Operating Surplus & Cash-Basis Net Profit).',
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

  const selectedTypeHelper = useMemo(
    () => CASH_ADJUSTMENT_TYPE_META.find((m) => m.value === formType)?.helperText ?? '',
    [formType]
  );

  return (
    <View style={[styles.root, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar barStyle="light-content" backgroundColor={tokens.colors.primaryGradient[0]} />
      ) : null}

      <GradientHeader
        title="Cash Adjustments"
        subtitle={`${activeBusinessName ?? 'Business'} · CASH Drawer Only (${activeCurrency})`}
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Back to Money Overview"
        rightSlot={<StatusPill label="Cash Only" tone="success" />}
        testID="cash-adjustment-header"
      />

      <PageSurface scrollable keyboardAware safeBottom surfaceTone="background">
        {toast.visible ? (
          <ToastBanner
            visible
            tone={toast.tone}
            title={toast.title}
            message={toast.message}
            onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
          />
        ) : null}

        <StateBanner
          kind="info"
          title="Excluded from Operating Surplus & Cash-Basis Net Profit (OD-014)"
          description="Opening cash, owner till deposits, withdrawals, and drawer corrections strictly adjust physical CASH only and never change business P&L."
          testID="cash-od014-banner"
        />

        {isArchivedBusiness ? (
          <StateBanner
            kind="archived"
            title="Archived Business (OD-001)"
            description="This business is read-only. Historical cash drawer entries can be inspected, not added or reversed."
            testID="cash-archived-banner"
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
              tint={isNegativeBalance ? 'warning' : 'primary'}
              iconName="wallet"
              accentColor={isNegativeBalance ? tokens.colors.warning : undefined}
              testID="cash-adjustment-balance-card"
            />

            {!isArchivedBusiness ? (
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="Record Cash Drawer Movement"
                  subtitle="Physical till entry (CASH only · OD-014)"
                  rightSlot={<StatusPill label="CASH Only" tone="neutral" />}
                />

                <ListCard padding="md">
                  <View style={{ gap: tokens.spacing.mdCompact }}>
                    <View style={{ gap: tokens.spacing.xs }}>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.label.fontSize,
                          fontWeight: '600',
                        }}
                      >
                        Adjustment Type *
                      </Text>
                      <FilterChipGroup
                        options={ADJUSTMENT_TYPE_OPTIONS}
                        value={formType}
                        onChange={setFormType}
                        testID="cash-type-group"
                      />
                      <Text style={{ color: tokens.colors.textMuted, fontSize: tokens.typography.captionSm.fontSize }}>
                        {selectedTypeHelper}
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

                    <View style={{ gap: tokens.spacing.xs }}>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.label.fontSize,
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
                              backgroundColor: tokens.colors.surfaceTint,
                              borderRadius: tokens.radius.medium,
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
                          <Text
                            style={{
                              color: tokens.colors.textSecondary,
                              fontSize: tokens.typography.captionSm.fontSize,
                              flex: 1,
                            }}
                          >
                            Direction is locked for {getCashAdjustmentTypeLabel(formType)}
                          </Text>
                        </View>
                      ) : (
                        <SegmentedControl<CashDirection>
                          testID="cash-dir-toggle"
                          value={formDirection}
                          onChange={setFormDirection}
                          options={[
                            {
                              label: '+ Inflow (Count Up)',
                              value: 'INFLOW',
                              testID: 'cash-dir-INFLOW',
                            },
                            {
                              label: '− Outflow (Shortage)',
                              value: 'OUTFLOW',
                              testID: 'cash-dir-OUTFLOW',
                            },
                          ]}
                        />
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
                          ? `Month ${formDate.slice(0, 7)} is CLOSED (OD-007). Reopen month in Closed Periods or select an open date.`
                          : undefined
                      }
                      testID="cash-adjustment-date-input"
                    />

                    {selectedDateClosedMonth ? (
                      <StateBanner
                        kind="readonly"
                        title={`Month ${formDate.slice(0, 7)} Is Closed (OD-007)`}
                        description="Direct cash adjustments in a closed month are blocked. Select an open date or reopen the month in Closed Periods."
                      />
                    ) : null}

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
              </View>
            ) : null}

            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title={`Cash Drawer Ledger (${items.length})`}
                subtitle={showReversed ? 'Active and reversed movements' : 'Active movements only'}
                rightSlot={
                  <AppButton
                    title={showReversed ? 'Hide Reversed' : 'Show Reversed'}
                    variant="outline"
                    size="md"
                    fullWidth={false}
                    onPress={() => setShowReversed((v) => !v)}
                    testID="cash-toggle-reversed-btn"
                  />
                }
              />

              {items.length === 0 ? (
                <EmptyState
                  icon="wallet"
                  title="No Cash Adjustments Yet"
                  description="Set your Opening Cash Balance or record Owner Deposits, Withdrawals, or Drawer Corrections."
                />
              ) : (
                <View style={{ gap: tokens.spacing.sm }}>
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
          </>
        )}
      </PageSurface>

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
        maxHeightRatio={0.9}
        onClose={() => {
          if (!reverseBusy) setSelectedDetail(null);
        }}
      >
        {detailLoading || !selectedDetail ? (
          <LoadingSkeleton variant="detail" count={1} />
        ) : (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <ListCard padding="md" variant="tinted">
              <View style={styles.rowBetween}>
                <View style={styles.heroAmountCol}>
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.captionSm.fontSize,
                      fontWeight: '600',
                    }}
                  >
                    Drawer Impact (Non-P&L)
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={{
                      color:
                        selectedDetail.status === 'REVERSED'
                          ? tokens.colors.textMuted
                          : selectedDetail.direction === 'INFLOW'
                            ? tokens.colors.success
                            : tokens.colors.error,
                      fontSize: tokens.typography.headingLg.fontSize,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                      textDecorationLine:
                        selectedDetail.status === 'REVERSED' ? 'line-through' : 'none',
                    }}
                  >
                    {formatSignedCurrency(
                      selectedDetail.amountPaise,
                      selectedDetail.direction,
                      activeCurrency
                    )}
                  </Text>
                </View>
                <StatusPill
                  label={selectedDetail.status === 'REVERSED' ? 'Reversed' : 'Active'}
                  tone={selectedDetail.status === 'REVERSED' ? 'danger' : 'success'}
                />
              </View>
            </ListCard>

            <ListCard padding="sm">
              <KeyValueRow label="Payment Method" value="CASH (Non-P&L Drawer)" />
              <KeyValueRow
                label="Adjustment Date"
                value={formatDisplayIsoDate(selectedDetail.adjustmentDate)}
              />
              <KeyValueRow label="Notes" value={selectedDetail.notes ?? 'None'} showDivider={Boolean(selectedDetail.reversesId)} />
              {selectedDetail.reversesId ? (
                <KeyValueRow
                  label="Replaces Entry ID"
                  value={selectedDetail.reversesId}
                  valueTone="info"
                  showDivider={false}
                />
              ) : null}
            </ListCard>

            {selectedDetail.status === 'REVERSED' ? (
              <View
                style={[
                  styles.auditBox,
                  {
                    borderColor: tokens.colors.error,
                    backgroundColor: tokens.colors.errorBg,
                    borderRadius: tokens.radius.card,
                  },
                ]}
              >
                <View style={styles.auditHeader}>
                  <AppIcon name="warning" size={16} color={tokens.colors.error} />
                  <Text
                    style={{
                      color: tokens.colors.error,
                      fontSize: tokens.typography.label.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    Reversed Audit Reason: {selectedDetail.reversalReason}
                  </Text>
                </View>
                {selectedDetail.replacementRecord ? (
                  <Text
                    style={{
                      color: tokens.colors.textSecondary,
                      fontSize: tokens.typography.captionSm.fontSize,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    Replaced by{' '}
                    {getCashAdjustmentTypeLabel(selectedDetail.replacementRecord.adjustmentType)} (
                    {formatSignedCurrency(
                      selectedDetail.replacementRecord.amountPaise,
                      selectedDetail.replacementRecord.direction,
                      activeCurrency
                    )}{' '}
                    on {selectedDetail.replacementRecord.adjustmentDate})
                  </Text>
                ) : null}
              </View>
            ) : null}

            {selectedDetail.status === 'ACTIVE' && !isArchivedBusiness ? (
              <View style={{ gap: tokens.spacing.sm }}>
                {selectedDetail.isClosedMonth ? (
                  <StateBanner
                    kind="readonly"
                    title="Closed Accounting Month (OD-007)"
                    description="Direct edits are blocked. Use an auditable reversal (or Reverse & Replace) with a mandatory written reason."
                  />
                ) : null}

                <AppInput
                  label="Reversal Audit Reason *"
                  value={reverseReason}
                  onChangeText={setReverseReason}
                  placeholder="e.g. Miscounted morning till float"
                  maxLength={240}
                  testID="cash-reversal-reason-input"
                />

                <SegmentedControl<ReversalMode>
                  testID="cash-reversal-mode-toggle"
                  value={replaceMode ? 'replace' : 'reverse'}
                  onChange={(nextMode) => setReplaceMode(nextMode === 'replace')}
                  options={[
                    {
                      label: 'Reverse Only',
                      value: 'reverse',
                      testID: 'cash-mode-reverse-only',
                    },
                    {
                      label: 'Reverse & Replace',
                      value: 'replace',
                      testID: 'cash-mode-reverse-replace',
                    },
                  ]}
                />

                {replaceMode ? (
                  <ListCard padding="sm" variant="tinted">
                    <View style={{ gap: tokens.spacing.sm }}>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: tokens.typography.label.fontSize,
                          fontWeight: '700',
                        }}
                      >
                        Replacement CASH Entry
                      </Text>

                      <FilterChipGroup
                        options={REPLACEMENT_TYPE_OPTIONS}
                        value={repType}
                        onChange={setRepType}
                      />

                      {lockedRepDirection === null ? (
                        <SegmentedControl<CashDirection>
                          value={repDirection}
                          onChange={setRepDirection}
                          options={[
                            { label: '+ Inflow', value: 'INFLOW' },
                            { label: '− Outflow', value: 'OUTFLOW' },
                          ]}
                        />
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
                  </ListCard>
                ) : null}

                <AppButton
                  title={replaceMode ? 'Reverse & Save Replacement' : 'Create Auditable Reversal'}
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroAmountCol: {
    flex: 1,
    gap: 2,
  },
  lockedDirBox: {
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  auditBox: {
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  auditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
