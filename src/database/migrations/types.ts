import type { SQLiteConnection } from '../types';

export interface DatabaseMigration {
  readonly version: number;
  readonly name: string;
  readonly checksumSha256: string;
  up(db: SQLiteConnection): Promise<void>;
}
