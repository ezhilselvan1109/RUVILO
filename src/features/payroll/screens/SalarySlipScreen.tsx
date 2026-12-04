import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  PayrollStatus,
  SalarySlipDetailResult,
} from '@features/payroll/domain/payrollPolicy';
import { formatStandardWorkMinutesLabel, getSalaryTypeLabel } from '@features/salary/domain/salaryPolicy';
import {
  syncFlagSecurePreference,
  useFlagSecureScreen,
} from '@infra/security/FlagSecureService';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import {
  formatDisplayIsoDate,
  getHumanStatusMeta,
  type UiStatusTone,
} from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalarySlip'>;

function resolveSlipBadge(status: PayrollStatus): { label: string; tone: UiStatusTone } {
  if (status === 'CANCELLED') return { label: 'Cancelled', tone: 'neutral' };
  if (status === 'REVERSED') return { label: 'Reversed', tone: 'danger' };
  return getHumanStatusMeta(status);
}

export function SalarySlipScreen({ route, navigation }: Props) {
  const { payrollItemId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);

  // Enforce native Android FLAG_SECURE on SCR-16 per W3-F7-Q4 Option A
  useFlagSecureScreen('salary-slip', true);

  const [slip, setSlip] = useState<SalarySlipDetailResult | null>(null);
  const [flagSecurePref, setFlagSecurePref] = useState(true);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSlip = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setSlip(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const [loaded, prefs] = await Promise.all([
        container.payrollUseCases.getSalarySlipDetail(payrollItemId),
        container.securityUseCases.loadPreferences(),
      ]);
      setSlip(loaded);
      setFlagSecurePref(prefs.security.flagSecureEnabled);
      await syncFlagSecurePreference(prefs.security.flagSecureEnabled);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load salary slip.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, payrollItemId]);

  useEffect(() => {
    loadSlip().catch(() => undefined);
  }, [loadSlip]);

  const handleShareTextSummary = async () => {
    if (!slip) return;
    const { item } = slip.entry;
    const ccy = slip.currencyCode;
    const lines = [
      `RUVILO PAYSLIP — ${slip.businessName}`,
      `Period: ${slip.period.periodLabel} (${formatDisplayIsoDate(
        slip.period.periodStartDate
      )} – ${formatDisplayIsoDate(slip.period.periodEndDate)})`,
      `Employee: ${item.employeeNameSnapshot} (${item.employeeCodeSnapshot})`,
      `Status: ${resolveSlipBadge(item.status).label}`,
      `---`,
      `Basic Earned: ${formatMinorUnits(item.basicEarnedPaise, ccy)}`,
      `Allowances: ${formatMinorUnits(slip.entry.proratedAllowancesPaise, ccy)}`,
      `Overtime (${item.overtimeMinutes}m): ${formatMinorUnits(item.overtimePayPaise, ccy)}`,
      `Gross Pay: ${formatMinorUnits(item.grossPayPaise, ccy)}`,
      `Standard Deductions: -${formatMinorUnits(item.standardDeductionPaise, ccy)}`,
      ...(item.controlledAdjustmentPaise !== 0
        ? [`Attendance Corrections: ${formatMinorUnits(item.controlledAdjustmentPaise, ccy)}`]
        : []),
      ...(item.manualAdjustmentPaise !== 0
        ? [`Manual Adjustments: ${formatMinorUnits(item.manualAdjustmentPaise, ccy)}`]
        : []),
      `Advance Deduction: -${formatMinorUnits(item.advanceDeductionPaise, ccy)}`,
      `---`,
      `Net Payable: ${formatMinorUnits(item.netPayablePaise, ccy)}`,
      `Paid So Far: ${formatMinorUnits(item.paidPaise, ccy)}`,
      `Remaining Due: ${formatMinorUnits(item.remainingPayablePaise, ccy)}`,
    ];

    try {
      await Share.share({
        title: `Payslip - ${item.employeeNameSnapshot} (${slip.period.periodLabel})`,
        message: lines.join('\n'),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open system share sheet.');
    }
  };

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
            Salary Slip
          </Text>
          <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
            {flagSecurePref ? 'FLAG_SECURE Protected View' : 'Screen Capture Allowed in Settings'}
          </Text>
        </View>

        <View style={{ minWidth: 64, alignItems: 'flex-end' }}>
          {slip ? (
            <StatusPill
              label={resolveSlipBadge(slip.entry.item.status).label}
              tone={resolveSlipBadge(slip.entry.item.status).tone}
            />
          ) : null}
        </View>
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
          <LoadingSkeleton variant="metric" count={2} />
          <LoadingSkeleton variant="listRow" count={3} />
        </View>
      ) : !slip ? (
        <View style={{ flex: 1, justifyContent: 'center', padding: tokens.spacing.md }}>
          <EmptyState
            title="Payslip Unavailable"
            description={errorMsg ?? 'Payslip record could not be loaded.'}
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.md,
            paddingBottom: tokens.spacing.xl,
          }}
        >
          {errorMsg ? (
            <ToastBanner
              visible
              tone="error"
              title="Share Notice"
              message={errorMsg}
              onDismiss={() => setErrorMsg(null)}
            />
          ) : null}

          {/* Watermark / Header Card */}
          <ListCard padding="md">
            <View style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <Text
                  style={{
                    color: tokens.colors.primary,
                    fontSize: 11,
                    fontWeight: '800',
                    letterSpacing: 0.8,
                  }}
                >
                  {slip.entry.item.status === 'REVERSED'
                    ? 'REVERSED SNAPSHOT AUDIT'
                    : slip.entry.item.finalizedAtUtc
                      ? 'FINALIZED SNAPSHOT — IMMUTABLE'
                      : 'DRAFT PREVIEW'}
                </Text>
                <StatusPill
                  label={flagSecurePref ? 'Screenshot Shield ON' : 'Shield OFF'}
                  tone={flagSecurePref ? 'info' : 'neutral'}
                />
              </View>

              <Text style={{ color: tokens.colors.textPrimary, fontSize: 19, fontWeight: '800' }}>
                {slip.entry.item.employeeNameSnapshot}
              </Text>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                Code {slip.entry.item.employeeCodeSnapshot} · {slip.businessName}
              </Text>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                {slip.period.periodLabel} ({formatDisplayIsoDate(slip.period.periodStartDate)} –{' '}
                {formatDisplayIsoDate(slip.period.periodEndDate)})
                {slip.entry.item.finalizedAtUtc
                  ? ` · Locked ${formatDisplayIsoDate(slip.entry.item.finalizedAtUtc.slice(0, 10))}`
                  : ''}
              </Text>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                Rule Snapshot: {getSalaryTypeLabel(slip.entry.item.salaryTypeSnapshot)} ·{' '}
                {formatMinorUnits(slip.entry.item.baseAmountSnapshotPaise, slip.currencyCode)} ·{' '}
                {formatStandardWorkMinutesLabel(slip.entry.item.standardWorkMinutesSnapshot)}
              </Text>
            </View>
          </ListCard>

          {/* Earnings & Deductions Breakdown */}
          <ListCard padding="md">
            <View style={{ gap: 8 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                Earnings & Deductions
              </Text>
              <SlipLine
                label="Basic Earned"
                value={formatMinorUnits(slip.entry.item.basicEarnedPaise, slip.currencyCode)}
              />
              {slip.entry.item.unpaidDeductionPaise > 0 ? (
                <SlipLine
                  label="Unpaid Absence Deduction (informational)"
                  value={`-${formatMinorUnits(
                    slip.entry.item.unpaidDeductionPaise,
                    slip.currencyCode
                  )}`}
                  muted
                />
              ) : null}
              <SlipLine
                label="Allowances"
                value={formatMinorUnits(slip.entry.proratedAllowancesPaise, slip.currencyCode)}
              />
              <SlipLine
                label={`Overtime (${slip.entry.item.overtimeMinutes} min)`}
                value={formatMinorUnits(slip.entry.item.overtimePayPaise, slip.currencyCode)}
              />
              <View style={[styles.divider, { backgroundColor: tokens.colors.border }]} />
              <SlipLine
                label="Gross Pay"
                value={formatMinorUnits(slip.entry.item.grossPayPaise, slip.currencyCode)}
                bold
              />
              <SlipLine
                label="Standard Deductions"
                value={`-${formatMinorUnits(
                  slip.entry.item.standardDeductionPaise,
                  slip.currencyCode
                )}`}
              />
              {slip.entry.item.controlledAdjustmentPaise !== 0 ? (
                <SlipLine
                  label="Attendance Correction Adjustments (OD-002)"
                  value={formatMinorUnits(
                    slip.entry.item.controlledAdjustmentPaise,
                    slip.currencyCode
                  )}
                />
              ) : null}
              {slip.entry.item.manualAdjustmentPaise !== 0 ? (
                <SlipLine
                  label="Manual Draft Adjustments"
                  value={formatMinorUnits(
                    slip.entry.item.manualAdjustmentPaise,
                    slip.currencyCode
                  )}
                />
              ) : null}
              <SlipLine
                label="Advance Deductions (OD-004)"
                value={`-${formatMinorUnits(
                  slip.entry.item.advanceDeductionPaise,
                  slip.currencyCode
                )}`}
              />
              <View style={[styles.divider, { backgroundColor: tokens.colors.border }]} />
              <SlipLine
                label="Net Payable"
                value={formatMinorUnits(slip.entry.item.netPayablePaise, slip.currencyCode)}
                bold
                accent={tokens.colors.primary}
              />
              <SlipLine
                label="Paid to Date"
                value={formatMinorUnits(slip.entry.item.paidPaise, slip.currencyCode)}
                accent={tokens.colors.success}
              />
              <SlipLine
                label="Remaining Unpaid"
                value={formatMinorUnits(
                  slip.entry.item.remainingPayablePaise,
                  slip.currencyCode
                )}
                bold
                accent={
                  slip.entry.item.remainingPayablePaise > 0
                    ? tokens.colors.warning
                    : tokens.colors.textPrimary
                }
              />
            </View>
          </ListCard>

          {/* Mid-period revisions or partial month notes (W3-F7-Q1 / Q2) */}
          {slip.entry.segments.length > 0 ? (
            <ListCard padding="md">
              <View style={{ gap: 6 }}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                  Period Rate & Proration Breakdown
                </Text>
                {slip.entry.segments.map((seg, idx) => (
                  <Text
                    key={`${seg.versionNumber}-${seg.segmentStartDate}-${idx}`}
                    style={{ color: tokens.colors.textSecondary, fontSize: 12 }}
                  >
                    v{seg.versionNumber} ({formatDisplayIsoDate(seg.segmentStartDate)} –{' '}
                    {formatDisplayIsoDate(seg.segmentEndDate)} · {seg.activeDays}/{seg.daysInMonth}d):
                    Basic {formatMinorUnits(seg.basicEarnedPaise, slip.currencyCode)} · Allow{' '}
                    {formatMinorUnits(seg.proratedAllowancesPaise, slip.currencyCode)} · Ded{' '}
                    {formatMinorUnits(seg.proratedStandardDeductionsPaise, slip.currencyCode)}
                  </Text>
                ))}
              </View>
            </ListCard>
          ) : null}

          {/* Payout Installments */}
          {slip.entry.payments.length > 0 ? (
            <ListCard padding="md">
              <View style={{ gap: 8 }}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                  Installment Payouts ({slip.entry.payments.length})
                </Text>
                {slip.entry.payments.map((p) => (
                  <View key={p.id} style={styles.rowBetween}>
                    <View>
                      <Text style={{ color: tokens.colors.textPrimary, fontSize: 13, fontWeight: '600' }}>
                        {formatDisplayIsoDate(p.paymentDate)} · {p.paymentMethod}
                        {p.status === 'REVERSED' ? ' (Reversed)' : ''}
                      </Text>
                      {p.referenceNo ? (
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                          Ref: {p.referenceNo}
                        </Text>
                      ) : null}
                    </View>
                    <Text
                      style={{
                        color:
                          p.status === 'REVERSED'
                            ? tokens.colors.textMuted
                            : tokens.colors.success,
                        fontSize: 14,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {formatMinorUnits(p.amountPaise, slip.currencyCode)}
                    </Text>
                  </View>
                ))}
              </View>
            </ListCard>
          ) : null}

          <AppButton
            title="Share Text Payslip Summary"
            variant="secondary"
            onPress={() => {
              handleShareTextSummary().catch(() => undefined);
            }}
            testID="share-payslip-btn"
          />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function SlipLine({
  label,
  value,
  bold,
  muted,
  accent,
}: {
  label: string;
  value: string;
  bold?: boolean;
  muted?: boolean;
  accent?: string;
}) {
  const { tokens } = useAppTheme();
  return (
    <View style={styles.rowBetween}>
      <Text
        style={{
          color: muted ? tokens.colors.textMuted : tokens.colors.textSecondary,
          fontSize: bold ? 14 : 13,
          fontWeight: bold ? '700' : '500',
          flex: 1,
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          color: accent ?? (muted ? tokens.colors.textMuted : tokens.colors.textPrimary),
          fontSize: bold ? 15 : 13,
          fontWeight: bold ? '800' : '600',
          fontVariant: ['tabular-nums'],
        }}
      >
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
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },
});
