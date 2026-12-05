import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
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
  ListCard,
  SelectDropdown,
  ToastBanner,
} from '@shared/components';
import { StatusPill } from '@shared/components/StatusPill';
import { useAppTheme } from '@theme/theme';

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
  onWorkspaceReset,
}: {
  onOpenOwnerSwitcher: () => void;
  onOpenBusinessSwitcher: () => void;
  onEditActiveOwner: () => void;
  onEditActiveBusiness: (businessId: string) => void;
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
  const [pinBusy, setPinBusy] = useState(false);

  // Category manager state
  const [showCategorySheet, setShowCategorySheet] = useState(false);
  const [categoryKind, setCategoryKind] = useState<'INCOME' | 'EXPENSE'>('EXPENSE');
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [newCatName, setNewCatName] = useState('');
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
    setShowCategorySheet(true);
    await loadCategories(kind);
  };

  const handleSubmitPinSheet = async () => {
    if (pinBusy || !pinSheetMode) return;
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
      setToast({
        visible: true,
        tone: 'error',
        title: 'Security Action Failed',
        message: err instanceof Error ? err.message : 'Operation failed.',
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
    const nextMode = light ? 'light' : 'dark';
    setThemeMode(nextMode);
    await getAppContainer().securityUseCases.saveThemeMode(nextMode);
  };

  const handleCreateCategory = async () => {
    if (catBusy || !newCatName.trim()) return;
    setCatBusy(true);
    try {
      await getAppContainer().securityUseCases.createCustomCategory(categoryKind, newCatName.trim());
      setNewCatName('');
      await loadCategories(categoryKind);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Category Error',
        message: err instanceof Error ? err.message : 'Could not add category.',
      });
    } finally {
      setCatBusy(false);
    }
  };

  const handleToggleCategory = async (item: CategoryItem) => {
    if (catBusy) return;
    setCatBusy(true);
    try {
      const nextStatus = item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await getAppContainer().securityUseCases.toggleCategoryStatus(categoryKind, item.id, nextStatus);
      await loadCategories(categoryKind);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'warning',
        title: 'Protected Category',
        message: err instanceof Error ? err.message : 'Cannot modify protected category.',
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
    <ScrollView contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md }}>
      <ToastBanner
        visible={toast.visible}
        tone={toast.tone}
        title={toast.title}
        message={toast.message}
        onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
      />

      {/* Workspace Profiles & Businesses */}
      <ListCard padding="md">
        <View style={{ gap: tokens.spacing.sm }}>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
            Owner & Business Management
          </Text>
          <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            Active: {activeOwnerName ?? 'None'} · {activeBusinessName ? `${activeBusinessName} (${activeCurrency})` : 'No Active Business'}
          </Text>
          <View style={styles.btnPair}>
            <View style={{ flex: 1 }}>
              <AppButton title="Switch Owner" variant="outline" onPress={onOpenOwnerSwitcher} />
            </View>
            <View style={{ flex: 1 }}>
              <AppButton title="Edit Owner" variant="secondary" onPress={onEditActiveOwner} />
            </View>
          </View>
          <View style={styles.btnPair}>
            <View style={{ flex: 1 }}>
              <AppButton title="Switch Business" variant="outline" onPress={onOpenBusinessSwitcher} />
            </View>
            {activeBusinessId ? (
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Edit / Archive Biz"
                  variant="secondary"
                  onPress={() => onEditActiveBusiness(activeBusinessId)}
                />
              </View>
            ) : null}
          </View>
        </View>
      </ListCard>

      {/* Security & App Lock (OD-009) */}
      <ListCard padding="md">
        <View style={{ gap: tokens.spacing.sm }}>
          <View style={styles.rowBetween}>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
              Security & App Lock (OD-009)
            </Text>
            <StatusPill
              label={pinEnabled ? 'PIN Active' : 'PIN Off'}
              tone={pinEnabled ? 'success' : 'neutral'}
            />
          </View>

          {!pinEnabled ? (
            <AppButton
              title="Enable Optional App Lock PIN"
              variant="primary"
              onPress={() => setPinSheetMode('setup')}
            />
          ) : (
            <View style={styles.btnPair}>
              <View style={{ flex: 1 }}>
                <AppButton title="Change PIN" variant="secondary" onPress={() => setPinSheetMode('change')} />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton title="Disable Lock" variant="outline" onPress={() => setPinSheetMode('disable')} />
              </View>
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
          />

          <SelectDropdown
            label="Auto-Lock Timeout"
            value={autoLockSeconds}
            options={TIMEOUT_OPTIONS}
            onSelect={handleSelectTimeout}
            disabled={!pinEnabled}
          />

          <AppSwitch
            label="Screen Privacy Guard"
            description="Hide sensitive financial screens from Android task switcher previews."
            value={flagSecure}
            onValueChange={handleToggleFlagSecure}
          />

          {pinEnabled ? (
            <AppButton title="Lock RUVILO Now" variant="outline" onPress={() => setLocked(true)} />
          ) : null}
        </View>
      </ListCard>

      {/* Appearance & Categories */}
      <ListCard padding="md">
        <View style={{ gap: tokens.spacing.sm }}>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
            Appearance & Business Categories
          </Text>
          <AppSwitch
            label={mode === 'light' ? 'Theme: Daylight Light' : 'Theme: Dark Ledger'}
            description="Persists per device installation offline."
            value={mode === 'light'}
            onValueChange={handleToggleTheme}
          />
          {activeBusinessId ? (
            <View style={styles.btnPair}>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Income Categories"
                  variant="outline"
                  onPress={() => handleOpenCategories('INCOME')}
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Expense Categories"
                  variant="outline"
                  onPress={() => handleOpenCategories('EXPENSE')}
                />
              </View>
            </View>
          ) : null}
        </View>
      </ListCard>

      {/* Offline Encrypted Workspace Health */}
      <ListCard padding="md">
        <View style={{ gap: tokens.spacing.sm }}>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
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
          <AppButton
            title={cryptoBusy ? 'Verifying...' : 'Verify Crypto'}
            variant="secondary"
            loading={cryptoBusy}
            onPress={handleVerifyNativeCrypto}
            testID="settings-verify-crypto-btn"
          />
        </View>
      </ListCard>

      {/* Danger Zone */}
      <ListCard padding="md">
        <View style={{ gap: tokens.spacing.sm }}>
          <Text style={{ color: tokens.colors.error, fontSize: 16, fontWeight: '700' }}>
            Danger Zone
          </Text>
          <Text style={{ color: tokens.colors.textMuted, fontSize: 12, lineHeight: 17 }}>
            Permanently erase all local owners, businesses, transactions, settings, and App Lock credentials from this device.
          </Text>
          <AppButton
            title="Reset All Local Data"
            variant="destructive"
            onPress={() => setShowResetConfirm(true)}
          />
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
        onClose={() => {
          setPinSheetMode(null);
          setCurrentPin('');
          setNewPin('');
          setConfirmPin('');
        }}
      >
        {pinSheetMode === 'change' || pinSheetMode === 'disable' ? (
          <AppInput
            label="Current App PIN"
            value={currentPin}
            onChangeText={setCurrentPin}
            keyboardType="number-pad"
            maxLength={6}
            secureTextEntry
            required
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
            />
            <AppInput
              label="Confirm New PIN"
              value={confirmPin}
              onChangeText={setConfirmPin}
              keyboardType="number-pad"
              maxLength={6}
              secureTextEntry
              required
            />
          </>
        ) : null}
        <AppButton
          title={pinSheetMode === 'disable' ? 'Verify & Disable App Lock' : 'Save Encrypted PIN'}
          variant={pinSheetMode === 'disable' ? 'destructive' : 'primary'}
          loading={pinBusy}
          onPress={handleSubmitPinSheet}
        />
      </BottomSheetModal>

      {/* Categories Sheet */}
      <BottomSheetModal
        visible={showCategorySheet}
        title={categoryKind === 'INCOME' ? 'Income Categories' : 'Expense Categories'}
        subtitle={activeBusinessName ? `Scoped to ${activeBusinessName}` : undefined}
        onClose={() => setShowCategorySheet(false)}
      >
        <View style={{ gap: tokens.spacing.sm }}>
          <AppInput
            label={`New ${categoryKind === 'INCOME' ? 'Income' : 'Expense'} Category`}
            value={newCatName}
            onChangeText={setNewCatName}
            placeholder="e.g. Packaging Materials"
          />
          <AppButton
            title="+ Add Custom Category"
            variant="primary"
            loading={catBusy}
            disabled={!newCatName.trim()}
            onPress={handleCreateCategory}
          />
        </View>

        <View style={{ gap: 8, marginTop: 8 }}>
          {categories.map((cat) => {
            const isProtected = cat.systemCode === 'SALARY_PAYMENTS';
            return (
              <ListCard key={cat.id} padding="sm">
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '600' }}>
                      {cat.name}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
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
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  btnPair: { flexDirection: 'row', gap: 8 },
});
