import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseBusinessDate } from '@core/domain/BusinessDate';
import { DomainRuleError, TenantIsolationError } from '@core/errors/AppError';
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
import { listCalendarDatesInclusive } from '@features/payroll/domain/payrollPolicy';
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_payroll_test_'));
  const conn = new NodeSQLiteConnection(':memory:');
  await conn.execAsync('PRAGMA foreign_keys = ON;');
  const txManager = new TransactionManager(conn);
  const runner = new MigrationRunner(conn, txManager, APP_MIGRATIONS);
  const schemaVersion = await runner.runPendingMigrations();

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

  return {
    conn,
    txManager,
    schemaVersion,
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
    categoryRepo,
    async cleanup() {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function markMonthPresent(
  h: Awaited<ReturnType<typeof setupHarness>>,
  employeeId: string,
  startIso: string,
  endIso: string
) {
  const dates = listCalendarDatesInclusive(startIso as never, endIso as never);
  for (const d of dates) {
    await h.attendanceUseCases.bulkMarkAttendance({
      attendanceDate: d,
      entries: [{ employeeId, status: 'PRESENT' }],
    });
  }
}

describe('Wave 3 Feature 7 — Payroll & Installment SQLite Integration Tests', () => {
  beforeEach(() => {
    useSessionStore.getState().resetSessionState();
  });

  test('AC-PAYROLL-001..004, AC-ADVANCE-003, AC-EXPENSE-002 & AC-CASH-002 full lifecycle', async () => {
    const h = await setupHarness();
    try {
      expect(h.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
      await h.ownerUseCases.createOwner({ displayName: 'Owner RUVILO' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Shree Mills',
        businessType: 'Manufacturing',
        currencyCode: 'INR',
      });
      const scope = { ownerId: biz.ownerId, businessId: biz.id };

      // Opening drawer cash ₹2,00,000
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 20000000,
        adjustmentDate: '2026-04-01',
      });
      const incCats = await h.categoryRepo.listByBusiness(scope, 'INCOME');
      await h.incomeUseCases.recordIncome({
        categoryId: incCats[0].id,
        transactionDate: '2026-04-05',
        amountPaise: 15000000,
        paymentMethod: 'BANK',
      });

      const ravi = await h.employeeUseCases.createEmployee({
        fullName: 'Ravi Kumar',
        joiningDate: '2026-01-01',
      });
      const meena = await h.employeeUseCases.createEmployee({
        fullName: 'Meena Devi',
        joiningDate: '2026-04-16', // Partial-month joiner (15 days of 30)
      });

      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: ravi.id,
        salaryType: 'MONTHLY',
        baseAmountPaise: 3000000, // ₹30,000
        allowancesPaise: 300000, // ₹3,000
        standardDeductionsPaise: 60000, // ₹600
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 20000,
        effectiveFromDate: '2026-01-01',
      });

      // Mid-month revision on Ravi effective 2026-04-16 -> ₹36,000 + ₹4,000 - ₹1,000
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: ravi.id,
        salaryType: 'MONTHLY',
        baseAmountPaise: 3600000,
        allowancesPaise: 400000,
        standardDeductionsPaise: 100000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 20000,
        effectiveFromDate: '2026-04-16',
      });

      // Meena: HOURLY ₹250/hr with 540 min (9h/day) + allowances ₹2,000 - ded ₹400
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: meena.id,
        salaryType: 'HOURLY',
        baseAmountPaise: 25000,
        allowancesPaise: 200000,
        standardDeductionsPaise: 40000,
        overtimeRateType: 'MULTIPLIER',
        overtimeRateValue: 15000,
        standardWorkMinutesPerDay: 540,
        effectiveFromDate: '2026-04-16',
      });

      // Two FIFO advances for Ravi: ₹2,000 (Apr 02) and ₹3,000 (Apr 10)
      const adv1 = await h.advanceUseCases.issueAdvance({
        employeeId: ravi.id,
        advanceAmountPaise: 200000,
        issueDate: '2026-04-02',
        paymentMethod: 'CASH',
      });
      const adv2 = await h.advanceUseCases.issueAdvance({
        employeeId: ravi.id,
        advanceAmountPaise: 300000,
        issueDate: '2026-04-10',
        paymentMethod: 'BANK',
      });

      await markMonthPresent(h, ravi.id, '2026-04-01', '2026-04-29'); // Leave Apr 30 unmarked initially
      await markMonthPresent(h, meena.id, '2026-04-16', '2026-04-30');

      const draft = await h.payrollUseCases.createMonthlyPayrollDraft('2026-04');
      expect(draft.period.status).toBe('CALCULATED');
      expect(draft.items).toHaveLength(2);

      // W3-Q6: Ravi has 1 UNMARKED active day on MONTHLY -> finalization blocked
      const raviDraft = draft.items.find((i) => i.item.employeeId === ravi.id)!;
      expect(raviDraft.unmarkedActiveDates).toEqual(['2026-04-30']);
      await expect(h.payrollUseCases.finalizePayrollPeriod(draft.period.id)).rejects.toThrow(
        DomainRuleError
      );

      // Mark Apr 30 PRESENT and recalculate
      await h.attendanceUseCases.markSingleAttendance({
        employeeId: ravi.id,
        attendanceDate: '2026-04-30',
        status: 'PRESENT',
      });
      const recalc = await h.payrollUseCases.recalculateDraftPeriod(draft.period.id);
      const raviRecalc = recalc.items.find((i) => i.item.employeeId === ravi.id)!;
      // Ravi earned ₹33,000 basic + ₹3,500 allow - ₹800 ded - ₹5,000 FIFO advances = ₹30,700
      expect(raviRecalc.item.basicEarnedPaise).toBe(3300000);
      expect(raviRecalc.proratedAllowancesPaise).toBe(350000);
      expect(raviRecalc.item.standardDeductionPaise).toBe(80000);
      expect(raviRecalc.item.advanceDeductionPaise).toBe(500000);
      expect(raviRecalc.item.netPayablePaise).toBe(3070000);

      // Meena: 15 days * 9h * ₹250 = ₹33,750 basic + ₹1,000 prorated allow - ₹200 prorated ded = ₹34,550
      const meenaRecalc = recalc.items.find((i) => i.item.employeeId === meena.id)!;
      expect(meenaRecalc.item.basicEarnedPaise).toBe(3375000);
      expect(meenaRecalc.proratedAllowancesPaise).toBe(100000);
      expect(meenaRecalc.item.standardDeductionPaise).toBe(20000);
      expect(meenaRecalc.item.netPayablePaise).toBe(3455000);

      // Zero advance mutation before FINALIZED
      expect((await h.advanceUseCases.getAdvanceDetail(adv1.detail.id)).outstandingPaise).toBe(200000);

      const finalized = await h.payrollUseCases.finalizePayrollPeriod(draft.period.id);
      expect(finalized.period.status).toBe('FINALIZED');
      expect((await h.advanceUseCases.getAdvanceDetail(adv1.detail.id)).outstandingPaise).toBe(0);
      expect((await h.advanceUseCases.getAdvanceDetail(adv2.detail.id)).outstandingPaise).toBe(0);

      // Cash & Payable Salaries check before payout (FIN-REC-001)
      const cashBeforePay = await h.cashUseCases.getCashAndChannelSummary({
        preset: 'THIS_MONTH',
        referenceToday: parseBusinessDate('2026-04-30'),
      });
      expect(cashBeforePay.finRec.payableSalariesPaise).toBe(3070000 + 3455000);
      expect(cashBeforePay.finRec.paidSalaryExpensePaise).toBe(0);

      // Trigger immutability protection (ARCH-FIX-001 §C + Schema v3)
      await expect(
        h.conn.runAsync(
          `UPDATE payroll_items SET standard_work_minutes_snapshot = 420 WHERE id = ?;`,
          [meenaRecalc.item.id]
        )
      ).rejects.toThrow(/Finalized payroll snapshot is immutable/i);

      // OD-005 installment payout #1 for Ravi (₹20,000 BANK) -> PARTIALLY_PAID
      const afterPay1 = await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: raviRecalc.item.id,
        paymentDate: '2026-05-01',
        paymentMethod: 'BANK',
        amountPaise: 2000000,
        referenceNo: 'NEFT-101',
      });
      const raviAfterPay1 = afterPay1.items.find((i) => i.item.id === raviRecalc.item.id)!;
      expect(raviAfterPay1.item.status).toBe('PARTIALLY_PAID');
      expect(raviAfterPay1.item.paidPaise).toBe(2000000);
      expect(raviAfterPay1.payments).toHaveLength(1);

      // Linked salary expense is strictly read-only in ExpenseUseCases (AC-EXPENSE-002)
      const linkedExpId = raviAfterPay1.payments[0].linkedExpenseId!;
      expect(linkedExpId).toBeTruthy();
      await expect(
        h.expenseUseCases.deleteExpense(linkedExpId)
      ).rejects.toThrow(DomainRuleError);

      // Installment payout #2 settles Ravi cleanly -> FULLY_PAID
      const afterPay2 = await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: raviRecalc.item.id,
        paymentDate: '2026-05-02',
        paymentMethod: 'CASH',
        amountPaise: 1070000,
      });
      expect(
        afterPay2.items.find((i) => i.item.id === raviRecalc.item.id)!.item.status
      ).toBe('FULLY_PAID');

      const cashAfterPay = await h.cashUseCases.getCashAndChannelSummary({
        preset: 'THIS_MONTH',
        referenceToday: parseBusinessDate('2026-05-05'),
      });
      expect(cashAfterPay.finRec.paidSalaryExpensePaise).toBe(3070000);
      expect(cashAfterPay.finRec.payableSalariesPaise).toBe(3455000);
      expect(cashAfterPay.physicalCashBalancePaise).toBe(20000000 - 200000 - 1070000);

      // Employee profile slip history (SCR-10 link target)
      const empDetail = await h.employeeUseCases.getEmployeeDetail(ravi.id);
      expect(empDetail.history.finalizedPayrollCount).toBe(1);
      const slips = await h.payrollUseCases.listEmployeePayrollSlips(ravi.id);
      expect(slips).toHaveLength(1);
      expect(slips[0].status).toBe('FULLY_PAID');
    } finally {
      await h.cleanup();
    }
  });

  test('W3-Q8 draft discard, W3-Q9/W3-F7-Q3 closed-month rules, OD-002 carry-forward & reversal', async () => {
    const h = await setupHarness();
    try {
      await h.ownerUseCases.createOwner({ displayName: 'Owner Two' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Kaveri Foods',
        businessType: 'Retail Shop',
      });
      const emp = await h.employeeUseCases.createEmployee({
        fullName: 'Suresh',
        joiningDate: '2026-01-01',
      });
      await h.salaryUseCases.upsertSalaryStructure({
        employeeId: emp.id,
        salaryType: 'DAILY',
        baseAmountPaise: 100000, // ₹1,000/day
        overtimeRateType: 'MANUAL',
        effectiveFromDate: '2026-01-01',
      });
      await markMonthPresent(h, emp.id, '2026-03-01', '2026-03-10');

      const draft = await h.payrollUseCases.createMonthlyPayrollDraft('2026-03');
      // Overlap guard while CALCULATED
      await expect(
        h.payrollUseCases.createPayrollDraft({
          periodStartDate: '2026-03-15',
          periodEndDate: '2026-04-15',
        })
      ).rejects.toThrow(DomainRuleError);

      // W3-Q8 discard deletes draft so March 2026 can be re-created cleanly
      await h.payrollUseCases.discardDraftPeriod(draft.period.id);
      const freshDraft = await h.payrollUseCases.createMonthlyPayrollDraft('2026-03');
      expect(freshDraft.items[0].item.basicEarnedPaise).toBe(1000000);

      // Issue an advance to verify reversal restoration
      const adv = await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        advanceAmountPaise: 400000,
        issueDate: '2026-03-05',
        paymentMethod: 'CASH',
      });

      // Close March 2026 BEFORE finalizing -> W3-F7-Q3 allows non-cash FinalizePayroll!
      await h.periodClosingUseCases.closeMonth('2026-03');
      const finalized = await h.payrollUseCases.finalizePayrollPeriod(freshDraft.period.id);
      expect(finalized.period.status).toBe('FINALIZED');
      expect((await h.advanceUseCases.getAdvanceDetail(adv.detail.id)).outstandingPaise).toBe(0);

      // OD-007 / W3-Q9 blocks SalaryPayment cash outflow in closed 2026-03
      await expect(
        h.payrollUseCases.recordSalaryPayment({
          payrollItemId: finalized.items[0].item.id,
          paymentDate: '2026-03-31',
          paymentMethod: 'CASH',
          amountPaise: 600000,
        })
      ).rejects.toThrow(/closed \(OD-007\)/i);

      // Payout in open 2026-04 succeeds
      const paid = await h.payrollUseCases.recordSalaryPayment({
        payrollItemId: finalized.items[0].item.id,
        paymentDate: '2026-04-02',
        paymentMethod: 'BANK',
        amountPaise: 600000,
      });

      // Closing 2026-04 blocks BOTH reverseSalaryPayment AND reversePayrollPeriod (W3-F7-Q3)!
      await h.periodClosingUseCases.closeMonth('2026-04');
      await expect(
        h.payrollUseCases.reverseSalaryPayment(paid.items[0].payments[0].id, 'Wrong bank ref')
      ).rejects.toThrow(/closed \(OD-007\)/i);
      await expect(
        h.payrollUseCases.reversePayrollPeriod(finalized.period.id, 'Incorrect month run')
      ).rejects.toThrow(/closed \(OD-007\)/i);

      // Reopen 2026-04 -> reversal succeeds atomically (payout + expense + payment_record + advance restored!)
      await h.periodClosingUseCases.reopenMonth('2026-04', 'Reversing April salary payout');
      const reversed = await h.payrollUseCases.reversePayrollPeriod(
        finalized.period.id,
        'Payroll correction reversal'
      );
      expect(reversed.period.status).toBe('CANCELLED');
      expect(reversed.items[0].item.status).toBe('REVERSED');
      expect(reversed.items[0].payments[0].status).toBe('REVERSED');
      expect((await h.advanceUseCases.getAdvanceDetail(adv.detail.id)).outstandingPaise).toBe(400000);
      const cashRev = await h.cashUseCases.getCashAndChannelSummary({
        preset: 'THIS_MONTH',
        referenceToday: parseBusinessDate('2026-04-30'),
      });
      expect(cashRev.finRec.paidSalaryExpensePaise).toBe(0);

      // Tenant isolation check & Archived business lock (OD-001)
      const o2 = await h.ownerUseCases.createOwner({ displayName: 'Intruder Owner' });
      await h.businessUseCases.createBusiness({ name: 'Other Biz', businessType: 'Services' });
      await expect(h.payrollUseCases.getPeriodDetail(finalized.period.id)).rejects.toThrow(
        TenantIsolationError
      );
      expect(o2.id).toBeTruthy();

      await h.ownerUseCases.switchActiveOwner(biz.ownerId);
      await h.businessUseCases.switchActiveBusiness(biz.id);
      await h.businessUseCases.archiveBusiness(biz.id);
      useSessionStore.getState().setActiveBusiness(biz.id, biz.name, biz.currencyCode);
      await expect(h.payrollUseCases.createMonthlyPayrollDraft('2026-05')).rejects.toThrow(
        DomainRuleError
      );
    } finally {
      await h.cleanup();
    }
  });

  test('NFR-PERF-002 benchmark: calculates 100 employees over 31 days in <= 1.5s', async () => {
    const h = await setupHarness();
    try {
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Perf Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Scale Factory',
        businessType: 'Small Manufacturing',
      });

      const ts = '2026-05-01T00:00:00.000Z';
      const dates = listCalendarDatesInclusive('2026-05-01' as never, '2026-05-31' as never);

      await h.txManager.runInTransaction(async (conn) => {
        for (let i = 1; i <= 100; i++) {
          const empId = `perf-emp-${i}`;
          await conn.runAsync(
            `INSERT INTO employees (
              id, business_id, owner_id, employee_code, full_name, status, joining_date, created_at_utc, updated_at_utc
            ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', '2026-01-01', ?, ?);`,
            [empId, biz.id, owner.id, `P-${String(i).padStart(3, '0')}`, `Worker ${i}`, ts, ts]
          );
          await conn.runAsync(
            `INSERT INTO salary_structures (
              id, business_id, employee_id, salary_type, base_amount_paise, allowances_paise,
              standard_deductions_paise, half_day_ratio_bps, overtime_rate_type, overtime_rate_value,
              proration_basis, standard_work_minutes_per_day, effective_from_date, current_version,
              created_at_utc, updated_at_utc
            ) VALUES (?, ?, ?, 'MONTHLY', 2500000, 200000, 50000, 5000, 'FIXED_HOURLY', 12000, 'CALENDAR_DAYS', 480, '2026-01-01', 1, ?, ?);`,
            [`ss-${i}`, biz.id, empId, ts, ts]
          );
          await conn.runAsync(
            `INSERT INTO salary_structure_history (
              id, business_id, employee_id, salary_structure_id, version_number,
              salary_type, base_amount_paise, allowances_paise, standard_deductions_paise,
              half_day_ratio_bps, overtime_rate_type, overtime_rate_value, proration_basis,
              standard_work_minutes_per_day, effective_from_date, effective_to_date, recorded_at_utc
            ) VALUES (?, ?, ?, ?, 1, 'MONTHLY', 2500000, 200000, 50000, 5000, 'FIXED_HOURLY', 12000, 'CALENDAR_DAYS', 480, '2026-01-01', NULL, ?);`,
            [`hist-${i}`, biz.id, empId, `ss-${i}`, ts]
          );
          for (const d of dates) {
            await conn.runAsync(
              `INSERT INTO attendance (
                id, business_id, employee_id, attendance_date, status, is_paid, overtime_minutes, created_at_utc, updated_at_utc
              ) VALUES (?, ?, ?, ?, 'PRESENT', 1, 0, ?, ?);`,
              [`att-${i}-${d}`, biz.id, empId, d, ts, ts]
            );
          }
        }
      });

      const started = performance.now();
      const result = await h.payrollUseCases.createMonthlyPayrollDraft('2026-05');
      const elapsedMs = performance.now() - started;

      expect(result.items).toHaveLength(100);
      expect(elapsedMs).toBeLessThan(1500);
    } finally {
      await h.cleanup();
    }
  });
});
