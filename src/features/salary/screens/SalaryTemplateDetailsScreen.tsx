import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import { formatOvertimeSummary } from '@features/salary/components/CompensationFieldsSection';
import {
  formatBpsAsPercentInput,
  formatStandardWorkMinutesLabel,
  getProrationBasisLabel,
  getSalaryTypeLabel,
} from '@features/salary/domain/salaryPolicy';
import type { SalaryTemplateDetails } from '@features/salary/domain/salaryTemplatePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  ConfirmationModal,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryTemplateDetails'>;

export function SalaryTemplateDetailsScreen({ route, navigation }: Props) {
  const { templateId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);

  const [details, setDetails] = useState<SalaryTemplateDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [archiving, setArchiving] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadDetails = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setDetails(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const loaded = await getAppContainer().salaryTemplateUseCases.getTemplateDetails(templateId);
      setDetails(loaded);
    } catch (err) {
      setDetails(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load salary template details.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, templateId]);

  useEffect(() => {
    loadDetails().catch(() => undefined);
    return navigation.addListener('focus', () => {
      loadDetails().catch(() => undefined);
    });
  }, [loadDetails, navigation]);

  const handleArchive = async () => {
    if (archiving || !details) return;
    setArchiving(true);
    setErrorMsg(null);
    try {
      await getAppContainer().salaryTemplateUseCases.archiveSalaryTemplate(details.template.id);
      await loadDetails();
      setSuccessMsg(
        `Template "${details.template.templateName}" archived. Assigned employee salary records remain untouched and independently usable.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to archive salary template.');
    } finally {
      setArchiving(false);
    }
  };

  const tpl = details?.template ?? null;
  const isArchivedTemplate = tpl?.status === 'ARCHIVED';
  const isReadOnly = Boolean(details?.isArchivedBusiness || isArchivedTemplate);
  const assignedEmployees = details?.candidates.filter((c) => c.usesThisTemplate) ?? [];
  const historicalCustomizedEmployees =
    details?.candidates.filter((c) => !c.usesThisTemplate && c.hasHistoricalTemplateUsage) ?? [];

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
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
          <Text numberOfLines={1} style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}>
            {tpl?.templateName ?? 'Template Details'}
          </Text>
          {tpl ? (
            <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
              {getSalaryTypeLabel(tpl.salaryType)} · Version v{tpl.currentVersion}
            </Text>
          ) : null}
        </View>

        <View style={{ minWidth: 68, alignItems: 'flex-end' }}>
          {tpl ? (
            <StatusPill
              label={getHumanStatusMeta(tpl.status).label}
              tone={getHumanStatusMeta(tpl.status).tone}
            />
          ) : null}
        </View>
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md }}>
          <LoadingSkeleton variant="detail" count={2} />
        </View>
      ) : !details || !tpl ? (
        <View style={{ padding: tokens.spacing.md }}>
          <EmptyState
            iconGlyph="₹"
            title="Template Not Found"
            description={errorMsg ?? 'This template is unavailable in the active business workspace.'}
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md, paddingBottom: 32 }}
        >
          {errorMsg ? (
            <ToastBanner
              visible
              tone="error"
              title="Template Action Error"
              message={errorMsg}
              onDismiss={() => setErrorMsg(null)}
            />
          ) : null}

          {successMsg ? (
            <ToastBanner
              visible
              tone="success"
              title="Template Updated"
              message={successMsg}
              onDismiss={() => setSuccessMsg(null)}
            />
          ) : null}

          {details.isArchivedBusiness ? (
            <ToastBanner
              visible
              tone="warning"
              title="Archived Business (OD-001)"
              message="Templates and assignments are strictly read-only on archived businesses."
            />
          ) : isArchivedTemplate ? (
            <ToastBanner
              visible
              tone="warning"
              title="Archived Salary Template"
              message="This template cannot be edited or newly assigned. Existing employee salaries created from it remain intact."
            />
          ) : null}

          {/* Template Specifications */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
                    {tpl.templateName}
                  </Text>
                  {tpl.description ? (
                    <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                      {tpl.description}
                    </Text>
                  ) : null}
                </View>
                <StatusPill label={`v${tpl.currentVersion}`} tone="info" />
              </View>

              <View style={styles.grid}>
                <SpecCell label="Salary Type" value={getSalaryTypeLabel(tpl.salaryType)} />
                <SpecCell
                  label="Base Salary"
                  value={formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode)}
                  tabular
                />
                <SpecCell
                  label="Allowances"
                  value={formatMinorUnits(tpl.allowancesPaise, activeCurrencyCode)}
                  tabular
                />
                <SpecCell
                  label="Std. Deductions"
                  value={formatMinorUnits(tpl.standardDeductionsPaise, activeCurrencyCode)}
                  tabular
                />
                <SpecCell
                  label="Half-Day Ratio"
                  value={`${formatBpsAsPercentInput(tpl.halfDayRatioBps)}% (${tpl.halfDayRatioBps} bps)`}
                  tabular
                />
                <SpecCell
                  label="Overtime Rule"
                  value={formatOvertimeSummary(
                    tpl.overtimeRateType,
                    tpl.overtimeRateValue,
                    activeCurrencyCode
                  )}
                />
                <SpecCell label="Proration Policy" value={getProrationBasisLabel(tpl.prorationMethod)} />
                <SpecCell
                  label="Work Shift / Day"
                  value={formatStandardWorkMinutesLabel(tpl.standardWorkMinutesPerDay)}
                  tabular
                />
                <SpecCell
                  label="Currently Assigned"
                  value={`${details.assignedEmployeeCount} employee${details.assignedEmployeeCount === 1 ? '' : 's'}${details.outdatedAssignmentCount > 0 ? ` (${details.outdatedAssignmentCount} older version)` : ''}`}
                />
                <SpecCell
                  label="Historical · Customized"
                  value={`${details.historicalCustomizedCount} employee${details.historicalCustomizedCount === 1 ? '' : 's'}`}
                />
              </View>

              <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                Created {formatDisplayIsoDate(tpl.createdAtUtc.slice(0, 10))} · Updated{' '}
                {formatDisplayIsoDate(tpl.updatedAtUtc.slice(0, 10))}
                {tpl.archivedAtUtc ? ` · Archived ${formatDisplayIsoDate(tpl.archivedAtUtc.slice(0, 10))}` : ''}
              </Text>
            </View>
          </ListCard>

          {/* Actions Card */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                Template Actions
              </Text>

              <AppButton
                title="Assign to Employees"
                variant="primary"
                disabled={isReadOnly}
                onPress={() =>
                  navigation.navigate('AssignSalaryTemplate', {
                    templateId: tpl.id,
                    mode: 'assign',
                  })
                }
                testID="assign-template-btn"
              />

              {details.outdatedAssignmentCount > 0 || tpl.currentVersion > 1 ? (
                <AppButton
                  title={
                    details.outdatedAssignmentCount > 0
                      ? `Apply Updated Template (${details.outdatedAssignmentCount} older version)`
                      : 'Apply Updated Template'
                  }
                  variant="secondary"
                  disabled={isReadOnly}
                  onPress={() =>
                    navigation.navigate('AssignSalaryTemplate', {
                      templateId: tpl.id,
                      mode: 'apply_update',
                    })
                  }
                  testID="apply-updated-template-btn"
                />
              ) : null}

              <View style={styles.buttonRow}>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Edit Template"
                    variant="secondary"
                    size="md"
                    disabled={isReadOnly}
                    onPress={() =>
                      navigation.navigate('SalaryTemplateForm', {
                        mode: 'edit',
                        templateId: tpl.id,
                      })
                    }
                    testID="edit-template-btn"
                  />
                </View>
                {!isArchivedTemplate ? (
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Archive Template"
                      variant="destructive"
                      size="md"
                      loading={archiving}
                      disabled={details.isArchivedBusiness}
                      onPress={() => setConfirmArchiveOpen(true)}
                      testID="archive-template-btn"
                    />
                  </View>
                ) : null}
              </View>
            </View>
          </ListCard>

          {/* Assigned Employees Preview */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                Currently Assigned Employees ({assignedEmployees.length})
              </Text>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                Only employees whose active salary currently uses this template are counted here. Employees later customized are tracked below as historical only.
              </Text>

              {assignedEmployees.length === 0 ? (
                <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>
                  No employees are currently assigned to this template. Tap &quot;Assign to Employees&quot; above to apply it.
                </Text>
              ) : (
                assignedEmployees.map((cand) => {
                  const cur = cand.currentStructure!;
                  return (
                    <Pressable
                      key={cand.employee.id}
                      accessibilityRole="button"
                      onPress={() =>
                        navigation.navigate('SalaryStructure', { employeeId: cand.employee.id })
                      }
                      style={[
                        styles.assignedRow,
                        {
                          backgroundColor: tokens.colors.surfaceElevated,
                          borderColor: tokens.colors.border,
                          borderRadius: tokens.radius.md,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '700' }}>
                          {cand.employee.fullName} ({cand.employee.employeeCode})
                        </Text>
                        <StatusPill
                          label={
                            cand.isOutdatedTemplateVersion
                              ? `On v${cur.sourceTemplateVersion} · v${tpl.currentVersion} ready`
                              : `Current v${cur.sourceTemplateVersion ?? 1}`
                          }
                          tone={cand.isOutdatedTemplateVersion ? 'warning' : 'success'}
                        />
                      </View>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: 13,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        Base {formatMinorUnits(cur.baseAmountPaise, activeCurrencyCode)} · Effective{' '}
                        {formatDisplayIsoDate(cur.effectiveFromDate)}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </View>
          </ListCard>

          {historicalCustomizedEmployees.length > 0 ? (
            <ListCard padding="md">
              <View style={{ gap: 10 }}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                  Historically Sourced · Customized Later ({historicalCustomizedEmployees.length})
                </Text>
                <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                  These employees previously used this template but now have a custom or different active salary. They are not counted in Currently Assigned.
                </Text>
                {historicalCustomizedEmployees.map((cand) => {
                  const cur = cand.currentStructure;
                  const activeSourceLabel = cur?.sourceTemplateName
                    ? `${cur.sourceTemplateName} v${cur.sourceTemplateVersion ?? 1}`
                    : 'Custom';
                  return (
                    <Pressable
                      key={cand.employee.id}
                      accessibilityRole="button"
                      onPress={() =>
                        navigation.navigate('SalaryStructure', { employeeId: cand.employee.id })
                      }
                      style={[
                        styles.assignedRow,
                        {
                          backgroundColor: tokens.colors.surfaceElevated,
                          borderColor: tokens.colors.border,
                          borderRadius: tokens.radius.md,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '700' }}>
                          {cand.employee.fullName} ({cand.employee.employeeCode})
                        </Text>
                        <StatusPill
                          label={`Historical v${cand.lastUsedTemplateVersion ?? 1} · Now ${activeSourceLabel}`}
                          tone="neutral"
                        />
                      </View>
                      {cur ? (
                        <Text
                          style={{
                            color: tokens.colors.textSecondary,
                            fontSize: 13,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          Active Base {formatMinorUnits(cur.baseAmountPaise, activeCurrencyCode)} · Effective{' '}
                          {formatDisplayIsoDate(cur.effectiveFromDate)}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </ListCard>
          ) : null}
        </ScrollView>
      )}

      <ConfirmationModal
        visible={confirmArchiveOpen}
        tone="warning"
        title={`Archive "${tpl?.templateName ?? 'Template'}"?`}
        description="Archived templates cannot be newly assigned or edited. All existing employee salary structures and revision histories remain completely intact."
        confirmLabel="Archive Template"
        loading={archiving}
        onCancel={() => setConfirmArchiveOpen(false)}
        onConfirm={() => {
          setConfirmArchiveOpen(false);
          handleArchive().catch(() => undefined);
        }}
      />
    </SafeAreaView>
  );
}

function SpecCell({
  label,
  value,
  tabular = false,
}: {
  label: string;
  value: string;
  tabular?: boolean;
}) {
  const { tokens } = useAppTheme();
  return (
    <View style={styles.specCell}>
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>{label}</Text>
      <Text
        style={{
          color: tokens.colors.textPrimary,
          fontSize: 13,
          fontWeight: '600',
          fontVariant: tabular ? ['tabular-nums'] : undefined,
        }}
      >
        {value}
      </Text>
    </View>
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
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  specCell: {
    width: '47%',
    gap: 2,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
  },
  assignedRow: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
});
