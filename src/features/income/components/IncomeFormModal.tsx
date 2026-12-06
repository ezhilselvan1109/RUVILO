import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { File } from 'expo-file-system';
import type { PeriodMonth } from '@core/domain/BusinessDate';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import type { MoneyPaise } from '@core/domain/MoneyPaise';
import {
  INCOME_PAYMENT_METHODS,
  validateIncomeInput,
  validateReversalReason,
  type IncomeCategoryItem,
  type IncomePaymentMethod,
} from '@features/income/domain/incomePolicy';
import type { CandidateAttachmentInput } from '@features/income/services/AttachmentStorageService';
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

export type IncomeFormMode = 'create' | 'edit' | 'reverse_replace';

export interface IncomeFormSubmitPayload {
  categoryId: string;
  transactionDate: string;
  amountPaise: MoneyPaise;
  paymentMethod: IncomePaymentMethod;
  referenceNo: string | null;
  description: string | null;
  attachmentMode: 'KEEP' | 'REMOVE' | 'REPLACE';
  attachmentCandidate: CandidateAttachmentInput | null;
  reversalReason?: string;
}

const PAYMENT_METHOD_OPTIONS: ReadonlyArray<FilterChipOption<IncomePaymentMethod>> =
  INCOME_PAYMENT_METHODS.map((m) => ({
    value: m.value,
    label: m.label,
    testID: `income-method-${m.value}`,
  }));

export function IncomeFormModal({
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
  mode: IncomeFormMode;
  currencyCode: string;
  categories: IncomeCategoryItem[];
  closedMonths: PeriodMonth[];
  initialValues?: {
    categoryId: string;
    transactionDate: string;
    amountPaise: MoneyPaise | null;
    paymentMethod: IncomePaymentMethod;
    referenceNo: string | null;
    description: string | null;
  };
  existingAttachmentName?: string | null;
  onAddQuickCategory?: (name: string) => Promise<IncomeCategoryItem>;
  onCategoryCreated?: (created: IncomeCategoryItem) => void;
  onClose: () => void;
  onSubmit: (payload: IncomeFormSubmitPayload) => Promise<void>;
}) {
  const { tokens } = useAppTheme();
  const [amountPaise, setAmountPaise] = useState<MoneyPaise | null>(null);
  const [categoryId, setCategoryId] = useState<string>('');
  const [localAddedCategories, setLocalAddedCategories] = useState<IncomeCategoryItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<IncomePaymentMethod>('CASH');
  const [transactionDate, setTransactionDate] = useState<string>(todayLocalBusinessDate());
  const [referenceNo, setReferenceNo] = useState<string>('');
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

  const mergedCategories = useMemo(() => {
    const map = new Map<string, IncomeCategoryItem>();
    for (const c of categories) {
      map.set(c.id, c);
    }
    for (const c of localAddedCategories) {
      map.set(c.id, c);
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

    const activeFallbackId =
      categories.find((c) => c.status === 'ACTIVE')?.id ?? categories[0]?.id ?? '';
    if (initialValues) {
      setAmountPaise(initialValues.amountPaise);
      const initCat = categories.find((c) => c.id === initialValues.categoryId);
      const resolvedCategoryId =
        mode === 'reverse_replace' && initCat?.status !== 'ACTIVE'
          ? activeFallbackId
          : initialValues.categoryId || activeFallbackId;
      setCategoryId(resolvedCategoryId);
      setPaymentMethod(initialValues.paymentMethod);
      setTransactionDate(
        mode === 'reverse_replace' &&
          closedMonths.includes(initialValues.transactionDate.slice(0, 7) as PeriodMonth)
          ? todayLocalBusinessDate()
          : initialValues.transactionDate
      );
      setReferenceNo(initialValues.referenceNo ?? '');
      setDescription(initialValues.description ?? '');
      setAttachmentMode(existingAttachmentName ? 'KEEP' : 'REMOVE');
    } else {
      setAmountPaise(null);
      setCategoryId(activeFallbackId);
      setPaymentMethod('CASH');
      setTransactionDate(todayLocalBusinessDate());
      setReferenceNo('');
      setDescription('');
      setAttachmentMode('REMOVE');
    }
  }, [visible, initialValues, existingAttachmentName, categories, mode, closedMonths]);

  useEffect(() => {
    if (!visible || categoryId || mergedCategories.length === 0) return;
    const activeFallbackId =
      mergedCategories.find((c) => c.status === 'ACTIVE')?.id ?? mergedCategories[0]?.id ?? '';
    if (activeFallbackId) {
      setCategoryId(activeFallbackId);
    }
  }, [visible, categoryId, mergedCategories]);

  const categoryOptions = useMemo(
    () =>
      mergedCategories
        .filter((c) => mode !== 'reverse_replace' || c.status === 'ACTIVE' || c.id === categoryId)
        .map((c) => ({
          value: c.id,
          label: c.name,
          subtitle: c.isSystemDefault ? 'System Default' : 'Custom Category',
          badge: c.status === 'INACTIVE' ? 'Inactive' : undefined,
        })),
    [mergedCategories, mode, categoryId]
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
        `Could not pick file (${msg}). You can still save the income without a receipt.`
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add category.');
    } finally {
      setCatBusy(false);
    }
  };

  const handleSave = async () => {
    if (submitting) return;
    setErrorMsg(null);
    try {
      const validated = validateIncomeInput({
        categoryId,
        transactionDate,
        amountPaise: amountPaise ?? 0,
        paymentMethod,
        referenceNo,
        description,
      });
      const validReason =
        mode === 'reverse_replace' ? validateReversalReason(reversalReason) : undefined;

      setSubmitting(true);
      await onSubmit({
        categoryId: validated.categoryId,
        transactionDate: validated.transactionDate,
        amountPaise: validated.amountPaise,
        paymentMethod: validated.paymentMethod,
        referenceNo: validated.referenceNo,
        description: validated.description,
        attachmentMode,
        attachmentCandidate: pickedAttachment,
        reversalReason: validReason,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save income transaction.');
    } finally {
      setSubmitting(false);
    }
  };

  const sheetTitle =
    mode === 'edit'
      ? 'Edit Income Entry'
      : mode === 'reverse_replace'
        ? 'Reverse & Record Replacement'
        : 'Record Income';

  return (
    <BottomSheetModal
      visible={visible}
      maxHeightRatio={0.9}
      title={sheetTitle}
      subtitle="Persists offline in SQLite & updates channel balances"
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
            testID="income-form-error-banner"
          />
        ) : null}

        {pickerWarning ? (
          <ToastBanner
            visible
            tone="warning"
            title="Attachment Warning"
            message={pickerWarning}
            onDismiss={() => setPickerWarning(null)}
            testID="income-form-picker-warning"
          />
        ) : null}

        {isClosedTargetMonth ? (
          <ToastBanner
            visible
            tone="warning"
            title={`Closed Period (${selectedMonth})`}
            message="Direct income entries or edits into a closed month are blocked under OD-007. Choose an open date."
            testID="income-form-closed-period-warning"
          />
        ) : null}

        {mode === 'reverse_replace' ? (
          <AppInput
            label="Reversal Reason"
            value={reversalReason}
            onChangeText={setReversalReason}
            placeholder="e.g. Wrong amount entered before month close"
            required
            testID="income-reversal-reason-input"
          />
        ) : null}

        <CurrencyInput
          label="Income Amount"
          amountPaise={amountPaise}
          onChangePaise={setAmountPaise}
          currencyCode={currencyCode}
          allowZero={false}
          required
          testID="income-amount-input"
        />

        <View style={{ gap: tokens.spacing.xs }}>
          <SelectDropdown
            label="Income Category"
            value={categoryId || null}
            options={categoryOptions}
            onSelect={setCategoryId}
            required
            testID="income-category-select"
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
                  label="New Category Name"
                  value={quickCatName}
                  onChangeText={setQuickCatName}
                  placeholder="e.g. Catering Orders"
                  testID="quick-income-cat-input"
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
                      testID="quick-income-cat-save"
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
                  testID="income-add-quick-cat-btn"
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
            testID="income-payment-method-group"
          />
        </View>

        <DatePickerField
          label="Transaction Date"
          valueIsoDate={transactionDate}
          onChangeIsoDate={setTransactionDate}
          required
          testID="income-date-picker"
        />

        <AppInput
          label="Reference / Invoice No (Optional)"
          value={referenceNo}
          onChangeText={setReferenceNo}
          placeholder="e.g. INV-204 or UPI Ref"
          testID="income-reference-input"
        />

        <AppInput
          label="Notes / Description (Optional)"
          value={description}
          onChangeText={setDescription}
          placeholder="Customer or shift details"
          multiline
          testID="income-description-input"
        />

        {/* Optional App-Private Receipt Attachment */}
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
                testID="pick-income-attachment-btn"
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
                  testID="remove-income-attachment-btn"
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
              testID="cancel-income-form-btn"
            />
          </View>
          <View style={styles.flexItemPrimary}>
            <AppButton
              title={
                mode === 'edit'
                  ? 'Save Changes'
                  : mode === 'reverse_replace'
                    ? 'Reverse & Replace'
                    : 'Save Income'
              }
              variant="primary"
              size="lg"
              loading={submitting}
              disabled={isClosedTargetMonth}
              onPress={() => {
                handleSave().catch(() => undefined);
              }}
              testID="save-income-submit-btn"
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
