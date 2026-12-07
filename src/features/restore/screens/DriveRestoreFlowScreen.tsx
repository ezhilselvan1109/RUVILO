import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { redactText } from '@core/logging/Logger';
import type {
  RestoreExecutionResult,
  RestoreProgressUpdate,
  StagedVerifiedBackup,
} from '@features/restore/use-cases/ExecuteDriveRestoreUseCase';
import type { DriveBackupSummary, OAuthConnectionState } from '@infra/google-drive/GoogleDriveClient';
import { useFlagSecureScreen } from '@infra/security/FlagSecureService';
import {
  AppButton,
  AppIcon,
  AppInput,
  EmptyState,
  GradientHeader,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  StateBanner,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export interface DriveRestoreFlowScreenProps {
  entryPoint?: 'settings' | 'onboarding' | 'recovery';
  onBack: () => void;
  onRestoreCompleted: () => void;
}

type RestoreStep = 'SELECT_BACKUP' | 'UNLOCK' | 'CONFIRM_REPLACE' | 'APPLYING' | 'COMPLETED';
type RestoreCredentialType = 'PASSPHRASE' | 'RECOVERY_KEY';

const CREDENTIAL_TYPE_OPTIONS: ReadonlyArray<{
  label: string;
  value: RestoreCredentialType;
  testID: string;
}> = [
  { label: 'Passphrase', value: 'PASSPHRASE', testID: 'restore-type-passphrase' },
  { label: 'Recovery Key', value: 'RECOVERY_KEY', testID: 'restore-type-recovery-key' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUtcTimestamp(utc: string | null | undefined): string {
  if (!utc) return '—';
  const parsed = new Date(utc);
  if (Number.isNaN(parsed.getTime())) return utc;
  return parsed.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function DriveRestoreFlowScreen({
  entryPoint = 'settings',
  onBack,
  onRestoreCompleted,
}: DriveRestoreFlowScreenProps) {
  useFlagSecureScreen('drive_restore', true);
  const { tokens } = useAppTheme();

  const [step, setStep] = useState<RestoreStep>('SELECT_BACKUP');
  const [loadingList, setLoadingList] = useState(true);
  const [oauthState, setOauthState] = useState<OAuthConnectionState | null>(null);
  const [backups, setBackups] = useState<DriveBackupSummary[]>([]);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedBackup, setSelectedBackup] = useState<DriveBackupSummary | null>(null);
  const [credentialType, setCredentialType] = useState<RestoreCredentialType>('PASSPHRASE');
  const [credentialSecret, setCredentialSecret] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [stagedBackup, setStagedBackup] = useState<StagedVerifiedBackup | null>(null);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<RestoreProgressUpdate | null>(null);
  const [completedResult, setCompletedResult] = useState<RestoreExecutionResult | null>(null);

  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info' | 'offline';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  // Prevent accidental hardware Back press during active atomic DB swap
  useEffect(() => {
    if (step !== 'APPLYING') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [step]);

  const loadDriveBackups = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const container = getAppContainer();
      const details = await container.googleOAuth.getConnectionDetails();
      setOauthState(details);
      if (details.status !== 'CONNECTED') {
        setBackups([]);
        return;
      }
      const listed = await container.executeDriveRestore.listAvailableBackups();
      setBackups(listed);
    } catch (err) {
      setListError(redactText(err instanceof Error ? err.message : String(err)));
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadDriveBackups().catch(() => undefined);
  }, [loadDriveBackups]);

  const handleConnectDrive = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const details = await getAppContainer().googleOAuth.connectInteractive();
      setOauthState(details);
      if (details.status === 'CONNECTED') {
        await loadDriveBackups();
      } else {
        setToast({
          visible: true,
          tone: 'warning',
          title: 'Google Drive Sign-In Incomplete',
          message: details.needsReauthReason ?? 'Sign-in did not authorize appDataFolder access.',
        });
      }
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Sign-In Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStageAndVerify = async () => {
    if (busy || !selectedBackup) return;
    if (!credentialSecret.trim()) {
      setUnlockError(
        credentialType === 'PASSPHRASE'
          ? 'Enter your Recovery Passphrase.'
          : 'Enter your 64-character 256-bit Recovery Key.'
      );
      return;
    }

    setBusy(true);
    setUnlockError(null);
    setProgress({ phase: 'DOWNLOADING', message: 'Downloading encrypted archive from Google Drive...' });

    try {
      const staged = await getAppContainer().executeDriveRestore.stageAndVerifyBackup({
        driveFileId: selectedBackup.driveFileId,
        archiveName: selectedBackup.archiveName,
        credentialType,
        credentialSecret,
        onProgress: (p) => setProgress(p),
      });
      setStagedBackup(staged);
      setReplaceConfirmed(false);
      setCredentialSecret('');
      setStep('CONFIRM_REPLACE');
    } catch (err) {
      const safe = redactText(err instanceof Error ? err.message : String(err));
      setUnlockError(safe);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleCancelStaging = async () => {
    if (busy) return;
    if (stagedBackup) {
      await stagedBackup.cancelAndCleanup().catch(() => undefined);
      setStagedBackup(null);
    }
    setReplaceConfirmed(false);
    setStep('SELECT_BACKUP');
  };

  const handleApplyRestore = async () => {
    if (busy || !stagedBackup || !replaceConfirmed) return;
    setBusy(true);
    setStep('APPLYING');
    setProgress({ phase: 'SAFETY_BACKUP', message: 'Creating verified safety copy before swap...' });

    try {
      const result = await getAppContainer().executeDriveRestore.confirmAndApplyRestore(
        stagedBackup,
        (p) => setProgress(p)
      );
      setStagedBackup(null);
      setCompletedResult(result);
      setStep('COMPLETED');
    } catch (err) {
      const safe = redactText(err instanceof Error ? err.message : String(err));
      setToast({
        visible: true,
        tone: 'error',
        title: 'Restore Failed Safely',
        message: `${safe} Previous local data was preserved via safety rollback.`,
      });
      setStep('CONFIRM_REPLACE');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <View
      style={[styles.root, { backgroundColor: tokens.colors.background }]}
      testID="drive-restore-screen"
    >
      <GradientHeader
        title="Restore from Google Drive"
        subtitle={
          entryPoint === 'onboarding'
            ? 'Recover existing encrypted ledger to this device'
            : 'Atomic replacement with verified local safety copy'
        }
        onBack={step === 'APPLYING' ? undefined : onBack}
        rightSlot={<StatusPill label={step.replace('_', ' ')} tone="info" />}
      />

      <PageSurface scrollable keyboardAware overlapHeader surfaceTone="background" safeBottom>
        {toast.visible ? (
          <ToastBanner
            visible
            tone={toast.tone}
            title={toast.title}
            message={toast.message}
            onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
          />
        ) : null}

        {/* STEP 1: Select Backup */}
        {step === 'SELECT_BACKUP' ? (
          <View style={{ gap: tokens.spacing.md }}>
            {loadingList ? (
              <LoadingSkeleton variant="listRow" count={3} />
            ) : !oauthState || oauthState.status !== 'CONNECTED' ? (
              <ListCard testID="restore-connect-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <SectionHeader
                    title="Connect Google Drive"
                    subtitle="Sign in to view encrypted backups stored in appDataFolder"
                  />
                  {oauthState?.status === 'NEEDS_REAUTH' ? (
                    <StateBanner
                      kind="error"
                      title="Authorization Needed"
                      description={oauthState.needsReauthReason ?? 'Reconnect Google Drive to list backups.'}
                    />
                  ) : null}
                  <AppButton
                    title={
                      oauthState?.status === 'NEEDS_REAUTH'
                        ? 'Reconnect Google Drive'
                        : 'Connect Google Drive'
                    }
                    variant="primary"
                    loading={busy}
                    disabled={busy}
                    onPress={handleConnectDrive}
                    testID="restore-connect-drive-btn"
                  />
                </View>
              </ListCard>
            ) : listError ? (
              <View style={{ gap: tokens.spacing.sm }}>
                <StateBanner
                  kind="error"
                  title="Unable to List Drive Backups"
                  description={listError}
                  testID="restore-list-error-banner"
                />
                <AppButton
                  title="Retry Backup List"
                  variant="secondary"
                  onPress={() => loadDriveBackups()}
                  testID="restore-refresh-backups-btn"
                />
              </View>
            ) : backups.length === 0 ? (
              <View style={{ gap: tokens.spacing.sm }}>
                <EmptyState
                  icon="cloudUpload"
                  title="No Encrypted Drive Backups Found"
                  description="No .rvbak2 archives exist in this Google account's private appDataFolder yet."
                  testID="restore-empty-state"
                />
                <AppButton
                  title="Refresh List"
                  variant="secondary"
                  onPress={() => loadDriveBackups()}
                  testID="restore-refresh-backups-btn"
                />
              </View>
            ) : (
              <View style={{ gap: tokens.spacing.sm }} testID="restore-backup-list">
                <SectionHeader
                  title="Select Encrypted Backup Snapshot"
                  subtitle="Sorted newest-first · End-to-end verified before swap"
                />
                {backups.map((item, idx) => (
                  <ListCard
                    key={item.driveFileId}
                    onPress={() => {
                      setSelectedBackup(item);
                      setUnlockError(null);
                      setCredentialSecret('');
                      setStep('UNLOCK');
                    }}
                    testID={`restore-backup-item-${idx}`}
                  >
                    <View style={{ gap: tokens.spacing.xs }}>
                      <View style={styles.rowBetween}>
                        <Text
                          numberOfLines={1}
                          style={[tokens.typography.labelMd, { color: tokens.colors.textPrimary, flex: 1 }]}
                        >
                          {item.archiveName}
                        </Text>
                        <StatusPill label={`Schema v${item.schemaVersion}`} tone="info" />
                      </View>
                      <Text style={[tokens.typography.captionSm, { color: tokens.colors.textSecondary }]}>
                        {formatUtcTimestamp(item.createdAtUtc)} · {formatBytes(item.sizeBytes)}
                      </Text>
                    </View>
                  </ListCard>
                ))}
              </View>
            )}
          </View>
        ) : null}

        {/* STEP 2: Unlock Archive */}
        {step === 'UNLOCK' && selectedBackup ? (
          <View style={{ gap: tokens.spacing.md }} testID="restore-unlock-step">
            <ListCard variant="tinted">
              <View style={{ gap: tokens.spacing.xs }}>
                <KeyValueRow label="Selected Archive" value={selectedBackup.archiveName} />
                <KeyValueRow label="Created" value={formatUtcTimestamp(selectedBackup.createdAtUtc)} />
                <KeyValueRow
                  label="Archive Size"
                  value={formatBytes(selectedBackup.sizeBytes)}
                  showDivider={false}
                />
              </View>
            </ListCard>

            <ListCard>
              <View style={{ gap: tokens.spacing.mdCompact }}>
                <SectionHeader
                  title="Decrypt & Verify Archive"
                  subtitle="Local device database will NOT be modified during verification"
                />

                <SegmentedControl
                  options={CREDENTIAL_TYPE_OPTIONS}
                  value={credentialType}
                  disabled={busy}
                  onChange={(next) => {
                    setCredentialType(next);
                    setUnlockError(null);
                  }}
                  testID="restore-credential-type-control"
                />

                <AppInput
                  label={credentialType === 'PASSPHRASE' ? 'Recovery Passphrase' : '256-bit Recovery Key'}
                  required
                  secureTextEntry={credentialType === 'PASSPHRASE'}
                  value={credentialSecret}
                  onChangeText={setCredentialSecret}
                  placeholder={
                    credentialType === 'PASSPHRASE'
                      ? 'Enter your Recovery Passphrase'
                      : 'XXXX-XXXX-XXXX-...'
                  }
                  error={unlockError ?? undefined}
                  testID="restore-secret-input"
                />

                {progress ? (
                  <StateBanner
                    kind="info"
                    title={progress.phase}
                    description={progress.message}
                    testID="restore-stage-progress-banner"
                  />
                ) : null}

                <AppButton
                  title={busy ? 'Verifying Archive...' : 'Download, Decrypt & Verify'}
                  variant="primary"
                  loading={busy}
                  disabled={busy}
                  onPress={handleStageAndVerify}
                  testID="restore-verify-stage-btn"
                />

                <AppButton
                  title="Choose Another Backup"
                  variant="secondary"
                  disabled={busy}
                  onPress={() => setStep('SELECT_BACKUP')}
                  testID="restore-back-to-list-btn"
                />
              </View>
            </ListCard>
          </View>
        ) : null}

        {/* STEP 3: Confirm Replace + OD-008 Conflict Warning */}
        {step === 'CONFIRM_REPLACE' && stagedBackup ? (
          <View style={{ gap: tokens.spacing.md }} testID="restore-confirm-step">
            <StateBanner
              kind="success"
              title="Archive Verified & Decrypted in Staging"
              description="SHA-256 checksums, GCM authentication tag, and SQLCipher snapshot passed integrity verification."
              testID="restore-verified-banner"
            />

            {stagedBackup.backupIsOlderThanLocal ? (
              <StateBanner
                kind="error"
                title="Local Data Is Newer Than This Backup (OD-008)"
                description={`Local mutation (${formatUtcTimestamp(stagedBackup.localLatestMutationUtc)}) is newer than this backup (${formatUtcTimestamp(stagedBackup.backupTimestampUtc)}). Replacing local data will overwrite newer local entries.`}
                testID="restore-newer-local-warning"
              />
            ) : null}

            <ListCard testID="restore-manifest-card">
              <View style={{ gap: tokens.spacing.xs }}>
                <SectionHeader title="Verified Snapshot Contents" />
                <KeyValueRow label="Archive" value={stagedBackup.archiveName} />
                <KeyValueRow label="Backup Time" value={formatUtcTimestamp(stagedBackup.backupTimestampUtc)} />
                <KeyValueRow label="Backup Schema" value={`v${stagedBackup.manifest.schemaVersion}`} />
                <KeyValueRow label="Owners / Businesses" value={`${stagedBackup.manifest.recordCounts.owners} / ${stagedBackup.manifest.recordCounts.businesses}`} />
                <KeyValueRow
                  label="Income / Expenses / Employees"
                  value={`${stagedBackup.manifest.recordCounts.incomeTransactions} / ${stagedBackup.manifest.recordCounts.expenseTransactions} / ${stagedBackup.manifest.recordCounts.employees}`}
                />
                <KeyValueRow
                  label="Attachments"
                  value={`${stagedBackup.manifest.recordCounts.attachments}`}
                  showDivider={false}
                />
              </View>
            </ListCard>

            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: replaceConfirmed }}
              onPress={() => setReplaceConfirmed((v) => !v)}
              style={[
                styles.checkboxRow,
                {
                  borderColor: tokens.colors.border,
                  borderRadius: tokens.radius.medium,
                  padding: tokens.spacing.sm,
                  backgroundColor: tokens.colors.surfaceAlt,
                },
              ]}
              testID="restore-confirm-replace-checkbox"
            >
              <View
                style={[
                  styles.checkboxBox,
                  {
                    borderColor: replaceConfirmed ? tokens.colors.primary : tokens.colors.border,
                    backgroundColor: replaceConfirmed ? tokens.colors.primary : 'transparent',
                  },
                ]}
              >
                {replaceConfirmed ? (
                  <AppIcon name="check" size={14} color={tokens.colors.primaryText} />
                ) : null}
              </View>
              <Text style={[tokens.typography.bodySmall, { color: tokens.colors.textPrimary, flex: 1 }]}>
                Replace all current local data on this device with this verified backup (a verified safety copy protects against interruption).
              </Text>
            </Pressable>

            <AppButton
              title="Apply Restore Now"
              variant="destructive"
              disabled={!replaceConfirmed || busy}
              onPress={handleApplyRestore}
              testID="restore-apply-btn"
            />
            <AppButton
              title="Cancel & Discard Staging"
              variant="secondary"
              disabled={busy}
              onPress={handleCancelStaging}
              testID="restore-cancel-stage-btn"
            />
          </View>
        ) : null}

        {/* STEP 4: Applying Atomic Swap */}
        {step === 'APPLYING' ? (
          <View style={{ gap: tokens.spacing.md }} testID="restore-applying-step">
            <StateBanner
              kind="readonly"
              title="Atomic Restore In Progress — Do Not Close App"
              description="Creating safety backup, swapping database files, checking migrations, and verifying integrity."
            />
            <LoadingSkeleton variant="detail" count={2} />
            {progress ? (
              <ListCard variant="tinted">
                <View style={{ gap: tokens.spacing.xs }}>
                  <Text style={[tokens.typography.h3, { color: tokens.colors.textPrimary }]}>
                    {progress.phase}
                  </Text>
                  <Text style={[tokens.typography.bodySmall, { color: tokens.colors.textSecondary }]}>
                    {progress.message}
                  </Text>
                </View>
              </ListCard>
            ) : null}
          </View>
        ) : null}

        {/* STEP 5: Completed */}
        {step === 'COMPLETED' && completedResult ? (
          <View style={{ gap: tokens.spacing.md }} testID="restore-completed-step">
            <StateBanner
              kind="success"
              title="Restore Completed & Verified"
              description={`Restored ${completedResult.restoredOwnerCount} owner(s) cleanly and verified SQLite schema v${completedResult.finalSchemaVersion}.`}
            />
            <AppButton
              title="Continue to RUVILO Workspace"
              variant="primary"
              onPress={onRestoreCompleted}
              testID="restore-done-btn"
            />
          </View>
        ) : null}
      </PageSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    borderWidth: 1,
    gap: 12,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
