import type { ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { useSessionStore } from '@core/session/SessionStore';
import { BusinessReportContent } from '@features/reports/components/BusinessReportSections';
import { ReportExportSheet } from '@features/reports/components/ReportExportSheet';
import {
  REPORT_NOTICES,
  type BusinessReportResult,
  type BusinessReportType,
  type ExpenseReportScope,
  type ReportPeriodPreset,
} from '@features/reports/domain/reportPolicy';
import type { ExportReportResult } from '@features/reports/use-cases/ExportReportUseCase';
import type {
  AdvanceReportStatusFilter,
  BusinessReportRequest,
  ReportDateRangeInput,
  SalaryReportStatusFilter,
} from '@features/reports/use-cases/GenerateBusinessReportUseCase';
import {
  syncFlagSecurePreference,
  useFlagSecureScreen,
} from '@infra/security/FlagSecureService';
import {
  AppButton,
  DatePickerField,
  EmptyState,
  FilterChipGroup,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  StateBanner,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export interface BusinessReportsScreenProps {
  refreshTrigger?: number;
  onOpenIncomeDetail: (incomeId: string) => void;
  onOpenExpenseDetail: (expenseId: string) => void;
  onOpenSalarySlip: (payrollItemId: string) => void;
  onOpenBusinessSwitcher?: () => void;
  headerAccessory?: ReactNode;
}

const REPORT_TYPE_OPTIONS: ReadonlyArray<{
  label: string;
  value: BusinessReportType;
  testID: string;
}> = [
  { label: 'Income', value: 'INCOME', testID: 'report-type-chip-INCOME' },
  { label: 'Expense', value: 'EXPENSE', testID: 'report-type-chip-EXPENSE' },
  { label: 'Cash Flow', value: 'CASH_FLOW', testID: 'report-type-chip-CASH_FLOW' },
  { label: 'Employees', value: 'EMPLOYEE', testID: 'report-type-chip-EMPLOYEE' },
  { label: 'Attendance', value: 'ATTENDANCE', testID: 'report-type-chip-ATTENDANCE' },
  { label: 'Salary & Payroll', value: 'SALARY_PAYROLL', testID: 'report-type-chip-SALARY_PAYROLL' },
  { label: 'Advances', value: 'SALARY_ADVANCE', testID: 'report-type-chip-SALARY_ADVANCE' },
];

export function BusinessReportsScreen({
  refreshTrigger = 0,
  onOpenIncomeDetail,
  onOpenExpenseDetail,
  onOpenSalarySlip,
  onOpenBusinessSwitcher,
  headerAccessory,
}: BusinessReportsScreenProps) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const initialToday = todayLocalBusinessDate();
  const [reportType, setReportType] = useState<BusinessReportType>('INCOME');
  const [preset, setPreset] = useState<ReportPeriodPreset>('MONTHLY');
  const [dailyDate, setDailyDate] = useState<string>(initialToday);
  const [periodMonth, setPeriodMonth] = useState<string>(initialToday.slice(0, 7));
  const [customStartDate, setCustomStartDate] = useState<string>(`${initialToday.slice(0, 7)}-01`);
  const [customEndDate, setCustomEndDate] = useState<string>(initialToday);

  const [expenseScope, setExpenseScope] = useState<ExpenseReportScope>('ALL');
  const [employeeStatus, setEmployeeStatus] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [salaryStatus, setSalaryStatus] =
    useState<SalaryReportStatusFilter>('FINALIZED_AND_PAID');
  const [advanceStatus, setAdvanceStatus] = useState<AdvanceReportStatusFilter>('ALL');

  const [report, setReport] = useState<BusinessReportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [flagSecurePref, setFlagSecurePref] = useState(true);
  const [showExportSheet, setShowExportSheet] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const protectSalaryView = reportType === 'SALARY_PAYROLL' && !isLocked && flagSecurePref;
  useFlagSecureScreen('reports-salary-payroll', protectSalaryView);

  const buildDateRangeInput = useCallback((): ReportDateRangeInput => {
    if (preset === 'DAILY') {
      return { preset: 'DAILY', referenceDate: dailyDate };
    }
    if (preset === 'MONTHLY') {
      return { preset: 'MONTHLY', periodMonth };
    }
    return { preset: 'CUSTOM', startDate: customStartDate, endDate: customEndDate };
  }, [preset, dailyDate, periodMonth, customStartDate, customEndDate]);

  const loadReport = useCallback(async () => {
    if (isLocked || !activeOwnerId || !activeBusinessId) {
      setReport(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const container = getAppContainer();
      const prefs = await container.securityUseCases.loadPreferences();
      const secureEnabled = prefs.security.flagSecureEnabled;
      setFlagSecurePref(secureEnabled);
      if (reportType === 'SALARY_PAYROLL') {
        await syncFlagSecurePreference(secureEnabled);
      }

      const dateRange = buildDateRangeInput();
      let request: BusinessReportRequest;
      switch (reportType) {
        case 'INCOME':
          request = { reportType: 'INCOME', dateRange };
          break;
        case 'EXPENSE':
          request = { reportType: 'EXPENSE', dateRange, filter: { expenseScope } };
          break;
        case 'CASH_FLOW':
          request = {
            reportType: 'CASH_FLOW',
            dateRange,
            options: { includeDailyRollups: true },
          };
          break;
        case 'EMPLOYEE':
          request = {
            reportType: 'EMPLOYEE',
            dateRange,
            filter: { status: employeeStatus, search: employeeSearch },
          };
          break;
        case 'ATTENDANCE':
          request = { reportType: 'ATTENDANCE', dateRange };
          break;
        case 'SALARY_PAYROLL':
          request = {
            reportType: 'SALARY_PAYROLL',
            dateRange,
            filter: { statusFilter: salaryStatus },
          };
          break;
        case 'SALARY_ADVANCE':
          request = {
            reportType: 'SALARY_ADVANCE',
            dateRange,
            filter: { statusFilter: advanceStatus },
          };
          break;
      }

      const loaded = await container.generateBusinessReport.execute(request);
      setReport(loaded);
    } catch (err) {
      setReport(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate business report.');
    } finally {
      setLoading(false);
    }
  }, [
    isLocked,
    activeOwnerId,
    activeBusinessId,
    reportType,
    buildDateRangeInput,
    expenseScope,
    employeeStatus,
    employeeSearch,
    salaryStatus,
    advanceStatus,
  ]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, refreshTrigger]);

  const handleExportCompleted = (result: ExportReportResult) => {
    if (result.status === 'SHARED') {
      setToastMsg(`Shared ${result.fileName}`);
    } else if (result.status === 'SAVED_TO_DEVICE') {
      setToastMsg(`Saved ${result.fileName} to Downloads`);
    } else {
      setToastMsg('Export cancelled');
    }
  };

  return (
    <PageSurface
      scrollable
      overlapHeader={false}
      surfaceTone="background"
      testID="business-reports-screen"
    >
      <View style={styles.container}>
        {headerAccessory}

        <SectionHeader
          title="Business Reports"
          subtitle={
            activeBusinessName
              ? `${activeBusinessName} (${report?.scope.currencyCode ?? activeCurrencyCode})`
              : 'Select an active business'
          }
          rightSlot={
            <View style={styles.headerActions}>
              {report?.scope.businessStatus === 'ARCHIVED' ? (
                <StatusPill label="Archived" tone="neutral" testID="reports-archived-pill" />
              ) : null}
              <AppButton
                title="Export"
                variant="secondary"
                size="md"
                disabled={isLocked || !report || loading}
                onPress={() => setShowExportSheet(true)}
                testID="business-reports-export-btn"
              />
            </View>
          }
        />

        {toastMsg ? (
          <ToastBanner
            visible
            tone="success"
            title="Report Export"
            message={toastMsg}
            durationMs={3000}
            onDismiss={() => setToastMsg(null)}
            testID="business-reports-toast"
          />
        ) : null}

        {isLocked ? (
          <EmptyState
            icon="lock"
            title="Workspace Locked"
            description="Unlock RUVILO to view offline business reports."
            testID="business-reports-locked-state"
          />
        ) : !activeOwnerId || !activeBusinessId ? (
          <EmptyState
            icon="building"
            title="No Active Business"
            description="Choose a business workspace to view offline financial and workforce reports."
            actionLabel={onOpenBusinessSwitcher ? 'Select Business' : undefined}
            onAction={onOpenBusinessSwitcher}
            testID="business-reports-no-business"
          />
        ) : (
          <View style={styles.controlsStack}>
            <FilterChipGroup<BusinessReportType>
              testID="business-report-type-chips"
              value={reportType}
              onChange={setReportType}
              scrollable
              options={REPORT_TYPE_OPTIONS}
            />

            <SegmentedControl<ReportPeriodPreset>
              testID="business-report-preset-control"
              value={preset}
              onChange={setPreset}
              options={[
                { label: 'Daily', value: 'DAILY', testID: 'report-preset-daily' },
                { label: 'Monthly', value: 'MONTHLY', testID: 'report-preset-monthly' },
                { label: 'Custom', value: 'CUSTOM', testID: 'report-preset-custom' },
              ]}
            />

            {preset === 'DAILY' ? (
              <DatePickerField
                label="Report Date"
                mode="date"
                valueIsoDate={dailyDate}
                onChangeIsoDate={setDailyDate}
                testID="report-daily-date-picker"
              />
            ) : preset === 'MONTHLY' ? (
              <DatePickerField
                label="Report Month"
                mode="month"
                valueIsoDate={periodMonth}
                onChangeIsoDate={setPeriodMonth}
                testID="report-monthly-date-picker"
              />
            ) : (
              <View style={styles.customDateRow}>
                <View style={styles.flexOne}>
                  <DatePickerField
                    label="Start Date"
                    mode="date"
                    valueIsoDate={customStartDate}
                    onChangeIsoDate={setCustomStartDate}
                    testID="report-custom-start-picker"
                  />
                </View>
                <View style={styles.flexOne}>
                  <DatePickerField
                    label="End Date"
                    mode="date"
                    valueIsoDate={customEndDate}
                    onChangeIsoDate={setCustomEndDate}
                    testID="report-custom-end-picker"
                  />
                </View>
              </View>
            )}

            {report?.scope.businessStatus === 'ARCHIVED' ? (
              <StateBanner
                kind="archived"
                title="Archived Business (Read-Only)"
                description="Historical reports remain readable and exportable offline per OD-001."
                testID="business-reports-archived-banner"
              />
            ) : null}

            {errorMsg ? (
              <View style={{ gap: tokens.spacing.xs }}>
                <StateBanner
                  kind="error"
                  title="Unable to Load Report"
                  description={errorMsg}
                  testID="business-reports-error-banner"
                />
                <AppButton
                  title="Retry"
                  variant="secondary"
                  onPress={() => {
                    void loadReport();
                  }}
                  testID="business-reports-retry-btn"
                />
              </View>
            ) : loading ? (
              <View testID="business-reports-loading">
                <LoadingSkeleton variant="detail" count={3} />
              </View>
            ) : report ? (
              <BusinessReportContent
                report={report}
                expenseScope={expenseScope}
                onChangeExpenseScope={setExpenseScope}
                employeeStatusFilter={employeeStatus}
                onChangeEmployeeStatusFilter={setEmployeeStatus}
                employeeSearchQuery={employeeSearch}
                onChangeEmployeeSearchQuery={setEmployeeSearch}
                salaryStatusFilter={salaryStatus}
                onChangeSalaryStatusFilter={setSalaryStatus}
                advanceStatusFilter={advanceStatus}
                onChangeAdvanceStatusFilter={setAdvanceStatus}
                flagSecureActive={flagSecurePref}
                onOpenIncomeDetail={onOpenIncomeDetail}
                onOpenExpenseDetail={onOpenExpenseDetail}
                onOpenSalarySlip={onOpenSalarySlip}
              />
            ) : null}

            <StateBanner
              kind="info"
              title="Read-Only Accounting Guarantee (OD-007)"
              description={REPORT_NOTICES.OD_007_READ_ONLY}
              testID="business-reports-od007-banner"
            />
          </View>
        )}
      </View>

      <ReportExportSheet
        visible={showExportSheet}
        report={report}
        onClose={() => setShowExportSheet(false)}
        onExportCompleted={handleExportCompleted}
      />
    </PageSurface>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
    paddingBottom: 24,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  controlsStack: {
    gap: 12,
  },
  customDateRow: {
    flexDirection: 'row',
    gap: 10,
  },
  flexOne: {
    flex: 1,
  },
});
