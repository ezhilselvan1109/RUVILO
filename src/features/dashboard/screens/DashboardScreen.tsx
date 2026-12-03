import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAppContainer } from '@app/container';
import { Logger } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import type { WorkspaceSummary } from '@features/dashboard/use-cases/GetWorkspaceSummaryUseCase';
import {
  runProductionCryptoVerification,
  type CryptoSelfTestSummary,
} from '@infra/crypto/NativeCryptoSelfTest';
import { ContextHeader } from '@shared/components/ContextHeader';
import { EmptyState } from '@shared/components/EmptyState';
import { AppTheme } from '@theme/theme';

export function DashboardScreen() {
  const schemaVersion = useSessionStore((s) => s.dbSchemaVersion);
  const sqlCipherVersion = useSessionStore((s) => s.sqlCipherVersion);
  const setActiveOwner = useSessionStore((s) => s.setActiveOwner);
  const setActiveBusiness = useSessionStore((s) => s.setActiveBusiness);

  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [cryptoReport, setCryptoReport] = useState<CryptoSelfTestSummary | null>(null);
  const [cryptoError, setCryptoError] = useState<string | null>(null);

  const refreshSummary = useCallback(async () => {
    const container = getAppContainer();
    const res = await container.getWorkspaceSummary.execute();
    setSummary(res);
  }, []);

  useEffect(() => {
    refreshSummary().catch((err) => Logger.error('DashboardScreen', 'Failed to load workspace summary', err));
  }, [refreshSummary]);

  const handleVerifyNativeCrypto = async () => {
    if (busy) return;
    setBusy(true);
    setCryptoError(null);
    try {
      const container = getAppContainer();
      const result = await runProductionCryptoVerification(container.cryptoProvider);
      setCryptoReport(result);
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
    <SafeAreaView style={styles.safeArea}>
      <ContextHeader />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Production Foundation Status</Text>
          <Text style={styles.rowText}>Database Engine: SQLite + SQLCipher ({sqlCipherVersion ?? 'unknown'})</Text>
          <Text style={styles.rowText}>Schema Version: v{schemaVersion ?? 0} (25 MVP Tables)</Text>
          <Text style={styles.rowText}>
            Backup Crypto Provider: {getAppContainer().backupCoordinator.getCryptoProviderName()}
          </Text>
          <Text style={styles.rowText}>
            Persisted Owners: {summary?.ownerCount ?? 0} · Businesses: {summary?.businessCount ?? 0}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Native Cryptography Status (Step 7.4)</Text>
          {cryptoReport ? (
            <View>
              <Text style={styles.rowText}>
                Result: PASS (Vectors={String(cryptoReport.vectorParityPassed)}, RVBAK2={String(cryptoReport.streamingPassed)})
              </Text>
              <Text style={styles.rowText}>
                PBKDF2 600k median: {cryptoReport.pbkdf2MedianMs} ms (runs: {cryptoReport.pbkdf2RunsMs.join(', ')})
              </Text>
              <Text style={styles.rowText}>
                AES-256-GCM: 1MB {cryptoReport.aes1MbMbps} · 10MB {cryptoReport.aes10MbMbps}
              </Text>
            </View>
          ) : (
            <Text style={styles.rowText}>
              {cryptoError ? `Error: ${cryptoError}` : 'QuickCryptoProvider wired; run verification below.'}
            </Text>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.primaryButton, busy && styles.disabled]}
            onPress={handleVerifyNativeCrypto}
            disabled={busy}
          >
            <Text style={styles.primaryButtonText}>
              {busy ? 'Running...' : 'Verify Native Crypto'}
            </Text>
          </TouchableOpacity>
        </View>

        {summary && summary.ownerCount === 0 ? (
          <View style={styles.gap}>
            <EmptyState
              title="No Local Business Workspace Yet"
              description="Create an initial encrypted owner and business record to verify SQLCipher persistence across application restarts."
            />
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.primaryButton, busy && styles.disabled]}
              onPress={handleInitializeWorkspace}
              disabled={busy}
            >
              <Text style={styles.primaryButtonText}>
                {busy ? 'Saving...' : 'Create Initial Owner & Business'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Active Workspace Loaded</Text>
            <Text style={styles.rowText}>Owner: {summary?.activeOwnerName ?? '—'}</Text>
            <Text style={styles.rowText}>Business: {summary?.activeBusinessName ?? '—'}</Text>
            <Text style={styles.rowText}>Currency: {summary?.activeBusinessCurrency ?? 'INR'}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: AppTheme.colors.background },
  content: { padding: AppTheme.spacing.md, gap: AppTheme.spacing.md },
  card: {
    backgroundColor: AppTheme.colors.surface,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.colors.border,
    padding: AppTheme.spacing.md,
    gap: 6,
  },
  cardTitle: { color: AppTheme.colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 4 },
  rowText: { color: AppTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  gap: { gap: AppTheme.spacing.md },
  primaryButton: {
    minHeight: AppTheme.minTouchTargetDp,
    backgroundColor: AppTheme.colors.primary,
    borderRadius: AppTheme.radius.md,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: AppTheme.spacing.md,
  },
  primaryButtonText: { color: AppTheme.colors.primaryText, fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.6 },
});
