import fs from 'node:fs';
import path from 'node:path';
import {
  BackupError,
  CryptoProviderNotConfiguredError,
  RestoreError,
  SecurityError,
} from '@core/errors/AppError';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS } from '@database/migrations';
import { MigrationRunner } from '@database/MigrationRunner';
import { ApplicationSettingsRepository } from '@features/settings/repositories/ApplicationSettingsRepository';
import type { StreamArchiveHeader } from '@infra/crypto/ChunkedArchiveFormat';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const mockBiometricState = {
  hasHardware: true,
  isEnrolled: true,
  authResult: { success: true } as { success: boolean; error?: string },
  lastAuthOptions: null as Record<string, unknown> | null,
  throwOnHardware: false,
  throwOnAuth: false,
};

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => {
    if (mockBiometricState.throwOnHardware) {
      throw new Error('Hardware probe failed');
    }
    return mockBiometricState.hasHardware;
  },
  isEnrolledAsync: async () => mockBiometricState.isEnrolled,
  authenticateAsync: async (options: Record<string, unknown>) => {
    mockBiometricState.lastAuthOptions = options;
    if (mockBiometricState.throwOnAuth) {
      throw new Error('Biometric keystore locked');
    }
    return mockBiometricState.authResult;
  },
}));

const mockSecureStoreMap = new Map<string, string>();
const mockSecureStoreCalls: Array<{ op: string; key: string; options?: unknown }> = [];

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
  getItemAsync: async (key: string, options?: unknown) => {
    mockSecureStoreCalls.push({ op: 'get', key, options });
    return mockSecureStoreMap.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string, options?: unknown) => {
    mockSecureStoreCalls.push({ op: 'set', key, options });
    mockSecureStoreMap.set(key, value);
  },
  deleteItemAsync: async (key: string, options?: unknown) => {
    mockSecureStoreCalls.push({ op: 'delete', key, options });
    mockSecureStoreMap.delete(key);
  },
}));

const virtualFiles = new Map<string, Uint8Array>();

jest.mock('expo-file-system', () => ({
  File: class MockExpoFile {
    constructor(private readonly uri: string) {}
    get exists(): boolean {
      return virtualFiles.has(this.uri);
    }
    get size(): number {
      return virtualFiles.get(this.uri)?.length ?? 0;
    }
    create(): void {
      virtualFiles.set(this.uri, new Uint8Array(0));
    }
    delete(): void {
      virtualFiles.delete(this.uri);
    }
    open() {
      const uri = this.uri;
      let cursor = 0;
      let closed = false;
      return {
        get offset(): number {
          return cursor;
        },
        readBytes(len: number): Uint8Array {
          if (closed) throw new Error('Handle closed');
          const buf = virtualFiles.get(uri) ?? new Uint8Array(0);
          const slice = buf.slice(cursor, cursor + len);
          cursor += slice.length;
          return slice;
        },
        writeBytes(chunk: Uint8Array): void {
          if (closed) throw new Error('Handle closed');
          const existing = virtualFiles.get(uri) ?? new Uint8Array(0);
          const next = new Uint8Array(existing.length + chunk.length);
          next.set(existing, 0);
          next.set(chunk, existing.length);
          virtualFiles.set(uri, next);
          cursor = next.length;
        },
        close(): void {
          closed = true;
        },
      };
    }
  },
}));

import { ExpoBiometricAuthService } from '@infra/security/BiometricAuthService';
import { ExpoSecureStorageService } from '@infra/security/SecureStorageService';
import { QuickCryptoProvider } from '@infra/crypto/QuickCryptoProvider';
import {
  ExpoFileEncryptedChunkReader,
  ExpoFileEncryptedChunkWriter,
  ExpoFilePlaintextChunkReader,
  ExpoFilePlaintextChunkWriter,
} from '@infra/crypto/FileChunkedStreamAdapters';

describe('MW-02 Security Foundation, Wrappers, Stream Adapters & Config Hygiene', () => {
  beforeEach(() => {
    mockBiometricState.hasHardware = true;
    mockBiometricState.isEnrolled = true;
    mockBiometricState.authResult = { success: true };
    mockBiometricState.lastAuthOptions = null;
    mockBiometricState.throwOnHardware = false;
    mockBiometricState.throwOnAuth = false;
    mockSecureStoreMap.clear();
    mockSecureStoreCalls.length = 0;
    virtualFiles.clear();
  });

  test('ExpoBiometricAuthService fails closed and enforces disableDeviceFallback: true (OD-009)', async () => {
    const bio = new ExpoBiometricAuthService();

    expect(await bio.getCapability()).toEqual({
      hasHardware: true,
      isEnrolled: true,
      available: true,
    });

    const okRes = await bio.authenticate('Unlock RUVILO');
    expect(okRes).toEqual({ success: true });
    expect(mockBiometricState.lastAuthOptions).toEqual({
      promptMessage: 'Unlock RUVILO',
      cancelLabel: 'Use App PIN',
      disableDeviceFallback: true,
    });

    mockBiometricState.isEnrolled = false;
    const unEnrolled = await bio.authenticate('Unlock RUVILO');
    expect(unEnrolled.success).toBe(false);
    expect(unEnrolled.reason).toContain('not enrolled');

    mockBiometricState.isEnrolled = true;
    mockBiometricState.authResult = { success: false, error: 'user_cancel' };
    const cancelled = await bio.authenticate('Unlock RUVILO');
    expect(cancelled).toEqual({ success: false, reason: 'user_cancel' });

    mockBiometricState.throwOnHardware = true;
    expect(await bio.getCapability()).toEqual({
      hasHardware: false,
      isEnrolled: false,
      available: false,
    });

    mockBiometricState.throwOnHardware = false;
    mockBiometricState.throwOnAuth = true;
    const errRes = await bio.authenticate('Unlock RUVILO');
    expect(errRes).toEqual({ success: false, reason: 'Biometric keystore locked' });
  });

  test('ExpoSecureStorageService binds AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY across get/set/delete', async () => {
    const store = new ExpoSecureStorageService();
    await store.setItemAsync('ruvilo_db_key_v1', 'deadbeef');
    expect(await store.getItemAsync('ruvilo_db_key_v1')).toBe('deadbeef');
    await store.deleteItemAsync('ruvilo_db_key_v1');
    expect(await store.getItemAsync('ruvilo_db_key_v1')).toBeNull();

    expect(mockSecureStoreCalls.every((c) => {
      const opts = c.options as { keychainAccessible?: string } | undefined;
      return opts?.keychainAccessible === 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';
    })).toBe(true);
  });

  test('ApplicationSettingsRepository blocks secret keys from SQLite and persists non-secret preferences', async () => {
    const conn = new NodeSQLiteConnection(':memory:');
    await conn.execAsync('PRAGMA foreign_keys = ON;');
    const txManager = new TransactionManager(conn);
    await new MigrationRunner(conn, txManager, APP_MIGRATIONS).runPendingMigrations();

    try {
      const repo = new ApplicationSettingsRepository(conn, txManager);
      const forbiddenKeys = [
        'owner_pin_v1',
        'backup_passphrase',
        'google_oauth_token',
        'drive_secret',
        'sqlcipher_dbkey',
        'master_cipher_hex',
        'recovery_phrase',
      ];
      for (const badKey of forbiddenKeys) {
        await expect(repo.setSettingJson(badKey, { v: 1 })).rejects.toThrow(SecurityError);
        await expect(repo.getSettingJson(badKey)).rejects.toThrow(SecurityError);
      }

      const initialPrefs = await repo.loadPreferences();
      expect(initialPrefs.themeMode).toBe('light');

      await repo.saveThemeMode('dark');
      expect((await repo.loadPreferences()).themeMode).toBe('dark');

      await repo.saveThemeMode('light');
      await repo.saveSecurityPreferences({
        biometricEnabled: true,
        autoLockSeconds: 60,
        flagSecureEnabled: true,
      });

      const prefs = await repo.loadPreferences();
      expect(prefs.themeMode).toBe('light');
      expect(prefs.security).toEqual({
        biometricEnabled: true,
        autoLockSeconds: 60,
        flagSecureEnabled: true,
      });
    } finally {
      await conn.closeAsync();
    }
  });

  test('QuickCryptoProvider.createDefault fails closed when native Nitro module is absent in Node', () => {
    expect(() => QuickCryptoProvider.createDefault()).toThrow(CryptoProviderNotConfiguredError);
  });

  test('FileChunkedStreamAdapters enforces size caps, framing round-trip, and missing/corrupt input guards', async () => {
    const srcUri = 'file:///plain.bin';
    const encUri = 'file:///backup.rvbak';
    const outUri = 'file:///restored.bin';

    const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    virtualFiles.set(srcUri, payload);

    const pReader = new ExpoFilePlaintextChunkReader(srcUri, payload.length);
    const first = await pReader.readNextChunk(4);
    const second = await pReader.readNextChunk(4);
    const third = await pReader.readNextChunk(4);
    const eof = await pReader.readNextChunk(4);
    expect(Array.from(first ?? [])).toEqual([1, 2, 3, 4]);
    expect(Array.from(second ?? [])).toEqual([5, 6, 7, 8]);
    expect(Array.from(third ?? [])).toEqual([9, 10]);
    expect(eof).toBeNull();

    const header: StreamArchiveHeader = {
      magic: 'RVBAK2',
      encryptionSchemeVersion: 2,
      schemaVersion: 3,
      createdAtUtc: '2026-12-05T00:00:00.000Z',
      chunkSizeBytes: 1024,
      totalChunks: 1,
      plaintextTotalBytes: payload.length,
      plaintextArchiveSha256Hex: 'a'.repeat(64),
      noncePrefixHex: '0123456789abcdef',
      keySlots: [],
    };
    const eWriter = new ExpoFileEncryptedChunkWriter(encUri);
    await eWriter.writeHeader(header);
    await eWriter.writeChunkFrame({
      chunkIndex: 0,
      isFinal: true,
      plaintextLength: payload.length,
      ciphertext: payload,
      tag: new Uint8Array(16).fill(7),
    });
    eWriter.close();

    const eReader = new ExpoFileEncryptedChunkReader(encUri);
    const parsedHeader = await eReader.readHeader();
    expect(parsedHeader.schemaVersion).toBe(3);
    const frame = await eReader.readNextChunkFrame();
    expect(frame?.chunkIndex).toBe(0);
    expect(frame?.isFinal).toBe(true);
    expect(Array.from(frame?.ciphertext ?? [])).toEqual(Array.from(payload));
    expect(await eReader.readNextChunkFrame()).toBeNull();

    const pWriter = new ExpoFilePlaintextChunkWriter(outUri);
    await pWriter.writeChunk(payload);
    pWriter.close();
    expect(Array.from(virtualFiles.get(outUri) ?? [])).toEqual(Array.from(payload));

    // Oversized header rejection (> 1 MiB)
    const oversizedWriter = new ExpoFileEncryptedChunkWriter('file:///huge.rvbak');
    await expect(
      oversizedWriter.writeHeader({
        ...header,
        plaintextArchiveSha256Hex: 'x'.repeat(1024 * 1024 + 100),
      })
    ).rejects.toThrow(BackupError);
    oversizedWriter.close();

    // Missing encrypted file rejection
    const missingReader = new ExpoFileEncryptedChunkReader('file:///does-not-exist.rvbak');
    await expect(missingReader.readHeader()).rejects.toThrow(RestoreError);

    // Oversized chunk length frame rejection (> 8 MiB)
    const badChunkBytes = new Uint8Array(4 + 2 + 13);
    new DataView(badChunkBytes.buffer).setUint32(0, 2, false);
    badChunkBytes[4] = 123; // '{'
    badChunkBytes[5] = 125; // '}'
    const frameView = new DataView(badChunkBytes.buffer, 6, 13);
    frameView.setUint32(0, 0, false);
    frameView.setUint8(4, 1);
    frameView.setUint32(5, 10, false);
    frameView.setUint32(9, 9 * 1024 * 1024, false);
    virtualFiles.set('file:///badchunk.rvbak', badChunkBytes);
    const badChunkReader = new ExpoFileEncryptedChunkReader('file:///badchunk.rvbak');
    await badChunkReader.readHeader();
    await expect(badChunkReader.readNextChunkFrame()).rejects.toThrow(RestoreError);
  });

  test('app.json and src/ uphold static security constraints (allowBackup=false, Android-only, no OAuth secrets)', () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const appJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'app.json'), 'utf8')) as {
      expo: {
        platforms?: string[];
        android?: { allowBackup?: boolean };
      };
    };
    expect(appJson.expo.platforms).toEqual(['android']);
    expect(appJson.expo.android?.allowBackup).toBe(false);

    // Verify no Google OAuth client secrets or hardcoded Bearer tokens exist under src/
    const appJsonRaw = JSON.stringify(appJson);
    expect(appJsonRaw).not.toMatch(/GOCSPX-|AIzaSy|ya29\./);

    const srcRoot = path.join(repoRoot, 'src');
    const walkTs = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...walkTs(full));
        } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
          files.push(full);
        }
      }
      return files;
    };

    for (const filePath of walkTs(srcRoot)) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/GOCSPX-|ya29\.[0-9A-Za-z_-]+/);
    }
  });
});
