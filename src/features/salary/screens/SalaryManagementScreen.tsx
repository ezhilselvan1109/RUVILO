import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  AppInput,
  EmptyState,
  ListCard,
  LoadingSkeleton,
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
    return navigation.addListener('focus', () => {
      loadSummary().catch(() => undefined);
    });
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
            Salary Management
          </Text>
          <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            {activeBusinessName ?? 'Business'} · Templates & Pay
          </Text>
        </View>

        <View style={{ minWidth: 68 }} />
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.md }}>
          <LoadingSkeleton variant="detail" count={2} />
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md, paddingBottom: 32 }}
        >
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

          {/* Section 1: Salary Templates Hub */}
          <ListCard padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                    Salary Templates
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                    {templateCount} active · {currentAssignedTotal} currently on templates (never overwrites custom pay).
                  </Text>
                </View>
                {outdatedCount > 0 ? (
                  <StatusPill label={`${outdatedCount} older version`} tone="warning" />
                ) : (
                  <StatusPill label={`${templateCount} Active`} tone="success" />
                )}
              </View>

              <View style={styles.buttonRow}>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Browse Templates"
                    variant="primary"
                    size="md"
                    onPress={() => navigation.navigate('SalaryTemplateList')}
                    testID="open-salary-templates-btn"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="+ New Template"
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
          <ListCard padding="md">
            <View style={{ gap: 12 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                    Employee Salary Structures
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                    {configuredCount} of {employees.length} employees configured with independent revision history.
                  </Text>
                </View>
              </View>

              <AppInput
                label="Search Employees or Template"
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Name, code, or template name"
                testID="salary-dir-search-input"
              />

              {filteredEmployees.length === 0 ? (
                <EmptyState
                  iconGlyph="₹"
                  title="No Employees Match"
                  description={
                    employees.length === 0
                      ? 'Add employees in Team Directory to configure individual or template salaries.'
                      : 'No employee or template matches your search filter.'
                  }
                />
              ) : (
                <View style={{ gap: 10 }}>
                  {filteredEmployees.map((entry) => {
                    const cur = entry.currentStructure;
                    const statusMeta = getHumanStatusMeta(entry.employee.status);
                    return (
                      <Pressable
                        key={entry.employee.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Manage salary for ${entry.employee.fullName}`}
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
                            borderRadius: tokens.radius.md,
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
                              {entry.employee.fullName} · {entry.employee.employeeCode}
                            </Text>
                            <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                              {entry.employee.roleTitle ?? 'Staff Member'} · {entry.revisionCount}{' '}
                              {entry.revisionCount === 1 ? 'revision' : 'revisions'}
                            </Text>
                          </View>
                          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                        </View>

                        {cur ? (
                          <View style={styles.empFooter}>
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
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
  },
  empRow: {
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  empFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
});
