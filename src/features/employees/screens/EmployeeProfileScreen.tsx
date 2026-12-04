import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  AppInput,
  ConfirmationModal,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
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
    const unsubscribe = navigation.addListener('focus', () => {
      loadData().catch(() => undefined);
    });
    return unsubscribe;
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

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: tokens.colors.surface, borderBottomColor: tokens.colors.border },
        ]}
      >
        <AppButton title="← Back" variant="ghost" fullWidth={false} onPress={() => navigation.goBack()} />
        <Text style={{ color: tokens.colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
          {headerTitle}
        </Text>
        <View style={{ width: 64 }} />
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md }}>
          <LoadingSkeleton variant="detail" count={3} />
        </View>
      ) : !activeBusinessId ? (
        <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
          <EmptyState
            title="Business Context Cleared"
            description="No active business is selected for this owner."
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md, paddingBottom: 36 }}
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
              <ListCard padding="md">
                <View style={{ gap: 10 }}>
                  <View style={styles.profileTop}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: tokens.colors.textPrimary, fontSize: 20, fontWeight: '700' }}>
                        {detail.employee.fullName}
                      </Text>
                      <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                        {(detail.employee.roleTitle ?? 'Staff Member') +
                          ` · ${activeBusinessName ?? 'Business'}`}
                      </Text>
                    </View>
                    <StatusPill
                      label={getHumanStatusMeta(detail.employee.status).label}
                      tone={getHumanStatusMeta(detail.employee.status).tone}
                    />
                  </View>

                  <View style={styles.metaGrid}>
                    <MetaCell label="Employee Code" value={detail.employee.employeeCode} />
                    <MetaCell
                      label="Joining Date"
                      value={formatDisplayIsoDate(detail.employee.joiningDate)}
                    />
                    <MetaCell label="Phone" value={detail.employee.phone ?? 'Not provided'} />
                    <MetaCell
                      label="Exit Date"
                      value={
                        detail.employee.exitDate
                          ? formatDisplayIsoDate(detail.employee.exitDate)
                          : detail.employee.status === 'INACTIVE'
                            ? 'Not recorded'
                            : 'Active Roster'
                      }
                    />
                  </View>

                  {detail.employee.notes ? (
                    <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                      Notes: {detail.employee.notes}
                    </Text>
                  ) : null}

                  <AppButton
                    title="Edit Employee Details"
                    variant="secondary"
                    disabled={isArchivedBusiness}
                    onPress={() => {
                      setSuccessMsg(null);
                      setErrorMsg(null);
                      setMode('edit');
                    }}
                  />
                </View>
              </ListCard>

              <ListCard padding="md">
                <View style={{ gap: 10 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                    Historical Records & Linked Modules
                  </Text>
                  <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                    All past attendance, salary revisions, advances, and finalized payroll records remain permanently preserved across deactivation.
                  </Text>
                  <View style={styles.historyGrid}>
                    <HistoryStat label="Attendance Logs" value={String(detail.history.attendanceCount)} />
                    <HistoryStat label="Salary Revisions" value={String(detail.history.salaryStructureCount)} />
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
                        backgroundColor: tokens.colors.surfaceElevated,
                        borderColor: tokens.colors.border,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                      Active Salary Structure
                    </Text>
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: 13,
                        fontWeight: '600',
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
                    title={currentSalary ? 'Revise & View Salary History' : 'Configure Salary Structure'}
                    variant="primary"
                    size="md"
                    onPress={() =>
                      navigation.navigate('SalaryStructure', {
                        employeeId: detail.employee.id,
                      })
                    }
                  />
                  <AppButton
                    title="View Attendance Log & Monthly Summary"
                    variant="secondary"
                    size="md"
                    onPress={() =>
                      navigation.navigate('AttendanceHistory', {
                        employeeId: detail.employee.id,
                      })
                    }
                  />
                  <AppButton
                    title={`Manage Salary Advances (${detail.history.openAdvanceCount} Open)`}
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

              <ListCard padding="md">
                <View style={{ gap: 12 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                    Employment Status Lifecycle
                  </Text>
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
                      />
                    </>
                  ) : (
                    <AppButton
                      title="Reactivate Employee"
                      variant="primary"
                      disabled={isArchivedBusiness || saving}
                      onPress={() => setConfirmAction('reactivate')}
                    />
                  )}
                </View>
              </ListCard>
            </>
          ) : (
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.mdCompact }}>
                <AppInput
                  label="Full Name"
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="e.g. Kiran Kumar"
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

                <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
                  {mode === 'edit' ? (
                    <View style={{ flex: 1 }}>
                      <AppButton
                        title="Cancel"
                        variant="secondary"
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
                      loading={saving}
                      disabled={isArchivedBusiness}
                      onPress={handleSave}
                      testID="emp-save-btn"
                    />
                  </View>
                </View>
              </View>
            </ListCard>
          )}
        </ScrollView>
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
    </SafeAreaView>
  );
}

function MetaCell({ label, value }: { label: string; value: string }) {
  const { tokens } = useAppTheme();
  return (
    <View
      style={[
        styles.metaCell,
        { backgroundColor: tokens.colors.surfaceElevated, borderColor: tokens.colors.border },
      ]}
    >
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>{label}</Text>
      <Text style={{ color: tokens.colors.textPrimary, fontSize: 13, fontWeight: '700' }}>{value}</Text>
    </View>
  );
}

function HistoryStat({ label, value }: { label: string; value: string }) {
  const { tokens } = useAppTheme();
  return (
    <View
      style={[
        styles.metaCell,
        { backgroundColor: tokens.colors.surfaceElevated, borderColor: tokens.colors.border },
      ]}
    >
      <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>{label}</Text>
      <Text style={{ color: tokens.colors.textPrimary, fontSize: 13, fontWeight: '700' }}>{value}</Text>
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
  profileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  historyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metaCell: {
    width: '48%',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 3,
  },
  salarySummaryRow: {
    borderWidth: 1,
    padding: 10,
    gap: 3,
  },
});
