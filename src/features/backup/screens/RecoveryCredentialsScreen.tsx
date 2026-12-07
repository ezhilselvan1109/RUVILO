import { useCallback, useEffect, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { redactText } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import { RECOVERY_PASSPHRASE_MIN_LENGTH } from '@features/backup/domain/backupManifestPolicy';
import type { RecoveryVaultStatus } from '@features/backup/services/BackupCredentialVaultService';
import { useFlagSecureScreen } from '@infra/security/FlagSecureService';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppSwitch,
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

export interface RecoveryCredentialsScreenProps {
  onBack: () => void;
  onCompleted?: () => void;
}

type RecoveryKeyRotateAction = 'KEEP_EXISTING' | 'GENERATE_NEW' | 'REMOVE';

const ROTATE_KEY_OPTIONS: ReadonlyArray<{
  label: string;
  value: RecoveryKeyRotateAction;
  testID: string;
}> = [
  { label: 'Keep Key', value: 'KEEP_EXISTING', testID: 'recovery-rotate-keep' },
  { label: 'New Key', value: 'GENERATE_NEW', testID: 'recovery-rotate-new' },
  { label: 'Remove Key', value: 'REMOVE', testID: 'recovery-rotate-remove' },
];

export function RecoveryCredentialsScreen({
  onBack,
  onCompleted,
}: RecoveryCredentialsScreenProps) {
  useFlagSecureScreen('recovery_credentials', true);
  const { tokens } = useAppTheme();
  const isLocked = useSessionStore((s) => s.isLocked);

  const [loading, setLoading] = useState(true);
  const [vaultStatus, setVaultStatus] = useState<RecoveryVaultStatus | null>(null);
  const [busy, setBusy] = useState(false);

  // Initial configure form
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [enableRecoveryKey, setEnableRecoveryKey] = useState(true);
  const [lossAcknowledged, setLossAcknowledged] = useState(false);

  // Rotate / Reveal form
  const [currentPassphrase, setCurrentPassphrase] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmNewPassphrase, setConfirmNewPassphrase] = useState('');
  const [rotateKeyAction, setRotateKeyAction] = useState<RecoveryKeyRotateAction>('KEEP_EXISTING');
  const [revealVerifyPassphrase, setRevealVerifyPassphrase] = useState('');

  const [generatedKeyDisplay, setGeneratedKeyDisplay] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  const loadVaultStatus = useCallback(async () => {
    if (isLocked) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const nextStatus = await getAppContainer().configureRecoveryCredentials.getStatus();
      setVaultStatus(nextStatus);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Recovery Vault',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setLoading(false);
    }
  }, [isLocked]);

  useEffect(() => {
    loadVaultStatus().catch(() => undefined);
  }, [loadVaultStatus]);

  const handleSaveInitial = async () => {
    if (isLocked || busy) return;
    if (passphrase.trim().length < RECOVERY_PASSPHRASE_MIN_LENGTH) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Passphrase Too Short',
        message: `Use at least ${RECOVERY_PASSPHRASE_MIN_LENGTH} characters for your Recovery Passphrase.`,
      });
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Passphrases Do Not Match',
        message: 'Confirm passphrase must exactly match the Recovery Passphrase.',
      });
      return;
    }
    if (!lossAcknowledged) {
      setToast({
        visible: true,
        tone: 'warning',
        title: 'Confirmation Required',
        message: 'Acknowledge the zero-escrow recovery warning before saving credentials.',
      });
      return;
    }

    setBusy(true);
    try {
      const result = await getAppContainer().configureRecoveryCredentials.configureInitial({
        passphrase,
        enableRecoveryKey,
      });
      setVaultStatus({
        configured: result.configured,
        hasRecoveryKey: result.hasRecoveryKey,
        updatedAtUtc: result.updatedAtUtc,
      });
      setGeneratedKeyDisplay(result.generatedRecoveryKeyDisplay);
      setPassphrase('');
      setConfirmPassphrase('');
      setToast({
        visible: true,
        tone: 'success',
        title: 'Recovery Credentials Saved',
        message: result.generatedRecoveryKeyDisplay
          ? 'Write down or print your 256-bit Recovery Key now.'
          : 'Your encrypted backups will use this passphrase.',
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Save Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRotateCredentials = async () => {
    if (isLocked || busy) return;
    if (newPassphrase.trim().length < RECOVERY_PASSPHRASE_MIN_LENGTH) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'New Passphrase Too Short',
        message: `New passphrase must be at least ${RECOVERY_PASSPHRASE_MIN_LENGTH} characters.`,
      });
      return;
    }
    if (newPassphrase !== confirmNewPassphrase) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'New Passphrases Do Not Match',
        message: 'Confirm your new Recovery Passphrase identically.',
      });
      return;
    }
    if (!lossAcknowledged) {
      setToast({
        visible: true,
        tone: 'warning',
        title: 'Confirmation Required',
        message: 'Acknowledge that future backups require the new credentials.',
      });
      return;
    }

    setBusy(true);
    try {
      const result = await getAppContainer().configureRecoveryCredentials.rotateCredentials({
        currentPassphrase,
        newPassphrase,
        recoveryKeyAction: rotateKeyAction,
      });
      setVaultStatus({
        configured: result.configured,
        hasRecoveryKey: result.hasRecoveryKey,
        updatedAtUtc: result.updatedAtUtc,
      });
      if (result.generatedRecoveryKeyDisplay) {
        setGeneratedKeyDisplay(result.generatedRecoveryKeyDisplay);
      }
      setCurrentPassphrase('');
      setNewPassphrase('');
      setConfirmNewPassphrase('');
      setToast({
        visible: true,
        tone: 'success',
        title: 'Recovery Credentials Rotated',
        message: 'Upcoming backups will be encrypted using your updated credentials.',
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Credential Rotation Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRevealRecoveryKey = async () => {
    if (isLocked || busy) return;
    if (!revealVerifyPassphrase.trim()) {
      setToast({
        visible: true,
        tone: 'warning',
        title: 'Passphrase Required',
        message: 'Enter your current Recovery Passphrase to reveal your 256-bit key.',
      });
      return;
    }
    setBusy(true);
    try {
      const revealed = await getAppContainer().configureRecoveryCredentials.revealRecoveryKeyWithPassphrase(
        revealVerifyPassphrase
      );
      setRevealVerifyPassphrase('');
      if (!revealed) {
        setToast({
          visible: true,
          tone: 'info',
          title: 'No Recovery Key Stored',
          message: 'A 256-bit Recovery Key is not currently active.',
        });
        return;
      }
      setGeneratedKeyDisplay(revealed);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Verification Failed',
        message: redactText(err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleShareKeyOffline = async () => {
    if (!generatedKeyDisplay) return;
    await Share.share({
      title: 'RUVILO 256-bit Recovery Key (Store Offline)',
      message: `RUVILO Portable Recovery Key (keep offline & private):\n${generatedKeyDisplay}`,
    }).catch(() => undefined);
  };

  return (
    <View
      style={[styles.root, { backgroundColor: tokens.colors.background }]}
      testID="recovery-credentials-screen"
    >
      <GradientHeader
        title="Recovery Credentials"
        subtitle="Zero-knowledge passphrase & 256-bit key (FLAG_SECURE)"
        onBack={onBack}
        rightSlot={
          <StatusPill
            label={vaultStatus?.configured ? 'Configured' : 'Setup'}
            tone={vaultStatus?.configured ? 'success' : 'warning'}
          />
        }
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

        {isLocked ? (
          <StateBanner
            kind="readonly"
            title="Workspace Locked"
            description="Unlock App Lock before viewing or updating Recovery Credentials."
            testID="recovery-locked-banner"
          />
        ) : loading && !vaultStatus ? (
          <LoadingSkeleton variant="detail" count={3} />
        ) : (
          <View style={{ gap: tokens.spacing.lg }}>
            <StateBanner
              kind="error"
              title="No Escrow — Unrecoverable Loss Warning"
              description="RUVILO never uploads your Recovery Passphrase or Recovery Key to Google or any server. If you lose both, your encrypted Drive backups CANNOT be recovered."
              testID="recovery-unrecoverable-warning"
            />

            {generatedKeyDisplay ? (
              <ListCard variant="tinted" testID="recovery-generated-key-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <SectionHeader
                    title="Your 256-bit Portable Recovery Key"
                    subtitle="Store offline in a password manager or printed safe place"
                  />
                  <Text
                    selectable
                    style={[
                      tokens.typography.headingMd,
                      {
                        color: tokens.colors.textPrimary,
                        letterSpacing: 1,
                      },
                    ]}
                    testID="recovery-generated-key-text"
                  >
                    {generatedKeyDisplay}
                  </Text>
                  <View style={styles.buttonRow}>
                    <AppButton
                      title="Export / Print Key"
                      variant="secondary"
                      onPress={handleShareKeyOffline}
                      testID="recovery-share-key-btn"
                    />
                    <AppButton
                      title="I Have Saved My Key"
                      variant="primary"
                      onPress={() => {
                        setGeneratedKeyDisplay(null);
                        onCompleted?.();
                      }}
                      testID="recovery-confirm-saved-btn"
                    />
                  </View>
                </View>
              </ListCard>
            ) : null}

            {!vaultStatus?.configured ? (
              <ListCard testID="recovery-initial-setup-card">
                <View style={{ gap: tokens.spacing.mdCompact }}>
                  <SectionHeader
                    title="Set Up Backup Passphrase"
                    subtitle={`Minimum ${RECOVERY_PASSPHRASE_MIN_LENGTH} characters (PBKDF2 600,000 iterations)`}
                  />
                  <AppInput
                    label="Recovery Passphrase"
                    required
                    secureTextEntry
                    value={passphrase}
                    onChangeText={setPassphrase}
                    placeholder="Enter strong passphrase (min 8 chars)"
                    testID="recovery-passphrase-input"
                  />
                  <AppInput
                    label="Confirm Passphrase"
                    required
                    secureTextEntry
                    value={confirmPassphrase}
                    onChangeText={setConfirmPassphrase}
                    placeholder="Re-enter passphrase"
                    testID="recovery-confirm-passphrase-input"
                  />
                  <AppSwitch
                    label="Enable 256-bit Portable Recovery Key"
                    description="Creates a 64-character backup unlock key alongside your passphrase."
                    value={enableRecoveryKey}
                    onValueChange={setEnableRecoveryKey}
                    testID="recovery-enable-key-switch"
                  />
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: lossAcknowledged }}
                    onPress={() => setLossAcknowledged((v) => !v)}
                    style={[
                      styles.checkboxRow,
                      {
                        borderColor: tokens.colors.border,
                        borderRadius: tokens.radius.medium,
                        padding: tokens.spacing.sm,
                        backgroundColor: tokens.colors.surfaceAlt,
                      },
                    ]}
                    testID="recovery-loss-ack-checkbox"
                  >
                    <View
                      style={[
                        styles.checkboxBox,
                        {
                          borderColor: lossAcknowledged ? tokens.colors.primary : tokens.colors.border,
                          backgroundColor: lossAcknowledged ? tokens.colors.primary : 'transparent',
                        },
                      ]}
                    >
                      {lossAcknowledged ? (
                        <AppIcon name="check" size={14} color={tokens.colors.primaryText} />
                      ) : null}
                    </View>
                    <Text style={[tokens.typography.bodySmall, { color: tokens.colors.textPrimary, flex: 1 }]}>
                      I understand RUVILO cannot reset or recover lost passphrases or recovery keys.
                    </Text>
                  </Pressable>
                  <AppButton
                    title={busy ? 'Saving...' : 'Save Recovery Credentials'}
                    variant="primary"
                    loading={busy}
                    disabled={busy}
                    onPress={handleSaveInitial}
                    testID="recovery-save-btn"
                  />
                </View>
              </ListCard>
            ) : (
              <>
                <ListCard testID="recovery-status-card">
                  <View style={{ gap: tokens.spacing.sm }}>
                    <KeyValueRow label="Vault Status" value="Configured (Hardware Keystore)" />
                    <KeyValueRow
                      label="256-bit Recovery Key"
                      value={vaultStatus.hasRecoveryKey ? 'Enabled' : 'Disabled'}
                    />
                    <KeyValueRow
                      label="Last Updated"
                      value={vaultStatus.updatedAtUtc ?? '—'}
                      showDivider={false}
                    />
                  </View>
                </ListCard>

                {vaultStatus.hasRecoveryKey ? (
                  <ListCard testID="recovery-reveal-card">
                    <View style={{ gap: tokens.spacing.sm }}>
                      <SectionHeader
                        title="Reveal Current Recovery Key"
                        subtitle="Verify your current passphrase to display the key on screen"
                      />
                      <AppInput
                        label="Current Recovery Passphrase"
                        secureTextEntry
                        value={revealVerifyPassphrase}
                        onChangeText={setRevealVerifyPassphrase}
                        placeholder="Enter current passphrase"
                        testID="recovery-reveal-passphrase-input"
                      />
                      <AppButton
                        title="Reveal Recovery Key"
                        variant="secondary"
                        loading={busy}
                        disabled={busy}
                        onPress={handleRevealRecoveryKey}
                        testID="recovery-reveal-btn"
                      />
                    </View>
                  </ListCard>
                ) : null}

                <ListCard testID="recovery-rotate-card">
                  <View style={{ gap: tokens.spacing.mdCompact }}>
                    <SectionHeader
                      title="Rotate Recovery Credentials"
                      subtitle="Affects new backups cleanly without breaking older encrypted archives"
                    />
                    <AppInput
                      label="Current Recovery Passphrase"
                      required
                      secureTextEntry
                      value={currentPassphrase}
                      onChangeText={setCurrentPassphrase}
                      placeholder="Current passphrase"
                      testID="recovery-current-passphrase-input"
                    />
                    <AppInput
                      label="New Recovery Passphrase"
                      required
                      secureTextEntry
                      value={newPassphrase}
                      onChangeText={setNewPassphrase}
                      placeholder="At least 8 characters"
                      testID="recovery-new-passphrase-input"
                    />
                    <AppInput
                      label="Confirm New Passphrase"
                      required
                      secureTextEntry
                      value={confirmNewPassphrase}
                      onChangeText={setConfirmNewPassphrase}
                      placeholder="Re-enter new passphrase"
                      testID="recovery-confirm-new-passphrase-input"
                    />
                    <SegmentedControl
                      options={ROTATE_KEY_OPTIONS}
                      value={rotateKeyAction}
                      onChange={setRotateKeyAction}
                      testID="recovery-rotate-key-control"
                    />
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: lossAcknowledged }}
                      onPress={() => setLossAcknowledged((v) => !v)}
                      style={[
                        styles.checkboxRow,
                        {
                          borderColor: tokens.colors.border,
                          borderRadius: tokens.radius.medium,
                          padding: tokens.spacing.sm,
                          backgroundColor: tokens.colors.surfaceAlt,
                        },
                      ]}
                      testID="recovery-rotate-ack-checkbox"
                    >
                      <View
                        style={[
                          styles.checkboxBox,
                          {
                            borderColor: lossAcknowledged ? tokens.colors.primary : tokens.colors.border,
                            backgroundColor: lossAcknowledged ? tokens.colors.primary : 'transparent',
                          },
                        ]}
                      >
                        {lossAcknowledged ? (
                          <AppIcon name="check" size={14} color={tokens.colors.primaryText} />
                        ) : null}
                      </View>
                      <Text style={[tokens.typography.bodySmall, { color: tokens.colors.textPrimary, flex: 1 }]}>
                        I understand upcoming backups require these rotated credentials and lost keys cannot be recovered.
                      </Text>
                    </Pressable>
                    <AppButton
                      title={busy ? 'Updating...' : 'Rotate Recovery Credentials'}
                      variant="primary"
                      loading={busy}
                      disabled={busy}
                      onPress={handleRotateCredentials}
                      testID="recovery-rotate-btn"
                    />
                  </View>
                </ListCard>
              </>
            )}
          </View>
        )}
      </PageSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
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
