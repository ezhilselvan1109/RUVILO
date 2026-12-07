import { BackupError } from '@core/errors/AppError';
import { redactText } from '@core/logging/Logger';
import type { DriveConnectionStatus, GoogleOAuthSessionPort } from '@infra/google-drive/GoogleDriveClient';
import {
  evaluateAutomaticBackupEligibility,
  isForegroundCatchUpDue,
  type AutoBackupCadence,
  type BackupPreferences,
  type NetworkStateSnapshot,
} from '../domain/backupSchedulePolicy';
import type { BackupHistoryRecord, BackupHistoryRepository } from '../repositories/BackupHistoryRepository';
export type { BackupHistoryRecord, BackupRunStatus, BackupTriggerType } from '../repositories/BackupHistoryRepository';
import { BackupPreferencesRepository } from '../repositories/BackupPreferencesRepository';
import type {
  BackgroundSchedulerAvailability,
  BackgroundSchedulerPort,
  NetworkConnectivityPort,
} from '../services/AndroidBackgroundBackupScheduler';
import { BackupCredentialVaultService, type RecoveryVaultStatus } from '../services/BackupCredentialVaultService';
import { SqliteBackupMetadataCollector } from '../services/SqliteBackupMetadataCollector';
import { RunBackupPipeline, type BackupPipelineProgress, type RunBackupPipelineResult } from './RunBackupPipeline';

export interface BackupStatusOverview {
  readonly driveStatus: DriveConnectionStatus;
  readonly clientIdConfigured: boolean;
  readonly needsReauthReason: string | null;
  readonly vault: RecoveryVaultStatus;
  readonly preferences: BackupPreferences;
  readonly schedulerAvailability: BackgroundSchedulerAvailability;
  readonly schedulerRegistered: boolean;
  readonly network: NetworkStateSnapshot;
  readonly lastSucceededRun: BackupHistoryRecord | null;
  readonly latestRun: BackupHistoryRecord | null;
  readonly foregroundCatchUpRecommended: boolean;
}

export class ConfigureRecoveryCredentialsUseCase {
  constructor(private readonly vault: BackupCredentialVaultService) {}

  async getStatus(): Promise<RecoveryVaultStatus> {
    return this.vault.getStatus();
  }

  async configureInitial(params: {
    passphrase: string;
    enableRecoveryKey: boolean;
  }): Promise<RecoveryVaultStatus & { generatedRecoveryKeyDisplay: string | null }> {
    return this.vault.configureCredentials(params);
  }

  async rotateCredentials(params: {
    currentPassphrase: string;
    newPassphrase: string;
    recoveryKeyAction: 'KEEP_EXISTING' | 'GENERATE_NEW' | 'REMOVE';
  }): Promise<RecoveryVaultStatus & { generatedRecoveryKeyDisplay: string | null }> {
    return this.vault.rotateCredentials(params);
  }

  async revealRecoveryKeyWithPassphrase(passphrase: string): Promise<string | null> {
    return this.vault.revealCurrentRecoveryKeyDisplay(passphrase);
  }
}

export class RunManualBackupUseCase {
  constructor(
    private readonly vault: BackupCredentialVaultService,
    private readonly oauth: Pick<GoogleOAuthSessionPort, 'getConnectionStatus'>,
    private readonly network: NetworkConnectivityPort,
    private readonly prefsRepo: BackupPreferencesRepository,
    private readonly pipeline: RunBackupPipeline,
    private readonly nowUtc: () => string = () => new Date().toISOString()
  ) {}

  async execute(params?: {
    onProgress?: (progress: BackupPipelineProgress) => void;
    cancelSignal?: { readonly cancelled: boolean };
  }): Promise<RunBackupPipelineResult> {
    const driveStatus = await this.oauth.getConnectionStatus();
    if (driveStatus === 'DISCONNECTED') {
      throw new BackupError('Connect a Google account before running a manual backup.');
    }
    if (driveStatus === 'NEEDS_REAUTH') {
      throw new BackupError('Google Drive authorization expired or was revoked. Reconnect Google Drive.');
    }

    const net = await this.network.getNetworkState();
    if (!net.isConnected) {
      throw new BackupError(
        'Device is offline. Local business records remain saved safely on this device; retry backup when connected.'
      );
    }

    const secrets = await this.vault.getBackupExecutionSecrets();
    if (!secrets) {
      throw new BackupError(
        'Set up your Recovery Passphrase before creating encrypted Google Drive backups.'
      );
    }

    const result = await this.pipeline.execute({
      triggerType: 'MANUAL',
      passphrase: secrets.passphrase,
      recoveryKey: secrets.recoveryKey,
      onProgress: params?.onProgress,
      cancelSignal: params?.cancelSignal,
    });

    await this.prefsRepo.patch({
      lastSucceededBackupAtUtc: this.nowUtc(),
      lastSucceededMutationCursorUtc: result.manifest.lastLocalMutationUtc,
      lastAutoOutcome: 'SUCCEEDED',
      lastAutoMessage: 'Manual encrypted backup uploaded cleanly.',
    });

    return result;
  }
}

export class BackupPreferencesAndHistoryUseCase {
  constructor(
    private readonly prefsRepo: BackupPreferencesRepository,
    private readonly historyRepo: BackupHistoryRepository,
    private readonly vault: BackupCredentialVaultService,
    private readonly oauth: Pick<
      GoogleOAuthSessionPort,
      'getConnectionDetails' | 'getConnectionStatus'
    >,
    private readonly scheduler: BackgroundSchedulerPort,
    private readonly network: NetworkConnectivityPort,
    private readonly metadataCollector: SqliteBackupMetadataCollector,
    private readonly pipeline: RunBackupPipeline,
    private readonly manualBackup: RunManualBackupUseCase,
    private readonly nowMs: () => number = () => Date.now()
  ) {}

  async getStatusOverview(): Promise<BackupStatusOverview> {
    const [oauthDetails, vault, preferences, schedulerAvailability, schedulerRegistered, network, recent, lastSucceeded, metadata] =
      await Promise.all([
        this.oauth.getConnectionDetails(),
        this.vault.getStatus(),
        this.prefsRepo.load(),
        this.scheduler.getAvailability(),
        this.scheduler.isRegistered(),
        this.network.getNetworkState(),
        this.historyRepo.listRecent(1),
        this.historyRepo.getLastSucceeded(),
        this.metadataCollector.collectMetadata(),
      ]);

    return {
      driveStatus: oauthDetails.status,
      clientIdConfigured: oauthDetails.clientIdConfigured,
      needsReauthReason: oauthDetails.needsReauthReason,
      vault,
      preferences,
      schedulerAvailability,
      schedulerRegistered,
      network,
      lastSucceededRun: lastSucceeded,
      latestRun: recent[0] ?? null,
      foregroundCatchUpRecommended: isForegroundCatchUpDue(
        preferences,
        this.nowMs(),
        metadata.lastLocalMutationUtc
      ),
    };
  }

  async listHistory(limit = 25): Promise<BackupHistoryRecord[]> {
    return this.historyRepo.listRecent(limit);
  }

  async updateScheduleSettings(params: {
    autoBackupEnabled: boolean;
    cadence: AutoBackupCadence;
    wifiOnly: boolean;
  }): Promise<BackupPreferences> {
    if (params.autoBackupEnabled) {
      const vaultStatus = await this.vault.getStatus();
      if (!vaultStatus.configured) {
        throw new BackupError(
          'Set up your Recovery Passphrase before enabling automatic backups.'
        );
      }
      const availability = await this.scheduler.getAvailability();
      if (availability === 'RESTRICTED') {
        await this.scheduler.cancel().catch(() => undefined);
        return this.prefsRepo.patch({
          autoBackupEnabled: false,
          cadence: params.cadence,
          wifiOnly: params.wifiOnly,
          lastAutoOutcome: 'DEFERRED_OS',
          lastAutoMessage:
            'Android background execution is restricted on this device. Use manual backup or foreground catch-up.',
        });
      }
      await this.scheduler.schedulePeriodic(params.cadence);
      return this.prefsRepo.patch({
        autoBackupEnabled: true,
        cadence: params.cadence,
        wifiOnly: params.wifiOnly,
        lastAutoMessage: `Best-effort ${params.cadence.toLowerCase()} backup scheduled via Android WorkManager.`,
      });
    }

    await this.scheduler.cancel();
    return this.prefsRepo.patch({
      autoBackupEnabled: false,
      cadence: params.cadence,
      wifiOnly: params.wifiOnly,
      lastAutoOutcome: 'IDLE',
      lastAutoMessage: 'Automatic backup disabled.',
    });
  }

  async runAutomaticBackupCheck(
    source: 'BACKGROUND_WORKER' | 'FOREGROUND_CATCHUP' = 'BACKGROUND_WORKER'
  ): Promise<{
    outcome: BackupPreferences['lastAutoOutcome'];
    message: string;
    driveFileId: string | null;
  }> {
    const nowUtc = new Date(this.nowMs()).toISOString();
    const [prefs, driveStatus, vaultStatus, net, metadata] = await Promise.all([
      this.prefsRepo.load(),
      this.oauth.getConnectionStatus(),
      this.vault.getStatus(),
      this.network.getNetworkState(),
      this.metadataCollector.collectMetadata(),
    ]);

    const hasAnyLocalData =
      metadata.recordCounts.owners > 0 || metadata.recordCounts.businesses > 0;

    const decision = evaluateAutomaticBackupEligibility({
      prefs,
      driveStatus,
      credentialsConfigured: vaultStatus.configured,
      network: net,
      currentLocalMutationUtc: metadata.lastLocalMutationUtc,
      hasAnyLocalData,
    });

    if (decision.action !== 'RUN') {
      await this.prefsRepo.patch({
        lastAutoAttemptAtUtc: nowUtc,
        lastAutoOutcome: decision.outcome,
        lastAutoMessage: decision.message,
      });
      return {
        outcome: decision.outcome,
        message: decision.message,
        driveFileId: null,
      };
    }

    const secrets = await this.vault.getBackupExecutionSecrets();
    if (!secrets) {
      const msg = 'Recovery credentials missing during automatic backup check.';
      await this.prefsRepo.patch({
        lastAutoAttemptAtUtc: nowUtc,
        lastAutoOutcome: 'NEEDS_CREDENTIALS',
        lastAutoMessage: msg,
      });
      return { outcome: 'NEEDS_CREDENTIALS', message: msg, driveFileId: null };
    }

    try {
      const res = await this.pipeline.execute({
        triggerType: 'AUTOMATIC',
        passphrase: secrets.passphrase,
        recoveryKey: secrets.recoveryKey,
      });
      const msg =
        source === 'FOREGROUND_CATCHUP'
          ? 'Foreground catch-up backup uploaded cleanly.'
          : 'Automatic encrypted backup uploaded cleanly.';
      await this.prefsRepo.patch({
        lastAutoAttemptAtUtc: nowUtc,
        lastSucceededBackupAtUtc: nowUtc,
        lastSucceededMutationCursorUtc: res.manifest.lastLocalMutationUtc,
        lastAutoOutcome: 'SUCCEEDED',
        lastAutoMessage: msg,
      });
      return { outcome: 'SUCCEEDED', message: msg, driveFileId: res.driveFileId };
    } catch (err) {
      const driveAfter = await this.oauth.getConnectionStatus().catch(() => driveStatus);
      const outcome: BackupPreferences['lastAutoOutcome'] =
        driveAfter === 'NEEDS_REAUTH' ? 'NEEDS_REAUTH' : 'FAILED';
      const safeMsg = redactText(err instanceof Error ? err.message : String(err)).slice(0, 180);
      await this.prefsRepo.patch({
        lastAutoAttemptAtUtc: nowUtc,
        lastAutoOutcome: outcome,
        lastAutoMessage: safeMsg,
      });
      return { outcome, message: safeMsg, driveFileId: null };
    }
  }

  async retryBackup(): Promise<RunBackupPipelineResult> {
    return this.manualBackup.execute();
  }
}
