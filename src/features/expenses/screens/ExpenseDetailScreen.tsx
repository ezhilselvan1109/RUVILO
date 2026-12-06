import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import type { PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  ExpenseFormModal,
  type ExpenseFormMode,
  type ExpenseFormSubmitPayload,
} from '@features/expenses/components/ExpenseFormModal';
import {
  formatExpenseAttachmentBytes,
  resolveExpenseDetailStatusPill,
} from '@features/expenses/components/ExpenseUiHelpers';
import {
  getExpensePaymentMethodLabel,
  validateExpenseReversalReason,
  type ExpenseCategoryItem,
  type ExpenseDetailRecord,
} from '@features/expenses/domain/expensePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  BottomSheetModal,
  ConfirmationModal,
  EmptyState,
  GradientHeader,
  IconButton,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import type { AttachmentIntegrityResult } from '@shared/services/AttachmentStoragePort';
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'ExpenseDetail'>;

export function ExpenseDetailScreen({ route, navigation }: Props) {
  const { expenseId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [loading, setLoading] = useState(
    !isLocked && Boolean(activeOwnerId && activeBusinessId)
  );
  const [detail, setDetail] = useState<ExpenseDetailRecord | null>(null);
  const [categories, setCategories] = useState<ExpenseCategoryItem[]>([]);
  const [closedMonths, setClosedMonths] = useState<PeriodMonth[]>([]);
  const [attachmentIntegrity, setAttachmentIntegrity] =
    useState<AttachmentIntegrityResult | null>(null);

  const [formMode, setFormMode] = useState<ExpenseFormMode | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [reverseOnlyOpen, setReverseOnlyOpen] = useState(false);
  const [reverseOnlyReason, setReverseOnlyReason] = useState('');
  const [reverseOnlyError, setReverseOnlyError] = useState<string | null>(null);
  const [reversingOnly, setReversingOnly] = useState(false);

  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const requestIdRef = useRef(0);

  const loadDetail = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    if (isLocked || !activeOwnerId || !activeBusinessId) {
      setDetail(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const [rec, cats, closed] = await Promise.all([
        container.expenseUseCases.getExpenseDetail(expenseId),
        container.expenseUseCases.listExpenseCategories(true),
        container.periodClosingUseCases.listClosedMonths(),
      ]);
      if (reqId !== requestIdRef.current) return;
      setDetail(rec);
      setCategories(cats);
      setClosedMonths(closed);

      if (rec.attachment) {
        try {
          const check = await container.expenseUseCases.verifyExpenseAttachment({
            expenseId: rec.id,
            attachmentId: rec.attachment.id,
          });
          if (reqId !== requestIdRef.current) return;
          setAttachmentIntegrity(check);
        } catch {
          if (reqId !== requestIdRef.current) return;
          setAttachmentIntegrity({ status: 'MISSING' });
        }
      } else {
        setAttachmentIntegrity(null);
      }
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setDetail(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load expense detail.');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [isLocked, activeOwnerId, activeBusinessId, expenseId]);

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

  const handleSubmitForm = async (payload: ExpenseFormSubmitPayload) => {
    if (!detail) return;
    if (formMode === 'edit') {
      const res = await getAppContainer().expenseUseCases.updateExpense(detail.id, {
        categoryId: payload.categoryId,
        transactionDate: payload.transactionDate,
        amountPaise: payload.amountPaise,
        paymentMethod: payload.paymentMethod,
        vendorName: payload.vendorName,
        description: payload.description,
        attachmentMode: payload.attachmentMode,
        attachmentCandidate: payload.attachmentCandidate,
      });
      await loadDetail();
      setNoticeMsg(
        res.attachmentWarning ?? 'Expense entry updated cleanly across ledger balances.'
      );
      return;
    }

    if (formMode === 'reverse_replace') {
      const res = await getAppContainer().expenseUseCases.reverseExpense(
        detail.id,
        payload.reversalReason ?? '',
        {
          categoryId: payload.categoryId,
          transactionDate: payload.transactionDate,
          amountPaise: payload.amountPaise,
          paymentMethod: payload.paymentMethod,
          vendorName: payload.vendorName,
          description: payload.description,
          attachmentCandidate: payload.attachmentCandidate,
        }
      );
      navigation.replace('ExpenseDetail', { expenseId: res.detail.id });
    }
  };

  const handleDeleteOpenPeriod = async () => {
    if (!detail || deleting) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await getAppContainer().expenseUseCases.deleteExpense(detail.id);
      setDeleteConfirmOpen(false);
      navigation.goBack();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete expense.');
      setDeleteConfirmOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const handleReverseOnly = async () => {
    if (!detail || reversingOnly) return;
    setReverseOnlyError(null);
    setErrorMsg(null);
    try {
      const validReason = validateExpenseReversalReason(reverseOnlyReason);
      setReversingOnly(true);
      await getAppContainer().expenseUseCases.reverseExpense(detail.id, validReason);
      setReverseOnlyOpen(false);
      setReverseOnlyReason('');
      await loadDetail();
      setNoticeMsg('Expense entry reversed cleanly. Cash and channel balances recalculated.');
    } catch (err) {
      setReverseOnlyError(
        err instanceof Error ? err.message : 'Unable to reverse expense record.'
      );
    } finally {
      setReversingOnly(false);
    }
  };

  const canModifyOpen = Boolean(
    detail &&
      detail.status === 'ACTIVE' &&
      !detail.isSalaryLinked &&
      !detail.isClosedMonth &&
      !detail.isArchivedBusiness
  );
  const canReverse = Boolean(
    detail && detail.status === 'ACTIVE' && !detail.isSalaryLinked && !detail.isArchivedBusiness
  );
  const attachmentUri =
    detail?.attachment && activeBusinessId === detail.businessId
      ? getAppContainer().expenseUseCases.resolveAttachmentUri(detail.attachment.relativePath)
      : null;
  const statusMeta = detail ? resolveExpenseDetailStatusPill(detail) : null;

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
        title="Expense Detail"
        subtitle={
          detail
            ? `${detail.categoryName} · ${getExpensePaymentMethodLabel(detail.paymentMethod)}`
            : 'View expense transaction'
        }
        onBack={() => navigation.goBack()}
        rightSlot={
          canModifyOpen ? (
            <IconButton
              icon="edit"
              variant="headerTranslucent"
              accessibilityLabel="Edit expense entry"
              onPress={() => setFormMode('edit')}
              testID="header-edit-expense-btn"
            />
          ) : undefined
        }
      />

      <PageSurface scrollable safeBottom>
        {loading ? (
          <View testID="expense-detail-loading">
            <LoadingSkeleton variant="detail" count={2} />
          </View>
        ) : !detail ? (
          <EmptyState
            icon="wallet"
            title="Expense Entry Not Found"
            description={errorMsg ?? 'This expense transaction is unavailable in the active workspace.'}
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        ) : (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            {errorMsg ? (
              <ToastBanner
                visible
                tone="error"
                title="Transaction Action Error"
                message={errorMsg}
                onDismiss={() => setErrorMsg(null)}
              />
            ) : null}

            {noticeMsg ? (
              <ToastBanner
                visible
                tone="success"
                title="Expense Updated"
                message={noticeMsg}
                onDismiss={() => setNoticeMsg(null)}
              />
            ) : null}

            {detail.isArchivedBusiness ? (
              <ToastBanner
                visible
                tone="warning"
                title="Archived Business (OD-001)"
                message="Archived businesses are strictly read-only."
              />
            ) : detail.isSalaryLinked ? (
              <ToastBanner
                visible
                tone="info"
                title="Payroll-Linked Expense Protected (AC-EXPENSE-002)"
                message="This expense was generated by a salary payout. Direct edit, delete, and reversal are disabled here and must be managed from Payroll."
                testID="salary-linked-protected-banner"
              />
            ) : detail.status === 'REVERSED' ? (
              <ToastBanner
                visible
                tone="info"
                title="Reversed Entry"
                message={`Reversed on ${detail.reversedAtUtc?.slice(0, 10) ?? '—'} · Reason: ${
                  detail.reversalReason ?? 'None'
                }`}
              />
            ) : detail.isClosedMonth ? (
              <ToastBanner
                visible
                tone="warning"
                title="Closed Month Locked (OD-007)"
                message="Direct Edit & Delete are disabled for this closed period. Use Reversal / Replacement below or open Month Close Control."
              />
            ) : null}

            {/* Hero Summary Card */}
            <ListCard padding="md" testID="expense-detail-hero-card">
              <View style={{ gap: tokens.spacing.sm }}>
                <View style={styles.heroRow}>
                  <View
                    style={[
                      styles.heroIconBox,
                      {
                        backgroundColor:
                          detail.status === 'REVERSED'
                            ? tokens.colors.surfaceAlt
                            : tokens.colors.surfaceTint,
                        borderRadius: tokens.radius.medium,
                      },
                    ]}
                  >
                    <AppIcon
                      name={detail.isSalaryLinked ? 'payroll' : 'wallet'}
                      size={22}
                      color={
                        detail.status === 'REVERSED'
                          ? tokens.colors.textMuted
                          : tokens.colors.primary
                      }
                    />
                  </View>

                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      numberOfLines={2}
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.h2.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      {detail.categoryName}
                    </Text>
                    <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                      {getExpensePaymentMethodLabel(detail.paymentMethod)} ·{' '}
                      {formatDisplayIsoDate(detail.transactionDate)}
                    </Text>
                  </View>

                  {statusMeta ? <StatusPill label={statusMeta.label} tone={statusMeta.tone} /> : null}
                </View>

                <Text
                  style={{
                    color:
                      detail.status === 'REVERSED'
                        ? tokens.colors.textMuted
                        : tokens.colors.error,
                    fontSize: tokens.typography.displayHero.fontSize,
                    fontWeight: '700',
                    fontVariant: ['tabular-nums'],
                    textDecorationLine: detail.status === 'REVERSED' ? 'line-through' : 'none',
                  }}
                >
                  -{formatMinorUnits(detail.amountPaise, activeCurrency)}
                </Text>
              </View>
            </ListCard>

            {/* Structured Details Card */}
            <ListCard padding="md" testID="expense-detail-attributes-card">
              <View style={{ gap: tokens.spacing.xs }}>
                <SectionHeader title="Details" />
                <KeyValueRow
                  label="Expense Date"
                  value={formatDisplayIsoDate(detail.transactionDate)}
                />
                <KeyValueRow label="Category" value={detail.categoryName} />
                <KeyValueRow
                  label="Payment Method"
                  value={getExpensePaymentMethodLabel(detail.paymentMethod)}
                />
                <KeyValueRow label="Vendor / Payee" value={detail.vendorName ?? 'None'} />
                <KeyValueRow label="Notes" value={detail.description ?? 'None'} />
                {detail.salaryPaymentId ? (
                  <KeyValueRow label="Payroll Payment ID" value={detail.salaryPaymentId} />
                ) : null}
                <KeyValueRow
                  label="Recorded On"
                  value={formatDisplayIsoDate(detail.createdAtUtc.slice(0, 10))}
                />
                <KeyValueRow
                  label="Status"
                  showDivider={false}
                  rightSlot={
                    statusMeta ? (
                      <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                    ) : undefined
                  }
                />
              </View>
            </ListCard>

            {/* Channel Outflow Impact Card */}
            <ListCard padding="md" variant="tinted">
              <View style={{ gap: tokens.spacing.xs }}>
                <SectionHeader title="Summary" />
                <KeyValueRow
                  label={`${getExpensePaymentMethodLabel(detail.paymentMethod)} Channel Outflow`}
                  value={
                    detail.status === 'REVERSED'
                      ? formatMinorUnits(toMoneyPaise(0), activeCurrency)
                      : `-${formatMinorUnits(detail.amountPaise, activeCurrency)}`
                  }
                  valueTone={detail.status === 'REVERSED' ? 'neutral' : 'danger'}
                  boldValue
                  showDivider={false}
                />
              </View>
            </ListCard>

            {/* Reversal Lineage (OD-007) */}
            {detail.replacedOriginal || detail.replacementRecord ? (
              <ListCard padding="md">
                <View style={{ gap: tokens.spacing.xs }}>
                  <SectionHeader title="Reversal Lineage (OD-007)" />
                  {detail.replacedOriginal ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open original reversed expense entry from ${formatDisplayIsoDate(detail.replacedOriginal.transactionDate)} for ${formatMinorUnits(detail.replacedOriginal.amountPaise, activeCurrency)}`}
                      onPress={() =>
                        navigation.push('ExpenseDetail', { expenseId: detail.replacedOriginal!.id })
                      }
                      style={[
                        styles.linkBox,
                        {
                          borderColor: tokens.colors.border,
                          backgroundColor: tokens.colors.surfaceAlt,
                          borderRadius: tokens.radius.medium,
                          minHeight: tokens.minTouchTargetDp,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: 13,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        Replaces reversed entry (
                        {formatDisplayIsoDate(detail.replacedOriginal.transactionDate)}):{' '}
                        {formatMinorUnits(detail.replacedOriginal.amountPaise, activeCurrency)} →
                      </Text>
                    </Pressable>
                  ) : null}
                  {detail.replacementRecord ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`View replacement expense entry from ${formatDisplayIsoDate(detail.replacementRecord.transactionDate)} for ${formatMinorUnits(detail.replacementRecord.amountPaise, activeCurrency)}`}
                      onPress={() =>
                        navigation.push('ExpenseDetail', { expenseId: detail.replacementRecord!.id })
                      }
                      style={[
                        styles.linkBox,
                        {
                          borderColor: tokens.colors.border,
                          backgroundColor: tokens.colors.surfaceAlt,
                          borderRadius: tokens.radius.medium,
                          minHeight: tokens.minTouchTargetDp,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: tokens.colors.primary,
                          fontSize: 13,
                          fontWeight: '600',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        View replacement entry (
                        {formatDisplayIsoDate(detail.replacementRecord.transactionDate)}):{' '}
                        {formatMinorUnits(detail.replacementRecord.amountPaise, activeCurrency)} →
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </ListCard>
            ) : null}

            {/* App-Private Receipt Attachment Preview */}
            <ListCard padding="md" testID="expense-detail-attachment-card">
              <View style={{ gap: tokens.spacing.xs }}>
                <SectionHeader
                  title="App-Private Receipt Attachment"
                  rightSlot={
                    detail.attachment && attachmentIntegrity ? (
                      <StatusPill
                        label={
                          attachmentIntegrity.status === 'VERIFIED'
                            ? 'SHA-256 Verified'
                            : attachmentIntegrity.status === 'MISSING'
                              ? 'File Missing'
                              : 'Checksum Mismatch'
                        }
                        tone={attachmentIntegrity.status === 'VERIFIED' ? 'success' : 'warning'}
                      />
                    ) : undefined
                  }
                />
                {detail.attachment && attachmentUri ? (
                  <>
                    {attachmentIntegrity && attachmentIntegrity.status !== 'VERIFIED' ? (
                      <ToastBanner
                        visible
                        tone="warning"
                        title={
                          attachmentIntegrity.status === 'MISSING'
                            ? 'Receipt File Unavailable'
                            : 'Receipt Checksum Warning'
                        }
                        message="The local receipt file is missing or corrupted on disk. The expense record and ledger balances remain intact."
                      />
                    ) : detail.attachment.mimeType.startsWith('image/') ? (
                      <Image
                        source={{ uri: attachmentUri }}
                        resizeMode="contain"
                        style={[
                          styles.previewImg,
                          {
                            backgroundColor: tokens.colors.surfaceAlt,
                            borderColor: tokens.colors.border,
                            borderRadius: tokens.radius.medium,
                          },
                        ]}
                      />
                    ) : null}
                    <KeyValueRow label="MIME Type" value={detail.attachment.mimeType} />
                    <KeyValueRow
                      label="File Size"
                      value={formatExpenseAttachmentBytes(detail.attachment.fileSizeBytes)}
                    />
                    <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                      SHA-256: {detail.attachment.sha256Hex}
                    </Text>
                  </>
                ) : (
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>
                    No receipt file attached to this expense entry.
                  </Text>
                )}
              </View>
            </ListCard>

            {/* Transaction Actions */}
            {(detail.isSalaryLinked && !detail.isArchivedBusiness) ||
            canModifyOpen ||
            (canReverse && detail.isClosedMonth) ? (
              <ListCard padding="md">
                <View style={{ gap: tokens.spacing.sm }}>
                  <SectionHeader
                    title="Transaction Actions"
                    subtitle={
                      detail.isSalaryLinked
                        ? 'Salary-linked expenses are governed cleanly in Payroll'
                        : detail.isClosedMonth
                          ? 'Closed period entries use controlled reversals (OD-007)'
                          : 'Open period edits update Cash/channel outflows atomically'
                    }
                  />

                  {detail.isSalaryLinked ? (
                    <AppButton
                      title="Open Payroll Periods"
                      variant="secondary"
                      leftIcon="payroll"
                      onPress={() => navigation.navigate('PayrollPeriods', {})}
                      testID="open-payroll-from-expense-btn"
                    />
                  ) : null}

                  {canModifyOpen ? (
                    <View style={styles.btnPair}>
                      <View style={styles.flexHalf}>
                        <AppButton
                          title="Edit Entry"
                          variant="secondary"
                          leftIcon="edit"
                          onPress={() => setFormMode('edit')}
                          testID="edit-expense-btn"
                        />
                      </View>
                      <View style={styles.flexHalf}>
                        <AppButton
                          title="Delete Entry"
                          variant="destructive"
                          leftIcon="trash"
                          onPress={() => setDeleteConfirmOpen(true)}
                          testID="delete-expense-btn"
                        />
                      </View>
                    </View>
                  ) : null}

                  {canReverse && detail.isClosedMonth ? (
                    <View style={{ gap: tokens.spacing.sm }}>
                      <AppButton
                        title="Reverse & Record Replacement (OD-007)"
                        variant="primary"
                        onPress={() => setFormMode('reverse_replace')}
                        testID="reverse-replace-expense-btn"
                      />
                      <AppButton
                        title="Reverse Entry Only"
                        variant="outline"
                        onPress={() => {
                          setReverseOnlyReason('');
                          setReverseOnlyError(null);
                          setReverseOnlyOpen(true);
                        }}
                        testID="reverse-only-expense-btn"
                      />
                      <AppButton
                        title="Open Month Close Control (SCR-21)"
                        variant="ghost"
                        leftIcon="lock"
                        onPress={() => navigation.navigate('ClosedPeriods')}
                        testID="open-closed-periods-from-detail-btn"
                      />
                    </View>
                  ) : null}
                </View>
              </ListCard>
            ) : null}
          </View>
        )}
      </PageSurface>

      {detail ? (
        <ExpenseFormModal
          visible={formMode !== null}
          mode={formMode ?? 'edit'}
          currencyCode={activeCurrency}
          categories={categories}
          closedMonths={closedMonths}
          initialValues={{
            categoryId: detail.categoryId,
            transactionDate: detail.transactionDate,
            amountPaise: detail.amountPaise,
            paymentMethod: detail.paymentMethod,
            vendorName: detail.vendorName,
            description: detail.description,
          }}
          existingAttachmentName={detail.attachment?.relativePath.split('/').pop() ?? null}
          onAddQuickCategory={(name) => getAppContainer().expenseUseCases.createExpenseCategory(name)}
          onCategoryCreated={(created) =>
            setCategories((prev) =>
              prev.some((c) => c.id === created.id) ? prev : [...prev, created]
            )
          }
          onClose={() => setFormMode(null)}
          onSubmit={handleSubmitForm}
        />
      ) : null}

      <ConfirmationModal
        visible={deleteConfirmOpen}
        tone="danger"
        title="Delete Expense Entry?"
        description="This open-period expense entry and its linked OUTFLOW ledger row will be removed, and any private receipt will be deleted."
        confirmLabel="Delete Entry"
        loading={deleting}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => {
          handleDeleteOpenPeriod().catch(() => undefined);
        }}
      />

      <BottomSheetModal
        visible={reverseOnlyOpen}
        title="Reverse Closed-Period Expense (OD-007)"
        subtitle="Original record remains visible with REVERSED status and compensating ledger update"
        onClose={() => setReverseOnlyOpen(false)}
      >
        <View style={{ gap: tokens.spacing.sm }}>
          {reverseOnlyError ? (
            <ToastBanner
              visible
              tone="error"
              title="Reversal Error"
              message={reverseOnlyError}
              onDismiss={() => setReverseOnlyError(null)}
              testID="reverse-only-expense-error-banner"
            />
          ) : null}
          <AppInput
            label="Reversal Reason"
            value={reverseOnlyReason}
            onChangeText={setReverseOnlyReason}
            placeholder="e.g. Cancelled vendor invoice"
            required
            testID="reverse-only-expense-reason-input"
          />
          <View style={styles.btnPair}>
            <View style={styles.flexHalf}>
              <AppButton
                title="Cancel"
                variant="secondary"
                size="lg"
                disabled={reversingOnly}
                onPress={() => setReverseOnlyOpen(false)}
              />
            </View>
            <View style={styles.flexHalf}>
              <AppButton
                title="Confirm Reversal"
                variant="destructive"
                size="lg"
                loading={reversingOnly}
                onPress={() => {
                  handleReverseOnly().catch(() => undefined);
                }}
                testID="confirm-reverse-only-expense-btn"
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
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heroIconBox: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkBox: {
    borderWidth: 1,
    padding: 10,
    justifyContent: 'center',
  },
  previewImg: {
    width: '100%',
    height: 190,
    borderWidth: 1,
  },
  btnPair: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  flexHalf: {
    flexGrow: 1,
    flexBasis: 140,
  },
});
