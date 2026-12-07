import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { redactText } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import type { AutoBackupCadence } from '@features/backup/domain/backupSchedulePolicy';
import type {
  BackupHistoryRecord,
  BackupStatusOverview,
} from '@features/backup/use-cases/BackupManagementUseCases';
import type { BackupPipelineProgress } from '@features/backup/use-cases/RunBackupPipeline';
import {
  AppButton,
  AppSwitch,
  ConfirmationModal,
  EmptyState,
  GradientHeader,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  SettingsRow,
  StateBanner,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export interface BackupRestoreHubScreenProps {
  onBack: () => void;
  onOpenRecoveryCredentials: () => void;
  onOpenDriveRestore: () => void;
  onOpenRecoveryDiagnostics?: () => void;
}

const CADENCE_OPTIONS: ReadonlyArray<{ label: string; value: AutoBackupCadence; testID: string }> = [
  { label: 'Daily', value: 'DAILY', testID: 'backup-cadence-daily' },
  { label: 'Weekly', value: 'WEEKLY', testID: 'backup-cadence-weekly' },
];

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUtcTimestamp(utc: string | null | undefined): string {
  if (!utc) return 'Never';
  const parsed = new Date(utc);
  if (Number.isNaN(parsed.getTime())) return utc;
  return parsed.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function mapDriveStatusBadge(status: BackupStatusOverview['driveStatus']): {
  label: string;
  tone: 'success' | 'danger' | 'neutral';
} {
  switch (status) {
    case 'CONNECTED':
      return { label: 'Connected', tone: 'success' };
    case 'NEEDS_REAUTH':
      return { label: 'Needs Reauth', tone: 'danger' };
    case 'DISCONNECTED':
    default:
      return { label: 'Not Connected', tone: 'neutral' };
  }
}

function mapRunStatusTone(status: BackupHistoryRecord['status']): 'success' | 'danger' | 'warning' | 'info' {
  switch (status) {
    case 'SUCCEEDED':
      return 'success';
    case 'FAILED':
      return 'danger';
    case 'CANCELLED':
      return 'warning';
    case 'IN_PROGRESS':
    default:
      return 'info';
  }
}

export function BackupRestoreHubScreen({
  onBack,
  onOpenRecoveryCredentials,
  onOpenDriveRestore,
  onOpenRecoveryDiagnostics,
}: BackupRestoreHubScreenProps) {
  const { tokens } = useAppTheme();
  const isLocked = useSessionStore((s) => s.isLocked);

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<BackupStatusOverview | null>(null);
  const [history, setHistory] = useState<BackupHistoryRecord[]>([]);
  const [busyAction, setBusyAction] = useState<'oauth' | 'backup' | 'schedule' | 'catchup' | null>(null);
  const [progress, setProgress] = useState<BackupPipelineProgress | null>(null);
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);
  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info' | 'offline';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  const rolledBackOnStartup = getAppContainer().rolledBackOnStartup;

  const refreshAll = useCallback(async () => {
    if (isLocked) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const container = getAppContainer();
      const [nextOverview, nextHistory] = await Promise.all([
        container.backupManagement.getStatusOverview(),
        container.backupManagement.listHistory(15),
      ]);
      setOverview(nextOverview);
      setHistory(nextHistory);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Backup Status',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setLoading(false);
    }
  }, [isLocked]);

  useEffect(() => {
    refreshAll().catch(() => undefined);
  }, [refreshAll]);

  const handleConnectDrive = async () => {
    if (isLocked || busyAction) return;
    setBusyAction('oauth');
    try {
      const state = await getAppContainer().googleOAuth.connectInteractive();
      await refreshAll();
      setToast({
        visible: true,
        tone: state.status === 'CONNECTED' ? 'success' : 'warning',
        title: state.status === 'CONNECTED' ? 'Google Drive Connected' : 'Authorization Incomplete',
        message:
          state.status === 'CONNECTED'
            ? 'Encrypted backups will be stored exclusively in your private appDataFolder.'
            : state.needsReauthReason ?? 'Google sign-in did not complete.',
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Google Drive Sign-In Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (isLocked || busyAction) return;
    setBusyAction('oauth');
    try {
      await getAppContainer().googleOAuth.disconnect();
      setShowDisconnectConfirm(false);
      await refreshAll();
      setToast({
        visible: true,
        tone: 'info',
        title: 'Google Drive Disconnected',
        message: 'Local encrypted data on this device remains untouched.',
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Disconnect Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualBackup = async () => {
    if (isLocked || busyAction) return;
    setBusyAction('backup');
    setProgress({ phase: 'PREPARING', message: 'Preparing encrypted snapshot...' });
    try {
      const res = await getAppContainer().runManualBackup.execute({
        onProgress: (p) => setProgress(p),
      });
      await refreshAll();
      setToast({
        visible: true,
        tone: 'success',
        title: 'Backup Uploaded',
        message: `${res.archiveName} (${formatBytes(res.encryptedArchiveSizeBytes)}) encrypted with RVBAK2.`,
      });
    } catch (err) {
      await refreshAll().catch(() => undefined);
      setToast({
        visible: true,
        tone: overview?.network.isConnected === false ? 'offline' : 'error',
        title: 'Backup Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusyAction(null);
      setProgress(null);
    }
  };

  const handleScheduleChange = async (next: {
    autoBackupEnabled: boolean;
    cadence: AutoBackupCadence;
    wifiOnly: boolean;
  }) => {
    if (isLocked || busyAction) return;
    setBusyAction('schedule');
    try {
      const updated = await getAppContainer().backupManagement.updateScheduleSettings(next);
      await refreshAll();
      setToast({
        visible: true,
        tone: updated.lastAutoOutcome === 'DEFERRED_OS' ? 'warning' : 'success',
        title: updated.autoBackupEnabled ? 'Automatic Backup Updated' : 'Automatic Backup Paused',
        message: updated.lastAutoMessage ?? undefined,
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Schedule Update Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleForegroundCatchUp = async () => {
    if (isLocked || busyAction) return;
    setBusyAction('catchup');
    try {
      const res = await getAppContainer().backupManagement.runAutomaticBackupCheck('FOREGROUND_CATCHUP');
      await refreshAll();
      setToast({
        visible: true,
        tone: res.outcome === 'SUCCEEDED' ? 'success' : 'warning',
        title: res.outcome === 'SUCCEEDED' ? 'Catch-Up Backup Complete' : 'Automatic Check Status',
        message: res.message,
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Catch-Up Check Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const driveBadge = mapDriveStatusBadge(overview?.driveStatus ?? 'DISCONNECTED');

  return (
    <View style={[styles.root, { backgroundColor: tokens.colors.background }]} testID="backup-hub-screen">
      <GradientHeader
        title="Backup & Restore"
        subtitle="Encrypted Google Drive appDataFolder"
        onBack={onBack}
        rightSlot={
          <StatusPill
            label={driveBadge.label}
            tone={driveBadge.tone}
            testID="backup-drive-status-pill"
          />
        }
      />

      <PageSurface scrollable overlapHeader surfaceTone="background" safeBottom>
        {toast.visible ? (
          <ToastBanner
            visible
            tone={toast.tone}
            title={toast.title}
            message={toast.message}
            onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
          />
        ) : null}

        {isLocked ? (
          <StateBanner
            kind="readonly"
            title="Workspace Locked"
            description="Unlock RUVILO App Lock before managing Google Drive backups or recovery credentials."
            testID="backup-hub-locked-banner"
          />
        ) : loading && !overview ? (
          <LoadingSkeleton variant="detail" count={4} />
        ) : overview ? (
          <View style={{ gap: tokens.spacing.lg }}>
            {rolledBackOnStartup ? (
              <StateBanner
                kind="error"
                title="Previous Restore Rolled Back Safely"
                description="An interrupted restore on startup was automatically reversed using your verified local safety copy. No local business data was lost."
                testID="backup-rollback-banner"
              />
            ) : null}

            {!overview.network.isConnected ? (
              <StateBanner
                kind="offline"
                title="Offline — Local Storage Active"
                description="No internet connection detected. Your local SQLite ledger works normally; Drive upload and restore require connectivity."
                testID="backup-offline-banner"
              />
            ) : null}

            {/* 1. Google Drive OAuth Account */}
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Google Drive Account"
                subtitle="Private appDataFolder scope only (never used for live queries)"
              />
              <ListCard testID="backup-drive-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <View style={styles.cardHeaderRow}>
                    <Text
                      style={[
                        tokens.typography.h3,
                        { color: tokens.colors.textPrimary, flex: 1 },
                      ]}
                    >
                      Connection Status
                    </Text>
                    <StatusPill label={driveBadge.label} tone={driveBadge.tone} />
                  </View>

                  <Text style={[tokens.typography.bodySmall, { color: tokens.colors.textSecondary }]}>
                    RUVILO uses Google Play Services native Android authorization for app-private Google Drive storage (`drive.appdata`). Backups are end-to-end encrypted (`RVBAK2`) before leaving this phone.
                  </Text>

                  {!overview.clientIdConfigured ? (
                    <StateBanner
                      kind="info"
                      title="OAuth Client ID Required for Device Sign-In"
                      description="Configure EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID to authorize live Google Drive sign-in."
                      testID="backup-oauth-client-missing-banner"
                    />
                  ) : null}

                  {overview.driveStatus === 'NEEDS_REAUTH' ? (
                    <StateBanner
                      kind="error"
                      title="Authorization Expired or Revoked"
                      description={
                        overview.needsReauthReason ??
                        'Reconnect your Google account to resume Drive backup uploads and restores.'
                      }
                      testID="backup-needs-reauth-banner"
                    />
                  ) : null}

                  {overview.driveStatus === 'CONNECTED' ? (
                    <AppButton
                      title="Disconnect Google Drive"
                      variant="secondary"
                      loading={busyAction === 'oauth'}
                      disabled={busyAction !== null && busyAction !== 'oauth'}
                      onPress={() => setShowDisconnectConfirm(true)}
                      testID="backup-disconnect-drive-btn"
                    />
                  ) : (
                    <AppButton
                      title={
                        overview.driveStatus === 'NEEDS_REAUTH'
                          ? 'Reconnect Google Drive'
                          : 'Connect Google Drive'
                      }
                      variant="primary"
                      loading={busyAction === 'oauth'}
                      disabled={busyAction !== null && busyAction !== 'oauth'}
                      onPress={handleConnectDrive}
                      testID="backup-connect-drive-btn"
                    />
                  )}
                </View>
              </ListCard>
            </View>

            {/* 2. Snapshot Overview, Manual Backup & Navigation Actions */}
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Backup Status & Actions"
                subtitle="Manual encrypted snapshot & Drive restore"
              />
              <ListCard testID="backup-summary-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <KeyValueRow
                    label="Last Successful Backup"
                    value={formatUtcTimestamp(overview.lastSucceededRun?.completedAtUtc ?? overview.preferences.lastSucceededBackupAtUtc)}
                  />
                  <KeyValueRow
                    label="Latest Snapshot Size"
                    value={formatBytes(overview.lastSucceededRun?.archiveSizeBytes)}
                  />
                  <KeyValueRow
                    label="Recovery Credentials"
                    value={overview.vault.configured ? 'Configured' : 'Setup Required'}
                  />
                  <KeyValueRow
                    label="256-bit Recovery Key"
                    value={overview.vault.hasRecoveryKey ? 'Enabled' : 'Not Enabled'}
                    showDivider={false}
                  />

                  {!overview.vault.configured ? (
                    <StateBanner
                      kind="info"
                      title="Recovery Passphrase Required"
                      description="Create a portable Recovery Passphrase (and optional Recovery Key) before encrypting backups for Google Drive."
                      actionLabel="Set Up Credentials"
                      onAction={onOpenRecoveryCredentials}
                      testID="backup-setup-vault-banner"
                    />
                  ) : null}

                  {progress ? (
                    <StateBanner
                      kind="info"
                      title={`Backup ${progress.phase}`}
                      description={progress.message}
                      testID="backup-progress-banner"
                    />
                  ) : null}

                  <AppButton
                    title={busyAction === 'backup' ? 'Backing Up...' : 'Back Up Now'}
                    variant="primary"
                    loading={busyAction === 'backup'}
                    disabled={
                      busyAction !== null ||
                      overview.driveStatus !== 'CONNECTED' ||
                      !overview.vault.configured ||
                      !overview.network.isConnected
                    }
                    onPress={handleManualBackup}
                    testID="backup-now-btn"
                  />

                  {overview.latestRun?.status === 'FAILED' ? (
                    <AppButton
                      title="Retry Failed Backup"
                      variant="secondary"
                      loading={busyAction === 'backup'}
                      disabled={busyAction !== null || !overview.network.isConnected}
                      onPress={handleManualBackup}
                      testID="backup-retry-btn"
                    />
                  ) : null}
                </View>
              </ListCard>

              <SettingsRow
                icon="download"
                title="Restore from Google Drive"
                subtitle="Browse encrypted appDataFolder snapshots and replace device data safely"
                onPress={onOpenDriveRestore}
                testID="backup-open-restore-row"
              />

              <SettingsRow
                icon="shield"
                title="Recovery Passphrase & Key"
                subtitle="Configure, reveal, or rotate portable backup encryption credentials"
                badgeText={overview.vault.configured ? 'Configured' : 'Setup Required'}
                badgeTone={overview.vault.configured ? 'success' : 'warning'}
                onPress={onOpenRecoveryCredentials}
                testID="backup-open-credentials-row"
              />
            </View>

            {/* 3. Best-Effort Automatic Schedule */}
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Automatic Backup Schedule"
                subtitle="Best-effort Android WorkManager scheduling (Doze / battery rules may defer runs)"
              />
              <ListCard testID="backup-schedule-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <AppSwitch
                    label="Automatic Encrypted Backups"
                    description="Attempts scheduled Drive uploads when new local changes exist."
                    value={overview.preferences.autoBackupEnabled}
                    disabled={busyAction !== null}
                    onValueChange={(enabled) =>
                      handleScheduleChange({
                        autoBackupEnabled: enabled,
                        cadence: overview.preferences.cadence,
                        wifiOnly: overview.preferences.wifiOnly,
                      })
                    }
                    testID="backup-auto-switch"
                  />

                  <SegmentedControl
                    options={CADENCE_OPTIONS}
                    value={overview.preferences.cadence}
                    disabled={busyAction !== null}
                    onChange={(cadence) =>
                      handleScheduleChange({
                        autoBackupEnabled: overview.preferences.autoBackupEnabled,
                        cadence,
                        wifiOnly: overview.preferences.wifiOnly,
                      })
                    }
                    testID="backup-cadence-control"
                  />

                  <AppSwitch
                    label="Wi-Fi Only"
                    description="Defer automatic uploads on metered cellular networks."
                    value={overview.preferences.wifiOnly}
                    disabled={busyAction !== null}
                    onValueChange={(wifiOnly) =>
                      handleScheduleChange({
                        autoBackupEnabled: overview.preferences.autoBackupEnabled,
                        cadence: overview.preferences.cadence,
                        wifiOnly,
                      })
                    }
                    testID="backup-wifi-switch"
                  />

                  {overview.preferences.lastAutoMessage ? (
                    <StateBanner
                      kind={overview.preferences.lastAutoOutcome === 'DEFERRED_OS' ? 'readonly' : 'info'}
                      title={`Last Schedule Status: ${overview.preferences.lastAutoOutcome}`}
                      description={overview.preferences.lastAutoMessage}
                      testID="backup-schedule-status-banner"
                    />
                  ) : null}

                  {overview.foregroundCatchUpRecommended ? (
                    <AppButton
                      title="Run Catch-Up Backup Check"
                      variant="secondary"
                      loading={busyAction === 'catchup'}
                      disabled={busyAction !== null || !overview.network.isConnected}
                      onPress={handleForegroundCatchUp}
                      testID="backup-catchup-btn"
                    />
                  ) : null}
                </View>
              </ListCard>
            </View>

            {/* 4. Backup History */}
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Backup History"
                subtitle="Local audit log of encrypted snapshot attempts"
              />
              {history.length === 0 ? (
                <EmptyState
                  icon="cloudUpload"
                  title="No Backup History Yet"
                  description="Run your first manual backup above once Google Drive and Recovery Credentials are configured."
                  testID="backup-history-empty"
                />
              ) : (
                <View style={{ gap: tokens.spacing.xs }} testID="backup-history-list">
                  {history.map((item) => (
                    <ListCard key={item.id} testID={`backup-history-item-${item.id}`}>
                      <View style={{ gap: tokens.spacing.xs }}>
                        <View style={styles.cardHeaderRow}>
                          <Text
                            numberOfLines={1}
                            style={[tokens.typography.labelMd, { color: tokens.colors.textPrimary, flex: 1 }]}
                          >
                            {item.triggerType} · {formatBytes(item.archiveSizeBytes)}
                          </Text>
                          <StatusPill label={item.status} tone={mapRunStatusTone(item.status)} />
                        </View>
                        <Text style={[tokens.typography.captionSm, { color: tokens.colors.textMuted }]}>
                          {formatUtcTimestamp(item.completedAtUtc ?? item.startedAtUtc)} · Schema v{item.schemaVersion}
                        </Text>
                        {item.errorSummary ? (
                          <Text style={[tokens.typography.captionSm, { color: tokens.colors.error }]}>
                            {redactText(item.errorSummary)}
                          </Text>
                        ) : null}
                      </View>
                    </ListCard>
                  ))}
                </View>
              )}

              {onOpenRecoveryDiagnostics ? (
                <SettingsRow
                  icon="info"
                  title="Recovery & Diagnostics"
                  subtitle="Inspect restore marker status and share redacted diagnostic report"
                  onPress={onOpenRecoveryDiagnostics}
                  testID="backup-open-diagnostics-row"
                />
              ) : null}
            </View>
          </View>
        ) : null}
      </PageSurface>

      <ConfirmationModal
        visible={showDisconnectConfirm}
        tone="warning"
        title="Disconnect Google Drive?"
        description="Removes your Google Drive OAuth tokens from secure device storage and pauses automatic backups. Existing encrypted backups in Drive appDataFolder remain intact."
        confirmLabel="Disconnect"
        loading={busyAction === 'oauth'}
        onConfirm={handleConfirmDisconnect}
        onCancel={() => setShowDisconnectConfirm(false)}
        testID="backup-disconnect-modal"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
