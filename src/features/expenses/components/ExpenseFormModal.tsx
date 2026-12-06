import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { File } from 'expo-file-system';
import type { PeriodMonth } from '@core/domain/BusinessDate';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import type { MoneyPaise } from '@core/domain/MoneyPaise';
import {
  EXPENSE_PAYMENT_METHODS,
  isProtectedSalaryCategory,
  validateExpenseInput,
  validateExpenseReversalReason,
  type ExpenseCategoryItem,
  type ExpensePaymentMethod,
} from '@features/expenses/domain/expensePolicy';
import type { CandidateAttachmentInput } from '@shared/services/AttachmentStoragePort';
import {
  AppButton,
  AppIcon,
  AppInput,
  BottomSheetModal,
  CurrencyInput,
  DatePickerField,
  FilterChipGroup,
  SelectDropdown,
  StatusPill,
  ToastBanner,
  type FilterChipOption,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export type ExpenseFormMode = 'create' | 'edit' | 'reverse_replace';

export interface ExpenseFormSubmitPayload {
  categoryId: string;
  transactionDate: string;
  amountPaise: MoneyPaise;
  paymentMethod: ExpensePaymentMethod;
  vendorName: string | null;
  description: string | null;
  attachmentMode: 'KEEP' | 'REMOVE' | 'REPLACE';
  attachmentCandidate: CandidateAttachmentInput | null;
  reversalReason?: string;
}

const PAYMENT_METHOD_OPTIONS: ReadonlyArray<FilterChipOption<ExpensePaymentMethod>> =
  EXPENSE_PAYMENT_METHODS.map((m) => ({
    value: m.value,
    label: m.label,
    testID: `expense-method-${m.value}`,
  }));

export function ExpenseFormModal({
  visible,
  mode,
  currencyCode,
  categories,
  closedMonths,
  initialValues,
  existingAttachmentName,
  onAddQuickCategory,
  onCategoryCreated,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  mode: ExpenseFormMode;
  currencyCode: string;
  categories: ExpenseCategoryItem[];
  closedMonths: PeriodMonth[];
  initialValues?: {
    categoryId: string;
    transactionDate: string;
    amountPaise: MoneyPaise | null;
    paymentMethod: ExpensePaymentMethod;
    vendorName: string | null;
    description: string | null;
  };
  existingAttachmentName?: string | null;
  onAddQuickCategory?: (name: string) => Promise<ExpenseCategoryItem>;
  onCategoryCreated?: (created: ExpenseCategoryItem) => void;
  onClose: () => void;
  onSubmit: (payload: ExpenseFormSubmitPayload) => Promise<void>;
}) {
  const { tokens } = useAppTheme();
  const [amountPaise, setAmountPaise] = useState<MoneyPaise | null>(null);
  const [categoryId, setCategoryId] = useState<string>('');
  const [localAddedCategories, setLocalAddedCategories] = useState<ExpenseCategoryItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>('CASH');
  const [transactionDate, setTransactionDate] = useState<string>(todayLocalBusinessDate());
  const [vendorName, setVendorName] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [reversalReason, setReversalReason] = useState<string>('');

  const [attachmentMode, setAttachmentMode] = useState<'KEEP' | 'REMOVE' | 'REPLACE'>('KEEP');
  const [pickedAttachment, setPickedAttachment] = useState<CandidateAttachmentInput | null>(null);
  const [pickerWarning, setPickerWarning] = useState<string | null>(null);

  const [addingCat, setAddingCat] = useState(false);
  const [quickCatName, setQuickCatName] = useState('');
  const [catBusy, setCatBusy] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const wasVisibleRef = useRef(false);

  const manualCategories = useMemo(() => {
    const map = new Map<string, ExpenseCategoryItem>();
    for (const c of categories) {
      if (!isProtectedSalaryCategory(c)) {
        map.set(c.id, c);
      }
    }
    for (const c of localAddedCategories) {
      if (!isProtectedSalaryCategory(c)) {
        map.set(c.id, c);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [categories, localAddedCategories]);

  useEffect(() => {
    const justOpened = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!justOpened) return;

    setErrorMsg(null);
    setPickerWarning(null);
    setAddingCat(false);
    setQuickCatName('');
    setReversalReason('');
    setPickedAttachment(null);
    setLocalAddedCategories([]);

    const manualActive = categories.filter(
      (c) => c.status === 'ACTIVE' && !isProtectedSalaryCategory(c)
    );
    const activeFallbackId =
      manualActive[0]?.id ?? categories.find((c) => !isProtectedSalaryCategory(c))?.id ?? '';

    if (initialValues) {
      setAmountPaise(initialValues.amountPaise);
      const initCat = categories.find((c) => c.id === initialValues.categoryId);
      const resolvedCategoryId =
        initCat && !isProtectedSalaryCategory(initCat)
          ? mode === 'reverse_replace' && initCat.status !== 'ACTIVE'
            ? activeFallbackId
            : initCat.id
          : activeFallbackId;
      setCategoryId(resolvedCategoryId);
      setPaymentMethod(initialValues.paymentMethod);
      setTransactionDate(
        mode === 'reverse_replace' &&
          closedMonths.includes(initialValues.transactionDate.slice(0, 7) as PeriodMonth)
          ? todayLocalBusinessDate()
          : initialValues.transactionDate
      );
      setVendorName(initialValues.vendorName ?? '');
      setDescription(initialValues.description ?? '');
      setAttachmentMode(existingAttachmentName ? 'KEEP' : 'REMOVE');
    } else {
      setAmountPaise(null);
      setCategoryId(activeFallbackId);
      setPaymentMethod('CASH');
      setTransactionDate(todayLocalBusinessDate());
      setVendorName('');
      setDescription('');
      setAttachmentMode('REMOVE');
    }
  }, [visible, initialValues, existingAttachmentName, categories, mode, closedMonths]);

  useEffect(() => {
    if (!visible || categoryId || manualCategories.length === 0) return;
    const activeFallbackId =
      manualCategories.find((c) => c.status === 'ACTIVE')?.id ?? manualCategories[0]?.id ?? '';
    if (activeFallbackId) {
      setCategoryId(activeFallbackId);
    }
  }, [visible, categoryId, manualCategories]);

  const categoryOptions = useMemo(
    () =>
      manualCategories
        .filter((c) => mode !== 'reverse_replace' || c.status === 'ACTIVE' || c.id === categoryId)
        .map((c) => ({
          value: c.id,
          label: c.name,
          subtitle: c.isSystemDefault ? 'System Default' : 'Custom Category',
          badge: c.status === 'INACTIVE' ? 'Inactive' : undefined,
        })),
    [manualCategories, mode, categoryId]
  );

  const selectedMonth = transactionDate.slice(0, 7) as PeriodMonth;
  const isClosedTargetMonth = closedMonths.includes(selectedMonth);

  const handlePickReceipt = async () => {
    setPickerWarning(null);
    try {
      const picked = await File.pickFileAsync(undefined, '*/*');
      const selected = Array.isArray(picked) ? picked[0] : picked;
      if (!selected) return;
      setPickedAttachment({
        sourceUri: selected.uri,
        mimeType: selected.type || 'image/jpeg',
        fileName: selected.name,
      });
      setAttachmentMode('REPLACE');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        return;
      }
      setPickerWarning(
        `Could not pick file (${msg}). You can still save the expense without a receipt.`
      );
    }
  };

  const handleCreateQuickCategory = async () => {
    if (!onAddQuickCategory || catBusy) return;
    setCatBusy(true);
    setErrorMsg(null);
    try {
      const created = await onAddQuickCategory(quickCatName);
      setLocalAddedCategories((prev) => [...prev, created]);
      onCategoryCreated?.(created);
      setCategoryId(created.id);
      setQuickCatName('');
      setAddingCat(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add expense category.');
    } finally {
      setCatBusy(false);
    }
  };

  const handleSave = async () => {
    if (submitting) return;
    setErrorMsg(null);
    try {
      const validated = validateExpenseInput({
        categoryId,
        transactionDate,
        amountPaise: amountPaise ?? 0,
        paymentMethod,
        vendorName,
        description,
      });
      const validReason =
        mode === 'reverse_replace' ? validateExpenseReversalReason(reversalReason) : undefined;

      setSubmitting(true);
      await onSubmit({
        categoryId: validated.categoryId,
        transactionDate: validated.transactionDate,
        amountPaise: validated.amountPaise,
        paymentMethod: validated.paymentMethod,
        vendorName: validated.vendorName,
        description: validated.description,
        attachmentMode,
        attachmentCandidate: pickedAttachment,
        reversalReason: validReason,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save expense transaction.');
    } finally {
      setSubmitting(false);
    }
  };

  const sheetTitle =
    mode === 'edit'
      ? 'Edit Expense Entry'
      : mode === 'reverse_replace'
        ? 'Reverse & Record Replacement'
        : 'Record Expense';

  return (
    <BottomSheetModal
      visible={visible}
      maxHeightRatio={0.9}
      title={sheetTitle}
      subtitle="Persists offline in SQLite & writes OUTFLOW ledger entry"
      onClose={onClose}
    >
      <View style={{ gap: tokens.spacing.mdCompact }}>
        {errorMsg ? (
          <ToastBanner
            visible
            tone="error"
            title="Validation Error"
            message={errorMsg}
            onDismiss={() => setErrorMsg(null)}
            testID="expense-form-error-banner"
          />
        ) : null}

        {pickerWarning ? (
          <ToastBanner
            visible
            tone="warning"
            title="Attachment Warning"
            message={pickerWarning}
            onDismiss={() => setPickerWarning(null)}
            testID="expense-form-picker-warning"
          />
        ) : null}

        {isClosedTargetMonth ? (
          <ToastBanner
            visible
            tone="warning"
            title={`Closed Period (${selectedMonth})`}
            message="Direct expense entries or edits into a closed month are blocked under OD-007. Choose an open date or unlock the month from Month Close Control."
            testID="expense-form-closed-period-warning"
          />
        ) : null}

        {mode === 'reverse_replace' ? (
          <AppInput
            label="Reversal Reason"
            value={reversalReason}
            onChangeText={setReversalReason}
            placeholder="e.g. Incorrect vendor bill before closing"
            required
            testID="expense-reversal-reason-input"
          />
        ) : null}

        <CurrencyInput
          label="Expense Amount"
          amountPaise={amountPaise}
          onChangePaise={setAmountPaise}
          currencyCode={currencyCode}
          allowZero={false}
          required
          testID="expense-amount-input"
        />

        <View style={{ gap: tokens.spacing.xs }}>
          <SelectDropdown
            label="Expense Category"
            value={categoryId || null}
            options={categoryOptions}
            onSelect={setCategoryId}
            required
            testID="expense-category-select"
          />
          {onAddQuickCategory ? (
            addingCat ? (
              <View
                style={[
                  styles.quickCatBox,
                  {
                    borderColor: tokens.colors.border,
                    backgroundColor: tokens.colors.surfaceAlt,
                    borderRadius: tokens.radius.medium,
                  },
                ]}
              >
                <AppInput
                  label="New Expense Category Name"
                  value={quickCatName}
                  onChangeText={setQuickCatName}
                  placeholder="e.g. Packaging & Tape"
                  testID="quick-expense-cat-input"
                />
                <View style={styles.rowGap}>
                  <View style={styles.flexItem}>
                    <AppButton
                      title="Cancel"
                      variant="ghost"
                      size="md"
                      onPress={() => setAddingCat(false)}
                    />
                  </View>
                  <View style={styles.flexItem}>
                    <AppButton
                      title="Add"
                      variant="secondary"
                      size="md"
                      loading={catBusy}
                      onPress={() => {
                        handleCreateQuickCategory().catch(() => undefined);
                      }}
                      testID="quick-expense-cat-save"
                    />
                  </View>
                </View>
              </View>
            ) : (
              <View style={{ alignSelf: 'flex-start' }}>
                <AppButton
                  title="+ Add Custom Category"
                  variant="tertiary"
                  size="md"
                  fullWidth={false}
                  onPress={() => setAddingCat(true)}
                  testID="expense-add-quick-cat-btn"
                />
              </View>
            )
          ) : null}
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.label.fontSize,
              fontWeight: tokens.typography.label.fontWeight,
            }}
          >
            Payment Method *
          </Text>
          <FilterChipGroup
            scrollable={false}
            options={PAYMENT_METHOD_OPTIONS}
            value={paymentMethod}
            onChange={setPaymentMethod}
            testID="expense-payment-method-group"
          />
        </View>

        <DatePickerField
          label="Transaction Date"
          valueIsoDate={transactionDate}
          onChangeIsoDate={setTransactionDate}
          required
          testID="expense-date-picker"
        />

        <AppInput
          label="Vendor / Payee (Optional)"
          value={vendorName}
          onChangeText={setVendorName}
          placeholder="e.g. BESCOM Utility or Metro Wholesale"
          testID="expense-vendor-input"
        />

        <AppInput
          label="Notes / Description (Optional)"
          value={description}
          onChangeText={setDescription}
          placeholder="Bill number or expense details"
          multiline
          testID="expense-description-input"
        />

        <View
          style={[
            styles.attachCard,
            {
              borderColor: tokens.colors.border,
              backgroundColor: tokens.colors.surfaceAlt,
              borderRadius: tokens.radius.medium,
            },
          ]}
        >
          <View style={styles.rowBetween}>
            <View style={styles.attachTitleRow}>
              <AppIcon name="paperclip" size={16} color={tokens.colors.primary} />
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.label.fontSize,
                  fontWeight: '700',
                }}
              >
                Receipt Attachment (Optional)
              </Text>
            </View>
            {pickedAttachment ? (
              <StatusPill label="Staged" tone="info" />
            ) : attachmentMode === 'KEEP' && existingAttachmentName ? (
              <StatusPill label="Attached" tone="success" />
            ) : (
              <StatusPill label="None" tone="neutral" />
            )}
          </View>

          {pickedAttachment ? (
            <Text numberOfLines={1} style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
              {pickedAttachment.fileName ?? 'Receipt file'} ({pickedAttachment.mimeType})
            </Text>
          ) : attachmentMode === 'KEEP' && existingAttachmentName ? (
            <Text numberOfLines={1} style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
              Current file: {existingAttachmentName}
            </Text>
          ) : (
            <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
              Stored privately inside app sandbox with SHA-256 checksum.
            </Text>
          )}

          <View style={styles.rowGap}>
            <View style={styles.flexItem}>
              <AppButton
                title={
                  pickedAttachment || (attachmentMode === 'KEEP' && existingAttachmentName)
                    ? 'Replace File'
                    : '+ Attach Photo / PDF'
                }
                variant="outline"
                size="md"
                onPress={() => {
                  handlePickReceipt().catch(() => undefined);
                }}
                testID="pick-expense-attachment-btn"
              />
            </View>
            {pickedAttachment || (attachmentMode === 'KEEP' && existingAttachmentName) ? (
              <View style={styles.flexItem}>
                <AppButton
                  title="Remove"
                  variant="ghost"
                  size="md"
                  onPress={() => {
                    setPickedAttachment(null);
                    setAttachmentMode('REMOVE');
                  }}
                  testID="remove-expense-attachment-btn"
                />
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.rowGap}>
          <View style={styles.flexItem}>
            <AppButton
              title="Cancel"
              variant="secondary"
              size="lg"
              disabled={submitting}
              onPress={onClose}
              testID="cancel-expense-form-btn"
            />
          </View>
          <View style={styles.flexItemPrimary}>
            <AppButton
              title={
                mode === 'edit'
                  ? 'Save Changes'
                  : mode === 'reverse_replace'
                    ? 'Reverse & Replace'
                    : 'Save Expense'
              }
              variant="primary"
              size="lg"
              loading={submitting}
              disabled={isClosedTargetMonth}
              onPress={() => {
                handleSave().catch(() => undefined);
              }}
              testID="save-expense-submit-btn"
            />
          </View>
        </View>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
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
  flexItem: {
    flex: 1,
  },
  flexItemPrimary: {
    flex: 1.5,
  },
  quickCatBox: {
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  attachCard: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  attachTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
