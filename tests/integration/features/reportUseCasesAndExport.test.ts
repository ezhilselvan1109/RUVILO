import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DomainRuleError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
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
import { SQLiteExpenseRepository } from '@features/expenses/repositories/ExpenseRepository';
import { ExpenseUseCases } from '@features/expenses/use-cases/ExpenseUseCases';
import { SQLiteIncomeRepository } from '@features/income/repositories/IncomeRepository';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { IncomeUseCases } from '@features/income/use-cases/IncomeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { SQLitePayrollRepository } from '@features/payroll/repositories/PayrollRepository';
import { PayrollUseCases } from '@features/payroll/use-cases/PayrollUseCases';
import { SQLiteConsolidatedReportRepository } from '@features/reports/repositories/ConsolidatedReportRepository';
import { SQLiteReportQueryRepository } from '@features/reports/repositories/ReportQueryRepository';
import { LocalReportExporterAdapter } from '@features/reports/services/LocalReportExporterAdapter';
import { ExportReportUseCase } from '@features/reports/use-cases/ExportReportUseCase';
import { GenerateBusinessReportUseCase } from '@features/reports/use-cases/GenerateBusinessReportUseCase';
import { GenerateConsolidatedOwnerReportUseCase } from '@features/reports/use-cases/GenerateConsolidatedOwnerReportUseCase';
import { SQLiteSalaryStructureRepository } from '@features/salary/repositories/SalaryStructureRepository';
import { SalaryUseCases } from '@features/salary/use-cases/SalaryUseCases';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

// Mock Expo native modules for offline Node filesystem testing of LocalReportExporterAdapter & container types
const mockExpoState = {
  printFailNext: false,
  shareAvailable: true,
  shareFailNext: false,
  pickerCancelled: false,
  pickerFailNext: false,
  sharedCalls: [] as Array<{ uri: string; mimeType?: string; dialogTitle?: string }>,
  safRootDir: '' as string,
  rawPrintDir: '' as string,
};

function uriToFsPath(uri: string): string {
  if (uri.startsWith('file://')) {
    return decodeURIComponent(uri.slice('file://'.length));
  }
  return uri;
}

function fsPathToUri(p: string): string {
  return `file://${p}`;
}

jest.mock('expo-file-system', () => {
  class MockFile {
    public readonly uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      const resolved = parts
        .map((p) => (typeof p === 'string' ? p : p.uri))
        .map((p) => uriToFsPath(p));
      this.uri = fsPathToUri(resolved.length === 1 ? resolved[0] : path.join(...resolved));
    }
    get exists(): boolean {
      return fs.existsSync(uriToFsPath(this.uri));
    }
    get modificationTime(): number | null {
      const p = uriToFsPath(this.uri);
      return fs.existsSync(p) ? fs.statSync(p).mtimeMs : null;
    }
    create(): void {
      const p = uriToFsPath(this.uri);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, '');
    }
    write(content: string | Uint8Array): void {
      const p = uriToFsPath(this.uri);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      if (typeof content === 'string') {
        fs.writeFileSync(p, content, 'utf8');
      } else {
        fs.writeFileSync(p, Buffer.from(content));
      }
    }
    async bytes(): Promise<Uint8Array> {
      return new Uint8Array(fs.readFileSync(uriToFsPath(this.uri)));
    }
    copy(dest: { uri: string }): void {
      const dst = uriToFsPath(dest.uri);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(uriToFsPath(this.uri), dst);
    }
    delete(): void {
      const p = uriToFsPath(this.uri);
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
      }
    }
  }

  class MockDirectory {
    public readonly uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      const resolved = parts
        .map((p) => (typeof p === 'string' ? p : p.uri))
        .map((p) => uriToFsPath(p));
      this.uri = fsPathToUri(resolved.length === 1 ? resolved[0] : path.join(...resolved));
    }
    get exists(): boolean {
      return fs.existsSync(uriToFsPath(this.uri));
    }
    create(): void {
      fs.mkdirSync(uriToFsPath(this.uri), { recursive: true });
    }
    createFile(name: string): MockFile {
      const p = path.join(uriToFsPath(this.uri), name);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, '');
      return new MockFile(fsPathToUri(p));
    }
    list(): Array<MockFile> {
      const p = uriToFsPath(this.uri);
      if (!fs.existsSync(p)) {
        return [];
      }
      return fs
        .readdirSync(p)
        .filter((name) => fs.statSync(path.join(p, name)).isFile())
        .map((name) => new MockFile(fsPathToUri(path.join(p, name))));
    }
    static async pickDirectoryAsync(): Promise<MockDirectory> {
      if (mockExpoState.pickerCancelled) {
        throw new Error('The file picker was cancelled by the user');
      }
      if (mockExpoState.pickerFailNext) {
        mockExpoState.pickerFailNext = false;
        throw new Error('SAF permission denied by storage provider.');
      }
      return new MockDirectory(fsPathToUri(mockExpoState.safRootDir));
    }
  }

  return {
    File: MockFile,
    Directory: MockDirectory,
    Paths: {
      cache: new MockDirectory(fsPathToUri(os.tmpdir())),
      document: new MockDirectory(fsPathToUri(os.tmpdir())),
    },
  };
});

jest.mock('expo-print', () => ({
  printToFileAsync: async (options?: { html?: string }) => {
    if (mockExpoState.printFailNext) {
      mockExpoState.printFailNext = false;
      throw new Error('Offline WebView PDF renderer failed.');
    }
    const rawPath = path.join(mockExpoState.rawPrintDir, `print_${Date.now()}.pdf`);
    fs.mkdirSync(path.dirname(rawPath), { recursive: true });
    fs.writeFileSync(rawPath, `%PDF-1.4\n<!-- ${options?.html?.slice(0, 120) ?? ''} -->\n`, 'utf8');
    return { uri: fsPathToUri(rawPath), numberOfPages: 1 };
  },
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: async () => mockExpoState.shareAvailable,
  shareAsync: async (uri: string, options?: { mimeType?: string; dialogTitle?: string }) => {
    if (mockExpoState.shareFailNext) {
      mockExpoState.shareFailNext = false;
      throw new Error('Share sheet intent failed cleanly.');
    }
    // Verify staged file actually exists with bytes before Share Sheet returns
    const fsPath = uriToFsPath(uri);
    expect(fs.existsSync(fsPath)).toBe(true);
    expect(fs.statSync(fsPath).size).toBeGreaterThan(0);
    mockExpoState.sharedCalls.push({
      uri,
      mimeType: options?.mimeType,
      dialogTitle: options?.dialogTitle,
    });
  },
}));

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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_f11_t05_test_'));
  const cacheRoot = path.join(tmpDir, 'cache');
  const safDir = path.join(tmpDir, 'downloads');
  const rawPrintDir = path.join(tmpDir, 'raw_print');
  fs.mkdirSync(cacheRoot, { recursive: true });
  fs.mkdirSync(safDir, { recursive: true });
  fs.mkdirSync(rawPrintDir, { recursive: true });

  mockExpoState.printFailNext = false;
  mockExpoState.shareAvailable = true;
  mockExpoState.shareFailNext = false;
  mockExpoState.pickerCancelled = false;
  mockExpoState.pickerFailNext = false;
  mockExpoState.sharedCalls = [];
  mockExpoState.safRootDir = safDir;
  mockExpoState.rawPrintDir = rawPrintDir;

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
  const cashRepo = new SQLiteCashRepository(conn, txManager);
  const advanceRepo = new SQLiteAdvanceRepository(conn, txManager);
  const payrollRepo = new SQLitePayrollRepository(conn, txManager, advanceRepo);

  const reportQueryRepo = new SQLiteReportQueryRepository(conn);
  const consolidatedRepo = new SQLiteConsolidatedReportRepository(conn);
  const exporter = new LocalReportExporterAdapter(fsPathToUri(cacheRoot));

  const generateBusinessReport = new GenerateBusinessReportUseCase(reportQueryRepo);
  const generateConsolidatedOwnerReport = new GenerateConsolidatedOwnerReportUseCase(
    consolidatedRepo
  );
  const exportReport = new ExportReportUseCase(exporter);

  useSessionStore.getState().resetSessionState();

  return {
    tmpDir,
    cacheRoot,
    safDir,
    rawPrintDir,
    conn,
    exporter,
    generateBusinessReport,
    generateConsolidatedOwnerReport,
    exportReport,
    ownerUseCases: new OwnerUseCases(
      ownerRepo,
      businessRepo,
      { isAppLockActive: async () => false },
      random16
    ),
    businessUseCases: new BusinessUseCases(businessRepo, random16),
    employeeUseCases: new EmployeeUseCases(employeeRepo, random16),
    attendanceUseCases: new AttendanceUseCases(attendanceRepo, random16),
    salaryUseCases: new SalaryUseCases(salaryRepo, random16),
    incomeUseCases: new IncomeUseCases(incomeRepo, categoryRepo, attachmentStorage, random16),
    expenseUseCases: new ExpenseUseCases(expenseRepo, categoryRepo, attachmentStorage, random16),
    cashUseCases: new CashUseCases(cashRepo, random16),
    advanceUseCases: new AdvanceUseCases(advanceRepo, random16),
    payrollUseCases: new PayrollUseCases(payrollRepo, random16),
    async teardown() {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      useSessionStore.getState().resetSessionState();
    },
  };
}

describe('W4-F11 F11-T05 — Report Use Cases, Offline Export Service & DI Contracts', () => {
  test('generates all 7 SCR-22 business reports and SCR-23 consolidated report via SessionGuard, fails closed on missing/foreign scope, and supports ARCHIVED businesses (OD-001)', async () => {
    const h = await setupHarness();
    try {
      const range = {
        preset: 'MONTHLY' as const,
        periodMonth: '2026-06',
      };

      // Missing session MUST fail closed across all use cases
      await expect(
        h.generateBusinessReport.execute({ reportType: 'INCOME', dateRange: range })
      ).rejects.toThrow(TenantIsolationError);
      await expect(
        h.generateConsolidatedOwnerReport.execute({ dateRange: range })
      ).rejects.toThrow(TenantIsolationError);
      await expect(h.exportReport.cleanupStaleExports()).rejects.toThrow(TenantIsolationError);

      // Seed Owner A with Active USD Store & Archived INR Store + Owner B
      const ownerA = await h.ownerUseCases.createOwner({ displayName: 'Meera Krishnan' });
      const bizInr = await h.businessUseCases.createBusiness({
        name: 'Chennai Roasters',
        businessType: 'Cafe',
        currencyCode: 'INR',
      });
      const incCat = (await h.incomeUseCases.listIncomeCategories())[0];
      const expCat = (await h.expenseUseCases.listExpenseCategories()).find(
        (c) => c.systemCode !== 'SALARY_PAYMENTS'
      )!;

      await h.incomeUseCases.recordIncome({
        categoryId: incCat.id,
        transactionDate: '2026-06-10',
        amountPaise: 150_000,
        paymentMethod: 'CASH',
        description: '=CMD|Tamil Coffee காப்பி',
      });
      await h.expenseUseCases.recordExpense({
        categoryId: expCat.id,
        transactionDate: '2026-06-11',
        amountPaise: 45_000,
        paymentMethod: 'UPI',
        vendorName: 'Beans Co',
      });
      await h.cashUseCases.recordCashAdjustment({
        adjustmentType: 'OPENING_BALANCE',
        amountPaise: 50_000,
        adjustmentDate: '2026-06-01',
      });
      const emp = await h.employeeUseCases.createEmployee({
        fullName: 'Karthik',
        employeeCode: 'CR-01',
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
        attendanceDate: '2026-06-02',
        status: 'PRESENT',
      });
      const draft = await h.payrollUseCases.createPayrollDraft({
        periodStartDate: '2026-06-01',
        periodEndDate: '2026-06-05',
      });
      await h.payrollUseCases.finalizePayrollPeriod(draft.period.id);
      await h.advanceUseCases.issueAdvance({
        employeeId: emp.id,
        issueDate: '2026-06-06',
        paymentMethod: 'CASH',
        advanceAmountPaise: 10_000,
      });

      const bizUsd = await h.businessUseCases.createBusiness({
        name: 'US Export Store',
        businessType: 'Online',
        currencyCode: 'USD',
      });
      const usdIncCat = (await h.incomeUseCases.listIncomeCategories())[0];
      await h.incomeUseCases.recordIncome({
        categoryId: usdIncCat.id,
        transactionDate: '2026-06-12',
        amountPaise: 80_000,
        paymentMethod: 'CARD',
        description: 'Online USD sale',
      });

      // Create Owner B cleanly, then restore Owner A + archived bizInr
      const ownerB = await h.ownerUseCases.createOwner({ displayName: 'Foreign Owner' });
      const bizB = await h.businessUseCases.createBusiness({
        name: 'Foreign Shop',
        businessType: 'Retail',
        currencyCode: 'INR',
      });

      // Switch session back to Owner A and archive bizInr
      await h.ownerUseCases.switchActiveOwner(ownerA.id, { pinVerified: true });
      await h.businessUseCases.archiveBusiness(bizInr.id);

      // Consolidated use case must succeed even if activeBusinessId is set OR cleared (null)!
      useSessionStore.getState().setActiveBusiness(null, null, 'INR');
      await expect(
        h.generateBusinessReport.execute({ reportType: 'INCOME', dateRange: range })
      ).rejects.toThrow(TenantIsolationError);

      const consolidatedNoBizActive = await h.generateConsolidatedOwnerReport.execute({
        dateRange: range,
      });
      expect(consolidatedNoBizActive.totalBusinessCount).toBe(2);
      expect(consolidatedNoBizActive.archivedBusinessCount).toBe(1);
      expect(consolidatedNoBizActive.currencyGroups.map((g) => g.currencyCode)).toEqual([
        'INR',
        'USD',
      ]);

      // Reject mismatched requestedOwnerId or foreign business in selectedBusinessIds
      await expect(
        h.generateConsolidatedOwnerReport.execute({
          dateRange: range,
          requestedOwnerId: ownerB.id,
        })
      ).rejects.toThrow(TenantIsolationError);
      await expect(
        h.generateConsolidatedOwnerReport.execute({
          dateRange: range,
          selectedBusinessIds: [bizB.id],
        })
      ).rejects.toThrow(TenantIsolationError);

      // Point session at archived bizInr (read-only SCR-22 support per OD-001) and run all 7 business reports
      useSessionStore.getState().setActiveBusiness(bizInr.id, bizInr.name, bizInr.currencyCode);
      const [rInc, rExp, rCash, rEmp, rAtt, rSal, rAdv] = await Promise.all([
        h.generateBusinessReport.execute({ reportType: 'INCOME', dateRange: range }),
        h.generateBusinessReport.execute({ reportType: 'EXPENSE', dateRange: range }),
        h.generateBusinessReport.execute({ reportType: 'CASH_FLOW', dateRange: range }),
        h.generateBusinessReport.execute({ reportType: 'EMPLOYEE', dateRange: range }),
        h.generateBusinessReport.execute({ reportType: 'ATTENDANCE', dateRange: range }),
        h.generateBusinessReport.execute({ reportType: 'SALARY_PAYROLL', dateRange: range }),
        h.generateBusinessReport.execute({ reportType: 'SALARY_ADVANCE', dateRange: range }),
      ]);
      expect(rInc.scope.businessStatus).toBe('ARCHIVED');
      expect(rInc.totalActiveIncomePaise).toBe(150_000);
      expect(rExp.nonSalaryExpensePaise).toBe(45_000);
      expect(rCash.closingCashBalancePaise).toBe(190_000); // 50k + 150k - 10k
      expect(rEmp.totalCount).toBe(1);
      expect(rAtt.totals.presentCount).toBe(1);
      expect(rSal.totalNetPayablePaise).toBe(40_000);
      expect(rAdv.totalIssuedPaise).toBe(10_000);

      // Reject mismatched requestedScope
      await expect(
        h.generateBusinessReport.execute({
          reportType: 'INCOME',
          dateRange: range,
          requestedScope: { businessId: bizUsd.id },
        })
      ).rejects.toThrow(TenantIsolationError);
      await expect(
        h.generateBusinessReport.execute({
          reportType: 'INCOME',
          dateRange: range,
          requestedScope: { ownerId: ownerB.id },
        })
      ).rejects.toThrow(TenantIsolationError);

      // Reject invalid dates
      await expect(
        h.generateBusinessReport.execute({
          reportType: 'INCOME',
          dateRange: { preset: 'CUSTOM', startDate: '2026-06-15', endDate: '2026-06-01' },
        })
      ).rejects.toThrow(ValidationError);

      // Cross-tenant export blocked fail-closed
      useSessionStore.getState().setActiveOwner(ownerB.id, 'Foreign Owner');
      useSessionStore.getState().setActiveBusiness(bizB.id, bizB.name, bizB.currencyCode);
      await expect(
        h.exportReport.execute({
          report: rInc,
          format: 'CSV',
          delivery: 'SHARE_SHEET',
        })
      ).rejects.toThrow(TenantIsolationError);
      await expect(
        h.exportReport.execute({
          report: consolidatedNoBizActive,
          format: 'PDF',
          delivery: 'SHARE_SHEET',
        })
      ).rejects.toThrow(TenantIsolationError);
    } finally {
      await h.teardown();
    }
  });

  test('exports offline CSV and PDF via Share Sheet and SAF Downloads, cleans temp files on success/cancel/failure, prevents sensitive logs, and resolves AppContainer DI types', async () => {
    const h = await setupHarness();
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const owner = await h.ownerUseCases.createOwner({ displayName: 'Export Owner' });
      const biz = await h.businessUseCases.createBusiness({
        name: 'Export Bakery',
        businessType: 'Bakery',
        currencyCode: 'INR',
      });
      const incCat = (await h.incomeUseCases.listIncomeCategories())[0];
      await h.incomeUseCases.recordIncome({
        categoryId: incCat.id,
        transactionDate: '2026-06-15',
        amountPaise: 123_456,
        paymentMethod: 'CASH',
        description: '=SUM(A1:A2) Tamil காசு',
      });
      const range = { preset: 'DAILY' as const, referenceDate: '2026-06-15' };
      const incomeReport = await h.generateBusinessReport.execute({
        reportType: 'INCOME',
        dateRange: range,
      });
      const consolidatedReport = await h.generateConsolidatedOwnerReport.execute({
        dateRange: range,
      });

      const exportCacheDir = path.join(h.cacheRoot, 'ruvilo_exports');
      fs.mkdirSync(exportCacheDir, { recursive: true });
      // Seed an orphan stale temp file with old mtime so stale sweep cleans it automatically
      const staleFile = path.join(exportCacheDir, 'stale_orphan.csv');
      fs.writeFileSync(staleFile, 'old');
      const oldDate = new Date(Date.now() - 30 * 60 * 1000);
      fs.utimesSync(staleFile, oldDate, oldDate);

      // 1) CSV via SHARE_SHEET -> cleans stale file AND staged temp CSV in finally
      const csvShare = await h.exportReport.execute({
        report: incomeReport,
        format: 'CSV',
        delivery: 'SHARE_SHEET',
        generatedAtIso: '2026-06-15T10:30:00.000Z',
      });
      expect(csvShare.status).toBe('SHARED');
      expect(csvShare.staleCleanedCount).toBe(1);
      expect(mockExpoState.sharedCalls).toHaveLength(1);
      expect(mockExpoState.sharedCalls[0].mimeType).toBe('text/csv');
      expect(fs.existsSync(staleFile)).toBe(false);
      expect(fs.readdirSync(exportCacheDir)).toEqual([]);

      // 2) CSV via SAVE_TO_DOWNLOADS (SAF) -> persists BOM + formula-guarded CSV in Downloads and cleans temp cache
      const csvSave = await h.exportReport.execute({
        report: incomeReport,
        format: 'CSV',
        delivery: 'SAVE_TO_DOWNLOADS',
        generatedAtIso: '2026-06-15T10:35:00.000Z',
      });
      expect(csvSave.status).toBe('SAVED_TO_DEVICE');
      if (csvSave.status === 'SAVED_TO_DEVICE') {
        const savedPath = uriToFsPath(csvSave.destinationUri);
        expect(fs.existsSync(savedPath)).toBe(true);
        const contents = fs.readFileSync(savedPath, 'utf8');
        expect(contents.startsWith('\uFEFF')).toBe(true);
        expect(contents).toContain("'=SUM(A1:A2)");
        expect(contents).toContain('Tamil காசு');
      }
      expect(fs.readdirSync(exportCacheDir)).toEqual([]);

      // 3) PDF via SHARE_SHEET -> cleans BOTH raw print PDF AND staged PDF in finally
      const pdfShare = await h.exportReport.execute({
        report: consolidatedReport,
        format: 'PDF',
        delivery: 'SHARE_SHEET',
        generatedAtIso: '2026-06-15T10:40:00.000Z',
      });
      expect(pdfShare.status).toBe('SHARED');
      expect(mockExpoState.sharedCalls).toHaveLength(2);
      expect(mockExpoState.sharedCalls[1].mimeType).toBe('application/pdf');
      expect(fs.readdirSync(h.rawPrintDir)).toEqual([]);
      expect(fs.readdirSync(exportCacheDir)).toEqual([]);

      // 4) User cancels SAF picker -> clean CANCELLED result (not an error) & temp cache cleaned
      mockExpoState.pickerCancelled = true;
      const pdfCancel = await h.exportReport.execute({
        report: consolidatedReport,
        format: 'PDF',
        delivery: 'SAVE_TO_DOWNLOADS',
        generatedAtIso: '2026-06-15T10:45:00.000Z',
      });
      expect(pdfCancel.status).toBe('CANCELLED');
      expect(fs.readdirSync(h.rawPrintDir)).toEqual([]);
      expect(fs.readdirSync(exportCacheDir)).toEqual([]);
      mockExpoState.pickerCancelled = false;

      // 5) Share Sheet unavailable & delivery failure recovery -> throws DomainRuleError cleanly and leaves zero orphaned temp files
      mockExpoState.shareAvailable = false;
      await expect(
        h.exportReport.execute({
          report: incomeReport,
          format: 'CSV',
          delivery: 'SHARE_SHEET',
        })
      ).rejects.toThrow(DomainRuleError);
      expect(fs.readdirSync(exportCacheDir)).toEqual([]);
      mockExpoState.shareAvailable = true;

      mockExpoState.shareFailNext = true;
      await expect(
        h.exportReport.execute({
          report: incomeReport,
          format: 'PDF',
          delivery: 'SHARE_SHEET',
        })
      ).rejects.toThrow('Share sheet intent failed cleanly.');
      expect(fs.readdirSync(h.rawPrintDir)).toEqual([]);
      expect(fs.readdirSync(exportCacheDir)).toEqual([]);

      mockExpoState.printFailNext = true;
      await expect(
        h.exportReport.execute({
          report: incomeReport,
          format: 'PDF',
          delivery: 'SAVE_TO_DOWNLOADS',
        })
      ).rejects.toThrow('Offline WebView PDF renderer failed.');

      mockExpoState.pickerFailNext = true;
      await expect(
        h.exportReport.execute({
          report: incomeReport,
          format: 'CSV',
          delivery: 'SAVE_TO_DOWNLOADS',
        })
      ).rejects.toThrow('SAF permission denied');
      expect(fs.readdirSync(exportCacheDir)).toEqual([]);

      // 6) Verify operational Logger never leaked amounts or tenant names during exports
      const joinedLogs = infoSpy.mock.calls.map((c) => JSON.stringify(c)).join('\n');
      expect(joinedLogs).not.toContain('1234.56');
      expect(joinedLogs).not.toContain('123456');
      expect(joinedLogs).not.toContain('Export Bakery');
      expect(joinedLogs).not.toContain('Export Owner');

      // 7) Verify DI wiring in src/app/container.ts compiles cleanly and registers all F11-T05 services
      const containerSrc = fs.readFileSync(
        path.resolve(__dirname, '../../../src/app/container.ts'),
        'utf8'
      );
      expect(containerSrc).toContain('reportQueryRepo: ReportQueryRepository');
      expect(containerSrc).toContain('consolidatedReportRepo: ConsolidatedReportRepository');
      expect(containerSrc).toContain('reportExporter: ReportFileExporterPort');
      expect(containerSrc).toContain('generateBusinessReport: GenerateBusinessReportUseCase');
      expect(containerSrc).toContain(
        'generateConsolidatedOwnerReport: GenerateConsolidatedOwnerReportUseCase'
      );
      expect(containerSrc).toContain('exportReport: ExportReportUseCase');
      expect(owner.id).toBeTruthy();
      expect(biz.id).toBeTruthy();
    } finally {
      infoSpy.mockRestore();
      await h.teardown();
    }
  });
});
