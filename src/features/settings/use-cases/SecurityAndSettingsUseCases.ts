import { z } from 'zod';
import { SecurityError, ValidationError } from '@core/errors/AppError';
import { Logger } from '@core/logging/Logger';
import { SessionGuard } from '@core/session/SessionGuard';
import { useSessionStore } from '@core/session/SessionStore';
import type { TransactionManager } from '@database/TransactionManager';
import type { SQLiteConnection } from '@database/types';
import {
  type CategoryKind,
  type CategoryRecord,
  type CategoryRepository,
} from '@features/business/repositories/CategoryRepository';
import { bytesToHex, hexToBytes } from '@infra/crypto/ChunkedArchiveFormat';
import {
  APPROVED_KDF_ITERATIONS,
  APPROVED_KEY_BYTES,
  APPROVED_SALT_BYTES,
  type NativeCryptoProvider,
} from '@infra/crypto/CryptoService';
import type { BiometricAuthPort, BiometricCapability } from '@infra/security/BiometricAuthService';
import type { SecureKeyStorePort } from '@database/types';
import { generateUuidV4 } from '@shared/utils/uuid';
import type { ThemeMode } from '@theme/tokens';
import {
  computeLockoutDurationMs,
  constantTimeBytesEqual,
  getRemainingLockoutMs,
  shouldRelockOnForeground,
  validatePinFormat,
} from '../domain/AppPinPolicy';
import {
  ApplicationSettingsRepository,
  type ApplicationPreferences,
  type SecurityPreferences,
} from '../repositories/ApplicationSettingsRepository';

const PIN_RECORD_KEY = 'ruvilo.app_pin.hash.v1';
const PIN_LOCKOUT_KEY = 'ruvilo.app_pin.lockout.v1';

interface StoredPinHashRecord {
  readonly algorithm: 'pbkdf2-sha256';
  readonly iterations: number;
  readonly saltHex: string;
  readonly hashHex: string;
  readonly updatedAtUtc: string;
}

interface StoredLockoutState {
  readonly consecutiveFailures: number;
  readonly lockoutUntilMs: number | null;
}

const storedPinSchema = z.object({
  algorithm: z.literal('pbkdf2-sha256'),
  iterations: z.number().int().min(APPROVED_KDF_ITERATIONS),
  saltHex: z.string().min(32),
  hashHex: z.string().min(64),
  updatedAtUtc: z.string(),
});

const storedLockoutSchema = z.object({
  consecutiveFailures: z.number().int().min(0),
  lockoutUntilMs: z.number().nullable(),
});

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export class SecurityAndSettingsUseCases {
  constructor(
    private readonly secureStore: SecureKeyStorePort,
    private readonly crypto: NativeCryptoProvider,
    private readonly biometric: BiometricAuthPort,
    private readonly settingsRepo: ApplicationSettingsRepository,
    private readonly categoryRepo: CategoryRepository,
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly nowMs: () => number = () => Date.now()
  ) {}

  async isAppLockEnabled(): Promise<boolean> {
    const raw = await this.secureStore.getItemAsync(PIN_RECORD_KEY);
    return raw !== null && raw.length > 0;
  }

  async getLockoutState(): Promise<{ consecutiveFailures: number; remainingLockoutMs: number }> {
    const state = await this.readLockoutState();
    return {
      consecutiveFailures: state.consecutiveFailures,
      remainingLockoutMs: getRemainingLockoutMs(state.lockoutUntilMs, this.nowMs()),
    };
  }

  async setupOrChangePin(newPinRaw: string, currentPinRaw?: string): Promise<void> {
    const newPin = validatePinFormat(newPinRaw);
    const hasExisting = await this.isAppLockEnabled();
    if (hasExisting) {
      if (!currentPinRaw) {
        throw new ValidationError('Current PIN is required to change your App Lock PIN.');
      }
      const verified = await this.verifyPin(currentPinRaw, { unlockSession: false });
      if (!verified.valid) {
        throw new SecurityError(verified.error ?? 'Current PIN verification failed.');
      }
    }

    const salt = await this.crypto.randomBytes(APPROVED_SALT_BYTES);
    const hash = await this.crypto.pbkdf2HmacSha256(
      utf8Bytes(newPin),
      salt,
      APPROVED_KDF_ITERATIONS,
      APPROVED_KEY_BYTES
    );

    const record: StoredPinHashRecord = {
      algorithm: 'pbkdf2-sha256',
      iterations: APPROVED_KDF_ITERATIONS,
      saltHex: bytesToHex(salt),
      hashHex: bytesToHex(hash),
      updatedAtUtc: new Date(this.nowMs()).toISOString(),
    };

    await this.secureStore.setItemAsync(PIN_RECORD_KEY, JSON.stringify(record));
    await this.clearLockoutState();
    Logger.info('Security', 'App Lock PIN updated in hardware secure storage.');
  }

  async disableAppLock(currentPinRaw: string): Promise<void> {
    const verified = await this.verifyPin(currentPinRaw, { unlockSession: false });
    if (!verified.valid) {
      throw new SecurityError(verified.error ?? 'Current PIN verification failed.');
    }

    await this.secureStore.deleteItemAsync(PIN_RECORD_KEY);
    await this.clearLockoutState();

    const prefs = await this.settingsRepo.loadPreferences();
    if (prefs.security.biometricEnabled) {
      await this.settingsRepo.saveSecurityPreferences({
        ...prefs.security,
        biometricEnabled: false,
      });
    }
    useSessionStore.getState().setLocked(false);
    Logger.info('Security', 'Optional App Lock disabled by owner.');
  }

  async verifyPin(
    candidateRaw: string,
    options: { unlockSession?: boolean } = {}
  ): Promise<{ valid: boolean; remainingLockoutMs: number; consecutiveFailures: number; error?: string }> {
    const now = this.nowMs();
    const lockout = await this.readLockoutState();
    const remaining = getRemainingLockoutMs(lockout.lockoutUntilMs, now);
    if (remaining > 0) {
      const secs = Math.ceil(remaining / 1000);
      return {
        valid: false,
        remainingLockoutMs: remaining,
        consecutiveFailures: lockout.consecutiveFailures,
        error: `Too many failed PIN attempts. Try again in ${secs}s.`,
      };
    }

    let candidate: string;
    try {
      candidate = validatePinFormat(candidateRaw);
    } catch (err) {
      return {
        valid: false,
        remainingLockoutMs: 0,
        consecutiveFailures: lockout.consecutiveFailures,
        error: err instanceof Error ? err.message : 'Invalid PIN format.',
      };
    }

    const stored = await this.readPinRecord();
    if (!stored) {
      throw new SecurityError('App Lock PIN is not configured.');
    }

    const salt = hexToBytes(stored.saltHex);
    const expectedHash = hexToBytes(stored.hashHex);
    const derived = await this.crypto.pbkdf2HmacSha256(
      utf8Bytes(candidate),
      salt,
      stored.iterations,
      expectedHash.length
    );

    if (constantTimeBytesEqual(derived, expectedHash)) {
      await this.clearLockoutState();
      if (options.unlockSession !== false) {
        useSessionStore.getState().setLocked(false);
      }
      return { valid: true, remainingLockoutMs: 0, consecutiveFailures: 0 };
    }

    const nextFailures = lockout.consecutiveFailures + 1;
    const durationMs = computeLockoutDurationMs(nextFailures);
    const nextUntil = durationMs > 0 ? now + durationMs : null;
    await this.writeLockoutState({ consecutiveFailures: nextFailures, lockoutUntilMs: nextUntil });

    const msg =
      durationMs > 0
        ? `Incorrect PIN. App locked for ${Math.round(durationMs / 1000)}s.`
        : `Incorrect PIN (${nextFailures}/5 attempts).`;
    return {
      valid: false,
      remainingLockoutMs: durationMs,
      consecutiveFailures: nextFailures,
      error: msg,
    };
  }

  async getBiometricCapability(): Promise<BiometricCapability> {
    return this.biometric.getCapability();
  }

  async attemptBiometricUnlock(): Promise<{ unlocked: boolean; reason?: string }> {
    const pinConfigured = await this.isAppLockEnabled();
    const prefs = await this.settingsRepo.loadPreferences();
    if (!pinConfigured || !prefs.security.biometricEnabled) {
      return { unlocked: false, reason: 'Biometric unlock is not enabled.' };
    }

    const { remainingLockoutMs } = await this.getLockoutState();
    if (remainingLockoutMs > 0) {
      return {
        unlocked: false,
        reason: `Locked out for ${Math.ceil(remainingLockoutMs / 1000)}s. Wait before unlocking.`,
      };
    }

    const auth = await this.biometric.authenticate('Unlock RUVILO');
    if (auth.success) {
      await this.clearLockoutState();
      useSessionStore.getState().setLocked(false);
      return { unlocked: true };
    }
    return { unlocked: false, reason: auth.reason };
  }

  async handleForegroundResume(): Promise<boolean> {
    const isPinConfigured = await this.isAppLockEnabled();
    const prefs = await this.settingsRepo.loadPreferences();
    const store = useSessionStore.getState();

    const relock = shouldRelockOnForeground({
      isPinConfigured,
      autoLockSeconds: prefs.security.autoLockSeconds,
      lastBackgroundAtMs: store.lastBackgroundAtMs,
      nowMs: this.nowMs(),
    });
    store.setLastBackgroundAtMs(null);
    if (relock) {
      store.setLocked(true);
    }
    return relock;
  }

  async loadPreferences(): Promise<ApplicationPreferences> {
    return this.settingsRepo.loadPreferences();
  }

  async updateSecurityPreferences(partial: Partial<SecurityPreferences>): Promise<SecurityPreferences> {
    const current = await this.settingsRepo.loadPreferences();
    if (partial.biometricEnabled) {
      const hasPin = await this.isAppLockEnabled();
      if (!hasPin) {
        throw new ValidationError('Set up an App Lock PIN before enabling Biometric Unlock (OD-009).');
      }
      const cap = await this.biometric.getCapability();
      if (!cap.available) {
        throw new ValidationError('No enrolled biometric credentials found on this Android device.');
      }
    }
    return this.settingsRepo.saveSecurityPreferences({
      ...current.security,
      ...partial,
    });
  }

  async saveThemeMode(mode: ThemeMode): Promise<ThemeMode> {
    return this.settingsRepo.saveThemeMode(mode);
  }

  async listBusinessCategories(
    kind: CategoryKind,
    includeInactive = true
  ): Promise<CategoryRecord[]> {
    const scope = SessionGuard.requireTenantScope();
    return this.categoryRepo.listByBusiness(scope, kind, includeInactive);
  }

  async createCustomCategory(kind: CategoryKind, name: string): Promise<CategoryRecord> {
    const scope = SessionGuard.requireTenantScope();
    const rand = await this.crypto.randomBytes(16);
    const id = generateUuidV4(rand);
    return this.categoryRepo.createCategory(scope, kind, { id, name });
  }

  async renameCustomCategory(
    kind: CategoryKind,
    categoryId: string,
    newName: string
  ): Promise<CategoryRecord> {
    const scope = SessionGuard.requireTenantScope();
    return this.categoryRepo.renameCategory(scope, kind, categoryId, newName);
  }

  async toggleCategoryStatus(
    kind: CategoryKind,
    categoryId: string,
    status: 'ACTIVE' | 'INACTIVE'
  ): Promise<void> {
    const scope = SessionGuard.requireTenantScope();
    await this.categoryRepo.setCategoryStatus(scope, kind, categoryId, status);
  }

  /**
   * Danger Zone local reset (`SCR-27`, `security-architecture.md` §7):
   * Clears App Lock secrets, preferences, and all local workspace tables cleanly in topological FK order.
   */
  async resetLocalWorkspaceData(): Promise<void> {
    await this.txManager.runInTransaction(async (conn) => {
      await conn.runAsync('DELETE FROM period_unlock_logs;');
      await conn.runAsync('DELETE FROM closed_periods;');
      await conn.runAsync('DELETE FROM attachments;');
      await conn.runAsync('DELETE FROM cash_adjustments;');
      await conn.runAsync('DELETE FROM payment_records;');
      await conn.runAsync('DELETE FROM expense_transactions;');
      await conn.runAsync('DELETE FROM expense_categories;');
      await conn.runAsync('DELETE FROM income_transactions;');
      await conn.runAsync('DELETE FROM income_categories;');
      await conn.runAsync('DELETE FROM advance_repayments;');
      await conn.runAsync('DELETE FROM salary_advances;');
      await conn.runAsync('DELETE FROM salary_payments;');
      await conn.runAsync('DELETE FROM payroll_adjustments;');
      await conn.runAsync('DELETE FROM payroll_items;');
      await conn.runAsync('DELETE FROM payroll_periods;');
      await conn.runAsync('DELETE FROM salary_structure_history;');
      await conn.runAsync('DELETE FROM salary_structures;');
      await conn.runAsync('DELETE FROM salary_templates;');
      await conn.runAsync('DELETE FROM attendance_correction_history;');
      await conn.runAsync('DELETE FROM leave_records;');
      await conn.runAsync('DELETE FROM attendance;');
      await conn.runAsync('DELETE FROM employees;');
      await conn.runAsync('DELETE FROM businesses;');
      await conn.runAsync('DELETE FROM owners;');
      await conn.runAsync('DELETE FROM application_settings;');
      await conn.runAsync('DELETE FROM backup_history;');
    });

    await this.secureStore.deleteItemAsync(PIN_RECORD_KEY);
    await this.secureStore.deleteItemAsync(PIN_LOCKOUT_KEY);
    await this.secureStore.deleteItemAsync('ruvilo.google_oauth.appdata.v1');
    await this.secureStore.deleteItemAsync('ruvilo.backup.recovery_vault.v1');
    useSessionStore.getState().resetSessionState();
    // Read light sanity count to ensure DB stays open & encrypted
    await this.db.getFirstAsync<{ cnt: number }>('SELECT count(*) AS cnt FROM owners;');
    Logger.warn('Security', 'Local workspace data reset completed.');
  }

  private async readPinRecord(): Promise<StoredPinHashRecord | null> {
    const raw = await this.secureStore.getItemAsync(PIN_RECORD_KEY);
    if (!raw) return null;
    const parsed = storedPinSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      throw new SecurityError('Stored App Lock credential is corrupted.');
    }
    return parsed.data;
  }

  private async readLockoutState(): Promise<StoredLockoutState> {
    const raw = await this.secureStore.getItemAsync(PIN_LOCKOUT_KEY);
    if (!raw) return { consecutiveFailures: 0, lockoutUntilMs: null };
    try {
      const parsed = storedLockoutSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : { consecutiveFailures: 0, lockoutUntilMs: null };
    } catch {
      return { consecutiveFailures: 0, lockoutUntilMs: null };
    }
  }

  private async writeLockoutState(state: StoredLockoutState): Promise<void> {
    await this.secureStore.setItemAsync(PIN_LOCKOUT_KEY, JSON.stringify(state));
  }

  private async clearLockoutState(): Promise<void> {
    await this.secureStore.deleteItemAsync(PIN_LOCKOUT_KEY);
  }
}
