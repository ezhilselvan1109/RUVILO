import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  getSalaryTypeLabel,
  type EmployeeSalaryDirectoryEntry,
} from '@features/salary/domain/salaryPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  CodeBadge,
  EmptyState,
  GradientHeader,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryManagement'>;

export function SalaryManagementScreen({ navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [loading, setLoading] = useState(true);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [employees, setEmployees] = useState<EmployeeSalaryDirectoryEntry[]>([]);
  const [templateCount, setTemplateCount] = useState(0);
  const [currentAssignedTotal, setCurrentAssignedTotal] = useState(0);
  const [outdatedCount, setOutdatedCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSearchQuery('');
  }, [activeOwnerId, activeBusinessId]);

  const loadSummary = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setEmployees([]);
      setTemplateCount(0);
      setCurrentAssignedTotal(0);
      setOutdatedCount(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const [directoryRes, tplRes] = await Promise.all([
        container.salaryUseCases.listEmployeeSalaryDirectory(),
        container.salaryTemplateUseCases.listTemplates({ includeArchived: false }),
      ]);
      setIsArchivedBusiness(directoryRes.isArchivedBusiness);
      setEmployees(directoryRes.items);
      setTemplateCount(tplRes.items.length);
      setCurrentAssignedTotal(
        tplRes.items.reduce((sum, item) => sum + item.assignedEmployeeCount, 0)
      );
      setOutdatedCount(
        tplRes.items.reduce((sum, item) => sum + item.outdatedAssignmentCount, 0)
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load salary management workspace.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId]);

  useEffect(() => {
    loadSummary().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadSummary().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadSummary, navigation]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (entry) =>
        entry.employee.fullName.toLowerCase().includes(q) ||
        entry.employee.employeeCode.toLowerCase().includes(q) ||
        (entry.currentStructure?.sourceTemplateName?.toLowerCase().includes(q) ?? false)
    );
  }, [employees, searchQuery]);

  const configuredCount = useMemo(
    () => employees.filter((entry) => entry.currentStructure !== null).length,
    [employees]
  );

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar barStyle="light-content" backgroundColor={tokens.colors.primaryGradient[0]} />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        overlapBottom
        title="Salary Management"
        subtitle={`${activeBusinessName ?? 'Business'} · Configure salaries, templates & pay`}
        backAccessibilityLabel="Go back"
        onBack={() => navigation.goBack()}
      />

      {loading ? (
        <PageSurface overlapHeader safeBottom>
          <LoadingSkeleton variant="detail" count={2} />
        </PageSurface>
      ) : !activeBusinessId ? (
        <PageSurface scrollable={false} overlapHeader safeBottom>
          <View style={styles.centerWrap}>
            <EmptyState
              title="No Active Business"
              description="Select or create a business workspace before configuring salaries or templates."
              actionLabel="Go Back"
              onAction={() => navigation.goBack()}
            />
          </View>
        </PageSurface>
      ) : (
        <PageSurface scrollable keyboardAware overlapHeader safeBottom>
          {errorMsg ? (
            <ToastBanner
              visible
              tone="error"
              title="Salary Management Error"
              message={errorMsg}
              onDismiss={() => setErrorMsg(null)}
            />
          ) : null}

          {isArchivedBusiness ? (
            <ToastBanner
              visible
              tone="warning"
              title="Archived Business (OD-001)"
              message="Templates and employee salaries are read-only for archived businesses."
            />
          ) : null}

          {/* Summary KPI Row (`Employees`, `Templates`, `Configured`) */}
          <View style={styles.kpiRow} testID="salary-mgmt-kpi-row">
            <View
              style={[
                styles.kpiTile,
                {
                  backgroundColor: tokens.colors.surfaceTint,
                  borderColor: tokens.colors.border,
                  borderRadius: tokens.radius.medium,
                },
              ]}
            >
              <AppIcon name="users" size={16} color={tokens.colors.primary} />
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.bodyLg.fontSize,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {employees.length}
              </Text>
              <Text
                numberOfLines={1}
                style={{ color: tokens.colors.textSecondary, fontSize: 11, fontWeight: '600' }}
              >
                Employees
              </Text>
            </View>

            <View
              style={[
                styles.kpiTile,
                {
                  backgroundColor: tokens.colors.surfaceTint,
                  borderColor: tokens.colors.border,
                  borderRadius: tokens.radius.medium,
                },
              ]}
            >
              <AppIcon name="sliders" size={16} color={tokens.colors.primary} />
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.bodyLg.fontSize,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {templateCount}
              </Text>
              <Text
                numberOfLines={1}
                style={{ color: tokens.colors.textSecondary, fontSize: 11, fontWeight: '600' }}
              >
                Templates
              </Text>
            </View>

            <View
              style={[
                styles.kpiTile,
                {
                  backgroundColor: tokens.colors.successBg,
                  borderColor: tokens.colors.success,
                  borderRadius: tokens.radius.medium,
                },
              ]}
            >
              <AppIcon name="check" size={16} color={tokens.colors.success} />
              <Text
                style={{
                  color: tokens.colors.success,
                  fontSize: tokens.typography.bodyLg.fontSize,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {currentAssignedTotal}
              </Text>
              <Text
                numberOfLines={1}
                style={{ color: tokens.colors.success, fontSize: 11, fontWeight: '600' }}
              >
                On Templates
              </Text>
            </View>
          </View>

          {/* Section 1: Salary Templates Hub */}
          <ListCard padding="md" testID="salary-templates-hub-card">
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Salary Templates"
                subtitle={`${templateCount} active · ${currentAssignedTotal} assigned (custom salaries untouched)`}
                rightSlot={
                  outdatedCount > 0 ? (
                    <StatusPill label={`${outdatedCount} older version`} tone="warning" />
                  ) : (
                    <StatusPill label={`${templateCount} Active`} tone="success" />
                  )
                }
              />

              <View style={styles.buttonRow}>
                <View style={styles.buttonItem}>
                  <AppButton
                    title="Browse Templates"
                    leftIcon="sliders"
                    variant="primary"
                    size="md"
                    onPress={() => navigation.navigate('SalaryTemplateList')}
                    testID="open-salary-templates-btn"
                  />
                </View>
                <View style={styles.buttonItem}>
                  <AppButton
                    title="New Template"
                    leftIcon="plus"
                    variant="secondary"
                    size="md"
                    disabled={isArchivedBusiness}
                    onPress={() => navigation.navigate('SalaryTemplateForm', { mode: 'create' })}
                    testID="quick-new-template-btn"
                  />
                </View>
              </View>
            </View>
          </ListCard>

          {/* Section 2: Employee Salary Structures */}
          <ListCard padding="md" testID="salary-structures-list-card">
            <View style={{ gap: tokens.spacing.sm }}>
              <SectionHeader
                title="Employee Salary Structures"
                subtitle={`${configuredCount} of ${employees.length} employees configured with revision history`}
              />

              <AppInput
                label="Search Employees or Template"
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Name, code, or template name..."
                leftAdornment={<AppIcon name="search" size={18} color={tokens.colors.textMuted} />}
                testID="salary-dir-search-input"
              />

              {filteredEmployees.length === 0 ? (
                <EmptyState
                  title="No Employees Match"
                  description={
                    employees.length === 0
                      ? 'Add employees in Team Directory to configure individual or template salaries.'
                      : 'No employee or template matches your search filter.'
                  }
                />
              ) : (
                <View style={{ gap: tokens.spacing.sm }}>
                  {filteredEmployees.map((entry) => {
                    const cur = entry.currentStructure;
                    const statusMeta = getHumanStatusMeta(entry.employee.status);
                    return (
                      <Pressable
                        key={entry.employee.id}
                        testID={`salary-emp-row-${entry.employee.employeeCode}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Manage salary for ${entry.employee.fullName}, ${entry.employee.employeeCode}`}
                        onPress={() =>
                          navigation.navigate('SalaryStructure', {
                            employeeId: entry.employee.id,
                          })
                        }
                        style={({ pressed }) => [
                          styles.empRow,
                          {
                            minHeight: tokens.minTouchTargetDp,
                            backgroundColor: pressed
                              ? tokens.colors.surfacePressed
                              : tokens.colors.surfaceElevated,
                            borderColor: tokens.colors.border,
                            borderRadius: tokens.radius.medium,
                          },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <CodeBadge
                            code={entry.employee.employeeCode}
                            inactive={entry.employee.status === 'INACTIVE'}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              style={{
                                color: tokens.colors.textPrimary,
                                fontSize: tokens.typography.body.fontSize,
                                fontWeight: '700',
                              }}
                            >
                              {entry.employee.fullName}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={{ color: tokens.colors.textSecondary, fontSize: 12 }}
                            >
                              {entry.employee.roleTitle ?? 'Staff Member'} · {entry.revisionCount}{' '}
                              {entry.revisionCount === 1 ? 'revision' : 'revisions'}
                            </Text>
                          </View>
                          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                          <AppIcon name="chevronRight" size={18} color={tokens.colors.textMuted} />
                        </View>

                        {cur ? (
                          <View
                            style={[
                              styles.empFooter,
                              { borderTopColor: tokens.colors.divider },
                            ]}
                          >
                            <Text
                              style={{
                                color: tokens.colors.textPrimary,
                                fontSize: 13,
                                fontWeight: '700',
                                fontVariant: ['tabular-nums'],
                              }}
                            >
                              {getSalaryTypeLabel(cur.salaryType)} ·{' '}
                              {formatMinorUnits(cur.baseAmountPaise, activeCurrencyCode)} (v
                              {cur.currentVersion}, eff. {formatDisplayIsoDate(cur.effectiveFromDate)})
                            </Text>
                            <StatusPill
                              label={
                                cur.sourceTemplateName
                                  ? `${cur.sourceTemplateName} (v${cur.sourceTemplateVersion ?? 1})`
                                  : 'Custom'
                              }
                              tone={cur.sourceTemplateName ? 'info' : 'neutral'}
                            />
                          </View>
                        ) : (
                          <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                            Salary not configured yet · Tap to configure
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          </ListCard>
        </PageSurface>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  centerWrap: { flex: 1, justifyContent: 'center' },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiTile: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 2,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  buttonItem: {
    flexGrow: 1,
    minWidth: 150,
  },
  empRow: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  empFooter: {
    borderTopWidth: 1,
    paddingTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
});
