// Uses Node 22.23.5 built-in `node:sqlite` (`DatabaseSync`) for real SQLite engine integration tests.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
import type { SQLiteConnection, SQLiteRunResult, SqlBindValue } from '@database/types';

export class NodeSQLiteConnection implements SQLiteConnection {
  private readonly db: InstanceType<typeof DatabaseSync>;

  constructor(filename = ':memory:') {
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  async execAsync(source: string): Promise<void> {
    this.db.exec(source);
  }

  async runAsync(source: string, params: readonly SqlBindValue[] = []): Promise<SQLiteRunResult> {
    const stmt = this.db.prepare(source);
    const info = stmt.run(...params);
    return {
      changes: Number(info.changes),
      lastInsertRowId: Number(info.lastInsertRowid),
    };
  }

  async getFirstAsync<T>(source: string, params: readonly SqlBindValue[] = []): Promise<T | null> {
    const stmt = this.db.prepare(source);
    const row = stmt.get(...params);
    return (row as T | undefined) ?? null;
  }

  async getAllAsync<T>(source: string, params: readonly SqlBindValue[] = []): Promise<T[]> {
    const stmt = this.db.prepare(source);
    return stmt.all(...params) as T[];
  }

  async closeAsync(): Promise<void> {
    this.db.close();
  }
}
