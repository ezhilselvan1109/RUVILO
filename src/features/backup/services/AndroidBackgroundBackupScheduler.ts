import * as BackgroundTask from 'expo-background-task';
import * as Network from 'expo-network';
import * as TaskManager from 'expo-task-manager';
import { Logger } from '@core/logging/Logger';
import {
  getCadenceMinimumIntervalMinutes,
  type AutoBackupCadence,
  type NetworkStateSnapshot,
} from '../domain/backupSchedulePolicy';

export const RUVILO_AUTO_BACKUP_TASK_NAME = 'RUVILO_AUTO_BACKUP_TASK';

export type BackgroundSchedulerAvailability = 'AVAILABLE' | 'RESTRICTED';

export interface BackgroundSchedulerPort {
  getAvailability(): Promise<BackgroundSchedulerAvailability>;
  isRegistered(): Promise<boolean>;
  schedulePeriodic(cadence: AutoBackupCadence): Promise<void>;
  cancel(): Promise<void>;
}

export interface NetworkConnectivityPort {
  getNetworkState(): Promise<NetworkStateSnapshot>;
}

export type RegisteredAutoBackupExecutor = () => Promise<'SUCCEEDED' | 'DEFERRED' | 'FAILED'>;

let backgroundExecutorRef: RegisteredAutoBackupExecutor | null = null;

export function setRegisteredAutoBackupExecutor(executor: RegisteredAutoBackupExecutor | null): void {
  backgroundExecutorRef = executor;
}

// Register top-level headless WorkManager task once when module is loaded in Expo runtime.
try {
  if (typeof TaskManager.isTaskDefined === 'function' && !TaskManager.isTaskDefined(RUVILO_AUTO_BACKUP_TASK_NAME)) {
    TaskManager.defineTask(RUVILO_AUTO_BACKUP_TASK_NAME, async () => {
      if (!backgroundExecutorRef) {
        Logger.warn('AutoBackupTask', 'Background wake-up occurred before AppContainer initialized.');
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
      try {
        const outcome = await backgroundExecutorRef();
        return outcome === 'FAILED'
          ? BackgroundTask.BackgroundTaskResult.Failed
          : BackgroundTask.BackgroundTaskResult.Success;
      } catch (err) {
        Logger.error('AutoBackupTask', 'WorkManager backup task failed.', err);
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
    });
  }
} catch {
  // Ignore when executed in mocked/non-native environments.
}

/**
 * Android Jetpack WorkManager adapter via `expo-background-task` + `expo-task-manager`.
 * Strictly best-effort: never guarantees exact clock timing (`FR-BACKUP-003`, `BRR-003`).
 */
export class ExpoWorkManagerBackupScheduler implements BackgroundSchedulerPort {
  async getAvailability(): Promise<BackgroundSchedulerAvailability> {
    const status = await BackgroundTask.getStatusAsync();
    return status === BackgroundTask.BackgroundTaskStatus.Available
      ? 'AVAILABLE'
      : 'RESTRICTED';
  }

  async isRegistered(): Promise<boolean> {
    return TaskManager.isTaskRegisteredAsync(RUVILO_AUTO_BACKUP_TASK_NAME);
  }

  async schedulePeriodic(cadence: AutoBackupCadence): Promise<void> {
    const minimumInterval = getCadenceMinimumIntervalMinutes(cadence);
    await BackgroundTask.registerTaskAsync(RUVILO_AUTO_BACKUP_TASK_NAME, {
      minimumInterval,
    });
    Logger.info('AutoBackupScheduler', 'Registered Android WorkManager periodic backup.', {
      cadence,
      minimumIntervalMinutes: minimumInterval,
    });
  }

  async cancel(): Promise<void> {
    const registered = await this.isRegistered().catch(() => false);
    if (registered) {
      await BackgroundTask.unregisterTaskAsync(RUVILO_AUTO_BACKUP_TASK_NAME);
      Logger.info('AutoBackupScheduler', 'Unregistered Android WorkManager periodic backup.');
    }
  }
}

export class ExpoNetworkConnectivityAdapter implements NetworkConnectivityPort {
  async getNetworkState(): Promise<NetworkStateSnapshot> {
    try {
      const state = await Network.getNetworkStateAsync();
      const connected = Boolean(state.isConnected) && state.isInternetReachable !== false;
      const isWifi = state.type === Network.NetworkStateType.WIFI || state.type === Network.NetworkStateType.ETHERNET;
      return {
        isConnected: connected,
        isWifi,
      };
    } catch {
      return { isConnected: false, isWifi: false };
    }
  }
}
