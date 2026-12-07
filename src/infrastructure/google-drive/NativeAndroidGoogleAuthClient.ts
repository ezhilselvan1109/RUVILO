import { NativeModules, Platform } from 'react-native';
import { BackupError, ValidationError } from '@core/errors/AppError';
import { Logger, redactText } from '@core/logging/Logger';
import {
  GOOGLE_DRIVE_APPDATA_SCOPE,
  type DriveConnectionStatus,
  type GoogleOAuthSessionPort,
  type OAuthConnectionState,
} from './GoogleDriveClient';
import { GOOGLE_REVOKE_ENDPOINT, type OAuthHttpPostFn } from './GoogleOAuthPkceClient';
import { SecureOAuthTokenStore, validateGrantedAppDataScope } from './SecureOAuthTokenStore';

const REFRESH_SKEW_MS = 60_000;
const ACCESS_TOKEN_CACHE_TTL_MS = 50 * 60_000;

export const defaultRevokeHttpPost: OAuthHttpPostFn = async (url, options) => {
  const response = await fetch(url, options);
  return {
    ok: response.ok,
    status: response.status,
    text: () => response.text(),
  };
};

export interface NativeAuthorizationPayload {
  readonly accessToken: string;
  readonly grantedScopes: string[];
}

export interface NativeAndroidGoogleAuthPort {
  isPlayServicesAvailable(): Promise<boolean>;
  authorizeDriveAppData(interactive: boolean): Promise<NativeAuthorizationPayload>;
  clearToken(accessToken: string): Promise<boolean>;
}

interface NativeRuviloGoogleAuthBridge {
  isPlayServicesAvailable(): Promise<boolean>;
  authorizeDriveAppData(interactive: boolean): Promise<NativeAuthorizationPayload>;
  clearToken(accessToken: string): Promise<boolean>;
}

export function createDefaultNativeGoogleAuthAdapter(): NativeAndroidGoogleAuthPort {
  return {
    async isPlayServicesAvailable(): Promise<boolean> {
      if (Platform.OS !== 'android') return false;
      const mod = NativeModules?.RuviloGoogleAuth as NativeRuviloGoogleAuthBridge | undefined;
      if (!mod || typeof mod.isPlayServicesAvailable !== 'function') {
        return false;
      }
      return mod.isPlayServicesAvailable();
    },
    async authorizeDriveAppData(interactive: boolean): Promise<NativeAuthorizationPayload> {
      if (Platform.OS !== 'android') {
        throw new BackupError('Google Play Services Drive authorization is supported on Android only.');
      }
      const mod = NativeModules?.RuviloGoogleAuth as NativeRuviloGoogleAuthBridge | undefined;
      if (!mod || typeof mod.authorizeDriveAppData !== 'function') {
        throw new BackupError(
          'Native RuviloGoogleAuth module is not linked in this build. Rebuild Android native binaries.'
        );
      }
      return mod.authorizeDriveAppData(interactive);
    },
    async clearToken(accessToken: string): Promise<boolean> {
      if (Platform.OS !== 'android') return false;
      const mod = NativeModules?.RuviloGoogleAuth as NativeRuviloGoogleAuthBridge | undefined;
      if (!mod || typeof mod.clearToken !== 'function') {
        return false;
      }
      return mod.clearToken(accessToken);
    },
  };
}

function extractNativeErrorCode(err: unknown): string | null {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

function validateGrantedScopesList(grantedScopes: readonly string[] | undefined): typeof GOOGLE_DRIVE_APPDATA_SCOPE {
  if (!grantedScopes || grantedScopes.length === 0) {
    return GOOGLE_DRIVE_APPDATA_SCOPE;
  }
  return validateGrantedAppDataScope(grantedScopes.join(' '));
}

/**
 * Native Android Google Identity `AuthorizationClient` integration (`ADR-010` 2026 revision).
 * - Strictly requests `https://www.googleapis.com/auth/drive.appdata`.
 * - Zero `client_secret`, zero browser Custom Tabs, zero custom URI scheme callbacks.
 * - Zero `openid`, `profile`, or `email` scopes.
 * - Stores short-lived access tokens cleanly in Android Keystore (`SecureOAuthTokenStore`, `refreshToken: null`)
 *   and requests silent `AuthorizationClient.authorize(false)` renewal when a fresh access token is needed.
 */
export class NativeAndroidGoogleAuthClient implements GoogleOAuthSessionPort {
  private renewalPromise: Promise<string> | null = null;

  constructor(
    private readonly tokenStore: SecureOAuthTokenStore,
    private readonly nativeAuth: NativeAndroidGoogleAuthPort,
    private readonly httpPost: OAuthHttpPostFn,
    private readonly clientId: string | null,
    private readonly nowMs: () => number = () => Date.now()
  ) {}

  isClientConfigured(): boolean {
    return Boolean(this.clientId && this.clientId.trim().length > 0);
  }

  async getConnectionStatus(): Promise<DriveConnectionStatus> {
    const stored = await this.tokenStore.read();
    return stored ? stored.status : 'DISCONNECTED';
  }

  async getConnectionDetails(): Promise<OAuthConnectionState> {
    const stored = await this.tokenStore.read();
    if (!stored) {
      return {
        status: 'DISCONNECTED',
        clientIdConfigured: this.isClientConfigured(),
        scope: GOOGLE_DRIVE_APPDATA_SCOPE,
        expiresAtUtc: null,
        hasRefreshToken: false,
        needsReauthReason: null,
      };
    }
    return {
      status: stored.status,
      clientIdConfigured: this.isClientConfigured(),
      scope: stored.scope,
      expiresAtUtc: stored.expiresAtMs > 0 ? new Date(stored.expiresAtMs).toISOString() : null,
      hasRefreshToken: false,
      needsReauthReason: stored.needsReauthReason,
    };
  }

  async connectInteractive(): Promise<OAuthConnectionState> {
    if (!this.isClientConfigured()) {
      throw new ValidationError(
        'Google OAuth Client ID (EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID) is not configured in this build.'
      );
    }

    let result: NativeAuthorizationPayload;
    try {
      result = await this.nativeAuth.authorizeDriveAppData(true);
    } catch (err) {
      const code = extractNativeErrorCode(err);
      const safeMsg = redactText(err instanceof Error ? err.message : String(err));
      if (code === 'E_CANCELLED') {
        throw new BackupError('Google Drive authorization was cancelled before completion.');
      }
      throw new BackupError(safeMsg);
    }

    if (!result.accessToken || !result.accessToken.trim()) {
      throw new BackupError('Google Drive authorization did not return an access token.');
    }

    const grantedScope = validateGrantedScopesList(result.grantedScopes);
    const now = this.nowMs();
    await this.tokenStore.save({
      accessToken: result.accessToken.trim(),
      refreshToken: null,
      authMode: 'NATIVE_PLAY_SERVICES',
      tokenType: 'Bearer',
      expiresAtMs: now + ACCESS_TOKEN_CACHE_TTL_MS,
      scope: grantedScope,
      status: 'CONNECTED',
      needsReauthReason: null,
      updatedAtUtc: new Date(now).toISOString(),
    });

    Logger.info('GoogleOAuth', 'Connected Google Drive appDataFolder via Android AuthorizationClient.');
    return this.getConnectionDetails();
  }

  async getValidAccessToken(): Promise<string> {
    const stored = await this.tokenStore.read();
    if (!stored) {
      throw new BackupError('Google Drive is not connected. Connect your Google account first.');
    }
    if (stored.status === 'NEEDS_REAUTH') {
      throw new BackupError(
        stored.needsReauthReason ?? 'Google Drive authorization expired or was revoked. Reconnect Google Drive.'
      );
    }

    const now = this.nowMs();
    if (stored.accessToken && stored.expiresAtMs - REFRESH_SKEW_MS > now) {
      return stored.accessToken;
    }

    if (!this.renewalPromise) {
      this.renewalPromise = this.renewAccessTokenLocked(stored.accessToken).finally(() => {
        this.renewalPromise = null;
      });
    }
    return this.renewalPromise;
  }

  async trySilentRenewOnUnauthorized(): Promise<string | null> {
    const stored = await this.tokenStore.read();
    if (!stored || stored.status !== 'CONNECTED') {
      return null;
    }
    try {
      if (!this.renewalPromise) {
        this.renewalPromise = this.renewAccessTokenLocked(stored.accessToken).finally(() => {
          this.renewalPromise = null;
        });
      }
      return await this.renewalPromise;
    } catch {
      return null;
    }
  }

  async markNeedsReauth(reason?: string): Promise<void> {
    const safeReason = redactText(
      reason ?? 'Google Drive authorization expired or was revoked. Reconnect Google Drive.'
    );
    const stored = await this.tokenStore.read().catch(() => null);
    if (stored?.accessToken) {
      await this.nativeAuth.clearToken(stored.accessToken).catch(() => false);
    }
    await this.tokenStore.markNeedsReauth(safeReason, new Date(this.nowMs()).toISOString());
    Logger.warn('GoogleOAuth', 'Marked Google Drive connection as NEEDS_REAUTH.');
  }

  async disconnect(): Promise<void> {
    const stored = await this.tokenStore.read();
    const token = stored?.accessToken?.trim();
    if (token) {
      try {
        await this.httpPost(GOOGLE_REVOKE_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `token=${encodeURIComponent(token)}`,
        });
      } catch {
        // Best-effort remote revocation; local disconnection must succeed cleanly offline.
      }
      await this.nativeAuth.clearToken(token).catch(() => false);
    }
    await this.tokenStore.clear();
    Logger.info('GoogleOAuth', 'Disconnected Google Drive account and cleared Keystore token.');
  }

  private async renewAccessTokenLocked(previousAccessToken: string): Promise<string> {
    if (previousAccessToken.trim()) {
      await this.nativeAuth.clearToken(previousAccessToken.trim()).catch(() => false);
    }

    let fresh: NativeAuthorizationPayload;
    try {
      fresh = await this.nativeAuth.authorizeDriveAppData(false);
    } catch (err) {
      const code = extractNativeErrorCode(err);
      const safe = redactText(err instanceof Error ? err.message : String(err));
      if (code === 'E_NEEDS_REAUTH' || code === 'E_API_4') {
        await this.markNeedsReauth(
          'Google Drive authorization expired or requires consent. Reconnect Google Drive.'
        );
        throw new BackupError(
          'Google Drive authorization expired or requires consent. Reconnect Google Drive.'
        );
      }
      throw new BackupError(`Unable to renew Google Drive access token: ${safe}`);
    }

    if (!fresh.accessToken || !fresh.accessToken.trim()) {
      await this.markNeedsReauth('Google Drive authorization returned an empty access token.');
      throw new BackupError('Google Drive authorization requires reconnect.');
    }

    const grantedScope = validateGrantedScopesList(fresh.grantedScopes);
    const now = this.nowMs();
    const nextToken = fresh.accessToken.trim();
    await this.tokenStore.save({
      accessToken: nextToken,
      refreshToken: null,
      authMode: 'NATIVE_PLAY_SERVICES',
      tokenType: 'Bearer',
      expiresAtMs: now + ACCESS_TOKEN_CACHE_TTL_MS,
      scope: grantedScope,
      status: 'CONNECTED',
      needsReauthReason: null,
      updatedAtUtc: new Date(now).toISOString(),
    });
    return nextToken;
  }
}
