import { useState } from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import {
  AppButton,
  AppIcon,
  type AppIconName,
  AppInput,
  AppSwitch,
  GradientHeader,
  GradientSurface,
  ListCard,
  PageSurface,
  SelectDropdown,
  StateBanner,
  StatusPill,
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

const FEATURE_HIGHLIGHTS: ReadonlyArray<{
  icon: AppIconName;
  title: string;
  subtitle: string;
}> = [
  {
    icon: 'shield',
    title: '100% Offline SQLCipher Encryption',
    subtitle: 'Your business ledgers stay stored and encrypted strictly on this Android device.',
  },
  {
    icon: 'users',
    title: 'Multi-Owner & Business Isolation',
    subtitle: 'Manage multiple owners and businesses with clean per-workspace boundaries.',
  },
  {
    icon: 'wallet',
    title: 'Attendance, Payroll & Cash Control',
    subtitle: 'Track staff attendance, salary advances, payroll slips, income, and expenses.',
  },
  {
    icon: 'cloudUpload',
    title: 'Optional App PIN & Drive Snapshots',
    subtitle: 'Protect access with PIN/biometrics (OD-009) and manual encrypted Drive backup.',
  },
];

type OnboardingStep = 'welcome' | 'owner' | 'business';

function StepIndicator({ step }: { step: OnboardingStep }) {
  const { tokens } = useAppTheme();
  const activeIdx = step === 'welcome' ? 0 : step === 'owner' ? 1 : 2;
  return (
    <View style={styles.dotsRow} accessibilityLabel={`Step ${activeIdx + 1} of 3`}>
      {[0, 1, 2].map((idx) => {
        const active = idx === activeIdx;
        return (
          <View
            key={idx}
            style={[
              styles.progressDot,
              {
                width: active ? 22 : 8,
                backgroundColor: active ? tokens.colors.primary : tokens.colors.border,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

export function OnboardingScreen({
  onCompleted,
  onOpenDriveRestore,
}: {
  onCompleted: () => void;
  onOpenDriveRestore?: () => void;
}) {
  const { mode, tokens } = useAppTheme();
  const setActiveOwner = useSessionStore((s) => s.setActiveOwner);
  const setActiveBusiness = useSessionStore((s) => s.setActiveBusiness);

  const [step, setStep] = useState<OnboardingStep>('welcome');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [enablePin, setEnablePin] = useState(false);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<string>('Retail Shop');
  const [currencyCode, setCurrencyCode] = useState<string>('INR');
  const [businessPhone, setBusinessPhone] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const validateOwnerStep = (): boolean => {
    setErrorMsg(null);
    if (!ownerName.trim()) {
      setErrorMsg('Owner display name is required.');
      return false;
    }
    if (enablePin) {
      if (!/^\d{4,6}$/.test(pin.trim())) {
        setErrorMsg('App Lock PIN must be 4 to 6 numeric digits.');
        return false;
      }
      if (pin.trim() !== confirmPin.trim()) {
        setErrorMsg('App Lock PIN and confirmation PIN do not match.');
        return false;
      }
    }
    return true;
  };

  const handleNextToBusiness = () => {
    if (!validateOwnerStep()) return;
    setStep('business');
  };

  const handleSubmit = async () => {
    if (saving) return;
    if (!validateOwnerStep()) return;
    if (!businessName.trim()) {
      setErrorMsg('First business name is required.');
      return;
    }

    setSaving(true);
    try {
      const container = getAppContainer();
      const owner = await container.ownerUseCases.createOwner({
        displayName: ownerName.trim(),
        phone: ownerPhone.trim() || null,
        email: ownerEmail.trim() || null,
        activateImmediately: true,
      });

      const business = await container.businessUseCases.createBusiness({
        name: businessName.trim(),
        businessType,
        currencyCode,
        phone: businessPhone.trim() || null,
        address: businessAddress.trim() || null,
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
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.safe, { backgroundColor: tokens.colors.background }]}
      >
        <StatusBar
          barStyle={mode === 'light' ? 'dark-content' : 'light-content'}
          backgroundColor={tokens.colors.background}
        />
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.container,
            { padding: tokens.spacing.lg, gap: tokens.spacing.md },
          ]}
        >
          <View style={styles.heroBlock}>
            <GradientSurface
              preset="accent"
              style={[
                styles.emblem,
                tokens.elevation.floating,
                { borderRadius: tokens.radius.xl },
              ]}
            >
              <Text style={[styles.emblemLetter, { color: tokens.colors.headerText }]}>R</Text>
            </GradientSurface>
            <Text
              style={{
                color: tokens.colors.textPrimary,
                fontSize: tokens.typography.displayHero.fontSize,
                lineHeight: tokens.typography.displayHero.lineHeight,
                fontWeight: '800',
                letterSpacing: -0.5,
              }}
            >
              RUVILO
            </Text>
            <Text
              style={{
                color: tokens.colors.textSecondary,
                fontSize: tokens.typography.bodyLg.fontSize,
                fontWeight: '600',
              }}
            >
              Offline Business Management
            </Text>
            <StatusPill label="Encrypted · On-Device" tone="info" iconName="shield" />
          </View>

          <ListCard padding="md">
            <View style={{ gap: tokens.spacing.mdCompact }}>
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.headingMd.fontSize,
                  fontWeight: '700',
                }}
              >
                Everything in One Secure Workspace
              </Text>
              {FEATURE_HIGHLIGHTS.map((item) => (
                <View key={item.title} style={styles.featureRow}>
                  <View
                    style={[
                      styles.featureIconBox,
                      {
                        backgroundColor: tokens.colors.primarySoft,
                        borderColor: tokens.colors.border,
                        borderRadius: tokens.radius.medium,
                      },
                    ]}
                  >
                    <AppIcon name={item.icon} size={20} color={tokens.colors.primary} />
                  </View>
                  <View style={styles.featureText}>
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.bodyMd.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      {item.title}
                    </Text>
                    <Text
                      style={{
                        color: tokens.colors.textSecondary,
                        fontSize: tokens.typography.captionSm.fontSize,
                        lineHeight: 18,
                      }}
                    >
                      {item.subtitle}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </ListCard>

          <View style={styles.welcomeFooter}>
            <StepIndicator step="welcome" />
            <AppButton
              testID="onboarding-get-started-btn"
              title="Get Started"
              size="lg"
              variant="primary"
              rightIcon="chevronRight"
              onPress={() => setStep('owner')}
            />
            {onOpenDriveRestore ? (
              <AppButton
                testID="onboarding-restore-drive-btn"
                title="Restore from Google Drive"
                size="md"
                variant="secondary"
                onPress={onOpenDriveRestore}
              />
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (step === 'owner') {
    return (
      <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
        <StatusBar
          barStyle="light-content"
          backgroundColor={tokens.colors.primaryGradient[0]}
        />
        <GradientHeader
          includeTopSafeArea
          overlapBottom
          title="Create Owner Profile"
          subtitle="Step 1 of 2 · Local owner & optional lock"
          backAccessibilityLabel="Back to welcome"
          onBack={() => {
            setErrorMsg(null);
            setStep('welcome');
          }}
        />
        <PageSurface
          scrollable
          keyboardAware
          overlapHeader
          safeBottom
          stickyFooter={
            <View style={{ gap: tokens.spacing.xs }}>
              <StepIndicator step="owner" />
              <AppButton
                testID="onboarding-next-business-btn"
                title="Next: Add Business"
                size="lg"
                variant="primary"
                rightIcon="chevronRight"
                onPress={handleNextToBusiness}
              />
            </View>
          }
        >
          <View style={styles.stepIconWrap}>
            <View
              style={[
                styles.stepIconBadge,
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
            title="Validation Error"
            message={errorMsg ?? undefined}
            onDismiss={() => setErrorMsg(null)}
          />

          <ListCard padding="md">
            <View style={{ gap: tokens.spacing.mdCompact }}>
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.headingMd.fontSize,
                  fontWeight: '700',
                }}
              >
                Owner Details
              </Text>
              <AppInput
                testID="onboarding-owner-name-input"
                label="Owner Display Name"
                value={ownerName}
                onChangeText={setOwnerName}
                placeholder="e.g. Arjun Sharma"
                leftAdornment={<AppIcon name="user" size={18} color={tokens.colors.textMuted} />}
                required
              />
              <AppInput
                label="Phone (Optional)"
                value={ownerPhone}
                onChangeText={setOwnerPhone}
                placeholder="+91 98765 43210"
                keyboardType="phone-pad"
              />
              <AppInput
                label="Email (Optional)"
                value={ownerEmail}
                onChangeText={setOwnerEmail}
                placeholder="owner@example.com"
                keyboardType="email-address"
              />
            </View>
          </ListCard>

          <ListCard padding="md">
            <View style={{ gap: tokens.spacing.mdCompact }}>
              <AppSwitch
                label="Enable App Lock PIN (Optional)"
                description="Protect workspace access on launch and resume (OD-009)."
                value={enablePin}
                onValueChange={setEnablePin}
              />
              {enablePin ? (
                <View style={{ gap: tokens.spacing.sm }}>
                  <AppInput
                    testID="onboarding-pin-input"
                    label="4–6 Digit App PIN"
                    value={pin}
                    onChangeText={setPin}
                    placeholder="••••"
                    keyboardType="number-pad"
                    maxLength={6}
                    secureTextEntry
                    leftAdornment={<AppIcon name="lock" size={18} color={tokens.colors.textMuted} />}
                    required
                  />
                  <AppInput
                    testID="onboarding-confirm-pin-input"
                    label="Confirm App PIN"
                    value={confirmPin}
                    onChangeText={setConfirmPin}
                    placeholder="••••"
                    keyboardType="number-pad"
                    maxLength={6}
                    secureTextEntry
                    leftAdornment={<AppIcon name="lock" size={18} color={tokens.colors.textMuted} />}
                    required
                  />
                </View>
              ) : null}
            </View>
          </ListCard>

          <StateBanner
            kind="info"
            title="Offline Workspace Only"
            description="No online registration or cloud account password is required. All records remain local on this device."
          />
        </PageSurface>
      </View>
    );
  }

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={tokens.colors.primaryGradient[0]}
      />
      <GradientHeader
        includeTopSafeArea
        overlapBottom
        title="Add Your Business"
        subtitle="Step 2 of 2 · Isolated business & currency"
        backAccessibilityLabel="Back to owner details"
        onBack={() => {
          if (!saving) {
            setErrorMsg(null);
            setStep('owner');
          }
        }}
      />
      <PageSurface
        scrollable
        keyboardAware
        overlapHeader
        safeBottom
        stickyFooter={
          <View style={{ gap: tokens.spacing.xs }}>
            <StepIndicator step="business" />
            <AppButton
              testID="onboarding-create-workspace-btn"
              title="Create Encrypted Workspace"
              size="lg"
              variant="primary"
              leftIcon="check"
              loading={saving}
              onPress={handleSubmit}
            />
            <AppButton
              title="Back to Owner Details"
              variant="ghost"
              disabled={saving}
              onPress={() => {
                setErrorMsg(null);
                setStep('owner');
              }}
            />
          </View>
        }
      >
        <View style={styles.stepIconWrap}>
          <View
            style={[
              styles.stepIconBadge,
              {
                backgroundColor: tokens.colors.primarySoft,
                borderColor: tokens.colors.border,
                borderRadius: tokens.radius.large,
              },
            ]}
          >
            <AppIcon name="building" size={26} color={tokens.colors.primary} />
          </View>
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
            <Text
              style={{
                color: tokens.colors.textPrimary,
                fontSize: tokens.typography.headingMd.fontSize,
                fontWeight: '700',
              }}
            >
              First Business Workspace
            </Text>
            <AppInput
              testID="onboarding-business-name-input"
              label="Business Name"
              value={businessName}
              onChangeText={setBusinessName}
              placeholder="e.g. Arjun Mart"
              leftAdornment={<AppIcon name="building" size={18} color={tokens.colors.textMuted} />}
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
            <AppInput
              label="Business Phone (Optional)"
              value={businessPhone}
              onChangeText={setBusinessPhone}
              placeholder="+91 98765 00000"
              keyboardType="phone-pad"
            />
            <AppInput
              label="Address (Optional)"
              value={businessAddress}
              onChangeText={setBusinessAddress}
              placeholder="Shop address or city"
              multiline
            />
          </View>
        </ListCard>
      </PageSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flexGrow: 1 },
  heroBlock: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 8,
  },
  emblem: {
    width: 68,
    height: 68,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emblemLetter: {
    fontSize: 30,
    fontWeight: '800',
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  featureIconBox: {
    width: 40,
    height: 40,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureText: {
    flex: 1,
    gap: 2,
  },
  welcomeFooter: {
    marginTop: 'auto',
    gap: 12,
    paddingTop: 6,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  progressDot: {
    height: 8,
    borderRadius: 999,
  },
  stepIconWrap: {
    alignItems: 'center',
    paddingTop: 4,
  },
  stepIconBadge: {
    width: 56,
    height: 56,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
