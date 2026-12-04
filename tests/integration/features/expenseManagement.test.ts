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
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import { SALARY_PAYMENTS_SYSTEM_CODE } from '@features/expenses/domain/expensePolicy';
import { SQLiteClosedPeriodRepository } from '@features/expenses/repositories/ClosedPeriodRepository';
import { SQLiteExpenseRepository } from '@features/expenses/repositories/ExpenseRepository';
import { ExpenseUseCases } from '@features/expenses/use-cases/ExpenseUseCases';
import { PeriodClosingUseCases } from '@features/expenses/use-cases/PeriodClosingUseCases';
import { SQLiteIncomeRepository } from '@features/income/repositories/IncomeRepository';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { IncomeUseCases } from '@features/income/use-cases/IncomeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { ApplicationSettingsRepository } from '@features/settings/repositories/ApplicationSettingsRepository';
import { SecurityAndSettingsUseCases } from '@features/settings/use-cases/SecurityAndSettingsUseCases';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { BiometricAuthPort } from '@infra/security/BiometricAuthService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

class DummySecureStore implements SecureKeyStorePort {
  private readonly map = new Map<string, string>();
  async getItemAsync(k: string) {
    return this.map.get(k) ?? null;
  }
  async setItemAsync(k: string, v: string) {
    this.map.set(k, v);
  }
  async deleteItemAsync(k: string) {
    this.map.delete(k);
  }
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_expense_test_'));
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
  const existsSpy = jest.spyOn(fsPort, 'exists');
  const attachmentStorage = new LocalAttachmentStorageService(
    tmpDir,
    fsPort,
    cryptoProvider,
    async (uri) => new Uint8Array(fs.readFileSync(uri))
  ).withByteWriter(async (targetUri, bytes) => {
    fs.mkdirSync(path.dirname(targetUri), { recursive: true });
    fs.writeFileSync(targetUri, bytes);
  });
  const verifyAttachmentSpy = jest.spyOn(attachmentStorage, 'verifyAttachment');

  const ownerRepo = new SQLiteOwnerRepository(conn, txManager);
  const businessRepo = new SQLiteBusinessRepository(conn, txManager, random16);
  const categoryRepo = new SQLiteCategoryRepository(conn, txManager);
  const employeeRepo = new SQLiteEmployeeRepository(conn, txManager);
  const incomeRepo = new SQLiteIncomeRepository(conn, txManager);
  const expenseRepo = new SQLiteExpenseRepository(conn, txManager);
  const closedPeriodRepo = new SQLiteClosedPeriodRepository(conn, txManager);
  const settingsRepo = new ApplicationSettingsRepository(conn, txManager);

  const dummyBiometrics: BiometricAuthPort = {
    getCapability: async () => ({
      hasHardware: false,
      isEnrolled: false,
      available: false,
    }),
    authenticate: async () => ({ success: false, reason: 'NOT_AVAILABLE' }),
  };

  const ownerUseCases = new OwnerUseCases(ownerRepo, businessRepo, undefined, random16);
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);
  const incomeUseCases = new IncomeUseCases(incomeRepo, categoryRepo, attachmentStorage, random16);
  const expenseUseCases = new ExpenseUseCases(
    expenseRepo,
    categoryRepo,
    attachmentStorage,
    random16
  );
  const periodClosingUseCases = new PeriodClosingUseCases(closedPeriodRepo, random16);
  const securityUseCases = new SecurityAndSettingsUseCases(
    new DummySecureStore(),
    cryptoProvider,
    dummyBiometrics,
    settingsRepo,
    categoryRepo,
    conn,
    txManager
  );

  useSessionStore.getState().resetSessionState();

  return {
    tmpDir,
    conn,
    txManager,
    expenseRepo,
    closedPeriodRepo,
    existsSpy,
    verifyAttachmentSpy,
    attachmentStorage,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    incomeUseCases,
    expenseUseCases,
    periodClosingUseCases,
    securityUseCases,
    async teardown() {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      useSessionStore.getState().resetSessionState();
    },
  };
}

async function seedPrimaryWorkspace(h: Awaited<ReturnType<typeof setupHarness>>) {
  const owner = await h.ownerUseCases.createOwner({ displayName: 'Owner Alpha' });
  useSessionStore.getState().setActiveOwner(owner.id, owner.displayName);

  const biz = await h.businessUseCases.createBusiness({
    name: 'Alpha Stores',
    businessType: 'Retail',
    currencyCode: 'INR',
  });
  useSessionStore.getState().setActiveBusiness(biz.id, biz.name, biz.currencyCode);

  const expCats = await h.expenseUseCases.listExpenseCategories();
  const incCats = await h.incomeUseCases.listIncomeCategories();
  const elecCat = expCats.find((c) => c.name.includes('Electricity')) ?? expCats[0];
  const rentCat = expCats.find((c) => c.name.includes('Rent')) ?? expCats[1];
  const salaryCat = expCats.find((c) => c.systemCode === SALARY_PAYMENTS_SYSTEM_CODE)!;
  const salesCat = incCats[0];

  return { owner, biz, elecCat, rentCat, salaryCat, salesCat };
}

describe('Feature 9 — Expense Management & Month Closing Integration Tests', () => {
  test('AC-EXPENSE-001 & FIN-REC-001: records all 4 channels with atomic OUTFLOW dual-write and reconciles physical cash vs surplus', async () => {
    const h = await setupHarness();
    try {
      const { elecCat, rentCat, salesCat } = await seedPrimaryWorkspace(h);

      // Seed 10,000 Cash sale and 5,000 UPI sale via Feature 8 Income
      await h.incomeUseCases.recordIncome({
        categoryId: salesCat.id,
        transactionDate: '2026-12-01',
        amountPaise: 1000000,
        paymentMethod: 'CASH',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: salesCat.id,
        transactionDate: '2026-12-01',
        amountPaise: 500000,
        paymentMethod: 'UPI',
      });

      // Record 1,800 Cash Electricity expense (AC-EXPENSE-001)
      const cashExp = await h.expenseUseCases.recordExpense({
        categoryId: elecCat.id,
        transactionDate: '2026-12-02',
        amountPaise: 180000,
        paymentMethod: 'CASH',
        vendorName: 'BESCOM',
        description: 'Monthly meter bill',
      });
      // Record UPI, BANK, CARD expenses
      const upiExp = await h.expenseUseCases.recordExpense({
        categoryId: rentCat.id,
        transactionDate: '2026-12-02',
        amountPaise: 220000,
        paymentMethod: 'UPI',
        vendorName: 'Landlord',
      });
      const bankExp = await h.expenseUseCases.recordExpense({
        categoryId: elecCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 100000,
        paymentMethod: 'BANK',
      });
      const cardExp = await h.expenseUseCases.recordExpense({
        categoryId: rentCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 50000,
        paymentMethod: 'CARD',
      });

      expect(cashExp.detail.paymentMethod).toBe('CASH');
      expect(upiExp.detail.paymentMethod).toBe('UPI');
      expect(bankExp.detail.paymentMethod).toBe('BANK');
      expect(cardExp.detail.paymentMethod).toBe('CARD');

      const payRows = await h.conn.getAllAsync<{
        source_id: string;
        direction: string;
        payment_method: string;
        amount_paise: number;
        status: string;
      }>(
        `SELECT source_id, direction, payment_method, amount_paise, status
         FROM payment_records WHERE source_type = 'EXPENSE';`
      );
      expect(payRows).toHaveLength(4);
      expect(payRows.every((p) => p.direction === 'OUTFLOW' && p.status === 'POSTED')).toBe(true);

      // uq_payrec_source_posted blocks duplicate active payment_record for same expense
      await expect(
        h.conn.runAsync(
          `INSERT INTO payment_records (
            id, business_id, owner_id, source_type, source_id, direction,
            payment_method, amount_paise, transaction_date, status, created_at_utc
          ) VALUES (?, ?, ?, 'EXPENSE', ?, 'OUTFLOW', 'CASH', 100, '2026-12-02', 'POSTED', '2026-12-02T00:00:00Z');`,
          ['dup-pay-id', cashExp.detail.businessId, cashExp.detail.ownerId, cashExp.detail.id]
        )
      ).rejects.toThrow();

      const metrics = await h.incomeUseCases.getFinRecSummary({
        asOfDate: parseBusinessDate('2026-12-04'),
      });
      // Physical Cash Balance = 10,000 - 1,800 = 8,200 (820,000 paise); UPI/BANK/CARD never move drawer cash
      expect(metrics.physicalCashBalancePaise).toBe(toMoneyPaise(820000));
      expect(metrics.channelNetPaise.upiPaise).toBe(toMoneyPaise(280000)); // 5,000 - 2,200
      expect(metrics.channelNetPaise.bankPaise).toBe(toMoneyPaise(-100000));
      expect(metrics.channelNetPaise.cardPaise).toBe(toMoneyPaise(-50000));
      expect(metrics.totalActiveIncomePaise).toBe(toMoneyPaise(1500000));
      expect(metrics.nonSalaryExpensePaise).toBe(toMoneyPaise(550000));
      expect(metrics.operatingSurplusPaise).toBe(toMoneyPaise(950000));
      expect(metrics.cashBasisNetProfitPaise).toBe(toMoneyPaise(950000));
    } finally {
      await h.teardown();
    }
  });

  test('AC-EXPENSE-002 & FR-EXPENSE-003: protects SALARY_PAYMENTS category & blocks edit, delete, and reversal of payroll-linked expenses', async () => {
    const h = await setupHarness();
    try {
      const { owner, biz, elecCat, salaryCat } = await seedPrimaryWorkspace(h);
      const emp = await h.employeeUseCases.createEmployee({
        employeeCode: 'EMP-01',
        fullName: 'Ravi Kumar',
        joiningDate: '2026-01-01',
      });

      // Manual expense against SALARY_PAYMENTS category must be blocked
      await expect(
        h.expenseUseCases.recordExpense({
          categoryId: salaryCat.id,
          transactionDate: '2026-12-02',
          amountPaise: 500000,
          paymentMethod: 'BANK',
        })
      ).rejects.toThrow(DomainRuleError);

      // Protected SALARY_PAYMENTS cannot be renamed or disabled
      await expect(
        h.expenseUseCases.renameExpenseCategory(salaryCat.id, 'Wages Custom')
      ).rejects.toThrow(DomainRuleError);
      await expect(
        h.expenseUseCases.setExpenseCategoryStatus(salaryCat.id, 'INACTIVE')
      ).rejects.toThrow(DomainRuleError);

      // Custom category CRUD + duplicate block
      const custom = await h.expenseUseCases.createExpenseCategory('Fuel & Courier');
      expect(custom.name).toBe('Fuel & Courier');
      await h.expenseUseCases.renameExpenseCategory(custom.id, 'Local Delivery');
      await h.expenseUseCases.setExpenseCategoryStatus(custom.id, 'INACTIVE');
      await expect(
        h.expenseUseCases.recordExpense({
          categoryId: custom.id,
          transactionDate: '2026-12-02',
          amountPaise: 12000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);

      // Seed Wave-3 style payroll run + salary_payment + linked expense_transactions row
      const now = '2026-12-03T10:00:00.000Z';
      await h.conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-1', ?, ?, '2026-11', '2026-11-01', '2026-11-30', 'PARTIALLY_PAID', ?, ?, ?);`,
        [biz.id, owner.id, now, now, now]
      );
      await h.conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id,
          employee_name_snapshot, employee_code_snapshot, salary_type_snapshot,
          base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot,
          proration_basis_snapshot, present_days, absent_days, half_days, paid_leave_days,
          unpaid_leave_days, holiday_days, overtime_minutes, basic_earned_paise, overtime_pay_paise,
          gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
          controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise,
          net_payable_paise, paid_paise, status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES (
          'pi-1', ?, 'pp-1', ?, 'Ravi Kumar', 'EMP-01', 'MONTHLY',
          2000000, 0, 0, 5000, 'NONE', 0, 'CALENDAR_DAYS',
          26, 0, 0, 0, 0, 4, 0, 2000000, 0, 2000000, 0, 0, 0, 0, 0,
          2000000, 1200000, 'PARTIALLY_PAID', ?, ?, ?
        );`,
        [biz.id, emp.id, now, now, now]
      );
      await h.conn.runAsync(
        `INSERT INTO salary_payments (
          id, business_id, payroll_item_id, employee_id, payment_date, payment_method,
          amount_paise, reference_no, notes, status, created_at_utc
        ) VALUES ('salpay-1', ?, 'pi-1', ?, '2026-12-03', 'BANK', 1200000, 'NEFT-1', 'Nov salary part', 'COMPLETED', ?);`,
        [biz.id, emp.id, now]
      );
      await h.conn.runAsync(
        `INSERT INTO expense_transactions (
          id, business_id, owner_id, category_id, salary_payment_id, transaction_date,
          amount_paise, payment_method, vendor_name, description, status, created_at_utc, updated_at_utc
        ) VALUES ('exp-sal-1', ?, ?, ?, 'salpay-1', '2026-12-03', 1200000, 'BANK', 'Ravi Kumar', 'Salary payout', 'ACTIVE', ?, ?);`,
        [biz.id, owner.id, salaryCat.id, now, now]
      );
      await h.conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id, direction,
          payment_method, amount_paise, transaction_date, status, created_at_utc
        ) VALUES ('pay-sal-1', ?, ?, 'EXPENSE', 'exp-sal-1', 'OUTFLOW', 'BANK', 1200000, '2026-12-03', 'POSTED', ?);`,
        [biz.id, owner.id, now]
      );

      const list = await h.expenseUseCases.listExpenses({ salaryLinkedOnly: true });
      expect(list.items).toHaveLength(1);
      expect(list.items[0].isSalaryLinked).toBe(true);

      // Direct edit, delete, and reversal all blocked
      await expect(
        h.expenseUseCases.updateExpense('exp-sal-1', {
          categoryId: elecCat.id,
          transactionDate: '2026-12-03',
          amountPaise: 50000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(h.expenseUseCases.deleteExpense('exp-sal-1')).rejects.toThrow(DomainRuleError);
      await expect(
        h.expenseUseCases.reverseExpense('exp-sal-1', 'Attempt override')
      ).rejects.toThrow(DomainRuleError);

      // FIN-REC-001 counts paid salary under paidSalaryExpensePaise and remaining under payableSalariesPaise
      const summary = await h.incomeUseCases.getFinRecSummary({
        asOfDate: parseBusinessDate('2026-12-04'),
      });
      expect(summary.paidSalaryExpensePaise).toBe(toMoneyPaise(1200000));
      expect(summary.payableSalariesPaise).toBe(toMoneyPaise(800000));
    } finally {
      await h.teardown();
    }
  });

  test('open-period edit & delete update payment_records atomically and manage private receipts post-commit', async () => {
    const h = await setupHarness();
    try {
      const { elecCat, rentCat } = await seedPrimaryWorkspace(h);
      const receipt1Path = path.join(h.tmpDir, 'bill1.txt');
      const receipt2Path = path.join(h.tmpDir, 'bill2.txt');
      fs.writeFileSync(receipt1Path, 'Invoice #001 amount 1500');
      fs.writeFileSync(receipt2Path, 'Invoice #002 amount 2400');

      const created = await h.expenseUseCases.recordExpense({
        categoryId: elecCat.id,
        transactionDate: '2026-12-02',
        amountPaise: 150000,
        paymentMethod: 'CASH',
        vendorName: 'Vendor A',
        attachmentCandidate: {
          sourceUri: receipt1Path,
          mimeType: 'text/plain',
          fileName: 'bill1.txt',
        },
      });
      const firstStoredAbs = h.attachmentStorage.resolveAbsolutePath(
        created.detail.attachment!.relativePath
      );
      expect(fs.existsSync(firstStoredAbs)).toBe(true);

      const check1 = await h.expenseUseCases.verifyExpenseAttachment({
        expenseId: created.detail.id,
      });
      expect(check1.status).toBe('VERIFIED');

      // Non-blocking fallback for unsupported MIME saves expense with warning
      const badAttachment = await h.expenseUseCases.recordExpense({
        categoryId: rentCat.id,
        transactionDate: '2026-12-02',
        amountPaise: 100000,
        paymentMethod: 'UPI',
        attachmentCandidate: {
          sourceUri: receipt2Path,
          mimeType: 'application/x-msdownload',
          fileName: 'bad.exe',
        },
      });
      expect(badAttachment.attachmentWarning).toBeTruthy();
      expect(badAttachment.detail.attachment).toBeNull();

      // Edit amount, method, category, and replace attachment
      const edited = await h.expenseUseCases.updateExpense(created.detail.id, {
        categoryId: rentCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 240000,
        paymentMethod: 'UPI',
        vendorName: 'Vendor B',
        description: 'Corrected method to UPI',
        attachmentMode: 'REPLACE',
        attachmentCandidate: {
          sourceUri: receipt2Path,
          mimeType: 'text/plain',
          fileName: 'bill2.txt',
        },
      });
      expect(edited.detail.amountPaise).toBe(toMoneyPaise(240000));
      expect(edited.detail.paymentMethod).toBe('UPI');
      expect(fs.existsSync(firstStoredAbs)).toBe(false);
      const secondStoredAbs = h.attachmentStorage.resolveAbsolutePath(
        edited.detail.attachment!.relativePath
      );
      expect(fs.existsSync(secondStoredAbs)).toBe(true);

      // Tamper stored file -> CORRUPTED
      fs.writeFileSync(secondStoredAbs, 'tampered bytes');
      const corrupted = await h.expenseUseCases.verifyExpenseAttachment({
        expenseId: created.detail.id,
      });
      expect(corrupted.status).toBe('CORRUPTED');

      // Open-period delete marks DELETED, reverses payment_records, removes receipt file
      await h.expenseUseCases.deleteExpense(created.detail.id);
      expect(fs.existsSync(secondStoredAbs)).toBe(false);
      await expect(h.expenseUseCases.getExpenseDetail(created.detail.id)).rejects.toThrow(
        DomainRuleError
      );
    } finally {
      await h.teardown();
    }
  });

  test('OD-007 Option B: initial close skips unlock logs, locks Expenses & Income, controlled unlock/reclose audit trail, and Reverse & Replace', async () => {
    const h = await setupHarness();
    try {
      const { biz, elecCat, rentCat, salesCat } = await seedPrimaryWorkspace(h);

      // Default open month allows Expense & Income writes
      const novExp = await h.expenseUseCases.recordExpense({
        categoryId: elecCat.id,
        transactionDate: '2026-11-15',
        amountPaise: 180000,
        paymentMethod: 'CASH',
        vendorName: 'Nov Power',
      });
      await h.incomeUseCases.recordIncome({
        categoryId: salesCat.id,
        transactionDate: '2026-11-20',
        amountPaise: 400000,
        paymentMethod: 'CASH',
      });

      // Reopen on unclosed month fails
      await expect(h.periodClosingUseCases.reopenMonth('2026-11', 'Need fix')).rejects.toThrow(
        DomainRuleError
      );

      // Initial Close Month creates CLOSED row and writes ZERO rows in period_unlock_logs
      const initialClose = await h.periodClosingUseCases.closeMonth(
        '2026-11',
        'November monthly closing'
      );
      expect(initialClose.status).toBe('CLOSED');
      expect(initialClose.logs).toHaveLength(0);

      // Double close of already CLOSED month rejects
      await expect(h.periodClosingUseCases.closeMonth('2026-11', 'Again')).rejects.toThrow(
        DomainRuleError
      );

      // Direct creates, edits, deletes & cross-month moves into 2026-11 fail for BOTH Expenses and Income
      await expect(
        h.expenseUseCases.recordExpense({
          categoryId: elecCat.id,
          transactionDate: '2026-11-25',
          amountPaise: 50000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(
        h.expenseUseCases.updateExpense(novExp.detail.id, {
          categoryId: elecCat.id,
          transactionDate: '2026-11-15',
          amountPaise: 190000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(h.expenseUseCases.deleteExpense(novExp.detail.id)).rejects.toThrow(
        DomainRuleError
      );
      await expect(
        h.incomeUseCases.recordIncome({
          categoryId: salesCat.id,
          transactionDate: '2026-11-28',
          amountPaise: 100000,
          paymentMethod: 'UPI',
        })
      ).rejects.toThrow(DomainRuleError);

      // Moving an open Dec expense back into closed Nov is also rejected
      const decExp = await h.expenseUseCases.recordExpense({
        categoryId: elecCat.id,
        transactionDate: '2026-12-01',
        amountPaise: 90000,
        paymentMethod: 'CASH',
      });
      await expect(
        h.expenseUseCases.updateExpense(decExp.detail.id, {
          categoryId: elecCat.id,
          transactionDate: '2026-11-29',
          amountPaise: 90000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);

      // Reverse & Replace inside closed Nov with closed replacement date fails; open Dec replacement date succeeds atomically
      await expect(
        h.expenseUseCases.reverseExpense(novExp.detail.id, 'Posted wrong amount', {
          categoryId: rentCat.id,
          transactionDate: '2026-11-16',
          amountPaise: 160000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);

      const replaced = await h.expenseUseCases.reverseExpense(
        novExp.detail.id,
        'Reclassified to Dec adjustment',
        {
          categoryId: rentCat.id,
          transactionDate: '2026-12-02',
          amountPaise: 160000,
          paymentMethod: 'UPI',
          vendorName: 'Corrected Power',
        }
      );
      expect(replaced.detail.reversesId).toBe(novExp.detail.id);
      const origDetail = await h.expenseUseCases.getExpenseDetail(novExp.detail.id);
      expect(origDetail.status).toBe('REVERSED');
      expect(origDetail.replacementRecord?.id).toBe(replaced.detail.id);

      // Reopen with blank reason fails
      await expect(h.periodClosingUseCases.reopenMonth('2026-11', '   ')).rejects.toThrow(
        ValidationError
      );

      // Controlled Reopen writes REOPENED log & unlocks Nov writes
      const reopened = await h.periodClosingUseCases.reopenMonth(
        '2026-11',
        'Late courier invoice adjustment'
      );
      expect(reopened.status).toBe('REOPENED');
      expect(reopened.logs).toHaveLength(1);
      expect(reopened.logs[0].action).toBe('REOPENED');
      expect(reopened.logs[0].reason).toBe('Late courier invoice adjustment');

      // Double reopen fails
      await expect(
        h.periodClosingUseCases.reopenMonth('2026-11', 'Second reopen')
      ).rejects.toThrow(DomainRuleError);

      // Month is open again for edits/new records
      const lateNov = await h.expenseUseCases.recordExpense({
        categoryId: rentCat.id,
        transactionDate: '2026-11-29',
        amountPaise: 75000,
        paymentMethod: 'UPI',
      });
      expect(lateNov.detail.isClosedMonth).toBe(false);

      // Reclose records RECLOSED log and preserves full unlock audit trail
      const reclosed = await h.periodClosingUseCases.closeMonth(
        '2026-11',
        'Re-closed after courier entry'
      );
      expect(reclosed.status).toBe('CLOSED');
      expect(reclosed.logs.map((l) => l.action)).toEqual(['RECLOSED', 'REOPENED']);

      // Repeated Reopen + Reclose preserves complete chronological audit history
      await h.periodClosingUseCases.reopenMonth('2026-11', 'Second audit correction');
      const finalClose = await h.periodClosingUseCases.closeMonth('2026-11', 'Final sign-off');
      expect(finalClose.logs.map((l) => l.action)).toEqual([
        'RECLOSED',
        'REOPENED',
        'RECLOSED',
        'REOPENED',
      ]);

      // DB-level CHECK verification inside period_unlock_logs
      const logActions = await h.conn.getAllAsync<{ action: string }>(
        'SELECT action FROM period_unlock_logs WHERE business_id = ?;',
        [biz.id]
      );
      expect(logActions).toHaveLength(4);
      expect(logActions.every((a) => a.action === 'REOPENED' || a.action === 'RECLOSED')).toBe(
        true
      );
    } finally {
      await h.teardown();
    }
  });

  test('enforces strict multi-owner & multi-business isolation, zero FS probe on unauthorized verify, rollback cleanup, and OD-001 archived read-only', async () => {
    const h = await setupHarness();
    try {
      const { owner: ownerA, biz: bizA1, elecCat: elecA1 } = await seedPrimaryWorkspace(h);
      const bizA2 = await h.businessUseCases.createBusiness({
        name: 'Alpha Bakery',
        businessType: 'Bakery',
        currencyCode: 'INR',
        activateImmediately: false,
      });

      const receiptPath = path.join(h.tmpDir, 'alpha_receipt.txt');
      fs.writeFileSync(receiptPath, 'Alpha receipt content');
      const savedA1 = await h.expenseUseCases.recordExpense({
        categoryId: elecA1.id,
        transactionDate: '2026-12-03',
        amountPaise: 95000,
        paymentMethod: 'CASH',
        attachmentCandidate: {
          sourceUri: receiptPath,
          mimeType: 'text/plain',
          fileName: 'alpha_receipt.txt',
        },
      });
      await h.periodClosingUseCases.closeMonth('2026-10', 'Oct closed in A1');

      // Switch to same-owner second business A2
      useSessionStore.getState().setActiveBusiness(bizA2.id, bizA2.name, bizA2.currencyCode);
      expect((await h.expenseUseCases.listExpenses()).items).toHaveLength(0);
      expect(await h.periodClosingUseCases.listClosedMonths()).toEqual([]);
      await expect(h.expenseUseCases.getExpenseDetail(savedA1.detail.id)).rejects.toThrow(
        DomainRuleError
      );
      // Cannot record an expense in A2 using A1's category ID
      await expect(
        h.expenseUseCases.recordExpense({
          categoryId: elecA1.id,
          transactionDate: '2026-12-03',
          amountPaise: 10000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);

      // Cross-business verifyExpenseAttachment must reject BEFORE touching filesystem
      h.existsSpy.mockClear();
      h.verifyAttachmentSpy.mockClear();
      await expect(
        h.expenseUseCases.verifyExpenseAttachment({
          expenseId: savedA1.detail.id,
          attachmentId: savedA1.detail.attachment!.id,
        })
      ).rejects.toThrow(TenantIsolationError);
      expect(h.existsSpy).not.toHaveBeenCalled();
      expect(h.verifyAttachmentSpy).not.toHaveBeenCalled();

      // Switch to Owner B -> Biz B1
      const ownerB = await h.ownerUseCases.createOwner({ displayName: 'Owner Beta' });
      useSessionStore.getState().setActiveOwner(ownerB.id, ownerB.displayName);
      const bizB1 = await h.businessUseCases.createBusiness({
        name: 'Beta Clinic',
        businessType: 'Healthcare',
        currencyCode: 'INR',
      });
      useSessionStore.getState().setActiveBusiness(bizB1.id, bizB1.name, bizB1.currencyCode);

      h.existsSpy.mockClear();
      await expect(
        h.expenseUseCases.verifyExpenseAttachment({ expenseId: savedA1.detail.id })
      ).rejects.toThrow(TenantIsolationError);
      expect(h.existsSpy).not.toHaveBeenCalled();

      // Rollback cleanup test when DB write fails after attachment staged
      useSessionStore.getState().setActiveOwner(ownerA.id, ownerA.displayName);
      useSessionStore.getState().setActiveBusiness(bizA1.id, bizA1.name, bizA1.currencyCode);
      const filesBeforeFail = fs.readdirSync(path.join(h.tmpDir, 'attachments', bizA1.id));
      await expect(
        h.expenseUseCases.recordExpense({
          categoryId: elecA1.id,
          transactionDate: '2026-10-12', // Closed month -> DB throws after staging attachment
          amountPaise: 45000,
          paymentMethod: 'CASH',
          attachmentCandidate: {
            sourceUri: receiptPath,
            mimeType: 'text/plain',
            fileName: 'should_clean_up.txt',
          },
        })
      ).rejects.toThrow(DomainRuleError);
      const filesAfterFail = fs.readdirSync(path.join(h.tmpDir, 'attachments', bizA1.id));
      expect(filesAfterFail).toEqual(filesBeforeFail);

      // OD-001: Archiving A1 makes expenses, expense categories, and month close/reopen read-only
      await h.businessUseCases.archiveBusiness(bizA1.id);
      useSessionStore.getState().setActiveBusiness(bizA1.id, bizA1.name, bizA1.currencyCode);
      const listArchived = await h.expenseUseCases.listExpenses();
      expect(listArchived.isArchivedBusiness).toBe(true);
      await expect(
        h.expenseUseCases.recordExpense({
          categoryId: elecA1.id,
          transactionDate: '2026-12-03',
          amountPaise: 10000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(
        h.periodClosingUseCases.closeMonth('2026-11', 'Blocked on archived biz')
      ).rejects.toThrow(DomainRuleError);
      await expect(
        h.periodClosingUseCases.reopenMonth('2026-10', 'Blocked on archived biz')
      ).rejects.toThrow(DomainRuleError);
    } finally {
      await h.teardown();
    }
  });
});
