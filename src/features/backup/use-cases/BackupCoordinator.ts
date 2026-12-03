import { nowUtcIso } from '@core/domain/BusinessDate';
import { AppError } from '@core/errors/AppError';
import { redactText } from '@core/logging/Logger';
import { LATEST_SCHEMA_VERSION } from '@database/migrations';
import {
  ChunkedBackupStreamCodec,
  encodeUtf8,
  type EncryptedChunkWriter,
  type PlaintextChunkReader,
  type StreamArchiveHeader,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { GoogleDriveBackupClient, GoogleOAuthPort } from '@infra/google-drive/GoogleDriveClient';
import type { BackupHistoryRepository, BackupTriggerType } from '../repositories/BackupHistoryRepository';

export interface SnapshotExporterPort {
  exportConsistentSnapshotAsync(destinationPath: string): Promise<{
    sizeBytes: number;
    sha256Hex: string;
  }>;
}

export interface BackupRunRequest {
  readonly historyId: string;
  readonly triggerType: BackupTriggerType;
  readonly archiveName: string;
  readonly plaintextArchiveSha256Hex: string;
  readonly passphrase: string;
  readonly recoveryKey?: string;
  readonly stagingArchivePath: string;
  readonly encryptedOutputPath: string;
  readonly reader: PlaintextChunkReader;
  readonly writer: EncryptedChunkWriter;
}

/**
 * Backup Use-Case orchestrator (`ADR-010`, `ADR-011`).
 * Delegates all PBKDF2/AES-GCM work to an injected `NativeCryptoProvider`.
 * While `PendingApprovalCryptoProvider` is wired pending owner dependency approval,
 * execution fails cleanly and logs failure without touching local data or silently
 * falling back to slow pure JavaScript.
 */
export class BackupCoordinator {
  private readonly streamCodec: ChunkedBackupStreamCodec;

  constructor(
    private readonly crypto: NativeCryptoProvider,
    private readonly historyRepo: BackupHistoryRepository,
    private readonly driveOAuth?: GoogleOAuthPort,
    private readonly driveClient?: GoogleDriveBackupClient
  ) {
    this.streamCodec = new ChunkedBackupStreamCodec(crypto);
  }

  getCryptoProviderName(): string {
    return this.crypto.providerName;
  }

  async runEncryptedBackup(request: BackupRunRequest): Promise<{
    header: StreamArchiveHeader;
    driveFileId: string | null;
  }> {
    await this.historyRepo.recordStart({
      id: request.historyId,
      triggerType: request.triggerType,
      archiveName: request.archiveName,
      schemaVersion: LATEST_SCHEMA_VERSION,
      encryptionSchemeVersion: 2,
    });

    try {
      const createdAtUtc = nowUtcIso();
      const header = await this.streamCodec.encryptStream({
        schemaVersion: LATEST_SCHEMA_VERSION,
        createdAtUtc,
        plaintextTotalBytes: request.reader.totalBytes,
        plaintextArchiveSha256Hex: request.plaintextArchiveSha256Hex,
        reader: request.reader,
        writer: request.writer,
        passphraseUtf8: encodeUtf8(request.passphrase),
        recoveryKeyUtf8: request.recoveryKey ? encodeUtf8(request.recoveryKey) : undefined,
      });

      let driveFileId: string | null = null;
      if (this.driveOAuth && this.driveClient) {
        await this.driveOAuth.getValidAccessToken();
        const uploaded = await this.driveClient.uploadResumableArchive({
          archiveName: request.archiveName,
          localEncryptedPath: request.encryptedOutputPath,
          schemaVersion: header.schemaVersion,
          sha256Hex: header.plaintextArchiveSha256Hex,
          createdAtUtc: header.createdAtUtc,
        });
        driveFileId = uploaded.driveFileId;
      }

      await this.historyRepo.markCompleted({
        id: request.historyId,
        status: 'SUCCEEDED',
        driveFileId,
        archiveSizeBytes: request.reader.totalBytes,
        sha256Hex: header.plaintextArchiveSha256Hex,
      });

      return { header, driveFileId };
    } catch (err) {
      const code = err instanceof AppError ? err.code : 'BACKUP_ERROR';
      const summary = redactText(err instanceof Error ? err.message : String(err));
      await this.historyRepo.markCompleted({
        id: request.historyId,
        status: 'FAILED',
        errorCode: code,
        errorSummary: summary.slice(0, 240),
      });
      throw err;
    }
  }
}
