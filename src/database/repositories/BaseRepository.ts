import { nowUtcIso } from '@core/domain/BusinessDate';
import type { SQLiteConnection } from '../types';
import type { TransactionManager } from '../TransactionManager';

export abstract class BaseRepository {
  constructor(
    protected readonly db: SQLiteConnection,
    protected readonly txManager: TransactionManager
  ) {}

  protected utcNow(): string {
    return nowUtcIso();
  }
}
