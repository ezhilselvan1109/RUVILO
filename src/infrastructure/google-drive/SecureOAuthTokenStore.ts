import { z } from 'zod';
import { BackupError } from '@core/errors/AppError';
import type { SecureKeyStorePort } from '@database/types';
import { GOOGLE_DRIVE_APPDATA_SCOPE, type DriveConnectionStatus } from './GoogleDriveClient';

export const GOOGLE_OAUTH_TOKEN_STORAGE_KEY = 'ruvilo.google_oauth.appdata.v1';

export type OAuthAuthMode = 'NATIVE_PLAY_SERVICES' | 'PKCE';

export interface StoredOAuthTokenRecord {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly authMode?: OAuthAuthMode;
  readonly tokenType: 'Bearer';
  readonly expiresAtMs: number;
  readonly scope: typeof GOOGLE_DRIVE_APPDATA_SCOPE;
  readonly status: Exclude<DriveConnectionStatus, 'DISCONNECTED'>;
  readonly needsReauthReason: string | null;
  readonly updatedAtUtc: string;
}

const storedOAuthSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string().nullable(),
  authMode: z.enum(['NATIVE_PLAY_SERVICES', 'PKCE']).optional(),
  tokenType: z.literal('Bearer'),
  expiresAtMs: z.number().finite(),
  scope: z.literal(GOOGLE_DRIVE_APPDATA_SCOPE),
  status: z.enum(['CONNECTED', 'NEEDS_REAUTH']),
  needsReauthReason: z.string().nullable(),
  updatedAtUtc: z.string(),
});

export function validateGrantedAppDataScope(rawScope?: string | null): typeof GOOGLE_DRIVE_APPDATA_SCOPE {
  if (!rawScope || !rawScope.trim()) {
    return GOOGLE_DRIVE_APPDATA_SCOPE;
  }
  const scopes = rawScope
    .trim()
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!scopes.includes(GOOGLE_DRIVE_APPDATA_SCOPE)) {
    throw new BackupError(
      'Google OAuth authorization did not grant required drive.appdata permission.'
    );
  }
  const disallowedDriveScope = scopes.find(
    (s) => s.includes('drive') && s !== GOOGLE_DRIVE_APPDATA_SCOPE
  );
  if (disallowedDriveScope) {
    throw new BackupError(
      `Disallowed broad Drive scope rejected (${disallowedDriveScope}). Only appDataFolder access is permitted.`
    );
  }
  return GOOGLE_DRIVE_APPDATA_SCOPE;
}

/**
 * Hardware-backed token persistence (`ExpoSecureStorageService`) for Google Drive OAuth.
 * Supports short-lived Android Play Services `AuthorizationClient` access tokens (`refreshToken: null`)
 * as well as legacy PKCE records without persisting tokens in SQLite or plaintext logs (`SEC-003`, `ADR-010`).
 */
export class SecureOAuthTokenStore {
  constructor(private readonly secureStore: SecureKeyStorePort) {}

  async read(): Promise<StoredOAuthTokenRecord | null> {
    const raw = await this.secureStore.getItemAsync(GOOGLE_OAUTH_TOKEN_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    try {
      const parsed = storedOAuthSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async save(record: StoredOAuthTokenRecord): Promise<void> {
    const validated = storedOAuthSchema.parse(record);
    await this.secureStore.setItemAsync(GOOGLE_OAUTH_TOKEN_STORAGE_KEY, JSON.stringify(validated));
  }

  async markNeedsReauth(reason: string, nowUtc: string): Promise<void> {
    const existing = await this.read();
    await this.save({
      accessToken: '',
      refreshToken: existing?.refreshToken ?? null,
      tokenType: 'Bearer',
      expiresAtMs: 0,
      scope: GOOGLE_DRIVE_APPDATA_SCOPE,
      status: 'NEEDS_REAUTH',
      needsReauthReason: reason.slice(0, 180),
      updatedAtUtc: nowUtc,
    });
  }

  async clear(): Promise<void> {
    await this.secureStore.deleteItemAsync(GOOGLE_OAUTH_TOKEN_STORAGE_KEY);
  }
}
