import { EncryptionKeyError, StorageError } from '@core/errors/AppError';

const mockCloseAsync = jest.fn<Promise<void>, []>(async () => {});
const mockExecAsync = jest.fn<Promise<void>, [string]>(async () => {});
const mockGetFirstAsync = jest.fn<Promise<unknown>, [string, unknown?]>();
const mockOpenDatabaseAsync = jest.fn<Promise<unknown>, [unknown, unknown]>(async () => ({
  execAsync: mockExecAsync,
  runAsync: jest.fn(),
  getFirstAsync: mockGetFirstAsync,
  getAllAsync: jest.fn(),
  closeAsync: mockCloseAsync,
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: (name: unknown, opts: unknown) => mockOpenDatabaseAsync(name, opts),
}));

import { openEncryptedExpoSQLiteConnection } from '@database/ExpoSQLiteClient';

describe('ExpoSQLiteClient Fail-Closed SQLCipher Guards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const validKey = 'a'.repeat(64);

  test('fails closed with EncryptionKeyError when SQLCipher cipher_version is missing (no plaintext fallback)', async () => {
    mockGetFirstAsync.mockImplementation(async (sql: string) => {
      if (sql.includes('PRAGMA cipher_version')) return { cipher_version: '' };
      return null;
    });

    await expect(openEncryptedExpoSQLiteConnection('ruvilo_prod.db', validKey)).rejects.toThrow(
      EncryptionKeyError
    );
    expect(mockCloseAsync).toHaveBeenCalledTimes(1);
    expect(mockExecAsync).toHaveBeenCalledWith(`PRAGMA key = "x'${validKey}'";`);
  });

  test('rejects wrong encryption key on verification query and closes handle cleanly', async () => {
    mockGetFirstAsync.mockImplementation(async (sql: string) => {
      if (sql.includes('PRAGMA cipher_version')) return { cipher_version: '4.7.0 community' };
      if (sql.includes('sqlite_master')) throw new Error('file is not a database');
      return null;
    });

    await expect(openEncryptedExpoSQLiteConnection('ruvilo_prod.db', validKey)).rejects.toThrow(
      EncryptionKeyError
    );
    expect(mockCloseAsync).toHaveBeenCalledTimes(1);
  });

  test('rejects non-WAL mode and configures foreign_keys + WAL + VACUUM INTO on valid SQLCipher open', async () => {
    mockGetFirstAsync.mockImplementation(async (sql: string) => {
      if (sql.includes('PRAGMA cipher_version')) return { cipher_version: '4.7.0 community' };
      if (sql.includes('sqlite_master')) return { cnt: 0 };
      if (sql.includes('PRAGMA journal_mode')) return { journal_mode: 'delete' };
      return null;
    });

    await expect(openEncryptedExpoSQLiteConnection('ruvilo_prod.db', validKey)).rejects.toThrow(
      StorageError
    );
    expect(mockCloseAsync).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    mockGetFirstAsync.mockImplementation(async (sql: string) => {
      if (sql.includes('PRAGMA cipher_version')) return { cipher_version: '4.7.0 community' };
      if (sql.includes('sqlite_master')) return { cnt: 1 };
      if (sql.includes('PRAGMA journal_mode')) return { journal_mode: 'wal' };
      return null;
    });

    const { connection, sqlCipherVersion } = await openEncryptedExpoSQLiteConnection(
      'ruvilo_prod.db',
      validKey
    );
    expect(sqlCipherVersion).toBe('4.7.0 community');
    expect(mockExecAsync).toHaveBeenNthCalledWith(1, `PRAGMA key = "x'${validKey}'";`);
    expect(mockExecAsync).toHaveBeenNthCalledWith(2, 'PRAGMA foreign_keys = ON;');

    await connection.exportConsistentSnapshotAsync("file:///data/user/0/com.ruvilo.app/cache/snap'test.db");
    expect(mockExecAsync).toHaveBeenLastCalledWith(
      "VACUUM INTO '/data/user/0/com.ruvilo.app/cache/snap''test.db';"
    );
  });
});
