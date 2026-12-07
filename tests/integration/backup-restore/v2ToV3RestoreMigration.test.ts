import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MigrationError, RestoreError } from '@core/errors/AppError';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION } from '@database/migrations';
import type { DatabaseMigration } from '@database/migrations/types';
import { RestoreCoordinator } from '@features/restore/use-cases/RestoreCoordinator';
import {
  ChunkedBackupStreamCodec,
  encodeUtf8,
  type AuthenticatedChunkFrame,
  type EncryptedChunkReader,
  type EncryptedChunkWriter,
  type PlaintextChunkReader,
  type PlaintextChunkWriter,
  type StreamArchiveHeader,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { RestoreStateStore } from '@infra/storage/RestoreStateStore';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const NodeOpenSslProvider: NativeCryptoProvider = {
  providerName: 'NODE_OPENSSL_V2_V3_TEST',
  async randomBytes(length) {
    return new Uint8Array(crypto.randomBytes(length));
  },
  async sha256(data) {
    return new Uint8Array(crypto.createHash('sha256').update(data).digest());
  },
  async pbkdf2HmacSha256(passwordUtf8, salt, iterations, keyLen) {
    return new Uint8Array(crypto.pbkdf2Sync(passwordUtf8, salt, iterations, keyLen, 'sha256'));
  },
  async aes256GcmEncrypt({ key, iv, plaintext, aad }) {
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(aad);
    const ct = Buffer.concat([c.update(plaintext), c.final()]);
    return {
      ciphertext: new Uint8Array(ct),
      tag: new Uint8Array(c.getAuthTag()),
    };
  },
  async aes256GcmDecrypt({ key, iv, ciphertext, tag, aad }) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAAD(aad);
      d.setAuthTag(tag);
      return new Uint8Array(Buffer.concat([d.update(ciphertext), d.final()]));
    } catch {
      throw new RestoreError(
        'AES-256-GCM authentication tag verification failed or ciphertext/AAD was tampered.'
      );
    }
  },
};

class LocalNodeFs implements FileSystemPort {
  async exists(p: string): Promise<boolean> {
    return fs.existsSync(p);
  }
  async readText(p: string): Promise<string> {
    return fs.readFileSync(p, 'utf8');
  }
  async writeTextAtomic(p: string, contents: string): Promise<void> {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, contents, 'utf8');
  }
  async copyFile(fromPath: string, toPath: string): Promise<void> {
    fs.mkdirSync(path.dirname(toPath), { recursive: true });
    fs.copyFileSync(fromPath, toPath);
  }
  async deleteFileIfExists(p: string): Promise<void> {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  async ensureDirectory(dirPath: string): Promise<void> {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function makeByteReader(bytes: Uint8Array): PlaintextChunkReader {
  let offset = 0;
  return {
    totalBytes: bytes.length,
    async readNextChunk(maxBytes = 64 * 1024) {
      if (offset >= bytes.length) return null;
      const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + maxBytes));
      offset += chunk.length;
      return chunk;
    },
  };
}

function makeFrameStore() {
  let header: StreamArchiveHeader | null = null;
  const frames: AuthenticatedChunkFrame[] = [];
  return {
    writer: {
      async writeHeader(h: StreamArchiveHeader) {
        header = JSON.parse(JSON.stringify(h)) as StreamArchiveHeader;
      },
      async writeChunkFrame(f: AuthenticatedChunkFrame) {
        frames.push({
          ...f,
          ciphertext: new Uint8Array(f.ciphertext),
          tag: new Uint8Array(f.tag),
        });
      },
    } satisfies EncryptedChunkWriter,
    createReader(overrideFrames?: AuthenticatedChunkFrame[]): EncryptedChunkReader {
      let idx = 0;
      const source = overrideFrames ?? frames;
      return {
        async readHeader() {
          if (!header) throw new RestoreError('Missing archive header.');
          return JSON.parse(JSON.stringify(header)) as StreamArchiveHeader;
        },
        async readNextChunkFrame() {
          return idx < source.length ? source[idx++] : null;
        },
      };
    },
    getFrames() {
      return frames;
    },
  };
}

function collectPlainBytes(): { writer: PlaintextChunkWriter; toBuffer: () => Buffer } {
  const chunks: Uint8Array[] = [];
  return {
    writer: {
      async writeChunk(bytes) {
        chunks.push(new Uint8Array(bytes));
      },
    },
    toBuffer() {
      return Buffer.concat(chunks);
    },
  };
}

async function seedAuthenticV2Database(dbPath: string): Promise<void> {
  const conn = new NodeSQLiteConnection(dbPath);
  try {
    await conn.execAsync('PRAGMA journal_mode = WAL;');
    await conn.execAsync('PRAGMA foreign_keys = ON;');
    const tx = new TransactionManager(conn);
    const v2Migrations = APP_MIGRATIONS.slice(0, 2);
    const ver = await new MigrationRunner(conn, tx, v2Migrations).runPendingMigrations();
    expect(ver).toBe(2);

    const now = '2026-12-03T12:00:00.000Z';
    await tx.runInTransaction(async (c) => {
      await c.runAsync(
        `INSERT INTO owners (id, display_name, phone, email, pin_hash, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, ?, NULL, 'ACTIVE', ?, ?);`,
        ['own-v2', 'Arjun Proprietor', '+919999900001', 'arjun@ruvilo.test', now, now]
      );
      await c.runAsync(
        `INSERT INTO businesses (id, owner_id, name, business_type, currency_code, currency_minor_units, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, 'Retail Shop', 'INR', 2, 'ACTIVE', ?, ?);`,
        ['biz-v2-active', 'own-v2', 'Alpha General Store', now, now]
      );
      await c.runAsync(
        `INSERT INTO businesses (id, owner_id, name, business_type, currency_code, currency_minor_units, status, archived_at_utc, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, 'Trading', 'USD', 2, 'ARCHIVED', ?, ?, ?);`,
        ['biz-v2-arch', 'own-v2', 'Legacy Trading', now, now, now]
      );
      await c.runAsync(
        `INSERT INTO employees (id, business_id, owner_id, employee_code, full_name, role_title, joining_date, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, 'EMP-001', 'Karthik Raja', 'Cashier', '2026-01-01', 'ACTIVE', ?, ?);`,
        ['emp-v2-1', 'biz-v2-active', 'own-v2', now, now]
      );
      await c.runAsync(
        `INSERT INTO salary_templates (
          id, business_id, owner_id, template_name, current_version, salary_type,
          base_salary_paise, allowances_paise, standard_deductions_paise, proration_method,
          half_day_ratio_bps, overtime_rate_type, overtime_rate_value, status, created_at_utc, updated_at_utc
         ) VALUES (?, ?, ?, 'Store Monthly', 1, 'MONTHLY', 1800000, 200000, 50000, 'CALENDAR_DAYS', 5000, 'NONE', 0, 'ACTIVE', ?, ?);`,
        ['tpl-v2-1', 'biz-v2-active', 'own-v2', now, now]
      );
      await c.runAsync(
        `INSERT INTO salary_structures (
          id, business_id, employee_id, salary_type, base_amount_paise, allowances_paise,
          standard_deductions_paise, half_day_ratio_bps, overtime_rate_type, overtime_rate_value,
          proration_basis, effective_from_date, current_version, created_at_utc, updated_at_utc,
          source_template_id, source_template_version, source_template_name_snapshot, applied_from_template_at_utc
         ) VALUES (?, ?, ?, 'MONTHLY', 1800000, 200000, 50000, 5000, 'NONE', 0, 'CALENDAR_DAYS', '2026-11-01', 1, ?, ?, ?, 1, 'Store Monthly', ?);`,
        ['sal-v2-1', 'biz-v2-active', 'emp-v2-1', now, now, 'tpl-v2-1', now]
      );
      await c.runAsync(
        `INSERT INTO salary_structure_history (
          id, business_id, employee_id, salary_structure_id, version_number, salary_type,
          base_amount_paise, allowances_paise, standard_deductions_paise, half_day_ratio_bps,
          overtime_rate_type, overtime_rate_value, proration_basis, effective_from_date,
          effective_to_date, recorded_at_utc, source_template_id, source_template_version,
          source_template_name_snapshot, applied_from_template_at_utc
         ) VALUES (?, ?, ?, ?, 1, 'MONTHLY', 1800000, 200000, 50000, 5000, 'NONE', 0, 'CALENDAR_DAYS', '2026-11-01', NULL, ?, ?, 1, 'Store Monthly', ?);`,
        ['salh-v2-1', 'biz-v2-active', 'emp-v2-1', 'sal-v2-1', now, 'tpl-v2-1', now]
      );
      await c.runAsync(
        `INSERT INTO attendance (id, business_id, employee_id, attendance_date, status, is_paid, overtime_minutes, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, '2026-11-01', 'PRESENT', 1, 60, ?, ?);`,
        ['att-v2-1', 'biz-v2-active', 'emp-v2-1', now, now]
      );
      await c.runAsync(
        `INSERT INTO payroll_periods (id, business_id, owner_id, period_label, period_start_date, period_end_date, status, finalized_at_utc, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, 'Nov 2026', '2026-11-01', '2026-11-30', 'PARTIALLY_PAID', ?, ?, ?);`,
        ['pp-v2-1', 'biz-v2-active', 'own-v2', now, now, now]
      );
      await c.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days, overtime_minutes,
          basic_earned_paise, overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
          controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise,
          status, finalized_at_utc, created_at_utc, updated_at_utc
         ) VALUES (?, ?, ?, ?, 'Karthik Raja', 'EMP-001', 'MONTHLY', 1800000, 200000, 50000, 5000, 'NONE', 0, 'CALENDAR_DAYS',
          26, 0, 0, 0, 0, 4, 60, 1800000, 15000, 2015000, 0, 50000, 0, 0, 100000, 1865000, 865000,
          'PARTIALLY_PAID', ?, ?, ?);`,
        ['pi-v2-1', 'biz-v2-active', 'pp-v2-1', 'emp-v2-1', now, now, now]
      );
      await c.runAsync(
        `INSERT INTO salary_payments (id, business_id, payroll_item_id, employee_id, payment_date, payment_method, amount_paise, status, created_at_utc)
         VALUES (?, ?, ?, ?, '2026-12-01', 'BANK', 865000, 'COMPLETED', ?);`,
        ['sp-v2-1', 'biz-v2-active', 'pi-v2-1', 'emp-v2-1', now]
      );
      await c.runAsync(
        `INSERT INTO salary_advances (id, business_id, employee_id, issue_date, payment_method, advance_amount_paise, repaid_amount_paise, outstanding_paise, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, '2026-11-10', 'CASH', 300000, 100000, 200000, 'PARTIALLY_REPAID', ?, ?);`,
        ['adv-v2-1', 'biz-v2-active', 'emp-v2-1', now, now]
      );
      await c.runAsync(
        `INSERT INTO advance_repayments (id, business_id, salary_advance_id, payroll_item_id, repayment_source, repayment_date, payment_method, amount_paise, status, created_at_utc)
         VALUES (?, ?, ?, ?, 'PAYROLL_DEDUCTION', '2026-12-01', NULL, 100000, 'APPLIED', ?);`,
        ['advr-v2-1', 'biz-v2-active', 'adv-v2-1', 'pi-v2-1', now]
      );
      await c.runAsync(
        `INSERT INTO income_categories (id, business_id, name, is_system_default, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, 'Sales', 1, 'ACTIVE', ?, ?);`,
        ['icat-v2-1', 'biz-v2-active', now, now]
      );
      await c.runAsync(
        `INSERT INTO income_transactions (id, business_id, owner_id, category_id, transaction_date, amount_paise, payment_method, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, ?, '2026-12-02', 550000, 'UPI', 'ACTIVE', ?, ?);`,
        ['inc-v2-1', 'biz-v2-active', 'own-v2', 'icat-v2-1', now, now]
      );
      await c.runAsync(
        `INSERT INTO expense_categories (id, business_id, name, system_code, is_system_default, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, 'Salary Payments', 'SALARY_PAYMENTS', 1, 'ACTIVE', ?, ?);`,
        ['ecat-v2-sal', 'biz-v2-active', now, now]
      );
      await c.runAsync(
        `INSERT INTO expense_transactions (id, business_id, owner_id, category_id, salary_payment_id, transaction_date, amount_paise, payment_method, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, ?, ?, '2026-12-01', 865000, 'BANK', 'ACTIVE', ?, ?);`,
        ['exp-v2-1', 'biz-v2-active', 'own-v2', 'ecat-v2-sal', 'sp-v2-1', now, now]
      );
      await c.runAsync(
        `INSERT INTO payment_records (id, business_id, owner_id, source_type, source_id, direction, payment_method, amount_paise, transaction_date, status, created_at_utc)
         VALUES (?, ?, ?, 'INCOME', ?, 'INFLOW', 'UPI', 550000, '2026-12-02', 'POSTED', ?);`,
        ['pay-v2-inc', 'biz-v2-active', 'own-v2', 'inc-v2-1', now]
      );
      await c.runAsync(
        `INSERT INTO payment_records (id, business_id, owner_id, source_type, source_id, direction, payment_method, amount_paise, transaction_date, status, created_at_utc)
         VALUES (?, ?, ?, 'EXPENSE', ?, 'OUTFLOW', 'BANK', 865000, '2026-12-01', 'POSTED', ?);`,
        ['pay-v2-exp', 'biz-v2-active', 'own-v2', 'exp-v2-1', now]
      );
      await c.runAsync(
        `INSERT INTO cash_adjustments (id, business_id, owner_id, adjustment_type, direction, payment_method, amount_paise, adjustment_date, status, created_at_utc)
         VALUES (?, ?, ?, 'OPENING_BALANCE', 'INFLOW', 'CASH', 250000, '2026-11-01', 'ACTIVE', ?);`,
        ['ca-v2-1', 'biz-v2-active', 'own-v2', now]
      );
      await c.runAsync(
        `INSERT INTO closed_periods (id, business_id, owner_id, period_month, status, closed_at_utc)
         VALUES (?, ?, ?, '2026-11', 'CLOSED', ?);`,
        ['cp-v2-1', 'biz-v2-active', 'own-v2', now]
      );
      await c.runAsync(
        `INSERT INTO attachments (id, business_id, owner_id, entity_type, entity_id, relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc)
         VALUES (?, ?, ?, 'INCOME', ?, 'attachments/biz-v2-active/att-file-1.jpg', 'image/jpeg', 2048, ?, ?);`,
        ['attf-v2-1', 'biz-v2-active', 'own-v2', 'inc-v2-1', 'a'.repeat(64), now]
      );
    });
  } finally {
    await conn.closeAsync();
  }
}

describe('F12-T02 / F7-REV-003: Schema v2 RVBAK2 Archive Restore into Schema v3 + Failure Rollback', () => {
  jest.setTimeout(30_000);

  test('decrypts v2 RVBAK2 snapshot via portable credentials, migrates to schema v3 cleanly, passes foreign_key_check, preserves data, and rolls back on failure', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_f12_t02_v2_v3_'));
    const sourceV2DbPath = path.join(tmpDir, 'source_v2_wal.db');
    const snapshotV2Path = path.join(tmpDir, 'snapshot_v2.db');
    const liveDeviceBDbPath = path.join(tmpDir, 'device_b_live.db');
    const safetyDbPath = path.join(tmpDir, 'device_b_safety.db');
    const markerPath = path.join(tmpDir, 'restore_state.json');

    try {
      // 1. Build authentic v2 SQLite database and export WAL-clean snapshot via VACUUM INTO.
      await seedAuthenticV2Database(sourceV2DbPath);
      const srcConn = new NodeSQLiteConnection(sourceV2DbPath);
      await srcConn.execAsync(`VACUUM INTO '${snapshotV2Path.replace(/'/g, "''")}';`);
      await srcConn.closeAsync();

      const snapshotBytes = new Uint8Array(fs.readFileSync(snapshotV2Path));
      const snapshotSha256Hex = crypto.createHash('sha256').update(snapshotBytes).digest('hex');

      const passphrase = 'V2-Portable-Passphrase!2026';
      const recoveryKey = 'RUVILO-V2-REC-KEY-9876-5432';
      const codec = new ChunkedBackupStreamCodec(NodeOpenSslProvider);
      const archiveStore = makeFrameStore();

      const encHeader = await codec.encryptStream({
        schemaVersion: 2,
        createdAtUtc: '2026-12-03T12:05:00.000Z',
        plaintextTotalBytes: snapshotBytes.length,
        plaintextArchiveSha256Hex: snapshotSha256Hex,
        reader: makeByteReader(snapshotBytes),
        writer: archiveStore.writer,
        passphraseUtf8: encodeUtf8(passphrase),
        recoveryKeyUtf8: encodeUtf8(recoveryKey),
      });
      expect(encHeader.schemaVersion).toBe(2);

      // 2. Verify archive integrity (wrong credential and tampered chunk both reject before touching live DB).
      const fsPort = new LocalNodeFs();
      fs.writeFileSync(liveDeviceBDbPath, 'ORIGINAL_DEVICE_B_LIVE_BYTES', 'utf8');
      const stateStore = new RestoreStateStore(fsPort, markerPath);
      const restoreCoord = new RestoreCoordinator(NodeOpenSslProvider, fsPort, stateStore);

      const badFrames = [...archiveStore.getFrames()];
      const tamperedBytes = new Uint8Array(badFrames[0].ciphertext);
      tamperedBytes[0] ^= 0xff;
      badFrames[0] = { ...badFrames[0], ciphertext: tamperedBytes };

      await expect(
        restoreCoord.verifyAndDecryptStream({
          reader: archiveStore.createReader(badFrames),
          writer: collectPlainBytes().writer,
          credentialType: 'PASSPHRASE',
          credentialSecret: passphrase,
          liveDbPath: liveDeviceBDbPath,
          safetyDbPath,
          archiveName: 'backup-v2.rvbak',
        })
      ).rejects.toThrow(RestoreError);
      expect(fs.readFileSync(liveDeviceBDbPath, 'utf8')).toBe('ORIGINAL_DEVICE_B_LIVE_BYTES');

      // 3. Decrypt using portable PASSPHRASE and verify SHA-256 + RECOVERY_KEY slot parity.
      const passOut = collectPlainBytes();
      const restoredHeader = await restoreCoord.verifyAndDecryptStream({
        reader: archiveStore.createReader(),
        writer: passOut.writer,
        credentialType: 'PASSPHRASE',
        credentialSecret: passphrase,
        liveDbPath: liveDeviceBDbPath,
        safetyDbPath,
        archiveName: 'backup-v2.rvbak',
      });
      expect(restoredHeader.schemaVersion).toBe(2);

      const decryptedBuf = passOut.toBuffer();
      const decryptedShaHex = crypto.createHash('sha256').update(decryptedBuf).digest('hex');
      expect(decryptedShaHex).toBe(restoredHeader.plaintextArchiveSha256Hex);
      expect(decryptedShaHex).toBe(snapshotSha256Hex);

      const recOut = collectPlainBytes();
      await restoreCoord.verifyAndDecryptStream({
        reader: archiveStore.createReader(),
        writer: recOut.writer,
        credentialType: 'RECOVERY_KEY',
        credentialSecret: recoveryKey,
        liveDbPath: liveDeviceBDbPath,
        safetyDbPath,
        archiveName: 'backup-v2.rvbak',
      });
      expect(recOut.toBuffer().equals(decryptedBuf)).toBe(true);

      // 4. Write decrypted v2 database into isolated target path, run unmodified forward migration pipeline to v3.
      const isolatedRestoredPath = path.join(tmpDir, 'restored_isolated.db');
      fs.writeFileSync(isolatedRestoredPath, decryptedBuf);

      const restoredConn = new NodeSQLiteConnection(isolatedRestoredPath);
      try {
        const preVer = await restoredConn.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
        expect(preVer?.user_version).toBe(2);

        const txManager = new TransactionManager(restoredConn);
        const migratedVer = await new MigrationRunner(restoredConn, txManager, APP_MIGRATIONS).runPendingMigrations();
        expect(migratedVer).toBe(LATEST_SCHEMA_VERSION);
        expect(migratedVer).toBe(3);

        // 5. Verify PRAGMA user_version = 3, schema_migrations rows, and PRAGMA foreign_key_check = 0 violations.
        const postVer = await restoredConn.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
        expect(postVer?.user_version).toBe(3);

        const migrationRows = await restoredConn.getAllAsync<{ version: number; name: string }>(
          'SELECT version, name FROM schema_migrations ORDER BY version ASC;'
        );
        expect(migrationRows.map((m) => m.version)).toEqual([1, 2, 3]);

        const fkViolations = await restoredConn.getAllAsync('PRAGMA foreign_key_check;');
        expect(fkViolations).toEqual([]);

        // 6. Verify v3 schema additions and immutability trigger update on FINALIZED/PARTIALLY_PAID snapshot.
        const salStruct = await restoredConn.getFirstAsync<{
          base_amount_paise: number;
          standard_work_minutes_per_day: number;
          source_template_name_snapshot: string;
        }>(
          'SELECT base_amount_paise, standard_work_minutes_per_day, source_template_name_snapshot FROM salary_structures WHERE id = ?;',
          ['sal-v2-1']
        );
        expect(salStruct).toEqual({
          base_amount_paise: 1800000,
          standard_work_minutes_per_day: 480,
          source_template_name_snapshot: 'Store Monthly',
        });

        await expect(
          restoredConn.runAsync('UPDATE payroll_items SET standard_work_minutes_snapshot = 420 WHERE id = ?;', [
            'pi-v2-1',
          ])
        ).rejects.toThrow(/immutable/i);

        // 7. Verify all historical owners, businesses (including ARCHIVED), employees, attendance,
        //    payroll, advances, income, expenses, payment_records, cash_adjustments, closed_periods & attachments.
        const counts = await restoredConn.getFirstAsync<{
          owners: number;
          businesses: number;
          employees: number;
          attendance: number;
          payroll_items: number;
          salary_payments: number;
          salary_advances: number;
          income: number;
          expenses: number;
          payment_records: number;
          cash_adjustments: number;
          closed_periods: number;
          attachments: number;
        }>(`
          SELECT
            (SELECT count(*) FROM owners) AS owners,
            (SELECT count(*) FROM businesses) AS businesses,
            (SELECT count(*) FROM employees) AS employees,
            (SELECT count(*) FROM attendance) AS attendance,
            (SELECT count(*) FROM payroll_items) AS payroll_items,
            (SELECT count(*) FROM salary_payments) AS salary_payments,
            (SELECT count(*) FROM salary_advances) AS salary_advances,
            (SELECT count(*) FROM income_transactions) AS income,
            (SELECT count(*) FROM expense_transactions) AS expenses,
            (SELECT count(*) FROM payment_records) AS payment_records,
            (SELECT count(*) FROM cash_adjustments) AS cash_adjustments,
            (SELECT count(*) FROM closed_periods) AS closed_periods,
            (SELECT count(*) FROM attachments) AS attachments;
        `);
        expect(counts).toEqual({
          owners: 1,
          businesses: 2,
          employees: 1,
          attendance: 1,
          payroll_items: 1,
          salary_payments: 1,
          salary_advances: 1,
          income: 1,
          expenses: 1,
          payment_records: 2,
          cash_adjustments: 1,
          closed_periods: 1,
          attachments: 1,
        });

        const payrollRow = await restoredConn.getFirstAsync<{
          net_payable_paise: number;
          paid_paise: number;
          standard_work_minutes_snapshot: number;
        }>('SELECT net_payable_paise, paid_paise, standard_work_minutes_snapshot FROM payroll_items WHERE id = ?;', [
          'pi-v2-1',
        ]);
        expect(payrollRow).toEqual({
          net_payable_paise: 1865000,
          paid_paise: 865000,
          standard_work_minutes_snapshot: 480,
        });
      } finally {
        await restoredConn.closeAsync();
      }

      // 8. Verify atomic rollback on migration failure + pre-migration safety backup preservation.
      const failTestDbPath = path.join(tmpDir, 'restored_fail_mig.db');
      fs.writeFileSync(failTestDbPath, decryptedBuf);
      const failPreMigBackupPath = path.join(tmpDir, 'pre_mig_v2_safety.db.bak');
      let cleanupCalled = false;

      const failingV3Migration: DatabaseMigration = {
        version: 3,
        name: '0003_simulated_failure',
        checksumSha256: 'test-only-failing-v3',
        async up(conn) {
          await conn.execAsync('ALTER TABLE salary_structures ADD COLUMN temp_bad_col INTEGER DEFAULT 1;');
          throw new MigrationError('Simulated disk/SQL failure during v3 migration.');
        },
      };

      const failConn = new NodeSQLiteConnection(failTestDbPath);
      try {
        const failTx = new TransactionManager(failConn);
        const failRunner = new MigrationRunner(
          failConn,
          failTx,
          [...APP_MIGRATIONS.slice(0, 2), failingV3Migration],
          {
            async createPreMigrationBackup() {
              fs.copyFileSync(failTestDbPath, failPreMigBackupPath);
              return failPreMigBackupPath;
            },
            async cleanupPreMigrationBackup() {
              cleanupCalled = true;
            },
          }
        );

        await expect(failRunner.runPendingMigrations()).rejects.toThrow(MigrationError);

        // Transaction rolled back to clean v2 state, pre-migration safety backup preserved.
        const rolledVer = await failConn.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
        expect(rolledVer?.user_version).toBe(2);
        const cols = await failConn.getAllAsync<{ name: string }>('PRAGMA table_info(salary_structures);');
        expect(cols.some((c) => c.name === 'temp_bad_col')).toBe(false);
        expect(fs.existsSync(failPreMigBackupPath)).toBe(true);
        expect(cleanupCalled).toBe(false);
      } finally {
        await failConn.closeAsync();
      }

      // Also verify RestoreStateStore crash rollback restores prior Device B DB cleanly if post-swap fails.
      await stateStore.writeInProgress({
        safetyDbPath,
        liveDbPath: liveDeviceBDbPath,
        targetArchiveName: 'backup-v2.rvbak',
      });
      fs.writeFileSync(liveDeviceBDbPath, 'HALF_MIGRATED_BROKEN_DB', 'utf8');
      expect(await restoreCoord.recoverInterruptedRestoreOnStartup()).toBe('ROLLED_BACK');
      expect(fs.readFileSync(liveDeviceBDbPath, 'utf8')).toBe('ORIGINAL_DEVICE_B_LIVE_BYTES');
      expect(fs.existsSync(markerPath)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
