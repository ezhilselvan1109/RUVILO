import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import type { PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  ExpenseFormModal,
  type ExpenseFormMode,
  type ExpenseFormSubmitPayload,
} from '@features/expenses/components/ExpenseFormModal';
import {
  getExpensePaymentMethodLabel,
  type ExpenseCategoryItem,
  type ExpenseDetailRecord,
} from '@features/expenses/domain/expensePolicy';
import type { AttachmentIntegrityResult } from '@shared/services/AttachmentStoragePort';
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

type Props = NativeStackScreenProps<RootStackParamList, 'ExpenseDetail'>;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ExpenseDetailScreen({ route, navigation }: Props) {
  const { expenseId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<ExpenseDetailRecord | null>(null);
  const [categories, setCategories] = useState<ExpenseCategoryItem[]>([]);
  const [closedMonths, setClosedMonths] = useState<PeriodMonth[]>([]);
  const [attachmentIntegrity, setAttachmentIntegrity] = useState<AttachmentIntegrityResult | null>(
    null
  );

  const [formMode, setFormMode] = useState<ExpenseFormMode | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [reverseOnlyOpen, setReverseOnlyOpen] = useState(false);
  const [reverseOnlyReason, setReverseOnlyReason] = useState('');
  const [reversingOnly, setReversingOnly] = useState(false);

  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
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
      setDetail(rec);
      setCategories(cats);
      setClosedMonths(closed);

      if (rec.attachment) {
        try {
          const check = await container.expenseUseCases.verifyExpenseAttachment({
            expenseId: rec.id,
            attachmentId: rec.attachment.id,
          });
          setAttachmentIntegrity(check);
        } catch {
          setAttachmentIntegrity({ status: 'MISSING' });
        }
      } else {
        setAttachmentIntegrity(null);
      }
    } catch (err) {
      setDetail(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load expense detail.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, expenseId]);

  useEffect(() => {
    loadDetail().catch(() => undefined);
    return navigation.addListener('focus', () => {
      loadDetail().catch(() => undefined);
    });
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
    setReversingOnly(true);
    setErrorMsg(null);
    try {
      await getAppContainer().expenseUseCases.reverseExpense(detail.id, reverseOnlyReason);
      setReverseOnlyOpen(false);
      setReverseOnlyReason('');
      await loadDetail();
      setNoticeMsg('Expense entry reversed cleanly. Cash and channel balances recalculated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reverse expense record.');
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
            Expense Detail
          </Text>
          {detail ? (
            <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
              {detail.categoryName} · {getExpensePaymentMethodLabel(detail.paymentMethod)}
            </Text>
          ) : null}
        </View>

        <View style={{ minWidth: 84, alignItems: 'flex-end' }}>
          {detail ? (
            <StatusPill
              label={
                detail.status === 'REVERSED'
                  ? getTransactionBadgeMeta('REVERSED').label
                  : detail.isSalaryLinked
                    ? getTransactionBadgeMeta('SALARY_LINKED').label
                    : detail.isClosedMonth
                      ? getTransactionBadgeMeta('CLOSED_MONTH').label
                      : 'Active'
              }
              tone={
                detail.status === 'REVERSED'
                  ? 'danger'
                  : detail.isSalaryLinked
                    ? 'info'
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
            title="Expense Entry Not Found"
            description={errorMsg ?? 'This expense transaction is unavailable in the active workspace.'}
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
              message="This expense was generated by a salary payout. Edit, delete, and reversal actions are disabled here and must be managed from Payroll."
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
              message="Direct Edit & Delete are disabled for this closed period. Use Reversal / Replacement below or open Month Close Control."
            />
          ) : null}

          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                Outflow Amount ({getExpensePaymentMethodLabel(detail.paymentMethod)})
              </Text>
              <Text
                style={{
                  color:
                    detail.status === 'REVERSED' ? tokens.colors.textMuted : tokens.colors.error,
                  fontSize: 28,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                  textDecorationLine: detail.status === 'REVERSED' ? 'line-through' : 'none',
                }}
              >
                -{formatMinorUnits(detail.amountPaise, activeCurrency)}
              </Text>

              <View style={styles.metaGrid}>
                <MetaCell label="Category" value={detail.categoryName} />
                <MetaCell label="Transaction Date" value={formatDisplayIsoDate(detail.transactionDate)} />
                <MetaCell label="Payment Method" value={getExpensePaymentMethodLabel(detail.paymentMethod)} />
                <MetaCell label="Vendor / Payee" value={detail.vendorName ?? 'None'} />
                {detail.salaryPaymentId ? (
                  <MetaCell label="Payroll Payment ID" value={detail.salaryPaymentId} />
                ) : null}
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
                      navigation.push('ExpenseDetail', { expenseId: detail.replacedOriginal!.id })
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
                      navigation.push('ExpenseDetail', { expenseId: detail.replacementRecord!.id })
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
                      message="The local receipt file is missing or corrupted on disk. The expense record and ledger balances remain intact."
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
                  No receipt file attached to this expense entry.
                </Text>
              )}
            </View>
          </ListCard>

          {canModifyOpen ? (
            <View style={styles.btnPair}>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Edit Entry"
                  variant="secondary"
                  onPress={() => setFormMode('edit')}
                  testID="edit-expense-btn"
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Delete Entry"
                  variant="destructive"
                  onPress={() => setDeleteConfirmOpen(true)}
                  testID="delete-expense-btn"
                />
              </View>
            </View>
          ) : null}

          {canReverse && detail.isClosedMonth ? (
            <View style={{ gap: 10 }}>
              <AppButton
                title="Reverse & Record Replacement (OD-007)"
                variant="primary"
                onPress={() => setFormMode('reverse_replace')}
                testID="reverse-replace-expense-btn"
              />
              <AppButton
                title="Reverse Entry Only"
                variant="outline"
                onPress={() => setReverseOnlyOpen(true)}
                testID="reverse-only-expense-btn"
              />
              <AppButton
                title="Open Month Close Control (SCR-21)"
                variant="ghost"
                onPress={() => navigation.navigate('ClosedPeriods')}
                testID="open-closed-periods-from-detail-btn"
              />
            </View>
          ) : null}
        </ScrollView>
      )}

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
        <AppInput
          label="Reversal Reason"
          value={reverseOnlyReason}
          onChangeText={setReverseOnlyReason}
          placeholder="e.g. Cancelled vendor invoice"
          required
          testID="reverse-only-expense-reason-input"
        />
        <AppButton
          title="Confirm Reversal"
          variant="destructive"
          loading={reversingOnly}
          onPress={() => {
            handleReverseOnly().catch(() => undefined);
          }}
          testID="confirm-reverse-only-expense-btn"
        />
      </BottomSheetModal>
    </SafeAreaView>
  );
}

function MetaCell({ label, value }: { label: string; value: string }) {
  const { tokens } = useAppTheme();
  return (
    <View style={styles.metaCell}>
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
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingTop: 4,
  },
  metaCell: {
    minWidth: '45%',
    gap: 2,
  },
  linkBox: {
    borderWidth: 1,
    padding: 10,
  },
  previewImg: {
    width: '100%',
    height: 190,
    borderWidth: 1,
  },
  btnPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
