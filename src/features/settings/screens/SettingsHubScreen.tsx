import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import {
  runProductionCryptoVerification,
  type CryptoSelfTestSummary,
} from '@infra/crypto/NativeCryptoSelfTest';
import { syncFlagSecurePreference } from '@infra/security/FlagSecureService';
import {
  AppButton,
  AppInput,
  AppSwitch,
  BottomSheetModal,
  ConfirmationModal,
  KeyValueRow,
  ListCard,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  SelectDropdown,
  SettingsRow,
  StateBanner,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';
import type { ThemeMode } from '@theme/tokens';

interface CategoryItem {
  readonly id: string;
  readonly name: string;
  readonly systemCode: string | null;
  readonly isSystemDefault: boolean;
  readonly status: 'ACTIVE' | 'INACTIVE';
}

const TIMEOUT_OPTIONS = [
  { label: 'Immediate (on background)', value: '0', badge: 'Strict' },
  { label: 'After 30 seconds', value: '30' },
  { label: 'After 1 minute', value: '60' },
  { label: 'After 5 minutes', value: '300' },
];

export function SettingsHubScreen({
  onOpenOwnerSwitcher,
  onOpenBusinessSwitcher,
  onEditActiveOwner,
  onEditActiveBusiness,
  onOpenBackupHub,
  onWorkspaceReset,
}: {
  onOpenOwnerSwitcher: () => void;
  onOpenBusinessSwitcher: () => void;
  onEditActiveOwner: () => void;
  onEditActiveBusiness: (businessId: string) => void;
  onOpenBackupHub?: () => void;
  onWorkspaceReset: () => void;
}) {
  const { mode, tokens, setThemeMode } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeOwnerName = useSessionStore((s) => s.activeOwnerName);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);
  const schemaVersion = useSessionStore((s) => s.dbSchemaVersion);
  const sqlCipherVersion = useSessionStore((s) => s.sqlCipherVersion);
  const setLocked = useSessionStore((s) => s.setLocked);

  const [ownerCount, setOwnerCount] = useState(0);
  const [businessCount, setBusinessCount] = useState(0);
  const [cryptoBusy, setCryptoBusy] = useState(false);
  const [cryptoReport, setCryptoReport] = useState<CryptoSelfTestSummary | null>(null);
  const healthRequestIdRef = useRef(0);

  const [pinEnabled, setPinEnabled] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [autoLockSeconds, setAutoLockSeconds] = useState('0');
  const [flagSecure, setFlagSecure] = useState(true);
  const [driveStatusLabel, setDriveStatusLabel] = useState<'Connected' | 'Needs Reauth' | 'Not Connected'>('Not Connected');
  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  // PIN modal state
  const [pinSheetMode, setPinSheetMode] = useState<'setup' | 'change' | 'disable' | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);

  // Category manager state
  const [showCategorySheet, setShowCategorySheet] = useState(false);
  const [categoryKind, setCategoryKind] = useState<'INCOME' | 'EXPENSE'>('EXPENSE');
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [catError, setCatError] = useState<string | null>(null);
  const [catBusy, setCatBusy] = useState(false);

  // Reset confirmation
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const loadSettingsState = useCallback(async () => {
    if (isLocked) return;
    const { securityUseCases } = getAppContainer();
    const [hasPin, prefs, bioCap] = await Promise.all([
      securityUseCases.isAppLockEnabled(),
      securityUseCases.loadPreferences(),
      securityUseCases.getBiometricCapability(),
    ]);
    setPinEnabled(hasPin);
    setBiometricEnabled(prefs.security.biometricEnabled);
    setBiometricAvailable(bioCap.available);
    setAutoLockSeconds(String(prefs.security.autoLockSeconds));
    setFlagSecure(prefs.security.flagSecureEnabled);
    await syncFlagSecurePreference(prefs.security.flagSecureEnabled);
    const oauthPort = (getAppContainer() as { googleOAuth?: { getConnectionStatus?: () => Promise<string> } }).googleOAuth;
    if (oauthPort?.getConnectionStatus) {
      const status = await oauthPort.getConnectionStatus().catch(() => 'DISCONNECTED');
      setDriveStatusLabel(
        status === 'CONNECTED'
          ? 'Connected'
          : status === 'NEEDS_REAUTH'
            ? 'Needs Reauth'
            : 'Not Connected'
      );
    }
  }, [isLocked]);

  useEffect(() => {
    loadSettingsState().catch(() => undefined);
  }, [loadSettingsState]);

  const loadWorkspaceHealth = useCallback(async () => {
    const requestId = ++healthRequestIdRef.current;
    if (isLocked) {
      setOwnerCount(0);
      setBusinessCount(0);
      return;
    }

    const container = getAppContainer();
    const owners = await container.ownerUseCases.listOwnersWithCounts();
    if (healthRequestIdRef.current !== requestId || useSessionStore.getState().isLocked) {
      return;
    }
    setOwnerCount(owners.length);

    if (activeOwnerId) {
      const businesses = await container.businessUseCases.listBusinesses(false);
      if (healthRequestIdRef.current !== requestId || useSessionStore.getState().isLocked) {
        return;
      }
      setBusinessCount(businesses.length);
    } else {
      setBusinessCount(0);
    }
  }, [activeOwnerId, isLocked]);

  useEffect(() => {
    loadWorkspaceHealth().catch(() => undefined);
    return () => {
      healthRequestIdRef.current += 1;
    };
  }, [loadWorkspaceHealth, activeBusinessId]);

  const handleVerifyNativeCrypto = async () => {
    if (cryptoBusy) return;
    setCryptoBusy(true);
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
      setCryptoBusy(false);
    }
  };

  const loadCategories = useCallback(
    async (kind: 'INCOME' | 'EXPENSE') => {
      if (!activeBusinessId) {
        setCategories([]);
        return;
      }
      const list = await getAppContainer().securityUseCases.listBusinessCategories(kind, true);
      setCategories(list);
    },
    [activeBusinessId]
  );

  const handleOpenCategories = async (kind: 'INCOME' | 'EXPENSE') => {
    setCategoryKind(kind);
    setNewCatName('');
    setCatError(null);
    setShowCategorySheet(true);
    await loadCategories(kind);
  };

  const handleSubmitPinSheet = async () => {
    if (pinBusy || !pinSheetMode) return;
    setPinError(null);
    setPinBusy(true);
    try {
      const sec = getAppContainer().securityUseCases;
      if (pinSheetMode === 'disable') {
        await sec.disableAppLock(currentPin);
        setToast({
          visible: true,
          tone: 'success',
          title: 'App Lock Disabled',
          message: 'PIN & biometric lock cleared from device secure storage.',
        });
      } else {
        if (newPin.trim() !== confirmPin.trim()) {
          throw new Error('New PIN and confirmation PIN do not match.');
        }
        await sec.setupOrChangePin(newPin, pinSheetMode === 'change' ? currentPin : undefined);
        setToast({
          visible: true,
          tone: 'success',
          title: pinSheetMode === 'setup' ? 'App Lock PIN Set' : 'App Lock PIN Updated',
          message: 'Hashed via PBKDF2-HMAC-SHA256 in Android Keystore.',
        });
      }
      setPinSheetMode(null);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      await loadSettingsState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operation failed.';
      setPinError(msg);
      setToast({
        visible: true,
        tone: 'error',
        title: 'Security Action Failed',
        message: msg,
      });
    } finally {
      setPinBusy(false);
    }
  };

  const handleToggleBiometrics = async (next: boolean) => {
    try {
      const updated = await getAppContainer().securityUseCases.updateSecurityPreferences({
        biometricEnabled: next,
      });
      setBiometricEnabled(updated.biometricEnabled);
      setToast({
        visible: true,
        tone: 'success',
        title: next ? 'Biometric Unlock Enabled' : 'Biometric Unlock Disabled',
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'warning',
        title: 'Cannot Update Biometrics',
        message: err instanceof Error ? err.message : 'Enable App PIN first.',
      });
    }
  };

  const handleSelectTimeout = async (val: string) => {
    const secs = Number(val);
    const updated = await getAppContainer().securityUseCases.updateSecurityPreferences({
      autoLockSeconds: Number.isFinite(secs) ? secs : 0,
    });
    setAutoLockSeconds(String(updated.autoLockSeconds));
  };

  const handleToggleFlagSecure = async (next: boolean) => {
    const updated = await getAppContainer().securityUseCases.updateSecurityPreferences({
      flagSecureEnabled: next,
    });
    setFlagSecure(updated.flagSecureEnabled);
    await syncFlagSecurePreference(updated.flagSecureEnabled);
  };

  const handleToggleTheme = async (light: boolean) => {
    const nextMode: ThemeMode = light ? 'light' : 'dark';
    setThemeMode(nextMode);
    await getAppContainer().securityUseCases.saveThemeMode(nextMode);
  };

  const handleCreateCategory = async () => {
    if (catBusy || !newCatName.trim()) return;
    setCatError(null);
    setCatBusy(true);
    try {
      await getAppContainer().securityUseCases.createCustomCategory(categoryKind, newCatName.trim());
      setNewCatName('');
      await loadCategories(categoryKind);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not add category.';
      setCatError(msg);
      setToast({
        visible: true,
        tone: 'error',
        title: 'Category Error',
        message: msg,
      });
    } finally {
      setCatBusy(false);
    }
  };

  const handleToggleCategory = async (item: CategoryItem) => {
    if (catBusy) return;
    setCatError(null);
    setCatBusy(true);
    try {
      const nextStatus = item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await getAppContainer().securityUseCases.toggleCategoryStatus(categoryKind, item.id, nextStatus);
      await loadCategories(categoryKind);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cannot modify protected category.';
      setCatError(msg);
      setToast({
        visible: true,
        tone: 'warning',
        title: 'Protected Category',
        message: msg,
      });
    } finally {
      setCatBusy(false);
    }
  };

  const handleConfirmReset = async () => {
    if (resetBusy) return;
    setResetBusy(true);
    try {
      await getAppContainer().securityUseCases.resetLocalWorkspaceData();
      setShowResetConfirm(false);
      onWorkspaceReset();
    } catch (err) {
      setShowResetConfirm(false);
      setToast({
        visible: true,
        tone: 'error',
        title: 'Reset Failed',
        message: err instanceof Error ? err.message : 'Unable to clear local data.',
      });
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <PageSurface scrollable overlapHeader={false} surfaceTone="background" safeBottom={false}>
      {toast.visible ? (
        <ToastBanner
          visible
          tone={toast.tone}
          title={toast.title}
          message={toast.message}
          onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
        />
      ) : null}

      {/* Section 1: Owner & Business Management */}
      <View style={{ gap: tokens.spacing.sm }}>
        <SectionHeader
          title="Settings & Workspace"
          subtitle={`${activeOwnerName ?? 'None'} · ${activeBusinessName ? `${activeBusinessName} (${activeCurrency})` : 'No Active Business'}`}
        />

        <SettingsRow
          icon="user"
          title="Owner Profile"
          subtitle={activeOwnerName ? `Signed in locally as ${activeOwnerName}` : 'Update owner details'}
          onPress={onEditActiveOwner}
          testID="settings-edit-owner-row"
        />

        <SettingsRow
          icon="users"
          title="Switch Owner"
          subtitle="Switch isolated owner workspace on this phone"
          badgeText={`${ownerCount}`}
          badgeTone="neutral"
          onPress={onOpenOwnerSwitcher}
          testID="settings-switch-owner-row"
        />

        <SettingsRow
          icon="building"
          title="Business Management"
          subtitle={
            activeBusinessName
              ? `Active: ${activeBusinessName} (${activeCurrency})`
              : 'Select or create a business workspace'
          }
          badgeText={`${businessCount} Active`}
          badgeTone="info"
          onPress={onOpenBusinessSwitcher}
          testID="settings-switch-business-row"
        />

        {activeBusinessId ? (
          <SettingsRow
            icon="edit"
            title="Edit or Archive Business"
            subtitle="Update business details or archive history (OD-001)"
            badgeText="Active"
            badgeTone="success"
            onPress={() => onEditActiveBusiness(activeBusinessId)}
            testID="settings-edit-business-row"
          />
        ) : null}
      </View>

      {/* Business Categories */}
      {activeBusinessId ? (
        <View style={{ gap: tokens.spacing.sm }}>
          <SectionHeader
            title="Business Categories"
            subtitle={`Income and expense categories scoped to ${activeBusinessName ?? 'active business'}`}
          />
          <SettingsRow
            icon="wallet"
            title="Income Categories"
            subtitle="Manage custom and default income categories"
            onPress={() => {
              handleOpenCategories('INCOME').catch(() => undefined);
            }}
            testID="settings-income-categories-row"
          />
          <SettingsRow
            icon="sliders"
            title="Expense Categories"
            subtitle="Manage expense categories (Salary Payments protected)"
            onPress={() => {
              handleOpenCategories('EXPENSE').catch(() => undefined);
            }}
            testID="settings-expense-categories-row"
          />
        </View>
      ) : null}

      {/* Section 2: Appearance */}
      <View style={{ gap: tokens.spacing.sm }}>
        <SectionHeader
          title="Appearance"
          subtitle="Persists per device installation offline"
        />
        <ListCard padding="md">
          <View style={{ gap: tokens.spacing.sm }}>
            <View style={styles.rowBetween}>
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.body.fontSize,
                  fontWeight: '700',
                }}
              >
                Display Theme
              </Text>
              <StatusPill
                label={mode === 'light' ? 'Violet Light' : 'Dark Ledger'}
                tone={mode === 'light' ? 'info' : 'neutral'}
              />
            </View>
            <SegmentedControl<ThemeMode>
              testID="settings-theme-selector"
              value={mode}
              onChange={(nextMode) => {
                handleToggleTheme(nextMode === 'light').catch(() => undefined);
              }}
              options={[
                { label: 'Violet Light', value: 'light', testID: 'settings-theme-light' },
                { label: 'Dark Ledger', value: 'dark', testID: 'settings-theme-dark' },
              ]}
            />
          </View>
        </ListCard>
      </View>

      {/* Section 3: App Security & Privacy (OD-009) */}
      <View style={{ gap: tokens.spacing.sm }}>
        <SectionHeader
          title="Security & App Lock (OD-009)"
          subtitle="Local Android Keystore PIN, biometrics, and task-switcher privacy"
          rightSlot={
            <StatusPill
              label={pinEnabled ? 'PIN Active' : 'PIN Off'}
              tone={pinEnabled ? 'success' : 'neutral'}
            />
          }
        />

        <ListCard padding="md">
          <View style={{ gap: tokens.spacing.sm }}>
            {!pinEnabled ? (
              <AppButton
                title="Enable Optional App Lock PIN"
                variant="primary"
                onPress={() => {
                  setPinError(null);
                  setPinSheetMode('setup');
                }}
                testID="settings-enable-pin-btn"
              />
            ) : (
              <View style={{ gap: tokens.spacing.sm }}>
                <View style={styles.btnPair}>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Change PIN"
                      variant="secondary"
                      onPress={() => {
                        setPinError(null);
                        setPinSheetMode('change');
                      }}
                      testID="settings-change-pin-btn"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Disable Lock"
                      variant="outline"
                      onPress={() => {
                        setPinError(null);
                        setPinSheetMode('disable');
                      }}
                      testID="settings-disable-pin-btn"
                    />
                  </View>
                </View>
                <AppButton
                  title="Lock RUVILO Now"
                  variant="outline"
                  onPress={() => setLocked(true)}
                  testID="settings-lock-now-btn"
                />
              </View>
            )}

            <AppSwitch
              label="Biometric Unlock (Android)"
              description={
                biometricAvailable
                  ? 'Use fingerprint or biometrics with local PIN fallback.'
                  : 'Enroll fingerprint/biometrics in Android settings to activate.'
              }
              value={biometricEnabled}
              onValueChange={handleToggleBiometrics}
              testID="settings-biometric-switch"
            />

            <SelectDropdown
              label="Auto-Lock Timeout"
              value={autoLockSeconds}
              options={TIMEOUT_OPTIONS}
              onSelect={handleSelectTimeout}
              disabled={!pinEnabled}
              testID="settings-autolock-select"
            />

            <AppSwitch
              label="Screen Privacy Guard"
              description="Hide sensitive financial screens from Android task switcher previews."
              value={flagSecure}
              onValueChange={handleToggleFlagSecure}
              testID="settings-flag-secure-switch"
            />
          </View>
        </ListCard>
      </View>

      {/* Section 4: Data Security, Backup Boundary & Workspace Health */}
      <View style={{ gap: tokens.spacing.sm }}>
        <SectionHeader
          title="Offline Encrypted Workspace Health"
          subtitle="Mandatory SQLCipher local storage & backup readiness"
        />

        <SettingsRow
          icon="shield"
          title="Local Data Encryption"
          subtitle="SQLCipher AES encryption is always enabled on this device"
          badgeText="Always Active"
          badgeTone="success"
          testID="settings-sqlcipher-row"
        />

        <ListCard padding="md">
          <View style={{ gap: tokens.spacing.sm }}>
            <Text style={{ color: tokens.colors.textSecondary, fontSize: tokens.typography.captionSm.fontSize }}>
              {`Owners: ${ownerCount} · Active Businesses for Owner: ${businessCount}`}
            </Text>
            <KeyValueRow
              label="SQLCipher Engine"
              value={sqlCipherVersion ?? 'unknown'}
            />
            <KeyValueRow
              label="Database Schema"
              value={`v${schemaVersion ?? 0}`}
            />
            <KeyValueRow
              label="Crypto Provider"
              value={getAppContainer().backupCoordinator.getCryptoProviderName()}
              showDivider={false}
            />
            {cryptoReport ? (
              <StateBanner
                kind="success"
                title="Native Cryptography Verified"
                description={`Verified: PBKDF2 600k median ${cryptoReport.pbkdf2MedianMs} ms · RVBAK2 PASS`}
              />
            ) : null}
            <AppButton
              title={cryptoBusy ? 'Verifying...' : 'Verify Crypto'}
              variant="secondary"
              loading={cryptoBusy}
              onPress={handleVerifyNativeCrypto}
              testID="settings-verify-crypto-btn"
            />
          </View>
        </ListCard>

        <SettingsRow
          icon="cloudUpload"
          title="Google Drive Backup & Restore"
          subtitle="Manage encrypted RVBAK2 backups, Recovery Passphrase, automatic schedules, and atomic Drive restore."
          badgeText={driveStatusLabel}
          badgeTone={
            driveStatusLabel === 'Connected'
              ? 'success'
              : driveStatusLabel === 'Needs Reauth'
                ? 'danger'
                : 'neutral'
          }
          onPress={onOpenBackupHub}
          testID="settings-backup-hub-row"
        />
      </View>

      {/* Section 5: Danger Zone */}
      <View style={{ gap: tokens.spacing.sm }}>
        <SectionHeader
          title="Danger Zone"
          subtitle="Irreversible local device data reset"
        />
        <SettingsRow
          danger
          icon="trash"
          title="Reset All Local Data"
          subtitle="Permanently erase all local owners, businesses, transactions, settings, and App Lock credentials from this device."
          onPress={() => setShowResetConfirm(true)}
          testID="settings-reset-data-row"
        />
      </View>

      {/* Footer Workspace Status */}
      <ListCard padding="sm" variant="tinted">
        <View style={styles.rowBetween}>
          <Text
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.captionSm.fontSize,
              fontWeight: '700',
            }}
          >
            RUVILO · Offline First · Schema v{schemaVersion ?? 0}
          </Text>
          <StatusPill label="Offline Ready" tone="success" />
        </View>
      </ListCard>

      {/* App Lock PIN Modal */}
      <BottomSheetModal
        visible={pinSheetMode !== null}
        title={
          pinSheetMode === 'setup'
            ? 'Set App Lock PIN'
            : pinSheetMode === 'change'
              ? 'Change App Lock PIN'
              : 'Disable App Lock'
        }
        subtitle="Salted PBKDF2-HMAC-SHA256 stored strictly in Android Keystore"
        maxHeightRatio={0.85}
        onClose={() => {
          setPinSheetMode(null);
          setCurrentPin('');
          setNewPin('');
          setConfirmPin('');
          setPinError(null);
        }}
      >
        <View style={{ gap: tokens.spacing.sm }}>
          {pinError ? (
            <StateBanner kind="error" title="PIN Action Failed" description={pinError} />
          ) : null}
          {pinSheetMode === 'change' || pinSheetMode === 'disable' ? (
            <AppInput
              label="Current App PIN"
              value={currentPin}
              onChangeText={setCurrentPin}
              keyboardType="number-pad"
              maxLength={6}
              secureTextEntry
              required
              testID="settings-current-pin-input"
            />
          ) : null}
          {pinSheetMode === 'setup' || pinSheetMode === 'change' ? (
            <>
              <AppInput
                label="New 4–6 Digit PIN"
                value={newPin}
                onChangeText={setNewPin}
                keyboardType="number-pad"
                maxLength={6}
                secureTextEntry
                required
                testID="settings-new-pin-input"
              />
              <AppInput
                label="Confirm New PIN"
                value={confirmPin}
                onChangeText={setConfirmPin}
                keyboardType="number-pad"
                maxLength={6}
                secureTextEntry
                required
                testID="settings-confirm-pin-input"
              />
            </>
          ) : null}
          <AppButton
            title={pinSheetMode === 'disable' ? 'Verify & Disable App Lock' : 'Save Encrypted PIN'}
            variant={pinSheetMode === 'disable' ? 'destructive' : 'primary'}
            loading={pinBusy}
            onPress={handleSubmitPinSheet}
            testID="settings-submit-pin-btn"
          />
        </View>
      </BottomSheetModal>

      {/* Categories Sheet */}
      <BottomSheetModal
        visible={showCategorySheet}
        title={categoryKind === 'INCOME' ? 'Income Categories' : 'Expense Categories'}
        subtitle={activeBusinessName ? `Scoped to ${activeBusinessName}` : undefined}
        maxHeightRatio={0.85}
        onClose={() => setShowCategorySheet(false)}
      >
        <View style={{ gap: tokens.spacing.sm }}>
          {catError ? (
            <StateBanner kind="error" title="Category Notice" description={catError} />
          ) : null}
          <AppInput
            label={`New ${categoryKind === 'INCOME' ? 'Income' : 'Expense'} Category`}
            value={newCatName}
            onChangeText={setNewCatName}
            placeholder="e.g. Packaging Materials"
            testID="settings-new-category-input"
          />
          <AppButton
            title="+ Add Custom Category"
            variant="primary"
            loading={catBusy}
            disabled={!newCatName.trim()}
            onPress={handleCreateCategory}
            testID="settings-add-category-btn"
          />
        </View>

        <View style={{ gap: tokens.spacing.sm, marginTop: tokens.spacing.sm }}>
          {categories.map((cat) => {
            const isProtected = cat.systemCode === 'SALARY_PAYMENTS';
            return (
              <ListCard key={cat.id} padding="sm">
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.bodySmall.fontSize,
                        fontWeight: '600',
                      }}
                    >
                      {cat.name}
                    </Text>
                    <View style={styles.pillRow}>
                      <StatusPill
                        label={cat.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                        tone={cat.status === 'ACTIVE' ? 'success' : 'neutral'}
                      />
                      {isProtected ? <StatusPill label="System · Protected" tone="info" /> : null}
                    </View>
                  </View>
                  {!isProtected ? (
                    <AppButton
                      title={cat.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                      variant="outline"
                      size="md"
                      fullWidth={false}
                      disabled={catBusy}
                      onPress={() => handleToggleCategory(cat)}
                    />
                  ) : null}
                </View>
              </ListCard>
            );
          })}
        </View>
      </BottomSheetModal>

      <ConfirmationModal
        visible={showResetConfirm}
        tone="danger"
        title="Reset All Local RUVILO Data?"
        description="This deletes every owner profile, business workspace, seeded category, setting, and App Lock PIN from this phone."
        bulletWarnings={[
          'Local SQLite records will be erased permanently unless backed up.',
          'App Lock PIN & lockout timers will be cleared.',
        ]}
        requireCheckboxText="I understand this local reset cannot be undone."
        confirmLabel="Erase Everything"
        loading={resetBusy}
        onCancel={() => setShowResetConfirm(false)}
        onConfirm={handleConfirmReset}
        testID="settings-reset-confirm-modal"
      />
    </PageSurface>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  btnPair: { flexDirection: 'row', gap: 8 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
