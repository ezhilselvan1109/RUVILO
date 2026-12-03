import { MigrationError } from '@core/errors/AppError';
import { nowUtcIso } from '@core/domain/BusinessDate';
import { Logger } from '@core/logging/Logger';
import type { DatabaseMigration } from './migrations/types';
import type { TransactionManager } from './TransactionManager';
import type { SafetyBackupHandler, SQLiteConnection } from './types';

interface PragmaUserVersionRow {
  user_version: number;
}

interface ForeignKeyViolationRow {
  table: string;
  rowid: number;
  parent: string;
  fkid: number;
}

export class MigrationRunner {
  constructor(
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly migrations: readonly DatabaseMigration[],
    private readonly safetyBackupHandler?: SafetyBackupHandler
  ) {}

  async getCurrentVersion(): Promise<number> {
    const row = await this.db.getFirstAsync<PragmaUserVersionRow>('PRAGMA user_version;');
    return row?.user_version ?? 0;
  }

  async runPendingMigrations(): Promise<number> {
    await this.ensureMigrationsTable();

    const sorted = [...this.migrations].sort((a, b) => a.version - b.version);
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i].version !== i + 1) {
        throw new MigrationError(
          `Migration sequence gap at version ${sorted[i].version}; expected sequential version ${i + 1}.`
        );
      }
    }

    const targetVersion = sorted[sorted.length - 1]?.version ?? 0;
    const currentVersion = await this.getCurrentVersion();

    if (currentVersion > targetVersion) {
      throw new MigrationError(
        `Database schema version ${currentVersion} is newer than supported app version ${targetVersion}. Please update RUVILO.`
      );
    }

    if (currentVersion === targetVersion) {
      Logger.info('MigrationRunner', `Schema up-to-date at v${currentVersion}.`);
      return currentVersion;
    }

    let preMigrationBackupPath: string | null = null;
    if (currentVersion > 0 && this.safetyBackupHandler) {
      preMigrationBackupPath = await this.safetyBackupHandler.createPreMigrationBackup(currentVersion);
      Logger.info('MigrationRunner', `Created pre-migration safety backup for v${currentVersion}.`);
    }

    for (const migration of sorted) {
      if (migration.version <= currentVersion) {
        continue;
      }
      Logger.info('MigrationRunner', `Applying migration v${migration.version}: ${migration.name}`);
      await this.txManager.runInTransaction(async (conn) => {
        await migration.up(conn);

        const fkViolations = await conn.getAllAsync<ForeignKeyViolationRow>('PRAGMA foreign_key_check;');
        if (fkViolations.length > 0) {
          throw new MigrationError(
            `Migration v${migration.version} failed PRAGMA foreign_key_check (${fkViolations.length} violation(s)).`
          );
        }

        await conn.runAsync(
          `INSERT INTO schema_migrations (version, name, checksum_sha256, applied_at_utc)
           VALUES (?, ?, ?, ?);`,
          [migration.version, migration.name, migration.checksumSha256, nowUtcIso()]
        );

        await conn.execAsync(`PRAGMA user_version = ${migration.version};`);
      });
    }

    const finalVersion = await this.getCurrentVersion();
    if (preMigrationBackupPath && this.safetyBackupHandler) {
      await this.safetyBackupHandler.cleanupPreMigrationBackup(preMigrationBackupPath);
    }
    Logger.info('MigrationRunner', `Migrations completed cleanly at schema v${finalVersion}.`);
    return finalVersion;
  }

  private async ensureMigrationsTable(): Promise<void> {
    await this.db.execAsync(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        checksum_sha256 TEXT NOT NULL,
        applied_at_utc TEXT NOT NULL
      );
    `);
  }
}
