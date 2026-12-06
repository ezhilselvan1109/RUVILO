import { useCallback, useEffect, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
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
  AppIcon,
  CodeBadge,
  ConfirmationModal,
  EmptyState,
  GradientHeader,
  IconButton,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryTemplateDetails'>;

type DetailsTab = 'COMPONENTS' | 'ASSIGNED';

export function SalaryTemplateDetailsScreen({ route, navigation }: Props) {
  const { templateId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true,
  );
  const [details, setDetails] = useState<SalaryTemplateDetails | null>(null);
  const [activeTab, setActiveTab] = useState<DetailsTab>('COMPONENTS');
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
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadDetails().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadDetails, navigation]);

  const handleArchive = async () => {
    if (archiving || !details) return;
    setArchiving(true);
    setErrorMsg(null);
    try {
      await getAppContainer().salaryTemplateUseCases.archiveSalaryTemplate(details.template.id);
      await loadDetails();
      setSuccessMsg(
        `Template "${details.template.templateName}" archived. Assigned employee salary records remain untouched and independently usable.`,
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

  const netPackageRefPaise = tpl
    ? toMoneyPaise(
        Number(tpl.baseSalaryPaise) +
          Number(tpl.allowancesPaise) -
          Number(tpl.standardDeductionsPaise),
      )
    : toMoneyPaise(0);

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
        title={tpl?.templateName ?? 'Template Details'}
        subtitle={
          tpl
            ? `${getSalaryTypeLabel(tpl.salaryType)} · Version v${tpl.currentVersion}`
            : 'Salary template'
        }
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Go back"
        rightSlot={
          tpl ? (
            <IconButton
              icon="edit"
              variant="headerTranslucent"
              size="md"
              accessibilityLabel="Edit template"
              disabled={isReadOnly}
              onPress={() =>
                navigation.navigate('SalaryTemplateForm', {
                  mode: 'edit',
                  templateId: tpl.id,
                })
              }
              testID="edit-template-btn"
            />
          ) : undefined
        }
      />

      <PageSurface
        scrollable={!loading && Boolean(details && tpl)}
        safeBottom
      >
        {loading ? (
          <View style={{ padding: tokens.spacing.md }}>
            <LoadingSkeleton variant="detail" count={2} />
          </View>
        ) : !details || !tpl ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="payroll"
              title="Template Not Found"
              description={errorMsg ?? 'This template is unavailable in the active business workspace.'}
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

            {/* Summary Strip */}
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.sm }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={styles.titleRow}>
                      <CodeBadge code={`v${tpl.currentVersion}`} />
                      <StatusPill
                        label={getHumanStatusMeta(tpl.status).label}
                        tone={getHumanStatusMeta(tpl.status).tone}
                      />
                    </View>
                    {tpl.description ? (
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.bodySmall.fontSize,
                        }}
                      >
                        {tpl.description}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={styles.kpiRow}>
                  <View
                    style={[
                      styles.kpiTile,
                      {
                        backgroundColor: tokens.colors.primarySoft,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: tokens.colors.textMuted,
                        fontSize: tokens.typography.overlineXs.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      NET PACKAGE
                    </Text>
                    <Text
                      style={[
                        styles.kpiValue,
                        {
                          color: tokens.colors.primary,
                          fontSize: tokens.typography.h3.fontSize,
                        },
                      ]}
                    >
                      {formatMinorUnits(netPackageRefPaise, activeCurrencyCode)}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.kpiTile,
                      {
                        backgroundColor: tokens.colors.infoBg,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: tokens.colors.textMuted,
                        fontSize: tokens.typography.overlineXs.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      ASSIGNED
                    </Text>
                    <Text
                      style={[
                        styles.kpiValue,
                        {
                          color: tokens.colors.info,
                          fontSize: tokens.typography.h3.fontSize,
                        },
                      ]}
                    >
                      {details.assignedEmployeeCount} active
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.kpiTile,
                      {
                        backgroundColor:
                          details.outdatedAssignmentCount > 0
                            ? tokens.colors.warningBg
                            : tokens.colors.surfaceAlt,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: tokens.colors.textMuted,
                        fontSize: tokens.typography.overlineXs.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      OLDER VER.
                    </Text>
                    <Text
                      style={[
                        styles.kpiValue,
                        {
                          color:
                            details.outdatedAssignmentCount > 0
                              ? tokens.colors.warning
                              : tokens.colors.textPrimary,
                          fontSize: tokens.typography.h3.fontSize,
                        },
                      ]}
                    >
                      {details.outdatedAssignmentCount}
                    </Text>
                  </View>
                </View>

                <Text
                  style={{
                    color: tokens.colors.textMuted,
                    fontSize: tokens.typography.overlineXs.fontSize,
                  }}
                >
                  Created {formatDisplayIsoDate(tpl.createdAtUtc.slice(0, 10))} · Updated{' '}
                  {formatDisplayIsoDate(tpl.updatedAtUtc.slice(0, 10))}
                  {tpl.archivedAtUtc
                    ? ` · Archived ${formatDisplayIsoDate(tpl.archivedAtUtc.slice(0, 10))}`
                    : ''}
                </Text>
              </View>
            </ListCard>

            <SegmentedControl
              testID="template-details-tabs"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                {
                  value: 'COMPONENTS',
                  label: 'Components',
                  testID: 'template-tab-components',
                },
                {
                  value: 'ASSIGNED',
                  label: `Assigned (${assignedEmployees.length})`,
                  testID: 'template-tab-assigned',
                },
              ]}
            />

            {activeTab === 'COMPONENTS' ? (
              <ListCard padding="md" testID="template-components-card">
                <SectionHeader title="Compensation Specifications" />
                <View style={{ marginTop: tokens.spacing.xs }}>
                  <KeyValueRow
                    label="Salary Type"
                    value={getSalaryTypeLabel(tpl.salaryType)}
                  />
                  <KeyValueRow
                    label="Base Salary"
                    value={formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode)}
                    boldValue
                  />
                  <KeyValueRow
                    label="Allowances"
                    value={`+${formatMinorUnits(tpl.allowancesPaise, activeCurrencyCode)}`}
                    valueTone="success"
                  />
                  <KeyValueRow
                    label="Std. Deductions"
                    value={`-${formatMinorUnits(tpl.standardDeductionsPaise, activeCurrencyCode)}`}
                    valueTone="danger"
                  />
                  <KeyValueRow
                    label="Net Package Reference"
                    value={formatMinorUnits(netPackageRefPaise, activeCurrencyCode)}
                    valueTone="info"
                    boldValue
                  />
                  <KeyValueRow
                    label="Half-Day Ratio"
                    value={`${formatBpsAsPercentInput(tpl.halfDayRatioBps)}% (${tpl.halfDayRatioBps} bps)`}
                  />
                  <KeyValueRow
                    label="Overtime Rule"
                    value={formatOvertimeSummary(
                      tpl.overtimeRateType,
                      tpl.overtimeRateValue,
                      activeCurrencyCode,
                    )}
                  />
                  <KeyValueRow
                    label="Proration Policy"
                    value={getProrationBasisLabel(tpl.prorationMethod)}
                  />
                  <KeyValueRow
                    label="Work Shift / Day"
                    value={formatStandardWorkMinutesLabel(tpl.standardWorkMinutesPerDay)}
                  />
                  <KeyValueRow
                    label="Historical · Customized"
                    value={`${details.historicalCustomizedCount} employee${details.historicalCustomizedCount === 1 ? '' : 's'}`}
                    showDivider={false}
                  />
                </View>
              </ListCard>
            ) : (
              <View style={{ gap: tokens.spacing.mdCompact }}>
                <ListCard padding="md" testID="template-assigned-card">
                  <View style={{ gap: tokens.spacing.sm }}>
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.h3.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      Currently Assigned Employees ({assignedEmployees.length})
                    </Text>
                    <Text
                      style={{
                        color: tokens.colors.textMuted,
                        fontSize: tokens.typography.captionSm.fontSize,
                      }}
                    >
                      Only employees whose active salary currently uses this template are counted
                      here. Employees later customized are tracked below as historical only.
                    </Text>

                    {assignedEmployees.length === 0 ? (
                      <Text
                        style={{
                          color: tokens.colors.textMuted,
                          fontSize: tokens.typography.bodySmall.fontSize,
                        }}
                      >
                        No employees are currently assigned to this template. Tap &quot;Assign to
                        Employees&quot; below to apply it.
                      </Text>
                    ) : (
                      assignedEmployees.map((cand) => {
                        const cur = cand.currentStructure!;
                        return (
                          <Pressable
                            key={cand.employee.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Open salary structure for ${cand.employee.fullName}`}
                            testID={`template-assigned-row-${cand.employee.id}`}
                            onPress={() =>
                              navigation.navigate('SalaryStructure', {
                                employeeId: cand.employee.id,
                              })
                            }
                            style={({ pressed }) => [
                              styles.assignedRow,
                              {
                                minHeight: tokens.minTouchTargetDp,
                                backgroundColor: pressed
                                  ? tokens.colors.surfacePressed
                                  : tokens.colors.surfaceAlt,
                                borderColor: tokens.colors.border,
                                borderRadius: tokens.radius.md,
                              },
                            ]}
                          >
                            <View style={styles.rowBetween}>
                              <View style={styles.titleRow}>
                                <CodeBadge code={cand.employee.employeeCode} />
                                <Text
                                  numberOfLines={2}
                                  style={{
                                    color: tokens.colors.textPrimary,
                                    fontSize: tokens.typography.body.fontSize,
                                    fontWeight: '700',
                                    flexShrink: 1,
                                  }}
                                >
                                  {cand.employee.fullName}
                                </Text>
                              </View>
                              <StatusPill
                                label={
                                  cand.isOutdatedTemplateVersion
                                    ? `On v${cur.sourceTemplateVersion} · v${tpl.currentVersion} ready`
                                    : `Current v${cur.sourceTemplateVersion ?? 1}`
                                }
                                tone={cand.isOutdatedTemplateVersion ? 'warning' : 'success'}
                              />
                            </View>
                            <View style={styles.rowBetween}>
                              <Text
                                style={{
                                  color: tokens.colors.textSecondary,
                                  fontSize: tokens.typography.captionSm.fontSize,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                Base {formatMinorUnits(cur.baseAmountPaise, activeCurrencyCode)} ·
                                Effective {formatDisplayIsoDate(cur.effectiveFromDate)}
                              </Text>
                              <AppIcon
                                name="chevronRight"
                                size={16}
                                color={tokens.colors.textMuted}
                              />
                            </View>
                          </Pressable>
                        );
                      })
                    )}
                  </View>
                </ListCard>

                {historicalCustomizedEmployees.length > 0 ? (
                  <ListCard padding="md">
                    <View style={{ gap: tokens.spacing.sm }}>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: tokens.typography.h3.fontSize,
                          fontWeight: '700',
                        }}
                      >
                        Historically Sourced · Customized Later (
                        {historicalCustomizedEmployees.length})
                      </Text>
                      <Text
                        style={{
                          color: tokens.colors.textMuted,
                          fontSize: tokens.typography.captionSm.fontSize,
                        }}
                      >
                        These employees previously used this template but now have a custom or
                        different active salary. They are not counted in Currently Assigned.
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
                            accessibilityLabel={`Open salary structure for ${cand.employee.fullName}`}
                            onPress={() =>
                              navigation.navigate('SalaryStructure', {
                                employeeId: cand.employee.id,
                              })
                            }
                            style={({ pressed }) => [
                              styles.assignedRow,
                              {
                                minHeight: tokens.minTouchTargetDp,
                                backgroundColor: pressed
                                  ? tokens.colors.surfacePressed
                                  : tokens.colors.surfaceAlt,
                                borderColor: tokens.colors.border,
                                borderRadius: tokens.radius.md,
                              },
                            ]}
                          >
                            <View style={styles.rowBetween}>
                              <View style={styles.titleRow}>
                                <CodeBadge code={cand.employee.employeeCode} inactive />
                                <Text
                                  numberOfLines={2}
                                  style={{
                                    color: tokens.colors.textPrimary,
                                    fontSize: tokens.typography.body.fontSize,
                                    fontWeight: '700',
                                    flexShrink: 1,
                                  }}
                                >
                                  {cand.employee.fullName}
                                </Text>
                              </View>
                              <StatusPill
                                label={`Historical v${cand.lastUsedTemplateVersion ?? 1} · Now ${activeSourceLabel}`}
                                tone="neutral"
                              />
                            </View>
                            {cur ? (
                              <Text
                                style={{
                                  color: tokens.colors.textSecondary,
                                  fontSize: tokens.typography.captionSm.fontSize,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                Active Base {formatMinorUnits(cur.baseAmountPaise, activeCurrencyCode)}{' '}
                                · Effective {formatDisplayIsoDate(cur.effectiveFromDate)}
                              </Text>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  </ListCard>
                ) : null}
              </View>
            )}

            <SectionHeader title="Template Actions" />
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.sm }}>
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

                {!isArchivedTemplate ? (
                  <AppButton
                    title="Archive Template"
                    variant="destructive"
                    size="md"
                    loading={archiving}
                    disabled={details.isArchivedBusiness}
                    onPress={() => setConfirmArchiveOpen(true)}
                    testID="archive-template-btn"
                  />
                ) : null}
              </View>
            </ListCard>
          </View>
        )}
      </PageSurface>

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
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiTile: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 4,
  },
  kpiValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  assignedRow: {
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
});
