import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import {
  AppButton,
  AppInput,
  AppSwitch,
  ListCard,
  SelectDropdown,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

const BUSINESS_TYPE_OPTIONS = [
  { label: 'Retail Shop', value: 'Retail Shop', subtitle: 'Grocery, Electronics, Garments' },
  { label: 'Restaurant & Cafe', value: 'Restaurant & Cafe', subtitle: 'Dine-in, Takeaway, Bakery' },
  { label: 'Service Business', value: 'Service Business', subtitle: 'Repair, Salon, Consultancy' },
  { label: 'Wholesale & Trading', value: 'Wholesale & Trading', subtitle: 'Distribution & B2B' },
  { label: 'Logistics & Transport', value: 'Logistics & Transport', subtitle: 'Fleet & Delivery' },
  { label: 'Other', value: 'Other', subtitle: 'General enterprise' },
];

const CURRENCY_OPTIONS = [
  { label: 'INR (₹) — Indian Rupee', value: 'INR', badge: 'Default' },
  { label: 'USD ($) — US Dollar', value: 'USD' },
  { label: 'EUR (€) — Euro', value: 'EUR' },
  { label: 'GBP (£) — British Pound', value: 'GBP' },
];

export function OnboardingScreen({ onCompleted }: { onCompleted: () => void }) {
  const { tokens } = useAppTheme();
  const setActiveOwner = useSessionStore((s) => s.setActiveOwner);
  const setActiveBusiness = useSessionStore((s) => s.setActiveBusiness);

  const [step, setStep] = useState<'welcome' | 'setup'>('welcome');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [enablePin, setEnablePin] = useState(false);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<string>('Retail Shop');
  const [currencyCode, setCurrencyCode] = useState<string>('INR');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (saving) return;
    setErrorMsg(null);

    if (!ownerName.trim()) {
      setErrorMsg('Owner display name is required.');
      return;
    }
    if (!businessName.trim()) {
      setErrorMsg('First business name is required.');
      return;
    }
    if (enablePin) {
      if (!/^\d{4,6}$/.test(pin.trim())) {
        setErrorMsg('App Lock PIN must be 4 to 6 numeric digits.');
        return;
      }
      if (pin.trim() !== confirmPin.trim()) {
        setErrorMsg('App Lock PIN and confirmation PIN do not match.');
        return;
      }
    }

    setSaving(true);
    try {
      const container = getAppContainer();
      const owner = await container.ownerUseCases.createOwner({
        displayName: ownerName.trim(),
        phone: ownerPhone.trim() || null,
        activateImmediately: true,
      });

      const business = await container.businessUseCases.createBusiness({
        name: businessName.trim(),
        businessType,
        currencyCode,
        activateImmediately: true,
      });

      if (enablePin) {
        await container.securityUseCases.setupOrChangePin(pin.trim());
      }

      setActiveOwner(owner.id, owner.displayName);
      setActiveBusiness(business.id, business.name, business.currencyCode);
      onCompleted();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create workspace.');
    } finally {
      setSaving(false);
    }
  };

  if (step === 'welcome') {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
        <ScrollView contentContainerStyle={[styles.container, { padding: tokens.spacing.lg, gap: tokens.spacing.lg }]}>
          <View style={styles.heroBlock}>
            <View
              style={[
                styles.emblem,
                { backgroundColor: tokens.colors.primarySoft, borderColor: tokens.colors.primary },
              ]}
            >
              <Text style={{ color: tokens.colors.primary, fontSize: 28, fontWeight: '800' }}>R</Text>
            </View>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 28, fontWeight: '800', letterSpacing: -0.4 }}>
              RUVILO
            </Text>
            <Text style={{ color: tokens.colors.primary, fontSize: 13, fontWeight: '700', letterSpacing: 1.2 }}>
              YOUR BUSINESS. ONE PLACE.
            </Text>
          </View>

          <ListCard padding="md">
            <View style={{ gap: 12 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                Built for Offline-First Reliability
              </Text>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
                • 100% Offline SQLCipher AES-256 database stored exclusively on your Android device.
              </Text>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
                • Strict isolation across multiple local owners and multiple independent businesses.
              </Text>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
                • Optional local App PIN & Android biometric unlock (`OD-009`).
              </Text>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12, lineHeight: 18 }}>
                Zero cloud servers or telemetry. Google Drive is optional and used strictly for encrypted snapshots.
              </Text>
            </View>
          </ListCard>

          <View style={{ marginTop: 'auto', gap: 12 }}>
            <AppButton
              title="Create Encrypted Workspace"
              size="lg"
              variant="primary"
              onPress={() => setStep('setup')}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.container, { padding: tokens.spacing.md, gap: tokens.spacing.md }]}
      >
        <View style={{ gap: 4 }}>
          <Text style={{ color: tokens.colors.primary, fontSize: 12, fontWeight: '700' }}>
            STEP 1 OF 1 · OFFLINE SQLCIPHER SETUP
          </Text>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 22, fontWeight: '700' }}>
            Create Owner & First Business
          </Text>
        </View>

        <ToastBanner
          visible={Boolean(errorMsg)}
          tone="error"
          title="Validation Error"
          message={errorMsg ?? undefined}
          onDismiss={() => setErrorMsg(null)}
        />

        <ListCard padding="md">
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
              Owner Profile
            </Text>
            <AppInput
              label="Owner Display Name"
              value={ownerName}
              onChangeText={setOwnerName}
              placeholder="e.g. Arjun Sharma"
              required
            />
            <AppInput
              label="Phone (Optional)"
              value={ownerPhone}
              onChangeText={setOwnerPhone}
              placeholder="+91 98765 43210"
              keyboardType="phone-pad"
            />
            <AppSwitch
              label="Enable App Lock PIN (Optional)"
              description="Protect app access on launch and resume (OD-009)."
              value={enablePin}
              onValueChange={setEnablePin}
            />
            {enablePin ? (
              <View style={{ gap: tokens.spacing.sm }}>
                <AppInput
                  label="4–6 Digit App PIN"
                  value={pin}
                  onChangeText={setPin}
                  placeholder="••••"
                  keyboardType="number-pad"
                  maxLength={6}
                  secureTextEntry
                  required
                />
                <AppInput
                  label="Confirm App PIN"
                  value={confirmPin}
                  onChangeText={setConfirmPin}
                  placeholder="••••"
                  keyboardType="number-pad"
                  maxLength={6}
                  secureTextEntry
                  required
                />
              </View>
            ) : null}
          </View>
        </ListCard>

        <ListCard padding="md">
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
              First Business Workspace
            </Text>
            <AppInput
              label="Business Name"
              value={businessName}
              onChangeText={setBusinessName}
              placeholder="e.g. Arjun Mart"
              required
            />
            <SelectDropdown
              label="Business Type"
              value={businessType}
              options={BUSINESS_TYPE_OPTIONS}
              onSelect={setBusinessType}
              required
            />
            <SelectDropdown
              label="Operating Currency"
              value={currencyCode}
              options={CURRENCY_OPTIONS}
              onSelect={setCurrencyCode}
              required
            />
          </View>
        </ListCard>

        <AppButton
          title="Initialize Encrypted Workspace"
          size="lg"
          variant="primary"
          loading={saving}
          onPress={handleSubmit}
        />
        <AppButton
          title="Back"
          variant="ghost"
          disabled={saving}
          onPress={() => setStep('welcome')}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flexGrow: 1 },
  heroBlock: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 8,
  },
  emblem: {
    width: 64,
    height: 64,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
