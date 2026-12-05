import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type { AppContainer } from '@app/container';
import { parseBusinessDate, type BusinessDate } from '@core/domain/BusinessDate';
import { TenantIsolationError, ValidationError } from '@core/errors/AppError';
import { useSessionStore } from '@core/session/SessionStore';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS } from '@database/migrations';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import type { SqlBindValue } from '@database/types';
import { SQLiteAdvanceRepository } from '@features/advances/repositories/AdvanceRepository';
import { AdvanceUseCases } from '@features/advances/use-cases/AdvanceUseCases';
import { SQLiteAttendanceRepository } from '@features/attendance/repositories/AttendanceRepository';
import { AttendanceUseCases } from '@features/attendance/use-cases/AttendanceUseCases';
import { SQLiteCategoryRepository } from '@features/business/repositories/CategoryRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { SQLiteCashRepository } from '@features/cash/repositories/CashRepository';
import { CashUseCases } from '@features/cash/use-cases/CashUseCases';
import { computeDashboardSnapshot } from '@features/dashboard/domain/dashboardPolicy';
import { SQLiteDashboardSummaryQueryRepository } from '@features/dashboard/repositories/DashboardSummaryQueryRepository';
import { GetDashboardSnapshotUseCase } from '@features/dashboard/use-cases/GetDashboardSnapshotUseCase';
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import { SQLiteClosedPeriodRepository } from '@features/expenses/repositories/ClosedPeriodRepository';
import { SQLiteExpenseRepository } from '@features/expenses/repositories/ExpenseRepository';
import { ExpenseUseCases } from '@features/expenses/use-cases/ExpenseUseCases';
import { SQLiteIncomeRepository } from '@features/income/repositories/IncomeRepository';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { IncomeUseCases } from '@features/income/use-cases/IncomeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { SQLitePayrollRepository } from '@features/payroll/repositories/PayrollRepository';
import { PayrollUseCases } from '@features/payroll/use-cases/PayrollUseCases';
import { SQLiteSalaryStructureRepository } from '@features/salary/repositories/SalaryStructureRepository';
import { SalaryUseCases } from '@features/salary/use-cases/SalaryUseCases';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_dashboard_test_'));
  const conn = new NodeSQLiteConnection(':memory:');
  await conn.execAsync('PRAGMA foreign_keys = ON;');
  const txManager = new TransactionManager(conn);
  await new MigrationRunner(conn, txManager, APP_MIGRATIONS).runPendingMigrations();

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
  const dashboardRepo = new SQLiteDashboardSummaryQueryRepository(conn);
  const getDashboardSnapshotUseCase = new GetDashboardSnapshotUseCase(dashboardRepo);

  void closedPeriodRepo;

  const ownerUseCases = new OwnerUseCases(ownerRepo, businessRepo, undefined, random16);
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);
  const attendanceUseCases = new AttendanceUseCases(attendanceRepo, random16);
  const salaryUseCases = new SalaryUseCases(salaryRepo, random16);
  const incomeUseCases = new IncomeUseCases(incomeRepo, categoryRepo, attachmentStorage, random16);
  const expenseUseCases = new ExpenseUseCases(expenseRepo, categoryRepo, attachmentStorage, random16);
  const cashUseCases = new CashUseCases(cashRepo, random16);
  const advanceUseCases = new AdvanceUseCases(advanceRepo, random16);
  const payrollUseCases = new PayrollUseCases(payrollRepo, random16);

  useSessionStore.getState().resetSessionState();

  return {
    tmpDir,
    conn,
    txManager,
    dashboardRepo,
    getDashboardSnapshotUseCase,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    attendanceUseCases,
    salaryUseCases,
    incomeUseCases,
    expenseUseCases,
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

describe('W4-F2 F2-T02 — DashboardSummaryQueryRepository SQLite Integration Tests', () => {
  test('computes complete AC-DASH-001 parity snapshot across attendance, channels, FIN-REC-001, payable salaries, advances, and recent activity', async () => {
    const h = await setupHarness();
    try {
      const refToday = parseBusinessDate('2026-06-15');
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Ezhil Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Ruvilo Bakery',
        businessType: 'Food',
        currencyCode: 'INR',
      });
      const scope = { ownerId: owner.id, businessId: biz.id };

      const incomeCats = await h.incomeUseCases.listIncomeCategories();
      const expenseCats = await h.expenseUseCases.listExpenseCategories();
      const salesCatId = incomeCats[0].id;
      const rentCatId = expenseCats.find((c) => c.systemCode !== 'SALARY_PAYMENTS')!.id;

      // 6 active employees + 1 inactive employee
      const emp1 = await h.employeeUseCases.createEmployee({
        fullName: 'Asha',
        employeeCode: 'EMP01',
        joiningDate: '2026-05-01',
      });
      const emp2 = await h.employeeUseCases.createEmployee({
        fullName: 'Bala',
        employeeCode: 'EMP02',
        joiningDate: '2026-05-01',
      });
      const emp3 = await h.employeeUseCases.createEmployee({
        fullName: 'Chitra',
        employeeCode: 'EMP03',
        joiningDate: '2026-05-01',
      });
      const emp4 = await h.employeeUseCases.createEmployee({
        fullName: 'Deepak',
        employeeCode: 'EMP04',
        joiningDate: '2026-05-01',
      });
      const emp5 = await h.employeeUseCases.createEmployee({
        fullName: 'Esha',
        employeeCode: 'EMP05',
        joiningDate: '2026-05-01',
      });
      await h.employeeUseCases.createEmployee({
        fullName: 'Farhan Unmarked',
        employeeCode: 'EMP06',
        joiningDate: '2026-05-01',
      });
      const empInactive = await h.employeeUseCases.createEmployee({
        fullName: 'Inactive Gopi',
        employeeCode: 'EMP07',
        joiningDate: '2026-05-01',
      });
      await h.employeeUseCases.deactivateEmployee(empInactive.id, '2026-05-25');

      // Configure daily salary for emp1 (₹500/day = 50,000 paise)
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: emp1.id,
        salaryType: 'DAILY',
        baseAmountPaise: 50_000,
        effectiveFromDate: '2026-06-01',
      });

      // Mark 2 worked days in early-June payroll period [2026-06-01..2026-06-05] for emp1 -> ₹1,000 net payable
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp1.id,
        attendanceDate: '2026-06-01',
        status: 'PRESENT',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp1.id,
        attendanceDate: '2026-06-02',
        status: 'PRESENT',
      });

      const draftPeriod = await h.payrollUseCases.createPayrollDraft({
        periodLabel: 'June Early Cycle',
        periodStartDate: '2026-06-01',
        periodEndDate: '2026-06-05',
      });
      const finalizedPeriod = await h.payrollUseCases.finalizePayrollPeriod(draftPeriod.period.id);
      const emp1PayrollItem = finalizedPeriod.items.find((entry) => entry.item.employeeId === emp1.id)!;
      expect(emp1PayrollItem.item.netPayablePaise).toBe(100_000);

      // Verify payableSalaries before payout
      const prePayoutSnapshot = await h.dashboardRepo.getDashboardSnapshot(scope, {
        referenceToday: refToday,
      });
      expect(prePayoutSnapshot.todaySummary.finRec.payableSalariesPaise).toBe(100_000);
      expect(prePayoutSnapshot.monthSummary.finRec.payableSalariesPaise).toBe(100_000);
      expect(prePayoutSnapshot.monthSummary.finRec.paidSalaryExpensePaise).toBe(0);

      // Opening Cash Balance on 2026-06-01 (₹1,000) + Prior-month (May) Bank income (₹500) & Cash expense (₹100)
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 100_000,
        adjustmentDate: '2026-06-01',
        notes: 'Initial drawer float',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: salesCatId,
        transactionDate: '2026-05-20',
        amountPaise: 50_000,
        paymentMethod: 'BANK',
        description: 'Prior month bank sale',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: rentCatId,
        transactionDate: '2026-05-22',
        amountPaise: 10_000,
        paymentMethod: 'CASH',
        vendorName: 'May Vendor',
      });

      // June earlier-month income (2026-06-10)
      await h.incomeUseCases.recordIncome({
        categoryId: salesCatId,
        transactionDate: '2026-06-10',
        amountPaise: 200_000,
        paymentMethod: 'CASH',
        description: 'Counter cash sales',
      });

      // Today (2026-06-15) income (CARD), expenses (BANK + CASH), cash deposit, and installment salary payouts (UPI + CASH)
      await h.incomeUseCases.recordIncome({
        categoryId: salesCatId,
        transactionDate: refToday,
        amountPaise: 80_000,
        paymentMethod: 'CARD',
        description: 'POS card sales',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: rentCatId,
        transactionDate: refToday,
        amountPaise: 30_000,
        paymentMethod: 'BANK',
        vendorName: 'Electricity Board',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: rentCatId,
        transactionDate: refToday,
        amountPaise: 15_000,
        paymentMethod: 'CASH',
        vendorName: 'Packaging Supply',
      });
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 50_000,
        adjustmentDate: refToday,
        notes: 'Mid-day float top-up',
      });

      // Two salary installments totaling ₹750 (leaving ₹250 payable)
      await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: emp1PayrollItem.item.id,
        paymentDate: refToday,
        paymentMethod: 'UPI',
        amountPaise: 45_000,
        notes: 'Installment 1 via UPI',
      });
      await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: emp1PayrollItem.item.id,
        paymentDate: refToday,
        paymentMethod: 'CASH',
        amountPaise: 30_000,
        notes: 'Installment 2 via Cash',
      });

      // Salary advances:
      // 1) ₹250 UPI open
      // 2) ₹200 CASH with ₹50 BANK manual repayment -> ₹150 open
      // 3) ₹100 CASH fully repaid manually -> excluded from openAdvances count
      await h.advanceUseCases.issueAdvance({
        employeeId: emp2.id,
        issueDate: '2026-06-12',
        paymentMethod: 'UPI',
        advanceAmountPaise: 25_000,
        notes: 'Travel advance',
      });
      const adv2 = await h.advanceUseCases.issueAdvance({
        employeeId: emp3.id,
        issueDate: refToday,
        paymentMethod: 'CASH',
        advanceAmountPaise: 20_000,
        notes: 'Medical advance',
      });
      await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: adv2.detail.id,
        repaymentDate: refToday,
        paymentMethod: 'BANK',
        amountPaise: 5_000,
        notes: 'Partial bank return',
      });
      const adv3 = await h.advanceUseCases.issueAdvance({
        employeeId: emp4.id,
        issueDate: '2026-06-08',
        paymentMethod: 'CASH',
        advanceAmountPaise: 10_000,
        notes: 'Short advance',
      });
      await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: adv3.detail.id,
        repaymentDate: '2026-06-09',
        paymentMethod: 'CASH',
        amountPaise: 10_000,
        notes: 'Full cash return',
      });

      // Future-dated transaction (> referenceToday) must NOT leak into referenceToday snapshot
      await h.incomeUseCases.recordIncome({
        categoryId: salesCatId,
        transactionDate: '2026-06-20',
        amountPaise: 99_900,
        paymentMethod: 'UPI',
        description: 'Future sale',
      });

      // Mark today's (2026-06-15) attendance: 1 P, 1 A, 1 H, 1 Paid Leave, 1 Hol, 1 Unmarked (total 6 active)
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp1.id,
        attendanceDate: refToday,
        status: 'PRESENT',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp2.id,
        attendanceDate: refToday,
        status: 'ABSENT',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp3.id,
        attendanceDate: refToday,
        status: 'HALF_DAY',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp4.id,
        attendanceDate: refToday,
        status: 'LEAVE',
        isPaid: true,
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp5.id,
        attendanceDate: refToday,
        status: 'HOLIDAY',
      });

      const snapshot = await h.dashboardRepo.getDashboardSnapshot(scope, {
        referenceToday: refToday,
      });

      // Compare directly against CashRepository & IncomeRepository authoritative queries
      const expectedTodayCash = await h.cashUseCases.getCashAndChannelSummary({
        asOfDate: refToday,
        startDate: refToday,
        endDate: refToday,
      });
      const expectedMonthCash = await h.cashUseCases.getCashAndChannelSummary({
        asOfDate: refToday,
        startDate: parseBusinessDate('2026-06-01'),
        endDate: refToday,
      });
      const expectedMonthFinRec = await h.incomeUseCases.getFinRecSummary({
        asOfDate: refToday,
        startDate: parseBusinessDate('2026-06-01'),
        endDate: refToday,
      });

      expect(snapshot.isArchivedBusiness).toBe(false);
      expect(snapshot.hasEmptyBusinessData).toBe(false);
      expect(snapshot.referenceToday).toBe('2026-06-15');
      expect(snapshot.monthStartDate).toBe('2026-06-01');

      // Attendance breakdown
      expect(snapshot.attendance).toEqual({
        referenceDate: '2026-06-15',
        activeEmployeeCount: 6,
        markedCount: 5,
        unmarkedCount: 1,
        presentCount: 1,
        absentCount: 1,
        halfDayCount: 1,
        leaveCount: 1,
        paidLeaveCount: 1,
        unpaidLeaveCount: 0,
        holidayCount: 1,
      });

      // Exact AC-DASH-001 financial parity with Money (CashRepository) & FIN-REC-001
      expect(snapshot.todaySummary).toEqual(expectedTodayCash);
      expect(snapshot.monthSummary).toEqual(expectedMonthCash);
      expect(snapshot.monthSummary.finRec).toEqual({
        totalActiveIncomePaise: expectedMonthFinRec.totalActiveIncomePaise,
        nonSalaryExpensePaise: expectedMonthFinRec.nonSalaryExpensePaise,
        paidSalaryExpensePaise: expectedMonthFinRec.paidSalaryExpensePaise,
        operatingSurplusPaise: expectedMonthFinRec.operatingSurplusPaise,
        cashBasisNetProfitPaise: expectedMonthFinRec.cashBasisNetProfitPaise,
        payableSalariesPaise: expectedMonthFinRec.payableSalariesPaise,
      });

      // Physical CASH drawer math check:
      // 100,000 (opening) - 10,000 (May exp) + 200,000 (June inc) - 15,000 (today exp) + 50,000 (deposit)
      // - 30,000 (sal cash) - 20,000 (adv2 cash) - 10,000 (adv3 cash) + 10,000 (adv3 repay cash) = 275,000
      expect(snapshot.todaySummary.physicalCashBalancePaise).toBe(275_000);
      expect(snapshot.todaySummary.finRec.payableSalariesPaise).toBe(25_000);
      expect(snapshot.monthSummary.finRec.totalActiveIncomePaise).toBe(280_000);
      expect(snapshot.monthSummary.finRec.nonSalaryExpensePaise).toBe(45_000);
      expect(snapshot.monthSummary.finRec.paidSalaryExpensePaise).toBe(75_000);
      expect(snapshot.monthSummary.finRec.operatingSurplusPaise).toBe(160_000);
      expect(snapshot.monthSummary.finRec.cashBasisNetProfitPaise).toBe(160_000);

      // Open advances summary (25,000 + 15,000)
      expect(snapshot.openAdvances).toEqual({
        openAdvanceCount: 2,
        totalOutstandingPaise: 40_000,
      });

      // Default recent activity feed capped at 10, sorted newest-first, future excluded
      expect(snapshot.recentActivities.length).toBe(10);
      expect(snapshot.recentActivities.every((item) => item.transactionDate <= '2026-06-15')).toBe(
        true
      );

      // Custom recentLimit=20 surfaces all 6 activity types cleanly
      const expanded = await h.dashboardRepo.getDashboardSnapshot(scope, {
        referenceToday: refToday,
        recentLimit: 20,
      });
      const typesSeen = new Set(expanded.recentActivities.map((a) => a.activityType));
      expect(typesSeen).toEqual(
        new Set([
          'INCOME',
          'EXPENSE',
          'SALARY_PAYMENT',
          'CASH_ADJUSTMENT',
          'SALARY_ADVANCE',
          'ADVANCE_REPAYMENT',
        ])
      );

      // Invalid recentLimit validation
      await expect(
        h.dashboardRepo.getDashboardSnapshot(scope, { referenceToday: refToday, recentLimit: 0 })
      ).rejects.toThrow(ValidationError);
      await expect(
        h.dashboardRepo.getDashboardSnapshot(scope, { referenceToday: refToday, recentLimit: 51 })
      ).rejects.toThrow(ValidationError);
    } finally {
      await h.teardown();
    }
  });

  test('enforces strict (owner_id, business_id) tenant isolation and rejects cross-owner / unknown scope', async () => {
    const h = await setupHarness();
    try {
      const refToday = parseBusinessDate('2026-06-15');
      const ownerA = await h.ownerUseCases.createOwner({ displayName: 'Owner A' });
      const bizA1 = await h.businessUseCases.createBusiness({
        name: 'A1 Hardware',
        businessType: 'Retail',
      });
      const incCatsA1 = await h.incomeUseCases.listIncomeCategories();
      await h.incomeUseCases.recordIncome({
        categoryId: incCatsA1[0].id,
        transactionDate: refToday,
        amountPaise: 120_000,
        paymentMethod: 'CASH',
      });

      const bizA2 = await h.businessUseCases.createBusiness({
        name: 'A2 Pharmacy',
        businessType: 'Medical',
      });
      const incCatsA2 = await h.incomeUseCases.listIncomeCategories();
      await h.incomeUseCases.recordIncome({
        categoryId: incCatsA2[0].id,
        transactionDate: refToday,
        amountPaise: 350_000,
        paymentMethod: 'UPI',
      });

      const ownerB = await h.ownerUseCases.createOwner({ displayName: 'Owner B' });
      const bizB1 = await h.businessUseCases.createBusiness({
        name: 'B1 Cafe',
        businessType: 'Food',
      });
      await h.employeeUseCases.createEmployee({
        fullName: 'Barista B1',
        employeeCode: 'B01',
        joiningDate: '2026-06-01',
      });

      const snapA1 = await h.dashboardRepo.getDashboardSnapshot(
        { ownerId: ownerA.id, businessId: bizA1.id },
        { referenceToday: refToday }
      );
      expect(snapA1.monthSummary.finRec.totalActiveIncomePaise).toBe(120_000);
      expect(snapA1.monthSummary.channelClosingNetPaise.upiPaise).toBe(0);
      expect(snapA1.attendance.activeEmployeeCount).toBe(0);

      const snapA2 = await h.dashboardRepo.getDashboardSnapshot(
        { ownerId: ownerA.id, businessId: bizA2.id },
        { referenceToday: refToday }
      );
      expect(snapA2.monthSummary.finRec.totalActiveIncomePaise).toBe(350_000);
      expect(snapA2.monthSummary.physicalCashBalancePaise).toBe(0);

      await expect(
        h.dashboardRepo.getDashboardSnapshot(
          { ownerId: ownerA.id, businessId: bizB1.id },
          { referenceToday: refToday }
        )
      ).rejects.toThrow(TenantIsolationError);

      await expect(
        h.dashboardRepo.getDashboardSnapshot(
          { ownerId: ownerB.id, businessId: bizA1.id },
          { referenceToday: refToday }
        )
      ).rejects.toThrow(TenantIsolationError);

      await expect(
        h.dashboardRepo.getDashboardSnapshot({ ownerId: '', businessId: bizA1.id })
      ).rejects.toThrow(TenantIsolationError);
    } finally {
      await h.teardown();
    }
  });

  test('returns clean zeroed fallback (hasEmptyBusinessData = true) for a brand-new empty business and supports ARCHIVED read-only inspection (OD-001)', async () => {
    const h = await setupHarness();
    try {
      const refToday = parseBusinessDate('2026-06-15');
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Archive Owner' });
      const emptyBiz = await h.businessUseCases.createBusiness({
        name: 'Empty Venture',
        businessType: 'Services',
      });

      const emptySnapshot = await h.dashboardRepo.getDashboardSnapshot(
        { ownerId: owner.id, businessId: emptyBiz.id },
        { referenceToday: refToday }
      );
      expect(emptySnapshot.hasEmptyBusinessData).toBe(true);
      expect(emptySnapshot.isArchivedBusiness).toBe(false);
      expect(emptySnapshot.attendance.activeEmployeeCount).toBe(0);
      expect(emptySnapshot.todaySummary.physicalCashBalancePaise).toBe(0);
      expect(emptySnapshot.monthSummary.finRec.totalActiveIncomePaise).toBe(0);
      expect(emptySnapshot.openAdvances).toEqual({
        openAdvanceCount: 0,
        totalOutstandingPaise: 0,
      });
      expect(emptySnapshot.recentActivities).toEqual([]);

      // Seed active biz, then archive it -> historical metrics remain readable with isArchivedBusiness = true
      const cats = await h.incomeUseCases.listIncomeCategories();
      await h.incomeUseCases.recordIncome({
        categoryId: cats[0].id,
        transactionDate: refToday,
        amountPaise: 75_000,
        paymentMethod: 'CASH',
      });
      await h.businessUseCases.archiveBusiness(emptyBiz.id);

      const archivedSnapshot = await h.dashboardRepo.getDashboardSnapshot(
        { ownerId: owner.id, businessId: emptyBiz.id },
        { referenceToday: refToday }
      );
      expect(archivedSnapshot.isArchivedBusiness).toBe(true);
      expect(archivedSnapshot.hasEmptyBusinessData).toBe(false);
      expect(archivedSnapshot.todaySummary.physicalCashBalancePaise).toBe(75_000);
      expect(archivedSnapshot.monthSummary.finRec.totalActiveIncomePaise).toBe(75_000);
    } finally {
      await h.teardown();
    }
  });

  test('excludes REVERSED, DELETED, and CANCELLED transactions, advances, repayments, cash adjustments, and payroll records', async () => {
    const h = await setupHarness();
    try {
      const refToday = parseBusinessDate('2026-06-15');
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Reversal Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Audit Clean Biz',
        businessType: 'Retail',
      });
      const scope = { ownerId: owner.id, businessId: biz.id };

      const incCats = await h.incomeUseCases.listIncomeCategories();
      const expCats = await h.expenseUseCases.listExpenseCategories();
      const incCatId = incCats[0].id;
      const expCatId = expCats.find((c) => c.systemCode !== 'SALARY_PAYMENTS')!.id;

      const emp = await h.employeeUseCases.createEmployee({
        fullName: 'Ramesh',
        employeeCode: 'EMP01',
        joiningDate: '2026-06-01',
      });
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: emp.id,
        salaryType: 'DAILY',
        baseAmountPaise: 60_000,
        effectiveFromDate: '2026-06-01',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-06-01',
        status: 'PRESENT',
      });
      const draft = await h.payrollUseCases.createPayrollDraft({
        periodStartDate: '2026-06-01',
        periodEndDate: '2026-06-05',
      });
      const fin = await h.payrollUseCases.finalizePayrollPeriod(draft.period.id);
      const item = fin.items[0].item;

      // Record & reverse a salary payout, then reverse the whole payroll period
      const paidPeriod = await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: item.id,
        paymentDate: refToday,
        paymentMethod: 'BANK',
        amountPaise: 25_000,
      });
      const salPayId = paidPeriod.items[0].payments[0].id;
      await h.payrollUseCases.reverseSalaryPayment(salPayId, 'Wrong bank account');
      await h.payrollUseCases.reversePayrollItem(item.id, 'Recalculating cycle');

      // Record & reverse/delete income, expense, cash adjustment, advance, manual repayment
      const inc1 = await h.incomeUseCases.recordIncome({
        categoryId: incCatId,
        transactionDate: refToday,
        amountPaise: 40_000,
        paymentMethod: 'CASH',
      });
      await h.incomeUseCases.reverseIncome(inc1.detail.id, 'Duplicate receipt');

      const inc2 = await h.incomeUseCases.recordIncome({
        categoryId: incCatId,
        transactionDate: refToday,
        amountPaise: 10_000,
        paymentMethod: 'UPI',
      });
      await h.incomeUseCases.deleteIncome(inc2.detail.id);

      const exp1 = await h.expenseUseCases.recordExpense({
        categoryId: expCatId,
        transactionDate: refToday,
        amountPaise: 20_000,
        paymentMethod: 'CASH',
      });
      await h.expenseUseCases.reverseExpense(exp1.detail.id, 'Cancelled purchase');

      const exp2 = await h.expenseUseCases.recordExpense({
        categoryId: expCatId,
        transactionDate: refToday,
        amountPaise: 5_000,
        paymentMethod: 'CARD',
      });
      await h.expenseUseCases.deleteExpense(exp2.detail.id);

      const adj = await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 50_000,
        adjustmentDate: refToday,
      });
      await h.cashUseCases.reverseCashAdjustment(adj.id, { reason: 'Misentered float' });

      const advCancel = await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        issueDate: refToday,
        paymentMethod: 'CASH',
        advanceAmountPaise: 15_000,
      });
      await h.advanceUseCases.cancelAdvance(advCancel.detail.id, 'Employee withdrew request');

      const advRepayRev = await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        issueDate: refToday,
        paymentMethod: 'CASH',
        advanceAmountPaise: 12_000,
        notes: 'Valid advance',
      });
      const advWithRep = await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: advRepayRev.detail.id,
        repaymentDate: refToday,
        paymentMethod: 'CASH',
        amountPaise: 4_000,
      });
      await h.advanceUseCases.reverseManualRepayment(
        advWithRep.repayments[0].id,
        'Bounced check entry'
      );

      // Mark attendance present today so activeEmployeeCount=1, markedCount=1
      const snap = await h.dashboardRepo.getDashboardSnapshot(scope, { referenceToday: refToday });
      expect(snap.todaySummary.physicalCashBalancePaise).toBe(-12_000);
      expect(snap.todaySummary.channelClosingNetPaise).toEqual({
        cashPaise: -12_000,
        upiPaise: 0,
        bankPaise: 0,
        cardPaise: 0,
      });
      expect(snap.todaySummary.hasNegativeCashBalance).toBe(true);
      expect(snap.monthSummary.finRec).toEqual({
        totalActiveIncomePaise: 0,
        nonSalaryExpensePaise: 0,
        paidSalaryExpensePaise: 0,
        operatingSurplusPaise: 0,
        cashBasisNetProfitPaise: 0,
        payableSalariesPaise: 0,
      });
      expect(snap.openAdvances).toEqual({
        openAdvanceCount: 1,
        totalOutstandingPaise: 12_000,
      });
      expect(snap.recentActivities).toHaveLength(1);
      expect(snap.recentActivities[0].activityType).toBe('SALARY_ADVANCE');
      expect(snap.recentActivities[0].id).toBe(advRepayRev.detail.id);
    } finally {
      await h.teardown();
    }
  });

  test('executes within NFR-PERF-001 (< 300 ms) using bounded query count (11 queries) on representative high-volume dataset', async () => {
    const h = await setupHarness();
    try {
      const refToday: BusinessDate = parseBusinessDate('2026-06-15');
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Perf Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'High Volume Supermarket',
        businessType: 'Retail',
      });
      const scope = { ownerId: owner.id, businessId: biz.id };

      const incCats = await h.incomeUseCases.listIncomeCategories();
      const expCats = await h.expenseUseCases.listExpenseCategories();
      const incCatId = incCats[0].id;
      const expCatId = expCats.find((c) => c.systemCode !== 'SALARY_PAYMENTS')!.id;

      // Seed 200 employees, 200 today attendance rows, and 1,200 transactions directly inside a single SQLite tx
      const nowIso = '2026-06-15T10:00:00.000Z';
      const statuses = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY'] as const;
      const methods = ['CASH', 'UPI', 'BANK', 'CARD'] as const;

      await h.txManager.runInTransaction(async () => {
        for (let i = 1; i <= 200; i += 1) {
          const empId = `emp-${i}`;
          await h.conn.runAsync(
            `INSERT INTO employees (
              id, business_id, owner_id, employee_code, full_name, joining_date, status, created_at_utc, updated_at_utc
            ) VALUES (?, ?, ?, ?, ?, '2026-01-01', 'ACTIVE', ?, ?);`,
            [empId, biz.id, owner.id, `EMP${String(i).padStart(4, '0')}`, `Staff Member ${i}`, nowIso, nowIso]
          );
          const attStatus = statuses[i % statuses.length];
          await h.conn.runAsync(
            `INSERT INTO attendance (
              id, business_id, employee_id, attendance_date, status, is_paid, overtime_minutes, created_at_utc, updated_at_utc
            ) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?);`,
            [`att-${i}`, biz.id, empId, refToday, attStatus, nowIso, nowIso]
          );
        }

        // 600 income + 600 expense rows across prior months & current month + matching payment_records
        for (let j = 1; j <= 600; j += 1) {
          const day = String(((j - 1) % 15) + 1).padStart(2, '0');
          const txDate = j % 5 === 0 ? refToday : `2026-06-${day}`;
          const method = methods[j % methods.length];
          const incId = `inc-${j}`;
          await h.conn.runAsync(
            `INSERT INTO income_transactions (
              id, business_id, owner_id, category_id, transaction_date, amount_paise, payment_method, status, created_at_utc, updated_at_utc
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?);`,
            [incId, biz.id, owner.id, incCatId, txDate, 10_000, method, nowIso, nowIso]
          );
          await h.conn.runAsync(
            `INSERT INTO payment_records (
              id, business_id, owner_id, source_type, source_id, direction, payment_method, amount_paise, transaction_date, status, created_at_utc
            ) VALUES (?, ?, ?, 'INCOME', ?, 'INFLOW', ?, ?, ?, 'POSTED', ?);`,
            [`pr-inc-${j}`, biz.id, owner.id, incId, method, 10_000, txDate, nowIso]
          );

          const expId = `exp-${j}`;
          await h.conn.runAsync(
            `INSERT INTO expense_transactions (
              id, business_id, owner_id, category_id, salary_payment_id, transaction_date, amount_paise, payment_method, vendor_name, status, created_at_utc, updated_at_utc
            ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'Bulk Vendor', 'ACTIVE', ?, ?);`,
            [expId, biz.id, owner.id, expCatId, txDate, 4_000, method, nowIso, nowIso]
          );
          await h.conn.runAsync(
            `INSERT INTO payment_records (
              id, business_id, owner_id, source_type, source_id, direction, payment_method, amount_paise, transaction_date, status, created_at_utc
            ) VALUES (?, ?, ?, 'EXPENSE', ?, 'OUTFLOW', ?, ?, ?, 'POSTED', ?);`,
            [`pr-exp-${j}`, biz.id, owner.id, expId, method, 4_000, txDate, nowIso]
          );
        }
      });

      // Verify bounded SQL query count (exactly 11 queries: 1 business check + 10 parallel aggregations)
      const origGetFirst = h.conn.getFirstAsync.bind(h.conn);
      const origGetAll = h.conn.getAllAsync.bind(h.conn);
      let queryCount = 0;
      h.conn.getFirstAsync = async <T>(sql: string, params?: readonly SqlBindValue[]) => {
        queryCount += 1;
        return origGetFirst<T>(sql, params);
      };
      h.conn.getAllAsync = async <T>(sql: string, params?: readonly SqlBindValue[]) => {
        queryCount += 1;
        return origGetAll<T>(sql, params);
      };

      const timingsMs: number[] = [];
      let lastSnapshot = null as Awaited<
        ReturnType<typeof h.dashboardRepo.getDashboardSnapshot>
      > | null;

      for (let run = 0; run < 3; run += 1) {
        queryCount = 0;
        const start = performance.now();
        lastSnapshot = await h.dashboardRepo.getDashboardSnapshot(scope, {
          referenceToday: refToday,
        });
        const elapsed = performance.now() - start;
        timingsMs.push(Number(elapsed.toFixed(2)));
        expect(queryCount).toBe(11);
      }

      expect(lastSnapshot).not.toBeNull();
      expect(lastSnapshot!.attendance.activeEmployeeCount).toBe(200);
      expect(lastSnapshot!.attendance.markedCount).toBe(200);
      expect(lastSnapshot!.monthSummary.finRec.totalActiveIncomePaise).toBe(6_000_000);
      expect(lastSnapshot!.monthSummary.finRec.nonSalaryExpensePaise).toBe(2_400_000);
      expect(Math.max(...timingsMs)).toBeLessThan(300);

      console.info(
        `[F2-T02 NFR-PERF-001] 200 employees + 1,200 transactions query timings (ms): ${timingsMs.join(', ')} (queries=11)`
      );
    } finally {
      await h.teardown();
    }
  });
});

describe('W4-F2 F2-T03 — GetDashboardSnapshotUseCase & SessionGuard Integration Tests', () => {
  test('fails closed with TenantIsolationError when session is missing, invalid, partial, or cleared without querying SQLite', async () => {
    const h = await setupHarness();
    try {
      const origGetFirst = h.conn.getFirstAsync.bind(h.conn);
      let sqlReadCount = 0;
      h.conn.getFirstAsync = async <T>(sql: string, params?: readonly SqlBindValue[]) => {
        sqlReadCount += 1;
        return origGetFirst<T>(sql, params);
      };

      // 1. Completely missing session (fresh reset)
      useSessionStore.getState().resetSessionState();
      sqlReadCount = 0;
      await expect(h.getDashboardSnapshotUseCase.execute()).rejects.toThrow(TenantIsolationError);
      expect(sqlReadCount).toBe(0);

      // 2. Owner-only partial session (no activeBusinessId)
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Session Owner' });
      expect(useSessionStore.getState().activeOwnerId).toBe(owner.id);
      expect(useSessionStore.getState().activeBusinessId).toBeNull();
      sqlReadCount = 0;
      await expect(h.getDashboardSnapshotUseCase.execute()).rejects.toThrow(TenantIsolationError);
      expect(sqlReadCount).toBe(0);

      // 3. Invalid whitespace-only ownerId / businessId in session
      useSessionStore.getState().setActiveOwner('   ', 'Blank Owner');
      useSessionStore.getState().setActiveBusiness('   ', 'Blank Biz', 'INR');
      sqlReadCount = 0;
      await expect(h.getDashboardSnapshotUseCase.execute()).rejects.toThrow(TenantIsolationError);
      expect(sqlReadCount).toBe(0);

      // 4. Switching active owner clears activeBusinessId -> subsequent access fails closed
      await h.ownerUseCases.createOwner({ displayName: 'Second Owner' });
      useSessionStore.getState().setActiveOwner(owner.id, owner.displayName);
      await h.businessUseCases.createBusiness({ name: 'Store 1', businessType: 'Retail' });
      await expect(
        h.getDashboardSnapshotUseCase.execute({ referenceToday: parseBusinessDate('2026-06-15') })
      ).resolves.toBeDefined();

      const owner2 = await h.ownerUseCases.createOwner({ displayName: 'Third Owner' });
      expect(useSessionStore.getState().activeOwnerId).toBe(owner2.id);
      expect(useSessionStore.getState().activeBusinessId).toBeNull();
      sqlReadCount = 0;
      await expect(h.getDashboardSnapshotUseCase.execute()).rejects.toThrow(TenantIsolationError);
      expect(sqlReadCount).toBe(0);

      // 5. Explicit session reset (expired/logged-out state) fails closed
      useSessionStore.getState().resetSessionState();
      sqlReadCount = 0;
      await expect(h.getDashboardSnapshotUseCase.execute()).rejects.toThrow(TenantIsolationError);
      expect(sqlReadCount).toBe(0);
    } finally {
      await h.teardown();
    }
  });

  test('enforces active-session owner & business matching against caller requestedScope and DB tenant ownership', async () => {
    const h = await setupHarness();
    try {
      const refToday = parseBusinessDate('2026-06-15');
      const ownerA = await h.ownerUseCases.createOwner({ displayName: 'Owner A' });
      const bizA1 = await h.businessUseCases.createBusiness({
        name: 'A1 Mart',
        businessType: 'Retail',
      });
      const incCatsA1 = await h.incomeUseCases.listIncomeCategories();
      await h.incomeUseCases.recordIncome({
        categoryId: incCatsA1[0].id,
        transactionDate: refToday,
        amountPaise: 90_000,
        paymentMethod: 'CASH',
      });

      const bizA2 = await h.businessUseCases.createBusiness({
        name: 'A2 Wholesale',
        businessType: 'Wholesale',
      });
      const incCatsA2 = await h.incomeUseCases.listIncomeCategories();
      await h.incomeUseCases.recordIncome({
        categoryId: incCatsA2[0].id,
        transactionDate: refToday,
        amountPaise: 240_000,
        paymentMethod: 'UPI',
      });

      const ownerB = await h.ownerUseCases.createOwner({ displayName: 'Owner B' });
      const bizB1 = await h.businessUseCases.createBusiness({
        name: 'B1 Salon',
        businessType: 'Services',
      });

      // Bind active session to Owner A / Biz A1
      await h.ownerUseCases.switchActiveOwner(ownerA.id);
      await h.businessUseCases.switchActiveBusiness(bizA1.id);

      // Cross-owner requestedScope rejected by SessionGuard match check
      await expect(
        h.getDashboardSnapshotUseCase.execute({
          referenceToday: refToday,
          requestedScope: { ownerId: ownerB.id, businessId: bizA1.id },
        })
      ).rejects.toThrow(TenantIsolationError);

      // Cross-business requestedScope rejected by SessionGuard match check
      await expect(
        h.getDashboardSnapshotUseCase.execute({
          referenceToday: refToday,
          requestedScope: { ownerId: ownerA.id, businessId: bizA2.id },
        })
      ).rejects.toThrow(TenantIsolationError);

      await expect(
        h.getDashboardSnapshotUseCase.execute({
          referenceToday: refToday,
          requestedScope: { businessId: bizB1.id },
        })
      ).rejects.toThrow(TenantIsolationError);

      // Exact matching requestedScope & implicit active session return identical A1 snapshot
      const snapA1Implicit = await h.getDashboardSnapshotUseCase.execute({ referenceToday: refToday });
      const snapA1Explicit = await h.getDashboardSnapshotUseCase.execute({
        referenceToday: refToday,
        requestedScope: { ownerId: ownerA.id, businessId: bizA1.id },
      });
      expect(snapA1Implicit).toEqual(snapA1Explicit);
      expect(snapA1Implicit.monthSummary.finRec.totalActiveIncomePaise).toBe(90_000);
      expect(snapA1Implicit.monthSummary.channelClosingNetPaise.upiPaise).toBe(0);

      // Switching active business cleanly isolates to A2
      await h.businessUseCases.switchActiveBusiness(bizA2.id);
      const snapA2 = await h.getDashboardSnapshotUseCase.execute({ referenceToday: refToday });
      expect(snapA2.monthSummary.finRec.totalActiveIncomePaise).toBe(240_000);
      expect(snapA2.monthSummary.physicalCashBalancePaise).toBe(0);

      // Defense in depth: even if SessionStore were tampered to pair ownerB with bizA1, repository rejects it
      useSessionStore.getState().setActiveOwner(ownerB.id, ownerB.displayName);
      useSessionStore.getState().setActiveBusiness(bizA1.id, bizA1.name, bizA1.currencyCode);
      await expect(
        h.getDashboardSnapshotUseCase.execute({ referenceToday: refToday })
      ).rejects.toThrow(TenantIsolationError);
    } finally {
      await h.teardown();
    }
  });

  test('preserves F2-T01/F2-T02 parity, FIN-REC-001 separation, empty fallback, OD-001 archived read behavior, and AppContainer DI contract', async () => {
    const h = await setupHarness();
    try {
      // Static AppContainer contract check verifying F2-T03 DI properties
      type ContainerSnapshotPort = AppContainer['getDashboardSnapshot'];
      type ContainerRepoPort = AppContainer['dashboardSummaryRepo'];
      const _snapshotPortCheck: ContainerSnapshotPort = h.getDashboardSnapshotUseCase;
      const _repoPortCheck: ContainerRepoPort = h.dashboardRepo;
      expect(_snapshotPortCheck).toBeDefined();
      expect(_repoPortCheck).toBeDefined();

      const refToday = parseBusinessDate('2026-06-15');
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Parity Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Parity Outlet',
        businessType: 'Retail',
      });
      const activeScope = { ownerId: owner.id, businessId: biz.id };

      // Empty new business via UseCase
      const emptyViaUseCase = await h.getDashboardSnapshotUseCase.execute({
        referenceToday: refToday,
      });
      const emptyExpectedPolicy = computeDashboardSnapshot({
        referenceToday: refToday,
        activeEmployeeCount: 0,
        todayAttendanceRows: [],
        cumulativeNetByMethod: {},
        todayTotals: {
          paymentAggregates: [],
          activeIncomePaise: 0,
          nonSalaryExpensePaise: 0,
          paidSalaryExpensePaise: 0,
        },
        monthTotals: {
          paymentAggregates: [],
          activeIncomePaise: 0,
          nonSalaryExpensePaise: 0,
          paidSalaryExpensePaise: 0,
        },
        payableSalariesPaise: 0,
        openAdvanceCount: 0,
        openAdvanceOutstandingPaise: 0,
        recentActivities: [],
      });
      expect(emptyViaUseCase).toEqual({
        ...emptyExpectedPolicy,
        isArchivedBusiness: false,
      });

      // Seed FIN-REC-001 separation scenario: cash income + owner deposit + unpaid finalized salary + advance
      const incCats = await h.incomeUseCases.listIncomeCategories();
      await h.incomeUseCases.recordIncome({
        categoryId: incCats[0].id,
        transactionDate: refToday,
        amountPaise: 150_000,
        paymentMethod: 'CASH',
      });
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 50_000,
        adjustmentDate: refToday,
        notes: 'Float',
      });
      const emp = await h.employeeUseCases.createEmployee({
        fullName: 'Kiran',
        employeeCode: 'K01',
        joiningDate: '2026-06-01',
      });
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: emp.id,
        salaryType: 'DAILY',
        baseAmountPaise: 40_000,
        effectiveFromDate: '2026-06-01',
      });
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-06-01',
        status: 'PRESENT',
      });
      const draft = await h.payrollUseCases.createPayrollDraft({
        periodStartDate: '2026-06-01',
        periodEndDate: '2026-06-05',
      });
      await h.payrollUseCases.finalizePayrollPeriod(draft.period.id);
      await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        issueDate: refToday,
        paymentMethod: 'CASH',
        advanceAmountPaise: 20_000,
      });

      const viaUseCase = await h.getDashboardSnapshotUseCase.execute({ referenceToday: refToday });
      const viaRepo = await h.dashboardRepo.getDashboardSnapshot(activeScope, {
        referenceToday: refToday,
      });
      expect(viaUseCase).toEqual(viaRepo);
      // Cash balance = 150,000 + 50,000 - 20,000 = 180,000; Net Profit = 150,000; Payable = 40,000
      expect(viaUseCase.todaySummary.physicalCashBalancePaise).toBe(180_000);
      expect(viaUseCase.monthSummary.finRec.totalActiveIncomePaise).toBe(150_000);
      expect(viaUseCase.monthSummary.finRec.operatingSurplusPaise).toBe(150_000);
      expect(viaUseCase.monthSummary.finRec.cashBasisNetProfitPaise).toBe(150_000);
      expect(viaUseCase.monthSummary.finRec.payableSalariesPaise).toBe(40_000);
      expect(viaUseCase.openAdvances).toEqual({
        openAdvanceCount: 1,
        totalOutstandingPaise: 20_000,
      });

      // OD-001 Archived behavior: archiving sole business clears activeBusinessId -> UseCase rejects until rebound
      await h.businessUseCases.archiveBusiness(biz.id);
      expect(useSessionStore.getState().activeBusinessId).toBeNull();
      await expect(
        h.getDashboardSnapshotUseCase.execute({ referenceToday: refToday })
      ).rejects.toThrow(TenantIsolationError);

      // Re-bind for read-only archived inspection under rightful owner
      useSessionStore.getState().setActiveBusiness(biz.id, biz.name, biz.currencyCode);
      const archivedViaUseCase = await h.getDashboardSnapshotUseCase.execute({
        referenceToday: refToday,
      });
      expect(archivedViaUseCase.isArchivedBusiness).toBe(true);
      expect(archivedViaUseCase.todaySummary.physicalCashBalancePaise).toBe(180_000);
      expect(archivedViaUseCase.monthSummary.finRec.payableSalariesPaise).toBe(40_000);

      // Other owner still blocked from archived business
      const otherOwner = await h.ownerUseCases.createOwner({ displayName: 'Intruder Owner' });
      useSessionStore.getState().setActiveOwner(otherOwner.id, otherOwner.displayName);
      useSessionStore.getState().setActiveBusiness(biz.id, biz.name, biz.currencyCode);
      await expect(
        h.getDashboardSnapshotUseCase.execute({ referenceToday: refToday })
      ).rejects.toThrow(TenantIsolationError);
    } finally {
      await h.teardown();
    }
  });
});
