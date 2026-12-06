import { parseBusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { DomainRuleError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
import {
  buildReportExportFilename,
  buildReportHtmlDocument,
  escapeCsvField,
  escapeHtml,
  formatReportToCsv,
  neutralizeCsvFormula,
  serializeCsvRows,
} from '@features/reports/domain/reportExportFormatter';
import {
  addDaysToBusinessDate,
  addSameCurrencyPaise,
  assertSameCurrency,
  buildAttendanceReport,
  buildCashFlowReport,
  buildConsolidatedOwnerReport,
  buildDailyCashFlowRollups,
  buildEmployeeReport,
  buildExpenseReport,
  buildFinRecReportMetrics,
  buildIncomeReport,
  buildSalaryAdvanceReport,
  buildSalaryPayrollReport,
  normalizeCurrencyCode,
  REPORT_NOTICES,
  resolveReportDateRange,
  validateReportDateRange,
  verifyConsecutiveDayCashParity,
  type ReportScopeMetadata,
} from '@features/reports/domain/reportPolicy';

function makeScope(overrides: Partial<ReportScopeMetadata> = {}): ReportScopeMetadata {
  return {
    ownerId: 'owner-1',
    businessId: 'biz-inr-1',
    businessName: 'Sri Murugan Traders',
    businessStatus: 'ACTIVE',
    currencyCode: 'INR',
    dateRange: {
      preset: 'MONTHLY',
      startDate: parseBusinessDate('2026-12-01'),
      endDate: parseBusinessDate('2026-12-31'),
    },
    ...overrides,
  };
}

describe('W4-F11-T02 reportPolicy & reportExportFormatter', () => {
  describe('Date range validation & OD-010 currency guards', () => {
    test('resolves DAILY, MONTHLY (including leap-year Feb), and CUSTOM ranges and rejects invalid bounds', () => {
      const daily = resolveReportDateRange({
        preset: 'DAILY',
        referenceDate: '2026-12-06',
      });
      expect(daily.startDate).toBe('2026-12-06');
      expect(daily.endDate).toBe('2026-12-06');

      const febLeap = resolveReportDateRange({
        preset: 'MONTHLY',
        periodMonth: '2024-02',
      });
      expect(febLeap.startDate).toBe('2024-02-01');
      expect(febLeap.endDate).toBe('2024-02-29');

      const febNonLeap = resolveReportDateRange({
        preset: 'MONTHLY',
        periodMonth: '2026-02',
      });
      expect(febNonLeap.endDate).toBe('2026-02-28');

      expect(() =>
        validateReportDateRange({
          preset: 'CUSTOM',
          startDate: '2026-12-10',
          endDate: '2026-12-09',
        })
      ).toThrow(ValidationError);

      expect(() =>
        validateReportDateRange({
          preset: 'DAILY',
          startDate: '2026-12-01',
          endDate: '2026-12-02',
        })
      ).toThrow(ValidationError);

      expect(() =>
        validateReportDateRange({
          preset: 'CUSTOM',
          startDate: '2026-02-30',
          endDate: '2026-03-01',
        })
      ).toThrow(ValidationError);
    });

    test('rejects invalid currency codes and prevents adding INR and USD amounts (OD-010)', () => {
      expect(normalizeCurrencyCode(' inr ')).toBe('INR');
      expect(() => normalizeCurrencyCode('')).toThrow(ValidationError);
      expect(() => normalizeCurrencyCode('US')).toThrow(ValidationError);
      expect(() => normalizeCurrencyCode(null)).toThrow(ValidationError);

      expect(() => assertSameCurrency('INR', 'USD', 'test check')).toThrow(DomainRuleError);
      expect(() =>
        addSameCurrencyPaise('INR', toMoneyPaise(10000), 'USD', toMoneyPaise(500))
      ).toThrow(DomainRuleError);

      expect(addSameCurrencyPaise('INR', toMoneyPaise(10000), 'INR', toMoneyPaise(2500))).toBe(
        12500
      );
    });
  });

  describe('FIN-REC-001 & 7 Business Reports (SCR-22)', () => {
    test('builds Income Report (Report 1) with category/channel reconciliation and reversed exclusion', () => {
      const report = buildIncomeReport({
        scope: makeScope(),
        totalActiveIncomePaise: 500000,
        activeEntryCount: 3,
        reversedCount: 1,
        categories: [
          { key: 'cat-sales', label: 'Retail Sales', amountPaise: 350000, count: 2 },
          { key: 'cat-svc', label: 'Services', amountPaise: 150000, count: 1 },
        ],
        channels: [
          { method: 'CASH', amountPaise: 200000, count: 1 },
          { method: 'UPI', amountPaise: 300000, count: 2 },
        ],
        entries: [
          {
            id: 'inc-1',
            transactionDate: parseBusinessDate('2026-12-03'),
            categoryName: 'Retail Sales',
            paymentMethod: 'CASH',
            description: 'Counter batch #1',
            amountPaise: toMoneyPaise(200000),
          },
        ],
      });

      expect(report.totalActiveIncomePaise).toBe(500000);
      expect(report.reversedCount).toBe(1);
      expect(report.categories[0].shareBps).toBe(7000);
      expect(report.categories[1].shareBps).toBe(3000);
      expect(report.channels.find((c) => c.method === 'BANK')?.amountPaise).toBe(0);

      expect(() =>
        buildIncomeReport({
          scope: makeScope(),
          totalActiveIncomePaise: 500000,
          activeEntryCount: 1,
          reversedCount: 0,
          categories: [{ key: 'cat-1', label: 'Sales', amountPaise: 400000, count: 1 }],
          channels: [{ method: 'CASH', amountPaise: 500000, count: 1 }],
        })
      ).toThrow(DomainRuleError);

      expect(() =>
        buildIncomeReport({
          scope: makeScope(),
          totalActiveIncomePaise: 1000,
          activeEntryCount: 1,
          reversedCount: 0,
          categories: [
            { key: 'cat-1', label: 'Sales', amountPaise: 1000, count: 1, currencyCode: 'USD' },
          ],
          channels: [{ method: 'CASH', amountPaise: 1000, count: 1 }],
        })
      ).toThrow(DomainRuleError);
    });

    test('builds Expense Report (Report 2) separating non-salary OpEx and salary-linked payouts', () => {
      const report = buildExpenseReport({
        scope: makeScope(),
        expenseScope: 'ALL',
        nonSalaryExpensePaise: 120000,
        paidSalaryExpensePaise: 180000,
        activeEntryCount: 2,
        reversedCount: 1,
        categories: [
          { key: 'cat-rent', label: 'Shop Rent', amountPaise: 120000, count: 1 },
          { key: 'cat-sal', label: 'Salary Payments', amountPaise: 180000, count: 1 },
        ],
        channels: [
          { method: 'UPI', amountPaise: 120000, count: 1 },
          { method: 'BANK', amountPaise: 180000, count: 1 },
        ],
        entries: [
          {
            id: 'exp-1',
            transactionDate: parseBusinessDate('2026-12-04'),
            categoryName: 'Salary Payments',
            paymentMethod: 'BANK',
            description: 'Nov payroll tranche',
            amountPaise: toMoneyPaise(180000),
            salaryPaymentId: 'salpay-1',
            isSalaryLinked: false, // normalized by policy from salaryPaymentId
          },
        ],
      });

      expect(report.totalActiveExpensePaise).toBe(300000);
      expect(report.nonSalaryExpensePaise).toBe(120000);
      expect(report.paidSalaryExpensePaise).toBe(180000);
      expect(report.entries[0].isSalaryLinked).toBe(true);
    });

    test('builds Cash Flow Report (Report 3) with FIN-REC-001 separation and Day N -> N+1 cash parity', () => {
      const range = validateReportDateRange({
        preset: 'CUSTOM',
        startDate: '2026-12-01',
        endDate: '2026-12-03',
      });
      const scope = makeScope({ dateRange: range });

      // Opening cash < 2026-12-01 = 100,000 paise (Rs 1,000.00)
      // Period 2026-12-01..03 cash movements:
      // Day 1 (12-01): +50,000 Income Cash, -10,000 Expense Cash => +40,000 => Closing 140,000
      // Day 2 (12-02): no cash movement (non-P&L advance via UPI does not alter physical cash) => 140,000
      // Day 3 (12-03): +25,000 Advance Repayment Cash, -15,000 Owner Withdrawal => +10,000 => Closing 150,000
      const cashFlow = buildCashFlowReport({
        scope,
        openingCashBalancePaise: 100000,
        cumulativeNetByMethod: {
          CASH: 150000, // 100,000 + (50,000 + 25,000 - 10,000 - 15,000)
          UPI: 45000,
          BANK: 0,
          CARD: 0,
        },
        periodPaymentAggregates: [
          { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 50000 },
          { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 10000 },
          {
            paymentMethod: 'CASH',
            direction: 'INFLOW',
            sourceType: 'ADVANCE_REPAYMENT',
            totalPaise: 25000,
          },
          {
            paymentMethod: 'CASH',
            direction: 'OUTFLOW',
            sourceType: 'CASH_ADJUSTMENT',
            totalPaise: 15000,
          },
          {
            paymentMethod: 'UPI',
            direction: 'OUTFLOW',
            sourceType: 'SALARY_ADVANCE',
            totalPaise: 30000,
          },
        ],
        activeIncomePaise: 50000,
        nonSalaryExpensePaise: 10000,
        paidSalaryExpensePaise: 0,
        payableSalariesPaise: 85000, // unpaid finalized payroll liability excluded from Net Profit
        dailyMovements: [
          { date: parseBusinessDate('2026-12-01'), cashInflowPaise: 50000, cashOutflowPaise: 10000 },
          { date: parseBusinessDate('2026-12-03'), cashInflowPaise: 25000, cashOutflowPaise: 15000 },
        ],
      });

      expect(cashFlow.openingCashBalancePaise).toBe(100000);
      expect(cashFlow.periodCashNetPaise).toBe(50000);
      expect(cashFlow.closingCashBalancePaise).toBe(150000);
      expect(cashFlow.hasNegativeClosingCash).toBe(false);

      // FIN-REC-001 separation: non-P&L advance repayment, owner withdrawal & unpaid payroll never distort profit
      expect(cashFlow.finRec.operatingSurplusPaise).toBe(40000);
      expect(cashFlow.finRec.cashBasisNetProfitPaise).toBe(40000);
      expect(cashFlow.finRec.payableSalariesPaise).toBe(85000);

      // Day N closing == Day N+1 opening parity across all 3 consecutive days (including Day 2 idle)
      expect(cashFlow.dailyRollups).toHaveLength(3);
      expect(cashFlow.dailyRollups[0].openingCashBalancePaise).toBe(100000);
      expect(cashFlow.dailyRollups[0].closingCashBalancePaise).toBe(140000);
      expect(cashFlow.dailyRollups[1].openingCashBalancePaise).toBe(140000);
      expect(cashFlow.dailyRollups[1].closingCashBalancePaise).toBe(140000);
      expect(cashFlow.dailyRollups[2].openingCashBalancePaise).toBe(140000);
      expect(cashFlow.dailyRollups[2].closingCashBalancePaise).toBe(150000);
      expect(verifyConsecutiveDayCashParity(cashFlow.dailyRollups)).toBe(true);

      // Next period starting on 2026-12-04 opens cleanly at Day N's closing balance (150,000)
      const nextStart = addDaysToBusinessDate(scope.dateRange.endDate, 1);
      expect(nextStart).toBe('2026-12-04');
      const day4 = buildDailyCashFlowRollups({
        openingCashBalancePaise: cashFlow.closingCashBalancePaise,
        startDate: nextStart,
        endDate: nextStart,
        currencyCode: 'INR',
        dailyMovements: [],
      });
      expect(day4[0].openingCashBalancePaise).toBe(cashFlow.closingCashBalancePaise);
    });

    test('rejects Cash Flow discrepancies and negative closing balance triggers warning flag cleanly', () => {
      const negativeCash = buildCashFlowReport({
        scope: makeScope(),
        openingCashBalancePaise: 5000,
        cumulativeNetByMethod: { CASH: -2000 },
        periodPaymentAggregates: [
          { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 7000 },
        ],
        activeIncomePaise: 0,
        nonSalaryExpensePaise: 7000,
        paidSalaryExpensePaise: 0,
        payableSalariesPaise: 0,
      });
      expect(negativeCash.closingCashBalancePaise).toBe(-2000);
      expect(negativeCash.hasNegativeClosingCash).toBe(true);

      expect(() =>
        buildCashFlowReport({
          scope: makeScope(),
          openingCashBalancePaise: 10000,
          cumulativeNetByMethod: { CASH: 99999 }, // inconsistent with opening + periodNet
          periodPaymentAggregates: [],
          activeIncomePaise: 0,
          nonSalaryExpensePaise: 0,
          paidSalaryExpensePaise: 0,
          payableSalariesPaise: 0,
        })
      ).toThrow(DomainRuleError);

      expect(() =>
        verifyConsecutiveDayCashParity([
          {
            date: parseBusinessDate('2026-12-01'),
            openingCashBalancePaise: toMoneyPaise(100),
            cashInflowPaise: toMoneyPaise(0),
            cashOutflowPaise: toMoneyPaise(0),
            netCashChangePaise: toMoneyPaise(0),
            closingCashBalancePaise: toMoneyPaise(100),
          },
          {
            date: parseBusinessDate('2026-12-02'),
            openingCashBalancePaise: toMoneyPaise(999),
            cashInflowPaise: toMoneyPaise(0),
            cashOutflowPaise: toMoneyPaise(0),
            netCashChangePaise: toMoneyPaise(0),
            closingCashBalancePaise: toMoneyPaise(999),
          },
        ])
      ).toThrow(DomainRuleError);
    });

    test('builds Employee Report (Report 4) and Attendance Report (Report 5)', () => {
      const empReport = buildEmployeeReport({
        scope: makeScope(),
        rows: [
          {
            employeeId: 'e1',
            employeeCode: 'EMP-001',
            fullName: 'முருகன்',
            roleTitle: 'Billing Clerk',
            status: 'ACTIVE',
            joiningDate: parseBusinessDate('2025-01-10'),
            exitDate: null,
            salaryType: 'MONTHLY',
            openAdvanceCount: 1,
            openAdvanceOutstandingPaise: 50000,
          },
          {
            employeeId: 'e2',
            employeeCode: 'EMP-002',
            fullName: 'Karthik',
            roleTitle: '',
            status: 'INACTIVE',
            joiningDate: parseBusinessDate('2024-03-01'),
            exitDate: parseBusinessDate('2026-11-30'),
            salaryType: null,
            openAdvanceCount: 0,
            openAdvanceOutstandingPaise: 0,
          },
        ],
      });
      expect(empReport.totalCount).toBe(2);
      expect(empReport.activeCount).toBe(1);
      expect(empReport.inactiveCount).toBe(1);
      expect(empReport.totalOpenAdvanceOutstandingPaise).toBe(50000);

      const attReport = buildAttendanceReport({
        scope: makeScope(),
        rows: [
          {
            employeeId: 'e1',
            employeeCode: 'EMP-001',
            fullName: 'Murugan',
            employeeStatus: 'ACTIVE',
            presentCount: 22,
            absentCount: 1,
            halfDayCount: 2,
            paidLeaveCount: 1,
            unpaidLeaveCount: 1,
            holidayCount: 4,
            overtimeMinutes: 135,
            unmarkedDaysCount: 0,
            correctionCount: 2,
          },
        ],
      });
      expect(attReport.totals.overtimeMinutes).toBe(135);
      expect(attReport.totals.correctionCount).toBe(2);

      expect(() =>
        buildAttendanceReport({
          scope: makeScope(),
          rows: [
            {
              employeeId: 'e1',
              employeeCode: 'EMP-001',
              fullName: 'Murugan',
              employeeStatus: 'ACTIVE',
              presentCount: -1,
              absentCount: 0,
              halfDayCount: 0,
              paidLeaveCount: 0,
              unpaidLeaveCount: 0,
              holidayCount: 0,
              overtimeMinutes: 0,
              unmarkedDaysCount: 0,
              correctionCount: 0,
            },
          ],
        })
      ).toThrow(ValidationError);
    });

    test('builds Salary & Payroll Report (Report 6) and Salary Advance Report (Report 7) with strict invariants', () => {
      const payrollReport = buildSalaryPayrollReport({
        scope: makeScope(),
        rows: [
          {
            payrollItemId: 'pi-1',
            payrollPeriodId: 'pp-1',
            periodLabel: 'Nov 2026',
            periodStartDate: parseBusinessDate('2026-11-01'),
            periodEndDate: parseBusinessDate('2026-11-30'),
            periodStatus: 'PARTIALLY_PAID',
            employeeId: 'e1',
            employeeCodeSnapshot: 'EMP-001',
            employeeNameSnapshot: 'Murugan Snapshot',
            status: 'PARTIALLY_PAID',
            finalizedAtUtc: '2026-12-01T08:00:00.000Z',
            basicEarnedPaise: 150000,
            overtimePayPaise: 10000,
            grossPayPaise: 160000,
            unpaidDeductionPaise: 0,
            standardDeductionPaise: 5000,
            controlledAdjustmentPaise: 0,
            manualAdjustmentPaise: 0,
            advanceDeductionPaise: 20000,
            netPayablePaise: 135000,
            paidPaise: 50000,
            remainingPayablePaise: 85000,
          },
          {
            payrollItemId: 'pi-rev',
            payrollPeriodId: 'pp-0',
            periodLabel: 'Oct 2026',
            periodStartDate: parseBusinessDate('2026-10-01'),
            periodEndDate: parseBusinessDate('2026-10-31'),
            periodStatus: 'REVERSED',
            employeeId: 'e1',
            employeeCodeSnapshot: 'EMP-001',
            employeeNameSnapshot: 'Murugan Snapshot',
            status: 'REVERSED',
            finalizedAtUtc: '2026-11-01T08:00:00.000Z',
            basicEarnedPaise: 100000,
            overtimePayPaise: 0,
            grossPayPaise: 100000,
            unpaidDeductionPaise: 0,
            standardDeductionPaise: 0,
            controlledAdjustmentPaise: 0,
            manualAdjustmentPaise: 0,
            advanceDeductionPaise: 0,
            netPayablePaise: 100000,
            paidPaise: 0,
            remainingPayablePaise: 100000,
          },
        ],
      });

      expect(payrollReport.requiresFlagSecure).toBe(true);
      expect(payrollReport.periodCount).toBe(1);
      expect(payrollReport.totalNetPayablePaise).toBe(135000);
      expect(payrollReport.totalPaidPaise).toBe(50000);
      expect(payrollReport.totalRemainingPayablePaise).toBe(85000);

      expect(() =>
        buildSalaryPayrollReport({
          scope: makeScope(),
          rows: [
            {
              payrollItemId: 'pi-bad',
              payrollPeriodId: 'pp-1',
              periodLabel: 'Dec 2026',
              periodStartDate: parseBusinessDate('2026-12-01'),
              periodEndDate: parseBusinessDate('2026-12-31'),
              periodStatus: 'FINALIZED',
              employeeId: 'e1',
              employeeCodeSnapshot: 'EMP-001',
              employeeNameSnapshot: 'Murugan',
              status: 'FINALIZED',
              finalizedAtUtc: '2026-12-05T00:00:00Z',
              basicEarnedPaise: 100000,
              overtimePayPaise: 0,
              grossPayPaise: 100000,
              unpaidDeductionPaise: 0,
              standardDeductionPaise: 0,
              controlledAdjustmentPaise: 0,
              manualAdjustmentPaise: 0,
              advanceDeductionPaise: 0,
              netPayablePaise: 100000,
              paidPaise: 20000,
              remainingPayablePaise: 99999,
            },
          ],
        })
      ).toThrow(DomainRuleError);

      const advReport = buildSalaryAdvanceReport({
        scope: makeScope(),
        rows: [
          {
            advanceId: 'adv-1',
            employeeId: 'e1',
            employeeCode: 'EMP-001',
            employeeName: 'Murugan',
            issueDate: parseBusinessDate('2026-11-15'),
            paymentMethod: 'CASH',
            status: 'PARTIALLY_REPAID',
            principalPaise: 100000,
            manualRepaidPaise: 20000,
            payrollDeductedPaise: 20000,
            repaidPaise: 40000,
            outstandingPaise: 60000,
          },
          {
            advanceId: 'adv-cancel',
            employeeId: 'e2',
            employeeCode: 'EMP-002',
            employeeName: 'Karthik',
            issueDate: parseBusinessDate('2026-11-16'),
            paymentMethod: 'UPI',
            status: 'CANCELLED',
            principalPaise: 50000,
            manualRepaidPaise: 0,
            payrollDeductedPaise: 0,
            repaidPaise: 0,
            outstandingPaise: 0,
          },
        ],
      });
      expect(advReport.activeAdvanceCount).toBe(1);
      expect(advReport.cancelledCount).toBe(1);
      expect(advReport.totalIssuedPaise).toBe(100000);
      expect(advReport.totalRepaidPaise).toBe(40000);
      expect(advReport.totalOutstandingPaise).toBe(60000);

      expect(() =>
        buildSalaryAdvanceReport({
          scope: makeScope(),
          rows: [
            {
              advanceId: 'adv-bad',
              employeeId: 'e1',
              employeeCode: 'EMP-001',
              employeeName: 'Murugan',
              issueDate: parseBusinessDate('2026-12-01'),
              paymentMethod: 'CASH',
              status: 'PARTIALLY_REPAID',
              principalPaise: 100000,
              manualRepaidPaise: 10000,
              payrollDeductedPaise: 10000,
              repaidPaise: 20000,
              outstandingPaise: 50000, // should be 80000
            },
          ],
        })
      ).toThrow(DomainRuleError);
    });
  });

  describe('Owner Consolidated Report & Currency Segregation (SCR-23, OD-001, OD-010)', () => {
    test('groups INR (including ARCHIVED) and USD strictly separately and rejects cross-owner rows', () => {
      const consolidated = buildConsolidatedOwnerReport({
        ownerId: 'owner-A',
        ownerName: 'Ezhil',
        dateRange: {
          preset: 'MONTHLY',
          startDate: parseBusinessDate('2026-12-01'),
          endDate: parseBusinessDate('2026-12-31'),
        },
        businesses: [
          {
            ownerId: 'owner-A',
            businessId: 'biz-inr-1',
            businessName: 'Alpha Mart',
            businessStatus: 'ACTIVE',
            currencyCode: 'INR',
            activeIncomePaise: 500000,
            nonSalaryExpensePaise: 100000,
            paidSalaryExpensePaise: 50000,
            endingCashBalancePaise: 400000,
            payableSalariesPaise: 20000,
            payrollNetPayablePaise: 70000,
            openAdvanceOutstandingPaise: 10000,
          },
          {
            ownerId: 'owner-A',
            businessId: 'biz-inr-arch',
            businessName: 'Legacy Shop',
            businessStatus: 'ARCHIVED',
            currencyCode: 'inr',
            activeIncomePaise: 100000,
            nonSalaryExpensePaise: 40000,
            paidSalaryExpensePaise: 0,
            endingCashBalancePaise: 60000,
            payableSalariesPaise: 0,
            payrollNetPayablePaise: 0,
            openAdvanceOutstandingPaise: 0,
          },
          {
            ownerId: 'owner-A',
            businessId: 'biz-usd-1',
            businessName: 'Global US Desk',
            businessStatus: 'ACTIVE',
            currencyCode: 'USD',
            activeIncomePaise: 200000,
            nonSalaryExpensePaise: 50000,
            paidSalaryExpensePaise: 25000,
            endingCashBalancePaise: 125000,
            payableSalariesPaise: 10000,
            payrollNetPayablePaise: 35000,
            openAdvanceOutstandingPaise: 0,
          },
        ],
      });

      expect(consolidated.requiresFlagSecure).toBe(true);
      expect(consolidated.totalBusinessCount).toBe(3);
      expect(consolidated.activeBusinessCount).toBe(2);
      expect(consolidated.archivedBusinessCount).toBe(1);
      expect(consolidated.hasMultipleCurrencies).toBe(true);
      expect(consolidated.multiCurrencyNotice).toBe(REPORT_NOTICES.OD_010_MULTI_CURRENCY);
      expect(consolidated.currencyGroups.map((g) => g.currencyCode)).toEqual(['INR', 'USD']);

      const inrGroup = consolidated.currencyGroups[0];
      expect(inrGroup.totals.businessCount).toBe(2);
      expect(inrGroup.totals.archivedBusinessCount).toBe(1);
      expect(inrGroup.totals.consolidatedIncomePaise).toBe(600000);
      expect(inrGroup.totals.consolidatedCashBasisNetProfitPaise).toBe(410000);
      expect(inrGroup.totals.consolidatedEndingCashBalancePaise).toBe(460000);

      const usdGroup = consolidated.currencyGroups[1];
      expect(usdGroup.totals.businessCount).toBe(1);
      expect(usdGroup.totals.consolidatedIncomePaise).toBe(200000);
      expect(usdGroup.totals.consolidatedCashBasisNetProfitPaise).toBe(125000);

      // Subset selection
      const subset = buildConsolidatedOwnerReport({
        ownerId: 'owner-A',
        ownerName: 'Ezhil',
        dateRange: consolidated.dateRange,
        businesses: [
          {
            ownerId: 'owner-A',
            businessId: 'biz-inr-1',
            businessName: 'Alpha Mart',
            businessStatus: 'ACTIVE',
            currencyCode: 'INR',
            activeIncomePaise: 1000,
            nonSalaryExpensePaise: 0,
            paidSalaryExpensePaise: 0,
            endingCashBalancePaise: 1000,
            payableSalariesPaise: 0,
            payrollNetPayablePaise: 0,
            openAdvanceOutstandingPaise: 0,
          },
          {
            ownerId: 'owner-A',
            businessId: 'biz-usd-1',
            businessName: 'Global US Desk',
            businessStatus: 'ACTIVE',
            currencyCode: 'USD',
            activeIncomePaise: 2000,
            nonSalaryExpensePaise: 0,
            paidSalaryExpensePaise: 0,
            endingCashBalancePaise: 2000,
            payableSalariesPaise: 0,
            payrollNetPayablePaise: 0,
            openAdvanceOutstandingPaise: 0,
          },
        ],
        selectedBusinessIds: ['biz-inr-1'],
      });
      expect(subset.totalBusinessCount).toBe(1);
      expect(subset.hasMultipleCurrencies).toBe(false);
      expect(subset.multiCurrencyNotice).toBeNull();

      // Rejects cross-owner rows or foreign selection (TenantIsolationError)
      expect(() =>
        buildConsolidatedOwnerReport({
          ownerId: 'owner-A',
          ownerName: 'Ezhil',
          dateRange: consolidated.dateRange,
          businesses: [
            {
              ownerId: 'owner-B',
              businessId: 'biz-foreign',
              businessName: 'Competitor',
              businessStatus: 'ACTIVE',
              currencyCode: 'INR',
              activeIncomePaise: 100,
              nonSalaryExpensePaise: 0,
              paidSalaryExpensePaise: 0,
              endingCashBalancePaise: 100,
              payableSalariesPaise: 0,
              payrollNetPayablePaise: 0,
              openAdvanceOutstandingPaise: 0,
            },
          ],
        })
      ).toThrow(TenantIsolationError);

      expect(() =>
        buildConsolidatedOwnerReport({
          ownerId: 'owner-A',
          ownerName: 'Ezhil',
          dateRange: consolidated.dateRange,
          businesses: [],
          selectedBusinessIds: ['biz-foreign'],
        })
      ).toThrow(TenantIsolationError);
    });

    test('handles empty business portfolio safely', () => {
      const emptyConsolidated = buildConsolidatedOwnerReport({
        ownerId: 'owner-empty',
        ownerName: 'New Owner',
        dateRange: {
          preset: 'MONTHLY',
          startDate: parseBusinessDate('2026-12-01'),
          endDate: parseBusinessDate('2026-12-31'),
        },
        businesses: [],
      });
      expect(emptyConsolidated.totalBusinessCount).toBe(0);
      expect(emptyConsolidated.currencyGroups).toEqual([]);
      expect(emptyConsolidated.hasMultipleCurrencies).toBe(false);
    });
  });

  describe('reportExportFormatter (RFC 4180 CSV, Formula Guard & Offline HTML)', () => {
    test('escapes CSV fields per RFC 4180 and neutralizes formula-injection payloads', () => {
      expect(escapeCsvField(null)).toBe('');
      expect(escapeCsvField(undefined)).toBe('');
      expect(escapeCsvField(Number.NaN)).toBe('');
      expect(escapeCsvField('Hello, "World"\nLine2')).toBe('"Hello, ""World""\nLine2"');

      expect(neutralizeCsvFormula('=CMD|"/C calc"!A0')).toBe("'=CMD|\"/C calc\"!A0");
      expect(neutralizeCsvFormula('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
      expect(neutralizeCsvFormula('-1+1')).toBe("'-1+1");
      expect(neutralizeCsvFormula('@SUM(1,2)')).toBe("'@SUM(1,2)");
      expect(neutralizeCsvFormula('\t=1+1')).toBe("'\t=1+1");
      expect(neutralizeCsvFormula('  +10')).toBe("'  +10");

      // Numeric columns allow negative signed numbers without formula prefix, while rejecting text formulas
      expect(escapeCsvField('-500.25', { isNumericColumn: true })).toBe('-500.25');
      expect(escapeCsvField(-500, { isNumericColumn: true })).toBe('-500');
      expect(escapeCsvField('-500+1', { isNumericColumn: true })).toBe("'-500+1");

      const csv = serializeCsvRows(
        [
          ['Employee', 'Amount', 'Note'],
          ['=Evil()', '-250.00', 'Paid "cash", today'],
        ],
        [false, true, false]
      );
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain("'=Evil(),-250.00,\"Paid \"\"cash\"\", today\"");
      expect(csv).toContain('\r\n');
    });

    test('builds sanitized ASCII export filenames without path traversal characters', () => {
      const name = buildReportExportFilename({
        scopeLabel: '../../Sri Murugan / Traders: ₹',
        reportType: 'CASH_FLOW',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        extension: 'pdf',
        timestampTag: '20261206_194500',
      });
      expect(name).toBe('RUVILO_Sri_Murugan_Traders_CASH_FLOW_2026-12-01_2026-12-31_20261206_194500.pdf');
      expect(name).not.toContain('..');
      expect(name).not.toContain('/');
      expect(name).not.toContain('\\');
    });

    test('formats CSV and offline HTML cleanly for multi-currency Consolidated Report & Tamil Unicode', () => {
      const consolidated = buildConsolidatedOwnerReport({
        ownerId: 'owner-1',
        ownerName: 'எழில் <Admin>',
        dateRange: {
          preset: 'DAILY',
          startDate: parseBusinessDate('2026-12-06'),
          endDate: parseBusinessDate('2026-12-06'),
        },
        businesses: [
          {
            ownerId: 'owner-1',
            businessId: 'b1',
            businessName: 'Beta ₹ & "Co"',
            businessStatus: 'ACTIVE',
            currencyCode: 'INR',
            activeIncomePaise: 100000,
            nonSalaryExpensePaise: 25000,
            paidSalaryExpensePaise: 0,
            endingCashBalancePaise: 75000,
            payableSalariesPaise: 0,
            payrollNetPayablePaise: 0,
            openAdvanceOutstandingPaise: 0,
          },
          {
            ownerId: 'owner-1',
            businessId: 'b2',
            businessName: '=SUM(1,2) USD Unit',
            businessStatus: 'ARCHIVED',
            currencyCode: 'USD',
            activeIncomePaise: 50000,
            nonSalaryExpensePaise: 10000,
            paidSalaryExpensePaise: 0,
            endingCashBalancePaise: 40000,
            payableSalariesPaise: 0,
            payrollNetPayablePaise: 0,
            openAdvanceOutstandingPaise: 0,
          },
        ],
      });

      const csv = formatReportToCsv(consolidated, { generatedAtIso: '2026-12-06T14:00:00.000Z' });
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('எழில் <Admin>');
      expect(csv).toContain("'=SUM(1,2) USD Unit");
      expect(csv).toContain(REPORT_NOTICES.OD_010_MULTI_CURRENCY);
      expect(csv).toContain('CONSOLIDATED TOTAL (INR ONLY)');
      expect(csv).toContain('CONSOLIDATED TOTAL (USD ONLY)');

      const html = buildReportHtmlDocument(consolidated, {
        generatedAtIso: '2026-12-06T14:00:00.000Z',
      });
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('எழில் &lt;Admin&gt;');
      expect(html).toContain('Beta ₹ &amp; &quot;Co&quot;');
      expect(html).not.toMatch(/https?:\/\//i);
      expect(html).not.toContain('<script');
      expect(html).not.toContain('<link');
      expect(escapeHtml("a&b<c>'d\"")).toBe('a&amp;b&lt;c&gt;&#39;d&quot;');
    });

    test('caps large PDF detail tables cleanly and renders empty reports without failing', () => {
      const emptyIncome = buildIncomeReport({
        scope: makeScope(),
        totalActiveIncomePaise: 0,
        activeEntryCount: 0,
        reversedCount: 0,
        categories: [],
        channels: [],
        entries: [],
      });
      const emptyHtml = buildReportHtmlDocument(emptyIncome, {
        generatedAtIso: '2026-12-06T14:00:00.000Z',
      });
      expect(emptyHtml).toContain('No active income transactions for this period.');
      expect(emptyHtml).toContain('₹0.00');

      const largeEntries = Array.from({ length: 12 }, (_, idx) => ({
        id: `inc-${idx}`,
        transactionDate: parseBusinessDate('2026-12-01'),
        categoryName: 'Sales',
        paymentMethod: 'CASH' as const,
        description: `Sale #${idx + 1}`,
        amountPaise: toMoneyPaise(1000),
      }));
      const bigIncome = buildIncomeReport({
        scope: makeScope(),
        totalActiveIncomePaise: 12000,
        activeEntryCount: 12,
        reversedCount: 0,
        categories: [{ key: 'cat-1', label: 'Sales', amountPaise: 12000, count: 12 }],
        channels: [{ method: 'CASH', amountPaise: 12000, count: 12 }],
        entries: largeEntries,
      });

      const cappedHtml = buildReportHtmlDocument(bigIncome, {
        generatedAtIso: '2026-12-06T14:00:00.000Z',
        maxDetailRows: 5,
      });
      expect(cappedHtml).toContain(
        'Showing first 5 of 12 rows in PDF to preserve device memory; export CSV for the full dataset.'
      );
      expect(cappedHtml).toContain('Sale #5');
      expect(cappedHtml).not.toContain('Sale #6');

      const fullCsv = formatReportToCsv(bigIncome, { generatedAtIso: '2026-12-06T14:00:00.000Z' });
      expect(fullCsv).toContain('Sale #12');
    });

    test('verifies FIN-REC-001 helper parity directly', () => {
      const finRec = buildFinRecReportMetrics({
        currencyCode: 'USD',
        activeIncomePaise: 100000,
        nonSalaryExpensePaise: 30000,
        paidSalaryExpensePaise: 20000,
        payableSalariesPaise: 15000,
      });
      expect(finRec.operatingSurplusPaise).toBe(50000);
      expect(finRec.cashBasisNetProfitPaise).toBe(50000);
      expect(finRec.payableSalariesPaise).toBe(15000);
    });

    test('exports CSV and offline HTML cleanly across EXPENSE, CASH_FLOW, EMPLOYEE, ATTENDANCE, SALARY_PAYROLL, and SALARY_ADVANCE', () => {
      expect(escapeCsvField('=1+"2"')).toBe('"\'=1+""2"""');

      const expenseReport = buildExpenseReport({
        scope: makeScope(),
        nonSalaryExpensePaise: 5000,
        paidSalaryExpensePaise: 15000,
        activeEntryCount: 2,
        reversedCount: 0,
        categories: [
          { key: 'op', label: 'Supplies', amountPaise: 5000, count: 1 },
          { key: 'sal', label: 'Salary Payments', amountPaise: 15000, count: 1 },
        ],
        channels: [
          { method: 'CASH', amountPaise: 5000, count: 1 },
          { method: 'BANK', amountPaise: 15000, count: 1 },
        ],
      });
      const cashFlowReport = buildCashFlowReport({
        scope: makeScope({
          dateRange: validateReportDateRange({
            preset: 'DAILY',
            startDate: '2026-12-01',
            endDate: '2026-12-01',
          }),
        }),
        openingCashBalancePaise: 25000,
        cumulativeNetByMethod: { CASH: 20000 },
        periodPaymentAggregates: [
          { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 5000 },
        ],
        activeIncomePaise: 0,
        nonSalaryExpensePaise: 5000,
        paidSalaryExpensePaise: 0,
        payableSalariesPaise: 10000,
        dailyMovements: [
          { date: parseBusinessDate('2026-12-01'), cashInflowPaise: 0, cashOutflowPaise: 5000 },
        ],
      });
      const empReport = buildEmployeeReport({
        scope: makeScope(),
        rows: [
          {
            employeeId: 'e1',
            employeeCode: 'E01',
            fullName: 'Murugan',
            roleTitle: 'Cashier',
            status: 'ACTIVE',
            joiningDate: parseBusinessDate('2025-05-01'),
            exitDate: null,
            salaryType: 'MONTHLY',
            openAdvanceCount: 0,
            openAdvanceOutstandingPaise: 0,
          },
        ],
      });
      const attReport = buildAttendanceReport({
        scope: makeScope(),
        rows: [
          {
            employeeId: 'e1',
            employeeCode: 'E01',
            fullName: 'Murugan',
            employeeStatus: 'ACTIVE',
            presentCount: 20,
            absentCount: 0,
            halfDayCount: 0,
            paidLeaveCount: 0,
            unpaidLeaveCount: 0,
            holidayCount: 2,
            overtimeMinutes: 90,
            unmarkedDaysCount: 0,
            correctionCount: 1,
          },
        ],
      });
      const payrollReport = buildSalaryPayrollReport({
        scope: makeScope(),
        rows: [
          {
            payrollItemId: 'pi-1',
            payrollPeriodId: 'pp-1',
            periodLabel: 'Dec 2026',
            periodStartDate: parseBusinessDate('2026-12-01'),
            periodEndDate: parseBusinessDate('2026-12-31'),
            periodStatus: 'FINALIZED',
            employeeId: 'e1',
            employeeCodeSnapshot: 'E01',
            employeeNameSnapshot: 'Murugan',
            status: 'FINALIZED',
            finalizedAtUtc: '2026-12-06T00:00:00.000Z',
            basicEarnedPaise: 100000,
            overtimePayPaise: 0,
            grossPayPaise: 100000,
            unpaidDeductionPaise: 0,
            standardDeductionPaise: 0,
            controlledAdjustmentPaise: 0,
            manualAdjustmentPaise: 0,
            advanceDeductionPaise: 0,
            netPayablePaise: 100000,
            paidPaise: 0,
            remainingPayablePaise: 100000,
          },
        ],
      });
      const advReport = buildSalaryAdvanceReport({
        scope: makeScope(),
        rows: [
          {
            advanceId: 'adv-1',
            employeeId: 'e1',
            employeeCode: 'E01',
            employeeName: 'Murugan',
            issueDate: parseBusinessDate('2026-12-02'),
            paymentMethod: 'CASH',
            status: 'CREATED',
            principalPaise: 25000,
            manualRepaidPaise: 0,
            payrollDeductedPaise: 0,
            repaidPaise: 0,
            outstandingPaise: 25000,
          },
        ],
      });

      const reports = [
        expenseReport,
        cashFlowReport,
        empReport,
        attReport,
        payrollReport,
        advReport,
      ] as const;

      for (const report of reports) {
        const csv = formatReportToCsv(report, { generatedAtIso: '2026-12-06T14:15:00.000Z' });
        const html = buildReportHtmlDocument(report, {
          generatedAtIso: '2026-12-06T14:15:00.000Z',
        });
        expect(csv.startsWith('\uFEFF')).toBe(true);
        expect(csv).toContain('2026-12-06T14:15:00.000Z');
        expect(html).toContain('<!DOCTYPE html>');
        expect(html).not.toMatch(/https?:\/\//i);
      }

      expect(formatReportToCsv(cashFlowReport)).toContain(REPORT_NOTICES.FIN_REC_NET_PROFIT);
      expect(buildReportHtmlDocument(payrollReport)).toContain(REPORT_NOTICES.FLAG_SECURE_SALARY);
      expect(formatReportToCsv(attReport)).toContain('1h 30m');
    });
  });
});
