import { RestoreError, ValidationError } from '@core/errors/AppError';
import { Logger, redactText } from '@core/logging/Logger';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION } from '@database/migrations';
import type { SQLiteConnection } from '@database/types';
import {
  assertSafeArchiveEntryPath,
  BACKUP_SNAPSHOT_FILENAME,
  isBackupOlderThanLocal,
  normalizeRecoveryKeySecret,
  type BackupManifest,
} from '@features/backup/domain/backupManifestPolicy';
import type { BackupSnapshotPort } from '@features/backup/services/BackupSnapshotPort';
import { SqliteBackupMetadataCollector } from '@features/backup/services/SqliteBackupMetadataCollector';
import { ZipArchiveService } from '@features/backup/services/ZipArchiveService';
import type { BackupPipelineIoAdapter } from '@features/backup/use-cases/RunBackupPipeline';
import {
  bytesToHex,
  ChunkedBackupStreamCodec,
  encodeUtf8,
  type PlaintextChunkWriter,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type {
  DriveBackupSummary,
  GoogleDriveBackupClient,
  GoogleOAuthPort,
} from '@infra/google-drive/GoogleDriveClient';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { RestoreStateStore } from '@infra/storage/RestoreStateStore';

export type RestoreProgressPhase =
  | 'LISTING'
  | 'DOWNLOADING'
  | 'DECRYPTING'
  | 'VERIFYING_MANIFEST'
  | 'SAFETY_BACKUP'
  | 'SWAPPING'
  | 'MIGRATING'
  | 'VALIDATING'
  | 'RELOADING'
  | 'COMPLETED';

export interface RestoreProgressUpdate {
  readonly phase: RestoreProgressPhase;
  readonly message: string;
}

export interface StagedVerifiedBackup {
  readonly stagingDir: string;
  readonly driveFileId: string;
  readonly archiveName: string;
  readonly manifest: BackupManifest;
  readonly extractedDbPath: string;
  readonly attachmentFiles: ReadonlyMap<string, Uint8Array>;
  readonly localLatestMutationUtc: string | null;
  readonly backupTimestampUtc: string;
  readonly backupIsOlderThanLocal: boolean;
  cancelAndCleanup(): Promise<void>;
}

export interface RestoreExecutionResult {
  readonly status: 'RESTORED';
  readonly manifest: BackupManifest;
  readonly finalSchemaVersion: number;
  readonly restoredOwnerCount: number;
}

export interface RestoreRuntimeLifecyclePort {
  getLocalMutationTimestamp(): Promise<string | null>;
  exportLiveSafetyCopy(safetyDbPath: string): Promise<void>;
  closeLiveDatabase(): Promise<void>;
  openRestoredDatabase(): Promise<SQLiteConnection>;
  reloadApplicationSession(): Promise<void>;
}

/**
 * Full 24-step atomic Google Drive Restore & Crash-Recovery Orchestrator
 * (`FR-RESTORE-001`..`003`, `OD-008` Option B, `OD-013` Option C, `ARCH-FIX-001` §G).
 */
export class ExecuteDriveRestoreUseCase {
  private readonly codec: ChunkedBackupStreamCodec;
  private readonly zipService: ZipArchiveService;

  constructor(
    private readonly crypto: NativeCryptoProvider,
    private readonly fs: FileSystemPort,
    private readonly io: BackupPipelineIoAdapter,
    private readonly driveOAuth: GoogleOAuthPort,
    private readonly driveClient: GoogleDriveBackupClient,
    private readonly snapshotPort: BackupSnapshotPort,
    private readonly restoreStateStore: RestoreStateStore,
    private readonly runtimeLifecycle: RestoreRuntimeLifecyclePort,
    private readonly stagingRootDir: string,
    private readonly safetyRootDir: string
  ) {
    this.codec = new ChunkedBackupStreamCodec(crypto);
    this.zipService = new ZipArchiveService(crypto);
  }

  async listAvailableBackups(): Promise<DriveBackupSummary[]> {
    await this.driveOAuth.getValidAccessToken();
    const list = await this.driveClient.listBackups();
    return [...list].sort((a, b) => Date.parse(b.createdAtUtc) - Date.parse(a.createdAtUtc));
  }

  async stageAndVerifyBackup(params: {
    driveFileId: string;
    archiveName: string;
    credentialType: 'PASSPHRASE' | 'RECOVERY_KEY';
    credentialSecret: string;
    onProgress?: (update: RestoreProgressUpdate) => void;
  }): Promise<StagedVerifiedBackup> {
    const trimmedSecret = params.credentialSecret.trim();
    if (!trimmedSecret) {
      throw new ValidationError(
        params.credentialType === 'RECOVERY_KEY'
          ? 'Enter your Recovery Key.'
          : 'Enter your Recovery Passphrase.'
      );
    }

    const secretNormalized =
      params.credentialType === 'RECOVERY_KEY'
        ? normalizeRecoveryKeySecret(trimmedSecret)
        : trimmedSecret;

    const runId = bytesToHex(await this.crypto.randomBytes(12));
    const stagingDir = `${this.stagingRootDir.replace(/\/+$/, '')}/restore_${runId}`;
    const downloadPath = `${stagingDir}/downloaded.rvbak`;
    const extractedDbPath = `${stagingDir}/${BACKUP_SNAPSHOT_FILENAME}`;
    await this.fs.ensureDirectory(stagingDir);

    let stagedReturned = false;
    try {
      await this.driveOAuth.getValidAccessToken();
      params.onProgress?.({
        phase: 'DOWNLOADING',
        message: 'Downloading encrypted backup from Google Drive...',
      });
      await this.driveClient.downloadArchiveToPath(params.driveFileId, downloadPath);

      params.onProgress?.({
        phase: 'DECRYPTING',
        message: 'Decrypting archive with PBKDF2 (600k) & AES-256-GCM...',
      });
      const reader = this.io.createEncryptedReader(downloadPath);
      const decryptedChunks: Uint8Array[] = [];
      const collectorWriter: PlaintextChunkWriter = {
        async writeChunk(chunk) {
          decryptedChunks.push(new Uint8Array(chunk));
        },
      };

      let header;
      try {
        header = await this.codec.decryptStream({
          reader,
          writer: collectorWriter,
          credentialType: params.credentialType,
          credentialUtf8: encodeUtf8(secretNormalized),
          maxSupportedSchemaVersion: LATEST_SCHEMA_VERSION,
        });
      } finally {
        reader.close?.();
      }

      const zipTotalBytes = decryptedChunks.reduce((sum, c) => sum + c.length, 0);
      const zipBytes = new Uint8Array(zipTotalBytes);
      let offset = 0;
      for (const chunk of decryptedChunks) {
        zipBytes.set(chunk, offset);
        offset += chunk.length;
      }

      params.onProgress?.({
        phase: 'VERIFYING_MANIFEST',
        message: 'Verifying SHA-256 manifest, database & attachment digests...',
      });
      const unpacked = await this.zipService.unpackAndVerifyBackupZip(
        zipBytes,
        header.plaintextArchiveSha256Hex
      );

      if (unpacked.manifest.schemaVersion > LATEST_SCHEMA_VERSION) {
        throw new RestoreError(
          `Backup schema v${unpacked.manifest.schemaVersion} is newer than app schema v${LATEST_SCHEMA_VERSION}. Update RUVILO before restoring.`
        );
      }

      await this.io.writeBytes(extractedDbPath, unpacked.snapshotDbBytes);
      await this.fs.deleteFileIfExists(downloadPath).catch(() => undefined);

      const localLatestMutationUtc = await this.runtimeLifecycle.getLocalMutationTimestamp();
      const backupTimestampUtc =
        unpacked.manifest.lastLocalMutationUtc ?? unpacked.manifest.createdAtUtc;
      const backupIsOlderThanLocal = isBackupOlderThanLocal(
        backupTimestampUtc,
        localLatestMutationUtc
      );

      const staged: StagedVerifiedBackup = {
        stagingDir,
        driveFileId: params.driveFileId,
        archiveName: params.archiveName,
        manifest: unpacked.manifest,
        extractedDbPath,
        attachmentFiles: unpacked.attachmentFiles,
        localLatestMutationUtc,
        backupTimestampUtc,
        backupIsOlderThanLocal,
        async cancelAndCleanup() {
          await cleanupDir(this_fs, stagingDir);
        },
      };
      const this_fs = this.fs;
      stagedReturned = true;
      return staged;
    } finally {
      if (!stagedReturned) {
        await cleanupDir(this.fs, stagingDir);
      }
    }
  }

  async confirmAndApplyRestore(
    staged: StagedVerifiedBackup,
    onProgress?: (update: RestoreProgressUpdate) => void
  ): Promise<RestoreExecutionResult> {
    const liveDbPath = this.snapshotPort.getLiveDbPath();
    const attachmentsRootDir = this.snapshotPort.getAttachmentsRootDir();
    const safetyId = bytesToHex(await this.crypto.randomBytes(8));
    const safetyDirPath = `${this.safetyRootDir.replace(/\/+$/, '')}/restore_${safetyId}`;
    const safetyDbPath = `${safetyDirPath}/safety_live.db`;
    const safetyAttachmentsDir = `${safetyDirPath}/attachments`;

    const liveExists = await this.fs.exists(liveDbPath);
    let safetyDbSha256Hex: string | undefined;

    onProgress?.({
      phase: 'SAFETY_BACKUP',
      message: 'Creating and verifying local safety backup before swap...',
    });
    await this.fs.ensureDirectory(safetyDirPath);

    if (liveExists) {
      await this.runtimeLifecycle.exportLiveSafetyCopy(safetyDbPath);
      if (!(await this.fs.exists(safetyDbPath))) {
        throw new RestoreError('Failed to create local safety database copy prior to restore.');
      }
      const safetyBytes = await this.io.readBytes(safetyDbPath);
      if (safetyBytes.length === 0) {
        throw new RestoreError('Local pre-restore safety copy is empty.');
      }
      safetyDbSha256Hex = bytesToHex(await this.crypto.sha256(safetyBytes));

      if (
        (await this.fs.exists(attachmentsRootDir)) &&
        this.fs.listFilesRecursive &&
        this.fs.copyDirectoryRecursive
      ) {
        const liveAtts = await this.fs.listFilesRecursive(attachmentsRootDir);
        if (liveAtts.length > 0) {
          await this.fs.copyDirectoryRecursive(attachmentsRootDir, safetyAttachmentsDir);
        }
      }
    }

    await this.restoreStateStore.writeInProgress({
      safetyDbPath,
      liveDbPath,
      targetArchiveName: staged.archiveName,
      safetyDirPath,
      safetyAttachmentsDir,
      attachmentsRootDir,
      safetyDbSha256Hex,
      liveHadDatabase: liveExists,
    });

    let reopenedConn: SQLiteConnection | null = null;
    try {
      onProgress?.({
        phase: 'SWAPPING',
        message: 'Replacing encrypted database & receipt attachments...',
      });
      await this.runtimeLifecycle.closeLiveDatabase();
      await this.snapshotPort.deleteSidecarFilesIfExists(liveDbPath);

      await this.snapshotPort.prepareRestoredDatabaseFile({
        extractedDbPath: staged.extractedDbPath,
        snapshotDbKeyHex: staged.manifest.snapshotDbKeyHex,
        destinationDbPath: liveDbPath,
      });
      await this.snapshotPort.deleteSidecarFilesIfExists(liveDbPath);

      await this.fs.deleteDirectoryIfExists?.(attachmentsRootDir);
      await this.fs.ensureDirectory(attachmentsRootDir);
      const normAttRoot = attachmentsRootDir.replace(/\/+$/, '');
      for (const [relativePath, attBytes] of staged.attachmentFiles.entries()) {
        const cleanRel = assertSafeArchiveEntryPath(relativePath);
        const relInsideAttachments = cleanRel.startsWith('attachments/')
          ? cleanRel.slice('attachments/'.length)
          : cleanRel;
        const destFile = `${normAttRoot}/${relInsideAttachments}`;
        const slash = destFile.lastIndexOf('/');
        if (slash > 0) {
          await this.fs.ensureDirectory(destFile.slice(0, slash));
        }
        await this.io.writeBytes(destFile, attBytes);
      }

      onProgress?.({
        phase: 'MIGRATING',
        message: 'Running forward SQLite schema migrations...',
      });
      reopenedConn = await this.runtimeLifecycle.openRestoredDatabase();
      const tx = new TransactionManager(reopenedConn);
      const finalSchemaVersion = await new MigrationRunner(
        reopenedConn,
        tx,
        APP_MIGRATIONS
      ).runPendingMigrations();

      onProgress?.({
        phase: 'VALIDATING',
        message: 'Running PRAGMA foreign_key_check & sanity read query...',
      });
      const fkViolations = await reopenedConn.getAllAsync<{
        table: string;
        rowid: number;
      }>('PRAGMA foreign_key_check;');
      if (fkViolations.length > 0) {
        throw new RestoreError(
          `Restored database failed PRAGMA foreign_key_check (${fkViolations.length} violation(s)).`
        );
      }

      const ownerCheck = await reopenedConn.getFirstAsync<{ cnt: number }>(
        'SELECT count(*) AS cnt FROM owners;'
      );
      if (ownerCheck === null || typeof ownerCheck.cnt !== 'number') {
        throw new RestoreError('Restored database failed post-restore owner query check.');
      }

      const metaCheck = await new SqliteBackupMetadataCollector(reopenedConn).collectMetadata();
      if (metaCheck.attachments.length !== staged.manifest.attachments.length) {
        throw new RestoreError('Restored database attachment table mismatch.');
      }

      await reopenedConn.closeAsync();
      reopenedConn = null;

      // Delete restore marker & safety copy ONLY after full verification succeeds.
      await this.restoreStateStore.clearOnVerifiedSuccess();
      await cleanupDir(this.fs, safetyDirPath);

      onProgress?.({
        phase: 'RELOADING',
        message: 'Reloading workspace session...',
      });
      await this.runtimeLifecycle.reloadApplicationSession();

      onProgress?.({
        phase: 'COMPLETED',
        message: 'Workspace restored cleanly from Google Drive.',
      });
      Logger.info('DriveRestore', 'Atomic restore completed cleanly.', {
        schemaVersion: finalSchemaVersion,
        owners: ownerCheck.cnt,
      });

      return {
        status: 'RESTORED',
        manifest: staged.manifest,
        finalSchemaVersion,
        restoredOwnerCount: ownerCheck.cnt,
      };
    } catch (err) {
      if (reopenedConn) {
        await reopenedConn.closeAsync().catch(() => undefined);
        reopenedConn = null;
      }

      try {
        await this.restoreStateStore.recoverInterruptedRestoreIfNeeded();
        await this.runtimeLifecycle.reloadApplicationSession();
      } catch (rollbackErr) {
        const combined = redactText(
          rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)
        );
        throw new RestoreError(
          `Restore failed and automatic rollback encountered an error (safety copy preserved): ${combined}`
        );
      }

      await cleanupDir(this.fs, safetyDirPath);
      throw err;
    } finally {
      await staged.cancelAndCleanup().catch(() => undefined);
    }
  }

  async executeRestore(params: {
    driveFileId: string;
    archiveName: string;
    credentialType: 'PASSPHRASE' | 'RECOVERY_KEY';
    credentialSecret: string;
    allowOverwriteNewerLocal?: boolean;
    onProgress?: (update: RestoreProgressUpdate) => void;
  }): Promise<RestoreExecutionResult> {
    const staged = await this.stageAndVerifyBackup(params);
    try {
      if (staged.backupIsOlderThanLocal && !params.allowOverwriteNewerLocal) {
        throw new RestoreError(
          `Local workspace data (${staged.localLatestMutationUtc}) is newer than selected backup (${staged.backupTimestampUtc}). Confirm overwrite before restoring.`
        );
      }
      return await this.confirmAndApplyRestore(staged, params.onProgress);
    } finally {
      await staged.cancelAndCleanup().catch(() => undefined);
    }
  }
}

async function cleanupDir(fsPort: FileSystemPort, dirPath: string): Promise<void> {
  await fsPort.deleteDirectoryIfExists?.(dirPath).catch(() => undefined);
}
