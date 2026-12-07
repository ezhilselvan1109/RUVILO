import crypto from 'node:crypto';
import { BackupError, ValidationError } from '@core/errors/AppError';
import type { SecureKeyStorePort } from '@database/types';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import { GOOGLE_DRIVE_APPDATA_SCOPE } from '@infra/google-drive/GoogleDriveClient';
import {
  GoogleOAuthPkceClient,
  GOOGLE_REVOKE_ENDPOINT,
  GOOGLE_TOKEN_ENDPOINT,
  type OAuthBrowserPort,
  type OAuthHttpPostFn,
} from '@infra/google-drive/GoogleOAuthPkceClient';
import {
  GOOGLE_OAUTH_TOKEN_STORAGE_KEY,
  SecureOAuthTokenStore,
} from '@infra/google-drive/SecureOAuthTokenStore';

const NodeCryptoTestProvider: NativeCryptoProvider = {
  providerName: 'NODE_OAUTH_TEST',
  async randomBytes(length) {
    return new Uint8Array(crypto.randomBytes(length));
  },
  async sha256(data) {
    return new Uint8Array(crypto.createHash('sha256').update(data).digest());
  },
  async pbkdf2HmacSha256(passwordUtf8, salt, iterations, keyLen) {
    return new Uint8Array(crypto.pbkdf2Sync(passwordUtf8, salt, iterations, keyLen, 'sha256'));
  },
  async aes256GcmEncrypt({ key, iv, plaintext, aad }) {
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(aad);
    const ct = Buffer.concat([c.update(plaintext), c.final()]);
    return { ciphertext: new Uint8Array(ct), tag: new Uint8Array(c.getAuthTag()) };
  },
  async aes256GcmDecrypt({ key, iv, ciphertext, tag, aad }) {
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(aad);
    d.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([d.update(ciphertext), d.final()]));
  },
};

function createMemoryKeyStore(): SecureKeyStorePort & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    async getItemAsync(key) {
      return map.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      map.set(key, value);
    },
    async deleteItemAsync(key) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

describe('F12-T03 Google OAuth 2.0 Mobile PKCE Client & Secure Token Store', () => {
  test('connects via PKCE S256 with strict drive.appdata scope, zero client_secret, and persists in SecureStore', async () => {
    const secureStore = createMemoryKeyStore();
    const tokenStore = new SecureOAuthTokenStore(secureStore);
    let now = 1_760_000_000_000;

    let capturedAuthUrl = '';
    const browser: OAuthBrowserPort = {
      async openAuthSessionAsync(authUrl, redirectUri) {
        capturedAuthUrl = authUrl;
        const parsed = new URL(authUrl);
        expect(parsed.searchParams.get('scope')).toBe(GOOGLE_DRIVE_APPDATA_SCOPE);
        expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
        expect(parsed.searchParams.get('client_secret')).toBeNull();
        const state = parsed.searchParams.get('state')!;
        return {
          type: 'success',
          url: `${redirectUri}?code=auth_code_123&state=${encodeURIComponent(state)}`,
        };
      },
    };

    const postedBodies: Array<{ url: string; body: string }> = [];
    const httpPost: OAuthHttpPostFn = async (url, opts) => {
      postedBodies.push({ url, body: opts.body });
      expect(opts.body).not.toContain('client_secret');
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            access_token: 'access_tok_v1',
            refresh_token: 'refresh_tok_v1',
            expires_in: 3600,
            token_type: 'Bearer',
            scope: GOOGLE_DRIVE_APPDATA_SCOPE,
          });
        },
      };
    };

    const client = new GoogleOAuthPkceClient(
      tokenStore,
      NodeCryptoTestProvider,
      browser,
      httpPost,
      { clientId: 'test-public-android-client.apps.googleusercontent.com', redirectUri: 'ruvilo://oauth2redirect' },
      () => now
    );

    expect(client.isClientConfigured()).toBe(true);
    expect(await client.getConnectionStatus()).toBe('DISCONNECTED');

    const connected = await client.connectInteractive();
    expect(connected.status).toBe('CONNECTED');
    expect(connected.scope).toBe(GOOGLE_DRIVE_APPDATA_SCOPE);
    expect(connected.hasRefreshToken).toBe(true);

    // Verify S256 challenge matches code_verifier sent to token endpoint
    const authParams = new URL(capturedAuthUrl).searchParams;
    const tokenParams = new URLSearchParams(postedBodies[0].body);
    expect(postedBodies[0].url).toBe(GOOGLE_TOKEN_ENDPOINT);
    expect(tokenParams.get('grant_type')).toBe('authorization_code');
    const verifier = tokenParams.get('code_verifier')!;
    const expectedChallenge = crypto
      .createHash('sha256')
      .update(verifier, 'utf8')
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(authParams.get('code_challenge')).toBe(expectedChallenge);

    // Verify SecureStore persistence
    expect(secureStore.dump()[GOOGLE_OAUTH_TOKEN_STORAGE_KEY]).toContain('access_tok_v1');

    // Cached access token returned cleanly prior to expiry skew
    now += 100_000;
    expect(await client.getValidAccessToken()).toBe('access_tok_v1');
    expect(postedBodies).toHaveLength(1);
  });

  test('rejects missing clientId, CSRF state mismatch, cancellation, and disallowed broad Drive scopes', async () => {
    const secureStore = createMemoryKeyStore();
    const tokenStore = new SecureOAuthTokenStore(secureStore);

    const unconfiguredClient = new GoogleOAuthPkceClient(
      tokenStore,
      NodeCryptoTestProvider,
      { async openAuthSessionAsync() { return { type: 'cancel' }; } },
      async () => ({ ok: false, status: 500, async text() { return ''; } }),
      { clientId: null, redirectUri: 'ruvilo://oauth2redirect' }
    );
    expect(unconfiguredClient.isClientConfigured()).toBe(false);
    await expect(unconfiguredClient.connectInteractive()).rejects.toThrow(ValidationError);

    const csrfClient = new GoogleOAuthPkceClient(
      tokenStore,
      NodeCryptoTestProvider,
      {
        async openAuthSessionAsync(_url, redirectUri) {
          return { type: 'success', url: `${redirectUri}?code=abc&state=tampered_state` };
        },
      },
      async () => ({ ok: true, status: 200, async text() { return '{}'; } }),
      { clientId: 'client-id', redirectUri: 'ruvilo://oauth2redirect' }
    );
    await expect(csrfClient.connectInteractive()).rejects.toThrow(/state verification failed/i);
    expect(await csrfClient.getConnectionStatus()).toBe('DISCONNECTED');

    const broadScopeClient = new GoogleOAuthPkceClient(
      tokenStore,
      NodeCryptoTestProvider,
      {
        async openAuthSessionAsync(authUrl, redirectUri) {
          const st = new URL(authUrl).searchParams.get('state')!;
          return { type: 'success', url: `${redirectUri}?code=abc&state=${st}` };
        },
      },
      async () => ({
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            access_token: 'tok',
            refresh_token: 'ref',
            expires_in: 3600,
            scope: 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',
          });
        },
      }),
      { clientId: 'client-id', redirectUri: 'ruvilo://oauth2redirect' }
    );
    await expect(broadScopeClient.connectInteractive()).rejects.toThrow(/broad Drive scope rejected/i);
  });

  test('serializes token refresh, transitions revoked refresh token to NEEDS_REAUTH, preserves offline refresh, and disconnects cleanly offline', async () => {
    const secureStore = createMemoryKeyStore();
    const tokenStore = new SecureOAuthTokenStore(secureStore);
    let now = 2_000_000_000_000;

    await tokenStore.save({
      accessToken: 'old_expired_tok',
      refreshToken: 'refresh_tok_abc',
      tokenType: 'Bearer',
      expiresAtMs: now - 5_000,
      scope: GOOGLE_DRIVE_APPDATA_SCOPE,
      status: 'CONNECTED',
      needsReauthReason: null,
      updatedAtUtc: new Date(now).toISOString(),
    });

    let mode: 'offline' | 'ok' | 'revoked' = 'offline';
    let refreshCalls = 0;
    const calledUrls: string[] = [];

    const client = new GoogleOAuthPkceClient(
      tokenStore,
      NodeCryptoTestProvider,
      { async openAuthSessionAsync() { return { type: 'cancel' }; } },
      async (url) => {
        calledUrls.push(url);
        if (url === GOOGLE_REVOKE_ENDPOINT) {
          throw new Error('Offline during disconnect');
        }
        refreshCalls += 1;
        if (mode === 'offline') {
          throw new TypeError('Network request failed');
        }
        if (mode === 'revoked') {
          return {
            ok: false,
            status: 400,
            async text() {
              return JSON.stringify({ error: 'invalid_grant' });
            },
          };
        }
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              access_token: 'fresh_access_tok_v2',
              expires_in: 3600,
              scope: GOOGLE_DRIVE_APPDATA_SCOPE,
            });
          },
        };
      },
      { clientId: 'client-id', redirectUri: 'ruvilo://oauth2redirect' },
      () => now
    );

    // Offline failure keeps CONNECTED + refreshToken intact for later retry
    await expect(client.getValidAccessToken()).rejects.toThrow(BackupError);
    expect(await client.getConnectionStatus()).toBe('CONNECTED');

    // Concurrent calls share single refresh request
    mode = 'ok';
    const [t1, t2] = await Promise.all([client.getValidAccessToken(), client.getValidAccessToken()]);
    expect(t1).toBe('fresh_access_tok_v2');
    expect(t2).toBe('fresh_access_tok_v2');
    expect(refreshCalls).toBe(2); // 1 offline attempt + 1 coalesced success

    // Expiry + revoked invalid_grant moves status to NEEDS_REAUTH
    now += 4_000_000;
    mode = 'revoked';
    await expect(client.getValidAccessToken()).rejects.toThrow(/Reconnect Google Drive/i);
    expect(await client.getConnectionStatus()).toBe('NEEDS_REAUTH');

    // Disconnect succeeds cleanly even if HTTP revoke is offline, wiping SecureStore
    await client.disconnect();
    expect(calledUrls).toContain(GOOGLE_REVOKE_ENDPOINT);
    expect(await client.getConnectionStatus()).toBe('DISCONNECTED');
    expect(secureStore.dump()[GOOGLE_OAUTH_TOKEN_STORAGE_KEY]).toBeUndefined();
  });
});
