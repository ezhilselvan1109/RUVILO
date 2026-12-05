import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RestoreError } from '@core/errors/AppError';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION } from '@database/migrations';
import { MigrationRunner } from '@database/MigrationRunner';
import { SQLiteBackupHistoryRepository } from '@features/backup/repositories/BackupHistoryRepository';
import { BackupCoordinator } from '@features/backup/use-cases/BackupCoordinator';
import { RestoreCoordinator } from '@features/restore/use-cases/RestoreCoordinator';
import type {
  AuthenticatedChunkFrame,
  EncryptedChunkReader,
  EncryptedChunkWriter,
  PlaintextChunkReader,
  PlaintextChunkWriter,
  StreamArchiveHeader,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { RestoreStateStore } from '@infra/storage/RestoreStateStore';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const NodeOpenSslTestProvider: NativeCryptoProvider = {
  providerName: 'NODE_OPENSSL_PIPELINE_TEST',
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
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      ciphertext: new Uint8Array(ct),
      tag: new Uint8Array(cipher.getAuthTag()),
    };
  },
  async aes256GcmDecrypt({ key, iv, ciphertext, tag, aad }) {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
  },
};

class LocalNodeFs implements FileSystemPort {
  async exists(filePath: string): Promise<boolean> {
    return fs.existsSync(filePath);
  }
  async readText(filePath: string): Promise<string> {
    return fs.readFileSync(filePath, 'utf8');
  }
  async writeTextAtomic(filePath: string, contents: string): Promise<void> {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents, 'utf8');
  }
  async copyFile(fromPath: string, toPath: string): Promise<void> {
    fs.mkdirSync(path.dirname(toPath), { recursive: true });
    fs.copyFileSync(fromPath, toPath);
  }
  async deleteFileIfExists(filePath: string): Promise<void> {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  async ensureDirectory(dirPath: string): Promise<void> {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

class MemoryEncryptedStore implements EncryptedChunkWriter, EncryptedChunkReader {
  private header: StreamArchiveHeader | null = null;
  private frames: AuthenticatedChunkFrame[] = [];
  private cursor = 0;

  async writeHeader(header: StreamArchiveHeader): Promise<void> {
    this.header = JSON.parse(JSON.stringify(header)) as StreamArchiveHeader;
  }
  async writeChunkFrame(frame: AuthenticatedChunkFrame): Promise<void> {
    this.frames.push({
      chunkIndex: frame.chunkIndex,
      isFinal: frame.isFinal,
      plaintextLength: frame.plaintextLength,
      ciphertext: new Uint8Array(frame.ciphertext),
      tag: new Uint8Array(frame.tag),
    });
  }
  async readHeader(): Promise<StreamArchiveHeader> {
    this.cursor = 0;
    if (!this.header) throw new Error('Missing archive header');
    return JSON.parse(JSON.stringify(this.header)) as StreamArchiveHeader;
  }
  async readNextChunkFrame(): Promise<AuthenticatedChunkFrame | null> {
    if (this.cursor >= this.frames.length) return null;
    const next = this.frames[this.cursor];
    this.cursor += 1;
    return next;
  }
}

function makePlaintextReader(data: Uint8Array): PlaintextChunkReader {
  let offset = 0;
  return {
    totalBytes: data.length,
    async readNextChunk(maxBytes = 1024 * 1024): Promise<Uint8Array | null> {
      if (offset >= data.length) return null;
      const chunk = data.slice(offset, offset + maxBytes);
      offset += chunk.length;
      return chunk;
    },
  };
}

function makePlaintextCollector(): { writer: PlaintextChunkWriter; toBytes: () => Uint8Array } {
  const parts: Uint8Array[] = [];
  return {
    writer: {
      async writeChunk(bytes: Uint8Array) {
        parts.push(new Uint8Array(bytes));
      },
    },
    toBytes() {
      const total = parts.reduce((acc, p) => acc + p.length, 0);
      const out = new Uint8Array(total);
      let pos = 0;
      for (const p of parts) {
        out.set(p, pos);
        pos += p.length;
      }
      return out;
    },
  };
}

describe('MW-02 BackupHistoryRepository, BackupCoordinator & RestoreCoordinator Pipeline Integration', () => {
  test('BackupCoordinator records SUCCEEDED and redacted FAILED runs in SQLite backup_history, and RestoreCoordinator verifies & rolls back on bad credential', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_backup_pipe_'));
    const conn = new NodeSQLiteConnection(':memory:');
    await conn.execAsync('PRAGMA foreign_keys = ON;');
    const txManager = new TransactionManager(conn);
    await new MigrationRunner(conn, txManager, APP_MIGRATIONS).runPendingMigrations();

    try {
      const historyRepo = new SQLiteBackupHistoryRepository(conn, txManager);
      const coordinator = new BackupCoordinator(NodeOpenSslTestProvider, historyRepo);
      expect(coordinator.getCryptoProviderName()).toBe('NODE_OPENSSL_PIPELINE_TEST');

      const rawSnapshot = new Uint8Array(12_345);
      for (let i = 0; i < rawSnapshot.length; i += 1) {
        rawSnapshot[i] = i % 251;
      }
      const shaHex = crypto.createHash('sha256').update(rawSnapshot).digest('hex');

      const archiveStore = new MemoryEncryptedStore();
      const result = await coordinator.runEncryptedBackup({
        historyId: 'bkp-run-1',
        triggerType: 'MANUAL',
        archiveName: 'ruvilo-2026-12-05.rvbak',
        plaintextArchiveSha256Hex: shaHex,
        passphrase: 'StrongOwnerPassphrase!2026',
        recoveryKey: 'RECOVERY-KEY-1234-5678',
        stagingArchivePath: path.join(tmpDir, 'staging.zip'),
        encryptedOutputPath: path.join(tmpDir, 'ruvilo-2026-12-05.rvbak'),
        reader: makePlaintextReader(rawSnapshot),
        writer: archiveStore,
      });

      expect(result.driveFileId).toBeNull();
      expect(result.header.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
      expect(result.header.plaintextArchiveSha256Hex).toBe(shaHex);

      // Failed backup logs FAILED status + redacts sensitive token text from errorSummary
      const failingWriter: EncryptedChunkWriter = {
        async writeHeader() {
          throw new Error('Upload failed Bearer secret_drive_token_999');
        },
        async writeChunkFrame() {
          // unreachable
        },
      };
      await expect(
        coordinator.runEncryptedBackup({
          historyId: 'bkp-run-2',
          triggerType: 'AUTOMATIC',
          archiveName: 'ruvilo-fail.rvbak',
          plaintextArchiveSha256Hex: shaHex,
          passphrase: 'StrongOwnerPassphrase!2026',
          stagingArchivePath: path.join(tmpDir, 'fail-staging.zip'),
          encryptedOutputPath: path.join(tmpDir, 'ruvilo-fail.rvbak'),
          reader: makePlaintextReader(rawSnapshot),
          writer: failingWriter,
        })
      ).rejects.toThrow('Upload failed');

      const historyRows = await historyRepo.listRecent(10);
      expect(historyRows).toHaveLength(2);
      const okRow = historyRows.find((r) => r.id === 'bkp-run-1')!;
      const failRow = historyRows.find((r) => r.id === 'bkp-run-2')!;
      expect(okRow.status).toBe('SUCCEEDED');
      expect(okRow.archiveSizeBytes).toBe(12_345);
      expect(okRow.sha256Hex).toBe(shaHex);
      expect(failRow.status).toBe('FAILED');
      expect(failRow.errorCode).toBe('BACKUP_ERROR');
      expect(failRow.errorSummary).toContain('[REDACTED]');
      expect(failRow.errorSummary).not.toContain('secret_drive_token_999');

      // RestoreCoordinator.verifyAndDecryptStream creates safety backup, decrypts via passphrase & recovery key,
      // and preserves live DB content via safety rollback on wrong credential.
      const fsPort = new LocalNodeFs();
      const markerPath = path.join(tmpDir, 'restore_state.json');
      const liveDbPath = path.join(tmpDir, 'live.db');
      const safetyDbPath = path.join(tmpDir, 'safety.db');
      fs.writeFileSync(liveDbPath, 'LIVE_ENCRYPTED_DB_BYTES');

      const stateStore = new RestoreStateStore(fsPort, markerPath);
      const restoreCoord = new RestoreCoordinator(NodeOpenSslTestProvider, fsPort, stateStore);
      expect(await restoreCoord.recoverInterruptedRestoreOnStartup()).toBe('CLEAN');

      const outByPass = makePlaintextCollector();
      const restoredHeader = await restoreCoord.verifyAndDecryptStream({
        reader: archiveStore,
        writer: outByPass.writer,
        credentialType: 'PASSPHRASE',
        credentialSecret: 'StrongOwnerPassphrase!2026',
        liveDbPath,
        safetyDbPath,
        archiveName: 'ruvilo-2026-12-05.rvbak',
      });
      expect(restoredHeader.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
      expect(Array.from(outByPass.toBytes())).toEqual(Array.from(rawSnapshot));
      expect(fs.readFileSync(safetyDbPath, 'utf8')).toBe('LIVE_ENCRYPTED_DB_BYTES');

      const outByRec = makePlaintextCollector();
      await restoreCoord.verifyAndDecryptStream({
        reader: archiveStore,
        writer: outByRec.writer,
        credentialType: 'RECOVERY_KEY',
        credentialSecret: 'RECOVERY-KEY-1234-5678',
        liveDbPath,
        safetyDbPath,
        archiveName: 'ruvilo-2026-12-05.rvbak',
      });
      expect(Array.from(outByRec.toBytes())).toEqual(Array.from(rawSnapshot));

      // Wrong credential rejects with RestoreError and rolls back safely preserving liveDbPath
      const badCollector = makePlaintextCollector();
      await expect(
        restoreCoord.verifyAndDecryptStream({
          reader: archiveStore,
          writer: badCollector.writer,
          credentialType: 'PASSPHRASE',
          credentialSecret: 'WrongPassphrase!000',
          liveDbPath,
          safetyDbPath,
          archiveName: 'ruvilo-2026-12-05.rvbak',
        })
      ).rejects.toThrow(RestoreError);
      expect(fs.readFileSync(liveDbPath, 'utf8')).toBe('LIVE_ENCRYPTED_DB_BYTES');
    } finally {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
