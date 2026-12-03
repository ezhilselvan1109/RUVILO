import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAppContainer } from '@app/container';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { Logger } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import type { WorkspaceSummary } from '@features/dashboard/use-cases/GetWorkspaceSummaryUseCase';
import {
  runProductionCryptoVerification,
  type CryptoSelfTestSummary,
} from '@infra/crypto/NativeCryptoSelfTest';
import {
  AppButton,
  AppInput,
  AppSwitch,
  AttendanceRow,
  BottomSheetModal,
  BusinessSwitcherModal,
  ConfirmationModal,
  ContextHeader,
  CurrencyInput,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  MetricCard,
  OwnerSwitcherModal,
  ReportChartCard,
  SelectDropdown,
  ToastBanner,
  TransactionRow,
} from '@shared/components';
import type { AttendanceStatusValue } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

const SAMPLE_OWNERS = [
  { id: 'owner-demo-1', displayName: 'Primary Owner', businessCount: 2, isPinProtected: false },
  { id: 'owner-demo-2', displayName: 'Arjun Sharma', businessCount: 2, isPinProtected: true },
];

const SAMPLE_BUSINESSES = [
  {
    id: 'biz-demo-1',
    name: 'Primary Business',
    currencyCode: 'INR',
    status: 'ACTIVE' as const,
    cashBalanceFormatted: '₹42,850.00',
  },
  {
    id: 'biz-demo-2',
    name: 'Arjun Logistics',
    currencyCode: 'INR',
    status: 'ACTIVE' as const,
    cashBalanceFormatted: '₹18,120.00',
  },
  {
    id: 'biz-demo-3',
    name: 'Old Kiosk',
    currencyCode: 'INR',
    status: 'ARCHIVED' as const,
    cashBalanceFormatted: '₹0.00',
  },
];

const SAMPLE_CATEGORY_OPTIONS = [
  { label: 'Daily Counter Sales', value: 'sales', subtitle: 'Income · Retail' },
  { label: 'Electricity & Utilities', value: 'utilities', subtitle: 'Non-Salary OpEx' },
  { label: 'Salary Payouts', value: 'salaries', subtitle: 'Paid Payroll Link', badge: 'Auto' },
];

const CANONICAL_TABS = [
  { key: 'Home', label: 'Home', glyph: '⌂' },
  { key: 'Money', label: 'Money', glyph: '₹' },
  { key: 'Team', label: 'Team', glyph: '◎' },
  { key: 'Reports', label: 'Reports', glyph: '▤' },
  { key: 'More', label: 'More', glyph: '⋯' },
] as const;

export function DashboardScreen() {
  const { mode, tokens, toggleThemeMode } = useAppTheme();
  const schemaVersion = useSessionStore((s) => s.dbSchemaVersion);
  const sqlCipherVersion = useSessionStore((s) => s.sqlCipherVersion);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const setActiveOwner = useSessionStore((s) => s.setActiveOwner);
  const setActiveBusiness = useSessionStore((s) => s.setActiveBusiness);

  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [cryptoReport, setCryptoReport] = useState<CryptoSelfTestSummary | null>(null);
  const [cryptoError, setCryptoError] = useState<string | null>(null);

  // Interactive Step 24 component gallery state
  const [showOwnerSheet, setShowOwnerSheet] = useState(false);
  const [showBusinessSheet, setShowBusinessSheet] = useState(false);
  const [showFinRecExplainer, setShowFinRecExplainer] = useState(false);
  const [showFinalizeModal, setShowFinalizeModal] = useState(false);
  const [showSkeletonPreview, setShowSkeletonPreview] = useState(false);
  const [toastState, setToastState] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info' | 'offline';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  const [noteInput, setNoteInput] = useState('Morning cash register check');
  const [amountPaise, setAmountPaise] = useState<MoneyPaise | null>(() => toMoneyPaise(4285000));
  const [selectedDate, setSelectedDate] = useState('2026-12-03');
  const [selectedCategory, setSelectedCategory] = useState<string | null>('sales');
  const [attStatus, setAttStatus] = useState<AttendanceStatusValue | null>('PRESENT');
  const [paidLeave, setPaidLeave] = useState(true);
  const [overtimeMins, setOvertimeMins] = useState(60);
  const [activePreviewTab, setActivePreviewTab] = useState<string>('Home');

  const refreshSummary = useCallback(async () => {
    const container = getAppContainer();
    const res = await container.getWorkspaceSummary.execute();
    setSummary(res);
  }, []);

  useEffect(() => {
    refreshSummary().catch((err) =>
      Logger.error('DashboardScreen', 'Failed to load workspace summary', err)
    );
  }, [refreshSummary]);

  const handleVerifyNativeCrypto = async () => {
    if (busy) return;
    setBusy(true);
    setCryptoError(null);
    try {
      const container = getAppContainer();
      const result = await runProductionCryptoVerification(container.cryptoProvider);
      setCryptoReport(result);
      setToastState({
        visible: true,
        tone: 'success',
        title: 'Native Crypto Verified',
        message: `PBKDF2 600k median ${result.pbkdf2MedianMs} ms · RVBAK2 passed`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      Logger.error('DashboardScreen', 'Native crypto verification failed', err);
      setCryptoError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleInitializeWorkspace = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const container = getAppContainer();
      const updated = await container.getWorkspaceSummary.ensureDefaultWorkspace();
      const owners = await container.ownerRepo.listActiveOwners();
      if (owners.length > 0) {
        setActiveOwner(owners[0].id, owners[0].displayName);
        const businesses = await container.businessRepo.listActiveByOwner(owners[0].id);
        if (businesses.length > 0) {
          setActiveBusiness(businesses[0].id, businesses[0].name, businesses[0].currencyCode);
        }
      }
      setSummary(updated);
      Logger.info('DashboardScreen', 'Default encrypted workspace initialized cleanly.');
    } catch (err) {
      Logger.error('DashboardScreen', 'Workspace initialization failed', err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safeArea, { backgroundColor: tokens.colors.background }]}
    >
      <ContextHeader
        onPressOwnerSwitcher={() => setShowOwnerSheet(true)}
        onPressBusinessSwitcher={() => setShowBusinessSheet(true)}
      />

      <ScrollView contentContainerStyle={[styles.content, { padding: tokens.spacing.md, gap: tokens.spacing.md }]}>
        <ToastBanner
          visible={toastState.visible}
          tone={toastState.tone}
          title={toastState.title}
          message={toastState.message}
          onDismiss={() => setToastState((s) => ({ ...s, visible: false }))}
        />

        {/* Theme & Foundation Status */}
        <ListCard padding="md">
          <View style={styles.sectionHeader}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                Production Foundation & Theme (Step 24)
              </Text>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12, marginTop: 2 }}>
                SQLCipher {sqlCipherVersion ?? 'unknown'} · Schema v{schemaVersion ?? 0} ·{' '}
                {getAppContainer().backupCoordinator.getCryptoProviderName()}
              </Text>
            </View>
          </View>

          <View style={{ marginTop: 8 }}>
            <AppSwitch
              testID="theme-mode-switch"
              label={mode === 'dark' ? 'Theme: Dark Ledger' : 'Theme: Daylight Light'}
              description="Toggle dual high-contrast fintech themes live."
              value={mode === 'light'}
              onValueChange={() => toggleThemeMode()}
            />
            <AppSwitch
              label="Preview Loading Skeletons"
              description="Inspect accessible shimmer placeholders."
              value={showSkeletonPreview}
              onValueChange={setShowSkeletonPreview}
            />
          </View>

          <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, marginTop: 6 }}>
            Persisted Owners: {summary?.ownerCount ?? 0} · Businesses: {summary?.businessCount ?? 0}
          </Text>

          {cryptoReport ? (
            <Text style={{ color: tokens.colors.success, fontSize: 12, marginTop: 6 }}>
              Verified: PBKDF2 median {cryptoReport.pbkdf2MedianMs} ms · 10MB {cryptoReport.aes10MbMbps} · RVBAK2 PASS
            </Text>
          ) : cryptoError ? (
            <Text style={{ color: tokens.colors.error, fontSize: 12, marginTop: 6 }}>
              Error: {cryptoError}
            </Text>
          ) : null}

          <View style={{ marginTop: 10, gap: 8 }}>
            <AppButton
              title={busy ? 'Running Verification...' : 'Verify Native Crypto'}
              variant="secondary"
              loading={busy}
              onPress={handleVerifyNativeCrypto}
            />
            {summary && summary.ownerCount === 0 ? (
              <AppButton
                title="Create Initial Owner & Business"
                variant="primary"
                loading={busy}
                onPress={handleInitializeWorkspace}
              />
            ) : null}
          </View>
        </ListCard>

        {/* FIN-REC-001 Four Distinct Financial Metrics */}
        {showSkeletonPreview ? (
          <LoadingSkeleton variant="metric" count={2} />
        ) : (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <MetricCard
              title="Physical Cash Balance"
              formattedAmount={formatMinorUnits(4285000, activeCurrency)}
              subtitle="UPI ₹31,200.00 · Bank ₹58,400.00 · Card ₹9,100.00"
              badgeText="Cash Drawer"
              badgeTone="success"
              accentColor={tokens.colors.channels.cash}
              onInfoPress={() => setShowFinRecExplainer(true)}
            />

            <View style={styles.metricRow}>
              <View style={{ flex: 1 }}>
                <MetricCard
                  compact
                  title="Operating Surplus"
                  formattedAmount="+₹63,600.00"
                  subtitle="Income − Paid Expenses"
                  badgeTone="info"
                />
              </View>
              <View style={{ flex: 1 }}>
                <MetricCard
                  compact
                  title="Cash-Basis Net Profit"
                  formattedAmount="+₹63,600.00"
                  subtitle="Cash-basis mgmt metric"
                  accentColor={tokens.colors.success}
                  onInfoPress={() => setShowFinRecExplainer(true)}
                />
              </View>
            </View>

            <MetricCard
              compact
              title="Payable Salaries (Shown Separately)"
              formattedAmount="₹54,500.00"
              subtitle="Unpaid finalized payroll obligation; excluded from Cash-Basis Net Profit until paid."
              badgeText="Partially Paid"
              badgeTone="warning"
              accentColor={tokens.colors.warning}
              onPress={() => setShowFinalizeModal(true)}
            />
          </View>
        )}

        <ReportChartCard
          title="Month Flow Breakdown (FIN-REC-001)"
          subtitle="Active Income vs Paid Operating & Salary Expenses"
          currencyCode={activeCurrency}
          chartType="comparisonPair"
          emptyMessage="Record income or expense transactions to view comparison."
          series={[
            { label: 'Total Active Income', valuePaise: 14200000, color: tokens.colors.success },
            { label: 'Paid OpEx + Paid Salaries', valuePaise: 7840000, color: tokens.colors.error },
          ]}
        />

        {/* Interactive Form Controls & Guardrails */}
        <ListCard padding="md">
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 10 }}>
            Validated Inputs Showcase
          </Text>
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <CurrencyInput
              label="Opening Cash Balance"
              currencyCode={activeCurrency}
              amountPaise={amountPaise}
              onChangePaise={setAmountPaise}
              required
              helperText="Stored strictly as integer minor units (paise)."
            />
            <DatePickerField
              label="Business Transaction Date"
              valueIsoDate={selectedDate}
              onChangeIsoDate={setSelectedDate}
              required
            />
            <SelectDropdown
              label="Category"
              value={selectedCategory}
              options={SAMPLE_CATEGORY_OPTIONS}
              onSelect={setSelectedCategory}
              searchable
              required
            />
            <AppInput
              label="Ledger Notes"
              value={noteInput}
              onChangeText={setNoteInput}
              placeholder="Enter description"
            />
            <AppButton
              title="Trigger Payroll Finalization Guardrail"
              variant="outline"
              onPress={() => setShowFinalizeModal(true)}
            />
          </View>
        </ListCard>

        {/* Domain UI Rows: Attendance & Transactions */}
        <AttendanceRow
          employeeName="Ramesh Kumar"
          employeeCode="EMP01 · Daily"
          status={attStatus}
          isPaid={paidLeave}
          overtimeMinutes={overtimeMins}
          isLockedPeriod
          onSelectStatus={setAttStatus}
          onTogglePaidLeave={setPaidLeave}
          onEditOvertime={() => setOvertimeMins((m) => (m >= 120 ? 0 : m + 30))}
        />

        <View style={{ gap: tokens.spacing.sm }}>
          <TransactionRow
            title="Daily Counter Sales"
            categoryName="Sales"
            dateIso="2026-12-03"
            amountPaise={1240000}
            currencyCode={activeCurrency}
            direction="INFLOW"
            paymentMethod="CASH"
            statusBadge="HAS_RECEIPT"
            onPress={() =>
              setToastState({
                visible: true,
                tone: 'offline',
                title: 'Offline Transaction',
                message: 'Stored locally in SQLCipher without internet.',
              })
            }
          />
          <TransactionRow
            title="Nov Salary Installment #1"
            categoryName="Salary Payouts"
            dateIso="2026-12-01"
            amountPaise={1000000}
            currencyCode={activeCurrency}
            direction="OUTFLOW"
            paymentMethod="BANK"
            statusBadge="SALARY_LINKED"
            onPress={() => undefined}
          />
        </View>

        <EmptyState
          title="Step 24 UI Component Library Ready"
          description={`Active workspace: ${summary?.activeOwnerName ?? 'Primary Owner'} · ${summary?.activeBusinessName ?? 'Primary Business'}`}
          actionLabel="Open Business Switcher"
          onAction={() => setShowBusinessSheet(true)}
        />
      </ScrollView>

      {/* Canonical 5-Tab Bottom Navigation Bar Preview */}
      <View
        style={[
          styles.tabBar,
          {
            backgroundColor: tokens.colors.surface,
            borderTopColor: tokens.colors.border,
          },
        ]}
      >
        {CANONICAL_TABS.map((tab) => {
          const selected = activePreviewTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`${tab.label} tab`}
              onPress={() => setActivePreviewTab(tab.key)}
              style={[styles.tabItem, { minHeight: tokens.minTouchTargetDp }]}
            >
              <Text
                style={{
                  color: selected ? tokens.colors.primary : tokens.colors.textMuted,
                  fontSize: 16,
                  fontWeight: '700',
                }}
              >
                {tab.glyph}
              </Text>
              <Text
                style={{
                  color: selected ? tokens.colors.primary : tokens.colors.textMuted,
                  fontSize: 11,
                  fontWeight: selected ? '700' : '500',
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <OwnerSwitcherModal
        visible={showOwnerSheet}
        onClose={() => setShowOwnerSheet(false)}
        owners={SAMPLE_OWNERS}
        onCreateOwner={() =>
          setToastState({ visible: true, tone: 'info', title: 'Wave 1', message: 'Owner form arrives in Wave 1.' })
        }
        onRequirePinChallenge={(ownerId) =>
          setToastState({
            visible: true,
            tone: 'warning',
            title: 'PIN Challenge Required',
            message: `Owner ${ownerId} requires local PIN verification.`,
          })
        }
      />

      <BusinessSwitcherModal
        visible={showBusinessSheet}
        onClose={() => setShowBusinessSheet(false)}
        businesses={SAMPLE_BUSINESSES}
        onCreateBusiness={() =>
          setToastState({ visible: true, tone: 'info', title: 'Wave 1', message: 'Business form arrives in Wave 1.' })
        }
      />

      <BottomSheetModal
        visible={showFinRecExplainer}
        title="Financial Metrics Guide (FIN-REC-001)"
        subtitle="Cash-basis management metrics, not accrual or tax accounting"
        onClose={() => setShowFinRecExplainer(false)}
      >
        <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
          • Physical Cash Balance tracks physical cash inflows minus outflows (including opening cash, drawer adjustments, and cash advances).
        </Text>
        <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
          • Cash-Basis Net Profit = Total Active Income − (Non-Salary Operating Expenses + Paid Salary Expenses).
        </Text>
        <Text style={{ color: tokens.colors.warning, fontSize: 14, lineHeight: 20 }}>
          • Payable Salaries are tracked separately for unpaid finalized payrolls until disbursed.
        </Text>
      </BottomSheetModal>

      <ConfirmationModal
        visible={showFinalizeModal}
        tone="warning"
        title="Finalize Payroll Period?"
        description="Finalizing locks employee salary rates, attendance counts, and advance deductions into an immutable snapshot."
        bulletWarnings={[
          'Subsequent attendance corrections follow OD-002 carry-forward adjustments.',
          'Installment salary payouts reduce Payable Salaries once disbursed.',
        ]}
        requireCheckboxText="I confirm attendance counts and advance deductions are verified."
        confirmLabel="Confirm Snapshot"
        onCancel={() => setShowFinalizeModal(false)}
        onConfirm={() => {
          setShowFinalizeModal(false);
          setToastState({
            visible: true,
            tone: 'success',
            title: 'Guardrail Confirmed',
            message: 'ConfirmationModal verified safely.',
          });
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: {},
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  metricRow: { flexDirection: 'row', gap: 10 },
  tabBar: {
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 4,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
});
