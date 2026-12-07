import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SecurityError, ValidationError } from '@core/errors/AppError';
import { APP_MIGRATIONS } from '@database/migrations';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import type { SecureKeyStorePort } from '@database/types';
import { SQLiteBackupHistoryRepository } from '@features/backup/repositories/BackupHistoryRepository';
import { BackupPreferencesRepository } from '@features/backup/repositories/BackupPreferencesRepository';
import type {
  BackgroundSchedulerPort,
  NetworkConnectivityPort,
} from '@features/backup/services/AndroidBackgroundBackupScheduler';
import {
  BACKUP_RECOVERY_VAULT_STORAGE_KEY,
  BackupCredentialVaultService,
} from '@features/backup/services/BackupCredentialVaultService';
import type { BackupSnapshotPort } from '@features/backup/services/BackupSnapshotPort';
import { SqliteBackupMetadataCollector } from '@features/backup/services/SqliteBackupMetadataCollector';
import {
  BackupPreferencesAndHistoryUseCase,
  ConfigureRecoveryCredentialsUseCase,
  RunManualBackupUseCase,
} from '@features/backup/use-cases/BackupManagementUseCases';
import {
  RunBackupPipeline,
  type BackupPipelineIoAdapter,
} from '@features/backup/use-cases/RunBackupPipeline';
import { LocalAttachmentStorageService } from '@features/income/services/AttachmentStorageService';
import { ApplicationSettingsRepository } from '@features/settings/repositories/ApplicationSettingsRepository';
import type {
  AuthenticatedChunkFrame,
  EncryptedChunkReader,
  EncryptedChunkWriter,
  PlaintextChunkReader,
  StreamArchiveHeader,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import {
  DRIVE_RESUMABLE_UPLOAD_URL,
  GoogleDriveAppDataClient,
  type DriveFileIoPort,
} from '@infra/google-drive/GoogleDriveAppDataClient';
import type { DriveConnectionStatus } from '@infra/google-drive/GoogleDriveClient';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const NodeCryptoProvider: NativeCryptoProvider = {
  providerName: 'NODE_OPENSSL_SCHEDULER_TEST',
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

function makeMemoryKeyStore(): SecureKeyStorePort {
  const m = new Map<string, string>();
  return {
    async getItemAsync(k) {
      return m.get(k) ?? null;
    },
    async setItemAsync(k, v) {
      m.set(k, v);
    },
    async deleteItemAsync(k) {
      m.delete(k);
    },
  };
}

class NodeFsPort implements FileSystemPort {
  async exists(p: string) {
    return fs.existsSync(p);
  }
  async readText(p: string) {
    return fs.readFileSync(p, 'utf8');
  }
  async writeTextAtomic(p: string, contents: string) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, contents, 'utf8');
  }
  async copyFile(fromPath: string, toPath: string) {
    fs.mkdirSync(path.dirname(toPath), { recursive: true });
    fs.copyFileSync(fromPath, toPath);
  }
  async deleteFileIfExists(p: string) {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  async deleteDirectoryIfExists(dirPath: string) {
    if (fs.existsSync(dirPath)) fs.rmSync(dirPath, { recursive: true, force: true });
  }
  async ensureDirectory(dirPath: string) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

class NodeIoAdapter implements BackupPipelineIoAdapter {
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

const nodeDriveFileIo: DriveFileIoPort = {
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
    fs.writeFileSync(dest, bytes);
  },
};

describe('F12-T06 Backup Vault, Manual Backup, WorkManager Scheduler & Catch-Up Use Cases', () => {
  jest.setTimeout(30_000);

  test('manages recovery credentials securely, runs manual backup, enforces WorkManager/Wi-Fi constraints, skips unchanged data, and catches up', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_f12_t06_'));
    const liveDbPath = path.join(tmpDir, 'live.db');
    const conn = new NodeSQLiteConnection(liveDbPath);

    try {
      await conn.execAsync('PRAGMA journal_mode = WAL;');
      const tx = new TransactionManager(conn);
      await new MigrationRunner(conn, tx, APP_MIGRATIONS).runPendingMigrations();

      const keyStore = makeMemoryKeyStore();
      const fsPort = new NodeFsPort();
      const settingsRepo = new ApplicationSettingsRepository(conn, tx);
      const prefsRepo = new BackupPreferencesRepository(settingsRepo);
      const historyRepo = new SQLiteBackupHistoryRepository(conn, tx);
      const vault = new BackupCredentialVaultService(keyStore, NodeCryptoProvider, () => '2026-12-07T04:15:00.000Z');
      const configureUC = new ConfigureRecoveryCredentialsUseCase(vault);

      // Seed local workspace data
      let localTs = '2026-12-07T04:10:00.000Z';
      await tx.runInTransaction(async (c) => {
        await c.runAsync(
          `INSERT INTO owners (id, display_name, status, created_at_utc, updated_at_utc) VALUES ('o1', 'Ezhil', 'ACTIVE', ?, ?);`,
          [localTs, localTs]
        );
        await c.runAsync(
          `INSERT INTO businesses (id, owner_id, name, business_type, currency_code, currency_minor_units, status, created_at_utc, updated_at_utc)
           VALUES ('b1', 'o1', 'Alpha Mart', 'Retail', 'INR', 2, 'ACTIVE', ?, ?);`,
          [localTs, localTs]
        );
      });

      // Stale IN_PROGRESS record cleanup on startup
      await historyRepo.recordStart({
        id: 'stale-1',
        triggerType: 'MANUAL',
        archiveName: 'stale.rvbak',
        schemaVersion: 3,
        encryptionSchemeVersion: 2,
      });
      expect(await historyRepo.markStaleInProgressAsFailed()).toBe(1);

      // Credential validation & setup with recovery key
      await expect(
        configureUC.configureInitial({ passphrase: 'weak', enableRecoveryKey: false })
      ).rejects.toThrow(ValidationError);

      const setup = await configureUC.configureInitial({
        passphrase: 'OwnerPassphrase!2026',
        enableRecoveryKey: true,
      });
      expect(setup.configured).toBe(true);
      expect(setup.hasRecoveryKey).toBe(true);
      expect(setup.generatedRecoveryKeyDisplay).toMatch(/^[0-9A-F]{8}(-[0-9A-F]{8}){7}$/);
      expect(await vault.verifyPassphrase('OwnerPassphrase!2026')).toBe(true);
      expect(await vault.verifyRecoveryKey(setup.generatedRecoveryKeyDisplay!)).toBe(true);
      // Vault lives in SecureStore, NEVER in application_settings SQLite table
      await expect(settingsRepo.getSettingJson(BACKUP_RECOVERY_VAULT_STORAGE_KEY)).rejects.toThrow(
        SecurityError
      );
      const settingsRows = await conn.getAllAsync<{ key: string; value_json: string }>(
        'SELECT key, value_json FROM application_settings;'
      );
      expect(settingsRows.some((r) => r.key.includes('vault') || r.value_json.includes('OwnerPassphrase'))).toBe(false);

      // Rotation requires valid current passphrase
      await expect(
        configureUC.rotateCredentials({
          currentPassphrase: 'WrongCurrentPass1!',
          newPassphrase: 'RotatedPass#2027',
          recoveryKeyAction: 'KEEP_EXISTING',
        })
      ).rejects.toThrow(SecurityError);

      const rotated = await configureUC.rotateCredentials({
        currentPassphrase: 'OwnerPassphrase!2026',
        newPassphrase: 'RotatedPass#2027',
        recoveryKeyAction: 'KEEP_EXISTING',
      });
      expect(rotated.hasRecoveryKey).toBe(true);
      expect(await configureUC.revealRecoveryKeyWithPassphrase('RotatedPass#2027')).toBe(
        setup.generatedRecoveryKeyDisplay
      );

      let driveStatus: DriveConnectionStatus = 'CONNECTED';
      let netConnected = true;
      let netWifi = false;
      let schedulerAvailability: 'AVAILABLE' | 'RESTRICTED' = 'AVAILABLE';
      let schedulerRegistered = false;
      let scheduledCadence: 'DAILY' | 'WEEKLY' | null = null;
      let driveUploadCount = 0;
      let nowMs = Date.parse('2026-12-07T04:15:00.000Z');

      const oauthMock = {
        getConnectionStatus: async () => driveStatus,
        getValidAccessToken: async () => 'tok_ok',
        disconnect: async () => undefined,
        markNeedsReauth: async () => {
          driveStatus = 'NEEDS_REAUTH';
        },
        isClientConfigured: () => true,
        getConnectionDetails: async () => ({
          status: driveStatus,
          clientIdConfigured: true,
          scope: 'https://www.googleapis.com/auth/drive.appdata' as const,
          expiresAtUtc: null,
          hasRefreshToken: true,
          needsReauthReason: null,
        }),
        connectInteractive: async () => {
          throw new Error('Not needed in test');
        },
      };

      const driveClient = new GoogleDriveAppDataClient(
        oauthMock,
        {
          async request({ url, method }) {
            if (url === DRIVE_RESUMABLE_UPLOAD_URL && method === 'POST') {
              return {
                ok: true,
                status: 200,
                getHeader: (h) => (h.toLowerCase() === 'location' ? 'https://up.test/s1' : null),
                text: async () => '',
                bytes: async () => new Uint8Array(),
              };
            }
            if (url === 'https://up.test/s1' && method === 'PUT') {
              driveUploadCount += 1;
              return {
                ok: true,
                status: 200,
                getHeader: () => null,
                bytes: async () => new Uint8Array(),
                text: async () => JSON.stringify({ id: `drv-${driveUploadCount}`, name: 'bkp.rvbak', size: '5000' }),
              };
            }
            throw new Error(`Unexpected ${method} ${url}`);
          },
        },
        nodeDriveFileIo
      );

      const snapshotPort: BackupSnapshotPort = {
        getLiveDbPath: () => liveDbPath,
        getAttachmentsRootDir: () => path.join(tmpDir, 'attachments'),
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

      const scheduler: BackgroundSchedulerPort = {
        getAvailability: async () => schedulerAvailability,
        isRegistered: async () => schedulerRegistered,
        schedulePeriodic: async (c) => {
          schedulerRegistered = true;
          scheduledCadence = c;
        },
        cancel: async () => {
          schedulerRegistered = false;
          scheduledCadence = null;
        },
      };
      const network: NetworkConnectivityPort = {
        getNetworkState: async () => ({ isConnected: netConnected, isWifi: netWifi }),
      };

      const metadataCollector = new SqliteBackupMetadataCollector(conn);
      let idSeq = 0;
      const pipeline = new RunBackupPipeline(
        NodeCryptoProvider,
        fsPort,
        new NodeIoAdapter(),
        snapshotPort,
        metadataCollector,
        new LocalAttachmentStorageService(tmpDir, fsPort, NodeCryptoProvider, async () => new Uint8Array()),
        historyRepo,
        oauthMock,
        driveClient,
        path.join(tmpDir, 'staging'),
        '0.1.0',
        async () => `run-${++idSeq}`,
        () => new Date(nowMs).toISOString()
      );

      const manualUC = new RunManualBackupUseCase(
        vault,
        oauthMock,
        network,
        prefsRepo,
        pipeline,
        () => new Date(nowMs).toISOString()
      );
      const mgmtUC = new BackupPreferencesAndHistoryUseCase(
        prefsRepo,
        historyRepo,
        vault,
        oauthMock,
        scheduler,
        network,
        metadataCollector,
        pipeline,
        manualUC,
        () => nowMs
      );

      // Offline manual backup rejected cleanly before starting pipeline
      netConnected = false;
      await expect(manualUC.execute()).rejects.toThrow(/offline/i);
      netConnected = true;

      // OS restricted auto backup does not falsify success
      schedulerAvailability = 'RESTRICTED';
      const restrictedPrefs = await mgmtUC.updateScheduleSettings({
        autoBackupEnabled: true,
        cadence: 'DAILY',
        wifiOnly: true,
      });
      expect(restrictedPrefs.autoBackupEnabled).toBe(false);
      expect(restrictedPrefs.lastAutoOutcome).toBe('DEFERRED_OS');

      // Enable DAILY Wi-Fi-only auto backup cleanly
      schedulerAvailability = 'AVAILABLE';
      const enabledPrefs = await mgmtUC.updateScheduleSettings({
        autoBackupEnabled: true,
        cadence: 'DAILY',
        wifiOnly: true,
      });
      expect(enabledPrefs.autoBackupEnabled).toBe(true);
      expect(schedulerRegistered).toBe(true);
      expect(scheduledCadence).toBe('DAILY');

      // Foreground catch-up recommended since no backup succeeded yet
      expect((await mgmtUC.getStatusOverview()).foregroundCatchUpRecommended).toBe(true);

      // Cellular network while wifiOnly=true defers honestly without upload
      netWifi = false;
      const wifiDefer = await mgmtUC.runAutomaticBackupCheck('BACKGROUND_WORKER');
      expect(wifiDefer.outcome).toBe('DEFERRED_WIFI_ONLY');
      expect(driveUploadCount).toBe(0);

      // Switch to Wi-Fi -> automatic backup uploads cleanly!
      netWifi = true;
      const autoOk = await mgmtUC.runAutomaticBackupCheck('BACKGROUND_WORKER');
      expect(autoOk.outcome).toBe('SUCCEEDED');
      expect(autoOk.driveFileId).toBe('drv-1');
      expect(driveUploadCount).toBe(1);

      // Second run with zero local changes skips redundant upload
      const noChanges = await mgmtUC.runAutomaticBackupCheck('BACKGROUND_WORKER');
      expect(noChanges.outcome).toBe('SKIPPED_NO_CHANGES');
      expect(driveUploadCount).toBe(1);

      // Simulate >24h elapsed + new local mutation -> foregroundCatchUpRecommended becomes true
      nowMs += 25 * 60 * 60 * 1000;
      localTs = '2026-12-08T05:00:00.000Z';
      await conn.runAsync(`UPDATE businesses SET updated_at_utc = ? WHERE id = 'b1';`, [localTs]);
      expect((await mgmtUC.getStatusOverview()).foregroundCatchUpRecommended).toBe(true);

      // Foreground catch-up runs & succeeds cleanly
      const catchUpOk = await mgmtUC.runAutomaticBackupCheck('FOREGROUND_CATCHUP');
      expect(catchUpOk.outcome).toBe('SUCCEEDED');
      expect(driveUploadCount).toBe(2);

      // Switch to WEEKLY updates WorkManager cadence cleanly
      await mgmtUC.updateScheduleSettings({
        autoBackupEnabled: true,
        cadence: 'WEEKLY',
        wifiOnly: false,
      });
      expect(scheduledCadence).toBe('WEEKLY');

      // Manual backup works even when drive auth is connected and never mixes state
      const manualRes = await manualUC.execute();
      expect(manualRes.driveFileId).toBe('drv-3');

      const overview = await mgmtUC.getStatusOverview();
      expect(overview.lastSucceededRun?.driveFileId).toBe('drv-3');
      const history = await mgmtUC.listHistory(10);
      expect(history[0].triggerType).toBe('MANUAL');
      expect(history.find((h) => h.id === 'stale-1')?.status).toBe('FAILED');
    } finally {
      await conn.closeAsync();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
