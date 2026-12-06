import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import {
  formatReportMoney,
  MAX_PDF_DETAIL_ROWS,
  REPORT_NOTICES,
  type BusinessReportResult,
  type ConsolidatedOwnerReportResult,
  type ReportBreakdownItem,
  type ChannelBreakdownEntry,
  type CurrencyCode,
} from './reportPolicy';

export type AnyExportableReport = BusinessReportResult | ConsolidatedOwnerReportResult;

export interface ExportCsvOptions {
  readonly includeBom?: boolean;
  readonly generatedAtIso?: string;
}

export interface ExportHtmlOptions {
  readonly generatedAtIso?: string;
  readonly maxDetailRows?: number;
}

export interface ExportSummaryRow {
  readonly label: string;
  readonly value: string;
  readonly isMonetary?: boolean;
}

export interface ExportTableColumn {
  readonly header: string;
  readonly align?: 'left' | 'right';
  readonly isNumericColumn?: boolean;
}

export interface ExportTableRow {
  readonly cells: readonly (string | number | null | undefined)[];
}

export interface ExportReportSection {
  readonly title: string;
  readonly badge?: string;
  readonly emptyMessage: string;
  readonly columns: readonly ExportTableColumn[];
  readonly rows: readonly ExportTableRow[];
  readonly isDetailSection?: boolean;
}

export interface ReportExportDocumentModel {
  readonly title: string;
  readonly subtitle: string;
  readonly scopeLine: string;
  readonly currencySummary: string;
  readonly periodLine: string;
  readonly generatedAtIso: string;
  readonly disclosures: readonly string[];
  readonly summaryRows: readonly ExportSummaryRow[];
  readonly sections: readonly ExportReportSection[];
}

const FORMULA_LEADING_TRIGGER_RE = /^[\s\u0000-\u001f]*[=+\-@\t\r]/;
const PURE_SIGNED_DECIMAL_RE = /^-?\d+(?:\.\d+)?$/;

export function sanitizeFilenameSegment(raw: string, fallback = 'REPORT'): string {
  const asciiOnly = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return asciiOnly.slice(0, 48) || fallback;
}

export function buildReportExportFilename(params: {
  scopeLabel: string;
  reportType: string;
  startDate: string;
  endDate: string;
  extension: 'csv' | 'pdf';
  timestampTag?: string;
}): string {
  const slug = sanitizeFilenameSegment(params.scopeLabel, 'WORKSPACE');
  const typeTag = sanitizeFilenameSegment(params.reportType, 'REPORT');
  const periodTag =
    params.startDate === params.endDate
      ? sanitizeFilenameSegment(params.startDate, 'DATE')
      : `${sanitizeFilenameSegment(params.startDate)}_${sanitizeFilenameSegment(params.endDate)}`;
  const stamp = sanitizeFilenameSegment(params.timestampTag ?? 'EXPORT', 'EXPORT');
  return `RUVILO_${slug}_${typeTag}_${periodTag}_${stamp}.${params.extension}`;
}

export function neutralizeCsvFormula(
  rawText: string,
  options?: { isNumericColumn?: boolean }
): string {
  if (options?.isNumericColumn && PURE_SIGNED_DECIMAL_RE.test(rawText.trim())) {
    return rawText.trim();
  }
  if (FORMULA_LEADING_TRIGGER_RE.test(rawText)) {
    return `'${rawText}`;
  }
  return rawText;
}

export function escapeCsvField(
  rawValue: string | number | boolean | null | undefined,
  options?: { isNumericColumn?: boolean }
): string {
  if (rawValue === null || rawValue === undefined) {
    return '';
  }
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) {
      return '';
    }
    return String(rawValue);
  }
  const text = neutralizeCsvFormula(String(rawValue), options);
  if (
    text.includes(',') ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r')
  ) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function serializeCsvRows(
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
  columnNumericFlags?: readonly boolean[],
  includeBom = true
): string {
  const lines = rows.map((row) =>
    row
      .map((cell, idx) =>
        escapeCsvField(cell, { isNumericColumn: Boolean(columnNumericFlags?.[idx]) })
      )
      .join(',')
  );
  const body = lines.join('\r\n');
  return includeBom ? `\uFEFF${body}` : body;
}

export function escapeHtml(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) {
    return '';
  }
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSharePercent(shareBps: number): string {
  return `${(shareBps / 100).toFixed(2)}%`;
}

function formatDurationMinutes(totalMinutes: number): string {
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

function buildBreakdownSection(
  title: string,
  items: readonly ReportBreakdownItem[],
  currencyCode: CurrencyCode
): ExportReportSection {
  return {
    title,
    emptyMessage: 'No active breakdown rows in selected period.',
    columns: [
      { header: 'Category', align: 'left' },
      { header: 'Count', align: 'right', isNumericColumn: true },
      { header: 'Share', align: 'right' },
      { header: `Amount (${currencyCode})`, align: 'right' },
    ],
    rows: items.map((item) => ({
      cells: [
        item.label,
        item.count,
        formatSharePercent(item.shareBps),
        formatReportMoney(item.amountPaise, currencyCode),
      ],
    })),
  };
}

function buildChannelSection(
  channels: readonly ChannelBreakdownEntry[],
  currencyCode: CurrencyCode
): ExportReportSection {
  return {
    title: 'Payment Channel Breakdown',
    emptyMessage: 'No payment channel activity recorded.',
    columns: [
      { header: 'Channel', align: 'left' },
      { header: 'Count', align: 'right', isNumericColumn: true },
      { header: 'Share', align: 'right' },
      { header: `Amount (${currencyCode})`, align: 'right' },
    ],
    rows: channels.map((ch) => ({
      cells: [
        ch.method,
        ch.count,
        formatSharePercent(ch.shareBps),
        formatReportMoney(ch.amountPaise, currencyCode),
      ],
    })),
  };
}

function buildFinRecSummaryRows(
  finRec: {
    readonly totalActiveIncomePaise: MoneyPaise;
    readonly nonSalaryExpensePaise: MoneyPaise;
    readonly paidSalaryExpensePaise: MoneyPaise;
    readonly operatingSurplusPaise: MoneyPaise;
    readonly cashBasisNetProfitPaise: MoneyPaise;
    readonly payableSalariesPaise: MoneyPaise;
  },
  cashBalancePaise: MoneyPaise,
  currencyCode: CurrencyCode
): readonly ExportSummaryRow[] {
  return [
    { label: 'Cash Balance', value: formatReportMoney(cashBalancePaise, currencyCode), isMonetary: true },
    {
      label: 'Active Income',
      value: formatReportMoney(finRec.totalActiveIncomePaise, currencyCode),
      isMonetary: true,
    },
    {
      label: 'Non-Salary Expenses',
      value: formatReportMoney(finRec.nonSalaryExpensePaise, currencyCode),
      isMonetary: true,
    },
    {
      label: 'Paid Salaries',
      value: formatReportMoney(finRec.paidSalaryExpensePaise, currencyCode),
      isMonetary: true,
    },
    {
      label: 'Operating Surplus',
      value: formatReportMoney(finRec.operatingSurplusPaise, currencyCode),
      isMonetary: true,
    },
    {
      label: 'Cash-Basis Net Profit',
      value: formatReportMoney(finRec.cashBasisNetProfitPaise, currencyCode),
      isMonetary: true,
    },
    {
      label: 'Payable Salaries (Liability)',
      value: formatReportMoney(finRec.payableSalariesPaise, currencyCode),
      isMonetary: true,
    },
  ];
}

function formatPeriodWindow(startDate: string, endDate: string): string {
  return startDate === endDate ? startDate : `${startDate} to ${endDate}`;
}

function buildBusinessExportModel(
  report: BusinessReportResult,
  generatedAtIso: string
): ReportExportDocumentModel {
  const { scope } = report;
  const ccy = scope.currencyCode;
  const periodLine = formatPeriodWindow(scope.dateRange.startDate, scope.dateRange.endDate);
  const scopeLine = `Business: ${scope.businessName} (${scope.businessStatus}) · Owner: ${scope.ownerId}`;
  const disclosures: string[] = [REPORT_NOTICES.OD_007_READ_ONLY];

  switch (report.reportType) {
    case 'INCOME':
      return {
        title: 'Business Income Report',
        subtitle: `${scope.businessName} (${ccy})`,
        scopeLine,
        currencySummary: ccy,
        periodLine,
        generatedAtIso,
        disclosures,
        summaryRows: [
          {
            label: 'Total Active Income',
            value: formatReportMoney(report.totalActiveIncomePaise, ccy),
            isMonetary: true,
          },
          { label: 'Active Entries', value: String(report.activeEntryCount) },
          { label: 'Excluded Reversed Entries', value: String(report.reversedCount) },
        ],
        sections: [
          buildBreakdownSection('Income by Category', report.categories, ccy),
          buildChannelSection(report.channels, ccy),
          {
            title: 'Income Transactions',
            emptyMessage: 'No active income transactions for this period.',
            isDetailSection: true,
            columns: [
              { header: 'Date', align: 'left' },
              { header: 'Category', align: 'left' },
              { header: 'Method', align: 'left' },
              { header: 'Description', align: 'left' },
              { header: `Amount (${ccy})`, align: 'right' },
            ],
            rows: report.entries.map((e) => ({
              cells: [
                e.transactionDate,
                e.categoryName,
                e.paymentMethod,
                e.description,
                formatReportMoney(e.amountPaise, ccy),
              ],
            })),
          },
        ],
      };

    case 'EXPENSE':
      return {
        title: 'Business Expense Report',
        subtitle: `${scope.businessName} (${ccy})`,
        scopeLine,
        currencySummary: ccy,
        periodLine,
        generatedAtIso,
        disclosures,
        summaryRows: [
          {
            label: 'Total Active Expenses',
            value: formatReportMoney(report.totalActiveExpensePaise, ccy),
            isMonetary: true,
          },
          {
            label: 'Non-Salary Operating Expenses',
            value: formatReportMoney(report.nonSalaryExpensePaise, ccy),
            isMonetary: true,
          },
          {
            label: 'Paid Salaries (SALARY_PAYMENTS)',
            value: formatReportMoney(report.paidSalaryExpensePaise, ccy),
            isMonetary: true,
          },
          { label: 'Active Entries', value: String(report.activeEntryCount) },
          { label: 'Excluded Reversed Entries', value: String(report.reversedCount) },
        ],
        sections: [
          buildBreakdownSection('Expenses by Category', report.categories, ccy),
          buildChannelSection(report.channels, ccy),
          {
            title: 'Expense Transactions',
            emptyMessage: 'No active expense transactions for this period.',
            isDetailSection: true,
            columns: [
              { header: 'Date', align: 'left' },
              { header: 'Category', align: 'left' },
              { header: 'Method', align: 'left' },
              { header: 'Salary Linked', align: 'left' },
              { header: 'Description', align: 'left' },
              { header: `Amount (${ccy})`, align: 'right' },
            ],
            rows: report.entries.map((e) => ({
              cells: [
                e.transactionDate,
                e.categoryName,
                e.paymentMethod,
                e.isSalaryLinked ? 'Yes' : 'No',
                e.description,
                formatReportMoney(e.amountPaise, ccy),
              ],
            })),
          },
        ],
      };

    case 'CASH_FLOW':
      disclosures.unshift(REPORT_NOTICES.FIN_REC_NET_PROFIT);
      return {
        title: 'Cash Flow & Channel Report',
        subtitle: `${scope.businessName} (${ccy})`,
        scopeLine,
        currencySummary: ccy,
        periodLine,
        generatedAtIso,
        disclosures,
        summaryRows: [
          {
            label: 'Opening Cash Balance',
            value: formatReportMoney(report.openingCashBalancePaise, ccy),
            isMonetary: true,
          },
          {
            label: 'Period Cash Net',
            value: formatReportMoney(report.periodCashNetPaise, ccy),
            isMonetary: true,
          },
          {
            label: 'Closing Cash Balance',
            value: formatReportMoney(report.closingCashBalancePaise, ccy),
            isMonetary: true,
          },
          ...buildFinRecSummaryRows(report.finRec, report.closingCashBalancePaise, ccy).slice(1),
        ],
        sections: [
          {
            title: 'All-Source Payment Channel Summary',
            emptyMessage: 'No payment channel movements in selected period.',
            columns: [
              { header: 'Channel', align: 'left' },
              { header: `Inflows (${ccy})`, align: 'right' },
              { header: `Outflows (${ccy})`, align: 'right' },
              { header: `Period Net (${ccy})`, align: 'right' },
              { header: `Closing Balance (${ccy})`, align: 'right' },
            ],
            rows: (
              [
                ['CASH', report.summary.channels.CASH, report.summary.channelClosingNetPaise.cashPaise],
                ['UPI', report.summary.channels.UPI, report.summary.channelClosingNetPaise.upiPaise],
                ['BANK', report.summary.channels.BANK, report.summary.channelClosingNetPaise.bankPaise],
                ['CARD', report.summary.channels.CARD, report.summary.channelClosingNetPaise.cardPaise],
              ] as const
            ).map(([label, flow, closing]) => ({
              cells: [
                label,
                formatMinorUnits(flow.inflowsPaise, ccy),
                formatMinorUnits(flow.outflowsPaise, ccy),
                formatMinorUnits(flow.netPaise, ccy),
                formatMinorUnits(closing, ccy),
              ],
            })),
          },
          {
            title: 'Daily Cash Roll-Up (Day N Closing == Day N+1 Opening)',
            emptyMessage: 'No daily cash breakdown rows supplied for this window.',
            isDetailSection: true,
            columns: [
              { header: 'Date', align: 'left' },
              { header: `Opening (${ccy})`, align: 'right' },
              { header: `Cash In (${ccy})`, align: 'right' },
              { header: `Cash Out (${ccy})`, align: 'right' },
              { header: `Closing (${ccy})`, align: 'right' },
            ],
            rows: report.dailyRollups.map((d) => ({
              cells: [
                d.date,
                formatReportMoney(d.openingCashBalancePaise, ccy),
                formatReportMoney(d.cashInflowPaise, ccy),
                formatReportMoney(d.cashOutflowPaise, ccy),
                formatReportMoney(d.closingCashBalancePaise, ccy),
              ],
            })),
          },
        ],
      };

    case 'EMPLOYEE':
      return {
        title: 'Employee Directory Report',
        subtitle: `${scope.businessName} (${ccy})`,
        scopeLine,
        currencySummary: ccy,
        periodLine,
        generatedAtIso,
        disclosures,
        summaryRows: [
          { label: 'Total Employees', value: String(report.totalCount) },
          { label: 'Active Employees', value: String(report.activeCount) },
          { label: 'Inactive Employees', value: String(report.inactiveCount) },
          {
            label: 'Total Open Advance Outstanding',
            value: formatReportMoney(report.totalOpenAdvanceOutstandingPaise, ccy),
            isMonetary: true,
          },
        ],
        sections: [
          {
            title: 'Employees',
            emptyMessage: 'No employees match the selected filters.',
            isDetailSection: true,
            columns: [
              { header: 'Code', align: 'left' },
              { header: 'Name', align: 'left' },
              { header: 'Role', align: 'left' },
              { header: 'Status', align: 'left' },
              { header: 'Joining Date', align: 'left' },
              { header: 'Salary Type', align: 'left' },
              { header: `Open Advances (${ccy})`, align: 'right' },
            ],
            rows: report.rows.map((r) => ({
              cells: [
                r.employeeCode,
                r.fullName,
                r.roleTitle || '-',
                r.status,
                r.joiningDate,
                r.salaryType ?? 'Unconfigured',
                formatReportMoney(r.openAdvanceOutstandingPaise, ccy),
              ],
            })),
          },
        ],
      };

    case 'ATTENDANCE':
      return {
        title: 'Attendance Summary Report',
        subtitle: `${scope.businessName} (${ccy})`,
        scopeLine,
        currencySummary: ccy,
        periodLine,
        generatedAtIso,
        disclosures,
        summaryRows: [
          { label: 'Employees Covered', value: String(report.totals.employeeCount) },
          { label: 'Present / Half-Day', value: `${report.totals.presentCount} / ${report.totals.halfDayCount}` },
          { label: 'Absent', value: String(report.totals.absentCount) },
          { label: 'Paid / Unpaid Leave', value: `${report.totals.paidLeaveCount} / ${report.totals.unpaidLeaveCount}` },
          { label: 'Holidays', value: String(report.totals.holidayCount) },
          { label: 'Total Overtime', value: formatDurationMinutes(report.totals.overtimeMinutes) },
          { label: 'Post-Finalization Corrections', value: String(report.totals.correctionCount) },
        ],
        sections: [
          {
            title: 'Employee Attendance Breakdown',
            emptyMessage: 'No attendance records found for this period.',
            isDetailSection: true,
            columns: [
              { header: 'Code', align: 'left' },
              { header: 'Employee', align: 'left' },
              { header: 'Present', align: 'right', isNumericColumn: true },
              { header: 'Absent', align: 'right', isNumericColumn: true },
              { header: 'Half-Day', align: 'right', isNumericColumn: true },
              { header: 'Paid Leave', align: 'right', isNumericColumn: true },
              { header: 'Unpaid Leave', align: 'right', isNumericColumn: true },
              { header: 'Holiday', align: 'right', isNumericColumn: true },
              { header: 'Overtime', align: 'right' },
              { header: 'Corrections', align: 'right', isNumericColumn: true },
            ],
            rows: report.rows.map((r) => ({
              cells: [
                r.employeeCode,
                r.fullName,
                r.presentCount,
                r.absentCount,
                r.halfDayCount,
                r.paidLeaveCount,
                r.unpaidLeaveCount,
                r.holidayCount,
                formatDurationMinutes(r.overtimeMinutes),
                r.correctionCount,
              ],
            })),
          },
        ],
      };

    case 'SALARY_PAYROLL':
      disclosures.push(REPORT_NOTICES.FLAG_SECURE_SALARY);
      return {
        title: 'Salary & Payroll Snapshot Report',
        subtitle: `${scope.businessName} (${ccy})`,
        scopeLine,
        currencySummary: ccy,
        periodLine,
        generatedAtIso,
        disclosures,
        summaryRows: [
          { label: 'Payroll Periods', value: String(report.periodCount) },
          { label: 'Payroll Items', value: String(report.itemCount) },
          { label: 'Total Gross Pay', value: formatReportMoney(report.totalGrossPayPaise, ccy), isMonetary: true },
          {
            label: 'Total Advance Deductions',
            value: formatReportMoney(report.totalAdvanceDeductionPaise, ccy),
            isMonetary: true,
          },
          { label: 'Total Net Payable', value: formatReportMoney(report.totalNetPayablePaise, ccy), isMonetary: true },
          { label: 'Total Paid', value: formatReportMoney(report.totalPaidPaise, ccy), isMonetary: true },
          {
            label: 'Remaining Payable Salaries',
            value: formatReportMoney(report.totalRemainingPayablePaise, ccy),
            isMonetary: true,
          },
        ],
        sections: [
          {
            title: 'Payroll Snapshot Items',
            emptyMessage: 'No finalized or matching payroll snapshot items in this period.',
            isDetailSection: true,
            columns: [
              { header: 'Period', align: 'left' },
              { header: 'Code', align: 'left' },
              { header: 'Employee Snapshot', align: 'left' },
              { header: 'Status', align: 'left' },
              { header: `Gross (${ccy})`, align: 'right' },
              { header: `Adv Ded (${ccy})`, align: 'right' },
              { header: `Net (${ccy})`, align: 'right' },
              { header: `Paid (${ccy})`, align: 'right' },
              { header: `Balance (${ccy})`, align: 'right' },
            ],
            rows: report.rows.map((r) => ({
              cells: [
                r.periodLabel,
                r.employeeCodeSnapshot,
                r.employeeNameSnapshot,
                r.status,
                formatReportMoney(r.grossPayPaise, ccy),
                formatReportMoney(r.advanceDeductionPaise, ccy),
                formatReportMoney(r.netPayablePaise, ccy),
                formatReportMoney(r.paidPaise, ccy),
                formatReportMoney(r.remainingPayablePaise, ccy),
              ],
            })),
          },
        ],
      };

    case 'SALARY_ADVANCE':
      return {
        title: 'Salary Advance Report',
        subtitle: `${scope.businessName} (${ccy})`,
        scopeLine,
        currencySummary: ccy,
        periodLine,
        generatedAtIso,
        disclosures,
        summaryRows: [
          { label: 'Active / Settled Advances', value: String(report.activeAdvanceCount) },
          { label: 'Cancelled / Reversed', value: `${report.cancelledCount} / ${report.reversedCount}` },
          { label: 'Total Issued', value: formatReportMoney(report.totalIssuedPaise, ccy), isMonetary: true },
          {
            label: 'Repaid (Manual / Payroll)',
            value: `${formatReportMoney(report.totalManualRepaidPaise, ccy)} / ${formatReportMoney(report.totalPayrollDeductedPaise, ccy)}`,
          },
          { label: 'Total Repaid', value: formatReportMoney(report.totalRepaidPaise, ccy), isMonetary: true },
          {
            label: 'Total Outstanding',
            value: formatReportMoney(report.totalOutstandingPaise, ccy),
            isMonetary: true,
          },
        ],
        sections: [
          {
            title: 'Salary Advances',
            emptyMessage: 'No salary advances found for this filter.',
            isDetailSection: true,
            columns: [
              { header: 'Issued Date', align: 'left' },
              { header: 'Code', align: 'left' },
              { header: 'Employee', align: 'left' },
              { header: 'Method', align: 'left' },
              { header: 'Status', align: 'left' },
              { header: `Issued (${ccy})`, align: 'right' },
              { header: `Repaid (${ccy})`, align: 'right' },
              { header: `Outstanding (${ccy})`, align: 'right' },
            ],
            rows: report.rows.map((r) => ({
              cells: [
                r.issueDate,
                r.employeeCode,
                r.employeeName,
                r.paymentMethod,
                r.status,
                formatReportMoney(r.principalPaise, ccy),
                formatReportMoney(r.repaidPaise, ccy),
                formatReportMoney(r.outstandingPaise, ccy),
              ],
            })),
          },
        ],
      };
  }
}

function buildConsolidatedExportModel(
  report: ConsolidatedOwnerReportResult,
  generatedAtIso: string
): ReportExportDocumentModel {
  const periodLine = formatPeriodWindow(report.dateRange.startDate, report.dateRange.endDate);
  const currencies = report.currencyGroups.map((g) => g.currencyCode);
  const currencySummary = currencies.length > 0 ? currencies.join(', ') : 'None';
  const disclosures: string[] = [REPORT_NOTICES.FIN_REC_NET_PROFIT, REPORT_NOTICES.OD_007_READ_ONLY];
  if (report.multiCurrencyNotice) {
    disclosures.unshift(report.multiCurrencyNotice);
  }
  disclosures.push(REPORT_NOTICES.FLAG_SECURE_SALARY);

  const summaryRows: ExportSummaryRow[] = [
    { label: 'Businesses Included', value: String(report.totalBusinessCount) },
    {
      label: 'Active / Archived (OD-001)',
      value: `${report.activeBusinessCount} / ${report.archivedBusinessCount}`,
    },
    { label: 'Currencies Represented (OD-010)', value: currencySummary },
  ];

  const sections: ExportReportSection[] = report.currencyGroups.map((group) => {
    const ccy = group.currencyCode;
    return {
      title: `Currency Group: ${ccy}`,
      badge: `${group.totals.businessCount} businesses`,
      emptyMessage: `No businesses recorded in ${ccy}.`,
      columns: [
        { header: 'Business', align: 'left' },
        { header: 'Status', align: 'left' },
        { header: `Income (${ccy})`, align: 'right' },
        { header: `OpEx (${ccy})`, align: 'right' },
        { header: `Paid Salaries (${ccy})`, align: 'right' },
        { header: `Cash-Basis Net Profit (${ccy})`, align: 'right' },
        { header: `Ending Cash (${ccy})`, align: 'right' },
        { header: `Payable Salaries (${ccy})`, align: 'right' },
        { header: `Open Advances (${ccy})`, align: 'right' },
      ],
      rows: [
        ...group.businesses.map((b) => ({
          cells: [
            b.businessName,
            b.businessStatus,
            formatReportMoney(b.activeIncomePaise, ccy),
            formatReportMoney(b.nonSalaryExpensePaise, ccy),
            formatReportMoney(b.paidSalaryExpensePaise, ccy),
            formatReportMoney(b.cashBasisNetProfitPaise, ccy),
            formatReportMoney(b.endingCashBalancePaise, ccy),
            formatReportMoney(b.payableSalariesPaise, ccy),
            formatReportMoney(b.openAdvanceOutstandingPaise, ccy),
          ],
        })),
        {
          cells: [
            `CONSOLIDATED TOTAL (${ccy} ONLY)`,
            `${group.totals.activeBusinessCount} Active / ${group.totals.archivedBusinessCount} Archived`,
            formatReportMoney(group.totals.consolidatedIncomePaise, ccy),
            formatReportMoney(group.totals.consolidatedNonSalaryOpExPaise, ccy),
            formatReportMoney(group.totals.consolidatedPaidSalariesPaise, ccy),
            formatReportMoney(group.totals.consolidatedCashBasisNetProfitPaise, ccy),
            formatReportMoney(group.totals.consolidatedEndingCashBalancePaise, ccy),
            formatReportMoney(group.totals.consolidatedPayableSalariesPaise, ccy),
            formatReportMoney(group.totals.consolidatedOpenAdvanceOutstandingPaise, ccy),
          ],
        },
      ],
    };
  });

  if (sections.length === 0) {
    sections.push({
      title: 'Consolidated Portfolio',
      emptyMessage: 'No owned businesses match the selected filter.',
      columns: [{ header: 'Business', align: 'left' }],
      rows: [],
    });
  }

  return {
    title: 'Owner Consolidated Portfolio Report',
    subtitle: `${report.ownerName} (${currencySummary})`,
    scopeLine: `Owner: ${report.ownerName} · Strict Owner Isolation (${report.ownerId})`,
    currencySummary,
    periodLine,
    generatedAtIso,
    disclosures,
    summaryRows,
    sections,
  };
}

export function buildExportDocumentModel(
  report: AnyExportableReport,
  generatedAtIso = new Date().toISOString()
): ReportExportDocumentModel {
  if (report.reportType === 'OWNER_CONSOLIDATED') {
    return buildConsolidatedExportModel(report, generatedAtIso);
  }
  return buildBusinessExportModel(report, generatedAtIso);
}

export function formatReportToCsv(
  report: AnyExportableReport,
  options?: ExportCsvOptions
): string {
  const model = buildExportDocumentModel(report, options?.generatedAtIso);
  const includeBom = options?.includeBom ?? true;
  const csvLines: string[] = [];

  const pushCsvRow = (
    cells: readonly (string | number | boolean | null | undefined)[],
    numericFlags?: readonly boolean[]
  ) => {
    csvLines.push(
      cells
        .map((c, idx) => escapeCsvField(c, { isNumericColumn: Boolean(numericFlags?.[idx]) }))
        .join(',')
    );
  };

  pushCsvRow(['Report Title', model.title]);
  pushCsvRow(['Scope', model.scopeLine]);
  pushCsvRow(['Currencies', model.currencySummary]);
  pushCsvRow(['Period', model.periodLine]);
  pushCsvRow(['Generated At (UTC)', model.generatedAtIso]);
  for (const notice of model.disclosures) {
    pushCsvRow(['Notice', notice]);
  }
  pushCsvRow([]);
  pushCsvRow(['Summary Metric', 'Value']);
  for (const metric of model.summaryRows) {
    pushCsvRow([metric.label, metric.value], [false, Boolean(metric.isMonetary)]);
  }

  for (const section of model.sections) {
    pushCsvRow([]);
    pushCsvRow([section.badge ? `${section.title} (${section.badge})` : section.title]);
    pushCsvRow(section.columns.map((col) => col.header));
    if (section.rows.length === 0) {
      pushCsvRow([section.emptyMessage]);
      continue;
    }
    const flags = section.columns.map((c) => Boolean(c.isNumericColumn));
    for (const row of section.rows) {
      pushCsvRow(row.cells, flags);
    }
  }

  const body = csvLines.join('\r\n');
  return includeBom ? `\uFEFF${body}` : body;
}

export function buildReportHtmlDocument(
  report: AnyExportableReport,
  options?: ExportHtmlOptions
): string {
  const model = buildExportDocumentModel(report, options?.generatedAtIso);
  const maxDetailRows =
    options?.maxDetailRows && options.maxDetailRows > 0
      ? Math.floor(options.maxDetailRows)
      : MAX_PDF_DETAIL_ROWS;

  const summaryHtml = model.summaryRows
    .map(
      (row) =>
        `<div class="summary-card"><div class="summary-label">${escapeHtml(row.label)}</div><div class="summary-value tabular">${escapeHtml(row.value)}</div></div>`
    )
    .join('');

  const disclosuresHtml = model.disclosures
    .map((d) => `<div class="notice-pill">${escapeHtml(d)}</div>`)
    .join('');

  const sectionsHtml = model.sections
    .map((section) => {
      const capTriggered = section.isDetailSection && section.rows.length > maxDetailRows;
      const visibleRows = capTriggered ? section.rows.slice(0, maxDetailRows) : section.rows;

      const headerCells = section.columns
        .map(
          (col) =>
            `<th class="${col.align === 'right' ? 'num' : 'txt'}">${escapeHtml(col.header)}</th>`
        )
        .join('');

      const bodyHtml =
        visibleRows.length === 0
          ? `<tr><td colspan="${section.columns.length}" class="empty-cell">${escapeHtml(section.emptyMessage)}</td></tr>`
          : visibleRows
              .map((row) => {
                const cells = row.cells
                  .map((cell, idx) => {
                    const col = section.columns[idx];
                    const cls = col?.align === 'right' ? 'num tabular' : 'txt';
                    return `<td class="${cls}">${escapeHtml(cell ?? '')}</td>`;
                  })
                  .join('');
                return `<tr>${cells}</tr>`;
              })
              .join('');

      const capNotice = capTriggered
        ? `<div class="cap-note">Showing first ${maxDetailRows} of ${section.rows.length} rows in PDF to preserve device memory; export CSV for the full dataset.</div>`
        : '';

      return `<section class="section">
        <div class="section-head">
          <h2>${escapeHtml(section.title)}</h2>
          ${section.badge ? `<span class="badge">${escapeHtml(section.badge)}</span>` : ''}
        </div>
        ${capNotice}
        <table>
          <thead><tr>${headerCells}</tr></thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(model.title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 16px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Tamil", sans-serif;
    color: #1e1b4b;
    background: #ffffff;
    font-size: 11px;
    line-height: 1.4;
  }
  .header {
    border-bottom: 2px solid #6d28d9;
    padding-bottom: 10px;
    margin-bottom: 12px;
  }
  .brand { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; color: #6d28d9; text-transform: uppercase; }
  h1 { margin: 2px 0 4px; font-size: 18px; color: #1e1b4b; }
  .meta { font-size: 10px; color: #475569; margin: 2px 0; }
  .notices { margin: 8px 0 12px; display: flex; flex-direction: column; gap: 4px; }
  .notice-pill {
    background: #f5f3ff;
    border-left: 3px solid #6d28d9;
    padding: 5px 8px;
    font-size: 10px;
    color: #312e81;
  }
  .summary-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-bottom: 14px;
  }
  .summary-card {
    border: 1px solid #e2e8f0;
    border-radius: 6px;
    padding: 7px 9px;
    background: #fafaf9;
    break-inside: avoid;
  }
  .summary-label { font-size: 9px; color: #64748b; text-transform: uppercase; }
  .summary-value { font-size: 12px; font-weight: 700; color: #0f172a; margin-top: 2px; }
  .section { margin-top: 14px; }
  .section-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
  h2 { margin: 0; font-size: 13px; color: #1e1b4b; }
  .badge {
    background: #ede9fe;
    color: #5b21b6;
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 9px;
    font-weight: 600;
  }
  .cap-note {
    background: #fffbeb;
    border-left: 3px solid #d97706;
    padding: 5px 8px;
    margin-bottom: 6px;
    font-size: 10px;
    color: #92400e;
  }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 5px 6px; vertical-align: top; }
  th { background: #f8fafc; font-weight: 700; color: #334155; font-size: 10px; border-top: 1px solid #cbd5e1; }
  .txt { text-align: left; }
  .num { text-align: right; white-space: nowrap; }
  .tabular { font-variant-numeric: tabular-nums; }
  .empty-cell { text-align: center; color: #64748b; padding: 10px; font-style: italic; }
</style>
</head>
<body>
  <div class="header">
    <div class="brand">RUVILO · Offline Business Report</div>
    <h1>${escapeHtml(model.title)}</h1>
    <div class="meta">${escapeHtml(model.scopeLine)}</div>
    <div class="meta">Period: ${escapeHtml(model.periodLine)} · Currencies: ${escapeHtml(model.currencySummary)} · Generated: ${escapeHtml(model.generatedAtIso)}</div>
  </div>
  <div class="notices">${disclosuresHtml}</div>
  <div class="summary-grid">${summaryHtml}</div>
  ${sectionsHtml}
</body>
</html>`;
}

export { toMoneyPaise };
