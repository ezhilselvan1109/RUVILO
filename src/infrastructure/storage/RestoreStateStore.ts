import { nowUtcIso } from '@core/domain/BusinessDate';
import { RestoreError } from '@core/errors/AppError';
import { bytesToHex } from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from './FileSystemPort';

export type RestorePhase = 'IN_PROGRESS' | 'ROLLBACK_PENDING';

export interface RestoreMarkerState {
  readonly state: RestorePhase;
  readonly safetyDbPath: string;
  readonly liveDbPath: string;
  readonly targetArchiveName: string;
  readonly startedAtUtc: string;
  readonly safetyDirPath?: string;
  readonly safetyAttachmentsDir?: string;
  readonly attachmentsRootDir?: string;
  readonly safetyDbSha256Hex?: string;
  readonly liveHadDatabase?: boolean;
}

/**
 * Persistent interrupted-restore marker (`ARCH-FIX-001` §G, `OD-008` Option B).
 * Checks on every app startup whether an atomic swap was interrupted and
 * restores the verified local safety backup (SQLite + attachments) before opening repositories.
 */
export class RestoreStateStore {
  constructor(
    private readonly fs: FileSystemPort,
    private readonly markerPath: string,
    private readonly crypto?: NativeCryptoProvider
  ) {}

  async readMarker(): Promise<RestoreMarkerState | null> {
    if (!(await this.fs.exists(this.markerPath))) {
      return null;
    }
    const raw = await this.fs.readText(this.markerPath);
    const parsed = JSON.parse(raw) as RestoreMarkerState;
    if (!parsed.safetyDbPath || !parsed.liveDbPath || !parsed.state) {
      throw new RestoreError('Corrupted restore_state.json crash-recovery marker.');
    }
    return parsed;
  }

  async writeInProgress(
    params: Omit<RestoreMarkerState, 'state' | 'startedAtUtc'>
  ): Promise<RestoreMarkerState> {
    const marker: RestoreMarkerState = {
      ...params,
      state: 'IN_PROGRESS',
      startedAtUtc: nowUtcIso(),
    };
    await this.fs.writeTextAtomic(this.markerPath, JSON.stringify(marker));
    return marker;
  }

  async markRollbackPending(marker: RestoreMarkerState): Promise<void> {
    const updated: RestoreMarkerState = {
      ...marker,
      state: 'ROLLBACK_PENDING',
    };
    await this.fs.writeTextAtomic(this.markerPath, JSON.stringify(updated));
  }

  async recoverInterruptedRestoreIfNeeded(): Promise<'CLEAN' | 'ROLLED_BACK'> {
    const marker = await this.readMarker();
    if (!marker) {
      return 'CLEAN';
    }

    if (marker.liveHadDatabase === false) {
      await this.fs.deleteFileIfExists(marker.liveDbPath);
      await this.deleteDbSidecars(marker.liveDbPath);
      if (marker.attachmentsRootDir) {
        await this.fs.deleteDirectoryIfExists?.(marker.attachmentsRootDir).catch(() => undefined);
      }
      await this.fs.deleteFileIfExists(this.markerPath);
      return 'ROLLED_BACK';
    }

    const safetyExists = await this.fs.exists(marker.safetyDbPath);
    if (!safetyExists) {
      throw new RestoreError(
        `Interrupted restore detected (${marker.startedAtUtc}), but safety backup is missing at ${marker.safetyDbPath}.`
      );
    }

    if (marker.safetyDbSha256Hex && this.crypto && this.fs.readBytes) {
      const safetyBytes = await this.fs.readBytes(marker.safetyDbPath);
      const actualSha = bytesToHex(await this.crypto.sha256(safetyBytes));
      if (actualSha !== marker.safetyDbSha256Hex.toLowerCase()) {
        throw new RestoreError(
          'Local pre-restore safety backup failed integrity verification. Automatic rollback halted to avoid silent corruption.'
        );
      }
    }

    // Preserve safety copy intact during rollback; mark ROLLBACK_PENDING before mutating live files.
    await this.markRollbackPending(marker).catch(() => undefined);

    await this.deleteDbSidecars(marker.liveDbPath);
    await this.fs.copyFile(marker.safetyDbPath, marker.liveDbPath);
    await this.deleteDbSidecars(marker.liveDbPath);

    if (marker.attachmentsRootDir) {
      await this.fs.deleteDirectoryIfExists?.(marker.attachmentsRootDir);
      if (
        marker.safetyAttachmentsDir &&
        this.fs.copyDirectoryRecursive &&
        this.fs.listFilesRecursive
      ) {
        const savedAtts = await this.fs.listFilesRecursive(marker.safetyAttachmentsDir);
        if (savedAtts.length > 0) {
          await this.fs.copyDirectoryRecursive(
            marker.safetyAttachmentsDir,
            marker.attachmentsRootDir
          );
        }
      }
    }

    await this.fs.deleteFileIfExists(this.markerPath);
    return 'ROLLED_BACK';
  }

  async clearOnVerifiedSuccess(): Promise<void> {
    await this.fs.deleteFileIfExists(this.markerPath);
  }

  private async deleteDbSidecars(dbPath: string): Promise<void> {
    await this.fs.deleteFileIfExists(`${dbPath}-wal`).catch(() => undefined);
    await this.fs.deleteFileIfExists(`${dbPath}-shm`).catch(() => undefined);
    await this.fs.deleteFileIfExists(`${dbPath}-journal`).catch(() => undefined);
  }
}
