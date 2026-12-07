import { z } from 'zod';
import { SecurityError, ValidationError } from '@core/errors/AppError';
import { Logger } from '@core/logging/Logger';
import type { SecureKeyStorePort } from '@database/types';
import { constantTimeBytesEqual } from '@features/settings/domain/AppPinPolicy';
import { bytesToHex, encodeUtf8, hexToBytes } from '@infra/crypto/ChunkedArchiveFormat';
import {
  APPROVED_KDF_ITERATIONS,
  APPROVED_KEY_BYTES,
  APPROVED_SALT_BYTES,
  type NativeCryptoProvider,
} from '@infra/crypto/CryptoService';
import {
  formatPortableRecoveryKeyGroups,
  normalizeRecoveryKeySecret,
  validateRecoveryPassphrase,
} from '../domain/backupManifestPolicy';

export const BACKUP_RECOVERY_VAULT_STORAGE_KEY = 'ruvilo.backup.recovery_vault.v1';

interface StoredVaultRecord {
  readonly version: 1;
  readonly passphraseSaltHex: string;
  readonly passphraseVerifierHex: string;
  readonly sealedPassphrase: string;
  readonly hasRecoveryKey: boolean;
  readonly recoveryKeySaltHex: string | null;
  readonly recoveryKeyVerifierHex: string | null;
  readonly sealedRecoveryKey: string | null;
  readonly updatedAtUtc: string;
}

const storedVaultSchema = z.object({
  version: z.literal(1),
  passphraseSaltHex: z.string().min(32),
  passphraseVerifierHex: z.string().min(64),
  sealedPassphrase: z.string().min(1),
  hasRecoveryKey: z.boolean(),
  recoveryKeySaltHex: z.string().min(32).nullable(),
  recoveryKeyVerifierHex: z.string().min(64).nullable(),
  sealedRecoveryKey: z.string().min(1).nullable(),
  updatedAtUtc: z.string(),
});

export interface RecoveryVaultStatus {
  readonly configured: boolean;
  readonly hasRecoveryKey: boolean;
  readonly updatedAtUtc: string | null;
}

/**
 * Hardware Keystore vault (`ExpoSecureStorageService`) for Device A portable recovery
 * credentials (`ADR-011`, `OD-013` Option C). Enables unattended best-effort background
 * backups with fresh per-archive salts & DEKs while verifying passphrase rotations cleanly.
 */
export class BackupCredentialVaultService {
  constructor(
    private readonly secureStore: SecureKeyStorePort,
    private readonly crypto: NativeCryptoProvider,
    private readonly nowUtc: () => string = () => new Date().toISOString()
  ) {}

  async getStatus(): Promise<RecoveryVaultStatus> {
    const rec = await this.readRecord();
    if (!rec) {
      return { configured: false, hasRecoveryKey: false, updatedAtUtc: null };
    }
    return {
      configured: true,
      hasRecoveryKey: rec.hasRecoveryKey,
      updatedAtUtc: rec.updatedAtUtc,
    };
  }

  async configureCredentials(params: {
    passphrase: string;
    enableRecoveryKey: boolean;
  }): Promise<RecoveryVaultStatus & { generatedRecoveryKeyDisplay: string | null }> {
    const existing = await this.readRecord();
    if (existing) {
      throw new ValidationError(
        'Recovery credentials are already configured. Use rotation with current passphrase verification.'
      );
    }

    const validatedPass = validateRecoveryPassphrase(params.passphrase);
    const passSalt = await this.crypto.randomBytes(APPROVED_SALT_BYTES);
    const passVerifier = await this.crypto.pbkdf2HmacSha256(
      encodeUtf8(validatedPass),
      passSalt,
      APPROVED_KDF_ITERATIONS,
      APPROVED_KEY_BYTES
    );

    let generatedRecoveryKeyHex: string | null = null;
    let recSaltHex: string | null = null;
    let recVerifierHex: string | null = null;

    if (params.enableRecoveryKey) {
      const keyBytes = await this.crypto.randomBytes(APPROVED_KEY_BYTES);
      generatedRecoveryKeyHex = bytesToHex(keyBytes);
      const recSalt = await this.crypto.randomBytes(APPROVED_SALT_BYTES);
      const recVerifier = await this.crypto.pbkdf2HmacSha256(
        encodeUtf8(generatedRecoveryKeyHex),
        recSalt,
        APPROVED_KDF_ITERATIONS,
        APPROVED_KEY_BYTES
      );
      recSaltHex = bytesToHex(recSalt);
      recVerifierHex = bytesToHex(recVerifier);
    }

    const updatedAtUtc = this.nowUtc();
    const next: StoredVaultRecord = {
      version: 1,
      passphraseSaltHex: bytesToHex(passSalt),
      passphraseVerifierHex: bytesToHex(passVerifier),
      sealedPassphrase: validatedPass,
      hasRecoveryKey: params.enableRecoveryKey,
      recoveryKeySaltHex: recSaltHex,
      recoveryKeyVerifierHex: recVerifierHex,
      sealedRecoveryKey: generatedRecoveryKeyHex,
      updatedAtUtc,
    };

    await this.saveRecord(next);
    Logger.info('BackupVault', 'Recovery credentials configured in hardware secure storage.');

    return {
      configured: true,
      hasRecoveryKey: params.enableRecoveryKey,
      updatedAtUtc,
      generatedRecoveryKeyDisplay: generatedRecoveryKeyHex
        ? formatPortableRecoveryKeyGroups(generatedRecoveryKeyHex)
        : null,
    };
  }

  async rotateCredentials(params: {
    currentPassphrase: string;
    newPassphrase: string;
    recoveryKeyAction: 'KEEP_EXISTING' | 'GENERATE_NEW' | 'REMOVE';
  }): Promise<RecoveryVaultStatus & { generatedRecoveryKeyDisplay: string | null }> {
    const existing = await this.readRecord();
    if (!existing) {
      return this.configureCredentials({
        passphrase: params.newPassphrase,
        enableRecoveryKey: params.recoveryKeyAction === 'GENERATE_NEW',
      });
    }

    const verified = await this.verifyPassphrase(params.currentPassphrase);
    if (!verified) {
      throw new SecurityError('Current recovery passphrase verification failed.');
    }

    const validatedNew = validateRecoveryPassphrase(params.newPassphrase);
    const passSalt = await this.crypto.randomBytes(APPROVED_SALT_BYTES);
    const passVerifier = await this.crypto.pbkdf2HmacSha256(
      encodeUtf8(validatedNew),
      passSalt,
      APPROVED_KDF_ITERATIONS,
      APPROVED_KEY_BYTES
    );

    let generatedRecoveryKeyHex: string | null = null;
    let hasRecoveryKey = false;
    let recSaltHex: string | null = null;
    let recVerifierHex: string | null = null;
    let sealedRecoveryKey: string | null = null;

    if (params.recoveryKeyAction === 'GENERATE_NEW') {
      const keyBytes = await this.crypto.randomBytes(APPROVED_KEY_BYTES);
      generatedRecoveryKeyHex = bytesToHex(keyBytes);
      const recSalt = await this.crypto.randomBytes(APPROVED_SALT_BYTES);
      const recVerifier = await this.crypto.pbkdf2HmacSha256(
        encodeUtf8(generatedRecoveryKeyHex),
        recSalt,
        APPROVED_KDF_ITERATIONS,
        APPROVED_KEY_BYTES
      );
      hasRecoveryKey = true;
      recSaltHex = bytesToHex(recSalt);
      recVerifierHex = bytesToHex(recVerifier);
      sealedRecoveryKey = generatedRecoveryKeyHex;
    } else if (params.recoveryKeyAction === 'KEEP_EXISTING' && existing.hasRecoveryKey) {
      hasRecoveryKey = true;
      recSaltHex = existing.recoveryKeySaltHex;
      recVerifierHex = existing.recoveryKeyVerifierHex;
      sealedRecoveryKey = existing.sealedRecoveryKey;
    }

    const updatedAtUtc = this.nowUtc();
    await this.saveRecord({
      version: 1,
      passphraseSaltHex: bytesToHex(passSalt),
      passphraseVerifierHex: bytesToHex(passVerifier),
      sealedPassphrase: validatedNew,
      hasRecoveryKey,
      recoveryKeySaltHex: recSaltHex,
      recoveryKeyVerifierHex: recVerifierHex,
      sealedRecoveryKey,
      updatedAtUtc,
    });

    Logger.info('BackupVault', 'Recovery credentials rotated cleanly.');
    return {
      configured: true,
      hasRecoveryKey,
      updatedAtUtc,
      generatedRecoveryKeyDisplay: generatedRecoveryKeyHex
        ? formatPortableRecoveryKeyGroups(generatedRecoveryKeyHex)
        : null,
    };
  }

  async verifyPassphrase(candidate: string): Promise<boolean> {
    const existing = await this.readRecord();
    if (!existing) return false;
    const derived = await this.crypto.pbkdf2HmacSha256(
      encodeUtf8(candidate.trim()),
      hexToBytes(existing.passphraseSaltHex),
      APPROVED_KDF_ITERATIONS,
      APPROVED_KEY_BYTES
    );
    return constantTimeBytesEqual(derived, hexToBytes(existing.passphraseVerifierHex));
  }

  async verifyRecoveryKey(candidate: string): Promise<boolean> {
    const existing = await this.readRecord();
    if (!existing || !existing.hasRecoveryKey || !existing.recoveryKeySaltHex || !existing.recoveryKeyVerifierHex) {
      return false;
    }
    const normalized = normalizeRecoveryKeySecret(candidate);
    const derived = await this.crypto.pbkdf2HmacSha256(
      encodeUtf8(normalized),
      hexToBytes(existing.recoveryKeySaltHex),
      APPROVED_KDF_ITERATIONS,
      APPROVED_KEY_BYTES
    );
    return constantTimeBytesEqual(derived, hexToBytes(existing.recoveryKeyVerifierHex));
  }

  async revealCurrentRecoveryKeyDisplay(passphrase: string): Promise<string | null> {
    const ok = await this.verifyPassphrase(passphrase);
    if (!ok) {
      throw new SecurityError('Passphrase verification failed.');
    }
    const rec = await this.readRecord();
    if (!rec?.sealedRecoveryKey) {
      return null;
    }
    return formatPortableRecoveryKeyGroups(rec.sealedRecoveryKey);
  }

  async getBackupExecutionSecrets(): Promise<{ passphrase: string; recoveryKey?: string } | null> {
    const rec = await this.readRecord();
    if (!rec) return null;
    return {
      passphrase: rec.sealedPassphrase,
      recoveryKey: rec.sealedRecoveryKey ?? undefined,
    };
  }

  async clearCredentials(): Promise<void> {
    await this.secureStore.deleteItemAsync(BACKUP_RECOVERY_VAULT_STORAGE_KEY);
  }

  private async readRecord(): Promise<StoredVaultRecord | null> {
    const raw = await this.secureStore.getItemAsync(BACKUP_RECOVERY_VAULT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = storedVaultSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      throw new SecurityError('Stored backup recovery credential vault is corrupted.');
    }
    return parsed.data;
  }

  private async saveRecord(rec: StoredVaultRecord): Promise<void> {
    const validated = storedVaultSchema.parse(rec);
    await this.secureStore.setItemAsync(
      BACKUP_RECOVERY_VAULT_STORAGE_KEY,
      JSON.stringify(validated)
    );
  }
}
