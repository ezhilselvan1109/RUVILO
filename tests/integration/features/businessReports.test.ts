import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseBusinessDate, type BusinessDate } from '@core/domain/BusinessDate';
import type { TenantScope } from '@core/domain/TenantScope';
import { TenantIsolationError, ValidationError } from '@core/errors/AppError';
import { useSessionStore } from '@core/session/SessionStore';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION } from '@database/migrations';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import { SQLiteAdvanceRepository } from '@features/advances/repositories/AdvanceRepository';
import { AdvanceUseCases } from '@features/advances/use-cases/AdvanceUseCases';
import { SQLiteAttendanceRepository } from '@features/attendance/repositories/AttendanceRepository';
import { AttendanceUseCases } from '@features/attendance/use-cases/AttendanceUseCases';
import { SQLiteCategoryRepository } from '@features/business/repositories/CategoryRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { SQLiteCashRepository } from '@features/cash/repositories/CashRepository';
import { CashUseCases } from '@features/cash/use-cases/CashUseCases';
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import { SQLiteClosedPeriodRepository } from '@features/expenses/repositories/ClosedPeriodRepository';
import { SQLiteExpenseRepository } from '@features/expenses/repositories/ExpenseRepository';
import { ExpenseUseCases } from '@features/expenses/use-cases/ExpenseUseCases';
import { PeriodClosingUseCases } from '@features/expenses/use-cases/PeriodClosingUseCases';
import { SQLiteIncomeRepository } from '@features/income/repositories/IncomeRepository';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { IncomeUseCases } from '@features/income/use-cases/IncomeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { SQLitePayrollRepository } from '@features/payroll/repositories/PayrollRepository';
import { PayrollUseCases } from '@features/payroll/use-cases/PayrollUseCases';
import {
  verifyConsecutiveDayCashParity,
  type ReportDateRange,
} from '@features/reports/domain/reportPolicy';
import { SQLiteReportQueryRepository } from '@features/reports/repositories/ReportQueryRepository';
import { SQLiteSalaryStructureRepository } from '@features/salary/repositories/SalaryStructureRepository';
import { SalaryUseCases } from '@features/salary/use-cases/SalaryUseCases';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

function customRange(startDate: string, endDate: string): ReportDateRange {
  return {
    preset: 'CUSTOM',
    startDate: parseBusinessDate(startDate),
    endDate: parseBusinessDate(endDate),
  };
}

class NodeFsAdapter implements FileSystemPort {
  async exists(filePath: string) {
    return fs.existsSync(filePath);
  }
  async readText(filePath: string) {
    return fs.readFileSync(filePath, 'utf8');
  }
  async writeTextAtomic(filePath: string, contents: string) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents, 'utf8');
  }
  async copyFile(fromPath: string, toPath: string) {
    fs.mkdirSync(path.dirname(toPath), { recursive: true });
    fs.copyFileSync(fromPath, toPath);
  }
  async deleteFileIfExists(filePath: string) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  async ensureDirectory(dirPath: string) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

async function setupHarness() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_reports_test_'));
  const conn = new NodeSQLiteConnection(':memory:');
  await conn.execAsync('PRAGMA foreign_keys = ON;');
  const txManager = new TransactionManager(conn);
  const runner = new MigrationRunner(conn, txManager, APP_MIGRATIONS);
  const schemaVersion = await runner.runPendingMigrations();
  expect(schemaVersion).toBe(LATEST_SCHEMA_VERSION);

  const random16 = async () => new Uint8Array(crypto.randomBytes(16));
  const cryptoProvider = {
    providerName: 'NODE_TEST_CRYPTO',
    randomBytes: async (len: number) => new Uint8Array(crypto.randomBytes(len)),
    sha256: async (data: Uint8Array) =>
      new Uint8Array(crypto.createHash('sha256').update(data).digest()),
  } as unknown as NativeCryptoProvider;

  const fsPort = new NodeFsAdapter();
  const attachmentStorage = new LocalAttachmentStorageService(
    tmpDir,
    fsPort,
    cryptoProvider,
    async (uri) => new Uint8Array(fs.readFileSync(uri))
  ).withByteWriter(async (targetUri, bytes) => {
    fs.mkdirSync(path.dirname(targetUri), { recursive: true });
    fs.writeFileSync(targetUri, bytes);
  });

  const ownerRepo = new SQLiteOwnerRepository(conn, txManager);
  const businessRepo = new SQLiteBusinessRepository(conn, txManager, random16);
  const categoryRepo = new SQLiteCategoryRepository(conn, txManager);
  const employeeRepo = new SQLiteEmployeeRepository(conn, txManager);
  const attendanceRepo = new SQLiteAttendanceRepository(conn, txManager);
  const salaryRepo = new SQLiteSalaryStructureRepository(conn, txManager);
  const incomeRepo = new SQLiteIncomeRepository(conn, txManager);
  const expenseRepo = new SQLiteExpenseRepository(conn, txManager);
  const closedPeriodRepo = new SQLiteClosedPeriodRepository(conn, txManager);
  const cashRepo = new SQLiteCashRepository(conn, txManager);
  const advanceRepo = new SQLiteAdvanceRepository(conn, txManager);
  const payrollRepo = new SQLitePayrollRepository(conn, txManager, advanceRepo);

  const reportRepo = new SQLiteReportQueryRepository(conn);

  const ownerUseCases = new OwnerUseCases(
    ownerRepo,
    businessRepo,
    { isAppLockActive: async () => false },
    random16
  );
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);
  const attendanceUseCases = new AttendanceUseCases(attendanceRepo, random16);
  const salaryUseCases = new SalaryUseCases(salaryRepo, random16);
  const incomeUseCases = new IncomeUseCases(incomeRepo, categoryRepo, attachmentStorage, random16);
  const expenseUseCases = new ExpenseUseCases(
    expenseRepo,
    categoryRepo,
    attachmentStorage,
    random16
  );
  const periodClosingUseCases = new PeriodClosingUseCases(closedPeriodRepo, random16);
  const cashUseCases = new CashUseCases(cashRepo, random16);
  const advanceUseCases = new AdvanceUseCases(advanceRepo, random16);
  const payrollUseCases = new PayrollUseCases(payrollRepo, random16);

  useSessionStore.getState().resetSessionState();

  return {
    conn,
    reportRepo,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    attendanceUseCases,
    salaryUseCases,
    incomeUseCases,
    expenseUseCases,
    periodClosingUseCases,
    cashUseCases,
    advanceUseCases,
    payrollUseCases,
    async teardown() {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      useSessionStore.getState().resetSessionState();
    },
  };
}

describe('W4-F11 F11-T03 — SQLiteReportQueryRepository (Business Reports SCR-22)', () => {
  test('reconciles daily/monthly income & expenses, MoneyOverview channel parity, opening/closing cash, consecutive-day rollups, and closed-period immutability', async () => {
    const h = await setupHarness();
    try {
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Report Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Ruvilo Bakery',
        businessType: 'Bakery',
        currencyCode: 'INR',
      });
      const scope: TenantScope = { ownerId: owner.id, businessId: biz.id };

      const incomeCats = await h.incomeUseCases.listIncomeCategories();
      const customIncomeCat = await h.incomeUseCases.createIncomeCategory('Wholesale Orders');
      const primaryIncomeCat = incomeCats[0];

      const expenseCats = await h.expenseUseCases.listExpenseCategories();
      const opExCat = expenseCats.find((c) => c.systemCode !== 'SALARY_PAYMENTS')!;
      const utilityCat = await h.expenseUseCases.createExpenseCategory('Utilities');

      // Seed employee + salary + attendance + finalized payroll with partial salary payment (creates salary-linked expense)
      const emp1 = await h.employeeUseCases.createEmployee({
        fullName: 'Asha Menon',
        employeeCode: 'EMP-01',
        roleTitle: 'Baker',
        joiningDate: '2026-06-01',
      });
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: emp1.id,
        salaryType: 'DAILY',
        baseAmountPaise: 50_000,
        effectiveFromDate: '2026-06-01',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp1.id,
        attendanceDate: '2026-06-02',
        status: 'PRESENT',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp1.id,
        attendanceDate: '2026-06-03',
        status: 'PRESENT',
      });
      const draftPayroll = await h.payrollUseCases.createPayrollDraft({
        periodLabel: 'June W1',
        periodStartDate: '2026-06-01',
        periodEndDate: '2026-06-05',
      });
      const finalizedPayroll = await h.payrollUseCases.finalizePayrollPeriod(draftPayroll.period.id);
      const emp1Item = finalizedPayroll.items.find((i) => i.item.employeeId === emp1.id)!;
      expect(emp1Item.item.netPayablePaise).toBe(100_000);

      // Opening cash movements BEFORE [2026-06-10..2026-06-12] (to verify opening cash balance calculation)
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 100_000,
        adjustmentDate: '2026-06-01',
        notes: 'Initial cash drawer',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: primaryIncomeCat.id,
        transactionDate: '2026-06-08',
        amountPaise: 25_000,
        paymentMethod: 'CASH',
        description: 'Pre-range cash sale',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: opExCat.id,
        transactionDate: '2026-06-09',
        amountPaise: 15_000,
        paymentMethod: 'CASH',
        vendorName: 'Early Milk Supplier',
      });
      // Reversed pre-range cash adjustment should be excluded
      const reversedAdj = await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 50_000,
        adjustmentDate: '2026-06-09',
        notes: 'Mistaken deposit',
      });
      await h.cashUseCases.reverseCashAdjustment(reversedAdj.id, { reason: 'Wrong date entered' });
      // Net opening CASH balance as of 2026-06-10 = 100,000 + 25,000 - 15,000 = 110,000 paise

      // In-range Day 1 (2026-06-10):
      // - Active Cash income: 60,000
      // - Active UPI income: 40,000 (custom category)
      // - Reversed income (counted in reversedCount, excluded from totals): 12,000
      // - Deleted income (completely excluded from active totals and reversedCount): 9,000
      // - Active Cash OpEx: 20,000
      // - Salary Payment Cash: 30,000
      await h.incomeUseCases.recordIncome({
        categoryId: primaryIncomeCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 60_000,
        paymentMethod: 'CASH',
        description: 'Counter Cash',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: customIncomeCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 40_000,
        paymentMethod: 'UPI',
        description: 'Wholesale UPI',
      });
      const reversedInc = await h.incomeUseCases.recordIncome({
        categoryId: primaryIncomeCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 12_000,
        paymentMethod: 'BANK',
        description: 'Duplicate bank entry',
      });
      await h.incomeUseCases.reverseIncome(reversedInc.detail.id, 'Duplicate entry');

      const deletedInc = await h.incomeUseCases.recordIncome({
        categoryId: primaryIncomeCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 9_000,
        paymentMethod: 'CARD',
        description: 'Deleted sale',
      });
      await h.incomeUseCases.deleteIncome(deletedInc.detail.id);

      await h.expenseUseCases.recordExpense({
        categoryId: opExCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 20_000,
        paymentMethod: 'CASH',
        vendorName: 'Flour Depot',
      });
      await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: emp1Item.item.id,
        paymentDate: '2026-06-10',
        paymentMethod: 'CASH',
        amountPaise: 30_000,
        notes: 'Partial cash payout',
      });

      // Day 2 (2026-06-11): Intentionally idle cash day (0 CASH movements), with 1 BANK expense & 1 reversed expense
      await h.expenseUseCases.recordExpense({
        categoryId: utilityCat.id,
        transactionDate: '2026-06-11',
        amountPaise: 18_000,
        paymentMethod: 'BANK',
        vendorName: 'Power Utility',
      });
      const revExp = await h.expenseUseCases.recordExpense({
        categoryId: utilityCat.id,
        transactionDate: '2026-06-11',
        amountPaise: 7_500,
        paymentMethod: 'BANK',
        vendorName: 'Reversed utility bill',
      });
      await h.expenseUseCases.reverseExpense(revExp.detail.id, 'Incorrect bill');
      const delExp = await h.expenseUseCases.recordExpense({
        categoryId: opExCat.id,
        transactionDate: '2026-06-11',
        amountPaise: 5_000,
        paymentMethod: 'CASH',
        vendorName: 'Deleted expense',
      });
      await h.expenseUseCases.deleteExpense(delExp.detail.id);

      // Day 3 (2026-06-12):
      // - CARD income: 50,000
      // - OWNER_DEPOSIT CASH: 25,000
      // - Advance issued CASH: 15,000; Manual advance repayment BANK: 5,000
      // - Salary payment UPI: 45,000 (creates salary-linked expense)
      await h.incomeUseCases.recordIncome({
        categoryId: primaryIncomeCat.id,
        transactionDate: '2026-06-12',
        amountPaise: 50_000,
        paymentMethod: 'CARD',
        description: 'POS Card Sale',
      });
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 25_000,
        adjustmentDate: '2026-06-12',
        notes: 'Owner float injection',
      });
      const adv = await h.advanceUseCases.issueAdvance({
        employeeId: emp1.id,
        issueDate: '2026-06-12',
        paymentMethod: 'CASH',
        advanceAmountPaise: 15_000,
        notes: 'Mid-month advance',
      });
      await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: adv.detail.id,
        repaymentDate: '2026-06-12',
        paymentMethod: 'BANK',
        amountPaise: 5_000,
        notes: 'Partial bank repayment',
      });
      await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: emp1Item.item.id,
        paymentDate: '2026-06-12',
        paymentMethod: 'UPI',
        amountPaise: 45_000,
        notes: 'Second salary installment via UPI',
      });

      // Close May 2026 before querying reports so we can assert closed_periods immutability (OD-007)
      await h.periodClosingUseCases.closeMonth('2026-05', 'May Books Closed');
      const closedPeriodsBefore = await h.conn.getAllAsync<{
        id: string;
        period_month: string;
        status: string;
      }>(
        `SELECT id, period_month, status FROM closed_periods WHERE business_id = ? ORDER BY period_month`,
        [biz.id]
      );

      const range = customRange('2026-06-10', '2026-06-12');

      // 1. Income Report reconciliation (daily + range + filters)
      const incomeReport = await h.reportRepo.getIncomeReport(scope, range);
      expect(incomeReport.totalActiveIncomePaise).toBe(150_000); // 60k CASH + 40k UPI + 50k CARD
      expect(incomeReport.activeEntryCount).toBe(3);
      expect(incomeReport.reversedCount).toBe(1); // DELETED excluded!
      expect(incomeReport.categories).toEqual([
        expect.objectContaining({ key: primaryIncomeCat.id, amountPaise: 110_000, count: 2 }),
        expect.objectContaining({ key: customIncomeCat.id, amountPaise: 40_000, count: 1 }),
      ]);
      expect(incomeReport.channels).toEqual([
        expect.objectContaining({ method: 'CASH', amountPaise: 60_000, count: 1 }),
        expect.objectContaining({ method: 'UPI', amountPaise: 40_000, count: 1 }),
        expect.objectContaining({ method: 'BANK', amountPaise: 0, count: 0, shareBps: 0 }),
        expect.objectContaining({ method: 'CARD', amountPaise: 50_000, count: 1 }),
      ]);

      // Daily income reconciliation for Day 1 only
      const day1Income = await h.reportRepo.getIncomeReport(
        scope,
        customRange('2026-06-10', '2026-06-10')
      );
      expect(day1Income.totalActiveIncomePaise).toBe(100_000);
      expect(day1Income.activeEntryCount).toBe(2);
      expect(day1Income.reversedCount).toBe(1);

      // Filtered income report (category + channel)
      const filteredIncome = await h.reportRepo.getIncomeReport(scope, range, {
        categoryId: customIncomeCat.id,
        paymentMethod: 'UPI',
      });
      expect(filteredIncome.totalActiveIncomePaise).toBe(40_000);
      expect(filteredIncome.activeEntryCount).toBe(1);
      expect(filteredIncome.reversedCount).toBe(0);

      // 2. Expense Report reconciliation (OpEx vs Salary-linked)
      const expenseAll = await h.reportRepo.getExpenseReport(scope, range, {
        expenseScope: 'ALL',
      });
      // Non-salary: 20,000 (Day 1 Flour) + 18,000 (Day 2 Utility) = 38,000
      // Salary-linked: 30,000 (Day 1 Cash) + 45,000 (Day 3 UPI) = 75,000
      expect(expenseAll.nonSalaryExpensePaise).toBe(38_000);
      expect(expenseAll.paidSalaryExpensePaise).toBe(75_000);
      expect(expenseAll.totalActiveExpensePaise).toBe(113_000);
      expect(expenseAll.activeEntryCount).toBe(4);
      expect(expenseAll.reversedCount).toBe(1);

      const expenseOpExOnly = await h.reportRepo.getExpenseReport(scope, range, {
        expenseScope: 'NON_SALARY_OPEX',
      });
      expect(expenseOpExOnly.totalActiveExpensePaise).toBe(38_000);
      expect(expenseOpExOnly.nonSalaryExpensePaise).toBe(38_000);
      expect(expenseOpExOnly.paidSalaryExpensePaise).toBe(0);
      expect(expenseOpExOnly.activeEntryCount).toBe(2);
      expect(expenseOpExOnly.entries.every((e) => !e.isSalaryLinked)).toBe(true);

      const expenseSalaryOnly = await h.reportRepo.getExpenseReport(scope, range, {
        expenseScope: 'PAID_SALARIES',
      });
      expect(expenseSalaryOnly.totalActiveExpensePaise).toBe(75_000);
      expect(expenseSalaryOnly.nonSalaryExpensePaise).toBe(0);
      expect(expenseSalaryOnly.paidSalaryExpensePaise).toBe(75_000);
      expect(expenseSalaryOnly.activeEntryCount).toBe(2);
      expect(expenseSalaryOnly.entries.every((e) => e.isSalaryLinked && e.salaryPaymentId !== null)).toBe(true);

      // 3 & 4. Cash Flow & Channel Parity with MoneyOverview (`CashUseCases.getCashAndChannelSummary`)
      const cashReport = await h.reportRepo.getCashFlowReport(scope, range, {
        includeDailyRollups: true,
      });
      const moneyOverview = await h.cashUseCases.getCashAndChannelSummary({
        startDate: '2026-06-10',
        endDate: '2026-06-12',
        asOfDate: parseBusinessDate('2026-06-12'),
      });

      expect(cashReport.openingCashBalancePaise).toBe(110_000);
      // Period cash movements:
      // Day 1: +60,000 income - 20,000 opex - 30,000 salary = +10,000
      // Day 2: 0
      // Day 3: +25,000 owner deposit - 15,000 advance = +10,000
      // Period net = +20,000; Closing = 130,000
      expect(cashReport.periodCashNetPaise).toBe(20_000);
      expect(cashReport.closingCashBalancePaise).toBe(130_000);
      expect(cashReport.closingCashBalancePaise).toBe(
        cashReport.openingCashBalancePaise + cashReport.periodCashNetPaise
      );
      expect(cashReport.hasNegativeClosingCash).toBe(false);
      expect(cashReport.summary.physicalCashBalancePaise).toBe(moneyOverview.physicalCashBalancePaise);
      expect(cashReport.summary.physicalCashBalancePaise).toBe(130_000);
      expect(cashReport.summary.channels).toEqual(moneyOverview.channels);
      expect(cashReport.summary.channelClosingNetPaise).toEqual(
        moneyOverview.channelClosingNetPaise
      );
      expect(cashReport.summary.finRec).toEqual(moneyOverview.finRec);

      // 5. Consecutive-day cash parity across Day 1..Day 3 AND adjacent day queries (Day 1 -> Day 2 -> Day 3)
      expect(verifyConsecutiveDayCashParity(cashReport.dailyRollups)).toBe(true);
      expect(cashReport.dailyRollups).toEqual([
        {
          date: parseBusinessDate('2026-06-10'),
          openingCashBalancePaise: 110_000,
          cashInflowPaise: 60_000,
          cashOutflowPaise: 50_000,
          netCashChangePaise: 10_000,
          closingCashBalancePaise: 120_000,
        },
        {
          date: parseBusinessDate('2026-06-11'),
          openingCashBalancePaise: 120_000,
          cashInflowPaise: 0,
          cashOutflowPaise: 0,
          netCashChangePaise: 0,
          closingCashBalancePaise: 120_000,
        },
        {
          date: parseBusinessDate('2026-06-12'),
          openingCashBalancePaise: 120_000,
          cashInflowPaise: 25_000,
          cashOutflowPaise: 15_000,
          netCashChangePaise: 10_000,
          closingCashBalancePaise: 130_000,
        },
      ]);

      const day1Cash = await h.reportRepo.getCashFlowReport(
        scope,
        customRange('2026-06-10', '2026-06-10')
      );
      const day2Cash = await h.reportRepo.getCashFlowReport(
        scope,
        customRange('2026-06-11', '2026-06-11')
      );
      expect(day1Cash.closingCashBalancePaise).toBe(day2Cash.openingCashBalancePaise);
      expect(day2Cash.closingCashBalancePaise).toBe(120_000);

      // 14. Closed-period immutability (OD-007) — verify closed_periods untouched after querying all reports
      await h.reportRepo.getEmployeeReport(scope, range);
      await h.reportRepo.getAttendanceReport(scope, range);
      await h.reportRepo.getSalaryPayrollReport(scope, range);
      await h.reportRepo.getSalaryAdvanceReport(scope, range);

      const closedPeriodsAfter = await h.conn.getAllAsync<{
        id: string;
        period_month: string;
        status: string;
      }>(
        `SELECT id, period_month, status FROM closed_periods WHERE business_id = ? ORDER BY period_month`,
        [biz.id]
      );
      expect(closedPeriodsAfter).toEqual(closedPeriodsBefore);
      expect(closedPeriodsAfter).toHaveLength(1);
    } finally {
      await h.teardown();
    }
  });

  test('verifies negative cash handling, employee search/headcounts, attendance statuses + correction audit counts, payroll snapshot immutability, and advance reconciliation', async () => {
    const h = await setupHarness();
    try {
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Workforce Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Ruvilo Logistics',
        businessType: 'Transport',
        currencyCode: 'INR',
      });
      const scope: TenantScope = { ownerId: owner.id, businessId: biz.id };

      const expenseCats = await h.expenseUseCases.listExpenseCategories();
      const opExCat = expenseCats.find((c) => c.systemCode !== 'SALARY_PAYMENTS')!;

      // Negative closing cash case: cash outflow exceeds opening cash
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 10_000,
        adjustmentDate: '2026-06-01',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: opExCat.id,
        transactionDate: '2026-06-02',
        amountPaise: 25_000,
        paymentMethod: 'CASH',
        vendorName: 'Emergency Fuel',
      });
      const negativeCashReport = await h.reportRepo.getCashFlowReport(
        scope,
        customRange('2026-06-02', '2026-06-02')
      );
      expect(negativeCashReport.openingCashBalancePaise).toBe(10_000);
      expect(negativeCashReport.closingCashBalancePaise).toBe(-15_000);
      expect(negativeCashReport.hasNegativeClosingCash).toBe(true);

      // Employees: active (hourly, monthly, daily with % in name for LIKE escaping test) + inactive
      const empHourly = await h.employeeUseCases.createEmployee({
        fullName: '100% Kiran Kumar',
        employeeCode: 'EMP_A1',
        roleTitle: 'Lead Driver',
        joiningDate: '2026-06-01',
      });
      const empMonthly = await h.employeeUseCases.createEmployee({
        fullName: 'Meena Rao',
        employeeCode: 'EMP_B2',
        roleTitle: 'Coordinator',
        joiningDate: '2026-06-01',
      });
      const empInactive = await h.employeeUseCases.createEmployee({
        fullName: 'Former Siva',
        employeeCode: 'EMP_C3',
        roleTitle: 'Helper',
        joiningDate: '2026-06-01',
      });
      await h.employeeUseCases.deactivateEmployee(empInactive.id, '2026-06-03');

      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: empHourly.id,
        salaryType: 'DAILY',
        baseAmountPaise: 60_000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 10_000,
        effectiveFromDate: '2026-06-01',
      });
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: empMonthly.id,
        salaryType: 'MONTHLY',
        baseAmountPaise: 1_500_000,
        effectiveFromDate: '2026-06-01',
      });

      // Salary advances:
      // 1) advOpenForHourly: 20,000 issued -> 5,000 manual repayment -> 8,000 payroll deduction -> 7,000 outstanding
      // 2) advFullyRepaid: 10,000 issued -> 10,000 manual repayment -> 0 outstanding (FULLY_REPAID)
      // 3) advCancelled: 50,000 issued -> cancelled -> excluded from issued/repaid/outstanding totals, counted in cancelledCount
      const advOpenForHourly = await h.advanceUseCases.issueAdvance({
        employeeId: empHourly.id,
        issueDate: '2026-06-02',
        paymentMethod: 'UPI',
        advanceAmountPaise: 20_000,
        notes: 'Uniform & tool advance',
      });
      await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: advOpenForHourly.detail.id,
        repaymentDate: '2026-06-03',
        paymentMethod: 'BANK',
        amountPaise: 5_000,
        notes: 'Bank installment',
      });

      const advFullyRepaid = await h.advanceUseCases.issueAdvance({
        employeeId: empMonthly.id,
        issueDate: '2026-06-02',
        paymentMethod: 'BANK',
        advanceAmountPaise: 10_000,
        notes: 'Short loan',
      });
      await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: advFullyRepaid.detail.id,
        repaymentDate: '2026-06-04',
        paymentMethod: 'BANK',
        amountPaise: 10_000,
        notes: 'Cleared in full',
      });

      const advCancelled = await h.advanceUseCases.issueAdvance({
        employeeId: empHourly.id,
        issueDate: '2026-06-04',
        paymentMethod: 'UPI',
        advanceAmountPaise: 50_000,
        notes: 'Cancelled duplicate advance',
      });
      await h.advanceUseCases.cancelAdvance(advCancelled.detail.id, 'Issued by mistake');

      // Attendance over [2026-06-01..2026-06-06] (6 days) for empHourly:
      // Day 1: PRESENT + 60 overtime min
      // Day 2: HALF_DAY
      // Day 3: PAID_LEAVE
      // Day 4: UNPAID_LEAVE
      // Day 5: HOLIDAY
      // Day 6: unmarked (unmarkedDaysCount = 1 for empHourly)
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: empHourly.id,
        attendanceDate: '2026-06-01',
        status: 'PRESENT',
        overtimeMinutes: 60,
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: empHourly.id,
        attendanceDate: '2026-06-02',
        status: 'HALF_DAY',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: empHourly.id,
        attendanceDate: '2026-06-03',
        status: 'LEAVE',
        isPaid: true,
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: empHourly.id,
        attendanceDate: '2026-06-04',
        status: 'LEAVE',
        isPaid: false,
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: empHourly.id,
        attendanceDate: '2026-06-05',
        status: 'HOLIDAY',
      });

      // Mark empMonthly ABSENT on Day 1 and PRESENT on Days 2..6 (satisfies W3-Q6 for MONTHLY finalization)
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: empMonthly.id,
        attendanceDate: '2026-06-01',
        status: 'ABSENT',
      });
      for (const dt of ['2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05', '2026-06-06']) {
        await h.attendanceUseCases.markSingleAttendance({
          employeeId: empMonthly.id,
          attendanceDate: dt,
          status: 'PRESENT',
        });
      }

      // Finalize payroll [2026-06-01..2026-06-06] with explicit 8,000 paise advance deduction cap for empHourly
      const payrollDraft = await h.payrollUseCases.createPayrollDraft({
        periodLabel: 'June Week 1',
        periodStartDate: '2026-06-01',
        periodEndDate: '2026-06-06',
      });
      const finalized = await h.payrollUseCases.finalizePayrollPeriod(payrollDraft.period.id, {
        advanceCapsByEmployeeId: {
          [empHourly.id]: 8_000,
        },
      });
      const frozenHourlyItem = finalized.items.find((i) => i.item.employeeId === empHourly.id)!;
      const frozenNetPayable = frozenHourlyItem.item.netPayablePaise;
      const frozenBasicEarned = frozenHourlyItem.item.basicEarnedPaise;
      const frozenAdvanceDed = frozenHourlyItem.item.advanceDeductionPaise;
      expect(frozenAdvanceDed).toBe(8_000);

      // Pay empHourly partially (40,000 paise via BANK)
      await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: frozenHourlyItem.item.id,
        paymentDate: '2026-06-07',
        paymentMethod: 'BANK',
        amountPaise: 40_000,
        notes: 'Partial bank payout',
      });

      // Mutate AFTER payroll finalization:
      // 1) Revise salary structure for empHourly to a huge rate (200,000/day) -> MUST NOT alter finalized payroll snapshot
      // 2) Correct attendance inside the finalized payroll period (OD-002 audit log increment)
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: empHourly.id,
        salaryType: 'DAILY',
        baseAmountPaise: 200_000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 50_000,
        effectiveFromDate: '2026-06-07',
      });
      await h.attendanceUseCases.correctAttendanceWithAudit({
        employeeId: empHourly.id,
        attendanceDate: '2026-06-02',
        status: 'PRESENT',
        reason: 'Supervisor approved full day after payroll lock',
      });

      const fullRange = customRange('2026-06-01', '2026-06-07');

      // 6. Employee Report (headcounts, salary types, LIKE-safe search, open advances)
      const empReportAll = await h.reportRepo.getEmployeeReport(scope, fullRange);
      expect(empReportAll.totalCount).toBe(3);
      expect(empReportAll.activeCount).toBe(2);
      expect(empReportAll.inactiveCount).toBe(1);
      expect(empReportAll.totalOpenAdvanceCount).toBe(1);
      expect(empReportAll.totalOpenAdvanceOutstandingPaise).toBe(7_000);

      const hourlyRow = empReportAll.rows.find((r) => r.employeeId === empHourly.id)!;
      expect(hourlyRow.salaryType).toBe('DAILY');
      expect(hourlyRow.openAdvanceCount).toBe(1);
      expect(hourlyRow.openAdvanceOutstandingPaise).toBe(7_000);

      // Search with SQL wildcard '%' must only match literal '100%' and NOT wildcard-match Meena/Siva
      const wildcardSearch = await h.reportRepo.getEmployeeReport(scope, fullRange, {
        search: '100%',
      });
      expect(wildcardSearch.totalCount).toBe(1);
      expect(wildcardSearch.rows[0].employeeId).toBe(empHourly.id);

      // 7. Attendance Report (all statuses + overtime + unmarked + correction_count from attendance_correction_history)
      const attReport = await h.reportRepo.getAttendanceReport(
        scope,
        customRange('2026-06-01', '2026-06-06')
      );
      const attHourly = attReport.rows.find((r) => r.employeeId === empHourly.id)!;
      // After correction Day 2 HALF_DAY -> PRESENT: 2 PRESENT, 0 HALF_DAY, 1 PAID_LEAVE, 1 UNPAID_LEAVE, 1 HOLIDAY, 1 unmarked
      expect(attHourly.presentCount).toBe(2);
      expect(attHourly.halfDayCount).toBe(0);
      expect(attHourly.paidLeaveCount).toBe(1);
      expect(attHourly.unpaidLeaveCount).toBe(1);
      expect(attHourly.holidayCount).toBe(1);
      expect(attHourly.overtimeMinutes).toBe(60);
      expect(attHourly.unmarkedDaysCount).toBe(1);
      // Initial mark (if logged) or explicit correction: correction count >= 1 from attendance_correction_history
      expect(attHourly.correctionCount).toBeGreaterThanOrEqual(1);

      const attMonthly = attReport.rows.find((r) => r.employeeId === empMonthly.id)!;
      expect(attMonthly.absentCount).toBe(1);
      expect(attMonthly.presentCount).toBe(5);
      expect(attMonthly.unmarkedDaysCount).toBe(0);

      const attInactive = attReport.rows.find((r) => r.employeeId === empInactive.id)!;
      // empInactive joined 2026-06-01 and exitDate = 2026-06-03 -> 3 employment days, 0 marked -> 3 unmarked
      expect(attInactive.unmarkedDaysCount).toBe(3);

      // 8. Finalized Payroll Snapshot Immutability
      const payrollReport = await h.reportRepo.getSalaryPayrollReport(scope, fullRange);
      expect(payrollReport.requiresFlagSecure).toBe(true);
      const reportHourlyRow = payrollReport.rows.find((r) => r.employeeId === empHourly.id)!;
      expect(reportHourlyRow.basicEarnedPaise).toBe(frozenBasicEarned);
      expect(reportHourlyRow.advanceDeductionPaise).toBe(8_000);
      expect(reportHourlyRow.netPayablePaise).toBe(frozenNetPayable);
      expect(reportHourlyRow.paidPaise).toBe(40_000);
      expect(reportHourlyRow.remainingPayablePaise).toBe(frozenNetPayable - 40_000);
      expect(reportHourlyRow.status).toBe('PARTIALLY_PAID');

      const partialOnlyReport = await h.reportRepo.getSalaryPayrollReport(scope, fullRange, {
        statusFilter: 'PARTIALLY_PAID',
      });
      expect(partialOnlyReport.itemCount).toBe(1);
      expect(partialOnlyReport.rows[0].employeeId).toBe(empHourly.id);

      // 9. Salary Advance Reconciliation (Issued - (Manual + Payroll Deduction) === Outstanding; Cancelled separate)
      const advReport = await h.reportRepo.getSalaryAdvanceReport(scope, fullRange);
      expect(advReport.activeAdvanceCount).toBe(2);
      expect(advReport.cancelledCount).toBe(1);
      expect(advReport.totalIssuedPaise).toBe(30_000); // 20k + 10k (50k cancelled excluded)
      expect(advReport.totalManualRepaidPaise).toBe(15_000); // 5k + 10k
      expect(advReport.totalPayrollDeductedPaise).toBe(8_000); // payroll deduction on empHourly
      expect(advReport.totalRepaidPaise).toBe(23_000);
      expect(advReport.totalOutstandingPaise).toBe(7_000);
      expect(advReport.totalIssuedPaise - advReport.totalRepaidPaise).toBe(
        advReport.totalOutstandingPaise
      );

      const cancelledFilterReport = await h.reportRepo.getSalaryAdvanceReport(scope, fullRange, {
        statusFilter: 'CANCELLED',
      });
      expect(cancelledFilterReport.rows).toHaveLength(1);
      expect(cancelledFilterReport.rows[0].advanceId).toBe(advCancelled.detail.id);
    } finally {
      await h.teardown();
    }
  });

  test('supports ARCHIVED businesses, enforces cross-business & cross-owner tenant isolation, and validates date ranges across all 7 reports', async () => {
    const h = await setupHarness();
    try {
      // Owner A with two businesses: Biz A1 (will be archived) and Biz A2 (active sibling)
      const ownerA = await h.ownerUseCases.createOwner({ displayName: 'Owner Alpha' });
      const bizA1 = await h.businessUseCases.createBusiness({
        name: 'Alpha Archived Store',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      const scopeA1: TenantScope = { ownerId: ownerA.id, businessId: bizA1.id };

      const a1Cats = await h.incomeUseCases.listIncomeCategories();
      await h.incomeUseCases.recordIncome({
        categoryId: a1Cats[0].id,
        transactionDate: '2026-06-10',
        amountPaise: 55_000,
        paymentMethod: 'CASH',
        description: 'Alpha A1 sale',
      });
      const a1Emp = await h.employeeUseCases.createEmployee({
        fullName: 'Alpha Worker',
        employeeCode: 'A1-01',
        joiningDate: '2026-06-01',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: a1Emp.id,
        attendanceDate: '2026-06-10',
        status: 'PRESENT',
      });
      await h.advanceUseCases.issueAdvance({
        employeeId: a1Emp.id,
        issueDate: '2026-06-10',
        paymentMethod: 'CASH',
        advanceAmountPaise: 5_000,
      });

      // Sibling business Biz A2 for Owner A with distinct data (must never mix with A1)
      const bizA2 = await h.businessUseCases.createBusiness({
        name: 'Alpha Active Branch',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      const scopeA2: TenantScope = { ownerId: ownerA.id, businessId: bizA2.id };
      const a2Cats = await h.incomeUseCases.listIncomeCategories();
      await h.incomeUseCases.recordIncome({
        categoryId: a2Cats[0].id,
        transactionDate: '2026-06-10',
        amountPaise: 99_000,
        paymentMethod: 'UPI',
        description: 'Alpha A2 sale',
      });

      // Archive Biz A1 per OD-001
      await h.businessUseCases.archiveBusiness(bizA1.id);

      // Separate Owner B querying Biz A1 MUST fail with TenantIsolationError across all 7 report methods
      const ownerB = await h.ownerUseCases.createOwner({ displayName: 'Owner Beta' });
      const crossOwnerScope: TenantScope = { ownerId: ownerB.id, businessId: bizA1.id };

      const range = customRange('2026-06-01', '2026-06-15');

      // 10. Archived business read-only report support (OD-001)
      const [incA1, expA1, cashA1, empA1, attA1, salA1, advA1] = await Promise.all([
        h.reportRepo.getIncomeReport(scopeA1, range),
        h.reportRepo.getExpenseReport(scopeA1, range),
        h.reportRepo.getCashFlowReport(scopeA1, range),
        h.reportRepo.getEmployeeReport(scopeA1, range),
        h.reportRepo.getAttendanceReport(scopeA1, range),
        h.reportRepo.getSalaryPayrollReport(scopeA1, range),
        h.reportRepo.getSalaryAdvanceReport(scopeA1, range),
      ]);
      for (const r of [incA1, expA1, cashA1, empA1, attA1, salA1, advA1]) {
        expect(r.scope.businessStatus).toBe('ARCHIVED');
        expect(r.scope.businessId).toBe(bizA1.id);
      }
      expect(incA1.totalActiveIncomePaise).toBe(55_000);
      expect(empA1.totalCount).toBe(1);
      expect(advA1.totalIssuedPaise).toBe(5_000);

      // 11. Cross-business isolation (Biz A2 sees only its own 99,000 income & zero A1 employees/advances)
      const [incA2, empA2, advA2] = await Promise.all([
        h.reportRepo.getIncomeReport(scopeA2, range),
        h.reportRepo.getEmployeeReport(scopeA2, range),
        h.reportRepo.getSalaryAdvanceReport(scopeA2, range),
      ]);
      expect(incA2.totalActiveIncomePaise).toBe(99_000);
      expect(empA2.totalCount).toBe(0);
      expect(advA2.activeAdvanceCount).toBe(0);

      // 12. Cross-owner isolation across all 7 methods
      await expect(h.reportRepo.getIncomeReport(crossOwnerScope, range)).rejects.toThrow(
        TenantIsolationError
      );
      await expect(h.reportRepo.getExpenseReport(crossOwnerScope, range)).rejects.toThrow(
        TenantIsolationError
      );
      await expect(h.reportRepo.getCashFlowReport(crossOwnerScope, range)).rejects.toThrow(
        TenantIsolationError
      );
      await expect(h.reportRepo.getEmployeeReport(crossOwnerScope, range)).rejects.toThrow(
        TenantIsolationError
      );
      await expect(h.reportRepo.getAttendanceReport(crossOwnerScope, range)).rejects.toThrow(
        TenantIsolationError
      );
      await expect(h.reportRepo.getSalaryPayrollReport(crossOwnerScope, range)).rejects.toThrow(
        TenantIsolationError
      );
      await expect(h.reportRepo.getSalaryAdvanceReport(crossOwnerScope, range)).rejects.toThrow(
        TenantIsolationError
      );

      // 13. Invalid date-range validation across report queries
      const invertedRange = customRange('2026-06-15', '2026-06-01');
      await expect(h.reportRepo.getIncomeReport(scopeA2, invertedRange)).rejects.toThrow(
        ValidationError
      );
      await expect(h.reportRepo.getCashFlowReport(scopeA2, invertedRange)).rejects.toThrow(
        ValidationError
      );
      await expect(
        h.reportRepo.getExpenseReport(scopeA2, {
          preset: 'CUSTOM',
          startDate: '2026-99-99' as unknown as BusinessDate,
          endDate: parseBusinessDate('2026-06-15'),
        })
      ).rejects.toThrow(ValidationError);
    } finally {
      await h.teardown();
    }
  });
});
