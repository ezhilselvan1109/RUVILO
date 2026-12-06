import {
  parseBusinessDate,
  parsePeriodMonth,
  type BusinessDate,
  type PeriodMonth,
} from '@core/domain/BusinessDate';
import {
  formatMinorUnits,
  roundHalfUpBigInt,
  toMoneyPaise,
  toNonNegativePaise,
  type MoneyPaise,
} from '@core/domain/MoneyPaise';
import { PAYMENT_METHODS, type PaymentMethod } from '@core/domain/PaymentMethod';
import { DomainRuleError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { AdvanceStatus } from '@features/advances/domain/advancePolicy';
import {
  computeCashAndChannelSummary,
  type CashAndChannelSummary,
  type CashFinRecMetrics,
  type PeriodPaymentAggregateRow,
  type SimpleChannelAmounts,
} from '@features/cash/domain/cashPolicy';
import type { EmployeeStatus } from '@features/employees/domain/employeePolicy';
import type { PayrollStatus } from '@features/payroll/domain/payrollPolicy';
import type { SalaryType } from '@features/salary/domain/salaryPolicy';

export const BUSINESS_REPORT_TYPES = [
  'INCOME',
  'EXPENSE',
  'CASH_FLOW',
  'EMPLOYEE',
  'ATTENDANCE',
  'SALARY_PAYROLL',
  'SALARY_ADVANCE',
] as const;

export type BusinessReportType = (typeof BUSINESS_REPORT_TYPES)[number];

export const REPORT_PERIOD_PRESETS = ['DAILY', 'MONTHLY', 'CUSTOM'] as const;
export type ReportPeriodPreset = (typeof REPORT_PERIOD_PRESETS)[number];

export type ReportBusinessStatus = 'ACTIVE' | 'ARCHIVED';
export type ExpenseReportScope = 'ALL' | 'NON_SALARY_OPEX' | 'PAID_SALARIES';
export type CurrencyCode = string;

export const REPORT_NOTICES = {
  FIN_REC_NET_PROFIT:
    'Cash-basis management metric — excludes unpaid finalized payroll, advances, and cash drawer adjustments.',
  OD_007_READ_ONLY:
    'Read-only report: viewing or exporting never closes or alters accounting periods (OD-007).',
  OD_010_MULTI_CURRENCY:
    'Multi-Currency Portfolio (OD-010): Totals are strictly grouped per currency and are never combined or converted.',
  FLAG_SECURE_SALARY:
    'Salary/Payroll report honors security.flagSecureEnabled (W4-F11-Q4).',
} as const;

export const MAX_PDF_DETAIL_ROWS = 500;

export interface ReportDateRange {
  readonly preset: ReportPeriodPreset;
  readonly startDate: BusinessDate;
  readonly endDate: BusinessDate;
  readonly periodMonth?: PeriodMonth;
}

export interface ReportScopeMetadata {
  readonly ownerId: string;
  readonly businessId: string;
  readonly businessName: string;
  readonly businessStatus: ReportBusinessStatus;
  readonly currencyCode: CurrencyCode;
  readonly dateRange: ReportDateRange;
}

export interface BreakdownAggregateInput {
  readonly key: string;
  readonly label: string;
  readonly amountPaise: number;
  readonly count: number;
  readonly currencyCode?: CurrencyCode;
}

export interface ReportBreakdownItem {
  readonly key: string;
  readonly label: string;
  readonly amountPaise: MoneyPaise;
  readonly count: number;
  readonly shareBps: number;
}

export interface ChannelBreakdownEntry {
  readonly method: PaymentMethod;
  readonly amountPaise: MoneyPaise;
  readonly count: number;
  readonly shareBps: number;
}

export interface ChannelAggregateInput {
  readonly method: PaymentMethod;
  readonly amountPaise: number;
  readonly count: number;
  readonly currencyCode?: CurrencyCode;
}

export interface IncomeReportEntry {
  readonly id: string;
  readonly transactionDate: BusinessDate;
  readonly categoryName: string;
  readonly paymentMethod: PaymentMethod;
  readonly description: string;
  readonly amountPaise: MoneyPaise;
  readonly currencyCode?: CurrencyCode;
}

export interface IncomeReportResult {
  readonly reportType: 'INCOME';
  readonly scope: ReportScopeMetadata;
  readonly totalActiveIncomePaise: MoneyPaise;
  readonly activeEntryCount: number;
  readonly reversedCount: number;
  readonly categories: readonly ReportBreakdownItem[];
  readonly channels: readonly ChannelBreakdownEntry[];
  readonly entries: readonly IncomeReportEntry[];
}

export interface ExpenseReportEntry {
  readonly id: string;
  readonly transactionDate: BusinessDate;
  readonly categoryName: string;
  readonly paymentMethod: PaymentMethod;
  readonly description: string;
  readonly amountPaise: MoneyPaise;
  readonly salaryPaymentId: string | null;
  readonly isSalaryLinked: boolean;
  readonly currencyCode?: CurrencyCode;
}

export interface ExpenseReportResult {
  readonly reportType: 'EXPENSE';
  readonly scope: ReportScopeMetadata;
  readonly expenseScope: ExpenseReportScope;
  readonly totalActiveExpensePaise: MoneyPaise;
  readonly nonSalaryExpensePaise: MoneyPaise;
  readonly paidSalaryExpensePaise: MoneyPaise;
  readonly activeEntryCount: number;
  readonly reversedCount: number;
  readonly categories: readonly ReportBreakdownItem[];
  readonly channels: readonly ChannelBreakdownEntry[];
  readonly entries: readonly ExpenseReportEntry[];
}

export interface DailyCashMovementInput {
  readonly date: BusinessDate;
  readonly cashInflowPaise: number;
  readonly cashOutflowPaise: number;
  readonly currencyCode?: CurrencyCode;
}

export interface DailyCashFlowRow {
  readonly date: BusinessDate;
  readonly openingCashBalancePaise: MoneyPaise;
  readonly cashInflowPaise: MoneyPaise;
  readonly cashOutflowPaise: MoneyPaise;
  readonly netCashChangePaise: MoneyPaise;
  readonly closingCashBalancePaise: MoneyPaise;
}

export interface CashFlowReportResult {
  readonly reportType: 'CASH_FLOW';
  readonly scope: ReportScopeMetadata;
  readonly openingCashBalancePaise: MoneyPaise;
  readonly periodCashNetPaise: MoneyPaise;
  readonly closingCashBalancePaise: MoneyPaise;
  readonly hasNegativeClosingCash: boolean;
  readonly summary: CashAndChannelSummary;
  readonly finRec: CashFinRecMetrics;
  readonly dailyRollups: readonly DailyCashFlowRow[];
}

export interface EmployeeReportRowInput {
  readonly employeeId: string;
  readonly employeeCode: string;
  readonly fullName: string;
  readonly roleTitle: string;
  readonly status: EmployeeStatus;
  readonly joiningDate: BusinessDate;
  readonly exitDate: BusinessDate | null;
  readonly salaryType: SalaryType | null;
  readonly openAdvanceCount: number;
  readonly openAdvanceOutstandingPaise: number;
  readonly currencyCode?: CurrencyCode;
}

export interface EmployeeReportRow {
  readonly employeeId: string;
  readonly employeeCode: string;
  readonly fullName: string;
  readonly roleTitle: string;
  readonly status: EmployeeStatus;
  readonly joiningDate: BusinessDate;
  readonly exitDate: BusinessDate | null;
  readonly salaryType: SalaryType | null;
  readonly openAdvanceCount: number;
  readonly openAdvanceOutstandingPaise: MoneyPaise;
}

export interface EmployeeReportResult {
  readonly reportType: 'EMPLOYEE';
  readonly scope: ReportScopeMetadata;
  readonly totalCount: number;
  readonly activeCount: number;
  readonly inactiveCount: number;
  readonly totalOpenAdvanceCount: number;
  readonly totalOpenAdvanceOutstandingPaise: MoneyPaise;
  readonly rows: readonly EmployeeReportRow[];
}

export interface AttendanceReportRowInput {
  readonly employeeId: string;
  readonly employeeCode: string;
  readonly fullName: string;
  readonly employeeStatus: EmployeeStatus;
  readonly presentCount: number;
  readonly absentCount: number;
  readonly halfDayCount: number;
  readonly paidLeaveCount: number;
  readonly unpaidLeaveCount: number;
  readonly holidayCount: number;
  readonly overtimeMinutes: number;
  readonly unmarkedDaysCount: number;
  readonly correctionCount: number;
}

export interface AttendanceReportTotals {
  readonly employeeCount: number;
  readonly presentCount: number;
  readonly absentCount: number;
  readonly halfDayCount: number;
  readonly paidLeaveCount: number;
  readonly unpaidLeaveCount: number;
  readonly holidayCount: number;
  readonly overtimeMinutes: number;
  readonly unmarkedDaysCount: number;
  readonly correctionCount: number;
}

export interface AttendanceReportResult {
  readonly reportType: 'ATTENDANCE';
  readonly scope: ReportScopeMetadata;
  readonly totals: AttendanceReportTotals;
  readonly rows: readonly AttendanceReportRowInput[];
}

export interface SalaryPayrollReportRowInput {
  readonly payrollItemId: string;
  readonly payrollPeriodId: string;
  readonly periodLabel: string;
  readonly periodStartDate: BusinessDate;
  readonly periodEndDate: BusinessDate;
  readonly periodStatus: PayrollStatus;
  readonly employeeId: string;
  readonly employeeCodeSnapshot: string;
  readonly employeeNameSnapshot: string;
  readonly status: PayrollStatus;
  readonly finalizedAtUtc: string | null;
  readonly basicEarnedPaise: number;
  readonly overtimePayPaise: number;
  readonly grossPayPaise: number;
  readonly unpaidDeductionPaise: number;
  readonly standardDeductionPaise: number;
  readonly controlledAdjustmentPaise: number;
  readonly manualAdjustmentPaise: number;
  readonly advanceDeductionPaise: number;
  readonly netPayablePaise: number;
  readonly paidPaise: number;
  readonly remainingPayablePaise: number;
  readonly currencyCode?: CurrencyCode;
}

export interface SalaryPayrollReportRow {
  readonly payrollItemId: string;
  readonly payrollPeriodId: string;
  readonly periodLabel: string;
  readonly periodStartDate: BusinessDate;
  readonly periodEndDate: BusinessDate;
  readonly periodStatus: PayrollStatus;
  readonly employeeId: string;
  readonly employeeCodeSnapshot: string;
  readonly employeeNameSnapshot: string;
  readonly status: PayrollStatus;
  readonly finalizedAtUtc: string | null;
  readonly basicEarnedPaise: MoneyPaise;
  readonly overtimePayPaise: MoneyPaise;
  readonly grossPayPaise: MoneyPaise;
  readonly unpaidDeductionPaise: MoneyPaise;
  readonly standardDeductionPaise: MoneyPaise;
  readonly controlledAdjustmentPaise: MoneyPaise;
  readonly manualAdjustmentPaise: MoneyPaise;
  readonly advanceDeductionPaise: MoneyPaise;
  readonly netPayablePaise: MoneyPaise;
  readonly paidPaise: MoneyPaise;
  readonly remainingPayablePaise: MoneyPaise;
}

export interface SalaryPayrollReportResult {
  readonly reportType: 'SALARY_PAYROLL';
  readonly scope: ReportScopeMetadata;
  readonly requiresFlagSecure: true;
  readonly periodCount: number;
  readonly itemCount: number;
  readonly totalBasicEarnedPaise: MoneyPaise;
  readonly totalOvertimePayPaise: MoneyPaise;
  readonly totalGrossPayPaise: MoneyPaise;
  readonly totalUnpaidDeductionPaise: MoneyPaise;
  readonly totalStandardDeductionPaise: MoneyPaise;
  readonly totalControlledAdjustmentPaise: MoneyPaise;
  readonly totalManualAdjustmentPaise: MoneyPaise;
  readonly totalAdvanceDeductionPaise: MoneyPaise;
  readonly totalNetPayablePaise: MoneyPaise;
  readonly totalPaidPaise: MoneyPaise;
  readonly totalRemainingPayablePaise: MoneyPaise;
  readonly rows: readonly SalaryPayrollReportRow[];
}

export interface SalaryAdvanceReportRowInput {
  readonly advanceId: string;
  readonly employeeId: string;
  readonly employeeCode: string;
  readonly employeeName: string;
  readonly issueDate: BusinessDate;
  readonly paymentMethod: PaymentMethod;
  readonly status: AdvanceStatus;
  readonly principalPaise: number;
  readonly manualRepaidPaise: number;
  readonly payrollDeductedPaise: number;
  readonly repaidPaise: number;
  readonly outstandingPaise: number;
  readonly currencyCode?: CurrencyCode;
}

export interface SalaryAdvanceReportRow {
  readonly advanceId: string;
  readonly employeeId: string;
  readonly employeeCode: string;
  readonly employeeName: string;
  readonly issueDate: BusinessDate;
  readonly paymentMethod: PaymentMethod;
  readonly status: AdvanceStatus;
  readonly principalPaise: MoneyPaise;
  readonly manualRepaidPaise: MoneyPaise;
  readonly payrollDeductedPaise: MoneyPaise;
  readonly repaidPaise: MoneyPaise;
  readonly outstandingPaise: MoneyPaise;
}

export interface SalaryAdvanceReportResult {
  readonly reportType: 'SALARY_ADVANCE';
  readonly scope: ReportScopeMetadata;
  readonly activeAdvanceCount: number;
  readonly cancelledCount: number;
  readonly reversedCount: number;
  readonly totalIssuedPaise: MoneyPaise;
  readonly totalManualRepaidPaise: MoneyPaise;
  readonly totalPayrollDeductedPaise: MoneyPaise;
  readonly totalRepaidPaise: MoneyPaise;
  readonly totalOutstandingPaise: MoneyPaise;
  readonly rows: readonly SalaryAdvanceReportRow[];
}

export type BusinessReportResult =
  | IncomeReportResult
  | ExpenseReportResult
  | CashFlowReportResult
  | EmployeeReportResult
  | AttendanceReportResult
  | SalaryPayrollReportResult
  | SalaryAdvanceReportResult;

export interface ConsolidatedBusinessMetricInput {
  readonly ownerId: string;
  readonly businessId: string;
  readonly businessName: string;
  readonly businessStatus: ReportBusinessStatus;
  readonly currencyCode: CurrencyCode;
  readonly activeIncomePaise: number;
  readonly nonSalaryExpensePaise: number;
  readonly paidSalaryExpensePaise: number;
  readonly endingCashBalancePaise: number;
  readonly payableSalariesPaise: number;
  readonly payrollNetPayablePaise: number;
  readonly openAdvanceOutstandingPaise: number;
}

export interface ConsolidatedBusinessRow {
  readonly businessId: string;
  readonly businessName: string;
  readonly businessStatus: ReportBusinessStatus;
  readonly currencyCode: CurrencyCode;
  readonly activeIncomePaise: MoneyPaise;
  readonly nonSalaryExpensePaise: MoneyPaise;
  readonly paidSalaryExpensePaise: MoneyPaise;
  readonly operatingSurplusPaise: MoneyPaise;
  readonly cashBasisNetProfitPaise: MoneyPaise;
  readonly endingCashBalancePaise: MoneyPaise;
  readonly payableSalariesPaise: MoneyPaise;
  readonly payrollNetPayablePaise: MoneyPaise;
  readonly openAdvanceOutstandingPaise: MoneyPaise;
}

export interface ConsolidatedCurrencyTotals {
  readonly businessCount: number;
  readonly activeBusinessCount: number;
  readonly archivedBusinessCount: number;
  readonly consolidatedIncomePaise: MoneyPaise;
  readonly consolidatedNonSalaryOpExPaise: MoneyPaise;
  readonly consolidatedPaidSalariesPaise: MoneyPaise;
  readonly consolidatedOperatingSurplusPaise: MoneyPaise;
  readonly consolidatedCashBasisNetProfitPaise: MoneyPaise;
  readonly consolidatedEndingCashBalancePaise: MoneyPaise;
  readonly consolidatedPayableSalariesPaise: MoneyPaise;
  readonly consolidatedPayrollNetPayablePaise: MoneyPaise;
  readonly consolidatedOpenAdvanceOutstandingPaise: MoneyPaise;
}

export interface ConsolidatedCurrencyGroup {
  readonly currencyCode: CurrencyCode;
  readonly totals: ConsolidatedCurrencyTotals;
  readonly businesses: readonly ConsolidatedBusinessRow[];
}

export interface ConsolidatedOwnerReportResult {
  readonly reportType: 'OWNER_CONSOLIDATED';
  readonly ownerId: string;
  readonly ownerName: string;
  readonly dateRange: ReportDateRange;
  readonly requiresFlagSecure: true;
  readonly totalBusinessCount: number;
  readonly activeBusinessCount: number;
  readonly archivedBusinessCount: number;
  readonly hasMultipleCurrencies: boolean;
  readonly multiCurrencyNotice: string | null;
  readonly currencyGroups: readonly ConsolidatedCurrencyGroup[];
}

const CURRENCY_CODE_RE = /^[A-Z]{3}$/;

export function normalizeCurrencyCode(raw: string | null | undefined): CurrencyCode {
  if (typeof raw !== 'string') {
    throw new ValidationError('Currency code is required.');
  }
  const normalized = raw.trim().toUpperCase();
  if (!CURRENCY_CODE_RE.test(normalized)) {
    throw new ValidationError(`Invalid currency code (expected 3-letter ISO code): ${raw}`);
  }
  return normalized;
}

export function assertSameCurrency(
  expectedCurrency: CurrencyCode,
  actualCurrency: CurrencyCode,
  context = 'currency operation'
): CurrencyCode {
  const expected = normalizeCurrencyCode(expectedCurrency);
  const actual = normalizeCurrencyCode(actualCurrency);
  if (expected !== actual) {
    throw new DomainRuleError(
      `OD-010 violation during ${context}: cannot combine ${expected} with ${actual}.`
    );
  }
  return expected;
}

export function addSameCurrencyPaise(
  currencyA: CurrencyCode,
  amountA: MoneyPaise,
  currencyB: CurrencyCode,
  amountB: MoneyPaise
): MoneyPaise {
  assertSameCurrency(currencyA, currencyB, 'monetary addition');
  return toMoneyPaise(amountA + amountB);
}

export function formatReportMoney(amountPaise: MoneyPaise, currencyCode: CurrencyCode): string {
  return formatMinorUnits(amountPaise, normalizeCurrencyCode(currencyCode));
}

function assertNonNegativeCount(value: number, fieldName: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(`${fieldName} must be a non-negative integer (got ${value}).`);
  }
  return value;
}

function requireNonEmptyText(raw: string | null | undefined, fieldName: string): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ValidationError(`${fieldName} must be a non-empty string.`);
  }
  return raw.trim();
}

function validateScopeMetadata(raw: ReportScopeMetadata): ReportScopeMetadata {
  const ownerId = requireNonEmptyText(raw.ownerId, 'ownerId');
  const businessId = requireNonEmptyText(raw.businessId, 'businessId');
  const businessName = requireNonEmptyText(raw.businessName, 'businessName');
  const currencyCode = normalizeCurrencyCode(raw.currencyCode);
  const dateRange = validateReportDateRange({
    preset: raw.dateRange.preset,
    startDate: raw.dateRange.startDate,
    endDate: raw.dateRange.endDate,
    periodMonth: raw.dateRange.periodMonth,
  });
  return {
    ownerId,
    businessId,
    businessName,
    businessStatus: raw.businessStatus,
    currencyCode,
    dateRange,
  };
}

export function validateReportDateRange(params: {
  preset: ReportPeriodPreset;
  startDate: string;
  endDate: string;
  periodMonth?: string;
}): ReportDateRange {
  const startDate = parseBusinessDate(params.startDate);
  const endDate = parseBusinessDate(params.endDate);
  if (endDate < startDate) {
    throw new ValidationError(
      `Report endDate (${endDate}) cannot be earlier than startDate (${startDate}).`
    );
  }
  if (params.preset === 'DAILY' && startDate !== endDate) {
    throw new ValidationError(
      `DAILY report preset requires startDate === endDate (${startDate} vs ${endDate}).`
    );
  }
  const periodMonth = params.periodMonth ? parsePeriodMonth(params.periodMonth) : undefined;
  return {
    preset: params.preset,
    startDate,
    endDate,
    periodMonth,
  };
}

export function resolveReportDateRange(params: {
  preset: ReportPeriodPreset;
  referenceDate?: string;
  periodMonth?: string;
  startDate?: string;
  endDate?: string;
}): ReportDateRange {
  if (params.preset === 'DAILY') {
    if (!params.referenceDate) {
      throw new ValidationError('DAILY report preset requires referenceDate.');
    }
    const day = parseBusinessDate(params.referenceDate);
    return { preset: 'DAILY', startDate: day, endDate: day };
  }
  if (params.preset === 'MONTHLY') {
    const rawMonth = params.periodMonth ?? params.referenceDate?.slice(0, 7);
    if (!rawMonth) {
      throw new ValidationError('MONTHLY report preset requires periodMonth.');
    }
    const month = parsePeriodMonth(rawMonth);
    const yearNum = Number(month.slice(0, 4));
    const monthNum = Number(month.slice(5, 7));
    const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    const startDate = parseBusinessDate(`${month}-01`);
    const endDate = parseBusinessDate(`${month}-${String(daysInMonth).padStart(2, '0')}`);
    return { preset: 'MONTHLY', startDate, endDate, periodMonth: month };
  }
  if (!params.startDate || !params.endDate) {
    throw new ValidationError('CUSTOM report preset requires startDate and endDate.');
  }
  return validateReportDateRange({
    preset: 'CUSTOM',
    startDate: params.startDate,
    endDate: params.endDate,
  });
}

export function addDaysToBusinessDate(date: BusinessDate, deltaDays: number): BusinessDate {
  if (!Number.isSafeInteger(deltaDays)) {
    throw new ValidationError(`deltaDays must be a safe integer (got ${deltaDays}).`);
  }
  const parsed = parseBusinessDate(date);
  const [y, m, d] = parsed.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yyyy = String(utc.getUTCFullYear());
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return parseBusinessDate(`${yyyy}-${mm}-${dd}`);
}

function computeShareBps(partPaise: number, totalPaise: number): number {
  if (totalPaise <= 0 || partPaise <= 0) {
    return 0;
  }
  return roundHalfUpBigInt(BigInt(partPaise) * 10000n, BigInt(totalPaise));
}

function buildBreakdownList(
  rows: readonly BreakdownAggregateInput[],
  expectedCurrency: CurrencyCode,
  expectedTotalPaise: number
): readonly ReportBreakdownItem[] {
  let sum = 0;
  const normalized = rows.map((row) => {
    if (row.currencyCode !== undefined) {
      assertSameCurrency(expectedCurrency, row.currencyCode, `breakdown row ${row.key}`);
    }
    const amountPaise = toNonNegativePaise(row.amountPaise);
    const count = assertNonNegativeCount(row.count, `count(${row.key})`);
    sum += amountPaise;
    return {
      key: row.key,
      label: requireNonEmptyText(row.label, 'breakdown label'),
      amountPaise,
      count,
    };
  });

  if (sum !== expectedTotalPaise) {
    throw new DomainRuleError(
      `Breakdown sum (${sum}) does not reconcile with total (${expectedTotalPaise}).`
    );
  }

  return normalized
    .map((item) => ({
      ...item,
      shareBps: computeShareBps(item.amountPaise, expectedTotalPaise),
    }))
    .sort((a, b) => b.amountPaise - a.amountPaise || a.label.localeCompare(b.label));
}

function buildChannelBreakdownList(
  rows: readonly ChannelAggregateInput[],
  expectedCurrency: CurrencyCode,
  expectedTotalPaise: number
): readonly ChannelBreakdownEntry[] {
  const byMethod = new Map<PaymentMethod, { amountPaise: number; count: number }>();
  for (const method of PAYMENT_METHODS) {
    byMethod.set(method, { amountPaise: 0, count: 0 });
  }

  let sum = 0;
  for (const row of rows) {
    if (row.currencyCode !== undefined) {
      assertSameCurrency(expectedCurrency, row.currencyCode, `channel ${row.method}`);
    }
    const amount = toNonNegativePaise(row.amountPaise);
    const count = assertNonNegativeCount(row.count, `channel count(${row.method})`);
    const existing = byMethod.get(row.method);
    if (!existing) {
      throw new ValidationError(`Unsupported payment method: ${row.method}`);
    }
    existing.amountPaise += amount;
    existing.count += count;
    sum += amount;
  }

  if (sum !== expectedTotalPaise) {
    throw new DomainRuleError(
      `Channel total (${sum}) does not reconcile with report total (${expectedTotalPaise}).`
    );
  }

  return PAYMENT_METHODS.map((method) => {
    const bucket = byMethod.get(method)!;
    return {
      method,
      amountPaise: toNonNegativePaise(bucket.amountPaise),
      count: bucket.count,
      shareBps: computeShareBps(bucket.amountPaise, expectedTotalPaise),
    };
  });
}

export function buildFinRecReportMetrics(params: {
  currencyCode: CurrencyCode;
  activeIncomePaise: number;
  nonSalaryExpensePaise: number;
  paidSalaryExpensePaise: number;
  payableSalariesPaise: number;
}): CashFinRecMetrics {
  normalizeCurrencyCode(params.currencyCode);
  const totalActiveIncomePaise = toNonNegativePaise(params.activeIncomePaise);
  const nonSalaryExpensePaise = toNonNegativePaise(params.nonSalaryExpensePaise);
  const paidSalaryExpensePaise = toNonNegativePaise(params.paidSalaryExpensePaise);
  const payableSalariesPaise = toNonNegativePaise(params.payableSalariesPaise);
  const operatingSurplusPaise = toMoneyPaise(
    totalActiveIncomePaise - (nonSalaryExpensePaise + paidSalaryExpensePaise)
  );
  const cashBasisNetProfitPaise = toMoneyPaise(
    totalActiveIncomePaise - nonSalaryExpensePaise - paidSalaryExpensePaise
  );

  return {
    totalActiveIncomePaise,
    nonSalaryExpensePaise,
    paidSalaryExpensePaise,
    operatingSurplusPaise,
    cashBasisNetProfitPaise,
    payableSalariesPaise,
  };
}

export function buildIncomeReport(params: {
  scope: ReportScopeMetadata;
  totalActiveIncomePaise: number;
  activeEntryCount: number;
  reversedCount: number;
  categories: readonly BreakdownAggregateInput[];
  channels: readonly ChannelAggregateInput[];
  entries?: readonly IncomeReportEntry[];
}): IncomeReportResult {
  const scope = validateScopeMetadata(params.scope);
  const totalActiveIncomePaise = toNonNegativePaise(params.totalActiveIncomePaise);
  const activeEntryCount = assertNonNegativeCount(params.activeEntryCount, 'activeEntryCount');
  const reversedCount = assertNonNegativeCount(params.reversedCount, 'reversedCount');

  const categories = buildBreakdownList(
    params.categories,
    scope.currencyCode,
    totalActiveIncomePaise
  );
  const channels = buildChannelBreakdownList(
    params.channels,
    scope.currencyCode,
    totalActiveIncomePaise
  );

  const entries = (params.entries ?? []).map((entry) => {
    if (entry.currencyCode !== undefined) {
      assertSameCurrency(scope.currencyCode, entry.currencyCode, `income entry ${entry.id}`);
    }
    return {
      ...entry,
      transactionDate: parseBusinessDate(entry.transactionDate),
      amountPaise: toNonNegativePaise(entry.amountPaise),
    };
  });

  return {
    reportType: 'INCOME',
    scope,
    totalActiveIncomePaise,
    activeEntryCount,
    reversedCount,
    categories,
    channels,
    entries,
  };
}

export function buildExpenseReport(params: {
  scope: ReportScopeMetadata;
  expenseScope?: ExpenseReportScope;
  nonSalaryExpensePaise: number;
  paidSalaryExpensePaise: number;
  activeEntryCount: number;
  reversedCount: number;
  categories: readonly BreakdownAggregateInput[];
  channels: readonly ChannelAggregateInput[];
  entries?: readonly ExpenseReportEntry[];
}): ExpenseReportResult {
  const scope = validateScopeMetadata(params.scope);
  const expenseScope = params.expenseScope ?? 'ALL';
  const nonSalaryExpensePaise = toNonNegativePaise(params.nonSalaryExpensePaise);
  const paidSalaryExpensePaise = toNonNegativePaise(params.paidSalaryExpensePaise);
  const totalActiveExpensePaise = toNonNegativePaise(
    nonSalaryExpensePaise + paidSalaryExpensePaise
  );
  const activeEntryCount = assertNonNegativeCount(params.activeEntryCount, 'activeEntryCount');
  const reversedCount = assertNonNegativeCount(params.reversedCount, 'reversedCount');

  const categories = buildBreakdownList(
    params.categories,
    scope.currencyCode,
    totalActiveExpensePaise
  );
  const channels = buildChannelBreakdownList(
    params.channels,
    scope.currencyCode,
    totalActiveExpensePaise
  );

  const entries = (params.entries ?? []).map((entry) => {
    if (entry.currencyCode !== undefined) {
      assertSameCurrency(scope.currencyCode, entry.currencyCode, `expense entry ${entry.id}`);
    }
    return {
      ...entry,
      transactionDate: parseBusinessDate(entry.transactionDate),
      amountPaise: toNonNegativePaise(entry.amountPaise),
      isSalaryLinked: entry.salaryPaymentId !== null,
    };
  });

  return {
    reportType: 'EXPENSE',
    scope,
    expenseScope,
    totalActiveExpensePaise,
    nonSalaryExpensePaise,
    paidSalaryExpensePaise,
    activeEntryCount,
    reversedCount,
    categories,
    channels,
    entries,
  };
}

export function buildDailyCashFlowRollups(params: {
  openingCashBalancePaise: number;
  startDate: BusinessDate;
  endDate: BusinessDate;
  currencyCode: CurrencyCode;
  dailyMovements: readonly DailyCashMovementInput[];
}): readonly DailyCashFlowRow[] {
  normalizeCurrencyCode(params.currencyCode);
  validateReportDateRange({
    preset: 'CUSTOM',
    startDate: params.startDate,
    endDate: params.endDate,
  });

  const movementByDate = new Map<BusinessDate, { inflow: number; outflow: number }>();
  for (const mv of params.dailyMovements) {
    if (mv.currencyCode !== undefined) {
      assertSameCurrency(params.currencyCode, mv.currencyCode, `daily cash flow ${mv.date}`);
    }
    const day = parseBusinessDate(mv.date);
    if (day < params.startDate || day > params.endDate) {
      throw new ValidationError(
        `Daily movement date ${day} is outside report range ${params.startDate}..${params.endDate}.`
      );
    }
    const inflow = toNonNegativePaise(mv.cashInflowPaise);
    const outflow = toNonNegativePaise(mv.cashOutflowPaise);
    const prev = movementByDate.get(day) ?? { inflow: 0, outflow: 0 };
    movementByDate.set(day, { inflow: prev.inflow + inflow, outflow: prev.outflow + outflow });
  }

  const rows: DailyCashFlowRow[] = [];
  let runningOpening = toMoneyPaise(params.openingCashBalancePaise);
  let cursor = params.startDate;

  while (cursor <= params.endDate) {
    const dayMovement = movementByDate.get(cursor) ?? { inflow: 0, outflow: 0 };
    const netChange = toMoneyPaise(dayMovement.inflow - dayMovement.outflow);
    const closing = toMoneyPaise(runningOpening + netChange);
    rows.push({
      date: cursor,
      openingCashBalancePaise: runningOpening,
      cashInflowPaise: toNonNegativePaise(dayMovement.inflow),
      cashOutflowPaise: toNonNegativePaise(dayMovement.outflow),
      netCashChangePaise: netChange,
      closingCashBalancePaise: closing,
    });
    runningOpening = closing;
    cursor = addDaysToBusinessDate(cursor, 1);
  }

  return rows;
}

export function verifyConsecutiveDayCashParity(rows: readonly DailyCashFlowRow[]): boolean {
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const curr = rows[i];
    if (addDaysToBusinessDate(prev.date, 1) !== curr.date) {
      throw new DomainRuleError(
        `Non-consecutive daily cash flow dates: ${prev.date} -> ${curr.date}.`
      );
    }
    if (prev.closingCashBalancePaise !== curr.openingCashBalancePaise) {
      throw new DomainRuleError(
        `Day N closing (${prev.closingCashBalancePaise}) !== Day N+1 opening (${curr.openingCashBalancePaise}) on ${curr.date}.`
      );
    }
  }
  return true;
}

export function buildCashFlowReport(params: {
  scope: ReportScopeMetadata;
  openingCashBalancePaise: number;
  cumulativeNetByMethod: Partial<Record<PaymentMethod, number>>;
  periodPaymentAggregates: readonly PeriodPaymentAggregateRow[];
  activeIncomePaise: number;
  nonSalaryExpensePaise: number;
  paidSalaryExpensePaise: number;
  payableSalariesPaise: number;
  dailyMovements?: readonly DailyCashMovementInput[];
}): CashFlowReportResult {
  const scope = validateScopeMetadata(params.scope);
  const openingCashBalancePaise = toMoneyPaise(params.openingCashBalancePaise);

  const summary = computeCashAndChannelSummary({
    asOfDate: scope.dateRange.endDate,
    startDate: scope.dateRange.startDate,
    endDate: scope.dateRange.endDate,
    cumulativeNetByMethod: params.cumulativeNetByMethod,
    periodPaymentAggregates: params.periodPaymentAggregates,
    activeIncomePaise: params.activeIncomePaise,
    nonSalaryExpensePaise: params.nonSalaryExpensePaise,
    paidSalaryExpensePaise: params.paidSalaryExpensePaise,
    payableSalariesPaise: params.payableSalariesPaise,
  });

  const periodCashNetPaise = summary.cashBreakdown.periodCashNetPaise;
  const expectedClosingCash = toMoneyPaise(openingCashBalancePaise + periodCashNetPaise);
  if (expectedClosingCash !== summary.physicalCashBalancePaise) {
    throw new DomainRuleError(
      `Cash Flow reconciliation mismatch: Opening (${openingCashBalancePaise}) + Period Net (${periodCashNetPaise}) = ${expectedClosingCash} != Cumulative Closing (${summary.physicalCashBalancePaise}).`
    );
  }

  const dailyRollups = params.dailyMovements
    ? buildDailyCashFlowRollups({
        openingCashBalancePaise,
        startDate: scope.dateRange.startDate,
        endDate: scope.dateRange.endDate,
        currencyCode: scope.currencyCode,
        dailyMovements: params.dailyMovements,
      })
    : [];

  if (dailyRollups.length > 0) {
    verifyConsecutiveDayCashParity(dailyRollups);
    const lastDayClosing = dailyRollups[dailyRollups.length - 1].closingCashBalancePaise;
    if (lastDayClosing !== summary.physicalCashBalancePaise) {
      throw new DomainRuleError(
        `Daily roll-up final closing balance (${lastDayClosing}) does not match period closing balance (${summary.physicalCashBalancePaise}).`
      );
    }
  }

  return {
    reportType: 'CASH_FLOW',
    scope,
    openingCashBalancePaise,
    periodCashNetPaise,
    closingCashBalancePaise: summary.physicalCashBalancePaise,
    hasNegativeClosingCash: summary.hasNegativeCashBalance,
    summary,
    finRec: summary.finRec,
    dailyRollups,
  };
}

export function buildEmployeeReport(params: {
  scope: ReportScopeMetadata;
  rows: readonly EmployeeReportRowInput[];
}): EmployeeReportResult {
  const scope = validateScopeMetadata(params.scope);

  let activeCount = 0;
  let inactiveCount = 0;
  let totalOpenAdvanceCount = 0;
  let totalOpenAdvanceOutstanding = 0;

  const rows: EmployeeReportRow[] = params.rows.map((row) => {
    if (row.currencyCode !== undefined) {
      assertSameCurrency(scope.currencyCode, row.currencyCode, `employee ${row.employeeCode}`);
    }
    const openAdvanceCount = assertNonNegativeCount(
      row.openAdvanceCount,
      `openAdvanceCount(${row.employeeCode})`
    );
    const openAdvanceOutstandingPaise = toNonNegativePaise(row.openAdvanceOutstandingPaise);

    if (row.status === 'ACTIVE') {
      activeCount += 1;
    } else {
      inactiveCount += 1;
    }
    totalOpenAdvanceCount += openAdvanceCount;
    totalOpenAdvanceOutstanding += openAdvanceOutstandingPaise;

    return {
      employeeId: requireNonEmptyText(row.employeeId, 'employeeId'),
      employeeCode: requireNonEmptyText(row.employeeCode, 'employeeCode'),
      fullName: requireNonEmptyText(row.fullName, 'fullName'),
      roleTitle: row.roleTitle.trim(),
      status: row.status,
      joiningDate: parseBusinessDate(row.joiningDate),
      exitDate: row.exitDate ? parseBusinessDate(row.exitDate) : null,
      salaryType: row.salaryType,
      openAdvanceCount,
      openAdvanceOutstandingPaise,
    };
  });

  return {
    reportType: 'EMPLOYEE',
    scope,
    totalCount: rows.length,
    activeCount,
    inactiveCount,
    totalOpenAdvanceCount,
    totalOpenAdvanceOutstandingPaise: toNonNegativePaise(totalOpenAdvanceOutstanding),
    rows,
  };
}

export function buildAttendanceReport(params: {
  scope: ReportScopeMetadata;
  rows: readonly AttendanceReportRowInput[];
}): AttendanceReportResult {
  const scope = validateScopeMetadata(params.scope);

  let presentCount = 0;
  let absentCount = 0;
  let halfDayCount = 0;
  let paidLeaveCount = 0;
  let unpaidLeaveCount = 0;
  let holidayCount = 0;
  let overtimeMinutes = 0;
  let unmarkedDaysCount = 0;
  let correctionCount = 0;

  const rows = params.rows.map((row) => {
    const normalized: AttendanceReportRowInput = {
      employeeId: requireNonEmptyText(row.employeeId, 'employeeId'),
      employeeCode: requireNonEmptyText(row.employeeCode, 'employeeCode'),
      fullName: requireNonEmptyText(row.fullName, 'fullName'),
      employeeStatus: row.employeeStatus,
      presentCount: assertNonNegativeCount(row.presentCount, 'presentCount'),
      absentCount: assertNonNegativeCount(row.absentCount, 'absentCount'),
      halfDayCount: assertNonNegativeCount(row.halfDayCount, 'halfDayCount'),
      paidLeaveCount: assertNonNegativeCount(row.paidLeaveCount, 'paidLeaveCount'),
      unpaidLeaveCount: assertNonNegativeCount(row.unpaidLeaveCount, 'unpaidLeaveCount'),
      holidayCount: assertNonNegativeCount(row.holidayCount, 'holidayCount'),
      overtimeMinutes: assertNonNegativeCount(row.overtimeMinutes, 'overtimeMinutes'),
      unmarkedDaysCount: assertNonNegativeCount(row.unmarkedDaysCount, 'unmarkedDaysCount'),
      correctionCount: assertNonNegativeCount(row.correctionCount, 'correctionCount'),
    };
    presentCount += normalized.presentCount;
    absentCount += normalized.absentCount;
    halfDayCount += normalized.halfDayCount;
    paidLeaveCount += normalized.paidLeaveCount;
    unpaidLeaveCount += normalized.unpaidLeaveCount;
    holidayCount += normalized.holidayCount;
    overtimeMinutes += normalized.overtimeMinutes;
    unmarkedDaysCount += normalized.unmarkedDaysCount;
    correctionCount += normalized.correctionCount;
    return normalized;
  });

  return {
    reportType: 'ATTENDANCE',
    scope,
    totals: {
      employeeCount: rows.length,
      presentCount,
      absentCount,
      halfDayCount,
      paidLeaveCount,
      unpaidLeaveCount,
      holidayCount,
      overtimeMinutes,
      unmarkedDaysCount,
      correctionCount,
    },
    rows,
  };
}

export function buildSalaryPayrollReport(params: {
  scope: ReportScopeMetadata;
  rows: readonly SalaryPayrollReportRowInput[];
}): SalaryPayrollReportResult {
  const scope = validateScopeMetadata(params.scope);
  const distinctPeriodIds = new Set<string>();

  let totalBasic = 0;
  let totalOvertime = 0;
  let totalGross = 0;
  let totalUnpaidDed = 0;
  let totalStdDed = 0;
  let totalControlledAdj = 0;
  let totalManualAdj = 0;
  let totalAdvanceDed = 0;
  let totalNet = 0;
  let totalPaid = 0;
  let totalRemaining = 0;

  const rows: SalaryPayrollReportRow[] = params.rows.map((row) => {
    if (row.currencyCode !== undefined) {
      assertSameCurrency(scope.currencyCode, row.currencyCode, `payroll item ${row.payrollItemId}`);
    }
    const basicEarnedPaise = toNonNegativePaise(row.basicEarnedPaise);
    const overtimePayPaise = toNonNegativePaise(row.overtimePayPaise);
    const grossPayPaise = toNonNegativePaise(row.grossPayPaise);
    const unpaidDeductionPaise = toNonNegativePaise(row.unpaidDeductionPaise);
    const standardDeductionPaise = toNonNegativePaise(row.standardDeductionPaise);
    const controlledAdjustmentPaise = toMoneyPaise(row.controlledAdjustmentPaise);
    const manualAdjustmentPaise = toMoneyPaise(row.manualAdjustmentPaise);
    const advanceDeductionPaise = toNonNegativePaise(row.advanceDeductionPaise);
    const netPayablePaise = toNonNegativePaise(row.netPayablePaise);
    const paidPaise = toNonNegativePaise(row.paidPaise);
    const remainingPayablePaise = toNonNegativePaise(row.remainingPayablePaise);

    if (row.status !== 'REVERSED' && row.status !== 'CANCELLED') {
      if (netPayablePaise - paidPaise !== remainingPayablePaise) {
        throw new DomainRuleError(
          `Payroll item ${row.payrollItemId} remainingPayablePaise (${remainingPayablePaise}) !== net (${netPayablePaise}) - paid (${paidPaise}).`
        );
      }
      distinctPeriodIds.add(row.payrollPeriodId);
      totalBasic += basicEarnedPaise;
      totalOvertime += overtimePayPaise;
      totalGross += grossPayPaise;
      totalUnpaidDed += unpaidDeductionPaise;
      totalStdDed += standardDeductionPaise;
      totalControlledAdj += controlledAdjustmentPaise;
      totalManualAdj += manualAdjustmentPaise;
      totalAdvanceDed += advanceDeductionPaise;
      totalNet += netPayablePaise;
      totalPaid += paidPaise;
      if (row.status === 'FINALIZED' || row.status === 'PARTIALLY_PAID') {
        totalRemaining += remainingPayablePaise;
      }
    }

    return {
      payrollItemId: requireNonEmptyText(row.payrollItemId, 'payrollItemId'),
      payrollPeriodId: requireNonEmptyText(row.payrollPeriodId, 'payrollPeriodId'),
      periodLabel: requireNonEmptyText(row.periodLabel, 'periodLabel'),
      periodStartDate: parseBusinessDate(row.periodStartDate),
      periodEndDate: parseBusinessDate(row.periodEndDate),
      periodStatus: row.periodStatus,
      employeeId: requireNonEmptyText(row.employeeId, 'employeeId'),
      employeeCodeSnapshot: requireNonEmptyText(row.employeeCodeSnapshot, 'employeeCodeSnapshot'),
      employeeNameSnapshot: requireNonEmptyText(row.employeeNameSnapshot, 'employeeNameSnapshot'),
      status: row.status,
      finalizedAtUtc: row.finalizedAtUtc,
      basicEarnedPaise,
      overtimePayPaise,
      grossPayPaise,
      unpaidDeductionPaise,
      standardDeductionPaise,
      controlledAdjustmentPaise,
      manualAdjustmentPaise,
      advanceDeductionPaise,
      netPayablePaise,
      paidPaise,
      remainingPayablePaise,
    };
  });

  return {
    reportType: 'SALARY_PAYROLL',
    scope,
    requiresFlagSecure: true,
    periodCount: distinctPeriodIds.size,
    itemCount: rows.length,
    totalBasicEarnedPaise: toNonNegativePaise(totalBasic),
    totalOvertimePayPaise: toNonNegativePaise(totalOvertime),
    totalGrossPayPaise: toNonNegativePaise(totalGross),
    totalUnpaidDeductionPaise: toNonNegativePaise(totalUnpaidDed),
    totalStandardDeductionPaise: toNonNegativePaise(totalStdDed),
    totalControlledAdjustmentPaise: toMoneyPaise(totalControlledAdj),
    totalManualAdjustmentPaise: toMoneyPaise(totalManualAdj),
    totalAdvanceDeductionPaise: toNonNegativePaise(totalAdvanceDed),
    totalNetPayablePaise: toNonNegativePaise(totalNet),
    totalPaidPaise: toNonNegativePaise(totalPaid),
    totalRemainingPayablePaise: toNonNegativePaise(totalRemaining),
    rows,
  };
}

export function buildSalaryAdvanceReport(params: {
  scope: ReportScopeMetadata;
  rows: readonly SalaryAdvanceReportRowInput[];
}): SalaryAdvanceReportResult {
  const scope = validateScopeMetadata(params.scope);

  let activeAdvanceCount = 0;
  let cancelledCount = 0;
  let reversedCount = 0;
  let totalIssued = 0;
  let totalManualRepaid = 0;
  let totalPayrollDeducted = 0;
  let totalRepaid = 0;
  let totalOutstanding = 0;

  const rows: SalaryAdvanceReportRow[] = params.rows.map((row) => {
    if (row.currencyCode !== undefined) {
      assertSameCurrency(scope.currencyCode, row.currencyCode, `advance ${row.advanceId}`);
    }
    const principalPaise = toNonNegativePaise(row.principalPaise);
    const manualRepaidPaise = toNonNegativePaise(row.manualRepaidPaise);
    const payrollDeductedPaise = toNonNegativePaise(row.payrollDeductedPaise);
    const repaidPaise = toNonNegativePaise(row.repaidPaise);
    const outstandingPaise = toNonNegativePaise(row.outstandingPaise);

    if (row.status === 'CANCELLED') {
      cancelledCount += 1;
    } else if (row.status === 'REVERSED') {
      reversedCount += 1;
    } else {
      if (manualRepaidPaise + payrollDeductedPaise !== repaidPaise) {
        throw new DomainRuleError(
          `Advance ${row.advanceId} repaid split (${manualRepaidPaise} + ${payrollDeductedPaise}) !== repaid (${repaidPaise}).`
        );
      }
      if (principalPaise - repaidPaise !== outstandingPaise) {
        throw new DomainRuleError(
          `Advance ${row.advanceId} balance invariant failed: Issued (${principalPaise}) - Repaid (${repaidPaise}) !== Outstanding (${outstandingPaise}).`
        );
      }
      activeAdvanceCount += 1;
      totalIssued += principalPaise;
      totalManualRepaid += manualRepaidPaise;
      totalPayrollDeducted += payrollDeductedPaise;
      totalRepaid += repaidPaise;
      totalOutstanding += outstandingPaise;
    }

    return {
      advanceId: requireNonEmptyText(row.advanceId, 'advanceId'),
      employeeId: requireNonEmptyText(row.employeeId, 'employeeId'),
      employeeCode: requireNonEmptyText(row.employeeCode, 'employeeCode'),
      employeeName: requireNonEmptyText(row.employeeName, 'employeeName'),
      issueDate: parseBusinessDate(row.issueDate),
      paymentMethod: row.paymentMethod,
      status: row.status,
      principalPaise,
      manualRepaidPaise,
      payrollDeductedPaise,
      repaidPaise,
      outstandingPaise,
    };
  });

  return {
    reportType: 'SALARY_ADVANCE',
    scope,
    activeAdvanceCount,
    cancelledCount,
    reversedCount,
    totalIssuedPaise: toNonNegativePaise(totalIssued),
    totalManualRepaidPaise: toNonNegativePaise(totalManualRepaid),
    totalPayrollDeductedPaise: toNonNegativePaise(totalPayrollDeducted),
    totalRepaidPaise: toNonNegativePaise(totalRepaid),
    totalOutstandingPaise: toNonNegativePaise(totalOutstanding),
    rows,
  };
}

export function buildConsolidatedOwnerReport(params: {
  ownerId: string;
  ownerName: string;
  dateRange: ReportDateRange;
  businesses: readonly ConsolidatedBusinessMetricInput[];
  selectedBusinessIds?: readonly string[];
}): ConsolidatedOwnerReportResult {
  const ownerId = requireNonEmptyText(params.ownerId, 'ownerId');
  const ownerName = requireNonEmptyText(params.ownerName, 'ownerName');
  const dateRange = validateReportDateRange({
    preset: params.dateRange.preset,
    startDate: params.dateRange.startDate,
    endDate: params.dateRange.endDate,
    periodMonth: params.dateRange.periodMonth,
  });

  const ownedIds = new Set<string>();
  for (const biz of params.businesses) {
    if (biz.ownerId !== ownerId) {
      throw new TenantIsolationError(
        `Business ${biz.businessId} belongs to another owner and cannot be consolidated for ${ownerId}.`
      );
    }
    ownedIds.add(biz.businessId);
  }

  let includedSet: Set<string> | null = null;
  if (params.selectedBusinessIds !== undefined) {
    includedSet = new Set<string>();
    for (const selectedId of params.selectedBusinessIds) {
      if (!ownedIds.has(selectedId)) {
        throw new TenantIsolationError(
          `Selected business ${selectedId} is not owned by active owner ${ownerId}.`
        );
      }
      includedSet.add(selectedId);
    }
  }

  const buckets = new Map<CurrencyCode, ConsolidatedBusinessRow[]>();
  let totalBusinessCount = 0;
  let activeBusinessCount = 0;
  let archivedBusinessCount = 0;

  for (const biz of params.businesses) {
    if (includedSet && !includedSet.has(biz.businessId)) {
      continue;
    }
    const currencyCode = normalizeCurrencyCode(biz.currencyCode);
    const finRec = buildFinRecReportMetrics({
      currencyCode,
      activeIncomePaise: biz.activeIncomePaise,
      nonSalaryExpensePaise: biz.nonSalaryExpensePaise,
      paidSalaryExpensePaise: biz.paidSalaryExpensePaise,
      payableSalariesPaise: biz.payableSalariesPaise,
    });

    const row: ConsolidatedBusinessRow = {
      businessId: requireNonEmptyText(biz.businessId, 'businessId'),
      businessName: requireNonEmptyText(biz.businessName, 'businessName'),
      businessStatus: biz.businessStatus,
      currencyCode,
      activeIncomePaise: finRec.totalActiveIncomePaise,
      nonSalaryExpensePaise: finRec.nonSalaryExpensePaise,
      paidSalaryExpensePaise: finRec.paidSalaryExpensePaise,
      operatingSurplusPaise: finRec.operatingSurplusPaise,
      cashBasisNetProfitPaise: finRec.cashBasisNetProfitPaise,
      endingCashBalancePaise: toMoneyPaise(biz.endingCashBalancePaise),
      payableSalariesPaise: finRec.payableSalariesPaise,
      payrollNetPayablePaise: toNonNegativePaise(biz.payrollNetPayablePaise),
      openAdvanceOutstandingPaise: toNonNegativePaise(biz.openAdvanceOutstandingPaise),
    };

    const existing = buckets.get(currencyCode) ?? [];
    existing.push(row);
    buckets.set(currencyCode, existing);

    totalBusinessCount += 1;
    if (row.businessStatus === 'ACTIVE') {
      activeBusinessCount += 1;
    } else {
      archivedBusinessCount += 1;
    }
  }

  const sortedCurrencies = Array.from(buckets.keys()).sort((a, b) => {
    if (a === 'INR') return -1;
    if (b === 'INR') return 1;
    return a.localeCompare(b);
  });

  const currencyGroups: ConsolidatedCurrencyGroup[] = sortedCurrencies.map((currencyCode) => {
    const groupRows = buckets
      .get(currencyCode)!
      .slice()
      .sort(
        (a, b) =>
          (a.businessStatus === b.businessStatus ? 0 : a.businessStatus === 'ACTIVE' ? -1 : 1) ||
          a.businessName.localeCompare(b.businessName)
      );

    let income = toMoneyPaise(0);
    let nonSalaryOpEx = toMoneyPaise(0);
    let paidSalaries = toMoneyPaise(0);
    let operatingSurplus = toMoneyPaise(0);
    let cashBasisNetProfit = toMoneyPaise(0);
    let endingCashBalance = toMoneyPaise(0);
    let payableSalaries = toMoneyPaise(0);
    let payrollNetPayable = toMoneyPaise(0);
    let openAdvanceOutstanding = toMoneyPaise(0);
    let activeInGroup = 0;
    let archivedInGroup = 0;

    for (const row of groupRows) {
      assertSameCurrency(currencyCode, row.currencyCode, 'currency bucket aggregation');
      income = addSameCurrencyPaise(currencyCode, income, row.currencyCode, row.activeIncomePaise);
      nonSalaryOpEx = addSameCurrencyPaise(
        currencyCode,
        nonSalaryOpEx,
        row.currencyCode,
        row.nonSalaryExpensePaise
      );
      paidSalaries = addSameCurrencyPaise(
        currencyCode,
        paidSalaries,
        row.currencyCode,
        row.paidSalaryExpensePaise
      );
      operatingSurplus = addSameCurrencyPaise(
        currencyCode,
        operatingSurplus,
        row.currencyCode,
        row.operatingSurplusPaise
      );
      cashBasisNetProfit = addSameCurrencyPaise(
        currencyCode,
        cashBasisNetProfit,
        row.currencyCode,
        row.cashBasisNetProfitPaise
      );
      endingCashBalance = addSameCurrencyPaise(
        currencyCode,
        endingCashBalance,
        row.currencyCode,
        row.endingCashBalancePaise
      );
      payableSalaries = addSameCurrencyPaise(
        currencyCode,
        payableSalaries,
        row.currencyCode,
        row.payableSalariesPaise
      );
      payrollNetPayable = addSameCurrencyPaise(
        currencyCode,
        payrollNetPayable,
        row.currencyCode,
        row.payrollNetPayablePaise
      );
      openAdvanceOutstanding = addSameCurrencyPaise(
        currencyCode,
        openAdvanceOutstanding,
        row.currencyCode,
        row.openAdvanceOutstandingPaise
      );

      if (row.businessStatus === 'ACTIVE') {
        activeInGroup += 1;
      } else {
        archivedInGroup += 1;
      }
    }

    return {
      currencyCode,
      businesses: groupRows,
      totals: {
        businessCount: groupRows.length,
        activeBusinessCount: activeInGroup,
        archivedBusinessCount: archivedInGroup,
        consolidatedIncomePaise: income,
        consolidatedNonSalaryOpExPaise: nonSalaryOpEx,
        consolidatedPaidSalariesPaise: paidSalaries,
        consolidatedOperatingSurplusPaise: operatingSurplus,
        consolidatedCashBasisNetProfitPaise: cashBasisNetProfit,
        consolidatedEndingCashBalancePaise: endingCashBalance,
        consolidatedPayableSalariesPaise: payableSalaries,
        consolidatedPayrollNetPayablePaise: payrollNetPayable,
        consolidatedOpenAdvanceOutstandingPaise: openAdvanceOutstanding,
      },
    };
  });

  const hasMultipleCurrencies = currencyGroups.length >= 2;
  return {
    reportType: 'OWNER_CONSOLIDATED',
    ownerId,
    ownerName,
    dateRange,
    requiresFlagSecure: true,
    totalBusinessCount,
    activeBusinessCount,
    archivedBusinessCount,
    hasMultipleCurrencies,
    multiCurrencyNotice: hasMultipleCurrencies ? REPORT_NOTICES.OD_010_MULTI_CURRENCY : null,
    currencyGroups,
  };
}

export type { CashAndChannelSummary, CashFinRecMetrics, PeriodPaymentAggregateRow, SimpleChannelAmounts };
