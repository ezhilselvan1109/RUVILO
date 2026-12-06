import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  EmployeeRecord,
  EmployeeRosterCounts,
  EmployeeStatus,
} from '@features/employees/domain/employeePolicy';
import {
  AppButton,
  AppIcon,
  AppInput,
  EmployeeRow,
  EmptyState,
  FilterChipGroup,
  ListCard,
  LoadingSkeleton,
  SectionHeader,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type StatusFilter = 'ALL' | EmployeeStatus;

export function EmployeeDirectoryScreen({
  refreshTrigger = 0,
  onAddEmployee,
  onSelectEmployee,
  onOpenDailyAttendance,
  onOpenAttendanceHistory,
  onOpenSalaryManagement,
  onOpenSalaryAdvances,
  onOpenPayroll,
  onManageBusinesses,
}: {
  refreshTrigger?: number;
  onAddEmployee: () => void;
  onSelectEmployee: (employeeId: string) => void;
  onOpenDailyAttendance: () => void;
  onOpenAttendanceHistory: () => void;
  onOpenSalaryManagement: () => void;
  onOpenSalaryAdvances: () => void;
  onOpenPayroll: () => void;
  onManageBusinesses: () => void;
}) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [counts, setCounts] = useState<EmployeeRosterCounts>({ total: 0, active: 0, inactive: 0 });
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Reset search/filter whenever tenant switches so no stale query survives switch (`FR-OWNER-004`/`FR-BUSINESS-003`).
  useEffect(() => {
    setSearchQuery('');
    setStatusFilter('ACTIVE');
  }, [activeOwnerId, activeBusinessId]);

  const loadDirectory = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setEmployees([]);
      setCounts({ total: 0, active: 0, inactive: 0 });
      setIsArchivedBusiness(false);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const [biz, rosterCounts, list] = await Promise.all([
        container.businessUseCases.getActiveBusiness(),
        container.employeeUseCases.getRosterCounts(),
        container.employeeUseCases.listEmployees({
          status: statusFilter,
          searchQuery,
        }),
      ]);
      setIsArchivedBusiness(biz?.status === 'ARCHIVED');
      setCounts(rosterCounts);
      setEmployees(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load employees.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, statusFilter, searchQuery]);

  useEffect(() => {
    loadDirectory().catch(() => undefined);
  }, [loadDirectory, refreshTrigger]);

  if (!activeBusinessId) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: tokens.colors.background,
          padding: tokens.spacing.md,
          justifyContent: 'center',
        }}
      >
        <EmptyState
          title="No Active Business"
          description="Select or create a business workspace first before registering employees."
          actionLabel="Select / Create Business"
          onAction={onManageBusinesses}
        />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: tokens.colors.background }]}>
      {/* Compact pinned directory header, search, and filter controls matching `Purple Employee Directory and Profile UI.png` */}
      <View
        style={[
          styles.topControls,
          {
            paddingHorizontal: tokens.spacing.md,
            paddingTop: tokens.spacing.mdCompact,
            paddingBottom: tokens.spacing.sm,
            backgroundColor: tokens.colors.surface,
            borderBottomColor: tokens.colors.divider,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerTitleWrap}>
            <View
              style={[
                styles.headerIconBox,
                {
                  backgroundColor: tokens.colors.primarySoft,
                  borderRadius: tokens.radius.small,
                },
              ]}
            >
              <AppIcon name="users" size={18} color={tokens.colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={1}
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.h3.fontSize,
                  lineHeight: tokens.typography.h3.lineHeight,
                  fontWeight: tokens.typography.h3.fontWeight,
                }}
              >
                Employees
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  color: tokens.colors.textSecondary,
                  fontSize: tokens.typography.captionSm.fontSize,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {activeBusinessName ?? 'Business'} · {counts.active} Active · {counts.inactive} Inactive
              </Text>
            </View>
          </View>

          <AppButton
            title="Add Employee"
            leftIcon="plus"
            size="md"
            fullWidth={false}
            disabled={isArchivedBusiness}
            onPress={onAddEmployee}
            testID="add-employee-btn"
          />
        </View>

        <AppInput
          label="Search Employees"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search employee (name, code, role, phone)..."
          leftAdornment={<AppIcon name="search" size={18} color={tokens.colors.textMuted} />}
          rightAdornment={
            searchQuery.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear employee search"
                onPress={() => setSearchQuery('')}
                style={[
                  styles.clearBtn,
                  {
                    minWidth: tokens.minTouchTargetDp,
                    minHeight: tokens.minTouchTargetDp,
                  },
                ]}
              >
                <AppIcon name="close" size={16} color={tokens.colors.textMuted} />
              </Pressable>
            ) : undefined
          }
          testID="employee-search-input"
        />

        <FilterChipGroup<StatusFilter>
          value={statusFilter}
          onChange={setStatusFilter}
          testID="employee-status-filters"
          options={[
            { label: 'All', value: 'ALL', count: counts.total, testID: 'emp-filter-all' },
            { label: 'Active', value: 'ACTIVE', count: counts.active, testID: 'emp-filter-active' },
            {
              label: 'Inactive',
              value: 'INACTIVE',
              count: counts.inactive,
              testID: 'emp-filter-inactive',
            },
          ]}
        />
      </View>

      <FlatList
        data={loading ? [] : employees}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: tokens.spacing.md,
          paddingTop: tokens.spacing.sm,
          paddingBottom: tokens.spacing.xl,
          gap: tokens.spacing.sm,
        }}
        initialNumToRender={16}
        maxToRenderPerBatch={20}
        windowSize={9}
        ListHeaderComponent={
          <View style={{ gap: tokens.spacing.sm }}>
            {isArchivedBusiness ? (
              <ToastBanner
                visible
                tone="warning"
                title="Archived Business (Read-Only)"
                message="Adding or editing employees is disabled on archived businesses (OD-001)."
              />
            ) : null}

            {errorMsg ? (
              <ToastBanner
                visible
                tone="error"
                title="Directory Error"
                message={errorMsg}
                onDismiss={() => setErrorMsg(null)}
              />
            ) : null}

            {/* Roster summary tiles (`Total`, `Active`, `Inactive`) matching reference density */}
            <View style={styles.rosterStatsRow} testID="employee-roster-summary">
              <View
                accessible
                accessibilityLabel={`Total employees ${counts.total}`}
                style={[
                  styles.rosterStatTile,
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
                  {counts.total}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    color: tokens.colors.textSecondary,
                    fontSize: tokens.typography.captionSm.fontSize,
                    fontWeight: '600',
                  }}
                >
                  Total
                </Text>
              </View>

              <View
                accessible
                accessibilityLabel={`Active employees ${counts.active}`}
                style={[
                  styles.rosterStatTile,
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
                  {counts.active}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    color: tokens.colors.success,
                    fontSize: tokens.typography.captionSm.fontSize,
                    fontWeight: '600',
                  }}
                >
                  Active
                </Text>
              </View>

              <View
                accessible
                accessibilityLabel={`Inactive employees ${counts.inactive}`}
                style={[
                  styles.rosterStatTile,
                  {
                    backgroundColor: tokens.colors.surfaceElevated,
                    borderColor: tokens.colors.border,
                    borderRadius: tokens.radius.medium,
                  },
                ]}
              >
                <AppIcon name="user" size={16} color={tokens.colors.textMuted} />
                <Text
                  style={{
                    color: tokens.colors.textPrimary,
                    fontSize: tokens.typography.bodyLg.fontSize,
                    fontWeight: '700',
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {counts.inactive}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    color: tokens.colors.textSecondary,
                    fontSize: tokens.typography.captionSm.fontSize,
                    fontWeight: '600',
                  }}
                >
                  Inactive
                </Text>
              </View>
            </View>

            {/* Quick Team Module Workflows */}
            <ListCard padding="md" testID="employee-team-workflows-card">
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="Team Workflows"
                  subtitle="Attendance, salary templates, advances & payroll"
                />

                <View style={styles.workflowGrid}>
                  <View style={styles.workflowBtnItem}>
                    <AppButton
                      title="Daily Attendance"
                      leftIcon="calendar"
                      variant="primary"
                      size="md"
                      onPress={onOpenDailyAttendance}
                      testID="open-daily-attendance-btn"
                    />
                  </View>
                  <View style={styles.workflowBtnItem}>
                    <AppButton
                      title="Attendance History"
                      leftIcon="chart"
                      variant="secondary"
                      size="md"
                      onPress={onOpenAttendanceHistory}
                      testID="open-attendance-history-btn"
                    />
                  </View>
                  <View style={styles.workflowBtnItem}>
                    <AppButton
                      title="Salary & Templates"
                      leftIcon="sliders"
                      variant="outline"
                      size="md"
                      onPress={onOpenSalaryManagement}
                      testID="open-salary-management-btn"
                    />
                  </View>
                  <View style={styles.workflowBtnItem}>
                    <AppButton
                      title="Salary Advances"
                      leftIcon="wallet"
                      variant="outline"
                      size="md"
                      onPress={onOpenSalaryAdvances}
                      testID="open-salary-advances-btn"
                    />
                  </View>
                </View>

                <AppButton
                  title="Payroll & Salary Slips"
                  leftIcon="payroll"
                  variant="secondary"
                  size="md"
                  onPress={onOpenPayroll}
                  testID="open-payroll-periods-btn"
                />
              </View>
            </ListCard>

            <SectionHeader
              title="Staff Roster"
              subtitle={loading ? 'Loading offline records...' : `${employees.length} shown`}
            />

            {loading ? <LoadingSkeleton variant="listRow" count={4} /> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? null : (
            <EmptyState
              title={
                counts.total === 0
                  ? 'No Employees Registered Yet'
                  : searchQuery.trim()
                    ? 'No Matching Employees'
                    : `No ${statusFilter === 'ACTIVE' ? 'Active' : 'Inactive'} Employees`
              }
              description={
                counts.total === 0
                  ? 'Register your team offline to enable daily attendance, salary configuration, advances, and payroll.'
                  : 'Try adjusting the search text or status filter.'
              }
              actionLabel={counts.total === 0 && !isArchivedBusiness ? 'Add First Employee' : undefined}
              onAction={counts.total === 0 && !isArchivedBusiness ? onAddEmployee : undefined}
              secondaryActionLabel={searchQuery.trim() || statusFilter !== 'ALL' ? 'Show All Staff' : undefined}
              onSecondaryAction={
                searchQuery.trim() || statusFilter !== 'ALL'
                  ? () => {
                      setSearchQuery('');
                      setStatusFilter('ALL');
                    }
                  : undefined
              }
            />
          )
        }
        renderItem={({ item }) => {
          const statusMeta = getHumanStatusMeta(item.status);
          let displayJoin = item.joiningDate as string;
          try {
            displayJoin = formatDisplayIsoDate(item.joiningDate);
          } catch {
            displayJoin = item.joiningDate;
          }
          return (
            <EmployeeRow
              employeeCode={item.employeeCode}
              fullName={item.fullName}
              subtitle={`${item.roleTitle ?? 'Staff Member'} · Joined ${displayJoin}`}
              metadataLine={item.phone ?? undefined}
              statusLabel={statusMeta.label}
              statusTone={statusMeta.tone}
              inactive={item.status === 'INACTIVE'}
              onPress={() => onSelectEmployee(item.id)}
              testID={`employee-row-${item.employeeCode}`}
            />
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topControls: {
    gap: 10,
    borderBottomWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 160,
  },
  headerIconBox: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
  },
  rosterStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rosterStatTile: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 2,
  },
  workflowGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  workflowBtnItem: {
    flexGrow: 1,
    minWidth: 150,
  },
});
