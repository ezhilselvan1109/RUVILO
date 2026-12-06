import { StyleSheet, Text, View } from 'react-native';
import { formatMinorUnits, type MoneyPaise } from '@core/domain/MoneyPaise';
import {
  MAX_ADVANCE_NOTES_LENGTH,
  type AdvancePaymentMethod,
  type SalaryAdvanceListItem,
} from '@features/advances/domain/advancePolicy';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  CodeBadge,
  CurrencyInput,
  DatePickerField,
  ListCard,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AdvanceChannelSelector, getAdvanceMethodLabel } from './AdvanceUiHelpers';

export interface RepaymentSheetProps {
  visible: boolean;
  target: SalaryAdvanceListItem | null;
  busy: boolean;
  currencyCode: string;
  amountPaise: MoneyPaise | null;
  onChangeAmountPaise: (val: MoneyPaise | null) => void;
  repaymentDate: string;
  onChangeRepaymentDate: (date: string) => void;
  paymentMethod: AdvancePaymentMethod;
  onChangePaymentMethod: (method: AdvancePaymentMethod) => void;
  notes: string;
  onChangeNotes: (notes: string) => void;
  error: string | null;
  onDismissError: () => void;
  onCancel: () => void;
  onSubmit: () => void;
}

/**
 * Keyboard-safe Manual Advance Repayment sheet (`RED-009 §D`) preserving all
 * over-repayment, channel semantics, and full-balance quick-fill behavior.
 */
export function RepaymentSheet({
  visible,
  target,
  busy,
  currencyCode,
  amountPaise,
  onChangeAmountPaise,
  repaymentDate,
  onChangeRepaymentDate,
  paymentMethod,
  onChangePaymentMethod,
  notes,
  onChangeNotes,
  error,
  onDismissError,
  onCancel,
  onSubmit,
}: RepaymentSheetProps) {
  const { tokens } = useAppTheme();

  return (
    <BottomSheetModal
      visible={visible && target !== null}
      maxHeightRatio={0.9}
      onClose={() => {
        if (!busy) onCancel();
      }}
      title="Record Manual Repayment"
      subtitle={
        target
          ? `${target.employeeName} · Outstanding ${formatMinorUnits(target.outstandingPaise, currencyCode)}`
          : undefined
      }
    >
      {target ? (
        <View style={styles.formStack}>
          <ListCard padding="sm">
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={styles.titleRow}>
                  <CodeBadge code={target.employeeCode} />
                  <Text
                    numberOfLines={1}
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.body.fontSize,
                      fontWeight: '700',
                      flexShrink: 1,
                    }}
                  >
                    {target.employeeName}
                  </Text>
                </View>
                <Text
                  style={{
                    color: tokens.colors.textSecondary,
                    fontSize: tokens.typography.captionSm.fontSize,
                  }}
                >
                  Issued {formatDisplayIsoDate(target.issueDate)} ·{' '}
                  {getAdvanceMethodLabel(target.paymentMethod)}
                </Text>
              </View>
            </View>
          </ListCard>

          <View
            style={[
              styles.outstandingBar,
              {
                backgroundColor: tokens.colors.surfaceTint,
                borderColor: tokens.colors.border,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: tokens.colors.textMuted,
                  fontSize: tokens.typography.overlineXs.fontSize,
                  fontWeight: '700',
                }}
              >
                REMAINING OUTSTANDING
              </Text>
              <Text
                style={{
                  color: tokens.colors.primary,
                  fontSize: tokens.typography.h3.fontSize,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {formatMinorUnits(target.outstandingPaise, currencyCode)}
              </Text>
            </View>
            <AppButton
              title="Full Balance"
              variant="outline"
              size="md"
              fullWidth={false}
              disabled={busy}
              onPress={() => onChangeAmountPaise(target.outstandingPaise)}
              testID="adv-repay-full-btn"
            />
          </View>

          <CurrencyInput
            label="Repayment Amount"
            amountPaise={amountPaise}
            onChangePaise={onChangeAmountPaise}
            currencyCode={currencyCode}
            allowZero={false}
            editable={!busy}
            required
            testID="adv-repay-amount-input"
          />

          <DatePickerField
            label="Repayment Date"
            valueIsoDate={repaymentDate}
            onChangeIsoDate={onChangeRepaymentDate}
            disabled={busy}
            required
            testID="adv-repay-date-input"
          />

          <AdvanceChannelSelector
            label="Repayment Channel"
            value={paymentMethod}
            onChange={onChangePaymentMethod}
            disabled={busy}
            testIdPrefix="adv-repay-method"
          />

          <AppInput
            label="Repayment Notes (Optional)"
            value={notes}
            onChangeText={onChangeNotes}
            placeholder="e.g. Partial settlement via UPI"
            maxLength={MAX_ADVANCE_NOTES_LENGTH}
            editable={!busy}
            testID="adv-repay-notes-input"
          />

          {error ? (
            <ToastBanner
              visible
              tone="error"
              title="Repayment Rejected"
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
                testID="adv-cancel-repay-btn"
              />
            </View>
            <View style={styles.submitCol}>
              <AppButton
                title="Save Repayment"
                variant="primary"
                loading={busy}
                disabled={busy}
                onPress={onSubmit}
                testID="adv-save-repay-btn"
              />
            </View>
          </View>
        </View>
      ) : null}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  formStack: {
    gap: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  outstandingBar: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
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
