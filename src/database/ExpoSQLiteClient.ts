import * as SQLite from 'expo-sqlite';
import { EncryptionKeyError, StorageError } from '@core/errors/AppError';
import { validateSqlCipherHexKey } from './KeyManager';
import type { SQLiteConnection, SQLiteRunResult, SqlBindValue } from './types';

export const DEFAULT_DATABASE_NAME = 'ruvilo_prod.db';

function escapeSqlStringLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function normalizeBindParams(params?: readonly SqlBindValue[]): SQLite.SQLiteBindParams {
  if (!params || params.length === 0) {
    return [];
  }
  return params.map((p) => (typeof p === 'bigint' ? Number(p) : p)) as SQLite.SQLiteBindParams;
}

export class ExpoSQLiteConnection implements SQLiteConnection {
  constructor(private readonly db: SQLite.SQLiteDatabase) {}

  async execAsync(source: string): Promise<void> {
    await this.db.execAsync(source);
  }

  async runAsync(source: string, params?: readonly SqlBindValue[]): Promise<SQLiteRunResult> {
    const result = await this.db.runAsync(source, normalizeBindParams(params));
    return {
      changes: result.changes,
      lastInsertRowId: result.lastInsertRowId,
    };
  }

  async getFirstAsync<T>(source: string, params?: readonly SqlBindValue[]): Promise<T | null> {
    return this.db.getFirstAsync<T>(source, normalizeBindParams(params));
  }

  async getAllAsync<T>(source: string, params?: readonly SqlBindValue[]): Promise<T[]> {
    return this.db.getAllAsync<T>(source, normalizeBindParams(params));
  }

  async closeAsync(): Promise<void> {
    await this.db.closeAsync();
  }

  async exportConsistentSnapshotAsync(targetFilePath: string): Promise<void> {
    const cleanPath = targetFilePath.replace(/^file:\/\//, '');
    await this.db.execAsync(`VACUUM INTO '${escapeSqlStringLiteral(cleanPath)}';`);
  }
}

/**
 * Generates 32 random bytes using SQLCipher's OpenSSL-backed `randomblob(32)`.
 */
export async function generateOpenSslRandomHex32Async(): Promise<string> {
  const memDb = await SQLite.openDatabaseAsync(':memory:', { useNewConnection: true });
  try {
    const row = await memDb.getFirstAsync<{ hex_key: string }>(
      'SELECT lower(hex(randomblob(32))) AS hex_key;'
    );
    if (!row?.hex_key) {
      throw new EncryptionKeyError('SQLCipher randomblob(32) failed to return entropy bytes.');
    }
    return row.hex_key;
  } finally {
    await memDb.closeAsync();
  }
}

/**
 * Opens an encrypted SQLCipher connection (`ADR-003`) using `{ useNewConnection: true }`,
 * applies `PRAGMA key` prior to any schema/data statement, verifies active SQLCipher and
 * valid decryption, and enforces `PRAGMA foreign_keys = ON` + `PRAGMA journal_mode = WAL`.
 */
export async function openEncryptedExpoSQLiteConnection(
  databaseName: string,
  keyHex: string,
  directory?: string
): Promise<{ connection: ExpoSQLiteConnection; sqlCipherVersion: string }> {
  const validatedHex = validateSqlCipherHexKey(keyHex);
  const rawDb = directory
    ? await SQLite.openDatabaseAsync(databaseName, { useNewConnection: true }, directory)
    : await SQLite.openDatabaseAsync(databaseName, { useNewConnection: true });
  try {
    await rawDb.execAsync(`PRAGMA key = "x'${validatedHex}'";`);
    const cipherRow = await rawDb.getFirstAsync<{ cipher_version: string }>(
      'PRAGMA cipher_version;'
    );
    if (!cipherRow?.cipher_version) {
      throw new EncryptionKeyError(
        'SQLCipher is not active on this binary (PRAGMA cipher_version returned empty).'
      );
    }

    // Force immediate HMAC/page-header verification before exposing connection.
    await rawDb.getFirstAsync<{ cnt: number }>(
      'SELECT count(*) AS cnt FROM sqlite_master;'
    );

    await rawDb.execAsync('PRAGMA foreign_keys = ON;');
    const journalRow = await rawDb.getFirstAsync<{ journal_mode: string }>(
      'PRAGMA journal_mode = WAL;'
    );
    if (journalRow?.journal_mode?.toLowerCase() !== 'wal') {
      throw new StorageError(
        `Expected WAL journal mode, received ${journalRow?.journal_mode ?? 'unknown'}.`
      );
    }

    return {
      connection: new ExpoSQLiteConnection(rawDb),
      sqlCipherVersion: cipherRow.cipher_version,
    };
  } catch (err) {
    try {
      await rawDb.closeAsync();
    } catch {
      // Ignore secondary close errors when key verification already failed.
    }
    if (err instanceof EncryptionKeyError || err instanceof StorageError) {
      throw err;
    }
    throw new EncryptionKeyError(
      'Failed to open SQLCipher database with provided key.',
      err instanceof Error ? err.message : String(err)
    );
  }
}
