import { DatabaseError } from '@core/errors/AppError';
import type { SQLiteConnection } from './types';

/**
 * Application-serialized TransactionManager (`ADR-004`).
 *
 * Uses `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` serialized over an already-keyed
 * `SQLiteConnection` mutex. Deliberately avoids `expo-sqlite`'s
 * `withExclusiveTransactionAsync()`, which Step 7.1 verified creates an un-keyed
 * secondary connection (`useNewConnection: true`) incompatible with SQLCipher.
 */
export class TransactionManager {
  private queueTail: Promise<void> = Promise.resolve();
  private inTransaction = false;

  constructor(private readonly db: SQLiteConnection) {}

  async runInTransaction<T>(work: (conn: SQLiteConnection) => Promise<T>): Promise<T> {
    if (this.inTransaction) {
      throw new DatabaseError(
        'Nested TransactionManager.runInTransaction() calls are not supported; pass the active connection through the transaction boundary.'
      );
    }

    let releaseLock!: () => void;
    const waitTurn = this.queueTail;
    this.queueTail = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    await waitTurn;
    this.inTransaction = true;
    try {
      await this.db.execAsync('BEGIN IMMEDIATE;');
      try {
        const result = await work(this.db);
        await this.db.execAsync('COMMIT;');
        return result;
      } catch (innerErr) {
        try {
          await this.db.execAsync('ROLLBACK;');
        } catch {
          // Preserve the original failure that triggered rollback.
        }
        throw innerErr;
      }
    } finally {
      this.inTransaction = false;
      releaseLock();
    }
  }
}
