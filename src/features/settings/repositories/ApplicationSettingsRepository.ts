import { z } from 'zod';
import { SecurityError, ValidationError } from '@core/errors/AppError';
import { BaseRepository } from '@database/repositories/BaseRepository';
import type { ThemeMode } from '@theme/tokens';

export interface SecurityPreferences {
  readonly biometricEnabled: boolean;
  readonly autoLockSeconds: number;
  readonly flagSecureEnabled: boolean;
}

export interface ApplicationPreferences {
  readonly themeMode: ThemeMode;
  readonly security: SecurityPreferences;
}

export const DEFAULT_SECURITY_PREFERENCES: SecurityPreferences = {
  biometricEnabled: false,
  autoLockSeconds: 0,
  flagSecureEnabled: true,
};

const SECURITY_PREFS_KEY = 'security_preferences_v1';
const THEME_MODE_KEY = 'appearance_theme_mode_v1';

const FORBIDDEN_SECRET_PATTERNS = [
  'pin',
  'hash',
  'token',
  'oauth',
  'secret',
  'password',
  'passphrase',
  'recovery',
  'dbkey',
  'cipher',
] as const;

const securityPrefsSchema = z.object({
  biometricEnabled: z.boolean().default(false),
  autoLockSeconds: z.number().int().min(0).max(3600).default(0),
  flagSecureEnabled: z.boolean().default(true),
});

const themeModeSchema = z.enum(['dark', 'light']);

export class ApplicationSettingsRepository extends BaseRepository {
  private assertSafeSettingKey(key: string): void {
    const lower = key.trim().toLowerCase();
    for (const forbidden of FORBIDDEN_SECRET_PATTERNS) {
      if (lower.includes(forbidden)) {
        throw new SecurityError(
          `Setting key "${key}" is prohibited from SQLite application_settings; store secrets strictly in OS Secure Store.`
        );
      }
    }
  }

  async getSettingJson(key: string): Promise<string | null> {
    this.assertSafeSettingKey(key);
    const row = await this.db.getFirstAsync<{ value_json: string }>(
      `SELECT value_json FROM application_settings WHERE key = ?;`,
      [key]
    );
    return row ? row.value_json : null;
  }

  async setSettingJson(key: string, value: unknown): Promise<void> {
    this.assertSafeSettingKey(key);
    const serialized = JSON.stringify(value);
    const now = this.utcNow();
    await this.txManager.runInTransaction(async (conn) => {
      await conn.runAsync(
        `INSERT INTO application_settings (key, value_json, updated_at_utc)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at_utc = excluded.updated_at_utc;`,
        [key, serialized, now]
      );
    });
  }

  async loadPreferences(): Promise<ApplicationPreferences> {
    const rawSecurity = await this.getSettingJson(SECURITY_PREFS_KEY);
    let security: SecurityPreferences = DEFAULT_SECURITY_PREFERENCES;
    if (rawSecurity) {
      const parsed = securityPrefsSchema.safeParse(JSON.parse(rawSecurity));
      if (parsed.success) {
        security = parsed.data;
      }
    }

    const rawTheme = await this.getSettingJson(THEME_MODE_KEY);
    let themeMode: ThemeMode = 'light';
    if (rawTheme) {
      const parsed = themeModeSchema.safeParse(JSON.parse(rawTheme));
      if (parsed.success) {
        themeMode = parsed.data;
      }
    }

    return { themeMode, security };
  }

  async saveSecurityPreferences(prefs: SecurityPreferences): Promise<SecurityPreferences> {
    const parsed = securityPrefsSchema.safeParse(prefs);
    if (!parsed.success) {
      throw new ValidationError(`Invalid security preferences: ${parsed.error.message}`);
    }
    await this.setSettingJson(SECURITY_PREFS_KEY, parsed.data);
    return parsed.data;
  }

  async saveThemeMode(mode: ThemeMode): Promise<ThemeMode> {
    const parsed = themeModeSchema.safeParse(mode);
    if (!parsed.success) {
      throw new ValidationError('Invalid theme mode.');
    }
    await this.setSettingJson(THEME_MODE_KEY, parsed.data);
    return parsed.data;
  }
}
