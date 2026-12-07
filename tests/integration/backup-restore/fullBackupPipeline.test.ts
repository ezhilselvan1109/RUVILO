import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { BackupError, ValidationError } from '@core/errors/AppError';
import { APP_MIGRATIONS } from '@database/migrations';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { SQLiteBackupHistoryRepository } from '@features/backup/repositories/BackupHistoryRepository';
import type { BackupSnapshotPort } from '@features/backup/services/BackupSnapshotPort';
import { SqliteBackupMetadataCollector } from '@features/backup/services/SqliteBackupMetadataCollector';
import { ZipArchiveService } from '@features/backup/services/ZipArchiveService';
import {
  BackupCancelledError,
  RunBackupPipeline,
  type BackupPipelineIoAdapter,
} from '@features/backup/use-cases/RunBackupPipeline';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import {
  ChunkedBackupStreamCodec,
  encodeUtf8,
  type AuthenticatedChunkFrame,
  type EncryptedChunkReader,
  type EncryptedChunkWriter,
  type PlaintextChunkReader,
  type PlaintextChunkWriter,
  type StreamArchiveHeader,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import {
  DRIVE_RESUMABLE_UPLOAD_URL,
  GoogleDriveAppDataClient,
  type DriveFileIoPort,
  type DriveHttpResponse,
  type DriveHttpTransport,
} from '@infra/google-drive/GoogleDriveAppDataClient';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const NodeCryptoProvider: NativeCryptoProvider = {
  providerName: 'NODE_OPENSSL_BACKUP_PIPELINE',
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
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(aad);
    d.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([d.update(ciphertext), d.final()]));
  },
};

class NodeFileSystem implements FileSystemPort {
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
}

class NodeBackupPipelineIo implements BackupPipelineIoAdapter {
  async readBytes(filePath: string): Promise<Uint8Array> {
    return new Uint8Array(fs.readFileSync(filePath));
  }
  async writeBytes(filePath: string, bytes: Uint8Array): Promise<void> {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, bytes);
  }
  async getFileSize(filePath: string): Promise<number> {
    return fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
  }
  createPlaintextReader(filePath: string, totalBytes: number): PlaintextChunkReader {
    const data = fs.readFileSync(filePath);
    let offset = 0;
    return {
      totalBytes,
      async readNextChunk(maxBytes) {
        if (offset >= data.length) return null;
        const slice = new Uint8Array(data.subarray(offset, Math.min(data.length, offset + maxBytes)));
        offset += slice.length;
        return slice;
      },
    };
  }
  createEncryptedWriter(filePath: string): EncryptedChunkWriter {
    let headerLenBuf = Buffer.alloc(0);
    const frameBufs: Buffer[] = [];
    return {
      async writeHeader(h: StreamArchiveHeader) {
        const j = Buffer.from(JSON.stringify(h), 'utf8');
        const p = Buffer.alloc(4);
        p.writeUInt32BE(j.length, 0);
        headerLenBuf = Buffer.concat([p, j]);
      },
      async writeChunkFrame(f: AuthenticatedChunkFrame) {
        const hdr = Buffer.alloc(13);
        hdr.writeUInt32BE(f.chunkIndex, 0);
        hdr.writeUInt8(f.isFinal ? 1 : 0, 4);
        hdr.writeUInt32BE(f.plaintextLength, 5);
        hdr.writeUInt32BE(f.ciphertext.length, 9);
        frameBufs.push(Buffer.concat([hdr, Buffer.from(f.ciphertext), Buffer.from(f.tag)]));
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, Buffer.concat([headerLenBuf, ...frameBufs]));
      },
    };
  }
  createEncryptedReader(filePath: string): EncryptedChunkReader {
    const raw = fs.readFileSync(filePath);
    let pos = 0;
    return {
      async readHeader() {
        const len = raw.readUInt32BE(pos);
        pos += 4;
        const json = raw.subarray(pos, pos + len).toString('utf8');
        pos += len;
        return JSON.parse(json) as StreamArchiveHeader;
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

const nodeDriveIo: DriveFileIoPort = {
  async getFileSize(p) {
    return fs.existsSync(p) ? fs.statSync(p).size : 0;
  },
  async readSlice(p, off, len) {
    const fd = fs.openSync(p, 'r');
    try {
      const b = Buffer.alloc(len);
      const r = fs.readSync(fd, b, 0, len, off);
      return new Uint8Array(b.subarray(0, r));
    } finally {
      fs.closeSync(fd);
    }
  },
  async writeBytesAtomic(dest, bytes) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
  },
};

describe('F12-T05 Full Encrypted Backup Pipeline (SQLite WAL + Attachments + ZIP + RVBAK2 + Drive)', () => {
  jest.setTimeout(30_000);

  test('exports WAL SQLite + receipt attachments into verified ZIP+RVBAK2, uploads to Drive appDataFolder, records SUCCEEDED, and cleans staging', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_f12_t05_pipe_'));
    const liveDbPath = path.join(tmpDir, 'ruvilo_prod.db');
    const docRoot = path.join(tmpDir, 'docs');
    const stagingRoot = path.join(tmpDir, 'staging');
    const conn = new NodeSQLiteConnection(liveDbPath);

    try {
      await conn.execAsync('PRAGMA journal_mode = WAL;');
      const tx = new TransactionManager(conn);
      await new MigrationRunner(conn, tx, APP_MIGRATIONS).runPendingMigrations();

      const fsPort = new NodeFileSystem();
      const attStorage = new LocalAttachmentStorageService(
        docRoot,
        fsPort,
        NodeCryptoProvider,
        async (uri) => new Uint8Array(fs.readFileSync(uri))
      ).withByteWriter(async (dest, bytes) => {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, bytes);
      });

      const receiptSource = path.join(tmpDir, 'receipt_src.jpg');
      const receiptPayload = Buffer.from('JPEG_BINARY_RECEIPT_CONTENT_2026');
      fs.writeFileSync(receiptSource, receiptPayload);

      const stagedAtt = await attStorage.stageReceiptCopy({
        businessId: 'biz-1',
        attachmentId: 'att-1',
        candidate: { sourceUri: receiptSource, mimeType: 'image/jpeg', fileName: 'bill.jpg' },
      });

      const ts = '2026-12-07T04:05:00.000Z';
      await tx.runInTransaction(async (c) => {
        await c.runAsync(
          `INSERT INTO owners (id, display_name, status, created_at_utc, updated_at_utc) VALUES ('own-1', 'Ezhil', 'ACTIVE', ?, ?);`,
          [ts, ts]
        );
        await c.runAsync(
          `INSERT INTO businesses (id, owner_id, name, business_type, currency_code, currency_minor_units, status, created_at_utc, updated_at_utc)
           VALUES ('biz-1', 'own-1', 'Ruvilo Store', 'Retail', 'INR', 2, 'ACTIVE', ?, ?);`,
          [ts, ts]
        );
        await c.runAsync(
          `INSERT INTO income_categories (id, business_id, name, is_system_default, status, created_at_utc, updated_at_utc)
           VALUES ('cat-1', 'biz-1', 'Sales', 1, 'ACTIVE', ?, ?);`,
          [ts, ts]
        );
        await c.runAsync(
          `INSERT INTO income_transactions (id, business_id, owner_id, category_id, transaction_date, amount_paise, payment_method, status, created_at_utc, updated_at_utc)
           VALUES ('inc-1', 'biz-1', 'own-1', 'cat-1', '2026-12-07', 450000, 'UPI', 'ACTIVE', ?, ?);`,
          [ts, ts]
        );
        await c.runAsync(
          `INSERT INTO attachments (id, business_id, owner_id, entity_type, entity_id, relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc)
           VALUES ('att-1', 'biz-1', 'own-1', 'INCOME', 'inc-1', ?, ?, ?, ?, ?);`,
          [stagedAtt.relativePath, stagedAtt.mimeType, stagedAtt.fileSizeBytes, stagedAtt.sha256Hex, ts]
        );
      });

      const uploadedArchiveMap = new Map<string, Buffer>();
      let uploadedChunks: Buffer[] = [];
      let driveShouldFail = false;

      const driveTransport: DriveHttpTransport = {
        async request({ url, method }): Promise<DriveHttpResponse> {
          if (driveShouldFail) {
            throw new TypeError('Offline during Drive upload');
          }
          if (url === DRIVE_RESUMABLE_UPLOAD_URL && method === 'POST') {
            uploadedChunks = [];
            return {
              ok: true,
              status: 200,
              getHeader: (h) => (h.toLowerCase() === 'location' ? 'https://upload.test/s1' : null),
              text: async () => '',
              bytes: async () => new Uint8Array(),
            };
          }
          if (url === 'https://upload.test/s1' && method === 'PUT') {
            return {
              ok: true,
              status: 200,
              getHeader: () => null,
              bytes: async () => new Uint8Array(),
              text: async () =>
                JSON.stringify({ id: 'drv-snap-101', name: 'ruvilo-backup-test.rvbak', size: '12345' }),
            };
          }
          throw new Error(`Unexpected Drive HTTP ${method} ${url}`);
        },
      };

      const capturingTransport: DriveHttpTransport = {
        async request(params) {
          if (!driveShouldFail && params.url === 'https://upload.test/s1' && params.body instanceof Uint8Array) {
            uploadedChunks.push(Buffer.from(params.body));
          }
          const res = await driveTransport.request(params);
          if (!driveShouldFail && params.url === 'https://upload.test/s1') {
            uploadedArchiveMap.set('drv-snap-101', Buffer.concat(uploadedChunks));
          }
          return res;
        },
      };

      const snapshotPort: BackupSnapshotPort = {
        getLiveDbPath: () => liveDbPath,
        getAttachmentsRootDir: () => path.join(docRoot, 'attachments'),
        async exportConsistentPortableSnapshot(destPath) {
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          await conn.execAsync(`VACUUM INTO '${destPath.replace(/'/g, "''")}';`);
          const bytes = fs.readFileSync(destPath);
          return {
            snapshotFilePath: destPath,
            snapshotDbKeyHex: null,
            sizeBytes: bytes.length,
            sha256Hex: crypto.createHash('sha256').update(bytes).digest('hex'),
          };
        },
        async prepareRestoredDatabaseFile() {},
        async deleteSidecarFilesIfExists() {},
      };

      const oauthMock = {
        getConnectionStatus: async () => 'CONNECTED' as const,
        getValidAccessToken: async () => 'drive_tok_valid',
        disconnect: async () => undefined,
        markNeedsReauth: async () => undefined,
      };
      const driveClient = new GoogleDriveAppDataClient(oauthMock, capturingTransport, nodeDriveIo);
      const historyRepo = new SQLiteBackupHistoryRepository(conn, tx);
      const metadataCollector = new SqliteBackupMetadataCollector(conn);
      const ioAdapter = new NodeBackupPipelineIo();

      const pipeline = new RunBackupPipeline(
        NodeCryptoProvider,
        fsPort,
        ioAdapter,
        snapshotPort,
        metadataCollector,
        attStorage,
        historyRepo,
        oauthMock,
        driveClient,
        stagingRoot,
        '0.1.0',
        async () => 'hist-ok-1',
        () => '2026-12-07T04:10:00.000Z'
      );

      const result = await pipeline.execute({
        triggerType: 'MANUAL',
        passphrase: 'OwnerMasterPassword#2026',
        recoveryKey: 'RECOVERY-KEY-256-HEX-MOCK',
      });

      expect(result.driveFileId).toBe('drv-snap-101');
      expect(result.manifest.recordCounts.incomeTransactions).toBe(1);
      expect(result.manifest.attachments).toHaveLength(1);
      expect(result.manifest.lastLocalMutationUtc).toBe(ts);

      // Staging dir wiped cleanly after upload
      expect(fs.readdirSync(stagingRoot)).toEqual([]);

      // Verify uploaded bytes are genuine RVBAK2 archive that decrypts cleanly -> ZIP -> SQLite + exact receipt
      const uploadedBytes = uploadedArchiveMap.get('drv-snap-101')!;
      expect(uploadedBytes.subarray(0, 15).toString('utf8')).not.toContain('SQLite format 3');
      const verifyArchivePath = path.join(tmpDir, 'verify_dl.rvbak');
      fs.writeFileSync(verifyArchivePath, uploadedBytes);

      const zipOutChunks: Uint8Array[] = [];
      const codec = new ChunkedBackupStreamCodec(NodeCryptoProvider);
      await codec.decryptStream({
        reader: ioAdapter.createEncryptedReader(verifyArchivePath),
        writer: {
          async writeChunk(b) {
            zipOutChunks.push(new Uint8Array(b));
          },
        } satisfies PlaintextChunkWriter,
        credentialType: 'RECOVERY_KEY',
        credentialUtf8: encodeUtf8('RECOVERY-KEY-256-HEX-MOCK'),
        maxSupportedSchemaVersion: 3,
      });

      const unpacked = await new ZipArchiveService(NodeCryptoProvider).unpackAndVerifyBackupZip(
        new Uint8Array(Buffer.concat(zipOutChunks)),
        result.plaintextZipSha256Hex
      );
      expect(unpacked.attachmentFiles.get(stagedAtt.relativePath)).toEqual(new Uint8Array(receiptPayload));

      const verifiedDbPath = path.join(tmpDir, 'unpacked_check.db');
      fs.writeFileSync(verifiedDbPath, unpacked.snapshotDbBytes);
      const vConn = new NodeSQLiteConnection(verifiedDbPath);
      const incRow = await vConn.getFirstAsync<{ amount_paise: number }>(
        'SELECT amount_paise FROM income_transactions WHERE id = ?;',
        ['inc-1']
      );
      await vConn.closeAsync();
      expect(incRow?.amount_paise).toBe(450000);

      // Failure check: offline upload failure logs FAILED in historyRepo & wipes staging without touching live DB
      driveShouldFail = true;
      const failPipeline = new RunBackupPipeline(
        NodeCryptoProvider,
        fsPort,
        ioAdapter,
        snapshotPort,
        metadataCollector,
        attStorage,
        historyRepo,
        oauthMock,
        driveClient,
        stagingRoot,
        '0.1.0',
        async () => 'hist-fail-2',
        () => '2026-12-07T04:11:00.000Z'
      );
      await expect(
        failPipeline.execute({ triggerType: 'AUTOMATIC', passphrase: 'OwnerMasterPassword#2026' })
      ).rejects.toThrow(BackupError);
      expect(fs.readdirSync(stagingRoot)).toEqual([]);

      // Cancel check: logs CANCELLED in backup_history
      const cancelPipeline = new RunBackupPipeline(
        NodeCryptoProvider,
        fsPort,
        ioAdapter,
        snapshotPort,
        metadataCollector,
        attStorage,
        historyRepo,
        oauthMock,
        driveClient,
        stagingRoot,
        '0.1.0',
        async () => 'hist-cancel-3'
      );
      await expect(
        cancelPipeline.execute({
          triggerType: 'MANUAL',
          passphrase: 'OwnerMasterPassword#2026',
          cancelSignal: { cancelled: true },
        })
      ).rejects.toThrow(BackupCancelledError);

      const history = await historyRepo.listRecent(10);
      expect(history.find((h) => h.id === 'hist-ok-1')?.status).toBe('SUCCEEDED');
      expect(history.find((h) => h.id === 'hist-fail-2')?.status).toBe('FAILED');
      expect(history.find((h) => h.id === 'hist-cancel-3')?.status).toBe('CANCELLED');

      // Security path-traversal check on malicious ZIP entry
      const evilZip = zipSync({ '../evil.db': strToU8('bad') });
      await expect(new ZipArchiveService(NodeCryptoProvider).unpackAndVerifyBackupZip(evilZip)).rejects.toThrow(
        ValidationError
      );
    } finally {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
