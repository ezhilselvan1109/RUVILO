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
  AppInput,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type StatusFilter = 'ALL' | EmployeeStatus;

const STATUS_FILTERS: ReadonlyArray<{ key: StatusFilter; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'INACTIVE', label: 'Inactive' },
];

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'E';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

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
      <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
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
      <View style={[styles.topControls, { paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.md }]}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 20, fontWeight: '700' }}>
              Team Directory
            </Text>
            <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, marginTop: 2 }}>
              {activeBusinessName ?? 'Business'} · {counts.active} Active · {counts.inactive} Inactive
            </Text>
          </View>
          <AppButton
            title="+ Add Employee"
            size="md"
            fullWidth={false}
            disabled={isArchivedBusiness}
            onPress={onAddEmployee}
            testID="add-employee-btn"
          />
        </View>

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

        <AppInput
          label="Search Employees"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Name, code (EMP-001), role, or phone"
          testID="employee-search-input"
        />

        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((f) => {
            const selected = statusFilter === f.key;
            const countLabel =
              f.key === 'ALL' ? counts.total : f.key === 'ACTIVE' ? counts.active : counts.inactive;
            return (
              <Pressable
                key={f.key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter ${f.label} (${countLabel})`}
                onPress={() => setStatusFilter(f.key)}
                style={[
                  styles.filterChip,
                  {
                    minHeight: tokens.minTouchTargetDp,
                    borderRadius: tokens.radius.md,
                    borderColor: selected ? tokens.colors.borderFocus : tokens.colors.border,
                    backgroundColor: selected ? tokens.colors.primarySoft : tokens.colors.surface,
                  },
                ]}
              >
                <Text
                  style={{
                    color: selected ? tokens.colors.primary : tokens.colors.textSecondary,
                    fontSize: 13,
                    fontWeight: selected ? '700' : '600',
                  }}
                >
                  {f.label} ({countLabel})
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.filterRow}>
          <View style={{ flex: 1 }}>
            <AppButton
              title="Daily Attendance"
              variant="secondary"
              size="md"
              onPress={onOpenDailyAttendance}
              testID="open-daily-attendance-btn"
            />
          </View>
          <View style={{ flex: 1 }}>
            <AppButton
              title="Attendance History"
              variant="ghost"
              size="md"
              onPress={onOpenAttendanceHistory}
              testID="open-attendance-history-btn"
            />
          </View>
        </View>

        <View style={styles.filterRow}>
          <View style={{ flex: 1 }}>
            <AppButton
              title="Salary & Templates"
              variant="secondary"
              size="md"
              onPress={onOpenSalaryManagement}
              testID="open-salary-management-btn"
            />
          </View>
          <View style={{ flex: 1 }}>
            <AppButton
              title="Salary Advances"
              variant="outline"
              size="md"
              onPress={onOpenSalaryAdvances}
              testID="open-salary-advances-btn"
            />
          </View>
        </View>
        <AppButton
          title="Payroll & Salary Slips"
          variant="secondary"
          size="md"
          onPress={onOpenPayroll}
          testID="open-payroll-periods-btn"
        />
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
          <LoadingSkeleton variant="listRow" count={4} />
        </View>
      ) : employees.length === 0 ? (
        <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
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
        </View>
      ) : (
        <FlatList
          data={employees}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{
            paddingHorizontal: tokens.spacing.md,
            paddingTop: tokens.spacing.sm,
            paddingBottom: tokens.spacing.xl,
            gap: tokens.spacing.sm,
          }}
          initialNumToRender={16}
          maxToRenderPerBatch={20}
          windowSize={9}
          renderItem={({ item }) => {
            const statusMeta = getHumanStatusMeta(item.status);
            let displayJoin = item.joiningDate as string;
            try {
              displayJoin = formatDisplayIsoDate(item.joiningDate);
            } catch {
              displayJoin = item.joiningDate;
            }
            return (
              <ListCard
                onPress={() => onSelectEmployee(item.id)}
                accessibilityLabel={`${item.fullName}, ${item.employeeCode}, ${statusMeta.label}`}
                padding="md"
              >
                <View style={styles.empRow}>
                  <View
                    style={[
                      styles.avatar,
                      {
                        backgroundColor:
                          item.status === 'ACTIVE'
                            ? tokens.colors.primarySoft
                            : tokens.colors.surfaceElevated,
                        borderColor: tokens.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          item.status === 'ACTIVE'
                            ? tokens.colors.primary
                            : tokens.colors.textMuted,
                        fontWeight: '700',
                        fontSize: 14,
                      }}
                    >
                      {getInitials(item.fullName)}
                    </Text>
                  </View>

                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.nameLine}>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 15,
                          fontWeight: '700',
                          flexShrink: 1,
                        }}
                      >
                        {item.fullName}
                      </Text>
                      <View
                        style={[
                          styles.codeTag,
                          {
                            backgroundColor: tokens.colors.surfaceElevated,
                            borderColor: tokens.colors.border,
                          },
                        ]}
                      >
                        <Text style={{ color: tokens.colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
                          {item.employeeCode}
                        </Text>
                      </View>
                    </View>

                    <Text numberOfLines={1} style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                      {(item.roleTitle ?? 'Staff Member') + ` · Joined ${displayJoin}`}
                    </Text>
                    {item.phone ? (
                      <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                        {item.phone}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.rightCol}>
                    <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                    <Text style={{ color: tokens.colors.textMuted, fontSize: 18 }}>›</Text>
                  </View>
                </View>
              </ListCard>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topControls: { gap: 10, paddingBottom: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterChip: {
    flex: 1,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  empRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  codeTag: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  rightCol: { alignItems: 'flex-end', gap: 4 },
});
