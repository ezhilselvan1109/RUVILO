import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseBusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import {
  DomainRuleError,
  TenantIsolationError,
  ValidationError,
} from '@core/errors/AppError';
import { useSessionStore } from '@core/session/SessionStore';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS } from '@database/migrations';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import type { SecureKeyStorePort } from '@database/types';
import { SQLiteCategoryRepository } from '@features/business/repositories/CategoryRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { SQLiteCashRepository } from '@features/cash/repositories/CashRepository';
import { CashUseCases } from '@features/cash/use-cases/CashUseCases';
import { SQLiteClosedPeriodRepository } from '@features/expenses/repositories/ClosedPeriodRepository';
import { SQLiteExpenseRepository } from '@features/expenses/repositories/ExpenseRepository';
import { ExpenseUseCases } from '@features/expenses/use-cases/ExpenseUseCases';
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_cash_test_'));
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
  const incomeRepo = new SQLiteIncomeRepository(conn, txManager);
  const expenseRepo = new SQLiteExpenseRepository(conn, txManager);
  const closedPeriodRepo = new SQLiteClosedPeriodRepository(conn, txManager);
  const cashRepo = new SQLiteCashRepository(conn, txManager);

  const ownerUseCases = new OwnerUseCases(ownerRepo, businessRepo, undefined, random16);
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const incomeUseCases = new IncomeUseCases(incomeRepo, categoryRepo, attachmentStorage, random16);
  const expenseUseCases = new ExpenseUseCases(expenseRepo, categoryRepo, attachmentStorage, random16);
  const periodClosingUseCases = new PeriodClosingUseCases(closedPeriodRepo, random16);
  const cashUseCases = new CashUseCases(cashRepo, random16);

  useSessionStore.getState().resetSessionState();

  // Unused dummy var check avoided cleanly
  const _keyPortTypeCheck: SecureKeyStorePort | null = null;
  void _keyPortTypeCheck;

  return {
    tmpDir,
    conn,
    ownerRepo,
    businessRepo,
    cashRepo,
    ownerUseCases,
    businessUseCases,
    incomeUseCases,
    expenseUseCases,
    periodClosingUseCases,
    cashUseCases,
    async teardown() {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      useSessionStore.getState().resetSessionState();
    },
  };
}

async function seedPrimaryWorkspace(h: Awaited<ReturnType<typeof setupHarness>>) {
  const owner = await h.ownerUseCases.createOwner({ displayName: 'Owner Cash' });
  useSessionStore.getState().setActiveOwner(owner.id, owner.displayName);
  const biz = await h.businessUseCases.createBusiness({
    name: 'Ruvilo Store',
    businessType: 'Retail',
    currencyCode: 'INR',
  });
  useSessionStore.getState().setActiveBusiness(biz.id, biz.name, biz.currencyCode);
  return { owner, biz };
}

describe('Feature 10 — Cash Management Integration Tests', () => {
  test('enforces CASH-only DB CHECK, atomic dual-write, single active OPENING_BALANCE (Q1), and Reverse & Replace', async () => {
    const h = await setupHarness();
    try {
      const { owner, biz } = await seedPrimaryWorkspace(h);

      // Direct SQL attempting non-CASH must fail DB CHECK constraint (ARCH-FIX-001 §F)
      await expect(
        h.conn.runAsync(
          `INSERT INTO cash_adjustments (
            id, business_id, owner_id, adjustment_type, direction, payment_method,
            amount_paise, adjustment_date, notes, status, created_at_utc
          ) VALUES ('bad-upi', ?, ?, 'OWNER_DEPOSIT', 'INFLOW', 'UPI', 10000, '2026-12-01', NULL, 'ACTIVE', '2026-12-01T00:00:00.000Z');`,
          [biz.id, owner.id]
        )
      ).rejects.toThrow();

      // Create Opening Cash Balance
      const opening = await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 150000,
        adjustmentDate: '2026-12-01',
        notes: 'Opening till',
      });
      expect(opening.direction).toBe('INFLOW');
      expect(opening.paymentMethod).toBe('CASH');

      // Matching payment_records row posted atomically
      const payRows = await h.conn.getAllAsync<{
        source_type: string;
        source_id: string;
        direction: string;
        payment_method: string;
        amount_paise: number;
        status: string;
      }>(
        `SELECT source_type, source_id, direction, payment_method, amount_paise, status
         FROM payment_records WHERE source_id = ?;`,
        [opening.id]
      );
      expect(payRows).toHaveLength(1);
      expect(payRows[0]).toMatchObject({
        source_type: 'CASH_ADJUSTMENT',
        direction: 'INFLOW',
        payment_method: 'CASH',
        amount_paise: 150000,
        status: 'POSTED',
      });

      // Duplicate POSTED ledger row on same source blocked by uq_payrec_source_posted
      await expect(
        h.conn.runAsync(
          `INSERT INTO payment_records (
            id, business_id, owner_id, source_type, source_id, direction,
            payment_method, amount_paise, transaction_date, status, created_at_utc
          ) VALUES ('dup-pr', ?, ?, 'CASH_ADJUSTMENT', ?, 'INFLOW', 'CASH', 150000, '2026-12-01', 'POSTED', '2026-12-01T00:00:00.000Z');`,
          [biz.id, owner.id, opening.id]
        )
      ).rejects.toThrow();

      // Q1: Second active OPENING_BALANCE rejected cleanly
      await expect(
        h.cashUseCases.recordCashAdjustment({
          adjustmentType: 'OPENING_BALANCE',
          amountPaise: 200000,
          adjustmentDate: '2026-12-02',
        })
      ).rejects.toThrow(DomainRuleError);

      // Reverse & Replace updates OPENING_BALANCE atomically and maintains audit chain
      const replaced = await h.cashUseCases.reverseCashAdjustment(opening.id, {
        reason: 'Recounted morning till',
        replacement: {
          adjustmentType: 'OPENING_BALANCE',
          amountPaise: 200000,
          adjustmentDate: '2026-12-01',
          notes: 'Corrected opening float',
        },
      });
      expect(replaced.amountPaise).toBe(toMoneyPaise(200000));
      expect(replaced.reversesId).toBe(opening.id);
      expect(replaced.replacedOriginal?.status).toBe('REVERSED');
      expect(replaced.replacedOriginal?.reversalReason).toBe('Recounted morning till');

      // Double-reversal of already REVERSED row is blocked
      await expect(
        h.cashUseCases.reverseCashAdjustment(opening.id, { reason: 'Retry' })
      ).rejects.toThrow(DomainRuleError);

      // OD-001 empty-delete guard respects cash_adjustments
      const hist = await h.businessUseCases.inspectHistory(biz.id);
      expect(hist.hasHistory).toBe(true);
      expect(hist.breakdown.cash_adjustments).toBe(2);
      await expect(h.businessUseCases.deleteEmptyBusiness(biz.id)).rejects.toThrow(DomainRuleError);
    } finally {
      await h.teardown();
    }
  });

  test('verifies AC-CASH-001, AC-CASH-002, period filters (Q4), negative cash warning (Q5), and F8 parity', async () => {
    const h = await setupHarness();
    try {
      const { owner, biz } = await seedPrimaryWorkspace(h);
      const incCats = await h.incomeUseCases.listIncomeCategories(false);
      const expCats = await h.expenseUseCases.listExpenseCategories(false);
      const nonSalaryExpCat = expCats.find((c) => c.systemCode !== 'SALARY_PAYMENTS')!;

      // Q5: Withdrawal before Opening Cash yields negative Physical Cash Balance cleanly without blocking
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OWNER_WITHDRAWAL',
        amountPaise: 50000,
        adjustmentDate: '2026-11-30',
        notes: 'Pre-opening withdrawal',
      });
      const negSummary = await h.cashUseCases.getCashAndChannelSummary({ preset: 'ALL_TIME' });
      expect(negSummary.physicalCashBalancePaise).toBe(toMoneyPaise(-50000));
      expect(negSummary.hasNegativeCashBalance).toBe(true);

      // Deposit back 50,000 on 2026-11-30 to neutralize November cash drawer
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 50000,
        adjustmentDate: '2026-11-30',
      });

      // Set up AC-CASH-001 & AC-CASH-002 across 2026-12-04:
      // Opening Cash = 1,000 (100000 paise)
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 100000,
        adjustmentDate: '2026-12-01',
      });

      // 2026-12-04: Cash sale 5,000, UPI sale 6,000 (split 3k+3k), Bank sale 2,000, Card sale 1,000
      await h.incomeUseCases.recordIncome({
        categoryId: incCats[0].id,
        transactionDate: '2026-12-04',
        amountPaise: 500000,
        paymentMethod: 'CASH',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: incCats[0].id,
        transactionDate: '2026-12-04',
        amountPaise: 600000,
        paymentMethod: 'UPI',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: incCats[0].id,
        transactionDate: '2026-12-04',
        amountPaise: 200000,
        paymentMethod: 'BANK',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: incCats[0].id,
        transactionDate: '2026-12-04',
        amountPaise: 100000,
        paymentMethod: 'CARD',
      });
      // Direct Cash expense 1,500
      await h.expenseUseCases.recordExpense({
        categoryId: nonSalaryExpCat.id,
        transactionDate: '2026-12-04',
        amountPaise: 150000,
        paymentMethod: 'CASH',
      });

      // Seed schema-valid Wave 3 salary advance (Cash 2,000), Paid Bank Salary (4,000), Unpaid Payroll (3,000)
      await h.conn.runAsync(
        `INSERT INTO employees (
          id, business_id, owner_id, employee_code, full_name, joining_date, status, created_at_utc, updated_at_utc
        ) VALUES ('emp-1', ?, ?, 'EMP-001', 'Raju', '2026-01-01', 'ACTIVE', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');`,
        [biz.id, owner.id]
      );
      await h.conn.runAsync(
        `INSERT INTO salary_advances (
          id, business_id, employee_id, issue_date, payment_method, advance_amount_paise,
          repaid_amount_paise, outstanding_paise, status, created_at_utc, updated_at_utc
        ) VALUES ('adv-1', ?, 'emp-1', '2026-12-04', 'CASH', 200000, 0, 200000, 'CREATED', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z');`,
        [biz.id]
      );
      await h.conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id, direction, payment_method,
          amount_paise, transaction_date, status, created_at_utc
        ) VALUES ('pr-adv-1', ?, ?, 'SALARY_ADVANCE', 'adv-1', 'OUTFLOW', 'CASH', 200000, '2026-12-04', 'POSTED', '2026-12-04T00:00:00Z');`,
        [biz.id, owner.id]
      );

      await h.conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date, status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-dec', ?, ?, 'Dec 2026', '2026-12-01', '2026-12-04', 'PARTIALLY_PAID', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z');`,
        [biz.id, owner.id]
      );
      await h.conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days, overtime_minutes,
          basic_earned_paise, overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
          controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES (
          'pi-1', ?, 'pp-dec', 'emp-1', 'Raju', 'EMP-001', 'MONTHLY', 700000, 0, 0, 5000, 'NONE', 0, 'CALENDAR_DAYS',
          26, 0, 0, 0, 0, 4, 0, 700000, 0, 700000, 0, 0, 0, 0, 0, 700000, 400000,
          'PARTIALLY_PAID', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z'
        );`,
        [biz.id]
      );
      await h.conn.runAsync(
        `INSERT INTO salary_payments (
          id, business_id, payroll_item_id, employee_id, payment_date, payment_method, amount_paise, status, created_at_utc
        ) VALUES ('sp-1', ?, 'pi-1', 'emp-1', '2026-12-04', 'BANK', 400000, 'COMPLETED', '2026-12-04T00:00:00Z');`,
        [biz.id]
      );
      const salaryExpCat = expCats.find((c) => c.systemCode === 'SALARY_PAYMENTS')!;
      await h.conn.runAsync(
        `INSERT INTO expense_transactions (
          id, business_id, owner_id, category_id, salary_payment_id, transaction_date, amount_paise, payment_method,
          description, status, created_at_utc, updated_at_utc
        ) VALUES ('exp-sal-1', ?, ?, ?, 'sp-1', '2026-12-04', 400000, 'BANK', 'Salary installment', 'ACTIVE', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z');`,
        [biz.id, owner.id, salaryExpCat.id]
      );
      await h.conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id, direction, payment_method,
          amount_paise, transaction_date, status, created_at_utc
        ) VALUES ('pr-sal-1', ?, ?, 'EXPENSE', 'exp-sal-1', 'OUTFLOW', 'BANK', 400000, '2026-12-04', 'POSTED', '2026-12-04T00:00:00Z');`,
        [biz.id, owner.id]
      );

      // Inspect TODAY (2026-12-04):
      // Cumulative Physical Cash = 1,000 + 5,000 - 1,500 - 2,000 = 2,500 (250000)
      // Period (Dec 4) Income = 5k + 6k + 2k + 1k = 14,000; Expenses = 1.5k + 4k = 5,500 => Surplus/Net Profit = 8,500 (850000)
      // Payable Salaries = 7,000 - 4,000 = 3,000 (300000)
      const todaySummary = await h.cashUseCases.getCashAndChannelSummary({
        preset: 'TODAY',
        referenceToday: parseBusinessDate('2026-12-04'),
      });
      expect(todaySummary.physicalCashBalancePaise).toBe(toMoneyPaise(250000));
      expect(todaySummary.hasNegativeCashBalance).toBe(false);
      expect(todaySummary.cashBreakdown.cashReceivedPaise).toBe(toMoneyPaise(500000));
      expect(todaySummary.cashBreakdown.cashPaidPaise).toBe(toMoneyPaise(350000)); // 1,500 exp + 2,000 adv
      expect(todaySummary.channels.UPI.inflowsPaise).toBe(toMoneyPaise(600000));
      expect(todaySummary.channels.BANK.inflowsPaise).toBe(toMoneyPaise(200000));
      expect(todaySummary.channels.BANK.outflowsPaise).toBe(toMoneyPaise(400000));
      expect(todaySummary.channels.BANK.netPaise).toBe(toMoneyPaise(-200000));
      expect(todaySummary.channels.CARD.netPaise).toBe(toMoneyPaise(100000));
      expect(todaySummary.finRec.operatingSurplusPaise).toBe(toMoneyPaise(850000));
      expect(todaySummary.finRec.cashBasisNetProfitPaise).toBe(toMoneyPaise(850000));
      expect(todaySummary.finRec.payableSalariesPaise).toBe(toMoneyPaise(300000));

      // Verify THIS_MONTH includes Opening Cash (2026-12-01) in cashBreakdown
      const monthSummary = await h.cashUseCases.getCashAndChannelSummary({
        preset: 'THIS_MONTH',
        referenceToday: parseBusinessDate('2026-12-04'),
      });
      expect(monthSummary.physicalCashBalancePaise).toBe(toMoneyPaise(250000));
      expect(monthSummary.cashBreakdown.openingAndDrawerInflowsPaise).toBe(toMoneyPaise(100000));
      expect(monthSummary.finRec.cashBasisNetProfitPaise).toBe(toMoneyPaise(850000)); // Opening cash excluded

      // Exact parity with F8 IncomeUseCases.getFinRecSummary
      const f8Summary = await h.incomeUseCases.getFinRecSummary({
        asOfDate: parseBusinessDate('2026-12-31'),
        startDate: parseBusinessDate('2026-12-01'),
        endDate: parseBusinessDate('2026-12-31'),
      });
      expect(f8Summary.physicalCashBalancePaise).toBe(monthSummary.physicalCashBalancePaise);
      expect(f8Summary.operatingSurplusPaise).toBe(monthSummary.finRec.operatingSurplusPaise);
      expect(f8Summary.cashBasisNetProfitPaise).toBe(monthSummary.finRec.cashBasisNetProfitPaise);
      expect(f8Summary.payableSalariesPaise).toBe(monthSummary.finRec.payableSalariesPaise);
      expect(f8Summary.channelInflowsPaise).toEqual(monthSummary.incomeChannelInflowsPaise);

      // Inverted custom range validation error
      await expect(
        h.cashUseCases.getCashAndChannelSummary({
          preset: 'CUSTOM',
          startDate: '2026-12-10',
          endDate: '2026-12-01',
        })
      ).rejects.toThrow(ValidationError);
    } finally {
      await h.teardown();
    }
  });

  test('enforces OD-007 closed-month locks, atomic rollback on replacement error, OD-001 archive, and tenant isolation', async () => {
    const h = await setupHarness();
    try {
      const { owner, biz } = await seedPrimaryWorkspace(h);

      const novDeposit = await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 300000,
        adjustmentDate: '2026-11-15',
        notes: 'Nov float',
      });

      // Close November 2026 via SCR-21 PeriodClosingUseCases
      await h.periodClosingUseCases.closeMonth('2026-11', 'Monthly close');

      // New adjustment inside CLOSED month blocked
      await expect(
        h.cashUseCases.recordCashAdjustment({
          adjustmentType: 'OWNER_WITHDRAWAL',
          amountPaise: 10000,
          adjustmentDate: '2026-11-20',
        })
      ).rejects.toThrow(DomainRuleError);

      // Reverse & Replace targeting CLOSED month must roll back cleanly without mutating original row or payment_records
      await expect(
        h.cashUseCases.reverseCashAdjustment(novDeposit.id, {
          reason: 'Try invalid replacement into Nov',
          replacement: {
            adjustmentType: 'OWNER_DEPOSIT',
            amountPaise: 350000,
            adjustmentDate: '2026-11-22',
          },
        })
      ).rejects.toThrow(DomainRuleError);

      const untouched = await h.cashUseCases.getCashAdjustmentDetail(novDeposit.id);
      expect(untouched.status).toBe('ACTIVE');
      const untouchedPay = await h.conn.getFirstAsync<{ status: string }>(
        `SELECT status FROM payment_records WHERE source_id = ?;`,
        [novDeposit.id]
      );
      expect(untouchedPay?.status).toBe('POSTED');

      // Audited reversal without replacement (or into open Dec) succeeds inside closed month
      const reversed = await h.cashUseCases.reverseCashAdjustment(novDeposit.id, {
        reason: 'Recorded wrong amount in closed Nov',
        replacement: {
          adjustmentType: 'OWNER_DEPOSIT',
          amountPaise: 280000,
          adjustmentDate: '2026-12-02',
        },
      });
      expect(reversed.status).toBe('ACTIVE');
      expect(reversed.replacedOriginal?.status).toBe('REVERSED');

      // Reopen Nov allows creating inside Nov again
      await h.periodClosingUseCases.reopenMonth('2026-11', 'Audit correction');
      const novFix = await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'DRAWER_CORRECTION',
        direction: 'OUTFLOW',
        amountPaise: 5000,
        adjustmentDate: '2026-11-25',
      });
      expect(novFix.direction).toBe('OUTFLOW');

      // Tenant isolation: Second business under same owner & second owner
      const biz2 = await h.businessUseCases.createBusiness({
        name: 'Beta Outlet',
        businessType: 'Service',
        currencyCode: 'INR',
      });
      useSessionStore.getState().setActiveBusiness(biz2.id, biz2.name, biz2.currencyCode);
      const biz2Summary = await h.cashUseCases.getCashAndChannelSummary({ preset: 'ALL_TIME' });
      expect(biz2Summary.physicalCashBalancePaise).toBe(toMoneyPaise(0));
      await expect(h.cashUseCases.getCashAdjustmentDetail(novFix.id)).rejects.toThrow(
        TenantIsolationError
      );
      await expect(
        h.cashUseCases.reverseCashAdjustment(novFix.id, { reason: 'Cross business attack' })
      ).rejects.toThrow(TenantIsolationError);

      // Switch to Owner B -> cannot access Business 1 records
      const ownerB = await h.ownerUseCases.createOwner({ displayName: 'Owner Beta' });
      useSessionStore.getState().setActiveOwner(ownerB.id, ownerB.displayName);
      await expect(
        h.cashRepo.listCashAdjustments({ ownerId: ownerB.id, businessId: biz.id })
      ).rejects.toThrow(TenantIsolationError);

      // OD-001 Archived business lock: archive Business 1 and verify write blocked, reads intact
      useSessionStore.getState().setActiveOwner(owner.id, owner.displayName);
      useSessionStore.getState().setActiveBusiness(biz.id, biz.name, biz.currencyCode);
      await h.businessUseCases.archiveBusiness(biz.id);
      // archiveBusiness auto-switches SessionStore away from archived biz; re-bind session for read-only inspection test
      useSessionStore.getState().setActiveBusiness(biz.id, biz.name, biz.currencyCode);
      const archivedList = await h.cashUseCases.listCashAdjustments();
      expect(archivedList.isArchivedBusiness).toBe(true);
      await expect(
        h.cashUseCases.recordCashAdjustment({
          adjustmentType: 'OWNER_DEPOSIT',
          amountPaise: 10000,
          adjustmentDate: '2026-12-04',
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(
        h.cashUseCases.reverseCashAdjustment(novFix.id, { reason: 'Archive test' })
      ).rejects.toThrow(DomainRuleError);
    } finally {
      await h.teardown();
    }
  });
});
