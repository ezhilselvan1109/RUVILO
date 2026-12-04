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
    existsSpy,
    verifyAttachmentSpy,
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

  test('Section 4 Review Suite: covers CASH/UPI/BANK/CARD dual-writes, duplicate payment guard, standalone & repeated reversal blocks, attachment SHA-256 verification/corruption/missing, rollback cleanup, and FIN-REC-001 date windows', async () => {
    const h = await setupHarness();
    try {
      const ownerA = await h.ownerUseCases.createOwner({ displayName: 'Owner Review' });
      const bizA = await h.businessUseCases.createBusiness({
        name: 'Review Traders',
        businessType: 'Retail Shop',
      });
      const categories = await h.incomeUseCases.listIncomeCategories();
      const salesCat = categories[0];

      // 1. All 4 channels (CASH, UPI, BANK, CARD) write matching payment_records INFLOW rows atomically
      const createdByMethod = await Promise.all([
        h.incomeUseCases.recordIncome({
          categoryId: salesCat.id,
          transactionDate: '2026-11-10',
          amountPaise: 100000,
          paymentMethod: 'CASH',
          referenceNo: 'CSH-1',
        }),
        h.incomeUseCases.recordIncome({
          categoryId: salesCat.id,
          transactionDate: '2026-11-12',
          amountPaise: 200000,
          paymentMethod: 'UPI',
          referenceNo: 'UPI-1',
        }),
        h.incomeUseCases.recordIncome({
          categoryId: salesCat.id,
          transactionDate: '2026-12-01',
          amountPaise: 300000,
          paymentMethod: 'BANK',
          referenceNo: 'BNK-1',
        }),
        h.incomeUseCases.recordIncome({
          categoryId: salesCat.id,
          transactionDate: '2026-12-03',
          amountPaise: 400000,
          paymentMethod: 'CARD',
          referenceNo: 'CRD-1',
        }),
      ]);

      for (const item of createdByMethod) {
        const pr = await h.conn.getFirstAsync<{
          business_id: string;
          owner_id: string;
          direction: string;
          payment_method: string;
          amount_paise: number;
          status: string;
        }>(
          `SELECT business_id, owner_id, direction, payment_method, amount_paise, status
           FROM payment_records WHERE source_type = 'INCOME' AND source_id = ?;`,
          [item.detail.id]
        );
        expect(pr).toEqual({
          business_id: bizA.id,
          owner_id: ownerA.id,
          direction: 'INFLOW',
          payment_method: item.detail.paymentMethod,
          amount_paise: item.detail.amountPaise,
          status: 'POSTED',
        });
      }

      // 2. Database enforces uq_payrec_source_posted (no duplicate active payment record per income)
      await expect(
        h.conn.runAsync(
          `INSERT INTO payment_records (
            id, business_id, owner_id, source_type, source_id, direction,
            payment_method, amount_paise, transaction_date, status, created_at_utc
          ) VALUES ('dup-pr', ?, ?, 'INCOME', ?, 'INFLOW', 'CASH', 100000, '2026-11-10', 'POSTED', '2026-12-03T00:00:00Z');`,
          [bizA.id, ownerA.id, createdByMethod[0].detail.id]
        )
      ).rejects.toThrow();

      // 3. Standalone reversal (BANK Rs 3,000) + duplicate reversal block + DELETED reversal block
      const bankId = createdByMethod[2].detail.id;
      const revOnly = await h.incomeUseCases.reverseIncome(bankId, 'Bank settlement bounced');
      expect(revOnly.detail.status).toBe('REVERSED');
      expect(revOnly.detail.replacementRecord).toBeNull();
      await expect(h.incomeUseCases.reverseIncome(bankId, 'Second reversal')).rejects.toThrow(
        DomainRuleError
      );
      await expect(h.incomeUseCases.deleteIncome(bankId)).rejects.toThrow(DomainRuleError);
      await expect(
        h.incomeUseCases.updateIncome(bankId, {
          categoryId: salesCat.id,
          transactionDate: '2026-12-01',
          amountPaise: 100000,
          paymentMethod: 'BANK',
        })
      ).rejects.toThrow(DomainRuleError);

      // Reversal with empty reason blocked
      await expect(
        h.incomeUseCases.reverseIncome(createdByMethod[0].detail.id, '   ')
      ).rejects.toThrow(ValidationError);

      // Deleted entry cannot be reversed
      const tempToDel = await h.incomeUseCases.recordIncome({
        categoryId: salesCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 50000,
        paymentMethod: 'CASH',
      });
      await h.incomeUseCases.deleteIncome(tempToDel.detail.id);
      await expect(
        h.incomeUseCases.reverseIncome(tempToDel.detail.id, 'Should fail')
      ).rejects.toThrow(DomainRuleError);

      // 4. Reverse & Replace targeting a closed month rolls back BOTH original reversal and replacement
      const ts = '2026-12-01T00:00:00.000Z';
      await h.conn.runAsync(
        `INSERT INTO closed_periods (id, business_id, owner_id, period_month, status, closed_at_utc)
         VALUES ('cp-oct', ?, ?, '2026-10', 'CLOSED', ?);`,
        [bizA.id, ownerA.id, ts]
      );
      const cardId = createdByMethod[3].detail.id;
      await expect(
        h.incomeUseCases.reverseIncome(cardId, 'Move into closed month', {
          categoryId: salesCat.id,
          transactionDate: '2026-10-15',
          amountPaise: 400000,
          paymentMethod: 'CARD',
        })
      ).rejects.toThrow(DomainRuleError);
      expect((await h.incomeUseCases.getIncomeDetail(cardId)).status).toBe('ACTIVE');

      // 5. Attachment SHA-256 verification, tampering detection, missing file resilience, & rollback cleanup
      const validReceiptPath = path.join(h.tmpDir, 'valid_card.png');
      fs.writeFileSync(validReceiptPath, Buffer.from('original-png-payload-v1'));
      await h.incomeUseCases.updateIncome(cardId, {
        categoryId: salesCat.id,
        transactionDate: '2026-12-03',
        amountPaise: 400000,
        paymentMethod: 'CARD',
        attachmentMode: 'REPLACE',
        attachmentCandidate: {
          sourceUri: validReceiptPath,
          mimeType: 'image/png',
          fileName: 'valid_card.png',
        },
      });

      const withAtt = await h.incomeUseCases.getIncomeDetail(cardId);
      expect(withAtt.attachment).not.toBeNull();
      const verified = await h.incomeUseCases.verifyIncomeAttachment({
        incomeId: cardId,
        attachmentId: withAtt.attachment!.id,
      });
      expect(verified.status).toBe('VERIFIED');
      const storedAttPath = h.incomeUseCases.resolveAttachmentUri(withAtt.attachment!.relativePath);
      expect(fs.existsSync(storedAttPath)).toBe(true);
      expect(fs.readFileSync(storedAttPath, 'utf8')).toBe('original-png-payload-v1');

      // Path traversal & cross-tenant relative path rejection
      expect(() => h.incomeUseCases.resolveAttachmentUri('../secret.db')).toThrow(TenantIsolationError);
      expect(() =>
        h.incomeUseCases.resolveAttachmentUri(`attachments/${bizA.id}/../secret.db`)
      ).toThrow(ValidationError);

      // Same-owner cross-business attachment verification MUST reject before ANY filesystem access
      const bizA2 = await h.businessUseCases.createBusiness({
        name: 'Review Sister Store',
        businessType: 'Grocery',
        activateImmediately: true,
      });
      h.existsSpy.mockClear();
      h.verifyAttachmentSpy.mockClear();
      await expect(
        h.incomeUseCases.verifyIncomeAttachment({
          incomeId: cardId,
          attachmentId: withAtt.attachment!.id,
        })
      ).rejects.toThrow(TenantIsolationError);
      expect(h.existsSpy).not.toHaveBeenCalled();
      expect(h.verifyAttachmentSpy).not.toHaveBeenCalled();
      expect(() =>
        h.incomeUseCases.resolveAttachmentUri(withAtt.attachment!.relativePath)
      ).toThrow(TenantIsolationError);

      // Switch back to bizA -> verify corrupted & missing attachment resilience (non-destructive)
      await h.businessUseCases.switchActiveBusiness(bizA.id);
      fs.writeFileSync(storedAttPath, Buffer.from('corrupted-bytes'));
      const corrupted = await h.incomeUseCases.verifyIncomeAttachment({
        incomeId: cardId,
        attachmentId: withAtt.attachment!.id,
      });
      expect(corrupted.status).toBe('CORRUPTED');
      // Verify verification did NOT delete or modify the file or the income record
      expect(fs.existsSync(storedAttPath)).toBe(true);
      expect(fs.readFileSync(storedAttPath, 'utf8')).toBe('corrupted-bytes');
      expect((await h.incomeUseCases.getIncomeDetail(cardId)).amountPaise).toBe(toMoneyPaise(400000));

      // Simulate missing file on disk -> MISSING, yet income transaction remains intact
      fs.unlinkSync(storedAttPath);
      const missing = await h.incomeUseCases.verifyIncomeAttachment({
        incomeId: cardId,
        attachmentId: withAtt.attachment!.id,
      });
      expect(missing.status).toBe('MISSING');

      // Staged attachment file cleanup when DB transaction aborts (recordIncome into closed month 2026-10)
      const bizAttDir = path.join(h.tmpDir, 'attachments', bizA.id);
      const beforeRollbackFiles = fs.existsSync(bizAttDir) ? fs.readdirSync(bizAttDir) : [];
      await expect(
        h.incomeUseCases.recordIncome({
          categoryId: salesCat.id,
          transactionDate: '2026-10-05',
          amountPaise: 90000,
          paymentMethod: 'CASH',
          attachmentCandidate: {
            sourceUri: validReceiptPath,
            mimeType: 'image/png',
            fileName: 'rollback_receipt.png',
          },
        })
      ).rejects.toThrow(DomainRuleError);
      const afterRollbackFiles = fs.existsSync(bizAttDir) ? fs.readdirSync(bizAttDir) : [];
      expect(afterRollbackFiles).toEqual(beforeRollbackFiles);

      // 6. FIN-REC-001 date-range & listIncome parity (CASH=1,000 Nov, UPI=2,000 Nov, CARD=4,000 Dec)
      const novOnly = await h.incomeUseCases.getFinRecSummary({
        asOfDate: parseBusinessDate('2026-11-30'),
        startDate: parseBusinessDate('2026-11-01'),
        endDate: parseBusinessDate('2026-11-30'),
      });
      expect(novOnly.physicalCashBalancePaise).toBe(toMoneyPaise(100000));
      expect(novOnly.channelNetPaise.upiPaise).toBe(toMoneyPaise(200000));
      expect(novOnly.channelNetPaise.cardPaise).toBe(toMoneyPaise(0)); // Dec CARD excluded as of Nov 30
      expect(novOnly.totalActiveIncomePaise).toBe(toMoneyPaise(300000));
      expect(novOnly.cashBasisNetProfitPaise).toBe(toMoneyPaise(300000));

      const fullSummary = await h.incomeUseCases.getFinRecSummary();
      const ledgerList = await h.incomeUseCases.listIncome({ includeReversed: true });
      expect(fullSummary.totalActiveIncomePaise).toBe(ledgerList.totalActiveAmountPaise);
      expect(fullSummary.channelNetPaise.bankPaise).toBe(toMoneyPaise(0)); // reversed BANK inflow excluded
      expect(fullSummary.physicalCashBalancePaise).toBe(toMoneyPaise(100000));
      expect(fullSummary.totalActiveIncomePaise).toBe(toMoneyPaise(700000)); // 1,000 + 2,000 + 4,000

      // Inverted date range rejected cleanly
      await expect(
        h.incomeUseCases.getFinRecSummary({
          startDate: parseBusinessDate('2026-12-31'),
          endDate: parseBusinessDate('2026-12-01'),
        })
      ).rejects.toThrow(ValidationError);

      // Cross-owner attachment verification MUST reject BEFORE any filesystem access
      await h.ownerUseCases.createOwner({ displayName: 'Owner Two' });
      const bizTwo = await h.businessUseCases.createBusiness({
        name: 'Biz Two',
        businessType: 'Bakery',
      });
      expect(bizTwo.id).not.toBe(bizA2.id);
      h.existsSpy.mockClear();
      h.verifyAttachmentSpy.mockClear();
      await expect(
        h.incomeUseCases.verifyIncomeAttachment({
          incomeId: cardId,
          attachmentId: withAtt.attachment!.id,
        })
      ).rejects.toThrow(TenantIsolationError);
      expect(h.existsSpy).not.toHaveBeenCalled();
      expect(h.verifyAttachmentSpy).not.toHaveBeenCalled();

      // Switch back & archive Biz A -> edit, delete, and reverse are all blocked under OD-001
      await h.ownerUseCases.switchActiveOwner(ownerA.id);
      await h.businessUseCases.switchActiveBusiness(bizA.id);
      await h.businessUseCases.archiveBusiness(bizA.id);
      useSessionStore.getState().setActiveBusiness(bizA.id, bizA.name, bizA.currencyCode);
      await expect(
        h.incomeUseCases.updateIncome(cardId, {
          categoryId: salesCat.id,
          transactionDate: '2026-12-03',
          amountPaise: 400000,
          paymentMethod: 'CARD',
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(h.incomeUseCases.deleteIncome(cardId)).rejects.toThrow(DomainRuleError);
      await expect(h.incomeUseCases.reverseIncome(cardId, 'Blocked')).rejects.toThrow(
        DomainRuleError
      );
    } finally {
      await h.cleanup();
    }
  });
});

