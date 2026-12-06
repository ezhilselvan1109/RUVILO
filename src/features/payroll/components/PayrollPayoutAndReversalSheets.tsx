import { StyleSheet, Text, View } from 'react-native';
import { formatMinorUnits, type MoneyPaise } from '@core/domain/MoneyPaise';
import {
  PAYROLL_PAYMENT_METHODS,
  type PaymentMethod,
  type PayrollItemDetailEntry,
} from '@features/payroll/domain/payrollPolicy';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  CodeBadge,
  CurrencyInput,
  DatePickerField,
  FilterChipGroup,
  ListCard,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

const CHANNEL_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK: 'Bank',
  CARD: 'Card',
};

export interface PaySalarySheetProps {
  entry: PayrollItemDetailEntry | null;
  currencyCode: string;
  minorDecimals: number;
  busy: boolean;
  amountPaise: MoneyPaise | null;
  onChangeAmountPaise: (val: MoneyPaise | null) => void;
  paymentDate: string;
  onChangePaymentDate: (date: string) => void;
  paymentMethod: PaymentMethod;
  onChangePaymentMethod: (method: PaymentMethod) => void;
  referenceNo: string;
  onChangeReferenceNo: (ref: string) => void;
  notes: string;
  onChangeNotes: (notes: string) => void;
  payMonthClosed: boolean;
  error: string | null;
  onDismissError: () => void;
  onCancel: () => void;
  onSubmit: () => void;
}

export function PaySalarySheet({
  entry,
  currencyCode,
  minorDecimals,
  busy,
  amountPaise,
  onChangeAmountPaise,
  paymentDate,
  onChangePaymentDate,
  paymentMethod,
  onChangePaymentMethod,
  referenceNo,
  onChangeReferenceNo,
  notes,
  onChangeNotes,
  payMonthClosed,
  error,
  onDismissError,
  onCancel,
  onSubmit,
}: PaySalarySheetProps) {
  const { tokens } = useAppTheme();

  return (
    <BottomSheetModal
      visible={Boolean(entry)}
      maxHeightRatio={0.9}
      title={entry ? `Pay Salary — ${entry.item.employeeNameSnapshot}` : 'Pay Salary'}
      subtitle="Creates atomic Salary Payout & linked Salary Payment expense"
      onClose={() => {
        if (!busy) onCancel();
      }}
    >
      {entry ? (
        <View style={styles.stack}>
          <ListCard padding="sm">
            <View style={styles.titleRow}>
              <CodeBadge code={entry.item.employeeCodeSnapshot} />
              <Text
                numberOfLines={1}
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.body.fontSize,
                  fontWeight: '700',
                  flexShrink: 1,
                }}
              >
                {entry.item.employeeNameSnapshot}
              </Text>
            </View>
          </ListCard>

          <View
            style={[
              styles.balanceBar,
              {
                backgroundColor: tokens.colors.surfaceTint,
                borderColor: tokens.colors.border,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <View style={styles.flex}>
              <Text
                style={{
                  color: tokens.colors.textMuted,
                  fontSize: tokens.typography.overlineXs.fontSize,
                  fontWeight: '700',
                }}
              >
                REMAINING PAYABLE
              </Text>
              <Text
                style={{
                  color: tokens.colors.primary,
                  fontSize: tokens.typography.h3.fontSize,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {formatMinorUnits(entry.item.remainingPayablePaise, currencyCode)}
              </Text>
            </View>
            <AppButton
              title="Full Balance"
              variant="outline"
              size="md"
              fullWidth={false}
              disabled={busy}
              onPress={() => onChangeAmountPaise(entry.item.remainingPayablePaise)}
              testID="payroll-pay-full-btn"
            />
          </View>

          {payMonthClosed ? (
            <ToastBanner
              visible
              tone="warning"
              title="Closed Accounting Month (OD-007)"
              message={`Period ${paymentDate.slice(0, 7)} is closed. Pick a date in an open month or reopen ${paymentDate.slice(0, 7)} in Month Close (SCR-21).`}
            />
          ) : null}

          <CurrencyInput
            label="Installment Amount"
            amountPaise={amountPaise}
            onChangePaise={onChangeAmountPaise}
            currencyCode={currencyCode}
            minorUnitsDecimals={minorDecimals}
            allowZero={false}
            editable={!busy}
            required
            testID="payroll-pay-amount-input"
          />

          <DatePickerField
            label="Payment Date"
            valueIsoDate={paymentDate}
            onChangeIsoDate={onChangePaymentDate}
            disabled={busy}
            required
            testID="payroll-pay-date-input"
          />

          <View style={styles.stackXs}>
            <Text
              style={{
                color: tokens.colors.textSecondary,
                fontSize: tokens.typography.label.fontSize,
                fontWeight: '600',
              }}
            >
              Payment Method
            </Text>
            <FilterChipGroup<PaymentMethod>
              testID="payroll-pay-method-group"
              value={paymentMethod}
              onChange={(m) => {
                if (!busy) onChangePaymentMethod(m);
              }}
              options={PAYROLL_PAYMENT_METHODS.map((method) => ({
                value: method,
                label: CHANNEL_LABELS[method],
                disabled: busy,
                testID: `payroll-pay-method-${method}`,
              }))}
            />
          </View>

          <AppInput
            label="Reference No. (Optional)"
            value={referenceNo}
            onChangeText={onChangeReferenceNo}
            placeholder="UPI / NEFT / Voucher #"
            editable={!busy}
            testID="payroll-pay-ref-input"
          />

          <AppInput
            label="Notes (Optional)"
            value={notes}
            onChangeText={onChangeNotes}
            placeholder="Installment note"
            editable={!busy}
            testID="payroll-pay-notes-input"
          />

          {error ? (
            <ToastBanner
              visible
              tone="error"
              title="Salary Payout Rejected"
              message={error}
              onDismiss={onDismissError}
            />
          ) : null}

          <View style={styles.actionRow}>
            <View style={styles.flex}>
              <AppButton
                title="Cancel"
                variant="secondary"
                disabled={busy}
                onPress={onCancel}
                testID="payroll-pay-cancel-btn"
              />
            </View>
            <View style={styles.submitCol}>
              <AppButton
                title={busy ? 'Recording...' : 'Confirm Payout'}
                loading={busy}
                disabled={payMonthClosed || busy}
                onPress={onSubmit}
                testID="payroll-pay-submit-btn"
              />
            </View>
          </View>
        </View>
      ) : null}
    </BottomSheetModal>
  );
}

export type PayrollReversalTarget =
  | { kind: 'PAYMENT'; salaryPaymentId: string; title: string }
  | { kind: 'ITEM'; payrollItemId: string; title: string }
  | { kind: 'PERIOD'; title: string };

export interface PayrollReversalSheetProps {
  target: PayrollReversalTarget | null;
  reason: string;
  onChangeReason: (reason: string) => void;
  busy: boolean;
  error: string | null;
  onDismissError: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function PayrollReversalSheet({
  target,
  reason,
  onChangeReason,
  busy,
  error,
  onDismissError,
  onCancel,
  onConfirm,
}: PayrollReversalSheetProps) {
  return (
    <BottomSheetModal
      visible={Boolean(target)}
      maxHeightRatio={0.85}
      title={target?.title ?? 'Confirm Reversal'}
      subtitle="Immutable audit trail reversal (W3-F7-Q3)"
      onClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View style={styles.stack}>
        <ToastBanner
          visible
          tone="warning"
          title="Atomic Reversal Safeguard"
          message="Audit history is never deleted. Reversal restores linked advances/adjustments and marks any completed payouts/expenses REVERSED (blocked in closed months per W3-F7-Q3)."
        />
        <AppInput
          label="Reversal Reason"
          value={reason}
          onChangeText={onChangeReason}
          placeholder="Explain why this payroll record is being reversed"
          editable={!busy}
          required
          testID="payroll-reversal-reason-input"
        />
        {error ? (
          <ToastBanner
            visible
            tone="error"
            title="Reversal Failed"
            message={error}
            onDismiss={onDismissError}
          />
        ) : null}
        <View style={styles.actionRow}>
          <View style={styles.flex}>
            <AppButton
              title="Keep Record"
              variant="secondary"
              disabled={busy}
              onPress={onCancel}
              testID="payroll-reversal-cancel-btn"
            />
          </View>
          <View style={styles.submitCol}>
            <AppButton
              title={busy ? 'Reversing...' : 'Confirm Reversal'}
              variant="destructive"
              loading={busy}
              disabled={busy}
              onPress={onConfirm}
              testID="payroll-reversal-confirm-btn"
            />
          </View>
        </View>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  stackXs: { gap: 6 },
  flex: { flex: 1 },
  submitCol: { flex: 1.5 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  balanceBar: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  actionRow: { flexDirection: 'row', gap: 10, paddingTop: 4 },
});
