import { BaseRepository } from '@database/repositories/BaseRepository';

export type BackupTriggerType = 'MANUAL' | 'AUTOMATIC' | 'RESTORE';
export type BackupRunStatus = 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

export interface BackupHistoryRecord {
  readonly id: string;
  readonly triggerType: BackupTriggerType;
  readonly driveFileId: string | null;
  readonly archiveName: string;
  readonly schemaVersion: number;
  readonly archiveSizeBytes: number | null;
  readonly sha256Hex: string | null;
  readonly encryptionSchemeVersion: number;
  readonly status: BackupRunStatus;
  readonly errorCode: string | null;
  readonly errorSummary: string | null;
  readonly startedAtUtc: string;
  readonly completedAtUtc: string | null;
}

export interface BackupHistoryRepository {
  recordStart(input: {
    id: string;
    triggerType: BackupTriggerType;
    archiveName: string;
    schemaVersion: number;
    encryptionSchemeVersion: number;
  }): Promise<void>;
  markCompleted(input: {
    id: string;
    status: Exclude<BackupRunStatus, 'IN_PROGRESS'>;
    driveFileId?: string | null;
    archiveSizeBytes?: number | null;
    sha256Hex?: string | null;
    errorCode?: string | null;
    errorSummary?: string | null;
  }): Promise<void>;
  listRecent(limit?: number): Promise<BackupHistoryRecord[]>;
  getLastSucceeded(): Promise<BackupHistoryRecord | null>;
  markStaleInProgressAsFailed(reason?: string): Promise<number>;
}

interface BackupHistoryDbRow {
  id: string;
  trigger_type: BackupTriggerType;
  drive_file_id: string | null;
  archive_name: string;
  schema_version: number;
  archive_size_bytes: number | null;
  sha256_hex: string | null;
  encryption_scheme_version: number;
  status: BackupRunStatus;
  error_code: string | null;
  error_summary: string | null;
  started_at_utc: string;
  completed_at_utc: string | null;
}

export class SQLiteBackupHistoryRepository
  extends BaseRepository
  implements BackupHistoryRepository
{
  async recordStart(input: {
    id: string;
    triggerType: BackupTriggerType;
    archiveName: string;
    schemaVersion: number;
    encryptionSchemeVersion: number;
  }): Promise<void> {
    const now = this.utcNow();
    await this.txManager.runInTransaction(async (conn) => {
      await conn.runAsync(
        `INSERT INTO backup_history (
          id, trigger_type, drive_file_id, archive_name, schema_version,
          archive_size_bytes, sha256_hex, encryption_scheme_version, status,
          error_code, error_summary, started_at_utc, completed_at_utc
        ) VALUES (?, ?, NULL, ?, ?, NULL, NULL, ?, 'IN_PROGRESS', NULL, NULL, ?, NULL);`,
        [
          input.id,
          input.triggerType,
          input.archiveName,
          input.schemaVersion,
          input.encryptionSchemeVersion,
          now,
        ]
      );
    });
  }

  async markCompleted(input: {
    id: string;
    status: Exclude<BackupRunStatus, 'IN_PROGRESS'>;
    driveFileId?: string | null;
    archiveSizeBytes?: number | null;
    sha256Hex?: string | null;
    errorCode?: string | null;
    errorSummary?: string | null;
  }): Promise<void> {
    const now = this.utcNow();
    await this.txManager.runInTransaction(async (conn) => {
      await conn.runAsync(
        `UPDATE backup_history
         SET status = ?,
             drive_file_id = COALESCE(?, drive_file_id),
             archive_size_bytes = COALESCE(?, archive_size_bytes),
             sha256_hex = COALESCE(?, sha256_hex),
             error_code = ?,
             error_summary = ?,
             completed_at_utc = ?
         WHERE id = ?;`,
        [
          input.status,
          input.driveFileId ?? null,
          input.archiveSizeBytes ?? null,
          input.sha256Hex ?? null,
          input.errorCode ?? null,
          input.errorSummary ?? null,
          now,
          input.id,
        ]
      );
    });
  }

  async listRecent(limit = 20): Promise<BackupHistoryRecord[]> {
    const rows = await this.db.getAllAsync<BackupHistoryDbRow>(
      `SELECT id, trigger_type, drive_file_id, archive_name, schema_version,
              archive_size_bytes, sha256_hex, encryption_scheme_version, status,
              error_code, error_summary, started_at_utc, completed_at_utc
       FROM backup_history
       ORDER BY started_at_utc DESC
       LIMIT ?;`,
      [limit]
    );
    return rows.map((row) => ({
      id: row.id,
      triggerType: row.trigger_type,
      driveFileId: row.drive_file_id,
      archiveName: row.archive_name,
      schemaVersion: row.schema_version,
      archiveSizeBytes: row.archive_size_bytes,
      sha256Hex: row.sha256_hex,
      encryptionSchemeVersion: row.encryption_scheme_version,
      status: row.status,
      errorCode: row.error_code,
      errorSummary: row.error_summary,
      startedAtUtc: row.started_at_utc,
      completedAtUtc: row.completed_at_utc,
    }));
  }

  async getLastSucceeded(): Promise<BackupHistoryRecord | null> {
    const row = await this.db.getFirstAsync<BackupHistoryDbRow>(
      `SELECT id, trigger_type, drive_file_id, archive_name, schema_version,
              archive_size_bytes, sha256_hex, encryption_scheme_version, status,
              error_code, error_summary, started_at_utc, completed_at_utc
       FROM backup_history
       WHERE status = 'SUCCEEDED'
       ORDER BY COALESCE(completed_at_utc, started_at_utc) DESC
       LIMIT 1;`
    );
    if (!row) return null;
    return {
      id: row.id,
      triggerType: row.trigger_type,
      driveFileId: row.drive_file_id,
      archiveName: row.archive_name,
      schemaVersion: row.schema_version,
      archiveSizeBytes: row.archive_size_bytes,
      sha256Hex: row.sha256_hex,
      encryptionSchemeVersion: row.encryption_scheme_version,
      status: row.status,
      errorCode: row.error_code,
      errorSummary: row.error_summary,
      startedAtUtc: row.started_at_utc,
      completedAtUtc: row.completed_at_utc,
    };
  }

  async markStaleInProgressAsFailed(
    reason = 'Backup run interrupted before upload confirmation.'
  ): Promise<number> {
    const now = this.utcNow();
    let updated = 0;
    await this.txManager.runInTransaction(async (conn) => {
      const res = await conn.runAsync(
        `UPDATE backup_history
         SET status = 'FAILED',
             error_code = 'BACKUP_INTERRUPTED',
             error_summary = ?,
             completed_at_utc = ?
         WHERE status = 'IN_PROGRESS';`,
        [reason, now]
      );
      updated = res.changes;
    });
    return updated;
  }
}
