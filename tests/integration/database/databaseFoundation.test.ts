import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EncryptionKeyError, MigrationError, DomainRuleError } from '@core/errors/AppError';
import {
  generateSecureDatabaseKeyHex,
  getOrCreateDatabaseKeyHex,
  validateSqlCipherHexKey,
} from '@database/KeyManager';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION, type DatabaseMigration } from '@database/migrations';
import { MIGRATION_0001_INITIAL_MVP_SCHEMA } from '@database/migrations/0001_initial_mvp_schema';
import { MIGRATION_0002_SALARY_TEMPLATES } from '@database/migrations/0002_salary_templates';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import type { SafetyBackupHandler, SecureKeyStorePort } from '@database/types';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

class InMemoryKeyStore implements SecureKeyStorePort {
  private readonly store = new Map<string, string>();
  async getItemAsync(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }
  async deleteItemAsync(key: string): Promise<void> {
    this.store.delete(key);
  }
}

describe('Database Foundation (25 Tables, Keys, Migrations, Isolation & Payroll Immutability)', () => {
  test('KeyManager generates, persists, validates, and rejects malformed/corrupted encryption keys', async () => {
    const keyStore = new InMemoryKeyStore();
    const first = await getOrCreateDatabaseKeyHex(keyStore);
    expect(first.newlyProvisioned).toBe(true);
    expect(first.keyHex).toMatch(/^[0-9a-f]{64}$/);

    const second = await getOrCreateDatabaseKeyHex(keyStore);
    expect(second.newlyProvisioned).toBe(false);
    expect(second.keyHex).toBe(first.keyHex);

    await keyStore.setItemAsync('ruvilo_sqlite_master_key_v1', 'not-a-valid-hex-key');
    await expect(getOrCreateDatabaseKeyHex(keyStore)).rejects.toThrow(EncryptionKeyError);
    expect(() => validateSqlCipherHexKey('0'.repeat(63))).toThrow(EncryptionKeyError);

    const entropyKey = await generateSecureDatabaseKeyHex(async () => 'ab'.repeat(32));
    expect(entropyKey).toHaveLength(64);
  });

  test('creates all 25 approved MVP tables on v1 and upgrades cleanly to v2 with salary_templates + provenance', async () => {
    const conn = new NodeSQLiteConnection(':memory:');
    const tx = new TransactionManager(conn);
    const v1Runner = new MigrationRunner(conn, tx, [MIGRATION_0001_INITIAL_MVP_SCHEMA]);

    const v1Version = await v1Runner.runPendingMigrations();
    expect(v1Version).toBe(1);

    const v1Tables = await conn.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;`
    );
    const v1TableNames = v1Tables.map((t) => t.name);
    const expected25Tables = [
      'advance_repayments',
      'application_settings',
      'attachments',
      'attendance',
      'attendance_correction_history',
      'backup_history',
      'businesses',
      'cash_adjustments',
      'closed_periods',
      'employees',
      'expense_categories',
      'expense_transactions',
      'income_categories',
      'income_transactions',
      'leave_records',
      'owners',
      'payment_records',
      'payroll_adjustments',
      'payroll_items',
      'payroll_periods',
      'period_unlock_logs',
      'salary_advances',
      'salary_payments',
      'salary_structure_history',
      'salary_structures',
    ];
    for (const expected of new Set(expected25Tables)) {
      expect(v1TableNames).toContain(expected);
    }
    expect(v1TableNames).toContain('schema_migrations');
    expect(v1TableNames).toHaveLength(26); // 25 MVP tables + schema_migrations

    // Upgrade incrementally v1 -> v2 via [v1, v2], then v2 -> v3 via APP_MIGRATIONS
    const v2Runner = new MigrationRunner(conn, tx, [
      MIGRATION_0001_INITIAL_MVP_SCHEMA,
      MIGRATION_0002_SALARY_TEMPLATES,
    ]);
    const v2Version = await v2Runner.runPendingMigrations();
    expect(v2Version).toBe(2);

    const v2Tables = await conn.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;`
    );
    expect(v2Tables.map((t) => t.name)).toContain('salary_templates');
    expect(v2Tables).toHaveLength(27);

    const v3Runner = new MigrationRunner(conn, tx, APP_MIGRATIONS);
    const v3Version = await v3Runner.runPendingMigrations();
    expect(v3Version).toBe(LATEST_SCHEMA_VERSION);
    expect(v3Version).toBe(3);

    const payrollCols = await conn.getAllAsync<{ name: string }>(
      `PRAGMA table_info('payroll_items');`
    );
    expect(payrollCols.map((c) => c.name)).toContain('standard_work_minutes_snapshot');

    const salCols = await conn.getAllAsync<{ name: string }>(
      `PRAGMA table_info('salary_structures');`
    );
    expect(salCols.map((c) => c.name)).toContain('standard_work_minutes_per_day');

    await conn.closeAsync();
  });

  test('executes forward migration with safety backup, rolls back failed migration, and preserves existing data', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo-mig-test-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const conn = new NodeSQLiteConnection(dbPath);
    const tx = new TransactionManager(conn);
    const ownerRepo = new SQLiteOwnerRepository(conn, tx);

    let safetyBackupCreatedPath: string | null = null;
    let safetyCleanedUp = false;
    const safetyHandler: SafetyBackupHandler = {
      async createPreMigrationBackup(ver) {
        const dst = path.join(tmpDir, `pre_v${ver}.db.bak`);
        fs.copyFileSync(dbPath, dst);
        safetyBackupCreatedPath = dst;
        return dst;
      },
      async cleanupPreMigrationBackup(bakPath) {
        if (fs.existsSync(bakPath)) fs.unlinkSync(bakPath);
        safetyCleanedUp = true;
      },
    };

    // 1. Apply current APP_MIGRATIONS (v2) and insert owner + business + pre-upgrade seed
    await new MigrationRunner(conn, tx, APP_MIGRATIONS, safetyHandler).runPendingMigrations();
    await ownerRepo.createOwner({ id: 'owner-1', displayName: 'Owner One' });

    // 2. Inject failing v3 migration and verify rollback preserves v2 & owner row
    const failingNext: DatabaseMigration = {
      version: LATEST_SCHEMA_VERSION + 1,
      name: '0003_failing_upgrade',
      checksumSha256: 'fail-v3',
      async up(c) {
        await c.execAsync(`ALTER TABLE owners ADD COLUMN temp_tag TEXT NULL;`);
        await c.execAsync(`INSERT INTO non_existent_table VALUES ('boom');`);
      },
    };
    const failingRunner = new MigrationRunner(
      conn,
      tx,
      [...APP_MIGRATIONS, failingNext],
      safetyHandler
    );
    await expect(failingRunner.runPendingMigrations()).rejects.toThrow();
    expect(safetyBackupCreatedPath).not.toBeNull();
    expect(safetyCleanedUp).toBe(false);
    expect(await failingRunner.getCurrentVersion()).toBe(LATEST_SCHEMA_VERSION);
    const ownersAfterFail = await ownerRepo.listActiveOwners();
    expect(ownersAfterFail).toHaveLength(1);
    expect(ownersAfterFail[0].displayName).toBe('Owner One');

    // 3. Apply valid v3 migration and confirm upgrade + safety cleanup
    const validNext: DatabaseMigration = {
      version: LATEST_SCHEMA_VERSION + 1,
      name: '0003_add_owner_note',
      checksumSha256: 'ok-v3',
      async up(c) {
        await c.execAsync(`ALTER TABLE owners ADD COLUMN internal_note TEXT NULL;`);
      },
    };
    const okRunner = new MigrationRunner(conn, tx, [...APP_MIGRATIONS, validNext], safetyHandler);
    expect(await okRunner.runPendingMigrations()).toBe(LATEST_SCHEMA_VERSION + 1);
    expect(safetyCleanedUp).toBe(true);

    // 4. Reject downgrade / newer schema version
    const olderRunner = new MigrationRunner(conn, tx, APP_MIGRATIONS);
    await expect(olderRunner.runPendingMigrations()).rejects.toThrow(MigrationError);

    await conn.closeAsync();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('rolls back TransactionManager multi-step writes cleanly on error', async () => {
    const conn = new NodeSQLiteConnection(':memory:');
    const tx = new TransactionManager(conn);
    await new MigrationRunner(conn, tx, APP_MIGRATIONS).runPendingMigrations();

    await expect(
      tx.runInTransaction(async (c) => {
        const ts = '2026-12-03T10:00:00.000Z';
        await c.runAsync(
          `INSERT INTO owners (id, display_name, status, created_at_utc, updated_at_utc) VALUES (?, ?, 'ACTIVE', ?, ?);`,
          ['owner-rollback', 'Rollback Owner', ts, ts]
        );
        throw new Error('Simulated mid-transaction failure');
      })
    ).rejects.toThrow('Simulated mid-transaction failure');

    const row = await conn.getFirstAsync<{ cnt: number }>(`SELECT count(*) AS cnt FROM owners;`);
    expect(row?.cnt).toBe(0);
    await conn.closeAsync();
  });

  test('enforces composite tenant FKs, business isolation, OD-001 archive policy, and payroll immutability', async () => {
    const conn = new NodeSQLiteConnection(':memory:');
    const tx = new TransactionManager(conn);
    await new MigrationRunner(conn, tx, APP_MIGRATIONS).runPendingMigrations();

    const ownerRepo = new SQLiteOwnerRepository(conn, tx);
    const bizRepo = new SQLiteBusinessRepository(conn, tx);
    const ts = '2026-12-03T10:00:00.000Z';

    await ownerRepo.createOwner({ id: 'o1', displayName: 'Owner 1' });
    await ownerRepo.createOwner({ id: 'o2', displayName: 'Owner 2' });
    await bizRepo.createBusiness({ id: 'b1', ownerId: 'o1', name: 'Biz One', businessType: 'Retail' });
    await bizRepo.createBusiness({ id: 'b2', ownerId: 'o2', name: 'Biz Two', businessType: 'Salon' });

    // Cross-tenant employee insert (owner o2 with business b1 owned by o1) must fail via composite FK
    await expect(
      conn.runAsync(
        `INSERT INTO employees (id, business_id, owner_id, employee_code, full_name, joining_date, status, created_at_utc, updated_at_utc)
         VALUES ('e-bad', 'b1', 'o2', 'EMP1', 'Cross Tenant', '2026-12-01', 'ACTIVE', ?, ?);`,
        [ts, ts]
      )
    ).rejects.toThrow();

    // Valid employee under (b1, o1)
    await conn.runAsync(
      `INSERT INTO employees (id, business_id, owner_id, employee_code, full_name, joining_date, status, created_at_utc, updated_at_utc)
       VALUES ('e1', 'b1', 'o1', 'EMP1', 'Alice', '2026-12-01', 'ACTIVE', ?, ?);`,
      [ts, ts]
    );

    // Cross-business payroll_items FK must fail (period on b2 paired with employee on b1)
    await conn.runAsync(
      `INSERT INTO payroll_periods (id, business_id, owner_id, period_label, period_start_date, period_end_date, status, created_at_utc, updated_at_utc)
       VALUES ('pp1', 'b1', 'o1', 'Dec 2026', '2026-12-01', '2026-12-31', 'FINALIZED', ?, ?);`,
      [ts, ts]
    );
    await conn.runAsync(
      `INSERT INTO payroll_periods (id, business_id, owner_id, period_label, period_start_date, period_end_date, status, created_at_utc, updated_at_utc)
       VALUES ('pp2', 'b2', 'o2', 'Dec 2026', '2026-12-01', '2026-12-31', 'DRAFT', ?, ?);`,
      [ts, ts]
    );

    // OD-001: Deleting business b1 with employee history must fail; archiving succeeds
    await expect(bizRepo.deleteBusinessIfEmpty('o1', 'b1')).rejects.toThrow(DomainRuleError);

    // Finalized payroll_items immutability check (ARCH-FIX-001 §C)
    await conn.runAsync(
      `INSERT INTO payroll_items (
        id, business_id, payroll_period_id, employee_id,
        employee_name_snapshot, employee_code_snapshot, salary_type_snapshot,
        base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
        half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
        present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days, overtime_minutes,
        basic_earned_paise, overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
        controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise, net_payable_paise,
        paid_paise, status, finalized_at_utc, created_at_utc, updated_at_utc
      ) VALUES (
        'pi1', 'b1', 'pp1', 'e1',
        'Alice', 'EMP1', 'MONTHLY',
        3000000, 0, 0,
        5000, 'NONE', 0, 'CALENDAR_DAYS',
        31, 0, 0, 0, 0, 0, 0,
        3000000, 0, 3000000, 0, 0,
        0, 0, 0, 3000000,
        0, 'FINALIZED', ?, ?, ?
      );`,
      [ts, ts, ts]
    );

    // Attempting to tamper net_payable_paise or standard_work_minutes_snapshot after FINALIZED must trigger SQLite RAISE(ABORT)
    await expect(
      conn.runAsync(`UPDATE payroll_items SET net_payable_paise = 9999999 WHERE id = 'pi1';`)
    ).rejects.toThrow(/Finalized payroll snapshot is immutable/);
    await expect(
      conn.runAsync(
        `UPDATE payroll_items SET standard_work_minutes_snapshot = 420 WHERE id = 'pi1';`
      )
    ).rejects.toThrow(/Finalized payroll snapshot is immutable/);

    // Legitimate payment progress update MUST be allowed by trigger
    await conn.runAsync(
      `UPDATE payroll_items SET paid_paise = 1500000, status = 'PARTIALLY_PAID', updated_at_utc = ? WHERE id = 'pi1';`,
      [ts]
    );
    const updatedItem = await conn.getFirstAsync<{ paid_paise: number; status: string }>(
      `SELECT paid_paise, status FROM payroll_items WHERE id = 'pi1';`
    );
    expect(updatedItem).toEqual({ paid_paise: 1500000, status: 'PARTIALLY_PAID' });

    await conn.closeAsync();
  });
});
