import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  ConfirmationModal,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AssignSalaryTemplate'>;

export function AssignSalaryTemplateScreen({ route, navigation }: Props) {
  const { templateId, mode } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);

  const [details, setDetails] = useState<SalaryTemplateDetails | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load employees for template assignment.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, templateId, mode]);

  useEffect(() => {
    loadCandidates().catch(() => undefined);
  }, [loadCandidates]);

  const parsedEffectiveDate = useMemo(() => {
    try {
      return parseBusinessDate(effectiveFromDate.trim());
    } catch {
      return null;
    }
  }, [effectiveFromDate]);

  const toggleEmployee = (employeeId: string) => {
    setSelectedIds((prev) =>
      prev.includes(employeeId) ? prev.filter((id) => id !== employeeId) : [...prev, employeeId]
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

  const selectAllActive = () => {
    if (!details) return;
    setSelectedIds(
      details.candidates
        .filter((c) => c.employee.status === 'ACTIVE')
        .map((c) => c.employee.id)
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
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}>
            {mode === 'apply_update' ? 'Apply Updated Template' : 'Assign Salary Template'}
          </Text>
          {tpl ? (
            <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
              {tpl.templateName} (v{tpl.currentVersion})
            </Text>
          ) : null}
        </View>

        <View style={{ minWidth: 68, alignItems: 'flex-end' }}>
          <StatusPill label={`${selectedIds.length} sel`} tone="info" />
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
            title="Template Unavailable"
            description={errorMsg ?? 'Unable to load template details.'}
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

          {/* Proposed Template Banner & Effective Date */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                  Proposed Template Salary
                </Text>
                <StatusPill label={`v${tpl.currentVersion}`} tone="info" />
              </View>
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: 15,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {getSalaryTypeLabel(tpl.salaryType)} · Base{' '}
                {formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode)} · Allow{' '}
                {formatMinorUnits(tpl.allowancesPaise, activeCurrencyCode)} · Ded{' '}
                {formatMinorUnits(tpl.standardDeductionsPaise, activeCurrencyCode)}
              </Text>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                Each selected employee gets an independent copy and new salary revision without modifying finalized payrolls.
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

          {/* Employee Selection List */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                  Select Employees ({details.candidates.length})
                </Text>
                <View style={styles.quickBtnRow}>
                  <AppButton
                    title="Select Active"
                    variant="ghost"
                    size="md"
                    fullWidth={false}
                    onPress={selectAllActive}
                  />
                  <AppButton
                    title="Clear"
                    variant="ghost"
                    size="md"
                    fullWidth={false}
                    onPress={() => setSelectedIds([])}
                  />
                </View>
              </View>

              {details.candidates.length === 0 ? (
                <EmptyState
                  iconGlyph="◎"
                  title="No Employees Available"
                  description="Register active employees in Team Directory before assigning salary templates."
                />
              ) : (
                details.candidates.map((cand) => {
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
                      onPress={() => toggleEmployee(cand.employee.id)}
                      style={[
                        styles.candidateRow,
                        {
                          minHeight: tokens.minTouchTargetDp,
                          backgroundColor: isSelected
                            ? tokens.colors.primarySoft
                            : tokens.colors.surfaceElevated,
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
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              color: tokens.colors.textPrimary,
                              fontSize: 14,
                              fontWeight: '700',
                            }}
                          >
                            {isSelected ? '☑ ' : '☐ '}
                            {cand.employee.fullName} ({cand.employee.employeeCode})
                          </Text>
                          <Text
                            style={{
                              color: tokens.colors.textSecondary,
                              fontSize: 12,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            Current: {currentAmt} → Proposed: {proposedAmt}
                          </Text>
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
                        <Text style={{ color: tokens.colors.error, fontSize: 11 }}>
                          Restriction: {blockingReason}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })
              )}

              <AppButton
                title={
                  mode === 'apply_update'
                    ? `Review & Apply Update (${selectedIds.length})`
                    : `Review & Assign Template (${selectedIds.length})`
                }
                loading={applying}
                disabled={isBlocked || selectedIds.length === 0}
                onPress={handleReviewPress}
                testID="assign-review-btn"
              />
            </View>
          </ListCard>
        </ScrollView>
      )}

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
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickBtnRow: {
    flexDirection: 'row',
    gap: 4,
  },
  candidateRow: {
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
});
