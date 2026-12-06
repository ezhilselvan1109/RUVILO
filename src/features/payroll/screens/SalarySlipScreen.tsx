import { useCallback, useEffect, useState } from 'react';
import { Share, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import { resolvePayrollBadge } from '@features/payroll/components/PayrollUiHelpers';
import type { SalarySlipDetailResult } from '@features/payroll/domain/payrollPolicy';
import {
  formatStandardWorkMinutesLabel,
  getSalaryTypeLabel,
} from '@features/salary/domain/salaryPolicy';
import {
  syncFlagSecurePreference,
  useFlagSecureScreen,
} from '@infra/security/FlagSecureService';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  CodeBadge,
  EmptyState,
  GradientHeader,
  IconButton,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalarySlip'>;

export function SalarySlipScreen({ route, navigation }: Props) {
  const { payrollItemId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const isLocked = useSessionStore((s) => s.isLocked);

  // Enforce native Android FLAG_SECURE on SCR-16 per W3-F7-Q4 Option A
  useFlagSecureScreen('salary-slip', true);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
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
    const unsubFocus = navigation.addListener('focus', () => setIsScreenFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setIsScreenFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadSlip, navigation]);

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
      `Status: ${resolvePayrollBadge(item.status).label}`,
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

  const slipBadge = slip ? resolvePayrollBadge(slip.entry.item.status) : null;

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar
          barStyle="light-content"
          backgroundColor={tokens.colors.primaryGradient[0]}
          translucent={false}
        />
      ) : null}

      <GradientHeader
        title="Salary Slip"
        subtitle={
          slip
            ? slip.period.periodLabel
            : flagSecurePref
              ? 'FLAG_SECURE Protected View'
              : 'Screen Capture Allowed in Settings'
        }
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Go back"
        rightSlot={
          slip ? (
            <IconButton
              icon="share"
              variant="headerTranslucent"
              size="md"
              accessibilityLabel="Share text payslip summary"
              onPress={() => {
                handleShareTextSummary().catch(() => undefined);
              }}
              testID="header-share-payslip-btn"
            />
          ) : undefined
        }
      />

      <PageSurface scrollable={!loading && Boolean(slip)} safeBottom>
        {loading ? (
          <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
            <LoadingSkeleton variant="metric" count={2} />
            <LoadingSkeleton variant="listRow" count={3} />
          </View>
        ) : !slip ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="payroll"
              title="Payslip Unavailable"
              description={errorMsg ?? 'Payslip record could not be loaded.'}
              actionLabel="Go Back"
              onAction={() => navigation.goBack()}
            />
          </View>
        ) : (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            {errorMsg ? (
              <ToastBanner
                visible
                tone="error"
                title="Share Notice"
                message={errorMsg}
                onDismiss={() => setErrorMsg(null)}
              />
            ) : null}

            {/* Immutable Snapshot Identity Header Card */}
            <ListCard padding="md" testID="slip-identity-card">
              <View style={{ gap: tokens.spacing.sm }}>
                <View style={styles.rowBetween}>
                  <Text
                    style={{
                      color: tokens.colors.primary,
                      fontSize: tokens.typography.overlineXs.fontSize,
                      fontWeight: '700',
                      letterSpacing: 0.7,
                      flex: 1,
                    }}
                  >
                    {slip.entry.item.status === 'REVERSED'
                      ? 'REVERSED SNAPSHOT AUDIT'
                      : slip.entry.item.finalizedAtUtc
                        ? 'FINALIZED SNAPSHOT — IMMUTABLE'
                        : 'DRAFT PREVIEW'}
                  </Text>
                  {slipBadge ? <StatusPill label={slipBadge.label} tone={slipBadge.tone} /> : null}
                </View>

                <View style={styles.rowBetween}>
                  <View style={styles.titleRow}>
                    <CodeBadge
                      code={slip.entry.item.employeeCodeSnapshot}
                      inactive={slip.entry.item.status === 'REVERSED'}
                    />
                    <Text
                      numberOfLines={2}
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.h2.fontSize,
                        fontWeight: '700',
                        flexShrink: 1,
                      }}
                    >
                      {slip.entry.item.employeeNameSnapshot}
                    </Text>
                  </View>
                  <StatusPill
                    label={flagSecurePref ? 'Screenshot Shield ON' : 'Shield OFF'}
                    tone={flagSecurePref ? 'info' : 'neutral'}
                  />
                </View>

                <View>
                  <KeyValueRow label="Business" value={slip.businessName} />
                  <KeyValueRow
                    label="Employee Code"
                    value={slip.entry.item.employeeCodeSnapshot}
                  />
                  <KeyValueRow
                    label="Pay Period"
                    value={`${slip.period.periodLabel} (${formatDisplayIsoDate(
                      slip.period.periodStartDate
                    )} – ${formatDisplayIsoDate(slip.period.periodEndDate)})`}
                  />
                  {slip.entry.item.finalizedAtUtc ? (
                    <KeyValueRow
                      label="Locked On"
                      value={formatDisplayIsoDate(slip.entry.item.finalizedAtUtc.slice(0, 10))}
                    />
                  ) : null}
                  <KeyValueRow
                    label="Rule Snapshot"
                    value={`${getSalaryTypeLabel(slip.entry.item.salaryTypeSnapshot)} · ${formatMinorUnits(
                      slip.entry.item.baseAmountSnapshotPaise,
                      slip.currencyCode
                    )} · ${formatStandardWorkMinutesLabel(
                      slip.entry.item.standardWorkMinutesSnapshot
                    )}`}
                    showDivider={false}
                  />
                </View>

                {/* Attendance Snapshot Strip */}
                <View
                  style={[
                    styles.attBand,
                    {
                      backgroundColor: tokens.colors.surfaceAlt,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.sm,
                    },
                  ]}
                  testID="slip-attendance-snapshot"
                >
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.overlineXs.fontSize,
                      fontWeight: '700',
                      marginBottom: 2,
                    }}
                  >
                    ATTENDANCE SNAPSHOT
                  </Text>
                  <Text
                    style={{
                      color: tokens.colors.textSecondary,
                      fontSize: tokens.typography.captionSm.fontSize,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    Present {slip.entry.item.presentDays} · Absent {slip.entry.item.absentDays} ·
                    Half {slip.entry.item.halfDays} · Paid Leave {slip.entry.item.paidLeaveDays} ·
                    Unpaid Leave {slip.entry.item.unpaidLeaveDays} · Hol{' '}
                    {slip.entry.item.holidayDays} · OT {slip.entry.item.overtimeMinutes}m
                  </Text>
                </View>
              </View>
            </ListCard>

            {/* Earnings Card */}
            <ListCard padding="md" testID="slip-earnings-card">
              <View
                style={[
                  styles.sectionBand,
                  {
                    backgroundColor: tokens.colors.successBg,
                    borderRadius: tokens.radius.sm,
                  },
                ]}
              >
                <AppIcon name="wallet" size={16} color={tokens.colors.success} />
                <Text
                  style={{
                    color: tokens.colors.success,
                    fontSize: tokens.typography.label.fontSize,
                    fontWeight: '700',
                    flex: 1,
                  }}
                >
                  Earnings
                </Text>
                <Text
                  style={{
                    color: tokens.colors.success,
                    fontSize: tokens.typography.captionSm.fontSize,
                    fontWeight: '700',
                  }}
                >
                  Amount
                </Text>
              </View>

              <KeyValueRow
                label="Basic Earned"
                value={formatMinorUnits(slip.entry.item.basicEarnedPaise, slip.currencyCode)}
              />
              <KeyValueRow
                label="Allowances"
                value={formatMinorUnits(slip.entry.proratedAllowancesPaise, slip.currencyCode)}
                valueTone="success"
              />
              <KeyValueRow
                label={`Overtime (${slip.entry.item.overtimeMinutes} min)`}
                value={formatMinorUnits(slip.entry.item.overtimePayPaise, slip.currencyCode)}
                valueTone="success"
              />
              <KeyValueRow
                label="Gross Earnings"
                value={formatMinorUnits(slip.entry.item.grossPayPaise, slip.currencyCode)}
                valueTone="success"
                boldValue
                showDivider={false}
              />
            </ListCard>

            {/* Deductions & Advance Recovery Card */}
            <ListCard padding="md" testID="slip-deductions-card">
              <View
                style={[
                  styles.sectionBand,
                  {
                    backgroundColor: tokens.colors.errorBg,
                    borderRadius: tokens.radius.sm,
                  },
                ]}
              >
                <AppIcon name="payroll" size={16} color={tokens.colors.error} />
                <Text
                  style={{
                    color: tokens.colors.error,
                    fontSize: tokens.typography.label.fontSize,
                    fontWeight: '700',
                    flex: 1,
                  }}
                >
                  Deductions & Recoveries
                </Text>
                <Text
                  style={{
                    color: tokens.colors.error,
                    fontSize: tokens.typography.captionSm.fontSize,
                    fontWeight: '700',
                  }}
                >
                  Amount
                </Text>
              </View>

              {slip.entry.item.unpaidDeductionPaise > 0 ? (
                <KeyValueRow
                  label="Unpaid Absence (Informational)"
                  value={`-${formatMinorUnits(
                    slip.entry.item.unpaidDeductionPaise,
                    slip.currencyCode
                  )}`}
                  valueTone="warning"
                />
              ) : null}
              <KeyValueRow
                label="Standard Deductions"
                value={`-${formatMinorUnits(
                  slip.entry.item.standardDeductionPaise,
                  slip.currencyCode
                )}`}
                valueTone="danger"
              />
              {slip.entry.item.controlledAdjustmentPaise !== 0 ? (
                <KeyValueRow
                  label="Attendance Corrections (OD-002)"
                  value={formatMinorUnits(
                    slip.entry.item.controlledAdjustmentPaise,
                    slip.currencyCode
                  )}
                />
              ) : null}
              {slip.entry.item.manualAdjustmentPaise !== 0 ? (
                <KeyValueRow
                  label="Manual Draft Adjustments"
                  value={formatMinorUnits(
                    slip.entry.item.manualAdjustmentPaise,
                    slip.currencyCode
                  )}
                />
              ) : null}
              <KeyValueRow
                label="Advance Deductions (OD-004)"
                value={`-${formatMinorUnits(
                  slip.entry.item.advanceDeductionPaise,
                  slip.currencyCode
                )}`}
                valueTone="danger"
                boldValue
                showDivider={false}
              />
            </ListCard>

            {/* Net Payable Settlement Summary */}
            <View
              style={[
                styles.netBanner,
                {
                  backgroundColor: tokens.colors.surfaceTint,
                  borderColor: tokens.colors.border,
                  borderRadius: tokens.radius.card,
                },
              ]}
              testID="slip-net-card"
            >
              <KeyValueRow
                label="Net Payable"
                value={formatMinorUnits(slip.entry.item.netPayablePaise, slip.currencyCode)}
                valueTone="info"
                boldValue
              />
              <KeyValueRow
                label="Paid to Date"
                value={formatMinorUnits(slip.entry.item.paidPaise, slip.currencyCode)}
                valueTone="success"
              />
              <KeyValueRow
                label="Remaining Unpaid"
                value={formatMinorUnits(
                  slip.entry.item.remainingPayablePaise,
                  slip.currencyCode
                )}
                valueTone={slip.entry.item.remainingPayablePaise > 0 ? 'warning' : 'success'}
                boldValue
                showDivider={false}
              />
            </View>

            {/* Mid-Period Segments */}
            {slip.entry.segments.length > 0 ? (
              <ListCard padding="md">
                <View style={{ gap: 6 }}>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.h3.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    Period Rate & Proration Breakdown
                  </Text>
                  {slip.entry.segments.map((seg, idx) => (
                    <Text
                      key={`${seg.versionNumber}-${seg.segmentStartDate}-${idx}`}
                      style={{
                        color: tokens.colors.textSecondary,
                        fontSize: tokens.typography.captionSm.fontSize,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      v{seg.versionNumber} ({formatDisplayIsoDate(seg.segmentStartDate)} –{' '}
                      {formatDisplayIsoDate(seg.segmentEndDate)} · {seg.activeDays}/
                      {seg.daysInMonth}d): Basic{' '}
                      {formatMinorUnits(seg.basicEarnedPaise, slip.currencyCode)} · Allow{' '}
                      {formatMinorUnits(seg.proratedAllowancesPaise, slip.currencyCode)} · Ded{' '}
                      {formatMinorUnits(seg.proratedStandardDeductionsPaise, slip.currencyCode)}
                    </Text>
                  ))}
                </View>
              </ListCard>
            ) : null}

            {/* Payout Installments */}
            {slip.entry.payments.length > 0 ? (
              <ListCard padding="md" testID="slip-payments-card">
                <View style={{ gap: 8 }}>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.h3.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    Installment Payouts ({slip.entry.payments.length})
                  </Text>
                  {slip.entry.payments.map((p) => (
                    <View key={p.id} style={styles.rowBetween}>
                      <View>
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: tokens.typography.bodySmall.fontSize,
                            fontWeight: '600',
                          }}
                        >
                          {formatDisplayIsoDate(p.paymentDate)} · {p.paymentMethod}
                          {p.status === 'REVERSED' ? ' (Reversed)' : ''}
                        </Text>
                        {p.referenceNo ? (
                          <Text
                            style={{
                              color: tokens.colors.textMuted,
                              fontSize: tokens.typography.overlineXs.fontSize,
                            }}
                          >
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
                          fontSize: tokens.typography.body.fontSize,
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
              leftIcon="share"
              onPress={() => {
                handleShareTextSummary().catch(() => undefined);
              }}
              testID="share-payslip-btn"
            />
          </View>
        )}
      </PageSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  emptyWrap: {
    flex: 1,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  attBand: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  sectionBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 4,
  },
  netBanner: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
});
