import { z } from 'zod';

export type DriveAuthState = 'DISCONNECTED' | 'CONNECTED' | 'NEEDS_REAUTH';

export type AutoBackupCadence = 'DAILY' | 'WEEKLY';

export type AutoBackupOutcome =
  | 'IDLE'
  | 'SUCCEEDED'
  | 'SKIPPED_NO_CHANGES'
  | 'DEFERRED_WIFI_ONLY'
  | 'DEFERRED_OFFLINE'
  | 'DEFERRED_OS'
  | 'NEEDS_REAUTH'
  | 'NEEDS_CREDENTIALS'
  | 'FAILED';

export interface BackupPreferences {
  readonly autoBackupEnabled: boolean;
  readonly cadence: AutoBackupCadence;
  readonly wifiOnly: boolean;
  readonly lastSucceededBackupAtUtc: string | null;
  readonly lastSucceededMutationCursorUtc: string | null;
  readonly lastAutoAttemptAtUtc: string | null;
  readonly lastAutoOutcome: AutoBackupOutcome;
  readonly lastAutoMessage: string | null;
}

export const DEFAULT_BACKUP_PREFERENCES: BackupPreferences = {
  autoBackupEnabled: false,
  cadence: 'DAILY',
  wifiOnly: true,
  lastSucceededBackupAtUtc: null,
  lastSucceededMutationCursorUtc: null,
  lastAutoAttemptAtUtc: null,
  lastAutoOutcome: 'IDLE',
  lastAutoMessage: null,
};

export const backupPreferencesSchema = z.object({
  autoBackupEnabled: z.boolean().default(false),
  cadence: z.enum(['DAILY', 'WEEKLY']).default('DAILY'),
  wifiOnly: z.boolean().default(true),
  lastSucceededBackupAtUtc: z.string().nullable().default(null),
  lastSucceededMutationCursorUtc: z.string().nullable().default(null),
  lastAutoAttemptAtUtc: z.string().nullable().default(null),
  lastAutoOutcome: z
    .enum([
      'IDLE',
      'SUCCEEDED',
      'SKIPPED_NO_CHANGES',
      'DEFERRED_WIFI_ONLY',
      'DEFERRED_OFFLINE',
      'DEFERRED_OS',
      'NEEDS_REAUTH',
      'NEEDS_CREDENTIALS',
      'FAILED',
    ])
    .default('IDLE'),
  lastAutoMessage: z.string().nullable().default(null),
});

export interface NetworkStateSnapshot {
  readonly isConnected: boolean;
  readonly isWifi: boolean;
}

export type AutoBackupEligibilityResult =
  | { readonly action: 'RUN' }
  | {
      readonly action: 'SKIP' | 'DEFER';
      readonly outcome: AutoBackupOutcome;
      readonly message: string;
    };

export function getCadenceIntervalMs(cadence: AutoBackupCadence): number {
  return cadence === 'WEEKLY' ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
}

export function getCadenceMinimumIntervalMinutes(cadence: AutoBackupCadence): number {
  return cadence === 'WEEKLY' ? 7 * 24 * 60 : 24 * 60;
}

export function evaluateAutomaticBackupEligibility(params: {
  prefs: BackupPreferences;
  driveStatus: DriveAuthState;
  credentialsConfigured: boolean;
  network: NetworkStateSnapshot;
  currentLocalMutationUtc: string | null;
  hasAnyLocalData: boolean;
}): AutoBackupEligibilityResult {
  if (!params.prefs.autoBackupEnabled) {
    return {
      action: 'SKIP',
      outcome: 'IDLE',
      message: 'Automatic backup is turned off.',
    };
  }

  if (params.driveStatus === 'DISCONNECTED') {
    return {
      action: 'DEFER',
      outcome: 'DEFERRED_OS',
      message: 'Automatic backup paused: Google Drive is not connected.',
    };
  }

  if (params.driveStatus === 'NEEDS_REAUTH') {
    return {
      action: 'DEFER',
      outcome: 'NEEDS_REAUTH',
      message: 'Automatic backup paused: reconnect Google Drive authorization.',
    };
  }

  if (!params.credentialsConfigured) {
    return {
      action: 'DEFER',
      outcome: 'NEEDS_CREDENTIALS',
      message: 'Automatic backup paused: set up recovery passphrase first.',
    };
  }

  if (!params.network.isConnected) {
    return {
      action: 'DEFER',
      outcome: 'DEFERRED_OFFLINE',
      message: 'Waiting for internet connection before uploading automatic backup.',
    };
  }

  if (params.prefs.wifiOnly && !params.network.isWifi) {
    return {
      action: 'DEFER',
      outcome: 'DEFERRED_WIFI_ONLY',
      message: 'Waiting for Wi-Fi connection (Wi-Fi only backup setting enabled).',
    };
  }

  if (!params.hasAnyLocalData) {
    return {
      action: 'SKIP',
      outcome: 'SKIPPED_NO_CHANGES',
      message: 'No workspace records to back up yet.',
    };
  }

  if (
    params.prefs.lastSucceededBackupAtUtc &&
    params.prefs.lastSucceededMutationCursorUtc &&
    params.currentLocalMutationUtc === params.prefs.lastSucceededMutationCursorUtc
  ) {
    return {
      action: 'SKIP',
      outcome: 'SKIPPED_NO_CHANGES',
      message: 'No new local changes since the last successful backup.',
    };
  }

  return { action: 'RUN' };
}

export function isForegroundCatchUpDue(
  prefs: BackupPreferences,
  nowMs: number,
  currentLocalMutationUtc: string | null
): boolean {
  if (!prefs.autoBackupEnabled) {
    return false;
  }
  if (!prefs.lastSucceededBackupAtUtc) {
    return Boolean(currentLocalMutationUtc);
  }
  if (
    prefs.lastSucceededMutationCursorUtc &&
    currentLocalMutationUtc === prefs.lastSucceededMutationCursorUtc
  ) {
    return false;
  }
  const lastMs = Date.parse(prefs.lastSucceededBackupAtUtc);
  if (!Number.isFinite(lastMs)) {
    return true;
  }
  return nowMs - lastMs >= getCadenceIntervalMs(prefs.cadence);
}
