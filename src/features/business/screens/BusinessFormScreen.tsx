import { useEffect, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  ConfirmationModal,
  GradientHeader,
  ListCard,
  PageSurface,
  SelectDropdown,
  StateBanner,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'BusinessForm'>;

const BUSINESS_TYPES = [
  { label: 'Retail Shop', value: 'Retail Shop' },
  { label: 'Restaurant & Cafe', value: 'Restaurant & Cafe' },
  { label: 'Service Business', value: 'Service Business' },
  { label: 'Wholesale & Trading', value: 'Wholesale & Trading' },
  { label: 'Logistics & Transport', value: 'Logistics & Transport' },
  { label: 'Other', value: 'Other' },
];

const CURRENCIES = [
  { label: 'INR (₹) — Indian Rupee', value: 'INR', badge: 'Default' },
  { label: 'USD ($) — US Dollar', value: 'USD' },
  { label: 'EUR (€) — Euro', value: 'EUR' },
  { label: 'GBP (£) — British Pound', value: 'GBP' },
];

export function BusinessFormScreen({ route, navigation }: Props) {
  const { mode, businessId } = route.params;
  const { tokens } = useAppTheme();
  const isLocked = useSessionStore((s) => s.isLocked);
  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );

  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState('Retail Shop');
  const [currencyCode, setCurrencyCode] = useState('INR');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'ARCHIVED'>('ACTIVE');
  const [hasHistory, setHasHistory] = useState(false);
  const [totalChildRecords, setTotalChildRecords] = useState(0);

  const [loading, setLoading] = useState(mode === 'edit');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<'archive' | 'delete' | null>(null);

  useEffect(() => {
    const unsubFocus = navigation.addListener('focus', () => setIsScreenFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setIsScreenFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [navigation]);

  useEffect(() => {
    if (mode !== 'edit' || !businessId) return;
    const container = getAppContainer();
    Promise.all([
      container.businessUseCases.getBusinessForActiveOwner(businessId),
      container.businessUseCases.inspectHistory(businessId),
    ])
      .then(([biz, history]) => {
        setName(biz.name);
        setBusinessType(biz.businessType);
        setCurrencyCode(biz.currencyCode);
        setPhone(biz.phone ?? '');
        setAddress(biz.address ?? '');
        setStatus(biz.status);
        setHasHistory(history.hasHistory);
        setTotalChildRecords(history.totalChildRecords);
      })
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to load business.'))
      .finally(() => setLoading(false));
  }, [mode, businessId]);

  const handleSave = async () => {
    if (saving || status === 'ARCHIVED') return;
    if (!name.trim()) {
      setErrorMsg('Business name is required.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      if (mode === 'create') {
        await container.businessUseCases.createBusiness({
          name: name.trim(),
          businessType,
          currencyCode,
          phone: phone.trim() || null,
          address: address.trim() || null,
          activateImmediately: true,
        });
      } else if (businessId) {
        await container.businessUseCases.updateBusiness({
          businessId,
          name: name.trim(),
          businessType,
          currencyCode,
          phone: phone.trim() || null,
          address: address.trim() || null,
        });
      }
      navigation.goBack();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save business.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmLifecycle = async () => {
    if (!businessId || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      if (confirmMode === 'archive') {
        await container.businessUseCases.archiveBusiness(businessId);
      } else if (confirmMode === 'delete') {
        await container.businessUseCases.deleteEmptyBusiness(businessId);
      }
      setConfirmMode(null);
      navigation.goBack();
    } catch (err) {
      setConfirmMode(null);
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setSaving(false);
    }
  };

  const isArchived = status === 'ARCHIVED';

  return (
    <View style={[styles.root, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar barStyle="light-content" backgroundColor={tokens.colors.primaryGradient[0]} />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        overlapBottom
        title={mode === 'create' ? 'New Business' : isArchived ? 'Archived Business' : 'Edit Business'}
        subtitle={
          isArchived
            ? 'Read-only archived workspace'
            : 'Isolated business details & base currency'
        }
        backAccessibilityLabel="Go back"
        onBack={() => navigation.goBack()}
        rightSlot={
          isArchived ? <StatusPill label="Archived" tone="warning" iconName="lock" /> : undefined
        }
      />

      <PageSurface
        scrollable
        keyboardAware
        overlapHeader
        safeBottom
        stickyFooter={
          !isArchived ? (
            <AppButton
              title={mode === 'create' ? 'Create Business Workspace' : 'Save Business Changes'}
              size="lg"
              variant="primary"
              leftIcon="check"
              loading={saving || loading}
              onPress={handleSave}
            />
          ) : undefined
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
            <AppIcon name="building" size={26} color={tokens.colors.primary} />
          </View>
        </View>

        <ToastBanner
          visible={Boolean(errorMsg)}
          tone="error"
          title="Business Validation Error"
          message={errorMsg ?? undefined}
          onDismiss={() => setErrorMsg(null)}
        />

        {isArchived ? (
          <StateBanner
            kind="archived"
            title="Read-Only Archived Business (OD-001)"
            description="This business is archived. Historical ledgers remain preserved for consolidated owner reports."
          />
        ) : null}

        <ListCard padding="md">
          <View style={{ gap: tokens.spacing.mdCompact }}>
            <AppInput
              label="Business Name"
              value={name}
              onChangeText={setName}
              placeholder="e.g. Arjun Mart"
              leftAdornment={<AppIcon name="building" size={18} color={tokens.colors.textMuted} />}
              required
              editable={!loading && !isArchived}
            />
            <SelectDropdown
              label="Business Type"
              value={businessType}
              options={BUSINESS_TYPES}
              onSelect={setBusinessType}
              disabled={loading || isArchived}
              required
            />
            <SelectDropdown
              label="Currency"
              value={currencyCode}
              options={CURRENCIES}
              onSelect={setCurrencyCode}
              disabled={loading || isArchived || hasHistory}
              required
            />
            {hasHistory ? (
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                Currency locked because {totalChildRecords} historical records exist (OD-010).
              </Text>
            ) : null}
            <AppInput
              label="Business Phone (Optional)"
              value={phone}
              onChangeText={setPhone}
              placeholder="+91 98765 00000"
              keyboardType="phone-pad"
              editable={!loading && !isArchived}
            />
            <AppInput
              label="Address (Optional)"
              value={address}
              onChangeText={setAddress}
              placeholder="Shop address or city"
              multiline
              editable={!loading && !isArchived}
            />
          </View>
        </ListCard>

        {mode === 'edit' && !isArchived ? (
          <ListCard padding="md">
            <View style={{ gap: tokens.spacing.sm }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                Business Lifecycle (OD-001)
              </Text>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
                {hasHistory
                  ? `This business contains ${totalChildRecords} historical records. Hard deletion is blocked by OD-001; archive it to hide from active operations while preserving reports.`
                  : 'No employee, payroll, or financial history exists. You may either archive this business or delete it permanently.'}
              </Text>
              <AppButton
                title="Archive Business (Recommended)"
                variant="outline"
                disabled={saving}
                onPress={() => setConfirmMode('archive')}
              />
              {!hasHistory ? (
                <AppButton
                  title="Delete Empty Business"
                  variant="destructive"
                  disabled={saving}
                  onPress={() => setConfirmMode('delete')}
                />
              ) : null}
            </View>
          </ListCard>
        ) : null}
      </PageSurface>

      <ConfirmationModal
        visible={confirmMode !== null}
        tone={confirmMode === 'delete' ? 'danger' : 'warning'}
        title={confirmMode === 'delete' ? 'Delete Empty Business?' : 'Archive This Business?'}
        description={
          confirmMode === 'delete'
            ? `"${name}" has zero historical records and will be removed permanently.`
            : `"${name}" will be hidden from active switchers while retaining all records for Owner Consolidated Reports.`
        }
        requireCheckboxText={
          confirmMode === 'delete'
            ? 'I understand this empty business and its default categories will be removed.'
            : undefined
        }
        confirmLabel={confirmMode === 'delete' ? 'Delete Permanently' : 'Archive Business'}
        loading={saving}
        onCancel={() => setConfirmMode(null)}
        onConfirm={handleConfirmLifecycle}
      />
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
