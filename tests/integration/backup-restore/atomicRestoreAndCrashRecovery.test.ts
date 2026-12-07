import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RestoreError } from '@core/errors/AppError';
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION } from '@database/migrations';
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
import type { DriveBackupSummary, GoogleDriveBackupClient } from '@infra/google-drive/GoogleDriveClient';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { RestoreStateStore } from '@infra/storage/RestoreStateStore';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const NodeCryptoProvider: NativeCryptoProvider = {
  providerName: 'NODE_OPENSSL_RESTORE_TEST',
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

class NodeFsPort implements FileSystemPort {
  failOnCopyToLive = false;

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
    if (this.failOnCopyToLive && toPath.endsWith('device_b_live.db')) {
      throw new Error('ENOSPC: Simulated disk full error during rollback');
    }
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

class NodePipelineIo implements BackupPipelineIoAdapter {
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

describe('F12-T07 Atomic 24-Step Restore Pipeline, OD-008 Older-Backup Warning & Crash Rollback', () => {
  jest.setTimeout(35_000);

  test('executes full replacement-device restore with attachments, enforces OD-008 conflict warning, and rolls back DB+attachments on swap failure & ENOSPC', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_f12_t07_'));
    const fsPort = new NodeFsPort();
    const io = new NodePipelineIo();

    // Device A: seed workspace + receipt attachment + upload to in-memory Drive
    const devADbPath = path.join(tmpDir, 'dev_a', 'live.db');
    const devADocRoot = path.join(tmpDir, 'dev_a', 'docs');
    fs.mkdirSync(path.dirname(devADbPath), { recursive: true });
    const devAConn = new NodeSQLiteConnection(devADbPath);
    const txA = new TransactionManager(devAConn);
    await new MigrationRunner(devAConn, txA, APP_MIGRATIONS).runPendingMigrations();

    const attStorageA = new LocalAttachmentStorageService(
      devADocRoot,
      fsPort,
      NodeCryptoProvider,
      async (u) => new Uint8Array(fs.readFileSync(u))
    ).withByteWriter(async (dest, bytes) => {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, bytes);
    });
    const receiptFileSrc = path.join(tmpDir, 'dev_a_receipt.jpg');
    const receiptBytesA = Buffer.from('DEVICE_A_RECEIPT_9999');
    fs.writeFileSync(receiptFileSrc, receiptBytesA);
    const stagedA = await attStorageA.stageReceiptCopy({
      businessId: 'biz-a1',
      attachmentId: 'att-a1',
      candidate: { sourceUri: receiptFileSrc, mimeType: 'image/jpeg', fileName: 'bill.jpg' },
    });

    const tsBackup = '2026-12-07T10:00:00.000Z';
    await txA.runInTransaction(async (c) => {
      await c.runAsync(
        `INSERT INTO owners (id, display_name, status, created_at_utc, updated_at_utc) VALUES ('own-a', 'Device A Owner', 'ACTIVE', ?, ?);`,
        [tsBackup, tsBackup]
      );
      await c.runAsync(
        `INSERT INTO businesses (id, owner_id, name, business_type, currency_code, currency_minor_units, status, created_at_utc, updated_at_utc)
         VALUES ('biz-a1', 'own-a', 'Alpha Store', 'Retail', 'INR', 2, 'ACTIVE', ?, ?);`,
        [tsBackup, tsBackup]
      );
      await c.runAsync(
        `INSERT INTO income_categories (id, business_id, name, is_system_default, status, created_at_utc, updated_at_utc)
         VALUES ('icat-a', 'biz-a1', 'Sales', 1, 'ACTIVE', ?, ?);`,
        [tsBackup, tsBackup]
      );
      await c.runAsync(
        `INSERT INTO income_transactions (id, business_id, owner_id, category_id, transaction_date, amount_paise, payment_method, status, created_at_utc, updated_at_utc)
         VALUES ('inc-a1', 'biz-a1', 'own-a', 'icat-a', '2026-12-07', 750000, 'CASH', 'ACTIVE', ?, ?);`,
        [tsBackup, tsBackup]
      );
      await c.runAsync(
        `INSERT INTO attachments (id, business_id, owner_id, entity_type, entity_id, relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc)
         VALUES ('att-a1', 'biz-a1', 'own-a', 'INCOME', 'inc-a1', ?, ?, ?, ?, ?);`,
        [stagedA.relativePath, stagedA.mimeType, stagedA.fileSizeBytes, stagedA.sha256Hex, tsBackup]
      );
    });

    const driveFiles = new Map<string, { summary: DriveBackupSummary; bytes: Buffer }>();
    const oauthMock = {
      getConnectionStatus: async () => 'CONNECTED' as const,
      getValidAccessToken: async () => 'tok_ok',
      disconnect: async () => undefined,
    };
    const driveClientMock: GoogleDriveBackupClient = {
      async listBackups() {
        return Array.from(driveFiles.values()).map((d) => d.summary);
      },
      async uploadResumableArchive(p) {
        const bytes = fs.readFileSync(p.localEncryptedPath);
        const summary: DriveBackupSummary = {
          driveFileId: 'drv-a-1000',
          archiveName: p.archiveName,
          createdAtUtc: p.createdAtUtc,
          lastLocalMutationUtc: p.lastLocalMutationUtc ?? p.createdAtUtc,
          schemaVersion: p.schemaVersion,
          encryptionSchemeVersion: p.encryptionSchemeVersion,
          sha256Hex: p.sha256Hex,
          sizeBytes: bytes.length,
        };
        driveFiles.set('drv-a-1000', { summary, bytes });
        return { driveFileId: 'drv-a-1000', sizeBytes: bytes.length };
      },
      async downloadArchiveToPath(fileId, destPath) {
        const found = driveFiles.get(fileId);
        if (!found) throw new RestoreError('Not found on Drive.');
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(destPath, found.bytes);
      },
    };

    const devASnapPort: BackupSnapshotPort = {
      getLiveDbPath: () => devADbPath,
      getAttachmentsRootDir: () => path.join(devADocRoot, 'attachments'),
      async exportConsistentPortableSnapshot(dest) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        await devAConn.execAsync(`VACUUM INTO '${dest.replace(/'/g, "''")}';`);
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

    const pipelineA = new RunBackupPipeline(
      NodeCryptoProvider,
      fsPort,
      io,
      devASnapPort,
      new SqliteBackupMetadataCollector(devAConn),
      attStorageA,
      new SQLiteBackupHistoryRepository(devAConn, txA),
      oauthMock,
      driveClientMock,
      path.join(tmpDir, 'dev_a', 'staging'),
      '0.1.0',
      async () => 'hist-dev-a',
      () => tsBackup
    );

    const backupOut = await pipelineA.execute({
      triggerType: 'MANUAL',
      passphrase: 'BackupSecretPassword!26',
    });
    expect(backupOut.driveFileId).toBe('drv-a-1000');
    await devAConn.closeAsync();

    // Device B: seed newer local workspace data (`18:00`) + local attachment to verify OD-008 & rollback
    const devBDbPath = path.join(tmpDir, 'dev_b', 'device_b_live.db');
    const devBDocRoot = path.join(tmpDir, 'dev_b', 'docs');
    const devBAttRoot = path.join(devBDocRoot, 'attachments');
    const devBMarkerPath = path.join(tmpDir, 'dev_b', 'restore_state.json');
    const devBSafetyRoot = path.join(tmpDir, 'dev_b', 'safety');
    const devBStagingRoot = path.join(tmpDir, 'dev_b', 'staging');

    fs.mkdirSync(path.dirname(devBDbPath), { recursive: true });
    let devBConn: NodeSQLiteConnection | null = new NodeSQLiteConnection(devBDbPath);
    const txB = new TransactionManager(devBConn);
    await new MigrationRunner(devBConn, txB, APP_MIGRATIONS).runPendingMigrations();

    const devBNewerTs = '2026-12-07T18:00:00.000Z';
    const localAttBPath = path.join(devBAttRoot, 'biz-b-old', 'local-bill.jpg');
    fs.mkdirSync(path.dirname(localAttBPath), { recursive: true });
    fs.writeFileSync(localAttBPath, Buffer.from('DEVICE_B_LOCAL_ATT_BYTES'));

    await txB.runInTransaction(async (c) => {
      await c.runAsync(
        `INSERT INTO owners (id, display_name, status, created_at_utc, updated_at_utc) VALUES ('own-b', 'Device B Local Owner', 'ACTIVE', ?, ?);`,
        [devBNewerTs, devBNewerTs]
      );
      await c.runAsync(
        `INSERT INTO businesses (id, owner_id, name, business_type, currency_code, currency_minor_units, status, created_at_utc, updated_at_utc)
         VALUES ('biz-b-old', 'own-b', 'Device B Business', 'Cafe', 'INR', 2, 'ACTIVE', ?, ?);`,
        [devBNewerTs, devBNewerTs]
      );
    });

    let prepareSwapShouldFail = false;
    let reloadCount = 0;

    const devBSnapPort: BackupSnapshotPort = {
      getLiveDbPath: () => devBDbPath,
      getAttachmentsRootDir: () => devBAttRoot,
      async exportConsistentPortableSnapshot(dest) {
        return {
          snapshotFilePath: dest,
          snapshotDbKeyHex: null,
          sizeBytes: 0,
          sha256Hex: '',
        };
      },
      async prepareRestoredDatabaseFile({ extractedDbPath, destinationDbPath }) {
        if (prepareSwapShouldFail) {
          // Simulate partial corruption during swap
          fs.writeFileSync(destinationDbPath, 'CORRUPTED_PARTIAL_WRITE', 'utf8');
          throw new RestoreError('Simulated write failure mid-atomic swap.');
        }
        fs.copyFileSync(extractedDbPath, destinationDbPath);
      },
      async deleteSidecarFilesIfExists(p) {
        for (const ext of ['-wal', '-shm', '-journal']) {
          if (fs.existsSync(`${p}${ext}`)) fs.unlinkSync(`${p}${ext}`);
        }
      },
    };

    const restoreStoreB = new RestoreStateStore(fsPort, devBMarkerPath, NodeCryptoProvider);
    const restoreUC = new ExecuteDriveRestoreUseCase(
      NodeCryptoProvider,
      fsPort,
      io,
      oauthMock,
      driveClientMock,
      devBSnapPort,
      restoreStoreB,
      {
        async getLocalMutationTimestamp() {
          if (!devBConn) return null;
          return (await new SqliteBackupMetadataCollector(devBConn).collectMetadata()).lastLocalMutationUtc;
        },
        async exportLiveSafetyCopy(safetyDbPath) {
          fs.mkdirSync(path.dirname(safetyDbPath), { recursive: true });
          await devBConn!.execAsync(`VACUUM INTO '${safetyDbPath.replace(/'/g, "''")}';`);
        },
        async closeLiveDatabase() {
          if (devBConn) {
            await devBConn.closeAsync();
            devBConn = null;
          }
        },
        async openRestoredDatabase() {
          devBConn = new NodeSQLiteConnection(devBDbPath);
          return devBConn;
        },
        async reloadApplicationSession() {
          reloadCount += 1;
          if (devBConn) {
            await devBConn.closeAsync().catch(() => undefined);
          }
          devBConn = new NodeSQLiteConnection(devBDbPath);
        },
      },
      devBStagingRoot,
      devBSafetyRoot
    );

    // 1. OD-008 Conflict warning aborts restore unless confirmed; preserves Device B 18:00 data
    await expect(
      restoreUC.executeRestore({
        driveFileId: 'drv-a-1000',
        archiveName: backupOut.archiveName,
        credentialType: 'PASSPHRASE',
        credentialSecret: 'BackupSecretPassword!26',
        allowOverwriteNewerLocal: false,
      })
    ).rejects.toThrow(/newer than selected backup/i);

    const stillLocalOwner = await devBConn.getFirstAsync<{ display_name: string }>(
      'SELECT display_name FROM owners WHERE id = ?;',
      ['own-b']
    );
    expect(stillLocalOwner?.display_name).toBe('Device B Local Owner');
    expect(fs.existsSync(localAttBPath)).toBe(true);
    expect(fs.readdirSync(devBStagingRoot)).toEqual([]);

    // 2. Mid-swap failure automatically rolls back BOTH Device B SQLite DB and Device B attachments!
    prepareSwapShouldFail = true;
    await expect(
      restoreUC.executeRestore({
        driveFileId: 'drv-a-1000',
        archiveName: backupOut.archiveName,
        credentialType: 'PASSPHRASE',
        credentialSecret: 'BackupSecretPassword!26',
        allowOverwriteNewerLocal: true,
      })
    ).rejects.toThrow(/Simulated write failure/);

    const rolledBackOwner = await devBConn!.getFirstAsync<{ display_name: string }>(
      'SELECT display_name FROM owners WHERE id = ?;',
      ['own-b']
    );
    expect(rolledBackOwner?.display_name).toBe('Device B Local Owner');
    expect(fs.readFileSync(localAttBPath, 'utf8')).toBe('DEVICE_B_LOCAL_ATT_BYTES');
    expect(fs.existsSync(devBMarkerPath)).toBe(false);

    // 3. Confirmed restore replaces DB + attachments cleanly, passes FK check, cleans marker & safety copy
    prepareSwapShouldFail = false;
    const progressPhases: string[] = [];
    const finalRes = await restoreUC.executeRestore({
      driveFileId: 'drv-a-1000',
      archiveName: backupOut.archiveName,
      credentialType: 'PASSPHRASE',
      credentialSecret: 'BackupSecretPassword!26',
      allowOverwriteNewerLocal: true,
      onProgress: (p) => progressPhases.push(p.phase),
    });

    expect(finalRes.status).toBe('RESTORED');
    expect(finalRes.finalSchemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(finalRes.restoredOwnerCount).toBe(1);
    expect(reloadCount).toBeGreaterThanOrEqual(2);
    expect(progressPhases).toContain('SAFETY_BACKUP');
    expect(progressPhases).toContain('MIGRATING');
    expect(progressPhases).toContain('VALIDATING');
    expect(progressPhases[progressPhases.length - 1]).toBe('COMPLETED');

    const restoredOwner = await devBConn!.getFirstAsync<{ display_name: string }>(
      'SELECT display_name FROM owners WHERE id = ?;',
      ['own-a']
    );
    expect(restoredOwner?.display_name).toBe('Device A Owner');

    const restoredInc = await devBConn!.getFirstAsync<{ amount_paise: number }>(
      'SELECT amount_paise FROM income_transactions WHERE id = ?;',
      ['inc-a1']
    );
    expect(restoredInc?.amount_paise).toBe(750000);

    // Old Device B attachment cleared; Device A attachment verified restored to live path
    expect(fs.existsSync(localAttBPath)).toBe(false);
    const restoredAttPath = path.join(devBDocRoot, stagedA.relativePath);
    expect(fs.readFileSync(restoredAttPath)).toEqual(receiptBytesA);
    expect(fs.existsSync(devBMarkerPath)).toBe(false);
    expect(fs.readdirSync(devBSafetyRoot)).toEqual([]);

    await devBConn!.closeAsync();

    // 4. Startup crash recovery with rollback I/O failure (ENOSPC) preserves safety copy + marker!
    const crashSafetyDb = path.join(devBSafetyRoot, 'crash_safety', 'safety_live.db');
    fs.mkdirSync(path.dirname(crashSafetyDb), { recursive: true });
    fs.writeFileSync(crashSafetyDb, 'SAFE_DB_COPY', 'utf8');
    const crashSha = crypto.createHash('sha256').update('SAFE_DB_COPY').digest('hex');
    await restoreStoreB.writeInProgress({
      safetyDbPath: crashSafetyDb,
      liveDbPath: devBDbPath,
      targetArchiveName: 'crash.rvbak',
      safetyDbSha256Hex: crashSha,
      liveHadDatabase: true,
    });

    fsPort.failOnCopyToLive = true;
    await expect(restoreStoreB.recoverInterruptedRestoreIfNeeded()).rejects.toThrow(/ENOSPC/);
    // Marker & safety copy MUST still exist so user can retry after freeing storage
    expect(fs.existsSync(crashSafetyDb)).toBe(true);
    expect(fs.existsSync(devBMarkerPath)).toBe(true);

    // Free space & retry succeeds cleanly!
    fsPort.failOnCopyToLive = false;
    expect(await restoreStoreB.recoverInterruptedRestoreIfNeeded()).toBe('ROLLED_BACK');
    expect(fs.readFileSync(devBDbPath, 'utf8')).toBe('SAFE_DB_COPY');
    expect(fs.existsSync(devBMarkerPath)).toBe(false);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
