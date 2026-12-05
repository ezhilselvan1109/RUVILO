import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import type { PaymentMethod } from '@core/domain/PaymentMethod';
import { Logger } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import type { ChannelFlowBreakdown } from '@features/cash/domain/cashPolicy';
import type {
  DashboardActivityType,
  DashboardRecentActivityItem,
} from '@features/dashboard/domain/dashboardPolicy';
import type { DashboardSnapshotQueryResult } from '@features/dashboard/use-cases/GetDashboardSnapshotUseCase';
import {
  AppButton,
  AppIcon,
  type AppIconName,
  BottomSheetModal,
  EmptyState,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  MetricCard,
  SectionHeader,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, formatSignedCurrency } from '@shared/utils/uiFormatters';
import { useAppTheme, type RuviloDesignTokens } from '@theme/theme';

const CHANNEL_META: ReadonlyArray<{
  method: PaymentMethod;
  label: string;
  colorKey: keyof RuviloDesignTokens['colors']['channels'];
}> = [
  { method: 'CASH', label: 'Cash', colorKey: 'cash' },
  { method: 'UPI', label: 'UPI', colorKey: 'upi' },
  { method: 'BANK', label: 'Bank', colorKey: 'bank' },
  { method: 'CARD', label: 'Card', colorKey: 'card' },
];

const CHANNEL_BY_METHOD: Record<
  PaymentMethod,
  { label: string; colorKey: keyof RuviloDesignTokens['colors']['channels'] }
> = {
  CASH: { label: 'Cash', colorKey: 'cash' },
  UPI: { label: 'UPI', colorKey: 'upi' },
  BANK: { label: 'Bank', colorKey: 'bank' },
  CARD: { label: 'Card', colorKey: 'card' },
};

const ACTIVITY_TYPE_LABEL: Record<DashboardActivityType, string> = {
  INCOME: 'Income',
  EXPENSE: 'Expense',
  SALARY_PAYMENT: 'Salary Payment',
  CASH_ADJUSTMENT: 'Cash Adjustment',
  SALARY_ADVANCE: 'Salary Advance',
  ADVANCE_REPAYMENT: 'Advance Repayment',
};

const ACTIVITY_TYPE_ICON: Record<DashboardActivityType, AppIconName> = {
  INCOME: 'wallet',
  EXPENSE: 'sliders',
  SALARY_PAYMENT: 'payroll',
  CASH_ADJUSTMENT: 'refresh',
  SALARY_ADVANCE: 'users',
  ADVANCE_REPAYMENT: 'check',
};

function formatSafeDisplayDate(isoDate: string): string {
  try {
    return formatDisplayIsoDate(isoDate);
  } catch {
    return isoDate;
  }
}

export function DashboardScreen({
  refreshTrigger = 0,
  onOpenOwnerSwitcher: _onOpenOwnerSwitcher,
  onOpenBusinessSwitcher,
  onCreateBusiness,
  onEditActiveBusiness,
  onOpenSecuritySettings,
  onMarkAttendance,
  onAddEmployee,
  onRecordIncome,
  onRecordExpense,
  onOpenCashDrawer,
  onOpenAdvances,
  onOpenPayroll,
  onOpenMoneyTab,
}: {
  refreshTrigger?: number;
  onOpenOwnerSwitcher?: () => void;
  onOpenBusinessSwitcher: () => void;
  onCreateBusiness: () => void;
  onEditActiveBusiness: (businessId: string) => void;
  onOpenSecuritySettings: () => void;
  onMarkAttendance?: () => void;
  onAddEmployee?: () => void;
  onRecordIncome?: () => void;
  onRecordExpense?: () => void;
  onOpenCashDrawer?: () => void;
  onOpenAdvances?: () => void;
  onOpenPayroll?: () => void;
  onOpenMoneyTab?: () => void;
}) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeOwnerName = useSessionStore((s) => s.activeOwnerName);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [incomeCategoryCount, setIncomeCategoryCount] = useState(0);
  const [expenseCategoryCount, setExpenseCategoryCount] = useState(0);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [snapshot, setSnapshot] = useState<DashboardSnapshotQueryResult | null>(null);
  const [loading, setLoading] = useState<boolean>(
    !isLocked && Boolean(activeOwnerId && activeBusinessId)
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFinRecInfo, setShowFinRecInfo] = useState(false);

  const requestIdRef = useRef(0);
  const prevScopeRef = useRef<{ ownerId: string | null; businessId: string | null }>({
    ownerId: activeOwnerId,
    businessId: activeBusinessId,
  });

  const loadDashboard = useCallback(async () => {
    const requestId = ++requestIdRef.current;

    if (isLocked || !activeOwnerId || !activeBusinessId) {
      setSnapshot(null);
      setIncomeCategoryCount(0);
      setExpenseCategoryCount(0);
      setErrorMsg(null);
      setLoading(false);
      prevScopeRef.current = { ownerId: activeOwnerId, businessId: activeBusinessId };
      return;
    }

    const scopeChanged =
      prevScopeRef.current.ownerId !== activeOwnerId ||
      prevScopeRef.current.businessId !== activeBusinessId;
    prevScopeRef.current = { ownerId: activeOwnerId, businessId: activeBusinessId };

    if (scopeChanged) {
      setSnapshot(null);
      setIncomeCategoryCount(0);
      setExpenseCategoryCount(0);
    }
    setErrorMsg(null);
    setLoading(true);

    try {
      const container = getAppContainer();
      const [snap, hasPin, incCats, expCats] = await Promise.all([
        container.getDashboardSnapshot.execute(),
        container.securityUseCases.isAppLockEnabled(),
        container.securityUseCases.listBusinessCategories('INCOME', false),
        container.securityUseCases.listBusinessCategories('EXPENSE', false),
      ]);

      if (requestIdRef.current !== requestId || useSessionStore.getState().isLocked) {
        return;
      }

      setSnapshot(snap);
      setPinEnabled(hasPin);
      setIncomeCategoryCount(incCats.length);
      setExpenseCategoryCount(expCats.length);
    } catch (err) {
      if (requestIdRef.current !== requestId || useSessionStore.getState().isLocked) {
        return;
      }
      Logger.error('DashboardScreen', 'Failed loading dashboard snapshot', err);
      setErrorMsg(
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : 'Unable to load dashboard summary.'
      );
    } finally {
      if (requestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [activeOwnerId, activeBusinessId, isLocked]);

  useEffect(() => {
    loadDashboard().catch(() => undefined);
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadDashboard, refreshTrigger]);

  const visibleSnapshot = isLocked ? null : snapshot;
  const isArchivedBusiness = visibleSnapshot?.isArchivedBusiness ?? false;

  const hasQuickActions = Boolean(
    onMarkAttendance ||
      onRecordIncome ||
      onRecordExpense ||
      onOpenAdvances ||
      onOpenPayroll ||
      onOpenCashDrawer ||
      onOpenMoneyTab
  );

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        padding: tokens.spacing.md,
        gap: tokens.spacing.md,
        paddingBottom: tokens.spacing.xl,
      }}
    >
      {!activeBusinessId ? (
        <EmptyState
          icon="building"
          title="No Active Business Workspace"
          description={`Owner "${activeOwnerName ?? 'Active Owner'}" has no active business selected. Create a business or switch from an existing one.`}
          actionLabel="+ Create First Business"
          onAction={onCreateBusiness}
          secondaryActionLabel="Open Business Switcher"
          onSecondaryAction={onOpenBusinessSwitcher}
        />
      ) : (
        <>
          {/* Workspace Context Card */}
          <ListCard padding="md">
            <View style={{ gap: tokens.spacing.sm }}>
              <View style={styles.workspaceHeader}>
                <View
                  style={[
                    styles.workspaceIcon,
                    {
                      backgroundColor: tokens.colors.primarySoft,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.medium,
                    },
                  ]}
                >
                  <AppIcon name="building" size={20} color={tokens.colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.headingLg.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    {activeBusinessName}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.captionSm.fontSize,
                      marginTop: 2,
                    }}
                  >
                    Owner: {activeOwnerName ?? 'Active Owner'} · Currency: {activeCurrency}
                  </Text>
                </View>
                <StatusPill
                  label={isArchivedBusiness ? 'Archived' : 'Active'}
                  tone={isArchivedBusiness ? 'neutral' : 'success'}
                  iconName={isArchivedBusiness ? 'lock' : 'check'}
                />
              </View>

              <View style={styles.pillWrap}>
                <StatusPill label="Offline Ready · Encrypted" tone="info" iconName="shield" />
                <StatusPill
                  label={pinEnabled ? 'App Lock: Enabled' : 'App Lock: Off'}
                  tone={pinEnabled ? 'success' : 'neutral'}
                  iconName="lock"
                />
              </View>

              <View
                style={[
                  styles.categoryStrip,
                  {
                    backgroundColor: tokens.colors.surfaceTint,
                    borderColor: tokens.colors.divider,
                    borderRadius: tokens.radius.small,
                  },
                ]}
              >
                <AppIcon name="sliders" size={14} color={tokens.colors.primary} />
                <Text
                  style={{
                    color: tokens.colors.textSecondary,
                    fontSize: tokens.typography.captionSm.fontSize,
                    fontWeight: '600',
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  Categories: {incomeCategoryCount} Income · {expenseCategoryCount} Expense
                </Text>
              </View>

              <View style={styles.responsiveBtnRow}>
                <View style={styles.responsiveBtnItem}>
                  <AppButton
                    title="Edit / Archive Business"
                    variant="secondary"
                    onPress={() => onEditActiveBusiness(activeBusinessId)}
                  />
                </View>
                <View style={styles.responsiveBtnItem}>
                  <AppButton
                    title="Security & PIN"
                    variant="outline"
                    onPress={onOpenSecuritySettings}
                  />
                </View>
              </View>
            </View>
          </ListCard>

          {isArchivedBusiness ? (
            <ToastBanner
              visible
              tone="warning"
              title="Archived Business (Read-Only)"
              message="This business is archived and read-only. You can inspect balances, attendance, payroll runs, and activity history, or restore it from Business Settings."
              testID="home-archived-banner"
            />
          ) : null}

          {errorMsg ? (
            <View style={{ gap: tokens.spacing.sm }}>
              <ToastBanner
                visible
                tone="error"
                title="Unable to Load Dashboard"
                message={errorMsg}
                testID="home-error-banner"
              />
              <AppButton
                title="Retry"
                variant="primary"
                leftIcon="refresh"
                onPress={() => {
                  loadDashboard().catch(() => undefined);
                }}
                testID="home-retry-btn"
              />
            </View>
          ) : null}

          {loading && !visibleSnapshot && !errorMsg ? (
            <View
              accessibilityLabel="Loading dashboard"
              style={{ gap: tokens.spacing.md }}
              testID="home-loading-skeleton"
            >
              <LoadingSkeleton variant="metric" count={3} />
              <LoadingSkeleton variant="listRow" count={3} />
            </View>
          ) : visibleSnapshot ? (
            <>
              {/* Empty Business Onboarding Card */}
              {!isArchivedBusiness && visibleSnapshot.hasEmptyBusinessData ? (
                <ListCard padding="md" variant="tinted" testID="home-empty-onboarding-card">
                  <View style={{ gap: tokens.spacing.sm }}>
                    <StatusPill label="Quick Start" tone="info" iconName="info" />
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.headingMd.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      Workspace Ready — Start Offline Tracking
                    </Text>
                    <Text
                      style={{
                        color: tokens.colors.textSecondary,
                        fontSize: tokens.typography.captionSm.fontSize,
                        lineHeight: 19,
                      }}
                    >
                      Record your first income, add staff, or set opening cash. All business records stay encrypted offline on this device.
                    </Text>
                    {onRecordIncome || onAddEmployee ? (
                      <View style={styles.responsiveBtnRow}>
                        {onRecordIncome ? (
                          <View style={styles.responsiveBtnItem}>
                            <AppButton
                              title="+ Record First Income"
                              variant="primary"
                              onPress={onRecordIncome}
                              testID="home-onboarding-record-income-btn"
                            />
                          </View>
                        ) : null}
                        {onAddEmployee ? (
                          <View style={styles.responsiveBtnItem}>
                            <AppButton
                              title="+ Add Employee"
                              variant="outline"
                              onPress={onAddEmployee}
                              testID="home-add-employee-btn"
                            />
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                </ListCard>
              ) : null}

              {/* 1. Hero Metric: Physical Cash Balance (FIN-REC-001) */}
              <MetricCard
                title="Physical Cash Balance"
                iconName="wallet"
                formattedAmount={formatMinorUnits(
                  visibleSnapshot.todaySummary.physicalCashBalancePaise,
                  activeCurrency
                )}
                subtitle="Strictly CASH drawer inflows minus outflows (FIN-REC-001)"
                badgeText={
                  visibleSnapshot.todaySummary.hasNegativeCashBalance
                    ? 'Negative Cash'
                    : 'Cash Drawer'
                }
                badgeTone={
                  visibleSnapshot.todaySummary.hasNegativeCashBalance ? 'warning' : 'info'
                }
                accentColor={
                  visibleSnapshot.todaySummary.hasNegativeCashBalance
                    ? tokens.colors.warning
                    : tokens.colors.channels.cash
                }
                onInfoPress={() => setShowFinRecInfo(true)}
                testID="home-physical-cash-card"
              />

              {visibleSnapshot.todaySummary.hasNegativeCashBalance ? (
                <ToastBanner
                  visible
                  tone="warning"
                  title="Negative Physical Cash Balance"
                  message="Cash outflows exceed recorded cash inflows. Record Opening Cash or Owner Deposit in Cash Drawer if cash is on hand."
                />
              ) : null}

              {/* Quick Actions Command Grid (FR-DASH-002) */}
              {hasQuickActions ? (
                <ListCard padding="md">
                  <View style={{ gap: tokens.spacing.mdCompact }}>
                    <SectionHeader
                      title="Quick Actions"
                      subtitle={
                        isArchivedBusiness
                          ? 'Mutations locked for archived workspace'
                          : '1-tap offline business workflows'
                      }
                    />

                    {onMarkAttendance || onRecordIncome ? (
                      <View style={styles.btnPair}>
                        {onMarkAttendance ? (
                          <View style={{ flex: 1 }}>
                            <AppButton
                              title="Mark Attendance"
                              variant="primary"
                              disabled={isArchivedBusiness}
                              onPress={onMarkAttendance}
                              testID="home-mark-attendance-btn"
                            />
                          </View>
                        ) : null}
                        {onRecordIncome ? (
                          <View style={{ flex: 1 }}>
                            <AppButton
                              title="+ Record Income"
                              variant="primary"
                              disabled={isArchivedBusiness}
                              onPress={onRecordIncome}
                              testID="home-record-income-btn"
                            />
                          </View>
                        ) : null}
                      </View>
                    ) : null}

                    {onRecordExpense || onOpenAdvances ? (
                      <View style={styles.btnPair}>
                        {onRecordExpense ? (
                          <View style={{ flex: 1 }}>
                            <AppButton
                              title="+ Record Expense"
                              variant="outline"
                              disabled={isArchivedBusiness}
                              onPress={onRecordExpense}
                              testID="home-record-expense-btn"
                            />
                          </View>
                        ) : null}
                        {onOpenAdvances ? (
                          <View style={{ flex: 1 }}>
                            <AppButton
                              title="Issue Advance"
                              variant="outline"
                              disabled={isArchivedBusiness}
                              onPress={onOpenAdvances}
                              testID="home-salary-advances-btn"
                            />
                          </View>
                        ) : null}
                      </View>
                    ) : null}

                    {onOpenPayroll || onOpenCashDrawer ? (
                      <View style={styles.btnPair}>
                        {onOpenPayroll ? (
                          <View style={{ flex: 1 }}>
                            <AppButton
                              title={isArchivedBusiness ? 'Payroll Runs' : 'Run Payroll'}
                              variant="secondary"
                              onPress={onOpenPayroll}
                              testID="home-payroll-runs-btn"
                            />
                          </View>
                        ) : null}
                        {onOpenCashDrawer ? (
                          <View style={{ flex: 1 }}>
                            <AppButton
                              title="Cash Drawer"
                              variant="outline"
                              disabled={isArchivedBusiness}
                              onPress={onOpenCashDrawer}
                              testID="home-cash-drawer-btn"
                            />
                          </View>
                        ) : null}
                      </View>
                    ) : null}

                    {onOpenMoneyTab ? (
                      <AppButton
                        title="Money & Cash"
                        variant="tertiary"
                        rightIcon="chevronRight"
                        onPress={onOpenMoneyTab}
                        testID="home-open-money-btn"
                      />
                    ) : null}
                  </View>
                </ListCard>
              ) : null}

              {/* Cumulative Channel Closing Balances */}
              <ListCard padding="md" testID="home-cumulative-channels-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <SectionHeader
                    title="Cumulative Channel Balances"
                    subtitle={`As of ${formatSafeDisplayDate(visibleSnapshot.referenceToday)}`}
                  />

                  <View style={styles.channelGrid}>
                    {(
                      [
                        {
                          method: 'CASH' as const,
                          amount: visibleSnapshot.todaySummary.channelClosingNetPaise.cashPaise,
                        },
                        {
                          method: 'UPI' as const,
                          amount: visibleSnapshot.todaySummary.channelClosingNetPaise.upiPaise,
                        },
                        {
                          method: 'BANK' as const,
                          amount: visibleSnapshot.todaySummary.channelClosingNetPaise.bankPaise,
                        },
                        {
                          method: 'CARD' as const,
                          amount: visibleSnapshot.todaySummary.channelClosingNetPaise.cardPaise,
                        },
                      ] as const
                    ).map((item) => {
                      const meta = CHANNEL_BY_METHOD[item.method];
                      const formatted = formatMinorUnits(item.amount, activeCurrency);
                      return (
                        <View
                          key={item.method}
                          accessible
                          accessibilityLabel={`${meta.label} closing balance ${formatted}`}
                          style={[
                            styles.channelTile,
                            {
                              borderColor: tokens.colors.border,
                              backgroundColor: tokens.colors.surfaceElevated,
                              borderRadius: tokens.radius.medium,
                            },
                          ]}
                        >
                          <View style={styles.dotRow}>
                            <View
                              style={[
                                styles.dot,
                                { backgroundColor: tokens.colors.channels[meta.colorKey] },
                              ]}
                            />
                            <Text
                              style={{
                                color: tokens.colors.textMuted,
                                fontSize: tokens.typography.captionSm.fontSize,
                                fontWeight: '600',
                              }}
                            >
                              {meta.label}
                            </Text>
                          </View>
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            style={{
                              color:
                                item.amount < 0 ? tokens.colors.warning : tokens.colors.textPrimary,
                              fontSize: tokens.typography.bodyLg.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatted}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </ListCard>

              {/* This Month Financial Summary — 4 Separate FIN-REC-001 Metrics */}
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="This Month Financial Summary"
                  subtitle={`${formatSafeDisplayDate(visibleSnapshot.monthStartDate)} – ${formatSafeDisplayDate(visibleSnapshot.referenceToday)}`}
                  onInfoPress={() => setShowFinRecInfo(true)}
                  infoAccessibilityLabel="Explain Financial Metrics Policy"
                />

                <View style={styles.btnPair}>
                  <View style={{ flex: 1 }}>
                    <MetricCard
                      compact
                      tint="primary"
                      iconName="chart"
                      title="Operating Surplus"
                      formattedAmount={formatMinorUnits(
                        visibleSnapshot.monthSummary.finRec.operatingSurplusPaise,
                        activeCurrency
                      )}
                      subtitle={`Income ${formatMinorUnits(
                        visibleSnapshot.monthSummary.finRec.totalActiveIncomePaise,
                        activeCurrency
                      )}`}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <MetricCard
                      compact
                      tint={
                        visibleSnapshot.monthSummary.finRec.cashBasisNetProfitPaise < 0
                          ? 'warning'
                          : 'success'
                      }
                      iconName="wallet"
                      title="Cash-Basis Net Profit"
                      formattedAmount={formatMinorUnits(
                        visibleSnapshot.monthSummary.finRec.cashBasisNetProfitPaise,
                        activeCurrency
                      )}
                      subtitle="Cash-basis mgmt metric"
                      onInfoPress={() => setShowFinRecInfo(true)}
                    />
                  </View>
                </View>

                <MetricCard
                  compact
                  tint="warning"
                  iconName="payroll"
                  title="Payable Salaries (Shown Separately)"
                  formattedAmount={formatMinorUnits(
                    visibleSnapshot.monthSummary.finRec.payableSalariesPaise,
                    activeCurrency
                  )}
                  subtitle="Unpaid finalized payroll obligation (excluded from Cash-Basis Net Profit)"
                  badgeText="Separate Metric"
                  badgeTone="neutral"
                  accentColor={tokens.colors.warning}
                />

                <ListCard padding="md" testID="home-month-channels-card">
                  <View style={{ gap: tokens.spacing.sm }}>
                    <SectionHeader
                      title="This Month Channel Movement"
                      subtitle="In / Out / Net across all sources"
                    />

                    <View style={styles.channelGrid}>
                      {CHANNEL_META.map((ch) => (
                        <ChannelMovementCell
                          key={ch.method}
                          label={ch.label}
                          dotColor={tokens.colors.channels[ch.colorKey]}
                          flow={visibleSnapshot.monthSummary.channels[ch.method]}
                          currencyCode={activeCurrency}
                        />
                      ))}
                    </View>
                  </View>
                </ListCard>
              </View>

              {/* Today's Financial Snapshot */}
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="Today's Financial Snapshot"
                  subtitle={formatSafeDisplayDate(visibleSnapshot.referenceToday)}
                />

                <View style={styles.btnPair}>
                  <View style={{ flex: 1 }}>
                    <MetricCard
                      compact
                      tint="success"
                      iconName="wallet"
                      title="Today Income"
                      formattedAmount={formatMinorUnits(
                        visibleSnapshot.todaySummary.finRec.totalActiveIncomePaise,
                        activeCurrency
                      )}
                      accentColor={tokens.colors.success}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <MetricCard
                      compact
                      iconName="sliders"
                      title="Today Paid Exp."
                      formattedAmount={formatMinorUnits(
                        visibleSnapshot.todaySummary.finRec.nonSalaryExpensePaise +
                          visibleSnapshot.todaySummary.finRec.paidSalaryExpensePaise,
                        activeCurrency
                      )}
                    />
                  </View>
                </View>

                <View style={styles.btnPair}>
                  <View style={{ flex: 1 }}>
                    <MetricCard
                      compact
                      iconName="wallet"
                      title="Today Cash Net"
                      formattedAmount={formatSignedCurrency(
                        visibleSnapshot.todaySummary.channels.CASH.netPaise,
                        'NET',
                        activeCurrency
                      )}
                      accentColor={tokens.colors.channels.cash}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <MetricCard
                      compact
                      tint="primary"
                      iconName="chart"
                      title="Today Op. Surplus"
                      formattedAmount={formatMinorUnits(
                        visibleSnapshot.todaySummary.finRec.operatingSurplusPaise,
                        activeCurrency
                      )}
                    />
                  </View>
                </View>
              </View>

              {/* Today's Attendance Summary */}
              <ListCard padding="md" testID="home-attendance-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <View style={styles.rowBetween}>
                    <View style={styles.cardHeaderLeft}>
                      <View
                        style={[
                          styles.sectionIconBox,
                          {
                            backgroundColor: tokens.colors.primarySoft,
                            borderRadius: tokens.radius.small,
                          },
                        ]}
                      >
                        <AppIcon name="calendar" size={16} color={tokens.colors.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: tokens.typography.headingMd.fontSize,
                            fontWeight: '700',
                          }}
                        >
                          Today&apos;s Attendance
                        </Text>
                        <Text
                          style={{
                            color: tokens.colors.textMuted,
                            fontSize: tokens.typography.captionSm.fontSize,
                            marginTop: 2,
                          }}
                        >
                          Active Staff: {visibleSnapshot.attendance.activeEmployeeCount} ·{' '}
                          {formatSafeDisplayDate(visibleSnapshot.attendance.referenceDate)}
                        </Text>
                      </View>
                    </View>
                    <StatusPill
                      label={`${visibleSnapshot.attendance.markedCount} / ${visibleSnapshot.attendance.activeEmployeeCount} Marked`}
                      tone={
                        visibleSnapshot.attendance.activeEmployeeCount === 0
                          ? 'neutral'
                          : visibleSnapshot.attendance.unmarkedCount === 0
                            ? 'success'
                            : 'warning'
                      }
                    />
                  </View>

                  <View style={styles.pillWrap}>
                    <AttendanceStatTile
                      label="Present"
                      value={String(visibleSnapshot.attendance.presentCount)}
                      accentColor={tokens.colors.success}
                      accessibilityLabel={`Present: ${visibleSnapshot.attendance.presentCount}`}
                    />
                    <AttendanceStatTile
                      label="Absent"
                      value={String(visibleSnapshot.attendance.absentCount)}
                      accentColor={tokens.colors.error}
                      accessibilityLabel={`Absent: ${visibleSnapshot.attendance.absentCount}`}
                    />
                    <AttendanceStatTile
                      label="Half-Day"
                      value={String(visibleSnapshot.attendance.halfDayCount)}
                      accentColor={tokens.colors.warning}
                      accessibilityLabel={`Half-Day: ${visibleSnapshot.attendance.halfDayCount}`}
                    />
                    <AttendanceStatTile
                      label="Leave"
                      value={`${visibleSnapshot.attendance.leaveCount} (Paid ${visibleSnapshot.attendance.paidLeaveCount} / Unpaid ${visibleSnapshot.attendance.unpaidLeaveCount})`}
                      accentColor={tokens.colors.info}
                      accessibilityLabel={`Leave: ${visibleSnapshot.attendance.leaveCount}, Paid ${visibleSnapshot.attendance.paidLeaveCount}, Unpaid ${visibleSnapshot.attendance.unpaidLeaveCount}`}
                    />
                    <AttendanceStatTile
                      label="Holiday"
                      value={String(visibleSnapshot.attendance.holidayCount)}
                      accentColor={tokens.colors.info}
                      accessibilityLabel={`Holiday: ${visibleSnapshot.attendance.holidayCount}`}
                    />
                    <AttendanceStatTile
                      label="Unmarked"
                      value={String(visibleSnapshot.attendance.unmarkedCount)}
                      accentColor={tokens.colors.textSecondary}
                      accessibilityLabel={`Unmarked: ${visibleSnapshot.attendance.unmarkedCount}`}
                    />
                  </View>
                </View>
              </ListCard>

              {/* Open Salary Advances */}
              <ListCard padding="md" testID="home-open-advances-card">
                <View style={{ gap: 6 }}>
                  <View style={styles.rowBetween}>
                    <View style={styles.cardHeaderLeft}>
                      <View
                        style={[
                          styles.sectionIconBox,
                          {
                            backgroundColor: tokens.colors.warningBg,
                            borderRadius: tokens.radius.small,
                          },
                        ]}
                      >
                        <AppIcon name="payroll" size={16} color={tokens.colors.warning} />
                      </View>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: tokens.typography.headingMd.fontSize,
                          fontWeight: '700',
                        }}
                      >
                        Open Salary Advances
                      </Text>
                    </View>
                    <StatusPill
                      label={`${visibleSnapshot.openAdvances.openAdvanceCount} Active`}
                      tone={
                        visibleSnapshot.openAdvances.openAdvanceCount > 0 ? 'warning' : 'neutral'
                      }
                    />
                  </View>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.headingLg.fontSize,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {formatMinorUnits(
                      visibleSnapshot.openAdvances.totalOutstandingPaise,
                      activeCurrency
                    )}
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: tokens.typography.captionSm.fontSize }}>
                    Total outstanding employee advances (tracked separately from P&amp;L per FIN-REC-001)
                  </Text>
                </View>
              </ListCard>

              {/* Recent Activity (Owner Decision 2: Strictly Read-Only Latest 10) */}
              <ListCard padding="md" testID="home-recent-activity-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <View style={styles.rowBetween}>
                    <View style={styles.cardHeaderLeft}>
                      <View
                        style={[
                          styles.sectionIconBox,
                          {
                            backgroundColor: tokens.colors.primarySoft,
                            borderRadius: tokens.radius.small,
                          },
                        ]}
                      >
                        <AppIcon name="chart" size={16} color={tokens.colors.primary} />
                      </View>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: tokens.typography.headingMd.fontSize,
                          fontWeight: '700',
                        }}
                      >
                        Recent Activity
                      </Text>
                    </View>
                    <StatusPill label="Latest 10" tone="neutral" />
                  </View>

                  {visibleSnapshot.recentActivities.length === 0 ? (
                    <Text
                      style={{
                        color: tokens.colors.textMuted,
                        fontSize: tokens.typography.bodyMd.fontSize,
                      }}
                    >
                      No recorded activity yet.
                    </Text>
                  ) : (
                    <View style={{ gap: tokens.spacing.sm }}>
                      {visibleSnapshot.recentActivities.slice(0, 10).map((item) => (
                        <ReadOnlyRecentActivityRow
                          key={item.id}
                          item={item}
                          currencyCode={activeCurrency}
                        />
                      ))}
                    </View>
                  )}
                </View>
              </ListCard>
            </>
          ) : null}
        </>
      )}

      <BottomSheetModal
        visible={showFinRecInfo}
        title="Financial Metrics Policy (FIN-REC-001)"
        subtitle="Cash-basis management metrics, not accrual or tax accounting"
        onClose={() => setShowFinRecInfo(false)}
      >
        <KeyValueRow
          label="1. Cash Balance"
          value="Physical drawer liquidity"
          showDivider
        />
        <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
          Strictly CASH drawer inflows minus outflows across Opening Cash, Adjustments, Cash Income, Cash Expenses, Cash Payroll, Advances, and Repayments.
        </Text>
        <KeyValueRow
          label="2. Operating Surplus"
          value="Active Income − Paid Expenses"
          valueTone="info"
          showDivider
        />
        <KeyValueRow
          label="3. Cash-Basis Net Profit"
          value="Income − Non-Salary OpEx − Paid Salaries"
          valueTone="success"
          showDivider
        />
        <KeyValueRow
          label="4. Payable Salaries"
          value="Shown Separately"
          valueTone="warning"
        />
        <Text style={{ color: tokens.colors.warning, fontSize: 13, lineHeight: 19 }}>
          Unpaid finalized payroll obligations and employee Salary Advances are tracked separately and never mixed into Cash-Basis Net Profit.
        </Text>
      </BottomSheetModal>
    </ScrollView>
  );
}

function ChannelMovementCell({
  label,
  dotColor,
  flow,
  currencyCode,
}: {
  label: string;
  dotColor: string;
  flow?: ChannelFlowBreakdown;
  currencyCode: string;
}) {
  const { tokens } = useAppTheme();
  const net = flow?.netPaise ?? toMoneyPaise(0);
  const inflows = flow?.inflowsPaise ?? toMoneyPaise(0);
  const outflows = flow?.outflowsPaise ?? toMoneyPaise(0);
  const netFormatted = formatSignedCurrency(net, 'NET', currencyCode);
  const inFormatted = formatMinorUnits(inflows, currencyCode);
  const outFormatted = formatMinorUnits(outflows, currencyCode);

  return (
    <View
      accessible
      accessibilityLabel={`${label} movement: Net ${netFormatted}, In ${inFormatted}, Out ${outFormatted}`}
      style={[
        styles.channelTile,
        {
          borderColor: tokens.colors.border,
          backgroundColor: tokens.colors.surfaceElevated,
          borderRadius: tokens.radius.medium,
        },
      ]}
    >
      <View style={styles.dotRow}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text
          style={{
            color: tokens.colors.textMuted,
            fontSize: tokens.typography.captionSm.fontSize,
            fontWeight: '600',
          }}
        >
          {label}
        </Text>
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{
          color: tokens.colors.textPrimary,
          fontSize: tokens.typography.bodyLg.fontSize,
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
        }}
      >
        {netFormatted}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{
          color: tokens.colors.textMuted,
          fontSize: 11,
          fontVariant: ['tabular-nums'],
        }}
      >
        In {inFormatted} · Out {outFormatted}
      </Text>
    </View>
  );
}

function AttendanceStatTile({
  label,
  value,
  accentColor,
  accessibilityLabel,
}: {
  label: string;
  value: string;
  accentColor: string;
  accessibilityLabel: string;
}) {
  const { tokens } = useAppTheme();
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.statChip,
        {
          borderColor: tokens.colors.border,
          backgroundColor: tokens.colors.surfaceElevated,
          borderRadius: tokens.radius.medium,
        },
      ]}
    >
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11, fontWeight: '600' }}>
        {label}
      </Text>
      <Text
        style={{
          color: accentColor,
          fontSize: 13,
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  );
}

function ReadOnlyRecentActivityRow({
  item,
  currencyCode,
}: {
  item: DashboardRecentActivityItem;
  currencyCode: string;
}) {
  const { tokens } = useAppTheme();
  const typeLabel = ACTIVITY_TYPE_LABEL[item.activityType];
  const iconName = ACTIVITY_TYPE_ICON[item.activityType];
  const channelMeta = CHANNEL_BY_METHOD[item.paymentMethod];
  const channelColor = tokens.colors.channels[channelMeta.colorKey];
  const displayDate = formatSafeDisplayDate(item.transactionDate);
  const signedAmount = formatSignedCurrency(item.amountPaise, item.direction, currencyCode);
  const isInflow = item.direction === 'INFLOW';
  const amountColor = isInflow ? tokens.colors.success : tokens.colors.error;
  const iconBg = isInflow ? tokens.colors.successBg : tokens.colors.primarySoft;
  const iconColor = isInflow ? tokens.colors.success : tokens.colors.primary;
  const a11yLabel = `${typeLabel}: ${item.title}${item.subtitle ? `, ${item.subtitle}` : ''}, ${channelMeta.label}, ${displayDate}, ${signedAmount}`;

  return (
    <View
      accessible
      accessibilityLabel={a11yLabel}
      style={[
        styles.activityRow,
        {
          borderColor: tokens.colors.border,
          backgroundColor: tokens.colors.surfaceElevated,
          borderRadius: tokens.radius.medium,
          paddingHorizontal: tokens.spacing.mdCompact,
          paddingVertical: tokens.spacing.sm,
        },
      ]}
    >
      <View
        style={[
          styles.activityIconBox,
          { backgroundColor: iconBg, borderRadius: tokens.radius.small },
        ]}
      >
        <AppIcon name={iconName} size={16} color={iconColor} />
      </View>

      <View style={styles.activityLeft}>
        <Text
          numberOfLines={1}
          style={{
            color: tokens.colors.textPrimary,
            fontSize: tokens.typography.bodyMd.fontSize,
            fontWeight: '600',
          }}
        >
          {item.title}
        </Text>

        {item.subtitle ? (
          <Text
            numberOfLines={1}
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.captionSm.fontSize,
            }}
          >
            {item.subtitle}
          </Text>
        ) : null}

        <View style={styles.dotRow}>
          <View style={[styles.dot, { backgroundColor: channelColor }]} />
          <Text
            numberOfLines={1}
            style={{
              color: tokens.colors.textMuted,
              fontSize: tokens.typography.captionSm.fontSize,
              fontVariant: ['tabular-nums'],
            }}
          >
            {typeLabel} · {channelMeta.label} · {displayDate}
          </Text>
        </View>
      </View>

      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{
          color: amountColor,
          fontSize: tokens.typography.bodyMd.fontSize,
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
          maxWidth: '38%',
          textAlign: 'right',
        }}
      >
        {signedAmount}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  workspaceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  workspaceIcon: {
    width: 42,
    height: 42,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  sectionIconBox: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  responsiveBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  responsiveBtnItem: {
    flexGrow: 1,
    minWidth: 180,
  },
  btnPair: {
    flexDirection: 'row',
    gap: 8,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  channelGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  channelTile: {
    flexBasis: '48%',
    flexGrow: 1,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  statChip: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 2,
  },
  activityRow: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  activityIconBox: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityLeft: {
    flex: 1,
    gap: 3,
  },
});
