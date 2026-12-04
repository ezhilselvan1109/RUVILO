import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  ListCard,
  LoadingSkeleton,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { useKeyboardOverlap } from '@shared/hooks/useKeyboardOverlap';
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
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const { keyboardOverlapPadding, onContainerLayout } = useKeyboardOverlap(true);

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
  }, [loadExisting]);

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

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
      onLayout={onContainerLayout}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: tokens.colors.surface, borderBottomColor: tokens.colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [
            styles.backBtn,
            {
              minHeight: tokens.minTouchTargetDp,
              backgroundColor: pressed ? tokens.colors.surfacePressed : 'transparent',
              borderRadius: tokens.radius.sm,
            },
          ]}
        >
          <Text style={{ color: tokens.colors.primary, fontSize: 15, fontWeight: '600' }}>
            ← Back
          </Text>
        </Pressable>

        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}>
            {mode === 'edit' ? 'Edit Salary Template' : 'New Salary Template'}
          </Text>
        </View>

        <View style={{ minWidth: 68, alignItems: 'flex-end' }}>
          <StatusPill label={mode === 'edit' ? `v${currentVersion}` : 'Draft'} tone="info" />
        </View>
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md }}>
          <LoadingSkeleton variant="detail" count={2} />
        </View>
      ) : loadFailed ? (
        <View style={{ padding: tokens.spacing.md }}>
          <EmptyState
            iconGlyph="₹"
            title="Template Unavailable"
            description={errorMsg ?? 'Unable to load this salary template.'}
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.md,
            paddingBottom: keyboardOverlapPadding + 28,
          }}
        >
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

          <ListCard padding="md">
            <View style={{ gap: 12 }}>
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

              <CompensationFieldsSection
                currencyCode={activeCurrencyCode}
                disabled={isReadOnly || saving}
                values={compensation}
                onChange={setCompensation}
                testIdPrefix="template"
              />

              <AppButton
                title={
                  mode === 'edit'
                    ? `Save Template Changes (v${currentVersion + 1})`
                    : 'Create Salary Template'
                }
                loading={saving}
                disabled={isReadOnly}
                onPress={() => {
                  handleSave().catch(() => undefined);
                }}
                testID="template-save-btn"
              />
            </View>
          </ListCard>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: {
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
});
