import { StyleSheet, View } from 'react-native';
import type { MoneyPaise } from '@core/domain/MoneyPaise';
import {
  MAX_ADVANCE_NOTES_LENGTH,
  type AdvancePaymentMethod,
} from '@features/advances/domain/advancePolicy';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  CurrencyInput,
  DatePickerField,
  SelectDropdown,
  ToastBanner,
  type SelectOption,
} from '@shared/components';
import { AdvanceChannelSelector } from './AdvanceUiHelpers';

export interface IssueAdvanceSheetProps {
  visible: boolean;
  busy: boolean;
  currencyCode: string;
  employeeOptions: Array<SelectOption<string>>;
  employeeId: string | null;
  onChangeEmployeeId: (id: string) => void;
  amountPaise: MoneyPaise | null;
  onChangeAmountPaise: (val: MoneyPaise | null) => void;
  issueDate: string;
  onChangeIssueDate: (date: string) => void;
  paymentMethod: AdvancePaymentMethod;
  onChangePaymentMethod: (method: AdvancePaymentMethod) => void;
  notes: string;
  onChangeNotes: (notes: string) => void;
  lowCashWarning: boolean;
  error: string | null;
  onDismissError: () => void;
  onCancel: () => void;
  onSubmit: () => void;
}

/**
 * Keyboard-safe Issue Salary Advance form sheet (`RED-009 §B`), strictly scoped
 * to schema v3 / `AdvanceUseCases.issueAdvance` supported fields (`D3`).
 */
export function IssueAdvanceSheet({
  visible,
  busy,
  currencyCode,
  employeeOptions,
  employeeId,
  onChangeEmployeeId,
  amountPaise,
  onChangeAmountPaise,
  issueDate,
  onChangeIssueDate,
  paymentMethod,
  onChangePaymentMethod,
  notes,
  onChangeNotes,
  lowCashWarning,
  error,
  onDismissError,
  onCancel,
  onSubmit,
}: IssueAdvanceSheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      maxHeightRatio={0.9}
      onClose={() => {
        if (!busy) onCancel();
      }}
      title="Issue Salary Advance"
      subtitle="Creates Cash/Channel Outflow without affecting P&L (FIN-REC-001)"
    >
      <View style={styles.formStack}>
        <SelectDropdown
          label="Active Employee"
          value={employeeId}
          options={employeeOptions}
          onSelect={onChangeEmployeeId}
          required
          disabled={busy}
          searchable={employeeOptions.length > 5}
          testID="adv-issue-employee-dropdown"
        />

        <CurrencyInput
          label="Advance Amount"
          amountPaise={amountPaise}
          onChangePaise={onChangeAmountPaise}
          currencyCode={currencyCode}
          allowZero={false}
          editable={!busy}
          required
          testID="adv-issue-amount-input"
        />

        <DatePickerField
          label="Issue Date"
          valueIsoDate={issueDate}
          onChangeIsoDate={onChangeIssueDate}
          disabled={busy}
          required
          testID="adv-issue-date-input"
        />

        <AdvanceChannelSelector
          label="Payment Method"
          value={paymentMethod}
          onChange={onChangePaymentMethod}
          disabled={busy}
          testIdPrefix="adv-issue-method"
        />

        {lowCashWarning ? (
          <ToastBanner
            visible
            tone="warning"
            title="Negative Cash Warning (W3-Q3)"
            message="Issuing this CASH advance exceeds your current Physical Cash Balance. You can still proceed if drawer cash is covered externally."
          />
        ) : null}

        <AppInput
          label="Notes (Optional)"
          value={notes}
          onChangeText={onChangeNotes}
          placeholder="e.g. Festival or urgent advance"
          multiline
          maxLength={MAX_ADVANCE_NOTES_LENGTH}
          editable={!busy}
          testID="adv-issue-notes-input"
        />

        {error ? (
          <ToastBanner
            visible
            tone="error"
            title="Advance Not Saved"
            message={error}
            onDismiss={onDismissError}
          />
        ) : null}

        <View style={styles.actionRow}>
          <View style={styles.cancelCol}>
            <AppButton
              title="Cancel"
              variant="secondary"
              disabled={busy}
              onPress={onCancel}
              testID="adv-cancel-issue-btn"
            />
          </View>
          <View style={styles.submitCol}>
            <AppButton
              title="Issue Advance"
              variant="primary"
              loading={busy}
              disabled={busy}
              onPress={onSubmit}
              testID="adv-save-issue-btn"
            />
          </View>
        </View>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  formStack: {
    gap: 12,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 4,
  },
  cancelCol: {
    flex: 1,
  },
  submitCol: {
    flex: 1.5,
  },
});
