import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import type { SalaryAdvanceDetailRecord } from '@features/advances/domain/advancePolicy';
import {
  AppButton,
  BottomSheetModal,
  CodeBadge,
  KeyValueRow,
  ListCard,
  SegmentedControl,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { getAdvanceMethodLabel, resolveAdvanceBadge } from './AdvanceUiHelpers';

export interface AdvanceDetailSheetProps {
  detail: SalaryAdvanceDetailRecord | null;
  currencyCode: string;
  onClose: () => void;
  onPressRepay: (detail: SalaryAdvanceDetailRecord) => void;
  onPressCancelAdvance: (detail: SalaryAdvanceDetailRecord) => void;
  onPressReverseRepayment: (repaymentId: string, amountLabel: string) => void;
}

type DetailTab = 'DETAILS' | 'REPAYMENTS';

/**
 * Advance Details & Chronological Repayment History sheet (`RED-009 §C`),
 * matching the reference layout while omitting unsupported Edit/Schedule fields (`D3`).
 */
export function AdvanceDetailSheet({
  detail,
  currencyCode,
  onClose,
  onPressRepay,
  onPressCancelAdvance,
  onPressReverseRepayment,
}: AdvanceDetailSheetProps) {
  const { tokens } = useAppTheme();
  const [activeTab, setActiveTab] = useState<DetailTab>('DETAILS');

  useEffect(() => {
    setActiveTab('DETAILS');
  }, [detail?.id]);

  const badge = detail ? resolveAdvanceBadge(detail.status) : null;
  const isOpen =
    detail?.status === 'CREATED' || detail?.status === 'PARTIALLY_REPAID';

  return (
    <BottomSheetModal
      visible={detail !== null}
      maxHeightRatio={0.9}
      onClose={onClose}
      title={detail ? `${detail.employeeName} · Advance Details` : 'Advance Details'}
      subtitle={
        detail
          ? `Issued ${formatDisplayIsoDate(detail.issueDate)} via ${getAdvanceMethodLabel(detail.paymentMethod)}`
          : undefined
      }
    >
      {detail && badge ? (
        <View style={styles.stack}>
          {/* Header identity + status */}
          <ListCard padding="sm">
            <View style={styles.stackSm}>
              <View style={styles.rowBetween}>
                <View style={styles.titleRow}>
                  <CodeBadge
                    code={detail.employeeCode}
                    inactive={detail.employeeStatus === 'INACTIVE'}
                  />
                  <Text
                    numberOfLines={1}
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.bodyLg.fontSize,
                      fontWeight: '700',
                      flexShrink: 1,
                    }}
                  >
                    {detail.employeeName}
                  </Text>
                </View>
                <StatusPill label={badge.label} tone={badge.tone} />
              </View>

              {/* 3-Tile Financial Summary: Advance - Repaid = Outstanding */}
              <View style={styles.kpiRow}>
                <View
                  style={[
                    styles.kpiTile,
                    {
                      backgroundColor: tokens.colors.surfaceTint,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.sm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.overlineXs.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    Advanced
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.kpiValue,
                      {
                        color: tokens.colors.primary,
                        fontSize: tokens.typography.bodySmall.fontSize,
                      },
                    ]}
                  >
                    {formatMinorUnits(detail.advanceAmountPaise, currencyCode)}
                  </Text>
                </View>

                <View
                  style={[
                    styles.kpiTile,
                    {
                      backgroundColor: tokens.colors.successBg,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.sm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.overlineXs.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    Repaid
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.kpiValue,
                      {
                        color: tokens.colors.success,
                        fontSize: tokens.typography.bodySmall.fontSize,
                      },
                    ]}
                  >
                    {formatMinorUnits(detail.repaidAmountPaise, currencyCode)}
                  </Text>
                </View>

                <View
                  style={[
                    styles.kpiTile,
                    {
                      backgroundColor:
                        detail.outstandingPaise > 0
                          ? tokens.colors.warningBg
                          : tokens.colors.surfaceAlt,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.sm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.overlineXs.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    Outstanding
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.kpiValue,
                      {
                        color:
                          detail.outstandingPaise > 0
                            ? tokens.colors.warning
                            : tokens.colors.textPrimary,
                        fontSize: tokens.typography.bodySmall.fontSize,
                      },
                    ]}
                  >
                    {formatMinorUnits(detail.outstandingPaise, currencyCode)}
                  </Text>
                </View>
              </View>
            </View>
          </ListCard>

          <SegmentedControl<DetailTab>
            testID="adv-detail-tabs"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { value: 'DETAILS', label: 'Details', testID: 'adv-detail-tab-info' },
              {
                value: 'REPAYMENTS',
                label: `Repayment History (${detail.repayments.length})`,
                testID: 'adv-detail-tab-repayments',
              },
            ]}
          />

          {activeTab === 'DETAILS' ? (
            <View style={styles.stackSm} testID="adv-detail-info-panel">
              <ListCard padding="md">
                <Text
                  style={{
                    color: tokens.colors.textPrimary,
                    fontSize: tokens.typography.h3.fontSize,
                    fontWeight: '700',
                    marginBottom: tokens.spacing.xs,
                  }}
                >
                  Advance Information
                </Text>
                <KeyValueRow label="Employee Code" value={detail.employeeCode} />
                <KeyValueRow
                  label="Advance Date"
                  value={formatDisplayIsoDate(detail.issueDate)}
                />
                <KeyValueRow
                  label="Payment Channel"
                  value={getAdvanceMethodLabel(detail.paymentMethod)}
                />
                <KeyValueRow
                  label="Original Advance"
                  value={formatMinorUnits(detail.advanceAmountPaise, currencyCode)}
                />
                <KeyValueRow
                  label="Amount Repaid"
                  value={formatMinorUnits(detail.repaidAmountPaise, currencyCode)}
                  valueTone="success"
                />
                <KeyValueRow
                  label="Outstanding Balance"
                  value={formatMinorUnits(detail.outstandingPaise, currencyCode)}
                  valueTone={detail.outstandingPaise > 0 ? 'warning' : 'neutral'}
                  boldValue
                />
                <KeyValueRow
                  label="Status"
                  value={badge.label}
                  valueTone={badge.tone}
                  showDivider={detail.isClosedMonth}
                />
                {detail.isClosedMonth ? (
                  <KeyValueRow
                    label="Accounting Period"
                    value="Closed Month (OD-007)"
                    valueTone="warning"
                    showDivider={false}
                  />
                ) : null}
              </ListCard>

              {detail.notes ? (
                <ListCard padding="md">
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.captionSm.fontSize,
                      fontWeight: '700',
                      marginBottom: 4,
                    }}
                  >
                    Notes
                  </Text>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.bodySmall.fontSize,
                    }}
                  >
                    {detail.notes}
                  </Text>
                </ListCard>
              ) : null}

              {detail.cancellationReason ? (
                <ToastBanner
                  visible
                  tone="info"
                  title="Advance Cancelled"
                  message={`Reason: ${detail.cancellationReason}`}
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.stackSm} testID="adv-detail-repayments-panel">
              {detail.repayments.length === 0 ? (
                <ListCard padding="md">
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.bodySmall.fontSize,
                    }}
                  >
                    No repayments recorded against this advance yet.
                  </Text>
                </ListCard>
              ) : (
                detail.repayments.map((rep) => (
                  <ListCard key={rep.id} padding="md">
                    <View style={styles.stackSm}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              color: tokens.colors.textPrimary,
                              fontSize: tokens.typography.body.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                              textDecorationLine:
                                rep.status === 'REVERSED' ? 'line-through' : 'none',
                            }}
                          >
                            {formatMinorUnits(rep.amountPaise, currencyCode)} ·{' '}
                            {rep.repaymentSource === 'MANUAL'
                              ? getAdvanceMethodLabel(rep.paymentMethod)
                              : 'Payroll Deduction'}
                          </Text>
                          <Text
                            style={{
                              color: tokens.colors.textSecondary,
                              fontSize: tokens.typography.captionSm.fontSize,
                            }}
                          >
                            {formatDisplayIsoDate(rep.repaymentDate)} ·{' '}
                            {rep.repaymentSource === 'MANUAL'
                              ? 'Manual Cash/Channel Inflow'
                              : 'Payroll Deduction (Wave 3 F7)'}
                          </Text>
                        </View>
                        <StatusPill
                          label={rep.status === 'REVERSED' ? 'Reversed' : 'Applied'}
                          tone={rep.status === 'REVERSED' ? 'danger' : 'success'}
                        />
                      </View>

                      {rep.notes ? (
                        <Text
                          style={{
                            color: tokens.colors.textSecondary,
                            fontSize: tokens.typography.captionSm.fontSize,
                          }}
                        >
                          Notes: {rep.notes}
                        </Text>
                      ) : null}

                      {rep.reversalReason ? (
                        <Text
                          style={{
                            color: tokens.colors.error,
                            fontSize: tokens.typography.captionSm.fontSize,
                          }}
                        >
                          Reversed: {rep.reversalReason}
                        </Text>
                      ) : null}

                      {rep.canReverse ? (
                        <AppButton
                          title="Reverse Manual Repayment"
                          variant="outline"
                          size="md"
                          onPress={() =>
                            onPressReverseRepayment(
                              rep.id,
                              formatMinorUnits(rep.amountPaise, currencyCode)
                            )
                          }
                          testID={`adv-reverse-rep-btn-${rep.id}`}
                        />
                      ) : null}
                    </View>
                  </ListCard>
                ))
              )}
            </View>
          )}

          {isOpen && !detail.isArchivedBusiness ? (
            <View style={styles.btnPair}>
              <View style={styles.flexItem}>
                <AppButton
                  title="Record Repayment"
                  variant="primary"
                  size="md"
                  onPress={() => onPressRepay(detail)}
                  testID="adv-detail-repay-btn"
                />
              </View>
              {detail.canCancel ? (
                <View style={styles.flexItem}>
                  <AppButton
                    title="Cancel Advance"
                    variant="destructive"
                    size="md"
                    onPress={() => onPressCancelAdvance(detail)}
                    testID="adv-cancel-btn"
                  />
                </View>
              ) : null}
            </View>
          ) : null}

          {!detail.canCancel &&
          !detail.isArchivedBusiness &&
          detail.status === 'PARTIALLY_REPAID' ? (
            <ToastBanner
              visible
              tone="info"
              title="Zero-Repaid Cancellation Rule (W3-Q2)"
              message="Cancellation is disabled once repayments exist. Reverse manual repayments first if needed."
            />
          ) : null}
        </View>
      ) : null}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
  },
  stackSm: {
    gap: 8,
  },
  flexItem: {
    flex: 1,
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
    flex: 1,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiTile: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 2,
  },
  kpiValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  btnPair: {
    flexDirection: 'row',
    gap: 10,
  },
});
