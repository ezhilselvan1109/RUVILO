import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import {
  REPORT_NOTICES,
  type AttendanceReportResult,
  type BusinessReportResult,
  type CashFlowReportResult,
  type EmployeeReportResult,
  type ExpenseReportResult,
  type ExpenseReportScope,
  type IncomeReportResult,
  type ReportBreakdownItem,
  type SalaryAdvanceReportResult,
  type SalaryPayrollReportResult,
} from '@features/reports/domain/reportPolicy';
import type {
  AdvanceReportStatusFilter,
  SalaryReportStatusFilter,
} from '@features/reports/use-cases/GenerateBusinessReportUseCase';
import {
  AppInput,
  CodeBadge,
  EmptyState,
  FilterChipGroup,
  KeyValueRow,
  ListCard,
  MetricCard,
  ReportChartCard,
  SectionHeader,
  StateBanner,
  StatusPill,
  TransactionRow,
} from '@shared/components';
import {
  formatDisplayIsoDate,
  formatSignedCurrency,
  getHumanStatusMeta,
  type HumanStatusCode,
} from '@shared/utils/uiFormatters';
import { useAppTheme, type RuviloDesignTokens } from '@theme/theme';

const CHANNEL_LABEL: Record<string, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK: 'Bank',
  CARD: 'Card',
};

function getChannelColor(tokens: RuviloDesignTokens, method: string): string {
  switch (method) {
    case 'CASH':
      return tokens.colors.channels.cash;
    case 'UPI':
      return tokens.colors.channels.upi;
    case 'BANK':
      return tokens.colors.channels.bank;
    case 'CARD':
      return tokens.colors.channels.card;
    default:
      return tokens.colors.primary;
  }
}

function BreakdownCard({
  title,
  items,
  currencyCode,
  emptyLabel,
  testID,
}: {
  title: string;
  items: readonly ReportBreakdownItem[];
  currencyCode: string;
  emptyLabel: string;
  testID: string;
}) {
  const { tokens } = useAppTheme();
  return (
    <ListCard padding="md" testID={testID}>
      <SectionHeader title={title} />
      {items.length === 0 ? (
        <Text style={{ color: tokens.colors.textSecondary, fontSize: tokens.typography.body.fontSize }}>
          {emptyLabel}
        </Text>
      ) : (
        <View style={{ gap: tokens.spacing.xs }}>
          {items.map((item, idx) => (
            <KeyValueRow
              key={item.key}
              label={`${item.label} (${item.count} · ${(item.shareBps / 100).toFixed(1)}%)`}
              value={formatMinorUnits(item.amountPaise, currencyCode)}
              showDivider={idx < items.length - 1}
            />
          ))}
        </View>
      )}
    </ListCard>
  );
}

function IncomeReportSection({
  report,
  onOpenIncomeDetail,
}: {
  report: IncomeReportResult;
  onOpenIncomeDetail: (incomeId: string) => void;
}) {
  const { tokens } = useAppTheme();
  const { currencyCode } = report.scope;

  return (
    <View style={styles.sectionGap} testID="report-section-income">
      <View style={styles.metricGrid}>
        <View style={styles.metricCell}>
          <MetricCard
            title="Active Income"
            formattedAmount={formatMinorUnits(report.totalActiveIncomePaise, currencyCode)}
            subtitle={`${report.activeEntryCount} active entr${report.activeEntryCount === 1 ? 'y' : 'ies'}`}
            tint="success"
            iconName="wallet"
            compact
            testID="income-report-total-card"
          />
        </View>
        <View style={styles.metricCell}>
          <MetricCard
            title="Reversed Count"
            formattedAmount={String(report.reversedCount)}
            subtitle="Excluded from totals"
            tint={report.reversedCount > 0 ? 'warning' : 'default'}
            iconName="refresh"
            compact
            testID="income-report-reversed-card"
          />
        </View>
      </View>

      <ReportChartCard
        title="Income by Payment Channel"
        subtitle="Active entries distribution"
        currencyCode={currencyCode}
        chartType="horizontalBar"
        series={report.channels.map((c) => ({
          label: CHANNEL_LABEL[c.method] ?? c.method,
          valuePaise: c.amountPaise,
          color: getChannelColor(tokens, c.method),
        }))}
        emptyMessage="No active income recorded for this period."
        testID="income-report-channel-chart"
      />

      <BreakdownCard
        title="Category Breakdown"
        items={report.categories}
        currencyCode={currencyCode}
        emptyLabel="No income categories matched this period."
        testID="income-report-categories-card"
      />

      <ListCard padding="md" testID="income-report-entries-card">
        <SectionHeader
          title="Income Entries"
          subtitle="Tap a row to view or audit the entry"
          rightSlot={<StatusPill label={`${report.entries.length} Shown`} tone="info" />}
        />
        {report.entries.length === 0 ? (
          <EmptyState
            icon="wallet"
            title="No Income Entries"
            description="No active income transactions exist for the selected filters and dates."
            testID="income-report-empty"
          />
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {report.entries.map((entry) => (
              <TransactionRow
                key={entry.id}
                title={entry.description || entry.categoryName}
                categoryName={entry.categoryName}
                dateIso={entry.transactionDate}
                amountPaise={entry.amountPaise}
                currencyCode={currencyCode}
                direction="INFLOW"
                paymentMethod={entry.paymentMethod}
                iconName="wallet"
                onPress={() => onOpenIncomeDetail(entry.id)}
                testID={`income-report-entry-${entry.id}`}
              />
            ))}
          </View>
        )}
      </ListCard>
    </View>
  );
}

function ExpenseReportSection({
  report,
  expenseScope,
  onChangeExpenseScope,
  onOpenExpenseDetail,
}: {
  report: ExpenseReportResult;
  expenseScope: ExpenseReportScope;
  onChangeExpenseScope: (next: ExpenseReportScope) => void;
  onOpenExpenseDetail: (expenseId: string) => void;
}) {
  const { tokens } = useAppTheme();
  const { currencyCode } = report.scope;

  return (
    <View style={styles.sectionGap} testID="report-section-expense">
      <FilterChipGroup<ExpenseReportScope>
        testID="expense-report-scope-chips"
        value={expenseScope}
        onChange={onChangeExpenseScope}
        scrollable
        options={[
          { label: 'All Expenses', value: 'ALL', testID: 'expense-scope-all' },
          { label: 'Non-Salary OpEx', value: 'NON_SALARY_OPEX', testID: 'expense-scope-opex' },
          { label: 'Paid Salaries', value: 'PAID_SALARIES', testID: 'expense-scope-salaries' },
        ]}
      />

      <View style={styles.metricGrid}>
        <View style={styles.metricCell}>
          <MetricCard
            title="Non-Salary OpEx"
            formattedAmount={formatMinorUnits(report.nonSalaryExpensePaise, currencyCode)}
            subtitle="Operating expenses"
            tint="warning"
            iconName="sliders"
            compact
            testID="expense-report-opex-card"
          />
        </View>
        <View style={styles.metricCell}>
          <MetricCard
            title="Paid Salaries"
            formattedAmount={formatMinorUnits(report.paidSalaryExpensePaise, currencyCode)}
            subtitle="Salary payouts in period"
            tint="info"
            iconName="payroll"
            compact
            testID="expense-report-salary-card"
          />
        </View>
      </View>

      <MetricCard
        title="Total Active Expense"
        formattedAmount={formatMinorUnits(report.totalActiveExpensePaise, currencyCode)}
        subtitle={`${report.activeEntryCount} active · ${report.reversedCount} reversed`}
        tint="danger"
        iconName="chart"
        testID="expense-report-total-card"
      />

      <ReportChartCard
        title="Expense Channel Distribution"
        currencyCode={currencyCode}
        chartType="horizontalBar"
        series={report.channels.map((c) => ({
          label: CHANNEL_LABEL[c.method] ?? c.method,
          valuePaise: c.amountPaise,
          color: getChannelColor(tokens, c.method),
        }))}
        emptyMessage="No active expenses recorded for this filter."
        testID="expense-report-channel-chart"
      />

      <BreakdownCard
        title="Expense Categories"
        items={report.categories}
        currencyCode={currencyCode}
        emptyLabel="No expense categories matched this period."
        testID="expense-report-categories-card"
      />

      <ListCard padding="md" testID="expense-report-entries-card">
        <SectionHeader
          title="Expense Entries"
          subtitle="Tap an item to inspect expense details"
          rightSlot={<StatusPill label={`${report.entries.length} Shown`} tone="neutral" />}
        />
        {report.entries.length === 0 ? (
          <EmptyState
            icon="sliders"
            title="No Expense Entries"
            description="No active expenses exist for the selected scope and date range."
            testID="expense-report-empty"
          />
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {report.entries.map((entry) => (
              <TransactionRow
                key={entry.id}
                title={entry.description || entry.categoryName}
                categoryName={entry.categoryName}
                dateIso={entry.transactionDate}
                amountPaise={entry.amountPaise}
                currencyCode={currencyCode}
                direction="OUTFLOW"
                paymentMethod={entry.paymentMethod}
                statusBadge={entry.isSalaryLinked ? 'SALARY_LINKED' : undefined}
                iconName={entry.isSalaryLinked ? 'payroll' : 'sliders'}
                onPress={() => onOpenExpenseDetail(entry.id)}
                testID={`expense-report-entry-${entry.id}`}
              />
            ))}
          </View>
        )}
      </ListCard>
    </View>
  );
}

function CashFlowReportSection({ report }: { report: CashFlowReportResult }) {
  const { tokens } = useAppTheme();
  const { currencyCode } = report.scope;

  return (
    <View style={styles.sectionGap} testID="report-section-cash-flow">
      {report.hasNegativeClosingCash ? (
        <StateBanner
          kind="readonly"
          title="Negative Physical Cash Balance"
          description="Closing drawer balance is below zero; inspect drawer adjustments and cash outflows."
          testID="cash-flow-negative-banner"
        />
      ) : null}

      <StateBanner
        kind="info"
        title="FIN-REC-001 Separation"
        description={REPORT_NOTICES.FIN_REC_NET_PROFIT}
        testID="cash-flow-finrec-disclaimer"
      />

      <View style={styles.metricGrid}>
        <View style={styles.metricCell}>
          <MetricCard
            title="Opening Cash"
            formattedAmount={formatMinorUnits(report.openingCashBalancePaise, currencyCode)}
            subtitle="Before start date"
            tint="default"
            iconName="wallet"
            compact
            testID="cash-flow-opening-card"
          />
        </View>
        <View style={styles.metricCell}>
          <MetricCard
            title="Closing Cash"
            formattedAmount={formatMinorUnits(report.closingCashBalancePaise, currencyCode)}
            subtitle={`Net ${formatSignedCurrency(report.periodCashNetPaise, 'NET', currencyCode)}`}
            tint={report.hasNegativeClosingCash ? 'danger' : 'success'}
            iconName="wallet"
            compact
            testID="cash-flow-closing-card"
          />
        </View>
      </View>

      <View style={styles.metricGrid}>
        <View style={styles.metricCell}>
          <MetricCard
            title="Operating Surplus"
            formattedAmount={formatMinorUnits(report.finRec.operatingSurplusPaise, currencyCode)}
            subtitle="Active Income − All Paid Expenses"
            tint="primary"
            iconName="chart"
            compact
            testID="cash-flow-surplus-card"
          />
        </View>
        <View style={styles.metricCell}>
          <MetricCard
            title="Cash-Basis Net Profit"
            formattedAmount={formatMinorUnits(report.finRec.cashBasisNetProfitPaise, currencyCode)}
            subtitle="Excludes unpaid payroll"
            tint="info"
            iconName="chart"
            compact
            testID="cash-flow-profit-card"
          />
        </View>
      </View>

      <ListCard padding="md" testID="cash-flow-finrec-details">
        <SectionHeader title="Management Reconciliation" />
        <KeyValueRow
          label="Active Income"
          value={formatMinorUnits(report.finRec.totalActiveIncomePaise, currencyCode)}
        />
        <KeyValueRow
          label="Non-Salary OpEx"
          value={formatMinorUnits(report.finRec.nonSalaryExpensePaise, currencyCode)}
        />
        <KeyValueRow
          label="Paid Salaries"
          value={formatMinorUnits(report.finRec.paidSalaryExpensePaise, currencyCode)}
        />
        <KeyValueRow
          label="Payable Salaries (Unpaid Liability)"
          value={formatMinorUnits(report.finRec.payableSalariesPaise, currencyCode)}
          boldValue
          showDivider={false}
        />
      </ListCard>

      <ReportChartCard
        title="Net Channel Flow"
        currencyCode={currencyCode}
        chartType="horizontalBar"
        series={(['CASH', 'UPI', 'BANK', 'CARD'] as const).map((method) => ({
          label: CHANNEL_LABEL[method],
          valuePaise: report.summary.channels[method].netPaise,
          color: getChannelColor(tokens, method),
        }))}
        emptyMessage="No channel cash movements in this period."
        testID="cash-flow-channel-chart"
      />

      <ListCard padding="md" testID="cash-flow-daily-rollups">
        <SectionHeader
          title="Daily Cash Continuity"
          subtitle="Day N closing balance equals Day N+1 opening balance"
        />
        {report.dailyRollups.length === 0 ? (
          <Text style={{ color: tokens.colors.textSecondary }}>No daily rollups available.</Text>
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {report.dailyRollups.map((day, idx) => (
              <KeyValueRow
                key={day.date}
                label={`${formatDisplayIsoDate(day.date)} · Open ${formatMinorUnits(day.openingCashBalancePaise, currencyCode)}`}
                value={formatMinorUnits(day.closingCashBalancePaise, currencyCode)}
                boldValue
                showDivider={idx < report.dailyRollups.length - 1}
              />
            ))}
          </View>
        )}
      </ListCard>
    </View>
  );
}

function EmployeeReportSection({
  report,
  statusFilter,
  searchQuery,
  onChangeStatusFilter,
  onChangeSearchQuery,
}: {
  report: EmployeeReportResult;
  statusFilter: 'ALL' | 'ACTIVE' | 'INACTIVE';
  searchQuery: string;
  onChangeStatusFilter: (next: 'ALL' | 'ACTIVE' | 'INACTIVE') => void;
  onChangeSearchQuery: (q: string) => void;
}) {
  const { tokens } = useAppTheme();
  const { currencyCode } = report.scope;

  return (
    <View style={styles.sectionGap} testID="report-section-employee">
      <FilterChipGroup<'ALL' | 'ACTIVE' | 'INACTIVE'>
        testID="employee-report-status-chips"
        value={statusFilter}
        onChange={onChangeStatusFilter}
        options={[
          { label: 'All Staff', value: 'ALL' },
          { label: 'Active', value: 'ACTIVE' },
          { label: 'Inactive', value: 'INACTIVE' },
        ]}
      />

      <AppInput
        label="Search Employees"
        placeholder="Name, code, or role…"
        value={searchQuery}
        onChangeText={onChangeSearchQuery}
        testID="employee-report-search-input"
      />

      <View style={styles.metricGrid}>
        <View style={styles.metricCell}>
          <MetricCard
            title="Headcount"
            formattedAmount={`${report.activeCount} / ${report.totalCount}`}
            subtitle={`${report.inactiveCount} inactive`}
            tint="primary"
            iconName="users"
            compact
            testID="employee-report-headcount-card"
          />
        </View>
        <View style={styles.metricCell}>
          <MetricCard
            title="Open Advances"
            formattedAmount={formatMinorUnits(report.totalOpenAdvanceOutstandingPaise, currencyCode)}
            subtitle={`${report.totalOpenAdvanceCount} open`}
            tint="warning"
            iconName="wallet"
            compact
            testID="employee-report-advances-card"
          />
        </View>
      </View>

      {report.rows.length === 0 ? (
        <EmptyState
          icon="users"
          title="No Matching Employees"
          description="Try clearing the search query or switching status filter."
          testID="employee-report-empty"
        />
      ) : (
        <View style={{ gap: tokens.spacing.sm }}>
          {report.rows.map((emp) => {
            const statusMeta = getHumanStatusMeta(emp.status as HumanStatusCode);
            return (
              <ListCard key={emp.employeeId} padding="md" testID={`employee-report-row-${emp.employeeId}`}>
                <View style={styles.rowBetween}>
                  <View style={styles.staffIdentity}>
                    <CodeBadge code={emp.employeeCode} />
                    <View style={styles.flexOne}>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: tokens.typography.bodyLg.fontSize,
                          fontWeight: tokens.typography.bodyLg.fontWeight,
                        }}
                      >
                        {emp.fullName}
                      </Text>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.caption.fontSize,
                        }}
                      >
                        {emp.roleTitle || 'Staff'} · {emp.salaryType ?? 'Unconfigured'}
                      </Text>
                    </View>
                  </View>
                  <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                </View>
                <KeyValueRow
                  label={`Open Advances (${emp.openAdvanceCount})`}
                  value={formatMinorUnits(emp.openAdvanceOutstandingPaise, currencyCode)}
                  showDivider={false}
                />
              </ListCard>
            );
          })}
        </View>
      )}
    </View>
  );
}

function AttendanceReportSection({ report }: { report: AttendanceReportResult }) {
  const { tokens } = useAppTheme();

  return (
    <View style={styles.sectionGap} testID="report-section-attendance">
      <ListCard padding="md" testID="attendance-report-totals-card">
        <SectionHeader
          title="Attendance Summary"
          subtitle={`${report.totals.employeeCount} employee(s)`}
          rightSlot={<StatusPill label={`${report.totals.correctionCount} Audits`} tone="info" />}
        />
        <KeyValueRow label="Present" value={String(report.totals.presentCount)} />
        <KeyValueRow label="Absent" value={String(report.totals.absentCount)} />
        <KeyValueRow label="Half-Day" value={String(report.totals.halfDayCount)} />
        <KeyValueRow
          label="Leaves (Paid / Unpaid)"
          value={`${report.totals.paidLeaveCount} / ${report.totals.unpaidLeaveCount}`}
        />
        <KeyValueRow label="Holidays" value={String(report.totals.holidayCount)} />
        <KeyValueRow label="Overtime Minutes" value={`${report.totals.overtimeMinutes} min`} />
        <KeyValueRow label="Unmarked Days" value={String(report.totals.unmarkedDaysCount)} />
        <KeyValueRow
          label="Correction Audits (OD-002)"
          value={String(report.totals.correctionCount)}
          showDivider={false}
        />
      </ListCard>

      {report.rows.length === 0 ? (
        <EmptyState
          icon="calendar"
          title="No Attendance Records"
          description="No employees matched the selected attendance report period."
          testID="attendance-report-empty"
        />
      ) : (
        <View style={{ gap: tokens.spacing.sm }}>
          {report.rows.map((row) => (
            <ListCard key={row.employeeId} padding="md" testID={`attendance-report-row-${row.employeeId}`}>
              <View style={styles.rowBetween}>
                <View style={styles.staffIdentity}>
                  <CodeBadge code={row.employeeCode} />
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.bodyLg.fontSize,
                      fontWeight: tokens.typography.bodyLg.fontWeight,
                    }}
                  >
                    {row.fullName}
                  </Text>
                </View>
                <StatusPill
                  label={`${row.correctionCount} Corrections`}
                  tone={row.correctionCount > 0 ? 'warning' : 'neutral'}
                />
              </View>
              <Text
                style={{
                  color: tokens.colors.textSecondary,
                  fontSize: tokens.typography.caption.fontSize,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {`P ${row.presentCount} · A ${row.absentCount} · H ${row.halfDayCount} · PaidL ${row.paidLeaveCount} · UnpaidL ${row.unpaidLeaveCount} · Hol ${row.holidayCount} · OT ${row.overtimeMinutes}m · Unmarked ${row.unmarkedDaysCount}`}
              </Text>
            </ListCard>
          ))}
        </View>
      )}
    </View>
  );
}

function SalaryPayrollReportSection({
  report,
  statusFilter,
  onChangeStatusFilter,
  onOpenSalarySlip,
  flagSecureActive,
}: {
  report: SalaryPayrollReportResult;
  statusFilter: SalaryReportStatusFilter;
  onChangeStatusFilter: (next: SalaryReportStatusFilter) => void;
  onOpenSalarySlip: (payrollItemId: string) => void;
  flagSecureActive: boolean;
}) {
  const { tokens } = useAppTheme();
  const { currencyCode } = report.scope;

  return (
    <View style={styles.sectionGap} testID="report-section-salary-payroll">
      <StateBanner
        kind={flagSecureActive ? 'info' : 'readonly'}
        title={flagSecureActive ? 'Screen Privacy Active (FLAG_SECURE)' : 'Snapshot Protection Notice'}
        description={`${REPORT_NOTICES.FLAG_SECURE_SALARY} Values use frozen finalized snapshots.`}
        testID="salary-report-flag-secure-banner"
      />

      <FilterChipGroup<SalaryReportStatusFilter>
        testID="salary-report-status-chips"
        value={statusFilter}
        onChange={onChangeStatusFilter}
        scrollable
        options={[
          { label: 'Finalized & Paid', value: 'FINALIZED_AND_PAID' },
          { label: 'Finalized Only', value: 'FINALIZED_ONLY' },
          { label: 'Partially Paid', value: 'PARTIALLY_PAID' },
          { label: 'Fully Paid', value: 'FULLY_PAID' },
        ]}
      />

      <View style={styles.metricGrid}>
        <View style={styles.metricCell}>
          <MetricCard
            title="Payroll Net Payable"
            formattedAmount={formatMinorUnits(report.totalNetPayablePaise, currencyCode)}
            subtitle={`${report.periodCount} period · ${report.itemCount} slips`}
            tint="primary"
            iconName="payroll"
            compact
            testID="salary-report-net-card"
          />
        </View>
        <View style={styles.metricCell}>
          <MetricCard
            title="Payable Salaries"
            formattedAmount={formatMinorUnits(report.totalRemainingPayablePaise, currencyCode)}
            subtitle={`Paid ${formatMinorUnits(report.totalPaidPaise, currencyCode)}`}
            tint={report.totalRemainingPayablePaise > 0 ? 'warning' : 'success'}
            iconName="wallet"
            compact
            testID="salary-report-remaining-card"
          />
        </View>
      </View>

      {report.rows.length === 0 ? (
        <EmptyState
          icon="payroll"
          title="No Finalized Salary Slips"
          description="No finalized or paid payroll snapshots overlap this date range."
          testID="salary-report-empty"
        />
      ) : (
        <View style={{ gap: tokens.spacing.sm }}>
          {report.rows.map((row) => {
            const statusMeta = getHumanStatusMeta(row.status as HumanStatusCode);
            return (
              <Pressable
                key={row.payrollItemId}
                testID={`salary-report-slip-${row.payrollItemId}`}
                accessibilityRole="button"
                accessibilityLabel={`Open salary slip for ${row.employeeNameSnapshot}`}
                onPress={() => onOpenSalarySlip(row.payrollItemId)}
                style={({ pressed }) => [
                  {
                    minHeight: tokens.minTouchTargetDp,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <ListCard padding="md">
                  <View style={styles.rowBetween}>
                    <View style={styles.staffIdentity}>
                      <CodeBadge code={row.employeeCodeSnapshot} />
                      <View style={styles.flexOne}>
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: tokens.typography.bodyLg.fontSize,
                            fontWeight: tokens.typography.bodyLg.fontWeight,
                          }}
                        >
                          {row.employeeNameSnapshot}
                        </Text>
                        <Text
                          style={{
                            color: tokens.colors.textSecondary,
                            fontSize: tokens.typography.caption.fontSize,
                          }}
                        >
                          {row.periodLabel} ({row.periodStartDate} → {row.periodEndDate})
                        </Text>
                      </View>
                    </View>
                    <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                  </View>
                  <KeyValueRow
                    label="Net Payable"
                    value={formatMinorUnits(row.netPayablePaise, currencyCode)}
                  />
                  <KeyValueRow
                    label="Paid / Remaining"
                    value={`${formatMinorUnits(row.paidPaise, currencyCode)} / ${formatMinorUnits(row.remainingPayablePaise, currencyCode)}`}
                    showDivider={false}
                  />
                </ListCard>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

function resolveAdvanceBadgeMeta(status: string): { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' } {
  if (status === 'CANCELLED') {
    return { label: 'Cancelled', tone: 'danger' };
  }
  if (status === 'REVERSED') {
    return { label: 'Reversed', tone: 'danger' };
  }
  return getHumanStatusMeta(status as HumanStatusCode);
}

function SalaryAdvanceReportSection({
  report,
  statusFilter,
  onChangeStatusFilter,
}: {
  report: SalaryAdvanceReportResult;
  statusFilter: AdvanceReportStatusFilter;
  onChangeStatusFilter: (next: AdvanceReportStatusFilter) => void;
}) {
  const { tokens } = useAppTheme();
  const { currencyCode } = report.scope;

  return (
    <View style={styles.sectionGap} testID="report-section-salary-advance">
      <FilterChipGroup<AdvanceReportStatusFilter>
        testID="advance-report-status-chips"
        value={statusFilter}
        onChange={onChangeStatusFilter}
        scrollable
        options={[
          { label: 'All Advances', value: 'ALL' },
          { label: 'Open', value: 'OPEN' },
          { label: 'Fully Repaid', value: 'FULLY_REPAID' },
          { label: 'Cancelled', value: 'CANCELLED' },
        ]}
      />

      <View style={styles.metricGrid}>
        <View style={styles.metricCell}>
          <MetricCard
            title="Total Issued"
            formattedAmount={formatMinorUnits(report.totalIssuedPaise, currencyCode)}
            subtitle={`${report.activeAdvanceCount} active · ${report.cancelledCount} cancelled`}
            tint="primary"
            iconName="wallet"
            compact
            testID="advance-report-issued-card"
          />
        </View>
        <View style={styles.metricCell}>
          <MetricCard
            title="Outstanding"
            formattedAmount={formatMinorUnits(report.totalOutstandingPaise, currencyCode)}
            subtitle={`Repaid ${formatMinorUnits(report.totalRepaidPaise, currencyCode)}`}
            tint={report.totalOutstandingPaise > 0 ? 'warning' : 'success'}
            iconName="chart"
            compact
            testID="advance-report-outstanding-card"
          />
        </View>
      </View>

      <ListCard padding="md" testID="advance-report-reconciliation-card">
        <SectionHeader title="Advance Recovery Split" />
        <KeyValueRow
          label="Manual Repayments"
          value={formatMinorUnits(report.totalManualRepaidPaise, currencyCode)}
        />
        <KeyValueRow
          label="Payroll Deductions"
          value={formatMinorUnits(report.totalPayrollDeductedPaise, currencyCode)}
          showDivider={false}
        />
      </ListCard>

      {report.rows.length === 0 ? (
        <EmptyState
          icon="wallet"
          title="No Salary Advances"
          description="No advance records matched this status and date window."
          testID="advance-report-empty"
        />
      ) : (
        <View style={{ gap: tokens.spacing.sm }}>
          {report.rows.map((row) => {
            const meta = resolveAdvanceBadgeMeta(row.status);
            return (
              <ListCard key={row.advanceId} padding="md" testID={`advance-report-row-${row.advanceId}`}>
                <View style={styles.rowBetween}>
                  <View style={styles.staffIdentity}>
                    <CodeBadge code={row.employeeCode} />
                    <View style={styles.flexOne}>
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: tokens.typography.bodyLg.fontSize,
                          fontWeight: tokens.typography.bodyLg.fontWeight,
                        }}
                      >
                        {row.employeeName}
                      </Text>
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.caption.fontSize,
                        }}
                      >
                        {formatDisplayIsoDate(row.issueDate)} · {CHANNEL_LABEL[row.paymentMethod] ?? row.paymentMethod}
                      </Text>
                    </View>
                  </View>
                  <StatusPill label={meta.label} tone={meta.tone} />
                </View>
                <KeyValueRow
                  label="Issued / Repaid"
                  value={`${formatMinorUnits(row.principalPaise, currencyCode)} / ${formatMinorUnits(row.repaidPaise, currencyCode)}`}
                />
                <KeyValueRow
                  label="Outstanding"
                  value={formatMinorUnits(row.outstandingPaise, currencyCode)}
                  boldValue
                  showDivider={false}
                />
              </ListCard>
            );
          })}
        </View>
      )}
    </View>
  );
}

export interface BusinessReportContentProps {
  report: BusinessReportResult;
  expenseScope: ExpenseReportScope;
  onChangeExpenseScope: (next: ExpenseReportScope) => void;
  employeeStatusFilter: 'ALL' | 'ACTIVE' | 'INACTIVE';
  onChangeEmployeeStatusFilter: (next: 'ALL' | 'ACTIVE' | 'INACTIVE') => void;
  employeeSearchQuery: string;
  onChangeEmployeeSearchQuery: (q: string) => void;
  salaryStatusFilter: SalaryReportStatusFilter;
  onChangeSalaryStatusFilter: (next: SalaryReportStatusFilter) => void;
  advanceStatusFilter: AdvanceReportStatusFilter;
  onChangeAdvanceStatusFilter: (next: AdvanceReportStatusFilter) => void;
  flagSecureActive: boolean;
  onOpenIncomeDetail: (incomeId: string) => void;
  onOpenExpenseDetail: (expenseId: string) => void;
  onOpenSalarySlip: (payrollItemId: string) => void;
}

export function BusinessReportContent({
  report,
  expenseScope,
  onChangeExpenseScope,
  employeeStatusFilter,
  onChangeEmployeeStatusFilter,
  employeeSearchQuery,
  onChangeEmployeeSearchQuery,
  salaryStatusFilter,
  onChangeSalaryStatusFilter,
  advanceStatusFilter,
  onChangeAdvanceStatusFilter,
  flagSecureActive,
  onOpenIncomeDetail,
  onOpenExpenseDetail,
  onOpenSalarySlip,
}: BusinessReportContentProps) {
  switch (report.reportType) {
    case 'INCOME':
      return <IncomeReportSection report={report} onOpenIncomeDetail={onOpenIncomeDetail} />;
    case 'EXPENSE':
      return (
        <ExpenseReportSection
          report={report}
          expenseScope={expenseScope}
          onChangeExpenseScope={onChangeExpenseScope}
          onOpenExpenseDetail={onOpenExpenseDetail}
        />
      );
    case 'CASH_FLOW':
      return <CashFlowReportSection report={report} />;
    case 'EMPLOYEE':
      return (
        <EmployeeReportSection
          report={report}
          statusFilter={employeeStatusFilter}
          searchQuery={employeeSearchQuery}
          onChangeStatusFilter={onChangeEmployeeStatusFilter}
          onChangeSearchQuery={onChangeEmployeeSearchQuery}
        />
      );
    case 'ATTENDANCE':
      return <AttendanceReportSection report={report} />;
    case 'SALARY_PAYROLL':
      return (
        <SalaryPayrollReportSection
          report={report}
          statusFilter={salaryStatusFilter}
          onChangeStatusFilter={onChangeSalaryStatusFilter}
          onOpenSalarySlip={onOpenSalarySlip}
          flagSecureActive={flagSecureActive}
        />
      );
    case 'SALARY_ADVANCE':
      return (
        <SalaryAdvanceReportSection
          report={report}
          statusFilter={advanceStatusFilter}
          onChangeStatusFilter={onChangeAdvanceStatusFilter}
        />
      );
  }
}

const styles = StyleSheet.create({
  sectionGap: {
    gap: 12,
  },
  metricGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  metricCell: {
    flex: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  staffIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
});
