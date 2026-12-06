import { StyleSheet, Text, View } from 'react-native';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import type { PayrollItemDetailEntry } from '@features/payroll/domain/payrollPolicy';
import { AppButton, BottomSheetModal, CurrencyInput, ToastBanner } from '@shared/components';
import { useAppTheme } from '@theme/theme';

export interface PayrollDraftAdjustSheetProps {
  entry: PayrollItemDetailEntry | null;
  currencyCode: string;
  minorDecimals: number;
  busy: boolean;
  manualAdjSign: 'ADD' | 'DEDUCT';
  onChangeAdjSign: (sign: 'ADD' | 'DEDUCT') => void;
  manualAdjAmountPaise: MoneyPaise | null;
  onChangeAdjAmountPaise: (val: MoneyPaise | null) => void;
  manualOtPaise: MoneyPaise | null;
  onChangeManualOtPaise: (val: MoneyPaise | null) => void;
  customAdvCapEnabled: boolean;
  onChangeCustomAdvCapEnabled: (enabled: boolean) => void;
  customAdvCapPaise: MoneyPaise | null;
  onChangeCustomAdvCapPaise: (val: MoneyPaise | null) => void;
  error: string | null;
  onDismissError: () => void;
  onCancel: () => void;
  onSubmit: () => void;
}

export function PayrollDraftAdjustSheet({
  entry,
  currencyCode,
  minorDecimals,
  busy,
  manualAdjSign,
  onChangeAdjSign,
  manualAdjAmountPaise,
  onChangeAdjAmountPaise,
  manualOtPaise,
  onChangeManualOtPaise,
  customAdvCapEnabled,
  onChangeCustomAdvCapEnabled,
  customAdvCapPaise,
  onChangeCustomAdvCapPaise,
  error,
  onDismissError,
  onCancel,
  onSubmit,
}: PayrollDraftAdjustSheetProps) {
  const { tokens } = useAppTheme();

  return (
    <BottomSheetModal
      visible={Boolean(entry)}
      maxHeightRatio={0.9}
      title={entry ? `Adjust Draft — ${entry.item.employeeNameSnapshot}` : 'Adjust Draft'}
      subtitle={entry ? `${entry.item.employeeCodeSnapshot} · Unfinalized draft overrides` : undefined}
      onClose={() => {
        if (!busy) onCancel();
      }}
    >
      {entry ? (
        <View style={styles.stack}>
          <View style={styles.btnPair}>
            <View style={styles.flex}>
              <AppButton
                title="+ Bonus / Addition"
                size="md"
                variant={manualAdjSign === 'ADD' ? 'primary' : 'outline'}
                disabled={busy}
                onPress={() => onChangeAdjSign('ADD')}
                testID="draft-adj-sign-add"
              />
            </View>
            <View style={styles.flex}>
              <AppButton
                title="- Deduction"
                size="md"
                variant={manualAdjSign === 'DEDUCT' ? 'destructive' : 'outline'}
                disabled={busy}
                onPress={() => onChangeAdjSign('DEDUCT')}
                testID="draft-adj-sign-deduct"
              />
            </View>
          </View>

          <CurrencyInput
            label={`Manual Adjustment (${manualAdjSign === 'ADD' ? 'Bonus' : 'Deduction'})`}
            amountPaise={manualAdjAmountPaise}
            onChangePaise={onChangeAdjAmountPaise}
            currencyCode={currencyCode}
            minorUnitsDecimals={minorDecimals}
            allowZero
            editable={!busy}
            testID="draft-adj-amount-input"
          />

          {entry.item.overtimeRateTypeSnapshot === 'MANUAL' ? (
            <CurrencyInput
              label={`Manual Overtime Pay (${entry.item.overtimeMinutes} logged mins)`}
              amountPaise={manualOtPaise}
              onChangePaise={onChangeManualOtPaise}
              currencyCode={currencyCode}
              minorUnitsDecimals={minorDecimals}
              allowZero
              editable={!busy}
              testID="draft-manual-ot-input"
            />
          ) : null}

          {entry.openAdvances.length > 0 ? (
            <View style={styles.stackSm}>
              <Text
                style={{
                  color: tokens.colors.textSecondary,
                  fontSize: tokens.typography.captionSm.fontSize,
                  fontWeight: '600',
                  fontVariant: ['tabular-nums'],
                }}
              >
                Open Advances Total:{' '}
                {formatMinorUnits(
                  toMoneyPaise(
                    entry.openAdvances.reduce((sum, a) => sum + a.outstandingPaise, 0)
                  ),
                  currencyCode
                )}
              </Text>
              <View style={styles.btnPair}>
                <View style={styles.flex}>
                  <AppButton
                    title="Auto FIFO"
                    size="md"
                    variant={!customAdvCapEnabled ? 'primary' : 'outline'}
                    disabled={busy}
                    onPress={() => onChangeCustomAdvCapEnabled(false)}
                    testID="draft-adv-auto-btn"
                  />
                </View>
                <View style={styles.flex}>
                  <AppButton
                    title="Custom Cap"
                    size="md"
                    variant={customAdvCapEnabled ? 'primary' : 'outline'}
                    disabled={busy}
                    onPress={() => onChangeCustomAdvCapEnabled(true)}
                    testID="draft-adv-cap-btn"
                  />
                </View>
              </View>
              {customAdvCapEnabled ? (
                <CurrencyInput
                  label="Maximum Advance Deduction Cap"
                  amountPaise={customAdvCapPaise}
                  onChangePaise={onChangeCustomAdvCapPaise}
                  currencyCode={currencyCode}
                  minorUnitsDecimals={minorDecimals}
                  allowZero
                  editable={!busy}
                  testID="draft-adv-cap-input"
                />
              ) : null}
            </View>
          ) : null}

          {error ? (
            <ToastBanner
              visible
              tone="error"
              title="Draft Override Failed"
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
                testID="draft-adj-cancel-btn"
              />
            </View>
            <View style={styles.submitCol}>
              <AppButton
                title={busy ? 'Updating...' : 'Apply to Draft'}
                loading={busy}
                disabled={busy}
                onPress={onSubmit}
                testID="draft-adj-save-btn"
              />
            </View>
          </View>
        </View>
      ) : null}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  stackSm: { gap: 8 },
  flex: { flex: 1 },
  submitCol: { flex: 1.5 },
  btnPair: { flexDirection: 'row', gap: 8 },
  actionRow: { flexDirection: 'row', gap: 10, paddingTop: 4 },
});
