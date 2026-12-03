import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import type { RootStackParamList } from '@navigation/types';
import { AppButton, AppInput, ListCard, ToastBanner } from '@shared/components';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'OwnerForm'>;

export function OwnerFormScreen({ route, navigation }: Props) {
  const { mode } = route.params;
  const { tokens } = useAppTheme();

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(mode === 'edit');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: tokens.colors.surface, borderBottomColor: tokens.colors.border },
        ]}
      >
        <AppButton title="← Back" variant="ghost" fullWidth={false} onPress={() => navigation.goBack()} />
        <Text style={{ color: tokens.colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
          {mode === 'create' ? 'New Owner Profile' : 'Edit Owner Profile'}
        </Text>
        <View style={{ width: 64 }} />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md }}
      >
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

        <ToastBanner
          visible={mode === 'create'}
          tone="info"
          title="Strict Owner Isolation"
          message="Businesses, staff, cash drawer totals, and reports created under this profile remain completely invisible to other owners on this device."
        />

        <AppButton
          title={mode === 'create' ? 'Create Isolated Owner Profile' : 'Save Owner Changes'}
          size="lg"
          variant="primary"
          loading={saving || loading}
          onPress={handleSave}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    borderBottomWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
