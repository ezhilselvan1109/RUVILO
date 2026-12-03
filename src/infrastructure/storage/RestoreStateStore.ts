import { nowUtcIso } from '@core/domain/BusinessDate';
import { RestoreError } from '@core/errors/AppError';
import type { FileSystemPort } from './FileSystemPort';

export type RestorePhase = 'IN_PROGRESS' | 'ROLLBACK_PENDING';

export interface RestoreMarkerState {
  readonly state: RestorePhase;
  readonly safetyDbPath: string;
  readonly liveDbPath: string;
  readonly targetArchiveName: string;
  readonly startedAtUtc: string;
}

/**
 * Persistent interrupted-restore marker (`ARCH-FIX-001` §G, `OD-008` Option B).
 * Checks on every app startup whether an atomic swap was interrupted and
 * restores the verified local safety backup before opening repositories.
 */
export class RestoreStateStore {
  constructor(
    private readonly fs: FileSystemPort,
    private readonly markerPath: string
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

  async writeInProgress(params: Omit<RestoreMarkerState, 'state' | 'startedAtUtc'>): Promise<RestoreMarkerState> {
    const marker: RestoreMarkerState = {
      ...params,
      state: 'IN_PROGRESS',
      startedAtUtc: nowUtcIso(),
    };
    await this.fs.writeTextAtomic(this.markerPath, JSON.stringify(marker));
    return marker;
  }

  async recoverInterruptedRestoreIfNeeded(): Promise<'CLEAN' | 'ROLLED_BACK'> {
    const marker = await this.readMarker();
    if (!marker) {
      return 'CLEAN';
    }
    const safetyExists = await this.fs.exists(marker.safetyDbPath);
    if (!safetyExists) {
      throw new RestoreError(
        `Interrupted restore detected (${marker.startedAtUtc}), but safety backup is missing at ${marker.safetyDbPath}.`
      );
    }
    // Preserve safetyDbPath during copy; never delete safety copy on partial I/O failure.
    await this.fs.copyFile(marker.safetyDbPath, marker.liveDbPath);
    await this.fs.deleteFileIfExists(this.markerPath);
    return 'ROLLED_BACK';
  }

  async clearOnVerifiedSuccess(): Promise<void> {
    await this.fs.deleteFileIfExists(this.markerPath);
  }
}
