import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { parseBusinessDate, todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import { getSalaryTypeLabel } from '@features/salary/domain/salaryPolicy';
import {
  getCandidateEffectiveDateBlockingReason,
  type SalaryTemplateDetails,
} from '@features/salary/domain/salaryTemplatePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  CodeBadge,
  ConfirmationModal,
  DatePickerField,
  EmptyState,
  FilterChipGroup,
  GradientHeader,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AssignSalaryTemplate'>;

type CandidateFilter = 'ALL' | 'UNASSIGNED' | 'ASSIGNED';

export function AssignSalaryTemplateScreen({ route, navigation }: Props) {
  const { templateId, mode } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true,
  );
  const [details, setDetails] = useState<SalaryTemplateDetails | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [candidateFilter, setCandidateFilter] = useState<CandidateFilter>('ALL');
  const [effectiveFromDate, setEffectiveFromDate] = useState<string>(todayLocalBusinessDate());
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCandidates = useCallback(async () => {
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
      if (mode === 'apply_update') {
        const preselected = loaded.candidates
          .filter((c) => c.employee.status === 'ACTIVE' && c.isOutdatedTemplateVersion)
          .map((c) => c.employee.id);
        setSelectedIds(preselected);
      } else {
        setSelectedIds([]);
      }
    } catch (err) {
      setDetails(null);
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load employees for template assignment.',
      );
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, templateId, mode]);

  useEffect(() => {
    loadCandidates().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => setIsScreenFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setIsScreenFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadCandidates, navigation]);

  const parsedEffectiveDate = useMemo(() => {
    try {
      return parseBusinessDate(effectiveFromDate.trim());
    } catch {
      return null;
    }
  }, [effectiveFromDate]);

  const toggleEmployee = (employeeId: string) => {
    setSelectedIds((prev) =>
      prev.includes(employeeId) ? prev.filter((id) => id !== employeeId) : [...prev, employeeId],
    );
  };

  const selectedCandidates = useMemo(() => {
    if (!details) return [];
    const selectedSet = new Set(selectedIds);
    return details.candidates.filter((c) => selectedSet.has(c.employee.id));
  }, [details, selectedIds]);

  const blockingReasonsForSelected = useMemo(() => {
    if (!parsedEffectiveDate) return ['Select a valid Effective From date.'];
    const issues: string[] = [];
    for (const candidate of selectedCandidates) {
      const reason = getCandidateEffectiveDateBlockingReason(candidate, parsedEffectiveDate);
      if (reason) {
        issues.push(`${candidate.employee.fullName} (${candidate.employee.employeeCode}): ${reason}`);
      }
    }
    return issues;
  }, [selectedCandidates, parsedEffectiveDate]);

  const filteredCandidates = useMemo(() => {
    if (!details) return [];
    const needle = searchQuery.trim().toLowerCase();
    return details.candidates.filter((cand) => {
      if (candidateFilter === 'UNASSIGNED' && cand.usesThisTemplate) return false;
      if (candidateFilter === 'ASSIGNED' && !cand.usesThisTemplate) return false;
      if (!needle) return true;
      return (
        cand.employee.fullName.toLowerCase().includes(needle) ||
        cand.employee.employeeCode.toLowerCase().includes(needle)
      );
    });
  }, [details, searchQuery, candidateFilter]);

  const selectAllActive = () => {
    if (!details) return;
    setSelectedIds(
      details.candidates
        .filter((c) => c.employee.status === 'ACTIVE')
        .map((c) => c.employee.id),
    );
  };

  const executeApply = async () => {
    if (!details || applying) return;
    setApplying(true);
    setErrorMsg(null);
    try {
      const uc = getAppContainer().salaryTemplateUseCases;
      if (mode === 'apply_update') {
        await uc.applyUpdatedSalaryTemplate({
          templateId: details.template.id,
          employeeIds: selectedIds,
          effectiveFromDate,
        });
      } else {
        await uc.assignSalaryTemplate({
          templateId: details.template.id,
          employeeIds: selectedIds,
          effectiveFromDate,
        });
      }
      navigation.goBack();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to apply salary template.');
    } finally {
      setApplying(false);
    }
  };

  const handleReviewPress = () => {
    setErrorMsg(null);
    if (selectedIds.length === 0) {
      setErrorMsg('Select at least one active employee.');
      return;
    }
    if (blockingReasonsForSelected.length > 0) {
      setErrorMsg(blockingReasonsForSelected[0]);
      return;
    }
    setConfirmOpen(true);
  };

  const tpl = details?.template ?? null;
  const isBlocked = Boolean(details?.isArchivedBusiness || tpl?.status === 'ARCHIVED');

  const confirmationSummary = useMemo(() => {
    if (!tpl) return '';
    const previewLines = selectedCandidates.slice(0, 4).map((cand) => {
      const prevAmt = cand.currentStructure
        ? formatMinorUnits(cand.currentStructure.baseAmountPaise, activeCurrencyCode)
        : 'Unconfigured';
      const nextAmt = formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode);
      return `• ${cand.employee.fullName}: ${prevAmt} -> ${nextAmt}`;
    });
    if (selectedCandidates.length > 4) {
      previewLines.push(`• + ${selectedCandidates.length - 4} more employees`);
    }
    return `Template: ${tpl.templateName} (v${tpl.currentVersion}) · ${getSalaryTypeLabel(tpl.salaryType)} Base ${formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode)}\nEffective From: ${formatDisplayIsoDate(effectiveFromDate)}\n\nCreates an independent salary revision for ${selectedCandidates.length} selected ${selectedCandidates.length === 1 ? 'employee' : 'employees'} without modifying finalized payroll records:\n${previewLines.join('\n')}`;
  }, [tpl, selectedCandidates, activeCurrencyCode, effectiveFromDate]);

  const showFooter = !loading && Boolean(details && tpl);

  const stickyFooter = showFooter ? (
    <View style={styles.footerBar}>
      <View style={styles.footerSummary}>
        <Text
          style={{
            color: tokens.colors.textPrimary,
            fontSize: tokens.typography.body.fontSize,
            fontWeight: '700',
            fontVariant: ['tabular-nums'],
          }}
        >
          {selectedIds.length} Selected
        </Text>
        <Text
          numberOfLines={1}
          style={{
            color:
              blockingReasonsForSelected.length > 0
                ? tokens.colors.error
                : tokens.colors.textMuted,
            fontSize: tokens.typography.overlineXs.fontSize,
          }}
        >
          {blockingReasonsForSelected.length > 0
            ? `${blockingReasonsForSelected.length} date restriction`
            : `Effective ${formatDisplayIsoDate(effectiveFromDate)}`}
        </Text>
      </View>
      <View style={styles.footerAction}>
        <AppButton
          title={
            mode === 'apply_update'
              ? `Apply Update (${selectedIds.length})`
              : `Review & Assign (${selectedIds.length})`
          }
          loading={applying}
          disabled={isBlocked || selectedIds.length === 0}
          onPress={handleReviewPress}
          testID="assign-review-btn"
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
        title={mode === 'apply_update' ? 'Apply Updated Template' : 'Assign Salary Template'}
        subtitle={
          tpl ? `${tpl.templateName} (v${tpl.currentVersion})` : 'Select employees'
        }
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Go back"
        rightSlot={<StatusPill label={`${selectedIds.length} sel`} tone="info" />}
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
        ) : !details || !tpl ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="payroll"
              title="Template Unavailable"
              description={errorMsg ?? 'Unable to load template details.'}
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
                title="Cannot Apply Template"
                message={errorMsg}
                onDismiss={() => setErrorMsg(null)}
              />
            ) : null}

            {isBlocked ? (
              <ToastBanner
                visible
                tone="warning"
                title="Assignment Blocked"
                message={
                  details.isArchivedBusiness
                    ? 'Archived businesses are strictly read-only (OD-001).'
                    : 'Archived templates cannot be newly assigned or applied.'
                }
              />
            ) : null}

            <SectionHeader title="Proposed Template Salary" />
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.sm }}>
                <View style={styles.rowBetween}>
                  <View style={styles.titleRow}>
                    <CodeBadge code={`v${tpl.currentVersion}`} />
                    <Text
                      numberOfLines={1}
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.h3.fontSize,
                        fontWeight: '700',
                        flexShrink: 1,
                      }}
                    >
                      {tpl.templateName}
                    </Text>
                  </View>
                  <StatusPill label={getSalaryTypeLabel(tpl.salaryType)} tone="info" />
                </View>

                <View
                  style={[
                    styles.metricsBand,
                    {
                      backgroundColor: tokens.colors.surfaceAlt,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.sm,
                    },
                  ]}
                >
                  <View style={styles.metricCell}>
                    <Text
                      style={[
                        styles.metricLabel,
                        { color: tokens.colors.textMuted, fontSize: tokens.typography.overlineXs.fontSize },
                      ]}
                    >
                      Base
                    </Text>
                    <Text
                      style={[
                        styles.metricValue,
                        { color: tokens.colors.textPrimary, fontSize: tokens.typography.bodySmall.fontSize },
                      ]}
                    >
                      {formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode)}
                    </Text>
                  </View>
                  <View style={styles.metricCell}>
                    <Text
                      style={[
                        styles.metricLabel,
                        { color: tokens.colors.textMuted, fontSize: tokens.typography.overlineXs.fontSize },
                      ]}
                    >
                      Allowances
                    </Text>
                    <Text
                      style={[
                        styles.metricValue,
                        { color: tokens.colors.success, fontSize: tokens.typography.bodySmall.fontSize },
                      ]}
                    >
                      +{formatMinorUnits(tpl.allowancesPaise, activeCurrencyCode)}
                    </Text>
                  </View>
                  <View style={styles.metricCell}>
                    <Text
                      style={[
                        styles.metricLabel,
                        { color: tokens.colors.textMuted, fontSize: tokens.typography.overlineXs.fontSize },
                      ]}
                    >
                      Deductions
                    </Text>
                    <Text
                      style={[
                        styles.metricValue,
                        { color: tokens.colors.error, fontSize: tokens.typography.bodySmall.fontSize },
                      ]}
                    >
                      -{formatMinorUnits(tpl.standardDeductionsPaise, activeCurrencyCode)}
                    </Text>
                  </View>
                </View>

                <Text
                  style={{
                    color: tokens.colors.textMuted,
                    fontSize: tokens.typography.captionSm.fontSize,
                  }}
                >
                  Each selected employee gets an independent copy and new salary revision without
                  modifying finalized payrolls.
                </Text>

                <DatePickerField
                  label="Effective From Date"
                  valueIsoDate={effectiveFromDate}
                  onChangeIsoDate={setEffectiveFromDate}
                  disabled={isBlocked || applying}
                  required
                  testID="assign-template-effective-date"
                />
              </View>
            </ListCard>

            <SectionHeader title={`Select Employees (${details.candidates.length})`} />
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.sm }}>
                <AppInput
                  label="Filter Employees"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search by employee name or code"
                  leftAdornment={<AppIcon name="search" size={18} color={tokens.colors.textMuted} />}
                  testID="assign-search-input"
                />

                <FilterChipGroup
                  testID="assign-filter-group"
                  value={candidateFilter}
                  onChange={setCandidateFilter}
                  options={[
                    { value: 'ALL', label: 'All', testID: 'assign-filter-ALL' },
                    { value: 'UNASSIGNED', label: 'Unassigned', testID: 'assign-filter-UNASSIGNED' },
                    { value: 'ASSIGNED', label: 'Assigned', testID: 'assign-filter-ASSIGNED' },
                  ]}
                />

                <View style={styles.quickBtnRow}>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Select Active"
                      variant="secondary"
                      size="md"
                      disabled={isBlocked}
                      onPress={selectAllActive}
                      testID="assign-select-active-btn"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Clear Selection"
                      variant="ghost"
                      size="md"
                      disabled={selectedIds.length === 0}
                      onPress={() => setSelectedIds([])}
                      testID="assign-clear-btn"
                    />
                  </View>
                </View>

                {filteredCandidates.length === 0 ? (
                  <EmptyState
                    icon="users"
                    title={
                      details.candidates.length === 0
                        ? 'No Employees Available'
                        : 'No Matching Employees'
                    }
                    description={
                      details.candidates.length === 0
                        ? 'Register active employees in Team Directory before assigning salary templates.'
                        : 'Try clearing your search or status filter.'
                    }
                  />
                ) : (
                  filteredCandidates.map((cand) => {
                    const isSelected = selectedIds.includes(cand.employee.id);
                    const isInactive = cand.employee.status === 'INACTIVE';
                    const blockingReason = parsedEffectiveDate
                      ? getCandidateEffectiveDateBlockingReason(cand, parsedEffectiveDate)
                      : null;
                    const currentAmt = cand.currentStructure
                      ? formatMinorUnits(cand.currentStructure.baseAmountPaise, activeCurrencyCode)
                      : 'Not configured';
                    const proposedAmt = formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode);

                    return (
                      <Pressable
                        key={cand.employee.id}
                        disabled={isInactive || isBlocked}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: isSelected, disabled: isInactive || isBlocked }}
                        accessibilityLabel={`Select ${cand.employee.fullName}`}
                        testID={`assign-candidate-${cand.employee.id}`}
                        onPress={() => toggleEmployee(cand.employee.id)}
                        style={({ pressed }) => [
                          styles.candidateRow,
                          {
                            minHeight: tokens.minTouchTargetDp,
                            backgroundColor: isSelected
                              ? tokens.colors.primarySoft
                              : pressed && !isInactive && !isBlocked
                                ? tokens.colors.surfacePressed
                                : tokens.colors.surfaceAlt,
                            borderColor: isSelected
                              ? tokens.colors.borderFocus
                              : blockingReason && isSelected
                                ? tokens.colors.error
                                : tokens.colors.border,
                            borderRadius: tokens.radius.md,
                            opacity: isInactive ? 0.55 : 1,
                          },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <View style={styles.candidateLeft}>
                            <View
                              style={[
                                styles.checkboxBox,
                                {
                                  borderColor: isSelected
                                    ? tokens.colors.primary
                                    : tokens.colors.border,
                                  backgroundColor: isSelected
                                    ? tokens.colors.primary
                                    : tokens.colors.surface,
                                  borderRadius: tokens.radius.xs,
                                },
                              ]}
                            >
                              {isSelected ? (
                                <AppIcon
                                  name="check"
                                  size={14}
                                  color={tokens.colors.primaryText}
                                  strokeWidth={2.5}
                                />
                              ) : null}
                            </View>
                            <View style={{ flex: 1, gap: 4 }}>
                              <View style={styles.titleRow}>
                                <CodeBadge
                                  code={cand.employee.employeeCode}
                                  inactive={isInactive}
                                />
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
                              <Text
                                style={{
                                  color: tokens.colors.textSecondary,
                                  fontSize: tokens.typography.captionSm.fontSize,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                Current: {currentAmt} → Proposed: {proposedAmt}
                              </Text>
                            </View>
                          </View>

                          <StatusPill
                            label={
                              isInactive
                                ? 'Inactive'
                                : cand.isOutdatedTemplateVersion
                                  ? 'Update Ready'
                                  : cand.usesThisTemplate
                                    ? `On v${cand.currentStructure?.sourceTemplateVersion ?? 1}`
                                    : cand.currentStructure?.sourceTemplateName
                                      ? cand.currentStructure.sourceTemplateName
                                      : cand.currentStructure
                                        ? 'Custom'
                                        : 'Unset'
                            }
                            tone={
                              isInactive
                                ? 'neutral'
                                : cand.isOutdatedTemplateVersion
                                  ? 'warning'
                                  : cand.usesThisTemplate
                                    ? 'info'
                                    : 'neutral'
                            }
                          />
                        </View>

                        {blockingReason ? (
                          <Text
                            style={{
                              color: tokens.colors.error,
                              fontSize: tokens.typography.overlineXs.fontSize,
                            }}
                          >
                            Restriction: {blockingReason}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })
                )}
              </View>
            </ListCard>
          </View>
        )}
      </PageSurface>

      <ConfirmationModal
        visible={confirmOpen}
        tone="info"
        title={
          mode === 'apply_update'
            ? 'Apply Updated Salary Template?'
            : 'Assign Salary Template to Employees?'
        }
        description={confirmationSummary}
        confirmLabel={
          mode === 'apply_update'
            ? `Apply to ${selectedIds.length} Employee${selectedIds.length === 1 ? '' : 's'}`
            : `Assign to ${selectedIds.length} Employee${selectedIds.length === 1 ? '' : 's'}`
        }
        loading={applying}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          executeApply().catch(() => undefined);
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
  metricsBand: {
    flexDirection: 'row',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  metricCell: {
    flex: 1,
    gap: 2,
  },
  metricLabel: {
    fontWeight: '600',
  },
  metricValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  quickBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  candidateRow: {
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  candidateLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  footerSummary: {
    flex: 0.9,
    gap: 2,
  },
  footerAction: {
    flex: 1.6,
  },
});
