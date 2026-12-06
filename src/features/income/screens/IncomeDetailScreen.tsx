import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import type { PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  IncomeFormModal,
  type IncomeFormMode,
  type IncomeFormSubmitPayload,
} from '@features/income/components/IncomeFormModal';
import {
  formatAttachmentBytes,
  resolveIncomeDetailStatusPill,
} from '@features/income/components/IncomeUiHelpers';
import {
  getPaymentMethodLabel,
  validateReversalReason,
  type IncomeCategoryItem,
  type IncomeDetailRecord,
} from '@features/income/domain/incomePolicy';
import type { AttachmentIntegrityResult } from '@features/income/services/AttachmentStorageService';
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
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'IncomeDetail'>;

export function IncomeDetailScreen({ route, navigation }: Props) {
  const { incomeId } = route.params;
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
  const [detail, setDetail] = useState<IncomeDetailRecord | null>(null);
  const [categories, setCategories] = useState<IncomeCategoryItem[]>([]);
  const [closedMonths, setClosedMonths] = useState<PeriodMonth[]>([]);
  const [attachmentIntegrity, setAttachmentIntegrity] =
    useState<AttachmentIntegrityResult | null>(null);

  const [formMode, setFormMode] = useState<IncomeFormMode | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [reverseOnlyOpen, setReverseOnlyOpen] = useState(false);
  const [reverseOnlyReason, setReverseOnlyReason] = useState('');
  const [reverseOnlyError, setReverseOnlyError] = useState<string | null>(null);
  const [reversingOnly, setReversingOnly] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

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
      const uc = getAppContainer().incomeUseCases;
      const [loaded, cats, ledgerMeta] = await Promise.all([
        uc.getIncomeDetail(incomeId),
        uc.listIncomeCategories(true),
        uc.listIncome({ includeReversed: false }),
      ]);
      if (reqId !== requestIdRef.current) return;
      setDetail(loaded);
      setCategories(cats);
      setClosedMonths(ledgerMeta.closedPeriodMonths);
      if (loaded.attachment) {
        const integrity = await uc.verifyIncomeAttachment({
          incomeId: loaded.id,
          attachmentId: loaded.attachment.id,
        });
        if (reqId !== requestIdRef.current) return;
        setAttachmentIntegrity(integrity);
      } else {
        setAttachmentIntegrity(null);
      }
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setDetail(null);
      setAttachmentIntegrity(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load income details.');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [isLocked, activeOwnerId, activeBusinessId, incomeId]);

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

  const handleFormSubmit = async (payload: IncomeFormSubmitPayload) => {
    if (!detail) return;
    const uc = getAppContainer().incomeUseCases;

    if (formMode === 'edit') {
      const res = await uc.updateIncome(detail.id, {
        categoryId: payload.categoryId,
        transactionDate: payload.transactionDate,
        amountPaise: payload.amountPaise,
        paymentMethod: payload.paymentMethod,
        referenceNo: payload.referenceNo,
        description: payload.description,
        attachmentMode: payload.attachmentMode,
        attachmentCandidate: payload.attachmentCandidate,
      });
      await loadDetail();
      setNoticeMsg(
        res.attachmentWarning ??
          `Updated income entry to ${formatMinorUnits(res.detail.amountPaise, activeCurrency)}.`
      );
      return;
    }

    if (formMode === 'reverse_replace') {
      const res = await uc.reverseIncome(detail.id, payload.reversalReason ?? '', {
        categoryId: payload.categoryId,
        transactionDate: payload.transactionDate,
        amountPaise: payload.amountPaise,
        paymentMethod: payload.paymentMethod,
        referenceNo: payload.referenceNo,
        description: payload.description,
        attachmentCandidate: payload.attachmentCandidate,
      });
      navigation.replace('IncomeDetail', { incomeId: res.detail.id });
    }
  };

  const handleDelete = async () => {
    if (!detail || deleting) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await getAppContainer().incomeUseCases.deleteIncome(detail.id);
      navigation.goBack();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete income record.');
    } finally {
      setDeleting(false);
    }
  };

  const handleReverseOnly = async () => {
    if (!detail || reversingOnly) return;
    setReverseOnlyError(null);
    setErrorMsg(null);
    try {
      const validReason = validateReversalReason(reverseOnlyReason);
      setReversingOnly(true);
      await getAppContainer().incomeUseCases.reverseIncome(detail.id, validReason);
      setReverseOnlyOpen(false);
      setReverseOnlyReason('');
      await loadDetail();
      setNoticeMsg('Income entry reversed cleanly. Cash and channel totals recalculated.');
    } catch (err) {
      setReverseOnlyError(
        err instanceof Error ? err.message : 'Unable to reverse income record.'
      );
    } finally {
      setReversingOnly(false);
    }
  };

  const canModifyOpen = Boolean(
    detail && detail.status === 'ACTIVE' && !detail.isClosedMonth && !detail.isArchivedBusiness
  );
  const canReverse = Boolean(detail && detail.status === 'ACTIVE' && !detail.isArchivedBusiness);
  const attachmentUri =
    detail?.attachment && activeBusinessId === detail.businessId
      ? getAppContainer().incomeUseCases.resolveAttachmentUri(detail.attachment.relativePath)
      : null;

  const statusMeta = detail ? resolveIncomeDetailStatusPill(detail) : null;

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
        title="Income Detail"
        subtitle={
          detail
            ? `${detail.categoryName} · ${getPaymentMethodLabel(detail.paymentMethod)}`
            : 'Transaction information'
        }
        onBack={() => navigation.goBack()}
        rightSlot={
          canModifyOpen ? (
            <IconButton
              icon="edit"
              variant="headerTranslucent"
              accessibilityLabel="Edit income entry"
              onPress={() => setFormMode('edit')}
              testID="header-edit-income-btn"
            />
          ) : undefined
        }
      />

      <PageSurface scrollable safeBottom>
        {loading ? (
          <View testID="income-detail-loading">
            <LoadingSkeleton variant="detail" count={2} />
          </View>
        ) : !detail ? (
          <EmptyState
            icon="wallet"
            title="Income Entry Not Found"
            description={
              errorMsg ?? 'This transaction is unavailable in the active business workspace.'
            }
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
                title="Income Updated"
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
                message="Direct Edit & Delete are disabled for this closed period. Use Reversal or Reversal + Replacement below."
              />
            ) : null}

            {/* Hero Card */}
            <ListCard padding="md" testID="income-detail-hero-card">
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
                      name="wallet"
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
                      {getPaymentMethodLabel(detail.paymentMethod)} ·{' '}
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
                        : tokens.colors.success,
                    fontSize: tokens.typography.displayHero.fontSize,
                    fontWeight: '700',
                    fontVariant: ['tabular-nums'],
                    textDecorationLine: detail.status === 'REVERSED' ? 'line-through' : 'none',
                  }}
                >
                  +{formatMinorUnits(detail.amountPaise, activeCurrency)}
                </Text>
              </View>
            </ListCard>

            {/* Structured Details Card */}
            <ListCard padding="md" testID="income-detail-attributes-card">
              <View style={{ gap: tokens.spacing.xs }}>
                <SectionHeader title="Details" />
                <KeyValueRow
                  label="Income Date"
                  value={formatDisplayIsoDate(detail.transactionDate)}
                />
                <KeyValueRow label="Category" value={detail.categoryName} />
                <KeyValueRow
                  label="Payment Method"
                  value={getPaymentMethodLabel(detail.paymentMethod)}
                />
                <KeyValueRow label="Reference No." value={detail.referenceNo ?? 'None'} />
                <KeyValueRow label="Notes" value={detail.description ?? 'None'} />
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

            {/* Ledger Impact Summary Card */}
            <ListCard padding="md" variant="tinted">
              <View style={{ gap: tokens.spacing.xs }}>
                <SectionHeader title="Summary" />
                <KeyValueRow
                  label={`${getPaymentMethodLabel(detail.paymentMethod)} Channel Effect`}
                  value={
                    detail.status === 'REVERSED'
                      ? formatMinorUnits(toMoneyPaise(0), activeCurrency)
                      : `+${formatMinorUnits(detail.amountPaise, activeCurrency)}`
                  }
                  valueTone={detail.status === 'REVERSED' ? 'neutral' : 'success'}
                  boldValue
                  showDivider={false}
                />
              </View>
            </ListCard>

            {/* Auditable Reversal Lineage */}
            {detail.replacedOriginal || detail.replacementRecord ? (
              <ListCard padding="md">
                <View style={{ gap: tokens.spacing.xs }}>
                  <SectionHeader title="Reversal Lineage (OD-007)" />
                  {detail.replacedOriginal ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open original reversed income entry from ${formatDisplayIsoDate(detail.replacedOriginal.transactionDate)} for ${formatMinorUnits(detail.replacedOriginal.amountPaise, activeCurrency)}`}
                      onPress={() =>
                        navigation.push('IncomeDetail', { incomeId: detail.replacedOriginal!.id })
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
                      accessibilityLabel={`View replacement income entry from ${formatDisplayIsoDate(detail.replacementRecord.transactionDate)} for ${formatMinorUnits(detail.replacementRecord.amountPaise, activeCurrency)}`}
                      onPress={() =>
                        navigation.push('IncomeDetail', { incomeId: detail.replacementRecord!.id })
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

            {/* Private Receipt Attachment Preview */}
            <ListCard padding="md" testID="income-detail-attachment-card">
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
                        message="The local receipt file is missing or corrupted on disk. The income transaction and balances remain intact."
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
                      value={formatAttachmentBytes(detail.attachment.fileSizeBytes)}
                    />
                    <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                      SHA-256: {detail.attachment.sha256Hex}
                    </Text>
                  </>
                ) : (
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>
                    No receipt file attached to this income entry.
                  </Text>
                )}
              </View>
            </ListCard>

            {/* Transaction Actions */}
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="Transaction Actions"
                  subtitle={
                    detail.isClosedMonth
                      ? 'Closed period entries use controlled reversals (OD-007)'
                      : 'Open period edits update Cash/channel aggregates atomically'
                  }
                />

                <View style={styles.btnPair}>
                  <View style={styles.flexHalf}>
                    <AppButton
                      title="Edit Income"
                      variant="secondary"
                      size="md"
                      leftIcon="edit"
                      disabled={!canModifyOpen}
                      onPress={() => setFormMode('edit')}
                      testID="detail-edit-income-btn"
                    />
                  </View>
                  <View style={styles.flexHalf}>
                    <AppButton
                      title="Delete Entry"
                      variant="destructive"
                      size="md"
                      leftIcon="trash"
                      disabled={!canModifyOpen}
                      onPress={() => setDeleteConfirmOpen(true)}
                      testID="detail-delete-income-btn"
                    />
                  </View>
                </View>

                {canReverse ? (
                  <View style={styles.btnPair}>
                    <View style={styles.flexHalf}>
                      <AppButton
                        title="Reverse Entry"
                        variant="outline"
                        size="md"
                        onPress={() => {
                          setReverseOnlyReason('');
                          setReverseOnlyError(null);
                          setReverseOnlyOpen(true);
                        }}
                        testID="detail-reverse-only-btn"
                      />
                    </View>
                    <View style={styles.flexHalf}>
                      <AppButton
                        title="Reverse & Replace"
                        variant="primary"
                        size="md"
                        onPress={() => setFormMode('reverse_replace')}
                        testID="detail-reverse-replace-btn"
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            </ListCard>
          </View>
        )}
      </PageSurface>

      <IncomeFormModal
        visible={formMode !== null}
        mode={formMode ?? 'edit'}
        currencyCode={activeCurrency}
        categories={categories}
        closedMonths={closedMonths}
        initialValues={
          detail
            ? {
                categoryId: detail.categoryId,
                transactionDate: detail.transactionDate,
                amountPaise: detail.amountPaise,
                paymentMethod: detail.paymentMethod,
                referenceNo: detail.referenceNo,
                description: detail.description,
              }
            : undefined
        }
        existingAttachmentName={detail?.attachment?.relativePath.split('/').pop() ?? null}
        onAddQuickCategory={(name) => getAppContainer().incomeUseCases.createIncomeCategory(name)}
        onCategoryCreated={(created) =>
          setCategories((prev) =>
            [...prev.filter((c) => c.id !== created.id), created].sort((a, b) =>
              a.name.localeCompare(b.name)
            )
          )
        }
        onClose={() => setFormMode(null)}
        onSubmit={handleFormSubmit}
      />

      <ConfirmationModal
        visible={deleteConfirmOpen}
        tone="danger"
        title="Delete Income Entry?"
        description="Removes this open-period income from active totals, reverses its payment ledger inflow, and cleans up any attached receipt file."
        confirmLabel="Delete Income"
        loading={deleting}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => {
          setDeleteConfirmOpen(false);
          handleDelete().catch(() => undefined);
        }}
      />

      <BottomSheetModal
        visible={reverseOnlyOpen}
        title="Reverse Income Entry (OD-007)"
        subtitle="Preserves audit history and reverses payment ledger inflow cleanly"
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
              testID="reverse-only-error-banner"
            />
          ) : null}
          <AppInput
            label="Reversal Reason"
            value={reverseOnlyReason}
            onChangeText={setReverseOnlyReason}
            placeholder="e.g. Duplicate sale entry"
            required
            testID="reverse-only-reason-input"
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
                testID="confirm-reverse-only-btn"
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
    height: 200,
    borderWidth: 1,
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
