import { StyleSheet, View } from 'react-native';
import { MAX_ADVANCE_REVERSAL_REASON_LENGTH } from '@features/advances/domain/advancePolicy';
import { AppButton, AppInput, BottomSheetModal, ToastBanner } from '@shared/components';

export type AdvanceAuditAction =
  | { kind: 'CANCEL_ADVANCE'; advanceId: string; amountLabel: string; employeeName: string }
  | { kind: 'REVERSE_REPAYMENT'; repaymentId: string; amountLabel: string };

export interface AdvanceAuditSheetProps {
  action: AdvanceAuditAction | null;
  reason: string;
  onChangeReason: (reason: string) => void;
  busy: boolean;
  error: string | null;
  onDismissError: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Mandatory audit reason & warning confirmation sheet (`RED-009 §E`) for
 * zero-repaid advance cancellation and manual repayment reversal.
 */
export function AdvanceAuditSheet({
  action,
  reason,
  onChangeReason,
  busy,
  error,
  onDismissError,
  onCancel,
  onConfirm,
}: AdvanceAuditSheetProps) {
  const isCancelAdvance = action?.kind === 'CANCEL_ADVANCE';

  return (
    <BottomSheetModal
      visible={action !== null}
      maxHeightRatio={0.85}
      onClose={() => {
        if (!busy) onCancel();
      }}
      title={isCancelAdvance ? 'Cancel Salary Advance' : 'Reverse Manual Repayment'}
      subtitle={
        isCancelAdvance
          ? `Reverses ${action.amountLabel} Cash/Channel Outflow for ${action.employeeName}`
          : action
            ? `Reverses ${action.amountLabel} repayment and restores advance balance`
            : undefined
      }
    >
      {action ? (
        <View style={styles.stack}>
          <ToastBanner
            visible
            tone="warning"
            title={isCancelAdvance ? 'Immutable Audit Reversal' : 'Restores Advance Balance'}
            message={
              isCancelAdvance
                ? 'Only zero-repaid advances in open accounting months can be cancelled. Cash/channel outflow is reversed strictly with an audit trail.'
                : 'Reversing this manual repayment restores the outstanding advance balance and logs an audit entry.'
            }
          />

          <AppInput
            label="Mandatory Audit Reason"
            value={reason}
            onChangeText={onChangeReason}
            placeholder="e.g. Entered wrong employee or duplicate entry"
            maxLength={MAX_ADVANCE_REVERSAL_REASON_LENGTH}
            editable={!busy}
            required
            testID="adv-audit-reason-input"
          />

          {error ? (
            <ToastBanner
              visible
              tone="error"
              title="Action Failed"
              message={error}
              onDismiss={onDismissError}
            />
          ) : null}

          <View style={styles.actionRow}>
            <View style={styles.cancelCol}>
              <AppButton
                title="Keep Record"
                variant="secondary"
                disabled={busy}
                onPress={onCancel}
                testID="adv-cancel-audit-btn"
              />
            </View>
            <View style={styles.confirmCol}>
              <AppButton
                title={
                  isCancelAdvance ? 'Confirm Cancellation' : 'Confirm Reversal'
                }
                variant="destructive"
                loading={busy}
                disabled={busy}
                onPress={onConfirm}
                testID="adv-confirm-audit-btn"
              />
            </View>
          </View>
        </View>
      ) : null}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  stack: {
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
  confirmCol: {
    flex: 1.4,
  },
});
