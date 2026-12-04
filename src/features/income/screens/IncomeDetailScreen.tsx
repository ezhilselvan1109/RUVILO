import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import type { PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import {
  IncomeFormModal,
  type IncomeFormMode,
  type IncomeFormSubmitPayload,
} from '@features/income/components/IncomeFormModal';
import { useSessionStore } from '@core/session/SessionStore';
import {
  getPaymentMethodLabel,
  type IncomeCategoryItem,
  type IncomeDetailRecord,
} from '@features/income/domain/incomePolicy';
import type { AttachmentIntegrityResult } from '@features/income/services/AttachmentStorageService';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  ConfirmationModal,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getTransactionBadgeMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'IncomeDetail'>;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function IncomeDetailScreen({ route, navigation }: Props) {
  const { incomeId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<IncomeDetailRecord | null>(null);
  const [categories, setCategories] = useState<IncomeCategoryItem[]>([]);
  const [closedMonths, setClosedMonths] = useState<PeriodMonth[]>([]);
  const [attachmentIntegrity, setAttachmentIntegrity] = useState<AttachmentIntegrityResult | null>(
    null
  );

  const [formMode, setFormMode] = useState<IncomeFormMode | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [reverseOnlyOpen, setReverseOnlyOpen] = useState(false);
  const [reverseOnlyReason, setReverseOnlyReason] = useState('');
  const [reversingOnly, setReversingOnly] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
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
      setDetail(loaded);
      setCategories(cats);
      setClosedMonths(ledgerMeta.closedPeriodMonths);
      if (loaded.attachment) {
        const integrity = await uc.verifyIncomeAttachment({
          incomeId: loaded.id,
          attachmentId: loaded.attachment.id,
        });
        setAttachmentIntegrity(integrity);
      } else {
        setAttachmentIntegrity(null);
      }
    } catch (err) {
      setDetail(null);
      setAttachmentIntegrity(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load income details.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, incomeId]);

  useEffect(() => {
    loadDetail().catch(() => undefined);
    return navigation.addListener('focus', () => {
      loadDetail().catch(() => undefined);
    });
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
    setReversingOnly(true);
    setErrorMsg(null);
    try {
      await getAppContainer().incomeUseCases.reverseIncome(detail.id, reverseOnlyReason);
      setReverseOnlyOpen(false);
      setReverseOnlyReason('');
      await loadDetail();
      setNoticeMsg('Income entry reversed cleanly. Cash and channel totals recalculated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reverse income record.');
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
            Income Detail
          </Text>
          {detail ? (
            <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
              {detail.categoryName} · {getPaymentMethodLabel(detail.paymentMethod)}
            </Text>
          ) : null}
        </View>

        <View style={{ minWidth: 74, alignItems: 'flex-end' }}>
          {detail ? (
            <StatusPill
              label={
                detail.status === 'REVERSED'
                  ? getTransactionBadgeMeta('REVERSED').label
                  : detail.isClosedMonth
                    ? 'Closed Month'
                    : 'Active'
              }
              tone={
                detail.status === 'REVERSED'
                  ? 'danger'
                  : detail.isClosedMonth
                    ? 'neutral'
                    : 'success'
              }
            />
          ) : null}
        </View>
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md }}>
          <LoadingSkeleton variant="detail" count={2} />
        </View>
      ) : !detail ? (
        <View style={{ padding: tokens.spacing.md }}>
          <EmptyState
            iconGlyph="₹"
            title="Income Entry Not Found"
            description={errorMsg ?? 'This transaction is unavailable in the active business workspace.'}
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md, paddingBottom: 32 }}
        >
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
              message={`Reversed on ${detail.reversedAtUtc?.slice(0, 10) ?? '—'} · Reason: ${detail.reversalReason ?? 'None'}`}
            />
          ) : detail.isClosedMonth ? (
            <ToastBanner
              visible
              tone="warning"
              title="Closed Month Locked (OD-007)"
              message="Direct Edit & Delete are disabled for this closed period. Use Reversal or Reversal + Replacement below."
            />
          ) : null}

          {/* Main Summary Card */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                Inflow Amount ({getPaymentMethodLabel(detail.paymentMethod)})
              </Text>
              <Text
                style={{
                  color:
                    detail.status === 'REVERSED' ? tokens.colors.textMuted : tokens.colors.success,
                  fontSize: 28,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                  textDecorationLine: detail.status === 'REVERSED' ? 'line-through' : 'none',
                }}
              >
                +{formatMinorUnits(detail.amountPaise, activeCurrency)}
              </Text>

              <View style={styles.metaGrid}>
                <MetaCell label="Category" value={detail.categoryName} />
                <MetaCell label="Transaction Date" value={formatDisplayIsoDate(detail.transactionDate)} />
                <MetaCell label="Payment Method" value={getPaymentMethodLabel(detail.paymentMethod)} />
                <MetaCell label="Reference No" value={detail.referenceNo ?? 'None'} />
              </View>

              {detail.description ? (
                <View style={{ gap: 2 }}>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>Notes</Text>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 14 }}>
                    {detail.description}
                  </Text>
                </View>
              ) : null}
            </View>
          </ListCard>

          {/* Auditable Reversal Chain */}
          {detail.replacedOriginal || detail.replacementRecord ? (
            <ListCard padding="md">
              <View style={{ gap: 8 }}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                  Reversal Lineage (OD-007)
                </Text>
                {detail.replacedOriginal ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      navigation.push('IncomeDetail', { incomeId: detail.replacedOriginal!.id })
                    }
                    style={[
                      styles.linkBox,
                      {
                        borderColor: tokens.colors.border,
                        backgroundColor: tokens.colors.surfaceElevated,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                      Replaces reversed entry ({formatDisplayIsoDate(detail.replacedOriginal.transactionDate)}):{' '}
                      {formatMinorUnits(detail.replacedOriginal.amountPaise, activeCurrency)} →
                    </Text>
                  </Pressable>
                ) : null}
                {detail.replacementRecord ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      navigation.push('IncomeDetail', { incomeId: detail.replacementRecord!.id })
                    }
                    style={[
                      styles.linkBox,
                      {
                        borderColor: tokens.colors.border,
                        backgroundColor: tokens.colors.surfaceElevated,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Text style={{ color: tokens.colors.primary, fontSize: 12, fontWeight: '600' }}>
                      View replacement entry ({formatDisplayIsoDate(detail.replacementRecord.transactionDate)}):{' '}
                      {formatMinorUnits(detail.replacementRecord.amountPaise, activeCurrency)} →
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </ListCard>
          ) : null}

          {/* Private Receipt Attachment Preview */}
          <ListCard padding="md">
            <View style={{ gap: 8 }}>
              <View style={styles.btnPair}>
                <Text style={{ flex: 1, color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                  App-Private Receipt Attachment
                </Text>
                {detail.attachment && attachmentIntegrity ? (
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
                ) : null}
              </View>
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
                          backgroundColor: tokens.colors.surfaceElevated,
                          borderColor: tokens.colors.border,
                          borderRadius: tokens.radius.md,
                        },
                      ]}
                    />
                  ) : null}
                  <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                    Type: {detail.attachment.mimeType} · Size: {formatBytes(detail.attachment.fileSizeBytes)}
                  </Text>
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

          {/* Actions */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                Transaction Actions
              </Text>

              <View style={styles.btnPair}>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Edit Income"
                    variant="secondary"
                    size="md"
                    disabled={!canModifyOpen}
                    onPress={() => setFormMode('edit')}
                    testID="detail-edit-income-btn"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Delete Entry"
                    variant="destructive"
                    size="md"
                    disabled={!canModifyOpen}
                    onPress={() => setDeleteConfirmOpen(true)}
                    testID="detail-delete-income-btn"
                  />
                </View>
              </View>

              {canReverse ? (
                <View style={styles.btnPair}>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Reverse Entry"
                      variant="outline"
                      size="md"
                      onPress={() => {
                        setReverseOnlyReason('');
                        setReverseOnlyOpen(true);
                      }}
                      testID="detail-reverse-only-btn"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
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
        </ScrollView>
      )}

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
        <AppInput
          label="Reversal Reason"
          value={reverseOnlyReason}
          onChangeText={setReverseOnlyReason}
          placeholder="e.g. Duplicate sale entry"
          required
          testID="reverse-only-reason-input"
        />
        <AppButton
          title="Confirm Reversal"
          variant="destructive"
          loading={reversingOnly}
          onPress={() => {
            handleReverseOnly().catch(() => undefined);
          }}
          testID="confirm-reverse-only-btn"
        />
      </BottomSheetModal>
    </SafeAreaView>
  );
}

function MetaCell({ label, value }: { label: string; value: string }) {
  const { tokens } = useAppTheme();
  return (
    <View style={{ width: '48%' }}>
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>{label}</Text>
      <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '600' }}>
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: {
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  linkBox: {
    borderWidth: 1,
    padding: 10,
  },
  previewImg: {
    width: '100%',
    height: 200,
    borderWidth: 1,
  },
  btnPair: {
    flexDirection: 'row',
    gap: 8,
  },
});
