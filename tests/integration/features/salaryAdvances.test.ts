import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseBusinessDate, parsePeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import {
  DomainRuleError,
  TenantIsolationError,
  ValidationError,
} from '@core/errors/AppError';
import { useSessionStore } from '@core/session/SessionStore';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION } from '@database/migrations';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import { allocateAdvanceDeductionsFifo } from '@features/advances/domain/advancePolicy';
import { SQLiteAdvanceRepository } from '@features/advances/repositories/AdvanceRepository';
import { AdvanceUseCases } from '@features/advances/use-cases/AdvanceUseCases';
import { SQLiteCategoryRepository } from '@features/business/repositories/CategoryRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { SQLiteCashRepository } from '@features/cash/repositories/CashRepository';
import { CashUseCases } from '@features/cash/use-cases/CashUseCases';
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import { SQLiteClosedPeriodRepository } from '@features/expenses/repositories/ClosedPeriodRepository';
import { PeriodClosingUseCases } from '@features/expenses/use-cases/PeriodClosingUseCases';
import { SQLiteIncomeRepository } from '@features/income/repositories/IncomeRepository';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { IncomeUseCases } from '@features/income/use-cases/IncomeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_adv_test_'));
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
  const incomeRepo = new SQLiteIncomeRepository(conn, txManager);
  const closedPeriodRepo = new SQLiteClosedPeriodRepository(conn, txManager);
  const cashRepo = new SQLiteCashRepository(conn, txManager);
  const advanceRepo = new SQLiteAdvanceRepository(conn, txManager);

  const ownerUseCases = new OwnerUseCases(
    ownerRepo,
    businessRepo,
    { isAppLockActive: async () => false },
    random16
  );
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);
  const incomeUseCases = new IncomeUseCases(incomeRepo, categoryRepo, attachmentStorage, random16);
  const periodClosingUseCases = new PeriodClosingUseCases(closedPeriodRepo, random16);
  const cashUseCases = new CashUseCases(cashRepo, random16);
  const advanceUseCases = new AdvanceUseCases(advanceRepo, random16);

  return {
    tmpDir,
    conn,
    txManager,
    schemaVersion,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    incomeUseCases,
    periodClosingUseCases,
    cashUseCases,
    advanceRepo,
    advanceUseCases,
    categoryRepo,
    async cleanup() {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

describe('Wave 3 Feature 6 — Salary Advance SQLite Integration Tests', () => {
  beforeEach(() => {
    useSessionStore.getState().resetSessionState();
  });

  test('AC-ADVANCE-001 & AC-ADVANCE-002: multiple advances, partial/full repayments, FIN-REC-001 & Employee profile parity', async () => {
    const h = await setupHarness();
    try {
      expect(h.schemaVersion).toBe(LATEST_SCHEMA_VERSION);

      const owner = await h.ownerUseCases.createOwner({ displayName: 'Selvan Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Alpha Textiles',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      const bizId = biz.id;
      const scope = { ownerId: owner.id, businessId: bizId };

      const kiran = await h.employeeUseCases.createEmployee({
        fullName: 'Kiran Kumar',
        joiningDate: '2026-10-01',
      });

      // Seed opening cash ₹5,000 + sales income ₹10,000 (Cash) so Operating Surplus = ₹10,000 & Cash = ₹15,000
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 500000,
        adjustmentDate: '2026-12-01',
      });
      const incCats = await h.categoryRepo.listByBusiness(scope, 'INCOME');
      await h.incomeUseCases.recordIncome({
        categoryId: incCats[0].id,
        transactionDate: '2026-12-02',
        amountPaise: 1000000,
        paymentMethod: 'CASH',
        description: 'Counter sales',
      });

      // AC-ADVANCE-001: Issue ₹2,000 Cash advance
      const adv1Res = await h.advanceUseCases.issueAdvance({
        employeeId: kiran.id,
        issueDate: '2026-12-03',
        paymentMethod: 'CASH',
        advanceAmountPaise: 200000,
        notes: 'Family advance',
      });
      expect(adv1Res.causedNegativeCashBalance).toBe(false);
      expect(adv1Res.resultingPhysicalCashBalancePaise).toBe(toMoneyPaise(1300000));
      expect(adv1Res.detail.status).toBe('CREATED');
      expect(adv1Res.detail.outstandingPaise).toBe(toMoneyPaise(200000));

      // Verify FIN-REC-001: Cash Balance dropped by 2,000 while Operating Surplus & Net Profit stayed 10,000
      const cashSummary1 = await h.cashUseCases.getCashAndChannelSummary({
        preset: 'THIS_MONTH',
        referenceToday: parseBusinessDate('2026-12-05'),
      });
      const incomeFinRec = await h.incomeUseCases.getFinRecSummary();
      expect(cashSummary1.physicalCashBalancePaise).toBe(toMoneyPaise(1300000));
      expect(cashSummary1.cashBreakdown.advanceCashOutflowsPaise).toBe(toMoneyPaise(200000));
      expect(cashSummary1.finRec.operatingSurplusPaise).toBe(toMoneyPaise(1000000));
      expect(cashSummary1.finRec.cashBasisNetProfitPaise).toBe(toMoneyPaise(1000000));
      expect(incomeFinRec.cashBasisNetProfitPaise).toBe(toMoneyPaise(1000000));

      // Multiple concurrent advances (OD-004): second advance via BANK ₹1,000
      const adv2Res = await h.advanceUseCases.issueAdvance({
        employeeId: kiran.id,
        issueDate: '2026-12-04',
        paymentMethod: 'BANK',
        advanceAmountPaise: 100000,
        notes: 'Second concurrent advance',
      });
      expect(adv2Res.detail.status).toBe('CREATED');

      // Employee profile reflects both open advances (count=2, total=300000 paise)
      const empDetail1 = await h.employeeUseCases.getEmployeeDetail(kiran.id);
      expect(empDetail1.history.openAdvanceCount).toBe(2);
      expect(empDetail1.history.openAdvanceTotalPaise).toBe(300000);

      // AC-ADVANCE-002: Partial ₹750 UPI repayment against ₹2,000 advance
      const afterPartial = await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: adv1Res.detail.id,
        repaymentDate: '2026-12-05',
        paymentMethod: 'UPI',
        amountPaise: 75000,
        notes: 'UPI part repayment',
      });
      expect(afterPartial.repaidAmountPaise).toBe(toMoneyPaise(75000));
      expect(afterPartial.outstandingPaise).toBe(toMoneyPaise(125000));
      expect(afterPartial.status).toBe('PARTIALLY_REPAID');
      expect(afterPartial.repayments).toHaveLength(1);

      // Over-repayment (₹1,500 > ₹1,250) rejected cleanly
      await expect(
        h.advanceUseCases.recordManualRepayment({
          salaryAdvanceId: adv1Res.detail.id,
          repaymentDate: '2026-12-05',
          paymentMethod: 'CASH',
          amountPaise: 150000,
        })
      ).rejects.toThrow(DomainRuleError);

      // Cash summary reflects UPI repayment inflow in UPI channel (cash drawer advanceRepaymentCashInflowsPaise stays 0) without touching Operating Surplus
      const cashSummary2 = await h.cashUseCases.getCashAndChannelSummary({
        preset: 'THIS_MONTH',
        referenceToday: parseBusinessDate('2026-12-05'),
      });
      expect(cashSummary2.channels.UPI.inflowsPaise).toBe(toMoneyPaise(75000));
      expect(cashSummary2.cashBreakdown.advanceRepaymentCashInflowsPaise).toBe(toMoneyPaise(0));
      expect(cashSummary2.finRec.operatingSurplusPaise).toBe(toMoneyPaise(1000000));

      // Full remaining repayment via CASH settles adv1 -> FULLY_REPAID and increments Cash drawer inflows
      const afterFull = await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: adv1Res.detail.id,
        repaymentDate: '2026-12-06',
        paymentMethod: 'CASH',
        amountPaise: 125000,
      });
      expect(afterFull.outstandingPaise).toBe(toMoneyPaise(0));
      expect(afterFull.status).toBe('FULLY_REPAID');

      const cashSummary3 = await h.cashUseCases.getCashAndChannelSummary({
        preset: 'THIS_MONTH',
        referenceToday: parseBusinessDate('2026-12-06'),
      });
      expect(cashSummary3.cashBreakdown.advanceRepaymentCashInflowsPaise).toBe(toMoneyPaise(125000));
      expect(cashSummary3.finRec.operatingSurplusPaise).toBe(toMoneyPaise(1000000));

      const empDetail2 = await h.employeeUseCases.getEmployeeDetail(kiran.id);
      expect(empDetail2.history.openAdvanceCount).toBe(1);
      expect(empDetail2.history.openAdvanceTotalPaise).toBe(100000);
    } finally {
      await h.cleanup();
    }
  });

  test('W3-Q2 & W3-Q3: cancellation vs repayment, manual repayment reversal, negative cash warning & inactive staff rules', async () => {
    const h = await setupHarness();
    try {
      await h.ownerUseCases.createOwner({ displayName: 'Selvan' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Beta Trading',
        businessType: 'Retail',
        currencyCode: 'INR',
      });

      const emp = await h.employeeUseCases.createEmployee({
        fullName: 'Arun Staff',
        joiningDate: '2026-11-01',
      });

      // Negative cash warning when cash drawer starts at 0 and CASH advance issued (W3-Q3)
      const advCancelTarget = await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        issueDate: '2026-12-01',
        paymentMethod: 'CASH',
        advanceAmountPaise: 50000,
        notes: 'Entered by mistake',
      });
      expect(advCancelTarget.causedNegativeCashBalance).toBe(true);
      expect(advCancelTarget.resultingPhysicalCashBalancePaise).toBe(toMoneyPaise(-50000));

      // Cancel zero-repaid advance (requires valid >= 3 char reason)
      await expect(h.advanceUseCases.cancelAdvance(advCancelTarget.detail.id, 'no')).rejects.toThrow(
        ValidationError
      );
      const cancelled = await h.advanceUseCases.cancelAdvance(
        advCancelTarget.detail.id,
        'Duplicate advance entry'
      );
      expect(cancelled.status).toBe('CANCELLED');
      expect(cancelled.outstandingPaise).toBe(toMoneyPaise(0));
      expect(cancelled.cancellationReason).toBe('Duplicate advance entry');
      expect(await h.advanceUseCases.getPhysicalCashBalancePaise()).toBe(toMoneyPaise(0));

      // Issue second advance & record partial repayment, then confirm cancellation is blocked (W3-Q2)
      const adv2 = await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        issueDate: '2026-12-02',
        paymentMethod: 'CASH',
        advanceAmountPaise: 100000,
      });
      const repDetail = await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: adv2.detail.id,
        repaymentDate: '2026-12-03',
        paymentMethod: 'CASH',
        amountPaise: 40000,
      });
      await expect(
        h.advanceUseCases.cancelAdvance(adv2.detail.id, 'Attempt cancel after repayment')
      ).rejects.toThrow(DomainRuleError);

      // Reverse the manual repayment -> restores outstanding to 100000 and status back to CREATED
      const repId = repDetail.repayments[0].id;
      const reversedDetail = await h.advanceUseCases.reverseManualRepayment(
        repId,
        'Wrong employee repayment'
      );
      expect(reversedDetail.status).toBe('CREATED');
      expect(reversedDetail.repaidAmountPaise).toBe(toMoneyPaise(0));
      expect(reversedDetail.outstandingPaise).toBe(toMoneyPaise(100000));
      expect(reversedDetail.repayments[0].status).toBe('REVERSED');
      expect(reversedDetail.repayments[0].reversalReason).toBe('Wrong employee repayment');

      // Now that repaid_amount_paise === 0 again, advance can be cancelled cleanly
      const nowCancellable = await h.advanceUseCases.cancelAdvance(
        adv2.detail.id,
        'Advance no longer needed'
      );
      expect(nowCancellable.status).toBe('CANCELLED');

      // W3-Q3 Inactive employee rule: open advance before deactivation can be repaid, new advance blocked
      const adv3 = await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        issueDate: '2026-12-04',
        paymentMethod: 'UPI',
        advanceAmountPaise: 80000,
      });
      await h.employeeUseCases.deactivateEmployee(emp.id, '2026-12-05');

      await expect(
        h.advanceUseCases.issueAdvance({
          employeeId: emp.id,
          issueDate: '2026-12-06',
          paymentMethod: 'CASH',
          advanceAmountPaise: 20000,
        })
      ).rejects.toThrow(DomainRuleError);

      const settledInactive = await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: adv3.detail.id,
        repaymentDate: '2026-12-06',
        paymentMethod: 'BANK',
        amountPaise: 80000,
        notes: 'Final settlement after exit',
      });
      expect(settledInactive.status).toBe('FULLY_REPAID');
      expect(biz.id).toBeTruthy();
    } finally {
      await h.cleanup();
    }
  });

  test('W3-Q1 OD-007 closed periods, OD-001 archived business, cross-owner/cross-business isolation & rollback atomicity', async () => {
    const h = await setupHarness();
    try {
      const o1 = await h.ownerUseCases.createOwner({ displayName: 'Owner One' });
      const bizOne = await h.businessUseCases.createBusiness({
        name: 'Biz One',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      const bizTwo = await h.businessUseCases.createBusiness({
        name: 'Biz Two',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      await h.businessUseCases.switchActiveBusiness(bizOne.id);

      const empBiz1 = await h.employeeUseCases.createEmployee({
        fullName: 'Staff One',
        joiningDate: '2026-10-01',
      });

      const advBiz1 = await h.advanceUseCases.issueAdvance({
        employeeId: empBiz1.id,
        issueDate: '2026-11-15',
        paymentMethod: 'CASH',
        advanceAmountPaise: 100000,
      });

      // OD-007: Close Nov 2026 -> blocks new advance & manual repayment in Nov 2026
      await h.periodClosingUseCases.closeMonth(parsePeriodMonth('2026-11'), 'November audit');
      await expect(
        h.advanceUseCases.issueAdvance({
          employeeId: empBiz1.id,
          issueDate: '2026-11-20',
          paymentMethod: 'CASH',
          advanceAmountPaise: 10000,
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(
        h.advanceUseCases.recordManualRepayment({
          salaryAdvanceId: advBiz1.detail.id,
          repaymentDate: '2026-11-22',
          paymentMethod: 'UPI',
          amountPaise: 10000,
        })
      ).rejects.toThrow(DomainRuleError);

      // Reopen Nov 2026 -> repayment succeeds
      await h.periodClosingUseCases.reopenMonth(parsePeriodMonth('2026-11'), 'Correct advance');
      await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: advBiz1.detail.id,
        repaymentDate: '2026-11-22',
        paymentMethod: 'UPI',
        amountPaise: 25000,
      });

      // Cross-business isolation: switch to Biz Two -> cannot select Biz One employee or view Biz One advance
      await h.businessUseCases.switchActiveBusiness(bizTwo.id);
      await expect(h.advanceUseCases.getAdvanceDetail(advBiz1.detail.id)).rejects.toThrow(
        TenantIsolationError
      );
      await expect(
        h.advanceUseCases.issueAdvance({
          employeeId: empBiz1.id,
          issueDate: '2026-12-01',
          paymentMethod: 'CASH',
          advanceAmountPaise: 10000,
        })
      ).rejects.toThrow(TenantIsolationError);

      // Cross-owner isolation: create second owner -> cannot read Biz One records
      await h.ownerUseCases.createOwner({ displayName: 'Owner Two' });
      await h.businessUseCases.createBusiness({
        name: 'Foreign Biz',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
      await expect(h.advanceUseCases.getAdvanceDetail(advBiz1.detail.id)).rejects.toThrow(
        TenantIsolationError
      );

      // Switch back to Owner One / Biz One and verify Archived Business (OD-001) read-only lock
      await h.ownerUseCases.switchActiveOwner(o1.id);
      await h.businessUseCases.switchActiveBusiness(bizOne.id);
      await h.businessUseCases.archiveBusiness(bizOne.id);
      // archiveBusiness moves SessionStore to remaining active business; explicitly inspect archived bizOne workspace
      useSessionStore.getState().setActiveBusiness(bizOne.id, 'Biz One', 'INR');

      const archivedList = await h.advanceUseCases.listAdvances();
      expect(archivedList.summary.isArchivedBusiness).toBe(true);
      await expect(
        h.advanceUseCases.issueAdvance({
          employeeId: empBiz1.id,
          issueDate: '2026-12-04',
          paymentMethod: 'CASH',
          advanceAmountPaise: 5000,
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(
        h.advanceUseCases.recordManualRepayment({
          salaryAdvanceId: advBiz1.detail.id,
          repaymentDate: '2026-12-04',
          paymentMethod: 'CASH',
          amountPaise: 5000,
        })
      ).rejects.toThrow(DomainRuleError);

      // Switch to Biz Two (active) and verify BEGIN IMMEDIATE atomic rollback when payment_records trigger aborts
      await h.businessUseCases.switchActiveBusiness(bizTwo.id);
      const empBiz2 = await h.employeeUseCases.createEmployee({
        fullName: 'Rollback Staff',
        joiningDate: '2026-12-01',
      });
      await h.conn.execAsync(`
        CREATE TEMP TRIGGER trg_test_abort_payrec BEFORE INSERT ON payment_records
        BEGIN
          SELECT RAISE(ABORT, 'simulated payment_records failure');
        END;
      `);
      await expect(
        h.advanceUseCases.issueAdvance({
          employeeId: empBiz2.id,
          issueDate: '2026-12-04',
          paymentMethod: 'CASH',
          advanceAmountPaise: 50000,
        })
      ).rejects.toThrow(/simulated payment_records failure/);

      const afterRollback = await h.advanceUseCases.listAdvances();
      expect(afterRollback.items).toHaveLength(0);
    } finally {
      await h.cleanup();
    }
  });

  test('AC-ADVANCE-003 & FR-ADVANCE-003: payroll deduction primitive prevents duplicate deductions and never touches payment_records', async () => {
    const h = await setupHarness();
    try {
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Payroll Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Gamma Mill',
        businessType: 'Manufacturing',
        currencyCode: 'INR',
      });
      const scope = { ownerId: owner.id, businessId: biz.id };

      const emp = await h.employeeUseCases.createEmployee({
        fullName: 'Meena Devi',
        joiningDate: '2026-11-01',
      });

      // Issue ₹2,000 Cash advance & manually repay ₹750 UPI (leaving ₹1,250)
      const adv = await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        issueDate: '2026-12-01',
        paymentMethod: 'CASH',
        advanceAmountPaise: 200000,
      });
      await h.advanceUseCases.recordManualRepayment({
        salaryAdvanceId: adv.detail.id,
        repaymentDate: '2026-12-03',
        paymentMethod: 'UPI',
        amountPaise: 75000,
      });

      const cashBeforePayroll = await h.advanceUseCases.getPhysicalCashBalancePaise();

      // Seed schema v2 finalized payroll_periods + payroll_items fixture to test real FK & uq_adv_rep_payroll_applied
      await h.txManager.runInTransaction(async (conn) => {
        const now = '2026-12-31T12:00:00.000Z';
        await conn.runAsync(
          `INSERT INTO payroll_periods (
            id, business_id, owner_id, period_label, period_start_date, period_end_date,
            status, finalized_at_utc, created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, 'Dec 2026', '2026-12-01', '2026-12-31', 'FINALIZED', ?, ?, ?);`,
          ['pp-dec', scope.businessId, scope.ownerId, now, now, now]
        );
        await conn.runAsync(
          `INSERT INTO payroll_items (
            id, business_id, payroll_period_id, employee_id,
            employee_name_snapshot, employee_code_snapshot, salary_type_snapshot,
            base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
            half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot,
            proration_basis_snapshot, present_days, absent_days, half_days, paid_leave_days,
            unpaid_leave_days, holiday_days, overtime_minutes, basic_earned_paise,
            overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
            controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise,
            net_payable_paise, paid_paise, status, finalized_at_utc, created_at_utc, updated_at_utc
          ) VALUES (
            'pi-dec-meena', ?, 'pp-dec', ?,
            'Meena Devi', 'EMP-001', 'MONTHLY',
            1500000, 0, 0,
            5000, 'NONE', 0,
            'CALENDAR_DAYS', 31, 0, 0, 0,
            0, 0, 0, 1500000,
            0, 1500000, 0, 0,
            0, 0, 125000,
            1375000, 0, 'FINALIZED', ?, ?, ?
          );`,
          [scope.businessId, emp.id, now, now, now]
        );

        const openAdvances = await h.advanceRepo.listOpenAdvancesForEmployeeInConn(
          conn,
          scope,
          emp.id
        );
        const plan = allocateAdvanceDeductionsFifo(openAdvances, toMoneyPaise(1375000));
        expect(plan.totalAllocatedPaise).toBe(toMoneyPaise(125000));

        const applied = await h.advanceRepo.applyPayrollDeductionInConn(conn, scope, {
          repaymentId: 'rep-payroll-1',
          salaryAdvanceId: plan.allocations[0].advanceId,
          payrollItemId: 'pi-dec-meena',
          repaymentDate: parseBusinessDate('2026-12-31'),
          amountPaise: plan.allocations[0].allocatedPaise,
          notes: 'Dec 2026 payroll finalization recovery',
        });
        expect(applied.repaymentSource).toBe('PAYROLL_DEDUCTION');
        expect(applied.amountPaise).toBe(toMoneyPaise(125000));
      });

      // Verify advance settled to 0, cash drawer unchanged (FIN-REC-001), & manual reversal of PAYROLL_DEDUCTION blocked
      const settled = await h.advanceUseCases.getAdvanceDetail(adv.detail.id);
      expect(settled.status).toBe('FULLY_REPAID');
      expect(settled.outstandingPaise).toBe(toMoneyPaise(0));
      expect(await h.advanceUseCases.getPhysicalCashBalancePaise()).toBe(cashBeforePayroll);

      await expect(
        h.advanceUseCases.reverseManualRepayment('rep-payroll-1', 'Attempt manual reversal')
      ).rejects.toThrow(DomainRuleError);

      // Verify uq_adv_rep_payroll_applied DB unique constraint rejects second deduction for same (payroll_item_id, salary_advance_id)
      await expect(
        h.txManager.runInTransaction(async (conn) => {
          await conn.runAsync(
            `INSERT INTO advance_repayments (
              id, business_id, salary_advance_id, payroll_item_id, repayment_source,
              repayment_date, payment_method, amount_paise, status, created_at_utc
            ) VALUES ('rep-dup', ?, ?, 'pi-dec-meena', 'PAYROLL_DEDUCTION', '2026-12-31', NULL, 100, 'APPLIED', '2026-12-31T12:05:00.000Z');`,
            [scope.businessId, adv.detail.id]
          );
        })
      ).rejects.toThrow();

      // Future W3-F7 payroll reversal primitive cleanly restores balance without touching payment_records
      await h.txManager.runInTransaction(async (conn) => {
        const rev = await h.advanceRepo.reversePayrollDeductionInConn(conn, scope, {
          repaymentId: 'rep-payroll-1',
          reason: 'Dec 2026 payroll period voided',
        });
        expect(rev.status).toBe('REVERSED');
      });
      const restored = await h.advanceUseCases.getAdvanceDetail(adv.detail.id);
      expect(restored.status).toBe('PARTIALLY_REPAID');
      expect(restored.outstandingPaise).toBe(toMoneyPaise(125000));
      expect(await h.advanceUseCases.getPhysicalCashBalancePaise()).toBe(cashBeforePayroll);
    } finally {
      await h.cleanup();
    }
  });
});
