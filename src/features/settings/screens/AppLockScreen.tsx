import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import {
  syncFlagSecurePreference,
  useFlagSecureScreen,
} from '@infra/security/FlagSecureService';
import { AppButton, ToastBanner } from '@shared/components';
import { useAppTheme } from '@theme/theme';

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['Bio', '0', 'Del'],
] as const;

export function AppLockScreen({
  visible,
  onUnlocked,
}: {
  visible: boolean;
  onUnlocked?: () => void;
}) {
  const { tokens } = useAppTheme();
  const activeOwnerName = useSessionStore((s) => s.activeOwnerName);

  useFlagSecureScreen('app-lock', visible);

  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  const syncLockoutAndBiometrics = useCallback(async () => {
    try {
      const container = getAppContainer();
      const [lockState, prefs, bioCap] = await Promise.all([
        container.securityUseCases.getLockoutState(),
        container.securityUseCases.loadPreferences(),
        container.securityUseCases.getBiometricCapability(),
      ]);
      setLockoutSeconds(Math.ceil(lockState.remainingLockoutMs / 1000));
      setBiometricAvailable(prefs.security.biometricEnabled && bioCap.available);
      await syncFlagSecurePreference(prefs.security.flagSecureEnabled);
    } catch {
      setBiometricAvailable(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) {
      setPin('');
      setErrorMsg(null);
      return;
    }
    syncLockoutAndBiometrics().catch(() => undefined);

    // Block hardware back button from bypassing the lock gate (`navigation-architecture.md` §3)
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, [visible, syncLockoutAndBiometrics]);

  useEffect(() => {
    if (!visible || lockoutSeconds <= 0) return;
    const timer = setInterval(() => {
      setLockoutSeconds((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [visible, lockoutSeconds]);

  const handleBiometric = async () => {
    if (busy || lockoutSeconds > 0 || !biometricAvailable) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await getAppContainer().securityUseCases.attemptBiometricUnlock();
      if (res.unlocked) {
        setPin('');
        onUnlocked?.();
      } else {
        setErrorMsg(res.reason ?? 'Use your local PIN to unlock.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyPin = async () => {
    if (busy || lockoutSeconds > 0) return;
    if (pin.length < 4) {
      setErrorMsg('Enter your 4 to 6 digit App PIN.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await getAppContainer().securityUseCases.verifyPin(pin, { unlockSession: true });
      if (res.valid) {
        setPin('');
        onUnlocked?.();
      } else {
        setPin('');
        setLockoutSeconds(Math.ceil(res.remainingLockoutMs / 1000));
        setErrorMsg(res.error ?? 'Incorrect PIN.');
      }
    } catch (err) {
      setPin('');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleKeyPress = (key: string) => {
    if (busy || lockoutSeconds > 0) return;
    if (key === 'Del') {
      setPin((p) => p.slice(0, -1));
      return;
    }
    if (key === 'Bio') {
      handleBiometric().catch(() => undefined);
      return;
    }
    if (pin.length < 6) {
      setErrorMsg(null);
      setPin((p) => p + key);
    }
  };

  if (!visible) {
    return null;
  }

  return (
    <View
      accessibilityViewIsModal
      importantForAccessibility="yes"
      style={[
        StyleSheet.absoluteFill,
        {
          zIndex: 9999,
          elevation: 9999,
          backgroundColor: tokens.colors.background,
        },
      ]}
    >
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
        <View style={[styles.content, { padding: tokens.spacing.lg }]}>
          <View style={styles.topHeader}>
            <View
              style={[
                styles.shield,
                { backgroundColor: tokens.colors.surfaceElevated, borderColor: tokens.colors.border },
              ]}
            >
              <Text style={{ color: tokens.colors.primary, fontSize: 24, fontWeight: '800' }}>R</Text>
            </View>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 22, fontWeight: '700' }}>
              RUVILO Locked
            </Text>
            <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>
              {activeOwnerName ? `Active Owner: ${activeOwnerName}` : 'Enter App PIN to continue'}
            </Text>
          </View>

          {lockoutSeconds > 0 ? (
            <ToastBanner
              visible
              tone="error"
              title="PIN Locked Temporarily"
              message={`Too many incorrect attempts. Retry in ${lockoutSeconds}s.`}
            />
          ) : errorMsg ? (
            <ToastBanner visible tone="warning" title="Verification Needed" message={errorMsg} />
          ) : null}

          <View style={styles.dotsRow}>
            {Array.from({ length: 6 }, (_, i) => {
              const filled = i < pin.length;
              return (
                <View
                  key={i}
                  style={[
                    styles.dot,
                    {
                      borderColor: filled ? tokens.colors.primary : tokens.colors.border,
                      backgroundColor: filled ? tokens.colors.primary : tokens.colors.surface,
                    },
                  ]}
                />
              );
            })}
          </View>

          <View style={styles.keypad}>
            {KEYPAD_ROWS.map((row, rIdx) => (
              <View key={rIdx} style={styles.keyRow}>
                {row.map((keyLabel) => {
                  const isBio = keyLabel === 'Bio';
                  const disabled = (isBio && !biometricAvailable) || busy || lockoutSeconds > 0;
                  return (
                    <Pressable
                      key={keyLabel}
                      disabled={disabled}
                      accessibilityRole="button"
                      accessibilityLabel={
                        keyLabel === 'Del'
                          ? 'Delete digit'
                          : isBio
                            ? 'Unlock with biometrics'
                            : `Digit ${keyLabel}`
                      }
                      onPress={() => handleKeyPress(keyLabel)}
                      style={({ pressed }) => [
                        styles.keyBtn,
                        {
                          minHeight: 60,
                          borderRadius: tokens.radius.lg,
                          borderColor: tokens.colors.border,
                          backgroundColor: pressed
                            ? tokens.colors.surfacePressed
                            : tokens.colors.surface,
                          opacity: disabled ? 0.35 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: isBio ? tokens.colors.primary : tokens.colors.textPrimary,
                          fontSize: keyLabel.length > 1 ? 14 : 22,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {keyLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <AppButton
            title={busy ? 'Verifying...' : 'Unlock Workspace'}
            size="lg"
            loading={busy}
            disabled={pin.length < 4 || lockoutSeconds > 0}
            onPress={handleVerifyPin}
          />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: {
    flex: 1,
    justifyContent: 'space-between',
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  topHeader: { alignItems: 'center', gap: 6, paddingTop: 12 },
  shield: {
    width: 56,
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    paddingVertical: 10,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 999,
    borderWidth: 2,
  },
  keypad: {
    gap: 12,
  },
  keyRow: {
    flexDirection: 'row',
    gap: 12,
  },
  keyBtn: {
    flex: 1,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
