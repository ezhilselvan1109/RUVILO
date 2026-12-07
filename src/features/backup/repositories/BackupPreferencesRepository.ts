import { ValidationError } from '@core/errors/AppError';
import { ApplicationSettingsRepository } from '@features/settings/repositories/ApplicationSettingsRepository';
import {
  backupPreferencesSchema,
  DEFAULT_BACKUP_PREFERENCES,
  type BackupPreferences,
} from '../domain/backupSchedulePolicy';

const BACKUP_PREFS_SETTING_KEY = 'backup_preferences_v1';

/**
 * Non-secret backup schedule & status preferences persisted in `application_settings`.
 * Note: Never stores OAuth tokens, passphrases, recovery keys, or encryption secrets.
 */
export class BackupPreferencesRepository {
  constructor(private readonly settingsRepo: ApplicationSettingsRepository) {}

  async load(): Promise<BackupPreferences> {
    const raw = await this.settingsRepo.getSettingJson(BACKUP_PREFS_SETTING_KEY);
    if (!raw) {
      return DEFAULT_BACKUP_PREFERENCES;
    }
    try {
      const parsed = backupPreferencesSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : DEFAULT_BACKUP_PREFERENCES;
    } catch {
      return DEFAULT_BACKUP_PREFERENCES;
    }
  }

  async save(prefs: BackupPreferences): Promise<BackupPreferences> {
    const parsed = backupPreferencesSchema.safeParse(prefs);
    if (!parsed.success) {
      throw new ValidationError(`Invalid backup preferences: ${parsed.error.message}`);
    }
    await this.settingsRepo.setSettingJson(BACKUP_PREFS_SETTING_KEY, parsed.data);
    return parsed.data;
  }

  async patch(partial: Partial<BackupPreferences>): Promise<BackupPreferences> {
    const current = await this.load();
    return this.save({
      ...current,
      ...partial,
    });
  }
}
