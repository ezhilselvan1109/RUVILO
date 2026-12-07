import { BackupError } from '@core/errors/AppError';
import { Logger, redactText } from '@core/logging/Logger';
import { LATEST_SCHEMA_VERSION } from '@database/migrations';
import { bytesToHex, ChunkedBackupStreamCodec, encodeUtf8, type EncryptedChunkReader, type EncryptedChunkWriter, type PlaintextChunkReader, type PlaintextChunkWriter, type StreamArchiveHeader } from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { GoogleDriveBackupClient, GoogleOAuthPort } from '@infra/google-drive/GoogleDriveClient';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import type { AttachmentStoragePort } from '@shared/services/AttachmentStoragePort';
import {
  BACKUP_SNAPSHOT_FILENAME,
  BACKUP_MANIFEST_FORMAT_VERSION,
  formatBackupArchiveFileName,
  type BackupManifest,
} from '../domain/backupManifestPolicy';
import type { BackupHistoryRepository, BackupTriggerType } from '../repositories/BackupHistoryRepository';
import type { BackupSnapshotPort } from '../services/BackupSnapshotPort';
import { SqliteBackupMetadataCollector } from '../services/SqliteBackupMetadataCollector';
import { ZipArchiveService } from '../services/ZipArchiveService';

export interface BackupPipelineIoAdapter {
  readBytes(filePath: string): Promise<Uint8Array>;
  writeBytes(filePath: string, bytes: Uint8Array): Promise<void>;
  getFileSize(filePath: string): Promise<number>;
  createPlaintextReader(filePath: string, totalBytes: number): PlaintextChunkReader;
  createEncryptedWriter(filePath: string): EncryptedChunkWriter & { close?: () => void };
  createEncryptedReader(filePath: string): EncryptedChunkReader & { close?: () => void };
}

export interface BackupPipelineProgress {
  readonly phase:
    | 'PREPARING'
    | 'SNAPSHOTTING'
    | 'PACKAGING'
    | 'ENCRYPTING'
    | 'VERIFYING'
    | 'UPLOADING'
    | 'COMPLETED';
  readonly message: string;
}

export interface RunBackupPipelineResult {
  readonly historyId: string;
  readonly archiveName: string;
  readonly driveFileId: string;
  readonly encryptedArchiveSizeBytes: number;
  readonly plaintextZipSha256Hex: string;
  readonly manifest: BackupManifest;
  readonly header: StreamArchiveHeader;
}

/**
 * Orchestrates `F12-T05` end-to-end encrypted Google Drive snapshot backups (`ADR-010`, `ADR-011`):
 * 1. WAL-safe SQLCipher snapshot (`VACUUM INTO` + `PRAGMA rekey`)
 * 2. Referenced attachment collection + SHA-256 verification
 * 3. `manifest.json` + Deflate `ZIP` packaging (`ZipArchiveService`)
 * 4. `RVBAK2` streaming encryption (`600k` PBKDF2 + AES-256-GCM)
 * 5. Post-encryption readability & AEAD integrity check
 * 6. Authenticated Drive `appDataFolder` resumable upload
 * 7. `backup_history` commit only AFTER upload confirmation + strict `finally` staging wipe.
 */
export class RunBackupPipeline {
  private readonly codec: ChunkedBackupStreamCodec;
  private readonly zipService: ZipArchiveService;

  constructor(
    private readonly crypto: NativeCryptoProvider,
    private readonly fs: FileSystemPort,
    private readonly io: BackupPipelineIoAdapter,
    private readonly snapshotPort: BackupSnapshotPort,
    private readonly metadataCollector: SqliteBackupMetadataCollector,
    private readonly attachmentStorage: AttachmentStoragePort,
    private readonly historyRepo: BackupHistoryRepository,
    private readonly driveOAuth: GoogleOAuthPort,
    private readonly driveClient: GoogleDriveBackupClient,
    private readonly stagingRootDir: string,
    private readonly appVersion = '0.1.0',
    private readonly generateId: () => Promise<string> = async () => bytesToHex(await crypto.randomBytes(16)),
    private readonly nowUtc: () => string = () => new Date().toISOString()
  ) {
    this.codec = new ChunkedBackupStreamCodec(crypto);
    this.zipService = new ZipArchiveService(crypto);
  }

  async execute(params: {
    triggerType: BackupTriggerType;
    passphrase: string;
    recoveryKey?: string;
    onProgress?: (progress: BackupPipelineProgress) => void;
    cancelSignal?: { readonly cancelled: boolean };
  }): Promise<RunBackupPipelineResult> {
    if (!params.passphrase || params.passphrase.trim().length === 0) {
      throw new BackupError('Recovery passphrase must be configured before running a backup.');
    }

    const createdAtUtc = this.nowUtc();
    const historyId = await this.generateId();
    const archiveName = formatBackupArchiveFileName(createdAtUtc);

    const runDir = `${this.stagingRootDir.replace(/\/+$/, '')}/run_${historyId}`;
    const snapshotDbPath = `${runDir}/${BACKUP_SNAPSHOT_FILENAME}`;
    const zipBundlePath = `${runDir}/staging_bundle.zip`;
    const encryptedArchivePath = `${runDir}/${archiveName}`;

    await this.historyRepo.recordStart({
      id: historyId,
      triggerType: params.triggerType,
      archiveName,
      schemaVersion: LATEST_SCHEMA_VERSION,
      encryptionSchemeVersion: 2,
    });

    try {
      this.assertNotCancelled(params.cancelSignal);
      params.onProgress?.({ phase: 'PREPARING', message: 'Preparing encrypted staging workspace...' });
      await this.fs.ensureDirectory(runDir);

      // Verify Google Drive auth upfront before heavy crypto/IO when possible.
      await this.driveOAuth.getValidAccessToken();
      this.assertNotCancelled(params.cancelSignal);

      params.onProgress?.({ phase: 'SNAPSHOTTING', message: 'Creating consistent WAL database snapshot...' });
      const exported = await this.snapshotPort.exportConsistentPortableSnapshot(snapshotDbPath);
      const snapshotBytes = await this.io.readBytes(exported.snapshotFilePath);
      this.assertNotCancelled(params.cancelSignal);

      params.onProgress?.({ phase: 'PACKAGING', message: 'Verifying receipt attachments & manifest...' });
      const metadata = await this.metadataCollector.collectMetadata();
      const verifiedAttachments: Array<{ zipEntryPath: string; bytes: Uint8Array }> = [];

      for (const att of metadata.attachments) {
        const integrity = await this.attachmentStorage.verifyAttachment({
          relativePath: att.relativePath,
          fileSizeBytes: att.fileSizeBytes,
          sha256Hex: att.sha256Hex,
        });
        if (integrity.status !== 'VERIFIED') {
          throw new BackupError(
            `Attachment integrity verification failed (${att.relativePath}: ${integrity.status}).`
          );
        }
        const absPath = this.attachmentStorage.resolveAbsolutePath(att.relativePath);
        const attBytes = await this.io.readBytes(absPath);
        verifiedAttachments.push({ zipEntryPath: att.zipEntryPath, bytes: attBytes });
      }
      this.assertNotCancelled(params.cancelSignal);

      const manifest: BackupManifest = {
        formatVersion: BACKUP_MANIFEST_FORMAT_VERSION,
        appVersion: this.appVersion,
        schemaVersion: LATEST_SCHEMA_VERSION,
        encryptionSchemeVersion: 2,
        createdAtUtc,
        lastLocalMutationUtc: metadata.lastLocalMutationUtc,
        snapshotDbFileName: BACKUP_SNAPSHOT_FILENAME,
        snapshotDbSha256Hex: exported.sha256Hex,
        snapshotDbSizeBytes: exported.sizeBytes,
        snapshotDbKeyHex: exported.snapshotDbKeyHex,
        recordCounts: metadata.recordCounts,
        attachments: metadata.attachments,
      };

      const zipBundle = await this.zipService.createBackupZipBundle({
        manifest,
        snapshotDbBytes: snapshotBytes,
        attachments: verifiedAttachments,
      });
      await this.io.writeBytes(zipBundlePath, zipBundle.zipBytes);
      // Immediately clear standalone snapshot DB copy once folded into ZIP.
      await this.fs.deleteFileIfExists(exported.snapshotFilePath).catch(() => undefined);
      this.assertNotCancelled(params.cancelSignal);

      params.onProgress?.({
        phase: 'ENCRYPTING',
        message: 'Encrypting archive with AES-256-GCM & 600k PBKDF2...',
      });
      const reader = this.io.createPlaintextReader(zipBundlePath, zipBundle.zipBytes.length);
      const writer = this.io.createEncryptedWriter(encryptedArchivePath);
      let header: StreamArchiveHeader;
      try {
        header = await this.codec.encryptStream({
          schemaVersion: LATEST_SCHEMA_VERSION,
          createdAtUtc,
          plaintextTotalBytes: zipBundle.zipBytes.length,
          plaintextArchiveSha256Hex: zipBundle.sha256Hex,
          reader,
          writer,
          passphraseUtf8: encodeUtf8(params.passphrase),
          recoveryKeyUtf8: params.recoveryKey ? encodeUtf8(params.recoveryKey) : undefined,
        });
      } finally {
        writer.close?.();
      }
      await this.fs.deleteFileIfExists(zipBundlePath).catch(() => undefined);
      this.assertNotCancelled(params.cancelSignal);

      params.onProgress?.({ phase: 'VERIFYING', message: 'Verifying encrypted archive integrity...' });
      await this.verifyEncryptedArchive(encryptedArchivePath, params.passphrase, zipBundle.sha256Hex);
      this.assertNotCancelled(params.cancelSignal);

      const encryptedArchiveSizeBytes = await this.io.getFileSize(encryptedArchivePath);
      params.onProgress?.({ phase: 'UPLOADING', message: 'Uploading encrypted archive to Google Drive...' });
      const uploaded = await this.driveClient.uploadResumableArchive({
        archiveName,
        localEncryptedPath: encryptedArchivePath,
        schemaVersion: header.schemaVersion,
        encryptionSchemeVersion: 2,
        sha256Hex: header.plaintextArchiveSha256Hex,
        createdAtUtc: header.createdAtUtc,
        lastLocalMutationUtc: manifest.lastLocalMutationUtc,
      });

      if (!uploaded.driveFileId) {
        throw new BackupError('Google Drive upload completed without returning a valid file ID.');
      }

      await this.historyRepo.markCompleted({
        id: historyId,
        status: 'SUCCEEDED',
        driveFileId: uploaded.driveFileId,
        archiveSizeBytes: encryptedArchiveSizeBytes,
        sha256Hex: header.plaintextArchiveSha256Hex,
      });

      params.onProgress?.({ phase: 'COMPLETED', message: 'Encrypted backup saved to Google Drive.' });
      Logger.info('BackupPipeline', 'Encrypted Drive backup completed.', {
        historyId,
        schemaVersion: header.schemaVersion,
        archiveSizeBytes: encryptedArchiveSizeBytes,
      });

      return {
        historyId,
        archiveName,
        driveFileId: uploaded.driveFileId,
        encryptedArchiveSizeBytes,
        plaintextZipSha256Hex: header.plaintextArchiveSha256Hex,
        manifest,
        header,
      };
    } catch (err) {
      const isCancelled = err instanceof BackupCancelledError;
      const status = isCancelled ? 'CANCELLED' : 'FAILED';
      const code = err instanceof BackupError ? err.code : 'BACKUP_ERROR';
      const summary = redactText(err instanceof Error ? err.message : String(err)).slice(0, 240);

      await this.historyRepo.markCompleted({
        id: historyId,
        status,
        errorCode: code,
        errorSummary: summary,
      });
      throw err;
    } finally {
      await this.cleanupStagingFiles([snapshotDbPath, zipBundlePath, encryptedArchivePath], runDir);
    }
  }

  private async verifyEncryptedArchive(
    encryptedArchivePath: string,
    passphrase: string,
    expectedZipSha256Hex: string
  ): Promise<void> {
    const reader = this.io.createEncryptedReader(encryptedArchivePath);
    const decryptedChunks: Uint8Array[] = [];
    const sinkWriter: PlaintextChunkWriter = {
      async writeChunk(chunk) {
        decryptedChunks.push(new Uint8Array(chunk));
      },
    };
    try {
      await this.codec.decryptStream({
        reader,
        writer: sinkWriter,
        credentialType: 'PASSPHRASE',
        credentialUtf8: encodeUtf8(passphrase),
        maxSupportedSchemaVersion: LATEST_SCHEMA_VERSION,
      });
    } finally {
      reader.close?.();
    }

    const totalLen = decryptedChunks.reduce((sum, c) => sum + c.length, 0);
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const c of decryptedChunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    const verifiedDigest = bytesToHex(await this.crypto.sha256(merged));
    if (verifiedDigest !== expectedZipSha256Hex.toLowerCase()) {
      throw new BackupError('Post-encryption archive verification SHA-256 mismatch.');
    }
  }

  private assertNotCancelled(signal?: { readonly cancelled: boolean }): void {
    if (signal?.cancelled) {
      throw new BackupCancelledError('Backup cancelled by user.');
    }
  }

  private async cleanupStagingFiles(paths: readonly string[], runDir: string): Promise<void> {
    for (const p of paths) {
      await this.snapshotPort.deleteSidecarFilesIfExists(p).catch(() => undefined);
      await this.fs.deleteFileIfExists(p).catch(() => undefined);
    }
    await this.fs.deleteDirectoryIfExists?.(runDir).catch(() => undefined);
  }
}

export class BackupCancelledError extends BackupError {
  constructor(message: string) {
    super(message);
  }
}
