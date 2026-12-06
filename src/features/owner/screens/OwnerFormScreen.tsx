import { useEffect, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  GradientHeader,
  ListCard,
  PageSurface,
  StateBanner,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'OwnerForm'>;

export function OwnerFormScreen({ route, navigation }: Props) {
  const { mode } = route.params;
  const { tokens } = useAppTheme();
  const isLocked = useSessionStore((s) => s.isLocked);
  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(mode === 'edit');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsubFocus = navigation.addListener('focus', () => setIsScreenFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setIsScreenFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [navigation]);

  useEffect(() => {
    if (mode !== 'edit') return;
    getAppContainer()
      .ownerUseCases.getActiveOwner()
      .then((owner) => {
        if (owner) {
          setDisplayName(owner.displayName);
          setPhone(owner.phone ?? '');
          setEmail(owner.email ?? '');
        }
      })
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to load owner.'))
      .finally(() => setLoading(false));
  }, [mode]);

  const handleSave = async () => {
    if (saving) return;
    if (!displayName.trim()) {
      setErrorMsg('Owner display name cannot be empty.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      if (mode === 'create') {
        await container.ownerUseCases.createOwner({
          displayName: displayName.trim(),
          phone: phone.trim() || null,
          email: email.trim() || null,
          activateImmediately: true,
        });
      } else {
        await container.ownerUseCases.updateActiveOwner({
          displayName: displayName.trim(),
          phone: phone.trim() || null,
          email: email.trim() || null,
        });
      }
      navigation.goBack();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save owner profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar barStyle="light-content" backgroundColor={tokens.colors.primaryGradient[0]} />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        overlapBottom
        title={mode === 'create' ? 'New Owner Profile' : 'Edit Owner Profile'}
        subtitle="Isolated local owner profile"
        backAccessibilityLabel="Go back"
        onBack={() => navigation.goBack()}
      />

      <PageSurface
        scrollable
        keyboardAware
        overlapHeader
        safeBottom
        stickyFooter={
          <AppButton
            title={mode === 'create' ? 'Create Isolated Owner Profile' : 'Save Owner Changes'}
            size="lg"
            variant="primary"
            leftIcon="check"
            loading={saving || loading}
            onPress={handleSave}
          />
        }
      >
        <View style={styles.iconWrap}>
          <View
            style={[
              styles.iconBadge,
              {
                backgroundColor: tokens.colors.primarySoft,
                borderColor: tokens.colors.border,
                borderRadius: tokens.radius.large,
              },
            ]}
          >
            <AppIcon name="user" size={26} color={tokens.colors.primary} />
          </View>
        </View>

        <ToastBanner
          visible={Boolean(errorMsg)}
          tone="error"
          title="Owner Profile Error"
          message={errorMsg ?? undefined}
          onDismiss={() => setErrorMsg(null)}
        />

        <ListCard padding="md">
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <AppInput
              label="Owner Display Name"
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="e.g. Meera Krishnan"
              leftAdornment={<AppIcon name="user" size={18} color={tokens.colors.textMuted} />}
              required
              editable={!loading}
            />
            <AppInput
              label="Phone (Optional)"
              value={phone}
              onChangeText={setPhone}
              placeholder="+91 98765 43210"
              keyboardType="phone-pad"
              editable={!loading}
            />
            <AppInput
              label="Email (Optional)"
              value={email}
              onChangeText={setEmail}
              placeholder="owner@example.com"
              keyboardType="email-address"
              editable={!loading}
            />
          </View>
        </ListCard>

        {mode === 'create' ? (
          <StateBanner
            kind="info"
            title="Strict Owner Isolation"
            description="Businesses, staff, cash drawer totals, and reports created under this profile remain completely invisible to other owners on this device."
          />
        ) : null}
      </PageSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  iconWrap: { alignItems: 'center', paddingTop: 4 },
  iconBadge: {
    width: 56,
    height: 56,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
