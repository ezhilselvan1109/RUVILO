import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
import { SQLiteCategoryRepository } from '@features/business/repositories/CategoryRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import { SQLiteIncomeRepository } from '@features/income/repositories/IncomeRepository';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { IncomeUseCases } from '@features/income/use-cases/IncomeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { ApplicationSettingsRepository } from '@features/settings/repositories/ApplicationSettingsRepository';
import { SecurityAndSettingsUseCases } from '@features/settings/use-cases/SecurityAndSettingsUseCases';
import type { SecureKeyStorePort } from '@database/types';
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_income_test_'));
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
  const incomeRepo = new SQLiteIncomeRepository(conn, txManager);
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
    incomeRepo,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    incomeUseCases,
    securityUseCases,
    async cleanup() {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

describe('Feature 8 — Income Management Integration (SQLite, Attachments, OD-007, FIN-REC-001, Isolation)', () => {
  test('AC-INCOME-001: records categorized UPI income with SHA-256 app-private receipt without altering Physical Cash Balance', async () => {
    const h = await setupHarness();
    try {
      await h.ownerUseCases.createOwner({ displayName: 'Owner Inc' });
      await h.businessUseCases.createBusiness({ name: 'Arjun Mart', businessType: 'Retail Shop' });

      const categories = await h.incomeUseCases.listIncomeCategories();
      const dailySales = categories.find((c) => c.name === 'Daily Counter Sales');
      expect(dailySales).toBeDefined();

      const srcReceiptPath = path.join(h.tmpDir, 'source_upi_slip.png');
      const receiptBytes = Buffer.from('fake-png-receipt-binary-data-1234');
      fs.writeFileSync(srcReceiptPath, receiptBytes);
      const expectedSha = crypto.createHash('sha256').update(receiptBytes).digest('hex');

      const saved = await h.incomeUseCases.recordIncome({
        categoryId: dailySales!.id,
        transactionDate: '2026-12-03',
        amountPaise: 350000, // Rs 3,500.00
        paymentMethod: 'UPI',
        referenceNo: 'UPI-7788',
        description: 'Evening counter QR',
        attachmentCandidate: {
          sourceUri: srcReceiptPath,
          mimeType: 'image/png',
          fileName: 'source_upi_slip.png',
        },
      });

      expect(saved.attachmentWarning).toBeNull();
      expect(saved.detail.status).toBe('ACTIVE');
      expect(saved.detail.attachment?.sha256Hex).toBe(expectedSha);
      const storedAbs = h.incomeUseCases.resolveAttachmentUri(saved.detail.attachment!.relativePath);
      expect(fs.existsSync(storedAbs)).toBe(true);

      const summary = await h.incomeUseCases.getFinRecSummary();
      expect(summary.physicalCashBalancePaise).toBe(toMoneyPaise(0));
      expect(summary.channelInflowsPaise.upiPaise).toBe(toMoneyPaise(350000));
      expect(summary.totalActiveIncomePaise).toBe(toMoneyPaise(350000));
      expect(summary.cashBasisNetProfitPaise).toBe(toMoneyPaise(350000));
    } finally {
      await h.cleanup();
    }
  });

  test('AC-INCOME-002 & OD-007: supports open-month edit & soft-delete while blocking closed-period edits and supporting auditable reversal + replacement', async () => {
    const h = await setupHarness();
    try {
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Owner Close' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Spice Corner',
        businessType: 'Restaurant',
      });
      const [salesCat] = await h.incomeUseCases.listIncomeCategories();

      // 1. Open month entry: Rs 1,000 Cash -> edit to Rs 1,250 Cash -> Cash Balance +250
      const openSaved = await h.incomeUseCases.recordIncome({
        categoryId: salesCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 100000,
        paymentMethod: 'CASH',
        description: 'Morning counter',
      });
      expect((await h.incomeUseCases.getFinRecSummary()).physicalCashBalancePaise).toBe(
        toMoneyPaise(100000)
      );

      await h.incomeUseCases.updateIncome(openSaved.detail.id, {
        categoryId: salesCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 125000,
        paymentMethod: 'CASH',
        description: 'Corrected open-month drawer',
      });
      expect((await h.incomeUseCases.getFinRecSummary()).physicalCashBalancePaise).toBe(
        toMoneyPaise(125000)
      );

      // 2. Record November entry + attachment, then explicitly close 2026-11
      const novSrc = path.join(h.tmpDir, 'nov_bill.png');
      fs.writeFileSync(novSrc, Buffer.from('nov-bill'));
      const novSaved = await h.incomeUseCases.recordIncome({
        categoryId: salesCat.id,
        transactionDate: '2026-11-15',
        amountPaise: 400000,
        paymentMethod: 'BANK',
        referenceNo: 'NEFT-11',
        attachmentCandidate: { sourceUri: novSrc, mimeType: 'image/png', fileName: 'nov_bill.png' },
      });

      const ts = '2026-12-01T00:00:00.000Z';
      await h.conn.runAsync(
        `INSERT INTO closed_periods (id, business_id, owner_id, period_month, status, closed_at_utc)
         VALUES ('cp-nov', ?, ?, '2026-11', 'CLOSED', ?);`,
        [biz.id, owner.id, ts]
      );

      // Direct create into 2026-11, direct edit, and direct delete MUST be blocked under OD-007
      await expect(
        h.incomeUseCases.recordIncome({
          categoryId: salesCat.id,
          transactionDate: '2026-11-20',
          amountPaise: 50000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);

      await expect(
        h.incomeUseCases.updateIncome(novSaved.detail.id, {
          categoryId: salesCat.id,
          transactionDate: '2026-11-15',
          amountPaise: 450000,
          paymentMethod: 'BANK',
        })
      ).rejects.toThrow(DomainRuleError);

      await expect(
        h.incomeUseCases.updateIncome(openSaved.detail.id, {
          categoryId: salesCat.id,
          transactionDate: '2026-11-25',
          amountPaise: 125000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);

      await expect(h.incomeUseCases.deleteIncome(novSaved.detail.id)).rejects.toThrow(DomainRuleError);

      // 3. Controlled Reversal + Replacement into open 2026-12 links reverses_id cleanly
      const reversedOutcome = await h.incomeUseCases.reverseIncome(
        novSaved.detail.id,
        'Bounced cheque adjusted in December',
        {
          categoryId: salesCat.id,
          transactionDate: '2026-12-03',
          amountPaise: 380000,
          paymentMethod: 'BANK',
          description: 'Cleared Bank transfer replacement',
        }
      );

      expect(reversedOutcome.detail.replacedOriginal?.id).toBe(novSaved.detail.id);
      expect(reversedOutcome.detail.reversesId).toBe(novSaved.detail.id);

      const originalReloaded = await h.incomeUseCases.getIncomeDetail(novSaved.detail.id);
      expect(originalReloaded.status).toBe('REVERSED');
      expect(originalReloaded.reversalReason).toBe('Bounced cheque adjusted in December');
      expect(originalReloaded.replacementRecord?.id).toBe(reversedOutcome.detail.id);

      // Total active income = 1,250 (openSaved) + 3,800 (replacement) = 5,050; Cash remains 1,250
      const postRevMetrics = await h.incomeUseCases.getFinRecSummary();
      expect(postRevMetrics.totalActiveIncomePaise).toBe(toMoneyPaise(505000));
      expect(postRevMetrics.physicalCashBalancePaise).toBe(toMoneyPaise(125000));
      expect(postRevMetrics.channelInflowsPaise.bankPaise).toBe(toMoneyPaise(380000));

      // 4. Delete open-month entry cleans up payment_records, income_transactions & attachment file
      const openAttSrc = path.join(h.tmpDir, 'open_att.pdf');
      fs.writeFileSync(openAttSrc, Buffer.from('%PDF-1.4 sample'));
      const openWithAtt = await h.incomeUseCases.recordIncome({
        categoryId: salesCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 50000,
        paymentMethod: 'CASH',
        attachmentCandidate: {
          sourceUri: openAttSrc,
          mimeType: 'application/pdf',
          fileName: 'open_att.pdf',
        },
      });
      const attAbsPath = h.incomeUseCases.resolveAttachmentUri(
        openWithAtt.detail.attachment!.relativePath
      );
      expect(fs.existsSync(attAbsPath)).toBe(true);

      await h.incomeUseCases.deleteIncome(openWithAtt.detail.id);
      await expect(h.incomeUseCases.getIncomeDetail(openWithAtt.detail.id)).rejects.toThrow(
        DomainRuleError
      );
      expect(fs.existsSync(attAbsPath)).toBe(false);
      expect((await h.incomeUseCases.getFinRecSummary()).physicalCashBalancePaise).toBe(
        toMoneyPaise(125000)
      );
    } finally {
      await h.cleanup();
    }
  });

  test('FR-INCOME-001 & FR-INCOME-003: warns safely when attachment fails, manages categories per business, rolls back on SQLite fault, and verifies FIN-REC-001 report boundaries', async () => {
    const h = await setupHarness();
    try {
      const ownerA = await h.ownerUseCases.createOwner({ displayName: 'Owner A' });
      const bizA1 = await h.businessUseCases.createBusiness({ name: 'Store 1', businessType: 'Retail' });
      const bizA2 = await h.businessUseCases.createBusiness({
        name: 'Store 2',
        businessType: 'Retail',
        activateImmediately: false,
      });

      // Custom category in Store 1 is isolated from Store 2 + rejects duplicate names
      const cateringCat = await h.incomeUseCases.createIncomeCategory('Catering');
      await expect(h.incomeUseCases.createIncomeCategory('catering')).rejects.toThrow(ValidationError);

      await h.businessUseCases.switchActiveBusiness(bizA2.id);
      const store2Cats = await h.incomeUseCases.listIncomeCategories();
      expect(store2Cats.some((c) => c.name === 'Catering')).toBe(false);
      await expect(
        h.incomeUseCases.recordIncome({
          categoryId: cateringCat.id,
          transactionDate: '2026-12-03',
          amountPaise: 100000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);

      await h.businessUseCases.switchActiveBusiness(bizA1.id);

      // Attachment copy failure warns without blocking saving income entry
      const missingFileResult = await h.incomeUseCases.recordIncome({
        categoryId: cateringCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 250000,
        paymentMethod: 'CARD',
        attachmentCandidate: {
          sourceUri: path.join(h.tmpDir, 'does_not_exist.png'),
          mimeType: 'image/png',
          fileName: 'does_not_exist.png',
        },
      });
      expect(missingFileResult.attachmentWarning).toContain('saved without receipt attachment');
      expect(missingFileResult.detail.amountPaise).toBe(toMoneyPaise(250000));
      expect(missingFileResult.detail.attachment).toBeNull();

      // Atomic rollback on simulated payment_records collision/failure leaves zero orphan rows
      await h.conn.execAsync(`
        CREATE TRIGGER IF NOT EXISTS trg_test_fail_payrec
        BEFORE INSERT ON payment_records
        WHEN NEW.amount_paise = 999999
        BEGIN
          SELECT RAISE(ABORT, 'Simulated payment ledger failure');
        END;
      `);
      await expect(
        h.incomeUseCases.recordIncome({
          categoryId: cateringCat.id,
          transactionDate: '2026-12-03',
          amountPaise: 999999,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(/Simulated payment ledger failure/);

      const incomeCount = await h.conn.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM income_transactions WHERE amount_paise = 999999;`
      );
      expect(incomeCount?.cnt).toBe(0);

      // FIN-REC-001 financial integration: Cash Adjustment & Salary Advance affect Cash Balance only;
      // Paid Salary & Non-Salary Expense reduce Cash-Basis Net Profit; Payable Salaries stays separate.
      const ts = '2026-12-03T10:00:00.000Z';
      const emp = await h.employeeUseCases.createEmployee({
        fullName: 'Staff One',
        joiningDate: '2026-12-01',
      });
      await h.conn.runAsync(
        `INSERT INTO cash_adjustments (
          id, business_id, owner_id, adjustment_type, direction, payment_method,
          amount_paise, adjustment_date, status, created_at_utc
        ) VALUES ('ca-open', ?, ?, 'OPENING_BALANCE', 'INFLOW', 'CASH', 1000000, '2026-12-01', 'ACTIVE', ?);`,
        [bizA1.id, ownerA.id, ts]
      );
      await h.conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id, direction,
          payment_method, amount_paise, transaction_date, status, created_at_utc
        ) VALUES ('pr-ca-open', ?, ?, 'CASH_ADJUSTMENT', 'ca-open', 'INFLOW', 'CASH', 1000000, '2026-12-01', 'POSTED', ?);`,
        [bizA1.id, ownerA.id, ts]
      );
      await h.conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-dec', ?, ?, 'Dec 2026', '2026-12-01', '2026-12-31', 'FINALIZED', ?, ?, ?);`,
        [bizA1.id, ownerA.id, ts, ts, ts]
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
        ) VALUES ('pi-dec', ?, 'pp-dec', ?, 'Staff One', 'EMP-001', 'MONTHLY', 1200000, 0, 0,
          5000, 'NONE', 0, 'CALENDAR_DAYS', 25, 0, 0, 0, 0, 0, 0,
          1200000, 0, 1200000, 0, 0, 0, 0, 0, 1200000, 200000, 'PARTIALLY_PAID', ?, ?, ?);`,
        [bizA1.id, emp.id, ts, ts, ts]
      );

      const metrics = await h.incomeUseCases.getFinRecSummary();
      expect(metrics.physicalCashBalancePaise).toBe(toMoneyPaise(1000000));
      expect(metrics.totalActiveIncomePaise).toBe(toMoneyPaise(250000));
      expect(metrics.cashBasisNetProfitPaise).toBe(toMoneyPaise(250000));
      expect(metrics.payableSalariesPaise).toBe(toMoneyPaise(1000000)); // 12,000 - 2,000 unpaid

      // Cross-owner isolation & Archived business OD-001 read-only enforcement
      await h.ownerUseCases.createOwner({ displayName: 'Owner B' });
      await h.businessUseCases.createBusiness({ name: 'Biz B', businessType: 'Salon' });
      expect((await h.incomeUseCases.listIncome()).items).toEqual([]);
      await expect(h.incomeUseCases.getIncomeDetail(missingFileResult.detail.id)).rejects.toThrow(
        DomainRuleError
      );
      await expect(h.incomeUseCases.listIncome()).resolves.toMatchObject({ items: [] });

      await h.ownerUseCases.switchActiveOwner(ownerA.id);
      await h.businessUseCases.switchActiveBusiness(bizA1.id);
      await h.businessUseCases.archiveBusiness(bizA1.id);
      useSessionStore.getState().setActiveBusiness(bizA1.id, bizA1.name, bizA1.currencyCode);

      await expect(
        h.incomeUseCases.recordIncome({
          categoryId: cateringCat.id,
          transactionDate: '2026-12-03',
          amountPaise: 50000,
          paymentMethod: 'CASH',
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(h.incomeUseCases.createIncomeCategory('Blocked')).rejects.toThrow(DomainRuleError);

      // TenantIsolationError without active session
      useSessionStore.getState().resetSessionState();
      await expect(h.incomeUseCases.listIncome()).rejects.toThrow(TenantIsolationError);
    } finally {
      await h.cleanup();
    }
  });
});

