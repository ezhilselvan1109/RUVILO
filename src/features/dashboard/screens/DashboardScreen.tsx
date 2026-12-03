import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { Logger } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import {
  runProductionCryptoVerification,
  type CryptoSelfTestSummary,
} from '@infra/crypto/NativeCryptoSelfTest';
import {
  AppButton,
  BottomSheetModal,
  EmptyState,
  ListCard,
  MetricCard,
  ToastBanner,
} from '@shared/components';
import { StatusPill } from '@shared/components/StatusPill';
import { useAppTheme } from '@theme/theme';

export function DashboardScreen({
  onOpenOwnerSwitcher,
  onOpenBusinessSwitcher,
  onCreateBusiness,
  onEditActiveBusiness,
  onOpenSecuritySettings,
}: {
  onOpenOwnerSwitcher: () => void;
  onOpenBusinessSwitcher: () => void;
  onCreateBusiness: () => void;
  onEditActiveBusiness: (businessId: string) => void;
  onOpenSecuritySettings: () => void;
}) {
  const { tokens } = useAppTheme();
  const schemaVersion = useSessionStore((s) => s.dbSchemaVersion);
  const sqlCipherVersion = useSessionStore((s) => s.sqlCipherVersion);
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeOwnerName = useSessionStore((s) => s.activeOwnerName);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

  const [ownerCount, setOwnerCount] = useState(0);
  const [businessCount, setBusinessCount] = useState(0);
  const [incomeCategoryCount, setIncomeCategoryCount] = useState(0);
  const [expenseCategoryCount, setExpenseCategoryCount] = useState(0);
  const [pinEnabled, setPinEnabled] = useState(false);

  const [busy, setBusy] = useState(false);
  const [cryptoReport, setCryptoReport] = useState<CryptoSelfTestSummary | null>(null);
  const [showFinRecInfo, setShowFinRecInfo] = useState(false);
  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info' | 'offline';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  const loadWorkspaceMetrics = useCallback(async () => {
    const container = getAppContainer();
    const [owners, hasPin] = await Promise.all([
      container.ownerUseCases.listOwnersWithCounts(),
      container.securityUseCases.isAppLockEnabled(),
    ]);
    setOwnerCount(owners.length);
    setPinEnabled(hasPin);

    if (activeOwnerId) {
      const businesses = await container.businessUseCases.listBusinesses(false);
      setBusinessCount(businesses.length);
    } else {
      setBusinessCount(0);
    }

    if (activeOwnerId && activeBusinessId) {
      const [incCats, expCats] = await Promise.all([
        container.securityUseCases.listBusinessCategories('INCOME', false),
        container.securityUseCases.listBusinessCategories('EXPENSE', false),
      ]);
      setIncomeCategoryCount(incCats.length);
      setExpenseCategoryCount(expCats.length);
    } else {
      setIncomeCategoryCount(0);
      setExpenseCategoryCount(0);
    }
  }, [activeOwnerId, activeBusinessId]);

  useEffect(() => {
    loadWorkspaceMetrics().catch((err) =>
      Logger.error('DashboardScreen', 'Failed loading Wave 1 workspace metrics', err)
    );
  }, [loadWorkspaceMetrics]);

  const handleVerifyNativeCrypto = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await runProductionCryptoVerification(getAppContainer().cryptoProvider);
      setCryptoReport(result);
      setToast({
        visible: true,
        tone: 'success',
        title: 'Native Cryptography Verified',
        message: `PBKDF2 600k median ${result.pbkdf2MedianMs} ms · RVBAK2 passed`,
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Crypto Verification Failed',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md }}>
      <ToastBanner
        visible={toast.visible}
        tone={toast.tone}
        title={toast.title}
        message={toast.message}
        onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
      />

      {!activeBusinessId ? (
        <EmptyState
          title="No Active Business Workspace"
          description={`Owner "${activeOwnerName ?? 'Active Owner'}" has no active business selected. Create a business or switch from an existing one.`}
          actionLabel="+ Create First Business"
          onAction={onCreateBusiness}
          secondaryActionLabel="Open Business Switcher"
          onSecondaryAction={onOpenBusinessSwitcher}
        />
      ) : (
        <>
          {/* Live Wave 1 Workspace Card */}
          <ListCard padding="md">
            <View style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}>
                    {activeBusinessName}
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 12, marginTop: 2 }}>
                    Owner: {activeOwnerName} · Currency: {activeCurrency}
                  </Text>
                </View>
                <StatusPill label="Active" tone="success" />
              </View>

              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                Seeded Categories: {incomeCategoryCount} Income · {expenseCategoryCount} Expense · App Lock: {pinEnabled ? 'Enabled' : 'Optional / Off'}
              </Text>

              <View style={styles.btnPair}>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Edit / Archive Business"
                    variant="secondary"
                    onPress={() => onEditActiveBusiness(activeBusinessId)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppButton title="Security & PIN" variant="outline" onPress={onOpenSecuritySettings} />
                </View>
              </View>
            </View>
          </ListCard>

          {/* Honest FIN-REC-001 Baseline (Zero Fake Ledger Data — Wave 2 Pending) */}
          <MetricCard
            title="Physical Cash Balance"
            formattedAmount={formatMinorUnits(0, activeCurrency)}
            subtitle="Wave 2 Cash Drawer & Transaction ledger ready; ₹0.00 opening state."
            badgeText="Cash Drawer"
            badgeTone="info"
            accentColor={tokens.colors.channels.cash}
            onInfoPress={() => setShowFinRecInfo(true)}
          />

          <View style={styles.btnPair}>
            <View style={{ flex: 1 }}>
              <MetricCard
                compact
                title="Operating Surplus"
                formattedAmount={formatMinorUnits(0, activeCurrency)}
                subtitle="Wave 2 pending"
              />
            </View>
            <View style={{ flex: 1 }}>
              <MetricCard
                compact
                title="Cash-Basis Net Profit"
                formattedAmount={formatMinorUnits(0, activeCurrency)}
                subtitle="Cash-basis mgmt metric"
                onInfoPress={() => setShowFinRecInfo(true)}
              />
            </View>
          </View>

          <MetricCard
            compact
            title="Payable Salaries (Shown Separately)"
            formattedAmount={formatMinorUnits(0, activeCurrency)}
            subtitle="Unpaid finalized payroll obligation arrives in Wave 3 Payroll."
            badgeText="Separate Metric"
            badgeTone="neutral"
            accentColor={tokens.colors.warning}
          />
        </>
      )}

      {/* Multi-Owner & Encryption Foundation Health */}
      <ListCard padding="md">
        <View style={{ gap: 8 }}>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
            Offline Encrypted Workspace Health
          </Text>
          <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
            Owners: {ownerCount} · Active Businesses for Owner: {businessCount}
          </Text>
          <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            SQLCipher {sqlCipherVersion ?? 'unknown'} · Schema v{schemaVersion ?? 0} ·{' '}
            {getAppContainer().backupCoordinator.getCryptoProviderName()}
          </Text>
          {cryptoReport ? (
            <Text style={{ color: tokens.colors.success, fontSize: 12 }}>
              Verified: PBKDF2 600k median {cryptoReport.pbkdf2MedianMs} ms · RVBAK2 PASS
            </Text>
          ) : null}
          <View style={styles.btnPair}>
            <View style={{ flex: 1 }}>
              <AppButton title="Switch Owner" variant="outline" onPress={onOpenOwnerSwitcher} />
            </View>
            <View style={{ flex: 1 }}>
              <AppButton
                title={busy ? 'Verifying...' : 'Verify Crypto'}
                variant="secondary"
                loading={busy}
                onPress={handleVerifyNativeCrypto}
              />
            </View>
          </View>
        </View>
      </ListCard>

      <BottomSheetModal
        visible={showFinRecInfo}
        title="Financial Metrics Policy (FIN-REC-001)"
        subtitle="Cash-basis management metrics, not accrual or tax accounting"
        onClose={() => setShowFinRecInfo(false)}
      >
        <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
          • Physical Cash Balance reflects physical cash drawer inflows minus outflows.
        </Text>
        <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
          • Cash-Basis Net Profit = Total Active Income − (Non-Salary Operating Expenses + Paid Salary Expenses).
        </Text>
        <Text style={{ color: tokens.colors.warning, fontSize: 14, lineHeight: 20 }}>
          • Payable Salaries (unpaid finalized payroll) are tracked and shown separately.
        </Text>
      </BottomSheetModal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  btnPair: { flexDirection: 'row', gap: 8 },
});
