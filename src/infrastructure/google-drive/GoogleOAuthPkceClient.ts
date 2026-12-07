import { z } from 'zod';
import { BackupError, ValidationError } from '@core/errors/AppError';
import { Logger, redactText } from '@core/logging/Logger';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import { encodeUtf8 } from '@infra/crypto/ChunkedArchiveFormat';
import {
  GOOGLE_DRIVE_APPDATA_SCOPE,
  type DriveConnectionStatus,
  type GoogleOAuthConfig,
  type GoogleOAuthSessionPort,
  type OAuthConnectionState,
} from './GoogleDriveClient';
import { SecureOAuthTokenStore, validateGrantedAppDataScope } from './SecureOAuthTokenStore';

export const GOOGLE_AUTHORIZE_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const DEFAULT_GOOGLE_OAUTH_REDIRECT_URI = 'ruvilo://oauth2redirect';

const REFRESH_SKEW_MS = 60_000;
const PKCE_VERIFIER_CHARSET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

export interface OAuthBrowserPort {
  openAuthSessionAsync(
    authUrl: string,
    redirectUri: string
  ): Promise<{ type: 'success'; url: string } | { type: 'cancel' | 'dismiss' | 'locked' }>;
}

export interface HttpResponseLike {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
  json?(): Promise<unknown>;
}

export type OAuthHttpPostFn = (
  url: string,
  options: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
  }
) => Promise<HttpResponseLike>;

const tokenEndpointResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number().int().positive().default(3600),
  token_type: z.string().optional(),
  scope: z.string().optional(),
});

function bytesToBase64Url(bytes: Uint8Array): string {
  const b64Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += b64Chars[(triplet >> 18) & 0x3f];
    out += b64Chars[(triplet >> 12) & 0x3f];
    if (i + 1 < bytes.length) out += b64Chars[(triplet >> 6) & 0x3f];
    if (i + 2 < bytes.length) out += b64Chars[triplet & 0x3f];
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeFormBody(fields: Record<string, string>): string {
  return Object.entries(fields)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

function parseCallbackParams(callbackUrl: string): Map<string, string> {
  const queryStart = callbackUrl.indexOf('?');
  const hashStart = callbackUrl.indexOf('#');
  const rawParts: string[] = [];
  if (queryStart >= 0) {
    const end = hashStart > queryStart ? hashStart : callbackUrl.length;
    rawParts.push(callbackUrl.slice(queryStart + 1, end));
  }
  if (hashStart >= 0) {
    rawParts.push(callbackUrl.slice(hashStart + 1));
  }
  const map = new Map<string, string>();
  for (const part of rawParts) {
    if (!part) continue;
    for (const pair of part.split('&')) {
      const eq = pair.indexOf('=');
      if (eq < 0) continue;
      const key = decodeURIComponent(pair.slice(0, eq).replace(/\+/g, ' '));
      const val = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
      map.set(key, val);
    }
  }
  return map;
}

export function resolveEnvGoogleOAuthConfig(): GoogleOAuthConfig {
  const clientIdRaw =
    typeof process !== 'undefined' && process.env
      ? process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID
      : undefined;
  const redirectRaw =
    typeof process !== 'undefined' && process.env
      ? process.env.EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI
      : undefined;
  return {
    clientId: clientIdRaw && clientIdRaw.trim().length > 0 ? clientIdRaw.trim() : null,
    redirectUri:
      redirectRaw && redirectRaw.trim().length > 0
        ? redirectRaw.trim()
        : DEFAULT_GOOGLE_OAUTH_REDIRECT_URI,
  };
}

/**
 * Google OAuth 2.0 Mobile PKCE client (`ADR-010`, `SEC-003`, `SEC-005`).
 * - Strictly requests `https://www.googleapis.com/auth/drive.appdata`.
 * - Zero `client_secret` stored or transmitted.
 * - Never modifies RUVILO local owner/business profiles.
 */
export class GoogleOAuthPkceClient implements GoogleOAuthSessionPort {
  private refreshPromise: Promise<string> | null = null;

  constructor(
    private readonly tokenStore: SecureOAuthTokenStore,
    private readonly crypto: NativeCryptoProvider,
    private readonly browser: OAuthBrowserPort,
    private readonly httpPost: OAuthHttpPostFn,
    private readonly config: GoogleOAuthConfig = resolveEnvGoogleOAuthConfig(),
    private readonly nowMs: () => number = () => Date.now()
  ) {}

  isClientConfigured(): boolean {
    return Boolean(this.config.clientId && this.config.clientId.trim().length > 0);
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
      hasRefreshToken: Boolean(stored.refreshToken),
      needsReauthReason: stored.needsReauthReason,
    };
  }

  async generatePkcePair(): Promise<{
    codeVerifier: string;
    codeChallenge: string;
    state: string;
  }> {
    const verifierBytes = await this.crypto.randomBytes(64);
    let codeVerifier = '';
    for (let i = 0; i < verifierBytes.length; i += 1) {
      codeVerifier += PKCE_VERIFIER_CHARSET[verifierBytes[i] % PKCE_VERIFIER_CHARSET.length];
    }
    const challengeDigest = await this.crypto.sha256(encodeUtf8(codeVerifier));
    const codeChallenge = bytesToBase64Url(challengeDigest);
    const stateBytes = await this.crypto.randomBytes(24);
    const state = bytesToBase64Url(stateBytes);
    return { codeVerifier, codeChallenge, state };
  }

  buildAuthorizationUrl(params: {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    state: string;
  }): string {
    const qs = encodeFormBody({
      client_id: params.clientId,
      redirect_uri: params.redirectUri,
      response_type: 'code',
      scope: GOOGLE_DRIVE_APPDATA_SCOPE,
      code_challenge: params.codeChallenge,
      code_challenge_method: 'S256',
      state: params.state,
      access_type: 'offline',
      prompt: 'consent',
    });
    return `${GOOGLE_AUTHORIZE_ENDPOINT}?${qs}`;
  }

  async connectInteractive(): Promise<OAuthConnectionState> {
    const clientId = this.requireClientId();
    const { codeVerifier, codeChallenge, state } = await this.generatePkcePair();
    const authUrl = this.buildAuthorizationUrl({
      clientId,
      redirectUri: this.config.redirectUri,
      codeChallenge,
      state,
    });

    const authResult = await this.browser.openAuthSessionAsync(authUrl, this.config.redirectUri);
    if (authResult.type !== 'success') {
      throw new BackupError('Google Drive authorization was cancelled before completion.');
    }

    const params = parseCallbackParams(authResult.url);
    const errParam = params.get('error');
    if (errParam) {
      const desc = params.get('error_description') ?? errParam;
      throw new BackupError(`Google Drive authorization denied: ${redactText(desc).slice(0, 140)}`);
    }

    const returnedState = params.get('state');
    if (!returnedState || returnedState !== state) {
      throw new BackupError(
        'OAuth state verification failed. Rejecting callback to prevent CSRF.'
      );
    }

    const code = params.get('code');
    if (!code || !code.trim()) {
      throw new BackupError('Google Drive authorization callback did not include an auth code.');
    }

    const exchanged = await this.exchangeAuthorizationCode({
      clientId,
      code: code.trim(),
      codeVerifier,
      redirectUri: this.config.redirectUri,
    });
    const grantedScope = validateGrantedAppDataScope(exchanged.scope);

    const existing = await this.tokenStore.read();
    const expiresAtMs = this.nowMs() + exchanged.expires_in * 1000;
    await this.tokenStore.save({
      accessToken: exchanged.access_token,
      refreshToken: exchanged.refresh_token ?? existing?.refreshToken ?? null,
      tokenType: 'Bearer',
      expiresAtMs,
      scope: grantedScope,
      status: 'CONNECTED',
      needsReauthReason: null,
      updatedAtUtc: new Date(this.nowMs()).toISOString(),
    });

    Logger.info('GoogleOAuth', 'Connected Google Drive appDataFolder via OAuth PKCE.');
    return this.getConnectionDetails();
  }

  async getValidAccessToken(): Promise<string> {
    const stored = await this.tokenStore.read();
    if (!stored) {
      throw new BackupError(
        'Google Drive is not connected. Connect your Google account in Backup settings.'
      );
    }
    if (stored.status === 'NEEDS_REAUTH') {
      throw new BackupError(
        stored.needsReauthReason ??
          'Google Drive access expired or was revoked. Reconnect your Google account.'
      );
    }

    if (stored.accessToken && this.nowMs() + REFRESH_SKEW_MS < stored.expiresAtMs) {
      return stored.accessToken;
    }

    if (!stored.refreshToken) {
      await this.markNeedsReauth('Google Drive session expired without a refresh token.');
      throw new BackupError('Google Drive session expired. Please reconnect your Google account.');
    }

    if (!this.refreshPromise) {
      this.refreshPromise = this.refreshAccessTokenLocked(stored.refreshToken).finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  async markNeedsReauth(reason = 'Google Drive authorization was revoked or expired.'): Promise<void> {
    await this.tokenStore.markNeedsReauth(redactText(reason), new Date(this.nowMs()).toISOString());
    Logger.warn('GoogleOAuth', 'Marked Google Drive connection as NEEDS_REAUTH.');
  }

  async disconnect(): Promise<void> {
    const stored = await this.tokenStore.read();
    if (stored) {
      const tokenToRevoke = stored.refreshToken ?? stored.accessToken;
      if (tokenToRevoke) {
        try {
          await this.httpPost(GOOGLE_REVOKE_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: encodeFormBody({ token: tokenToRevoke }),
          });
        } catch {
          // Best-effort remote revocation; local disconnection must work cleanly offline.
        }
      }
    }
    await this.tokenStore.clear();
    Logger.info('GoogleOAuth', 'Disconnected Google Drive account locally.');
  }

  private async refreshAccessTokenLocked(refreshToken: string): Promise<string> {
    const clientId = this.requireClientId();
    let res: HttpResponseLike;
    try {
      res = await this.httpPost(GOOGLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: encodeFormBody({
          client_id: clientId,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
      });
    } catch (err) {
      throw new BackupError(
        'Unable to reach Google authentication service while offline or unreachable.',
        err instanceof Error ? redactText(err.message) : undefined
      );
    }

    const rawText = await res.text();
    if (!res.ok) {
      const lower = rawText.toLowerCase();
      if (
        res.status === 400 ||
        res.status === 401 ||
        res.status === 403 ||
        lower.includes('invalid_grant') ||
        lower.includes('revoked') ||
        lower.includes('unauthorized_client')
      ) {
        await this.markNeedsReauth(
          'Google Drive access expired or was revoked. Reconnect Google Drive.'
        );
        throw new BackupError(
          'Google Drive access expired or was revoked. Reconnect Google Drive.'
        );
      }
      throw new BackupError(`Google token refresh failed with HTTP ${res.status}.`);
    }

    const parsed = this.parseTokenPayload(rawText);
    const grantedScope = validateGrantedAppDataScope(parsed.scope);
    await this.tokenStore.save({
      accessToken: parsed.access_token,
      refreshToken: parsed.refresh_token ?? refreshToken,
      tokenType: 'Bearer',
      expiresAtMs: this.nowMs() + parsed.expires_in * 1000,
      scope: grantedScope,
      status: 'CONNECTED',
      needsReauthReason: null,
      updatedAtUtc: new Date(this.nowMs()).toISOString(),
    });
    return parsed.access_token;
  }

  private async exchangeAuthorizationCode(params: {
    clientId: string;
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }) {
    let res: HttpResponseLike;
    try {
      res = await this.httpPost(GOOGLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: encodeFormBody({
          client_id: params.clientId,
          code: params.code,
          code_verifier: params.codeVerifier,
          redirect_uri: params.redirectUri,
          grant_type: 'authorization_code',
        }),
      });
    } catch (err) {
      throw new BackupError(
        'Network error while completing Google Drive OAuth token exchange.',
        err instanceof Error ? redactText(err.message) : undefined
      );
    }

    const rawText = await res.text();
    if (!res.ok) {
      throw new BackupError(`Google OAuth token exchange failed (HTTP ${res.status}).`);
    }
    return this.parseTokenPayload(rawText);
  }

  private parseTokenPayload(rawJson: string) {
    let rawObj: unknown;
    try {
      rawObj = JSON.parse(rawJson);
    } catch {
      throw new BackupError('Google OAuth server returned invalid JSON payload.');
    }
    const parsed = tokenEndpointResponseSchema.safeParse(rawObj);
    if (!parsed.success) {
      throw new BackupError('Google OAuth token response failed validation.');
    }
    return parsed.data;
  }

  private requireClientId(): string {
    const id = this.config.clientId?.trim();
    if (!id) {
      throw new ValidationError(
        'Google OAuth Client ID (EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID) is not configured in this build.'
      );
    }
    return id;
  }
}
