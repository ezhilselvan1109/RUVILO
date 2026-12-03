export type SqlBindValue = string | number | bigint | Uint8Array | null;

export interface SQLiteRunResult {
  readonly changes: number;
  readonly lastInsertRowId: number;
}

export interface SQLiteConnection {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params?: readonly SqlBindValue[]): Promise<SQLiteRunResult>;
  getFirstAsync<T>(source: string, params?: readonly SqlBindValue[]): Promise<T | null>;
  getAllAsync<T>(source: string, params?: readonly SqlBindValue[]): Promise<T[]>;
  closeAsync(): Promise<void>;
}

export interface SafetyBackupHandler {
  createPreMigrationBackup(currentVersion: number): Promise<string>;
  cleanupPreMigrationBackup(backupPath: string): Promise<void>;
}

export interface SecureKeyStorePort {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface DatabaseBootstrapResult {
  readonly connection: SQLiteConnection;
  readonly schemaVersion: number;
  readonly sqlCipherVersion: string | null;
  readonly databaseName: string;
}
