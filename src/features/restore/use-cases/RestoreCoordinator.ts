import { RestoreError } from '@core/errors/AppError';
import { LATEST_SCHEMA_VERSION } from '@database/migrations';
import {
  ChunkedBackupStreamCodec,
  encodeUtf8,
  type EncryptedChunkReader,
  type PlaintextChunkWriter,
  type StreamArchiveHeader,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { RestoreStateStore } from '@infra/storage/RestoreStateStore';

export interface RestoreStreamRequest {
  readonly reader: EncryptedChunkReader;
  readonly writer: PlaintextChunkWriter;
  readonly credentialType: 'PASSPHRASE' | 'RECOVERY_KEY';
  readonly credentialSecret: string;
  readonly liveDbPath: string;
  readonly safetyDbPath: string;
  readonly archiveName: string;
}

/**
 * Coordinates pre-restore safety copies, `restore_state.json` crash recovery,
 * and authenticated streaming decryption before atomic swap (`ADR-011`, `OD-008`).
 */
export class RestoreCoordinator {
  private readonly streamCodec: ChunkedBackupStreamCodec;

  constructor(
    crypto: NativeCryptoProvider,
    private readonly fs: FileSystemPort,
    private readonly restoreStateStore: RestoreStateStore
  ) {
    this.streamCodec = new ChunkedBackupStreamCodec(crypto);
  }

  async recoverInterruptedRestoreOnStartup(): Promise<'CLEAN' | 'ROLLED_BACK'> {
    return this.restoreStateStore.recoverInterruptedRestoreIfNeeded();
  }

  async verifyAndDecryptStream(request: RestoreStreamRequest): Promise<StreamArchiveHeader> {
    const liveExists = await this.fs.exists(request.liveDbPath);
    if (liveExists) {
      await this.fs.copyFile(request.liveDbPath, request.safetyDbPath);
      if (!(await this.fs.exists(request.safetyDbPath))) {
        throw new RestoreError('Failed to verify pre-restore local safety backup.');
      }
    }

    await this.restoreStateStore.writeInProgress({
      safetyDbPath: request.safetyDbPath,
      liveDbPath: request.liveDbPath,
      targetArchiveName: request.archiveName,
    });

    try {
      return await this.streamCodec.decryptStream({
        reader: request.reader,
        writer: request.writer,
        credentialType: request.credentialType,
        credentialUtf8: encodeUtf8(request.credentialSecret),
        maxSupportedSchemaVersion: LATEST_SCHEMA_VERSION,
      });
    } catch (err) {
      // Preserve safety copy; restore marker guarantees startup recovery if interrupted.
      if (liveExists) {
        await this.restoreStateStore.recoverInterruptedRestoreIfNeeded();
      } else {
        await this.restoreStateStore.clearOnVerifiedSuccess();
      }
      throw err;
    }
  }
}
