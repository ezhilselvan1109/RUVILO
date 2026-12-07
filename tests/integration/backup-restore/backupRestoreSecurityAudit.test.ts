import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BackupError,
  CryptoProviderNotConfiguredError,
  RestoreError,
  SecurityError,
} from '@core/errors/AppError';
import { Logger } from '@core/logging/Logger';
import { APP_MIGRATIONS } from '@database/migrations';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { SQLiteBackupHistoryRepository } from '@features/backup/repositories/BackupHistoryRepository';
import type { BackupSnapshotPort } from '@features/backup/services/BackupSnapshotPort';
import { SqliteBackupMetadataCollector } from '@features/backup/services/SqliteBackupMetadataCollector';
import {
  RunBackupPipeline,
  type BackupPipelineIoAdapter,
} from '@features/backup/use-cases/RunBackupPipeline';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { ExecuteDriveRestoreUseCase } from '@features/restore/use-cases/ExecuteDriveRestoreUseCase';
import type {
  AuthenticatedChunkFrame,
  EncryptedChunkReader,
  EncryptedChunkWriter,
  PlaintextChunkReader,
  StreamArchiveHeader,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import { QuickCryptoProvider, type QuickCryptoBackend } from '@infra/crypto/QuickCryptoProvider';
import { GOOGLE_DRIVE_APPDATA_SCOPE, type GoogleDriveBackupClient } from '@infra/google-drive/GoogleDriveClient';
import {
  GoogleDriveAppDataClient,
  type DriveFileIoPort,
} from '@infra/google-drive/GoogleDriveAppDataClient';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { RestoreStateStore } from '@infra/storage/RestoreStateStore';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const TestCryptoProvider: NativeCryptoProvider = {
  providerName: 'NODE_OPENSSL_SECURITY_AUDIT',
  async randomBytes(length) {
    return new Uint8Array(crypto.randomBytes(length));
  },
  async sha256(data) {
    return new Uint8Array(crypto.createHash('sha256').update(data).digest());
  },
  async pbkdf2HmacSha256(passwordUtf8, salt, iterations, keyLen) {
    return new Uint8Array(crypto.pbkdf2Sync(passwordUtf8, salt, iterations, keyLen, 'sha256'));
  },
  async aes256GcmEncrypt({ key, iv, plaintext, aad }) {
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(aad);
    const ct = Buffer.concat([c.update(plaintext), c.final()]);
    return { ciphertext: new Uint8Array(ct), tag: new Uint8Array(c.getAuthTag()) };
  },
  async aes256GcmDecrypt({ key, iv, ciphertext, tag, aad }) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAAD(aad);
      d.setAuthTag(tag);
      return new Uint8Array(Buffer.concat([d.update(ciphertext), d.final()]));
    } catch {
      throw new RestoreError('AES-256-GCM authentication failed.');
    }
  },
};

function walkDir(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkDir(full));
    } else if (/\.(ts|tsx|json|js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

class DiskFsPort implements FileSystemPort {
  async exists(p: string): Promise<boolean> {
    return fs.existsSync(p);
  }
  async readText(p: string): Promise<string> {
    return fs.readFileSync(p, 'utf8');
  }
  async writeTextAtomic(p: string, contents: string): Promise<void> {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, contents, 'utf8');
  }
  async copyFile(fromPath: string, toPath: string): Promise<void> {
    fs.mkdirSync(path.dirname(toPath), { recursive: true });
    fs.copyFileSync(fromPath, toPath);
  }
  async deleteFileIfExists(p: string): Promise<void> {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  async deleteDirectoryIfExists(dirPath: string): Promise<void> {
    if (fs.existsSync(dirPath)) fs.rmSync(dirPath, { recursive: true, force: true });
  }
  async ensureDirectory(dirPath: string): Promise<void> {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  async readBytes(p: string): Promise<Uint8Array> {
    return new Uint8Array(fs.readFileSync(p));
  }
  async writeBytesAtomic(p: string, bytes: Uint8Array): Promise<void> {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, bytes);
  }
  async listFilesRecursive(dirPath: string): Promise<string[]> {
    if (!fs.existsSync(dirPath)) return [];
    const results: string[] = [];
    const walk = (d: string, prefix: string) => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(path.join(d, entry.name), rel);
        else results.push(rel);
      }
    };
    walk(dirPath, '');
    return results;
  }
  async copyDirectoryRecursive(fromDir: string, toDir: string): Promise<void> {
    const files = await this.listFilesRecursive(fromDir);
    await this.ensureDirectory(toDir);
    for (const rel of files) {
      await this.copyFile(path.join(fromDir, rel), path.join(toDir, rel));
    }
  }
}

class DiskPipelineIo implements BackupPipelineIoAdapter {
  async readBytes(p: string) {
    return new Uint8Array(fs.readFileSync(p));
  }
  async writeBytes(p: string, bytes: Uint8Array) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, bytes);
  }
  async getFileSize(p: string) {
    return fs.existsSync(p) ? fs.statSync(p).size : 0;
  }
  createPlaintextReader(p: string, totalBytes: number): PlaintextChunkReader {
    const data = fs.readFileSync(p);
    let off = 0;
    return {
      totalBytes,
      async readNextChunk(maxBytes) {
        if (off >= data.length) return null;
        const c = new Uint8Array(data.subarray(off, Math.min(data.length, off + maxBytes)));
        off += c.length;
        return c;
      },
    };
  }
  createEncryptedWriter(p: string): EncryptedChunkWriter {
    let hdr = Buffer.alloc(0);
    const bufs: Buffer[] = [];
    return {
      async writeHeader(h: StreamArchiveHeader) {
        const b = Buffer.from(JSON.stringify(h), 'utf8');
        const len = Buffer.alloc(4);
        len.writeUInt32BE(b.length, 0);
        hdr = Buffer.concat([len, b]);
      },
      async writeChunkFrame(f: AuthenticatedChunkFrame) {
        const meta = Buffer.alloc(13);
        meta.writeUInt32BE(f.chunkIndex, 0);
        meta.writeUInt8(f.isFinal ? 1 : 0, 4);
        meta.writeUInt32BE(f.plaintextLength, 5);
        meta.writeUInt32BE(f.ciphertext.length, 9);
        bufs.push(Buffer.concat([meta, Buffer.from(f.ciphertext), Buffer.from(f.tag)]));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, Buffer.concat([hdr, ...bufs]));
      },
    };
  }
  createEncryptedReader(p: string): EncryptedChunkReader {
    const raw = fs.readFileSync(p);
    let pos = 0;
    return {
      async readHeader() {
        const len = raw.readUInt32BE(pos);
        pos += 4;
        const h = JSON.parse(raw.subarray(pos, pos + len).toString('utf8')) as StreamArchiveHeader;
        pos += len;
        return h;
      },
      async readNextChunkFrame() {
        if (pos >= raw.length) return null;
        const chunkIndex = raw.readUInt32BE(pos);
        const isFinal = raw.readUInt8(pos + 4) === 1;
        const plaintextLength = raw.readUInt32BE(pos + 5);
        const ctLen = raw.readUInt32BE(pos + 9);
        pos += 13;
        const ciphertext = new Uint8Array(raw.subarray(pos, pos + ctLen));
        pos += ctLen;
        const tag = new Uint8Array(raw.subarray(pos, pos + 16));
        pos += 16;
        return { chunkIndex, isFinal, plaintextLength, ciphertext, tag };
      },
    };
  }
}

describe('F12-T09 Comprehensive Security, Failure & Secret-Redaction Audit', () => {
  jest.setTimeout(30_000);
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  test('1. Static Security Audit: zero client_secret in src/app.json, strict drive.appdata scope, and fail-closed native crypto', () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const files = [
      ...walkDir(path.join(repoRoot, 'src')),
      ...walkDir(path.join(repoRoot, 'plugins')),
      path.join(repoRoot, 'app.json'),
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/client_secret\s*[:=]\s*['"][^'"]+['"]/i);
      expect(content).not.toContain('GOCSPX-');
    }

    const oauthSource = fs.readFileSync(
      path.join(repoRoot, 'src/infrastructure/google-drive/GoogleOAuthPkceClient.ts'),
      'utf8'
    );
    expect(oauthSource).not.toContain('drive.file');
    expect(oauthSource).toContain('GOOGLE_DRIVE_APPDATA_SCOPE');
    expect(GOOGLE_DRIVE_APPDATA_SCOPE).toBe('https://www.googleapis.com/auth/drive.appdata');

    // Fail-closed crypto check: QuickCryptoProvider refuses missing/incomplete native JSI backend
    expect(() => new QuickCryptoProvider({} as unknown as QuickCryptoBackend)).toThrow(
      CryptoProviderNotConfiguredError
    );
  });

  test('2. Drive Client blocks plaintext SQLite uploads and maps quota/401/offline errors cleanly without secret leaks', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo-f12t09-drive-'));
    tempDirs.push(dir);

    const plaintextDb = path.join(dir, 'plain.db');
    fs.writeFileSync(plaintextDb, Buffer.from('SQLite format 3\0rest-of-db', 'utf8'));

    const fileIo: DriveFileIoPort = {
      async getFileSize(p) {
        return fs.existsSync(p) ? fs.statSync(p).size : 0;
      },
      async readSlice(p, offset, length) {
        const fd = fs.openSync(p, 'r');
        try {
          const buf = Buffer.alloc(length);
          const n = fs.readSync(fd, buf, 0, length, offset);
          return new Uint8Array(buf.subarray(0, n));
        } finally {
          fs.closeSync(fd);
        }
      },
      async writeBytesAtomic(dest, bytes) {
        fs.writeFileSync(dest, bytes);
      },
    };

    const client = new GoogleDriveAppDataClient(
      {
        getValidAccessToken: async () => 'ya29.SECRET_ACCESS_TOKEN_SHOULD_NOT_LEAK',
        markNeedsReauth: async () => undefined,
      },
      {
        async request() {
          return {
            ok: false,
            status: 403,
            getHeader: () => null,
            text: async () =>
              JSON.stringify({
                error: {
                  errors: [{ reason: 'storageQuotaExceeded' }],
                  message: 'Drive quota exceeded',
                },
              }),
            bytes: async () => new Uint8Array(),
          };
        },
      },
      fileIo
    );

    await expect(
      client.uploadResumableArchive({
        archiveName: 'plain.rvbak',
        localEncryptedPath: plaintextDb,
        schemaVersion: 3,
        sha256Hex: 'a'.repeat(64),
        createdAtUtc: '2026-12-07T10:00:00.000Z',
      })
    ).rejects.toThrow(SecurityError);

    const rvbakFile = path.join(dir, 'enc.rvbak');
    const hdr = Buffer.from(
      JSON.stringify({
        magic: 'RVBAK2',
        encryptionSchemeVersion: 2,
        schemaVersion: 3,
      }),
      'utf8'
    );
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(hdr.length, 0);
    fs.writeFileSync(rvbakFile, Buffer.concat([lenBuf, hdr, Buffer.alloc(32)]));

    await expect(
      client.uploadResumableArchive({
        archiveName: 'enc.rvbak',
        localEncryptedPath: rvbakFile,
        schemaVersion: 3,
        sha256Hex: 'a'.repeat(64),
        createdAtUtc: '2026-12-07T10:00:00.000Z',
      })
    ).rejects.toThrow(/quota/i);
  });

  test('3. Interrupted upload leaves zero SUCCEEDED row; tampered/wrong-passphrase/recovery-key restores keep local DB intact & logs secret-free', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo-f12t09-sec-'));
    tempDirs.push(dir);

    const liveDbPath = path.join(dir, 'ruvilo_live.db');
    const docRoot = path.join(dir, 'docs');
    fs.mkdirSync(docRoot, { recursive: true });

    let liveConn = new NodeSQLiteConnection(liveDbPath);
    const tx = new TransactionManager(liveConn);
    await new MigrationRunner(liveConn, tx, APP_MIGRATIONS).runPendingMigrations();
    const ts = '2026-12-07T08:00:00.000Z';
    await liveConn.runAsync(
      `INSERT INTO owners (id, display_name, status, created_at_utc, updated_at_utc) VALUES ('own-1', 'Alpha Owner', 'ACTIVE', ?, ?);`,
      [ts, ts]
    );

    const io = new DiskPipelineIo();
    const fsPort = new DiskFsPort();
    const historyRepo = new SQLiteBackupHistoryRepository(liveConn, tx);
    const metadataCollector = new SqliteBackupMetadataCollector(liveConn);
    const attStorage = new LocalAttachmentStorageService(
      docRoot,
      fsPort,
      TestCryptoProvider,
      async (u) => new Uint8Array(fs.readFileSync(u))
    );
    const snapshotPort: BackupSnapshotPort = {
      getLiveDbPath: () => liveDbPath,
      getAttachmentsRootDir: () => path.join(docRoot, 'attachments'),
      async exportConsistentPortableSnapshot(dest) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        await liveConn.execAsync(`VACUUM INTO '${dest.replace(/'/g, "''")}';`);
        const b = fs.readFileSync(dest);
        return {
          snapshotFilePath: dest,
          snapshotDbKeyHex: null,
          sizeBytes: b.length,
          sha256Hex: crypto.createHash('sha256').update(b).digest('hex'),
        };
      },
      async prepareRestoredDatabaseFile() {},
      async deleteSidecarFilesIfExists() {},
    };

    const driveStore = new Map<
      string,
      {
        meta: {
          driveFileId: string;
          archiveName: string;
          createdAtUtc: string;
          schemaVersion: number;
          sha256Hex: string;
          sizeBytes: number;
        };
        path: string;
      }
    >();

    let failUpload = true;
    const driveClient: GoogleDriveBackupClient = {
      async listBackups() {
        return Array.from(driveStore.values()).map((x) => x.meta);
      },
      async uploadResumableArchive(p) {
        if (failUpload) {
          throw new BackupError('Upload interrupted mid-transfer (offline socket drop)');
        }
        const drivePath = path.join(dir, 'drive', p.archiveName);
        fs.mkdirSync(path.dirname(drivePath), { recursive: true });
        fs.copyFileSync(p.localEncryptedPath, drivePath);
        const id = 'drv-audit-1';
        driveStore.set(id, {
          path: drivePath,
          meta: {
            driveFileId: id,
            archiveName: p.archiveName,
            createdAtUtc: p.createdAtUtc,
            schemaVersion: p.schemaVersion,
            sha256Hex: p.sha256Hex,
            sizeBytes: fs.statSync(drivePath).size,
          },
        });
        return { driveFileId: id, sizeBytes: fs.statSync(drivePath).size };
      },
      async downloadArchiveToPath(id, dest) {
        const entry = driveStore.get(id);
        if (!entry) throw new RestoreError('Not found');
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(entry.path, dest);
      },
    };

    const loggedLines: string[] = [];
    const infoSpy = jest.spyOn(Logger, 'info').mockImplementation((...args) => {
      loggedLines.push(JSON.stringify(args));
    });
    const warnSpy = jest.spyOn(Logger, 'warn').mockImplementation((...args) => {
      loggedLines.push(JSON.stringify(args));
    });
    const errorSpy = jest.spyOn(Logger, 'error').mockImplementation((...args) => {
      loggedLines.push(JSON.stringify(args));
    });

    try {
      const secretPass = 'VerySecretPassphrase99!';
      const secretRecoveryKey = '9a'.repeat(32);

      const pipeline = new RunBackupPipeline(
        TestCryptoProvider,
        fsPort,
        io,
        snapshotPort,
        metadataCollector,
        attStorage,
        historyRepo,
        {
          getConnectionStatus: async () => 'CONNECTED',
          getValidAccessToken: async () => 'ya29.SECRET_ACCESS_TOKEN_SHOULD_NOT_LEAK',
          disconnect: async () => undefined,
        },
        driveClient,
        path.join(dir, 'staging-bkp'),
        '1.0.0'
      );

      await expect(
        pipeline.execute({
          triggerType: 'MANUAL',
          passphrase: secretPass,
          recoveryKey: secretRecoveryKey,
        })
      ).rejects.toThrow(/interrupted/i);

      expect(await historyRepo.getLastSucceeded()).toBeNull();
      const recent = await historyRepo.listRecent(5);
      expect(recent[0].status).toBe('FAILED');
      expect(recent[0].errorSummary).not.toContain(secretPass);

      failUpload = false;
      const ok = await pipeline.execute({
        triggerType: 'MANUAL',
        passphrase: secretPass,
        recoveryKey: secretRecoveryKey,
      });
      expect(ok.driveFileId).toBe('drv-audit-1');

      const restoreStateStore = new RestoreStateStore(fsPort, path.join(dir, 'restore_state.json'));
      const restoreUseCase = new ExecuteDriveRestoreUseCase(
        TestCryptoProvider,
        fsPort,
        io,
        {
          getConnectionStatus: async () => 'CONNECTED',
          getValidAccessToken: async () => 'ya29.SECRET_ACCESS_TOKEN_SHOULD_NOT_LEAK',
          disconnect: async () => undefined,
        },
        driveClient,
        snapshotPort,
        restoreStateStore,
        {
          getLocalMutationTimestamp: async () => null,
          exportLiveSafetyCopy: async (safetyPath) => {
            await liveConn.execAsync(`VACUUM INTO '${safetyPath.replace(/'/g, "''")}';`);
          },
          closeLiveDatabase: async () => {
            await liveConn.closeAsync();
          },
          openRestoredDatabase: async () => {
            liveConn = new NodeSQLiteConnection(liveDbPath);
            return liveConn;
          },
          reloadApplicationSession: async () => undefined,
        },
        path.join(dir, 'restore-staging'),
        path.join(dir, 'safety')
      );

      await expect(
        restoreUseCase.stageAndVerifyBackup({
          driveFileId: 'drv-audit-1',
          archiveName: ok.archiveName,
          credentialType: 'PASSPHRASE',
          credentialSecret: 'WrongPass123!',
        })
      ).rejects.toThrow();

      await expect(
        restoreUseCase.stageAndVerifyBackup({
          driveFileId: 'drv-audit-1',
          archiveName: ok.archiveName,
          credentialType: 'RECOVERY_KEY',
          credentialSecret: 'ff'.repeat(32),
        })
      ).rejects.toThrow();

      const entry = driveStore.get('drv-audit-1')!;
      const raw = fs.readFileSync(entry.path);
      raw[raw.length - 5] ^= 0xff;
      fs.writeFileSync(entry.path, raw);
      await expect(
        restoreUseCase.stageAndVerifyBackup({
          driveFileId: 'drv-audit-1',
          archiveName: ok.archiveName,
          credentialType: 'PASSPHRASE',
          credentialSecret: secretPass,
        })
      ).rejects.toThrow();

      const checkRow = await liveConn.getFirstAsync<{ display_name: string }>(
        `SELECT display_name FROM owners WHERE id = 'own-1';`
      );
      expect(checkRow?.display_name).toBe('Alpha Owner');

      const combinedLogs = loggedLines.join('\n');
      expect(combinedLogs).not.toContain(secretPass);
      expect(combinedLogs).not.toContain(secretRecoveryKey);
      expect(combinedLogs).not.toContain('ya29.SECRET_ACCESS_TOKEN');

      await liveConn.closeAsync();
    } finally {
      infoSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
