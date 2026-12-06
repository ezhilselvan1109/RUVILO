import { useCallback, useEffect, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  buildValidatedCompensationPayload,
  CompensationFieldsSection,
  type CompensationFormValues,
} from '@features/salary/components/CompensationFieldsSection';
import {
  DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
  formatBpsAsMultiplierInput,
  formatBpsAsPercentInput,
} from '@features/salary/domain/salaryPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  EmptyState,
  GradientHeader,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryTemplateForm'>;

const INITIAL_COMPENSATION: CompensationFormValues = {
  salaryType: 'MONTHLY',
  baseAmountPaise: null,
  allowancesPaise: toMoneyPaise(0),
  standardDeductionsPaise: toMoneyPaise(0),
  halfDayPercentText: '50',
  overtimeRateType: 'NONE',
  overtimeFixedPaise: toMoneyPaise(0),
  overtimeMultiplierText: '1.5',
  prorationBasis: 'CALENDAR_DAYS',
  standardWorkMinutesText: String(DEFAULT_STANDARD_WORK_MINUTES_PER_DAY),
};

export function SalaryTemplateFormScreen({ route, navigation }: Props) {
  const { mode, templateId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true,
  );
  const [loading, setLoading] = useState(mode === 'edit');
  const [saving, setSaving] = useState(false);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [isArchivedTemplate, setIsArchivedTemplate] = useState(false);
  const [currentVersion, setCurrentVersion] = useState(1);

  const [templateName, setTemplateName] = useState('');
  const [description, setDescription] = useState('');
  const [compensation, setCompensation] = useState<CompensationFormValues>(INITIAL_COMPENSATION);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const loadExisting = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setLoading(false);
      return;
    }

    if (mode === 'create' || !templateId) {
      setLoading(true);
      try {
        const biz = await getAppContainer().businessUseCases.getActiveBusiness();
        setIsArchivedBusiness(biz?.status === 'ARCHIVED');
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setLoadFailed(false);
    try {
      const details = await getAppContainer().salaryTemplateUseCases.getTemplateDetails(templateId);
      const tpl = details.template;
      setIsArchivedBusiness(details.isArchivedBusiness);
      setIsArchivedTemplate(tpl.status === 'ARCHIVED');
      setCurrentVersion(tpl.currentVersion);
      setTemplateName(tpl.templateName);
      setDescription(tpl.description ?? '');
      setCompensation({
        salaryType: tpl.salaryType,
        baseAmountPaise: tpl.baseSalaryPaise,
        allowancesPaise: tpl.allowancesPaise,
        standardDeductionsPaise: tpl.standardDeductionsPaise,
        halfDayPercentText: formatBpsAsPercentInput(tpl.halfDayRatioBps),
        overtimeRateType: tpl.overtimeRateType,
        overtimeFixedPaise:
          tpl.overtimeRateType === 'FIXED_HOURLY'
            ? toMoneyPaise(tpl.overtimeRateValue)
            : toMoneyPaise(0),
        overtimeMultiplierText:
          tpl.overtimeRateType === 'MULTIPLIER'
            ? formatBpsAsMultiplierInput(tpl.overtimeRateValue)
            : '1.5',
        prorationBasis: tpl.prorationMethod,
        standardWorkMinutesText: String(tpl.standardWorkMinutesPerDay),
      });
    } catch (err) {
      setLoadFailed(true);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load salary template.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, mode, templateId]);

  useEffect(() => {
    loadExisting().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => setIsScreenFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setIsScreenFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadExisting, navigation]);

  const handleSave = async () => {
    if (saving || isArchivedBusiness || isArchivedTemplate) return;
    setErrorMsg(null);

    if (!templateName.trim()) {
      setErrorMsg('Salary template name is required.');
      return;
    }

    const validatedComp = buildValidatedCompensationPayload(compensation);
    if (!validatedComp.ok) {
      setErrorMsg(validatedComp.error);
      return;
    }

    setSaving(true);
    try {
      const uc = getAppContainer().salaryTemplateUseCases;
      if (mode === 'edit' && templateId) {
        await uc.updateSalaryTemplate(templateId, {
          templateName: templateName.trim(),
          description: description.trim() || null,
          ...validatedComp.payload,
        });
        navigation.goBack();
      } else {
        const created = await uc.createSalaryTemplate({
          templateName: templateName.trim(),
          description: description.trim() || null,
          ...validatedComp.payload,
        });
        navigation.replace('SalaryTemplateDetails', { templateId: created.id });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save salary template.');
    } finally {
      setSaving(false);
    }
  };

  const isReadOnly = isArchivedBusiness || isArchivedTemplate;
  const showFooter = !loading && !loadFailed;

  const stickyFooter = showFooter ? (
    <View style={styles.footerRow}>
      <View style={styles.footerSecondary}>
        <AppButton
          title="Cancel"
          variant="secondary"
          disabled={saving}
          onPress={() => navigation.goBack()}
          testID="template-cancel-btn"
        />
      </View>
      <View style={styles.footerPrimary}>
        <AppButton
          title={
            mode === 'edit' ? `Save (v${currentVersion + 1})` : 'Create Template'
          }
          loading={saving}
          disabled={isReadOnly}
          onPress={() => {
            handleSave().catch(() => undefined);
          }}
          testID="template-save-btn"
        />
      </View>
    </View>
  ) : undefined;

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar
          barStyle="light-content"
          backgroundColor={tokens.colors.primaryGradient[0]}
          translucent={false}
        />
      ) : null}

      <GradientHeader
        title={mode === 'edit' ? 'Edit Salary Template' : 'New Salary Template'}
        subtitle={activeBusinessName ?? 'Business'}
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Go back"
        rightSlot={
          <StatusPill
            label={mode === 'edit' ? `v${currentVersion}` : 'Draft'}
            tone="info"
          />
        }
      />

      <PageSurface
        scrollable={showFooter}
        keyboardAware
        safeBottom
        stickyFooter={stickyFooter}
      >
        {loading ? (
          <View style={{ padding: tokens.spacing.md }}>
            <LoadingSkeleton variant="detail" count={2} />
          </View>
        ) : loadFailed ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="payroll"
              title="Template Unavailable"
              description={errorMsg ?? 'Unable to load this salary template.'}
              actionLabel="Go Back"
              onAction={() => navigation.goBack()}
            />
          </View>
        ) : (
          <View style={{ gap: tokens.spacing.mdCompact }}>
            {errorMsg ? (
              <ToastBanner
                visible
                tone="error"
                title="Template Validation Error"
                message={errorMsg}
                onDismiss={() => setErrorMsg(null)}
              />
            ) : null}

            {mode === 'edit' ? (
              <ToastBanner
                visible
                tone="info"
                title="Independent Employee Salaries Preserved"
                message={`Saving changes updates this template to v${currentVersion + 1}. Existing employee salaries do NOT change until you explicitly run "Apply Updated Template".`}
              />
            ) : null}

            {isArchivedBusiness ? (
              <ToastBanner
                visible
                tone="warning"
                title="Archived Business (OD-001)"
                message="Templates cannot be created or edited in an archived business."
              />
            ) : isArchivedTemplate ? (
              <ToastBanner
                visible
                tone="warning"
                title="Archived Template"
                message="Archived templates are read-only."
              />
            ) : null}

            <SectionHeader title="Template Identity" />
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.mdCompact }}>
                <AppInput
                  label="Template Name"
                  value={templateName}
                  onChangeText={setTemplateName}
                  placeholder="e.g. Cashier, Manager, Helper"
                  required
                  editable={!isReadOnly && !saving}
                  testID="template-name-input"
                />

                <AppInput
                  label="Description (Optional)"
                  value={description}
                  onChangeText={setDescription}
                  placeholder="e.g. Standard store cashier pay package"
                  multiline
                  editable={!isReadOnly && !saving}
                  testID="template-description-input"
                />
              </View>
            </ListCard>

            <SectionHeader title="Compensation Structure" />
            <ListCard padding="md">
              <CompensationFieldsSection
                currencyCode={activeCurrencyCode}
                disabled={isReadOnly || saving}
                values={compensation}
                onChange={setCompensation}
                testIdPrefix="template"
              />
            </ListCard>
          </View>
        )}
      </PageSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  emptyWrap: {
    flex: 1,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  footerSecondary: {
    flex: 1,
  },
  footerPrimary: {
    flex: 1.5,
  },
});
