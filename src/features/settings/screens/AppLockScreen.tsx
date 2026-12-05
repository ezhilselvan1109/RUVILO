import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import {
  syncFlagSecurePreference,
  useFlagSecureScreen,
} from '@infra/security/FlagSecureService';
import { AppButton, AppIcon, ToastBanner } from '@shared/components';
import { useAppTheme } from '@theme/theme';

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['Bio', '0', 'Del'],
] as const;

export interface AppLockScreenProps {
  visible: boolean;
  onUnlocked?: () => void;
  onCancel?: () => void;
  subtitleOverride?: string;
  testID?: string;
}

export function AppLockScreen({
  visible,
  onUnlocked,
  onCancel,
  subtitleOverride,
  testID,
}: AppLockScreenProps) {
  const { mode, tokens } = useAppTheme();
  const activeOwnerName = useSessionStore((s) => s.activeOwnerName);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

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
    Keyboard.dismiss();
    syncLockoutAndBiometrics().catch(() => undefined);

    // Block hardware back button from bypassing the global lock gate (`navigation-architecture.md` §3);
    // owner-switch challenges may explicitly cancel back to the already-unlocked active owner.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onCancelRef.current) {
        onCancelRef.current();
        return true;
      }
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
      const res = await getAppContainer().securityUseCases.verifyPin(pin, {
        unlockSession: !onCancelRef.current,
      });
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
      testID={testID}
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
      <StatusBar
        barStyle={mode === 'light' ? 'dark-content' : 'light-content'}
        backgroundColor={tokens.colors.background}
      />
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
        <View style={[styles.content, { padding: tokens.spacing.lg }]}>
          <View style={styles.topHeader}>
            <View
              style={[
                styles.shield,
                tokens.elevation.card,
                {
                  backgroundColor: tokens.colors.primarySoft,
                  borderColor: tokens.colors.border,
                  borderRadius: tokens.radius.pill,
                },
              ]}
            >
              <AppIcon name="lock" size={26} color={tokens.colors.primary} />
            </View>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 24, fontWeight: '800' }}>
              {onCancel ? 'Verify Owner Switch' : 'RUVILO Locked'}
            </Text>
            <Text style={{ color: tokens.colors.textMuted, fontSize: 13, textAlign: 'center' }}>
              {subtitleOverride ??
                (activeOwnerName ? `Active Owner: ${activeOwnerName}` : 'Enter App PIN to unlock RUVILO')}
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

          <View
            accessible
            accessibilityLabel={`PIN digits entered: ${pin.length} of 6`}
            style={styles.dotsRow}
          >
            {Array.from({ length: 6 }, (_, i) => {
              const filled = i < pin.length;
              const isCurrent = i === pin.length && pin.length < 6;
              return (
                <View
                  key={i}
                  style={[
                    styles.pinCell,
                    {
                      borderColor: filled || isCurrent ? tokens.colors.primary : tokens.colors.border,
                      backgroundColor: tokens.colors.surface,
                      borderRadius: tokens.radius.medium,
                    },
                  ]}
                >
                  {filled ? (
                    <View
                      style={[styles.pinDot, { backgroundColor: tokens.colors.primary }]}
                    />
                  ) : null}
                </View>
              );
            })}
          </View>

          <View style={styles.keypad}>
            {KEYPAD_ROWS.map((row, rIdx) => (
              <View key={rIdx} style={styles.keyRow}>
                {row.map((keyLabel) => {
                  const isBio = keyLabel === 'Bio';
                  const isDel = keyLabel === 'Del';
                  const disabled = (isBio && !biometricAvailable) || busy || lockoutSeconds > 0;
                  return (
                    <Pressable
                      key={keyLabel}
                      disabled={disabled}
                      accessibilityRole="button"
                      accessibilityLabel={
                        isDel
                          ? 'Delete digit'
                          : isBio
                            ? 'Unlock with biometrics'
                            : `Digit ${keyLabel}`
                      }
                      onPress={() => handleKeyPress(keyLabel)}
                      style={({ pressed }) => [
                        styles.keyBtn,
                        tokens.elevation.card,
                        {
                          minHeight: 56,
                          borderRadius: tokens.radius.button,
                          borderColor: isBio && biometricAvailable ? tokens.colors.borderFocus : tokens.colors.border,
                          backgroundColor: pressed
                            ? tokens.colors.primarySoft
                            : tokens.colors.surface,
                          opacity: disabled ? 0.35 : 1,
                        },
                      ]}
                    >
                      {isBio ? (
                        <AppIcon name="fingerprint" size={22} color={tokens.colors.primary} />
                      ) : isDel ? (
                        <AppIcon name="arrowLeft" size={20} color={tokens.colors.textSecondary} />
                      ) : (
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: 22,
                            fontWeight: '700',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {keyLabel}
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <AppButton
              title={busy ? 'Verifying...' : 'Unlock Workspace'}
              size="lg"
              leftIcon="lock"
              loading={busy}
              disabled={pin.length < 4 || lockoutSeconds > 0}
              onPress={handleVerifyPin}
            />
            {biometricAvailable ? (
              <AppButton
                title="Use Biometrics"
                variant="tertiary"
                leftIcon="fingerprint"
                disabled={busy || lockoutSeconds > 0}
                onPress={() => {
                  handleBiometric().catch(() => undefined);
                }}
              />
            ) : null}
            {onCancel ? (
              <AppButton
                title="Cancel Owner Switch"
                variant="ghost"
                onPress={onCancel}
              />
            ) : null}
          </View>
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
  topHeader: { alignItems: 'center', gap: 6, paddingTop: 8 },
  shield: {
    width: 60,
    height: 60,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  pinCell: {
    width: 44,
    height: 50,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinDot: {
    width: 12,
    height: 12,
    borderRadius: 999,
  },
  keypad: {
    gap: 10,
  },
  keyRow: {
    flexDirection: 'row',
    gap: 10,
  },
  keyBtn: {
    flex: 1,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
