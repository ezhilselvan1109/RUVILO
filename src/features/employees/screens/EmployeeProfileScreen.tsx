import { useCallback, useEffect, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import type { EmployeeProfileDetail } from '@features/employees/domain/employeePolicy';
import { getSalaryTypeLabel, type SalaryStructureRecord } from '@features/salary/domain/salaryPolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  CodeBadge,
  ConfirmationModal,
  DatePickerField,
  EmptyState,
  GradientHeader,
  IconButton,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EmployeeProfile'>;

export function EmployeeProfileScreen({ route, navigation }: Props) {
  const { mode: initialMode, employeeId } = route.params;
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [mode, setMode] = useState<'create' | 'view' | 'edit'>(initialMode);
  const [detail, setDetail] = useState<EmployeeProfileDetail | null>(null);
  const [currentSalary, setCurrentSalary] = useState<SalaryStructureRecord | null>(null);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);

  const [fullName, setFullName] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [phone, setPhone] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [joiningDate, setJoiningDate] = useState<string>(todayLocalBusinessDate());
  const [notes, setNotes] = useState('');
  const [exitDate, setExitDate] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'deactivate' | 'reactivate' | null>(null);

  const loadData = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setDetail(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const biz = await container.businessUseCases.getActiveBusiness();
      setIsArchivedBusiness(biz?.status === 'ARCHIVED');

      if (initialMode === 'create' || !employeeId) {
        const suggested = await container.employeeUseCases.suggestNextEmployeeCode();
        setEmployeeCode(suggested);
        setJoiningDate(todayLocalBusinessDate());
        setDetail(null);
        setCurrentSalary(null);
      } else {
        const [loaded, salaryOverview] = await Promise.all([
          container.employeeUseCases.getEmployeeDetail(employeeId),
          container.salaryUseCases.getEmployeeSalaryOverview(employeeId),
        ]);
        setDetail(loaded);
        setCurrentSalary(salaryOverview.currentStructure);
        setFullName(loaded.employee.fullName);
        setEmployeeCode(loaded.employee.employeeCode);
        setPhone(loaded.employee.phone ?? '');
        setRoleTitle(loaded.employee.roleTitle ?? '');
        setJoiningDate(loaded.employee.joiningDate);
        setNotes(loaded.employee.notes ?? '');
        setExitDate(loaded.employee.exitDate ?? '');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load employee profile.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, initialMode, employeeId]);

  useEffect(() => {
    loadData().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadData().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadData, navigation]);

  const handleSave = async () => {
    if (saving || isArchivedBusiness) return;
    if (!fullName.trim()) {
      setErrorMsg('Employee full name is required.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const container = getAppContainer();
      if (mode === 'create') {
        await container.employeeUseCases.createEmployee({
          fullName,
          employeeCode: employeeCode.trim() || null,
          phone: phone.trim() || null,
          roleTitle: roleTitle.trim() || null,
          joiningDate,
          notes: notes.trim() || null,
        });
        navigation.goBack();
      } else if (detail) {
        await container.employeeUseCases.updateEmployee({
          employeeId: detail.employee.id,
          fullName,
          employeeCode,
          phone: phone.trim() || null,
          roleTitle: roleTitle.trim() || null,
          joiningDate,
          notes: notes.trim() || null,
        });
        await loadData();
        setMode('view');
        setSuccessMsg('Employee profile updated cleanly without affecting historical snapshots.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save employee.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!detail || saving || isArchivedBusiness) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const container = getAppContainer();
      if (confirmAction === 'deactivate') {
        await container.employeeUseCases.deactivateEmployee(
          detail.employee.id,
          exitDate.trim() || null
        );
        setSuccessMsg(
          'Employee marked Inactive. All historical attendance, salary, advances, and payroll records remain intact.'
        );
      } else if (confirmAction === 'reactivate') {
        await container.employeeUseCases.reactivateEmployee(detail.employee.id);
        setSuccessMsg('Employee reactivated for future attendance and payroll cycles.');
      }
      setConfirmAction(null);
      await loadData();
    } catch (err) {
      setConfirmAction(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update employee status.');
    } finally {
      setSaving(false);
    }
  };

  const headerTitle =
    mode === 'create'
      ? 'Register Employee'
      : mode === 'edit'
        ? 'Edit Employee Info'
        : 'Employee Profile';

  const headerSubtitle =
    mode === 'view' && detail
      ? `${detail.employee.employeeCode} · ${activeBusinessName ?? 'Business'}`
      : detail
        ? detail.employee.employeeCode
        : `${activeBusinessName ?? 'Business'} · Offline Team Roster`;

  const formStickyFooter =
    mode !== 'view' && !loading && activeBusinessId ? (
      <View style={styles.footerBtnRow}>
        {mode === 'edit' ? (
          <View style={{ flex: 1 }}>
            <AppButton
              title="Cancel"
              variant="outline"
              onPress={() => {
                setErrorMsg(null);
                setMode('view');
                loadData().catch(() => undefined);
              }}
            />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <AppButton
            title={mode === 'create' ? 'Save Employee' : 'Update Profile'}
            leftIcon="check"
            loading={saving}
            disabled={isArchivedBusiness}
            onPress={handleSave}
            testID="emp-save-btn"
          />
        </View>
      </View>
    ) : undefined;

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar barStyle="light-content" backgroundColor={tokens.colors.primaryGradient[0]} />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        overlapBottom
        title={headerTitle}
        subtitle={headerSubtitle}
        backAccessibilityLabel="Go back"
        onBack={() => navigation.goBack()}
        rightSlot={
          mode === 'view' && detail ? (
            <IconButton
              icon="edit"
              variant="headerTranslucent"
              accessibilityLabel="Edit employee details"
              disabled={isArchivedBusiness}
              onPress={() => {
                setSuccessMsg(null);
                setErrorMsg(null);
                setMode('edit');
              }}
              testID="emp-header-edit-btn"
            />
          ) : undefined
        }
      />

      {loading ? (
        <PageSurface overlapHeader safeBottom>
          <LoadingSkeleton variant="detail" count={3} />
        </PageSurface>
      ) : !activeBusinessId ? (
        <PageSurface scrollable={false} overlapHeader safeBottom>
          <View style={styles.centerWrap}>
            <EmptyState
              title="Business Context Cleared"
              description="No active business is selected for this owner."
              actionLabel="Go Back"
              onAction={() => navigation.goBack()}
            />
          </View>
        </PageSurface>
      ) : (
        <PageSurface
          scrollable
          keyboardAware
          overlapHeader
          safeBottom
          stickyFooter={formStickyFooter}
        >
          <ToastBanner
            visible={Boolean(errorMsg)}
            tone="error"
            title="Employee Validation Error"
            message={errorMsg ?? undefined}
            onDismiss={() => setErrorMsg(null)}
          />
          <ToastBanner
            visible={Boolean(successMsg)}
            tone="success"
            title="Saved Offline"
            message={successMsg ?? undefined}
            onDismiss={() => setSuccessMsg(null)}
          />

          {isArchivedBusiness ? (
            <ToastBanner
              visible
              tone="warning"
              title="Archived Business (OD-001)"
              message="This business is archived. Employee profiles are strictly read-only."
            />
          ) : null}

          {mode === 'view' && detail ? (
            <>
              {/* Hero Summary Card (Strictly Text-Only: Name, CodeBadge, Role & Status) */}
              <ListCard padding="md" testID="emp-profile-summary-card">
                <View style={{ gap: tokens.spacing.mdCompact }}>
                  <View style={styles.profileTop}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.codeNameRow}>
                        <CodeBadge
                          code={detail.employee.employeeCode}
                          inactive={detail.employee.status === 'INACTIVE'}
                        />
                        <Text
                          numberOfLines={2}
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: tokens.typography.h2.fontSize,
                            fontWeight: '700',
                            flexShrink: 1,
                          }}
                        >
                          {detail.employee.fullName}
                        </Text>
                      </View>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.bodySmall.fontSize,
                        }}
                      >
                        {(detail.employee.roleTitle ?? 'Staff Member') +
                          ` · ${activeBusinessName ?? 'Business'}`}
                      </Text>
                    </View>
                    <StatusPill
                      label={getHumanStatusMeta(detail.employee.status).label}
                      tone={getHumanStatusMeta(detail.employee.status).tone}
                    />
                  </View>

                  <View style={styles.stripRow}>
                    <View
                      style={[
                        styles.stripCell,
                        {
                          backgroundColor: tokens.colors.surfaceTint,
                          borderColor: tokens.colors.divider,
                          borderRadius: tokens.radius.small,
                        },
                      ]}
                    >
                      <AppIcon name="calendar" size={14} color={tokens.colors.primary} />
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>Joined</Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 12,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatDisplayIsoDate(detail.employee.joiningDate)}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.stripCell,
                        {
                          backgroundColor: tokens.colors.surfaceTint,
                          borderColor: tokens.colors.divider,
                          borderRadius: tokens.radius.small,
                        },
                      ]}
                    >
                      <AppIcon name="payroll" size={14} color={tokens.colors.primary} />
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                        Salary Type
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 12,
                          fontWeight: '700',
                        }}
                      >
                        {currentSalary ? getSalaryTypeLabel(currentSalary.salaryType) : 'Unset'}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.stripCell,
                        {
                          backgroundColor:
                            detail.history.openAdvanceTotalPaise > 0
                              ? tokens.colors.warningBg
                              : tokens.colors.surfaceElevated,
                          borderColor:
                            detail.history.openAdvanceTotalPaise > 0
                              ? tokens.colors.warning
                              : tokens.colors.divider,
                          borderRadius: tokens.radius.small,
                        },
                      ]}
                    >
                      <AppIcon
                        name="wallet"
                        size={14}
                        color={
                          detail.history.openAdvanceTotalPaise > 0
                            ? tokens.colors.warning
                            : tokens.colors.textMuted
                        }
                      />
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>Advances</Text>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 12,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatMinorUnits(
                          toMoneyPaise(detail.history.openAdvanceTotalPaise),
                          activeCurrencyCode
                        )}
                      </Text>
                    </View>
                  </View>
                </View>
              </ListCard>

              {/* Basic Information Card (`KeyValueRow` structured table matching reference) */}
              <ListCard padding="md" testID="emp-basic-info-card">
                <View style={{ gap: tokens.spacing.xs }}>
                  <SectionHeader
                    title="Basic Information"
                    subtitle="Supported offline employee attributes"
                  />
                  <KeyValueRow label="Employee Code" value={detail.employee.employeeCode} />
                  <KeyValueRow label="Full Name" value={detail.employee.fullName} boldValue />
                  <KeyValueRow
                    label="Role / Designation"
                    value={detail.employee.roleTitle ?? 'Staff Member'}
                  />
                  <KeyValueRow
                    label="Phone"
                    value={detail.employee.phone ?? 'Not provided'}
                  />
                  <KeyValueRow
                    label="Joining Date"
                    value={formatDisplayIsoDate(detail.employee.joiningDate)}
                  />
                  <KeyValueRow
                    label="Exit Date"
                    value={
                      detail.employee.exitDate
                        ? formatDisplayIsoDate(detail.employee.exitDate)
                        : detail.employee.status === 'INACTIVE'
                          ? 'Not recorded'
                          : 'Active Roster'
                    }
                    showDivider={Boolean(detail.employee.notes)}
                  />
                  {detail.employee.notes ? (
                    <KeyValueRow label="Notes" value={detail.employee.notes} showDivider={false} />
                  ) : null}

                  <View style={{ marginTop: tokens.spacing.sm }}>
                    <AppButton
                      title="Edit Employee Details"
                      leftIcon="edit"
                      variant="secondary"
                      disabled={isArchivedBusiness}
                      onPress={() => {
                        setSuccessMsg(null);
                        setErrorMsg(null);
                        setMode('edit');
                      }}
                      testID="emp-edit-details-btn"
                    />
                  </View>
                </View>
              </ListCard>

              {/* Historical Records & Linked Modules */}
              <ListCard padding="md" testID="emp-history-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <SectionHeader
                    title="Historical Records & Linked Modules"
                    subtitle="Permanent audit trail across deactivation"
                  />

                  <View style={styles.historyGrid}>
                    <HistoryStat
                      label="Attendance Logs"
                      value={String(detail.history.attendanceCount)}
                    />
                    <HistoryStat
                      label="Salary Revisions"
                      value={String(detail.history.salaryStructureCount)}
                    />
                    <HistoryStat
                      label="Open Advances"
                      value={`${detail.history.openAdvanceCount} (${formatMinorUnits(
                        toMoneyPaise(detail.history.openAdvanceTotalPaise),
                        activeCurrencyCode
                      )})`}
                    />
                    <HistoryStat
                      label="Payroll Slips"
                      value={`${detail.history.finalizedPayrollCount} Finalized / ${detail.history.payrollItemCount} Total`}
                    />
                  </View>

                  <View
                    style={[
                      styles.salarySummaryRow,
                      {
                        backgroundColor: tokens.colors.surfaceTint,
                        borderColor: tokens.colors.border,
                        borderRadius: tokens.radius.medium,
                      },
                    ]}
                  >
                    <View style={styles.salaryTitleRow}>
                      <AppIcon name="payroll" size={16} color={tokens.colors.primary} />
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.captionSm.fontSize,
                          fontWeight: '600',
                        }}
                      >
                        Active Salary Structure
                      </Text>
                    </View>
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.bodySmall.fontSize,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {currentSalary
                        ? `${getSalaryTypeLabel(currentSalary.salaryType)} · ${formatMinorUnits(
                            currentSalary.baseAmountPaise,
                            activeCurrencyCode
                          )} (v${currentSalary.currentVersion}, eff. ${formatDisplayIsoDate(
                            currentSalary.effectiveFromDate
                          )})`
                        : 'Not configured yet'}
                    </Text>
                    {currentSalary ? (
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                        {currentSalary.sourceTemplateName
                          ? `Source Template: ${currentSalary.sourceTemplateName} (v${currentSalary.sourceTemplateVersion ?? 1})`
                          : 'Source: Custom Salary Configuration'}
                      </Text>
                    ) : null}
                  </View>

                  <AppButton
                    title={
                      currentSalary ? 'Revise & View Salary History' : 'Configure Salary Structure'
                    }
                    leftIcon="sliders"
                    variant="primary"
                    size="md"
                    onPress={() =>
                      navigation.navigate('SalaryStructure', {
                        employeeId: detail.employee.id,
                      })
                    }
                    testID="emp-salary-structure-btn"
                  />
                  <AppButton
                    title="View Attendance Log & Monthly Summary"
                    leftIcon="calendar"
                    variant="secondary"
                    size="md"
                    onPress={() =>
                      navigation.navigate('AttendanceHistory', {
                        employeeId: detail.employee.id,
                      })
                    }
                    testID="emp-attendance-history-btn"
                  />
                  <AppButton
                    title={`Manage Salary Advances (${detail.history.openAdvanceCount} Open)`}
                    leftIcon="wallet"
                    variant="outline"
                    size="md"
                    onPress={() =>
                      navigation.navigate('SalaryAdvanceLedger', {
                        employeeId: detail.employee.id,
                      })
                    }
                    testID="emp-manage-advances-btn"
                  />
                  <AppButton
                    title={`View Payroll Slips (${detail.history.finalizedPayrollCount})`}
                    leftIcon="payroll"
                    variant="outline"
                    size="md"
                    onPress={() =>
                      navigation.navigate('PayrollPeriods', {
                        employeeId: detail.employee.id,
                      })
                    }
                    testID="emp-view-payslips-btn"
                  />
                </View>
              </ListCard>

              {/* Employment Status Lifecycle (`FR-EMPLOYEE-003`) */}
              <ListCard padding="md" testID="emp-lifecycle-card">
                <View style={{ gap: tokens.spacing.sm }}>
                  <SectionHeader
                    title="Employment Status Lifecycle"
                    subtitle="Deactivation preserves all history offline"
                  />
                  {detail.employee.status === 'ACTIVE' ? (
                    <>
                      <DatePickerField
                        label="Optional Exit Date (if deactivating)"
                        valueIsoDate={exitDate}
                        onChangeIsoDate={setExitDate}
                        minDate={detail.employee.joiningDate}
                        disabled={isArchivedBusiness || saving}
                      />
                      {exitDate ? (
                        <AppButton
                          title="Clear Exit Date"
                          variant="ghost"
                          size="md"
                          fullWidth={false}
                          disabled={isArchivedBusiness || saving}
                          onPress={() => setExitDate('')}
                        />
                      ) : null}
                      {detail.history.openAdvanceTotalPaise > 0 ? (
                        <ToastBanner
                          visible
                          tone="warning"
                          title="Pending Unrecovered Advances"
                          message={`Employee still owes ${formatMinorUnits(
                            toMoneyPaise(detail.history.openAdvanceTotalPaise),
                            activeCurrencyCode
                          )}. Deactivation will warn you before confirmation without deleting ledger balances.`}
                        />
                      ) : null}
                      <AppButton
                        title="Deactivate Employee"
                        variant="destructive"
                        disabled={isArchivedBusiness || saving}
                        onPress={() => setConfirmAction('deactivate')}
                        testID="emp-deactivate-btn"
                      />
                    </>
                  ) : (
                    <AppButton
                      title="Reactivate Employee"
                      leftIcon="check"
                      variant="primary"
                      disabled={isArchivedBusiness || saving}
                      onPress={() => setConfirmAction('reactivate')}
                      testID="emp-reactivate-btn"
                    />
                  )}
                </View>
              </ListCard>
            </>
          ) : (
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.mdCompact }}>
                <SectionHeader
                  title={mode === 'create' ? 'New Staff Details' : 'Update Staff Details'}
                  subtitle="Stored offline in SQLCipher local database"
                />

                <AppInput
                  label="Full Name"
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="e.g. Kiran Kumar"
                  leftAdornment={<AppIcon name="user" size={18} color={tokens.colors.textMuted} />}
                  required
                  editable={!isArchivedBusiness && !saving}
                  testID="emp-fullname-input"
                />

                <AppInput
                  label="Employee Code (Unique per Business)"
                  value={employeeCode}
                  onChangeText={(txt) => setEmployeeCode(txt.toUpperCase())}
                  placeholder="e.g. EMP-001"
                  required={mode === 'edit'}
                  helperText="Scoped strictly to the active business; identical codes are permitted in separate businesses."
                  editable={!isArchivedBusiness && !saving}
                  testID="emp-code-input"
                />

                <AppInput
                  label="Role / Designation"
                  value={roleTitle}
                  onChangeText={setRoleTitle}
                  placeholder="e.g. Store Cashier"
                  editable={!isArchivedBusiness && !saving}
                />

                <AppInput
                  label="Phone (Optional)"
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="+91 98765 43210"
                  keyboardType="phone-pad"
                  editable={!isArchivedBusiness && !saving}
                />

                <DatePickerField
                  label="Joining Date"
                  valueIsoDate={joiningDate}
                  onChangeIsoDate={setJoiningDate}
                  required
                  disabled={isArchivedBusiness || saving}
                />

                <AppInput
                  label="Notes (Optional)"
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Shift notes or remarks"
                  multiline
                  editable={!isArchivedBusiness && !saving}
                />
              </View>
            </ListCard>
          )}
        </PageSurface>
      )}

      <ConfirmationModal
        visible={confirmAction !== null}
        tone={confirmAction === 'deactivate' ? 'danger' : 'info'}
        title={confirmAction === 'deactivate' ? 'Deactivate Employee?' : 'Reactivate Employee?'}
        description={
          confirmAction === 'deactivate'
            ? (detail?.history.openAdvanceTotalPaise ?? 0) > 0
              ? `Warning: ${detail?.employee.fullName} has ${formatMinorUnits(
                  toMoneyPaise(detail?.history.openAdvanceTotalPaise ?? 0),
                  activeCurrencyCode
                )} in pending advances. Deactivating removes them from future daily attendance defaults while preserving all historical attendance, advances, and payroll records.`
              : `${detail?.employee.fullName} will be marked Inactive${
                  exitDate.trim()
                    ? ` (exit date ${formatDisplayIsoDate(exitDate.trim())})`
                    : ' (no exit date recorded)'
                }. Historical attendance, salary revisions, advances, and payroll records remain permanently intact.`
            : `${detail?.employee.fullName} will be restored to Active status and included in future attendance and payroll runs.`
        }
        confirmLabel={confirmAction === 'deactivate' ? 'Deactivate' : 'Reactivate'}
        loading={saving}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmStatusChange}
      />
    </View>
  );
}

function HistoryStat({ label, value }: { label: string; value: string }) {
  const { tokens } = useAppTheme();
  return (
    <View
      style={[
        styles.metaCell,
        {
          backgroundColor: tokens.colors.surfaceElevated,
          borderColor: tokens.colors.border,
          borderRadius: tokens.radius.medium,
        },
      ]}
    >
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>{label}</Text>
      <Text
        style={{
          color: tokens.colors.textPrimary,
          fontSize: 13,
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  centerWrap: { flex: 1, justifyContent: 'center' },
  profileTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  codeNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  stripRow: {
    flexDirection: 'row',
    gap: 8,
  },
  stripCell: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 2,
  },
  historyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metaCell: {
    flexBasis: '48%',
    flexGrow: 1,
    borderWidth: 1,
    padding: 10,
    gap: 3,
  },
  salarySummaryRow: {
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  salaryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  footerBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
});
