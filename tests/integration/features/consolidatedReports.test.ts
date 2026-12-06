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
  buildConsolidatedOwnerReport,
  REPORT_NOTICES,
  type ReportDateRange,
} from '@features/reports/domain/reportPolicy';
import { SQLiteConsolidatedReportRepository } from '@features/reports/repositories/ConsolidatedReportRepository';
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_consolidated_reports_test_'));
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
  const consolidatedRepo = new SQLiteConsolidatedReportRepository(conn);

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
    consolidatedRepo,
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

describe('W4-F11 F11-T04 — SQLiteConsolidatedReportRepository (Owner SCR-23)', () => {
  test('isolates Owner A vs Owner B, segregates INR & USD (OD-010), includes ARCHIVED businesses (OD-001), filters subsets, rejects foreign IDs, reconciles with SCR-22, and stays strictly read-only (OD-007)', async () => {
    const h = await setupHarness();
    try {
      // =====================================================================
      // OWNER A: Shop 1 (ACTIVE, INR), Cafe 2 (ACTIVE, INR), Old Shop (ARCHIVED, INR), Online Store (ACTIVE, USD)
      // =====================================================================
      const ownerA = await h.ownerUseCases.createOwner({ displayName: 'Arjun Shetty' });

      // 1) Shop 1 — ACTIVE INR
      const shop1 = await h.businessUseCases.createBusiness({
        name: 'Shop 1',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      const shop1Scope: TenantScope = { ownerId: ownerA.id, businessId: shop1.id };
      const s1IncomeCat = (await h.incomeUseCases.listIncomeCategories())[0];
      const s1ExpenseCat = (await h.expenseUseCases.listExpenseCategories()).find(
        (c) => c.systemCode !== 'SALARY_PAYMENTS'
      )!;

      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 100_000,
        adjustmentDate: '2026-06-01',
        notes: 'Shop 1 opening float',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: s1IncomeCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 250_000,
        paymentMethod: 'CASH',
        description: 'Shop 1 cash sales',
      });
      // Reversed & Deleted income should NOT count
      const s1RevInc = await h.incomeUseCases.recordIncome({
        categoryId: s1IncomeCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 90_000,
        paymentMethod: 'BANK',
        description: 'Reversed Shop 1 sale',
      });
      await h.incomeUseCases.reverseIncome(s1RevInc.detail.id, 'Duplicate bill');
      // Future income outside range [2026-06-01..2026-06-15] must NOT leak into June 1..15 report
      await h.incomeUseCases.recordIncome({
        categoryId: s1IncomeCat.id,
        transactionDate: '2026-06-25',
        amountPaise: 500_000,
        paymentMethod: 'CASH',
        description: 'Late June sale',
      });

      await h.expenseUseCases.recordExpense({
        categoryId: s1ExpenseCat.id,
        transactionDate: '2026-06-11',
        amountPaise: 40_000,
        paymentMethod: 'CASH',
        vendorName: 'Shop 1 Supplier',
      });

      const s1Emp = await h.employeeUseCases.createEmployee({
        fullName: 'Ravi Verma',
        employeeCode: 'S1-01',
        joiningDate: '2026-06-01',
      });
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: s1Emp.id,
        salaryType: 'DAILY',
        baseAmountPaise: 50_000,
        effectiveFromDate: '2026-06-01',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: s1Emp.id,
        attendanceDate: '2026-06-02',
        status: 'PRESENT',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: s1Emp.id,
        attendanceDate: '2026-06-03',
        status: 'PRESENT',
      });
      const s1Draft = await h.payrollUseCases.createPayrollDraft({
        periodLabel: 'June Early',
        periodStartDate: '2026-06-01',
        periodEndDate: '2026-06-05',
      });
      const s1Final = await h.payrollUseCases.finalizePayrollPeriod(s1Draft.period.id);
      const s1Item = s1Final.items[0].item; // netPayable = 100,000
      await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: s1Item.id,
        paymentDate: '2026-06-12',
        paymentMethod: 'BANK',
        amountPaise: 60_000,
        notes: 'Partial payout',
      });
      // Mutate current salary structure AFTER finalization — historical finalized payroll snapshot must stay frozen
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: s1Emp.id,
        salaryType: 'DAILY',
        baseAmountPaise: 300_000,
        effectiveFromDate: '2026-06-13',
      });

      // Open advance (non-P&L) on Shop 1: 20,000 CASH issued, 5,000 UPI manual repayment -> 15,000 outstanding
      const s1Adv = await h.advanceUseCases.issueAdvance({
        employeeId: s1Emp.id,
        issueDate: '2026-06-13',
        paymentMethod: 'CASH',
        advanceAmountPaise: 20_000,
        notes: 'Festival advance',
      });
      await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: s1Adv.detail.id,
        repaymentDate: '2026-06-14',
        paymentMethod: 'UPI',
        amountPaise: 5_000,
        notes: 'First repayment',
      });
      // Shop 1 ending cash as of 2026-06-15 = 100,000 + 250,000 - 40,000 - 20,000 = 290,000 paise
      // Payable salaries = 100,000 - 60,000 = 40,000 paise; Payroll Net Payable = 100,000

      // Close May 2026 on Shop 1 so OD-007 closed_periods immutability can be asserted
      await h.periodClosingUseCases.closeMonth('2026-05', 'May Closed');

      // 2) Cafe 2 — ACTIVE INR
      const cafe2 = await h.businessUseCases.createBusiness({
        name: 'Cafe 2',
        businessType: 'Food & Beverage',
        currencyCode: 'INR',
      });
      const cafe2Scope: TenantScope = { ownerId: ownerA.id, businessId: cafe2.id };
      const c2IncomeCat = (await h.incomeUseCases.listIncomeCategories())[0];
      const c2ExpenseCat = (await h.expenseUseCases.listExpenseCategories()).find(
        (c) => c.systemCode !== 'SALARY_PAYMENTS'
      )!;
      await h.incomeUseCases.recordIncome({
        categoryId: c2IncomeCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 120_000,
        paymentMethod: 'UPI',
        description: 'Cafe QR receipts',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: c2ExpenseCat.id,
        transactionDate: '2026-06-12',
        amountPaise: 30_000,
        paymentMethod: 'CASH',
        vendorName: 'Milk Vendor',
      });
      // Cafe 2 ending cash = -30,000; OpEx = 30,000; Income = 120,000

      // 3) Old Shop — ARCHIVED INR (OD-001)
      const oldShop = await h.businessUseCases.createBusiness({
        name: 'Old Shop',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      const oldShopScope: TenantScope = { ownerId: ownerA.id, businessId: oldShop.id };
      const oIncomeCat = (await h.incomeUseCases.listIncomeCategories())[0];
      const oExpenseCat = (await h.expenseUseCases.listExpenseCategories()).find(
        (c) => c.systemCode !== 'SALARY_PAYMENTS'
      )!;
      await h.incomeUseCases.recordIncome({
        categoryId: oIncomeCat.id,
        transactionDate: '2026-06-05',
        amountPaise: 80_000,
        paymentMethod: 'CASH',
        description: 'Clearance sale before archival',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: oExpenseCat.id,
        transactionDate: '2026-06-06',
        amountPaise: 15_000,
        paymentMethod: 'CASH',
        vendorName: 'Final shop rent',
      });
      await h.businessUseCases.archiveBusiness(oldShop.id);

      // 4) Online Store — ACTIVE USD (OD-010 multi-currency)
      const onlineUsd = await h.businessUseCases.createBusiness({
        name: 'Online Store',
        businessType: 'E-Commerce',
        currencyCode: 'USD',
      });
      const usdScope: TenantScope = { ownerId: ownerA.id, businessId: onlineUsd.id };
      const uIncomeCat = (await h.incomeUseCases.listIncomeCategories())[0];
      const uExpenseCat = (await h.expenseUseCases.listExpenseCategories()).find(
        (c) => c.systemCode !== 'SALARY_PAYMENTS'
      )!;
      await h.incomeUseCases.recordIncome({
        categoryId: uIncomeCat.id,
        transactionDate: '2026-06-09',
        amountPaise: 200_000, // $2,000.00 in minor cents
        paymentMethod: 'CARD',
        description: 'USD Card Checkout',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: uExpenseCat.id,
        transactionDate: '2026-06-11',
        amountPaise: 50_000, // $500.00 in minor cents
        paymentMethod: 'BANK',
        vendorName: 'Cloud Hosting',
      });
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 25_000, // $250.00
        adjustmentDate: '2026-06-01',
      });

      // =====================================================================
      // OWNER B: Competing tenant with large INR/USD transactions that MUST NEVER leak to Owner A
      // =====================================================================
      const ownerB = await h.ownerUseCases.createOwner({ displayName: 'Vikram Nair' });
      const bizB = await h.businessUseCases.createBusiness({
        name: 'Owner B Mega Mart',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      const bIncomeCat = (await h.incomeUseCases.listIncomeCategories())[0];
      const bExpenseCat = (await h.expenseUseCases.listExpenseCategories()).find(
        (c) => c.systemCode !== 'SALARY_PAYMENTS'
      )!;
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 9_999_900,
        adjustmentDate: '2026-06-01',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: bIncomeCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 8_888_800,
        paymentMethod: 'CASH',
        description: 'Owner B confidential sales',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: bExpenseCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 4_444_400,
        paymentMethod: 'BANK',
        vendorName: 'Owner B confidential vendor',
      });
      const bEmp = await h.employeeUseCases.createEmployee({
        fullName: 'Owner B Staff',
        employeeCode: 'B-01',
        joiningDate: '2026-06-01',
      });
      await h.advanceUseCases.issueAdvance({
        employeeId: bEmp.id,
        issueDate: '2026-06-10',
        paymentMethod: 'CASH',
        advanceAmountPaise: 1_111_100,
      });

      // Snapshot DB state BEFORE consolidated report execution (Test 9 — Read-only verification)
      const countRows = async () => {
        const [inc, exp, pay, adj, payrollItems, adv, closed] = await Promise.all([
          h.conn.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM income_transactions;'),
          h.conn.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM expense_transactions;'),
          h.conn.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM payment_records;'),
          h.conn.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM cash_adjustments;'),
          h.conn.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM payroll_items;'),
          h.conn.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM salary_advances;'),
          h.conn.getAllAsync<{ id: string; period_month: string; status: string }>(
            'SELECT id, period_month, status FROM closed_periods ORDER BY id;'
          ),
        ]);
        return {
          inc: inc?.cnt,
          exp: exp?.cnt,
          pay: pay?.cnt,
          adj: adj?.cnt,
          payrollItems: payrollItems?.cnt,
          adv: adv?.cnt,
          closed,
        };
      };
      const dbSnapshotBefore = await countRows();

      const range = customRange('2026-06-01', '2026-06-15');
      const result = await h.consolidatedRepo.getConsolidatedOwnerReport(ownerA.id, range);

      // Test 1 & Test 3: Owner isolation + Archived inclusion + counts
      expect(result.reportType).toBe('OWNER_CONSOLIDATED');
      expect(result.ownerId).toBe(ownerA.id);
      expect(result.ownerName).toBe('Arjun Shetty');
      expect(result.requiresFlagSecure).toBe(true);
      expect(result.totalBusinessCount).toBe(4);
      expect(result.activeBusinessCount).toBe(3);
      expect(result.archivedBusinessCount).toBe(1);

      const allReturnedBizIds = result.currencyGroups.flatMap((g) =>
        g.businesses.map((b) => b.businessId)
      );
      expect(allReturnedBizIds).not.toContain(bizB.id);
      expect(allReturnedBizIds.sort()).toEqual(
        [shop1.id, cafe2.id, oldShop.id, onlineUsd.id].sort()
      );

      // Symmetric isolation: Owner B sees only bizB and zero Owner A businesses
      const ownerBResult = await h.consolidatedRepo.getConsolidatedOwnerReport(ownerB.id, range);
      expect(ownerBResult.totalBusinessCount).toBe(1);
      expect(ownerBResult.currencyGroups).toHaveLength(1);
      expect(ownerBResult.currencyGroups[0].businesses.map((b) => b.businessId)).toEqual([bizB.id]);

      // Test 2: Currency segregation (OD-010) & exact parity with buildConsolidatedOwnerReport()
      expect(result.hasMultipleCurrencies).toBe(true);
      expect(result.multiCurrencyNotice).toBe(REPORT_NOTICES.OD_010_MULTI_CURRENCY);
      expect(result.currencyGroups.map((g) => g.currencyCode)).toEqual(['INR', 'USD']);

      const inrGroup = result.currencyGroups[0];
      expect(inrGroup.totals.businessCount).toBe(3);
      expect(inrGroup.totals.activeBusinessCount).toBe(2);
      expect(inrGroup.totals.archivedBusinessCount).toBe(1);
      // INR Income: Shop1 250k + Cafe2 120k + OldShop 80k = 450,000
      expect(inrGroup.totals.consolidatedIncomePaise).toBe(450_000);
      // INR Non-salary OpEx: Shop1 40k + Cafe2 30k + OldShop 15k = 85,000
      expect(inrGroup.totals.consolidatedNonSalaryOpExPaise).toBe(85_000);
      // INR Paid Salaries: Shop1 60k
      expect(inrGroup.totals.consolidatedPaidSalariesPaise).toBe(60_000);
      // INR Operating Surplus & Cash-Basis Net Profit: 450,000 - 85,000 - 60,000 = 305,000
      expect(inrGroup.totals.consolidatedOperatingSurplusPaise).toBe(305_000);
      expect(inrGroup.totals.consolidatedCashBasisNetProfitPaise).toBe(305_000);
      // INR Ending Cash Balance: Shop1 290k + Cafe2 (-30k) + OldShop (80k - 15k = 65k) = 325,000
      expect(inrGroup.totals.consolidatedEndingCashBalancePaise).toBe(325_000);
      // INR Payable Salaries: 40,000; Payroll Net Payable: 100,000; Open Advance Outstanding: 15,000
      expect(inrGroup.totals.consolidatedPayableSalariesPaise).toBe(40_000);
      expect(inrGroup.totals.consolidatedPayrollNetPayablePaise).toBe(100_000);
      expect(inrGroup.totals.consolidatedOpenAdvanceOutstandingPaise).toBe(15_000);

      const usdGroup = result.currencyGroups[1];
      expect(usdGroup.totals.businessCount).toBe(1);
      expect(usdGroup.totals.activeBusinessCount).toBe(1);
      expect(usdGroup.totals.archivedBusinessCount).toBe(0);
      expect(usdGroup.totals.consolidatedIncomePaise).toBe(200_000);
      expect(usdGroup.totals.consolidatedNonSalaryOpExPaise).toBe(50_000);
      expect(usdGroup.totals.consolidatedPaidSalariesPaise).toBe(0);
      expect(usdGroup.totals.consolidatedOperatingSurplusPaise).toBe(150_000);
      expect(usdGroup.totals.consolidatedCashBasisNetProfitPaise).toBe(150_000);
      expect(usdGroup.totals.consolidatedEndingCashBalancePaise).toBe(25_000);
      expect(usdGroup.totals.consolidatedPayableSalariesPaise).toBe(0);
      expect(usdGroup.totals.consolidatedPayrollNetPayablePaise).toBe(0);
      expect(usdGroup.totals.consolidatedOpenAdvanceOutstandingPaise).toBe(0);

      // Test 6: Financial reconciliation per business against SQLiteReportQueryRepository (SCR-22)
      const scopedPairs: { scope: TenantScope; id: string }[] = [
        { scope: shop1Scope, id: shop1.id },
        { scope: cafe2Scope, id: cafe2.id },
        { scope: oldShopScope, id: oldShop.id },
        { scope: usdScope, id: onlineUsd.id },
      ];
      const expectedInputs = await Promise.all(
        scopedPairs.map(async ({ scope }) => {
          const [inc, exp, cash, pay, adv] = await Promise.all([
            h.reportRepo.getIncomeReport(scope, range),
            h.reportRepo.getExpenseReport(scope, range),
            h.reportRepo.getCashFlowReport(scope, range),
            h.reportRepo.getSalaryPayrollReport(scope, range),
            h.reportRepo.getSalaryAdvanceReport(scope, range, { statusFilter: 'OPEN' }),
          ]);

          const row = result.currencyGroups
            .flatMap((g) => g.businesses)
            .find((b) => b.businessId === scope.businessId)!;

          expect(row.activeIncomePaise).toBe(inc.totalActiveIncomePaise);
          expect(row.nonSalaryExpensePaise).toBe(exp.nonSalaryExpensePaise);
          expect(row.paidSalaryExpensePaise).toBe(exp.paidSalaryExpensePaise);
          expect(row.operatingSurplusPaise).toBe(cash.finRec.operatingSurplusPaise);
          expect(row.cashBasisNetProfitPaise).toBe(cash.finRec.cashBasisNetProfitPaise);
          expect(row.endingCashBalancePaise).toBe(cash.closingCashBalancePaise);
          expect(row.payableSalariesPaise).toBe(cash.finRec.payableSalariesPaise);
          expect(row.payrollNetPayablePaise).toBe(pay.totalNetPayablePaise);
          expect(row.openAdvanceOutstandingPaise).toBe(adv.totalOutstandingPaise);

          return {
            ownerId: scope.ownerId,
            businessId: scope.businessId,
            businessName: inc.scope.businessName,
            businessStatus: inc.scope.businessStatus,
            currencyCode: inc.scope.currencyCode,
            activeIncomePaise: inc.totalActiveIncomePaise,
            nonSalaryExpensePaise: exp.nonSalaryExpensePaise,
            paidSalaryExpensePaise: exp.paidSalaryExpensePaise,
            endingCashBalancePaise: cash.closingCashBalancePaise,
            payableSalariesPaise: cash.finRec.payableSalariesPaise,
            payrollNetPayablePaise: pay.totalNetPayablePaise,
            openAdvanceOutstandingPaise: adv.totalOutstandingPaise,
          };
        })
      );

      expect(result).toEqual(
        buildConsolidatedOwnerReport({
          ownerId: ownerA.id,
          ownerName: 'Arjun Shetty',
          dateRange: range,
          businesses: expectedInputs,
        })
      );

      // Test 4: Selected-business subset (INR-only subset including Archived Old Shop + Cafe 2)
      const subsetResult = await h.consolidatedRepo.getConsolidatedOwnerReport(ownerA.id, range, {
        selectedBusinessIds: [cafe2.id, oldShop.id],
      });
      expect(subsetResult.totalBusinessCount).toBe(2);
      expect(subsetResult.activeBusinessCount).toBe(1);
      expect(subsetResult.archivedBusinessCount).toBe(1);
      expect(subsetResult.hasMultipleCurrencies).toBe(false);
      expect(subsetResult.multiCurrencyNotice).toBeNull();
      expect(subsetResult.currencyGroups).toHaveLength(1);
      expect(subsetResult.currencyGroups[0].currencyCode).toBe('INR');
      expect(subsetResult.currencyGroups[0].totals.consolidatedIncomePaise).toBe(200_000); // 120k + 80k
      expect(subsetResult.currencyGroups[0].totals.consolidatedNonSalaryOpExPaise).toBe(45_000); // 30k + 15k
      expect(subsetResult.currencyGroups[0].totals.consolidatedEndingCashBalancePaise).toBe(35_000); // -30k + 65k

      // Test 5: Foreign-owner selection rejection (both alone and mixed with valid IDs)
      await expect(
        h.consolidatedRepo.getConsolidatedOwnerReport(ownerA.id, range, {
          selectedBusinessIds: [bizB.id],
        })
      ).rejects.toThrow(TenantIsolationError);
      await expect(
        h.consolidatedRepo.getConsolidatedOwnerReport(ownerA.id, range, {
          selectedBusinessIds: [shop1.id, bizB.id],
        })
      ).rejects.toThrow(TenantIsolationError);
      await expect(
        h.consolidatedRepo.getConsolidatedOwnerReport(ownerA.id, range, {
          selectedBusinessIds: ['nonexistent-biz-id'],
        })
      ).rejects.toThrow(TenantIsolationError);

      // Test 9: Database & closed_periods untouched after all consolidated report queries
      const dbSnapshotAfter = await countRows();
      expect(dbSnapshotAfter).toEqual(dbSnapshotBefore);
    } finally {
      await h.teardown();
    }
  });

  test('handles empty owner workspace, explicit empty business subset, missing owner, and invalid/reversed date ranges', async () => {
    const h = await setupHarness();
    try {
      const emptyOwner = await h.ownerUseCases.createOwner({ displayName: 'Empty Owner' });
      const ownerWithBiz = await h.ownerUseCases.createOwner({ displayName: 'Populated Owner' });
      await h.businessUseCases.createBusiness({
        name: 'Single Branch',
        businessType: 'Services',
        currencyCode: 'INR',
      });

      const range = customRange('2026-06-01', '2026-06-30');

      // Test 7a: Owner with 0 businesses
      const zeroBizResult = await h.consolidatedRepo.getConsolidatedOwnerReport(emptyOwner.id, range);
      expect(zeroBizResult).toEqual(
        buildConsolidatedOwnerReport({
          ownerId: emptyOwner.id,
          ownerName: 'Empty Owner',
          dateRange: range,
          businesses: [],
        })
      );
      expect(zeroBizResult.totalBusinessCount).toBe(0);
      expect(zeroBizResult.activeBusinessCount).toBe(0);
      expect(zeroBizResult.archivedBusinessCount).toBe(0);
      expect(zeroBizResult.hasMultipleCurrencies).toBe(false);
      expect(zeroBizResult.multiCurrencyNotice).toBeNull();
      expect(zeroBizResult.currencyGroups).toEqual([]);

      // Test 7b: Explicitly empty selectedBusinessIds
      const emptySelectionResult = await h.consolidatedRepo.getConsolidatedOwnerReport(
        ownerWithBiz.id,
        range,
        { selectedBusinessIds: [] }
      );
      expect(emptySelectionResult.totalBusinessCount).toBe(0);
      expect(emptySelectionResult.currencyGroups).toEqual([]);

      // Nonexistent owner / empty ownerId rejection
      await expect(
        h.consolidatedRepo.getConsolidatedOwnerReport('unknown-owner-id', range)
      ).rejects.toThrow(TenantIsolationError);
      await expect(h.consolidatedRepo.getConsolidatedOwnerReport('   ', range)).rejects.toThrow(
        ValidationError
      );

      // Test 8: Invalid and reversed date ranges
      const inverted = customRange('2026-06-30', '2026-06-01');
      await expect(
        h.consolidatedRepo.getConsolidatedOwnerReport(ownerWithBiz.id, inverted)
      ).rejects.toThrow(ValidationError);

      await expect(
        h.consolidatedRepo.getConsolidatedOwnerReport(ownerWithBiz.id, {
          preset: 'CUSTOM',
          startDate: '2026-02-30' as unknown as BusinessDate,
          endDate: parseBusinessDate('2026-03-01'),
        })
      ).rejects.toThrow(ValidationError);
    } finally {
      await h.teardown();
    }
  });
});
