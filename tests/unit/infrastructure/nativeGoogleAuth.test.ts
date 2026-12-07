import fs from 'node:fs';
import path from 'node:path';
import { BackupError, ValidationError } from '@core/errors/AppError';
import type { SecureKeyStorePort } from '@database/types';
import { GOOGLE_DRIVE_APPDATA_SCOPE } from '@infra/google-drive/GoogleDriveClient';
import { GoogleDriveAppDataClient } from '@infra/google-drive/GoogleDriveAppDataClient';
import {
  NativeAndroidGoogleAuthClient,
  type NativeAndroidGoogleAuthPort,
} from '@infra/google-drive/NativeAndroidGoogleAuthClient';
import { GOOGLE_REVOKE_ENDPOINT } from '@infra/google-drive/GoogleOAuthPkceClient';
import {
  GOOGLE_OAUTH_TOKEN_STORAGE_KEY,
  SecureOAuthTokenStore,
} from '@infra/google-drive/SecureOAuthTokenStore';

jest.mock('react-native', () => ({
  NativeModules: {},
  Platform: { OS: 'android' },
}));

function createMemoryKeyStore(): SecureKeyStorePort {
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
  };
}

describe('NativeAndroidGoogleAuthClient & withGoogleDriveAuth Plugin Contracts (ADR-010)', () => {
  const ROOT = path.resolve(__dirname, '../../..');

  test('1. Plugin withGoogleDriveAuth enforces drive.appdata-only scope, zero PII/email, and zero client_secret', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')) as {
      expo: { plugins: unknown[] };
    };
    expect(appJson.expo.plugins).toContain('./plugins/withGoogleDriveAuth');

    const pluginSrc = fs.readFileSync(path.join(ROOT, 'plugins/withGoogleDriveAuth.js'), 'utf8');
    expect(pluginSrc).toContain('Identity.getAuthorizationClient');
    expect(pluginSrc).toContain(GOOGLE_DRIVE_APPDATA_SCOPE);
    expect(pluginSrc).not.toContain('userinfo.email');
    expect(pluginSrc).not.toContain('userinfo.profile');
    expect(pluginSrc).not.toContain('toGoogleSignInAccount');
    expect(pluginSrc).not.toMatch(/client_secret\s*[:=]/i);
  });

  test('2. Authorizes strictly with drive.appdata, persists Keystore token without refreshToken, and validates scope', async () => {
    const keyStore = createMemoryKeyStore();
    const tokenStore = new SecureOAuthTokenStore(keyStore);
    let now = 1_700_000_000_000;

    const nativePort: NativeAndroidGoogleAuthPort = {
      isPlayServicesAvailable: jest.fn(async () => true),
      authorizeDriveAppData: jest.fn(async () => ({
        accessToken: 'ya29.native-access-token',
        grantedScopes: [GOOGLE_DRIVE_APPDATA_SCOPE],
      })),
      clearToken: jest.fn(async () => true),
    };
    const httpPost = jest.fn(async () => ({ ok: true, status: 200, text: async () => '' }));

    const client = new NativeAndroidGoogleAuthClient(
      tokenStore,
      nativePort,
      httpPost,
      '176651374044-1vp7bir82r2a1trldfkmeqe6ss6bvm44.apps.googleusercontent.com',
      () => now
    );

    expect(client.isClientConfigured()).toBe(true);
    expect(await client.getConnectionStatus()).toBe('DISCONNECTED');

    const details = await client.connectInteractive();
    expect(details.status).toBe('CONNECTED');
    expect(details.scope).toBe(GOOGLE_DRIVE_APPDATA_SCOPE);
    expect(details.hasRefreshToken).toBe(false);
    expect(nativePort.authorizeDriveAppData).toHaveBeenCalledWith(true);

    const rawStored = JSON.parse((await keyStore.getItemAsync(GOOGLE_OAUTH_TOKEN_STORAGE_KEY))!);
    expect(rawStored.refreshToken).toBeNull();
    expect(rawStored.authMode).toBe('NATIVE_PLAY_SERVICES');

    expect(await client.getValidAccessToken()).toBe('ya29.native-access-token');

    // Rejects broad drive scope if ever returned unexpectedly
    (nativePort.authorizeDriveAppData as jest.Mock).mockResolvedValueOnce({
      accessToken: 'ya29.bad-scope',
      grantedScopes: [GOOGLE_DRIVE_APPDATA_SCOPE, 'https://www.googleapis.com/auth/drive.file'],
    });
    await expect(client.connectInteractive()).rejects.toThrow(BackupError);

    // Requires configured client ID
    const unconfigured = new NativeAndroidGoogleAuthClient(tokenStore, nativePort, httpPost, null);
    await expect(unconfigured.connectInteractive()).rejects.toThrow(ValidationError);

    // Advances time past expiry -> silent renewal via AuthorizationClient.authorize(false) without refreshToken
    now += 55 * 60_000;
    (nativePort.authorizeDriveAppData as jest.Mock).mockResolvedValueOnce({
      accessToken: 'ya29.renewed-token',
      grantedScopes: [GOOGLE_DRIVE_APPDATA_SCOPE],
    });
    const [r1, r2] = await Promise.all([client.getValidAccessToken(), client.getValidAccessToken()]);
    expect(r1).toBe('ya29.renewed-token');
    expect(r2).toBe('ya29.renewed-token');
    expect(nativePort.clearToken).toHaveBeenCalledWith('ya29.native-access-token');
    expect(nativePort.authorizeDriveAppData).toHaveBeenLastCalledWith(false);
  });

  test('3. Handles cancellation, silent consent-required NEEDS_REAUTH, 401 retry-once, and offline-safe disconnect revocation', async () => {
    const tokenStore = new SecureOAuthTokenStore(createMemoryKeyStore());
    let now = 1_700_000_000_000;

    const nativePort: NativeAndroidGoogleAuthPort = {
      isPlayServicesAvailable: jest.fn(async () => true),
      authorizeDriveAppData: jest.fn(async () => {
        throw Object.assign(new Error('Cancelled'), { code: 'E_CANCELLED' });
      }),
      clearToken: jest.fn(async () => true),
    };
    const httpPost = jest.fn(async () => ({ ok: true, status: 200, text: async () => '' }));

    const client = new NativeAndroidGoogleAuthClient(
      tokenStore,
      nativePort,
      httpPost,
      'test-client.apps.googleusercontent.com',
      () => now
    );

    await expect(client.connectInteractive()).rejects.toThrow(/cancelled/i);

    // Authorize cleanly then test 401 silent renewal via GoogleDriveAppDataClient
    (nativePort.authorizeDriveAppData as jest.Mock)
      .mockResolvedValueOnce({
        accessToken: 'ya29.stale-tok',
        grantedScopes: [GOOGLE_DRIVE_APPDATA_SCOPE],
      })
      .mockResolvedValueOnce({
        accessToken: 'ya29.fresh-tok',
        grantedScopes: [GOOGLE_DRIVE_APPDATA_SCOPE],
      });
    await client.connectInteractive();

    let calls = 0;
    const driveClient = new GoogleDriveAppDataClient(
      client,
      {
        async request({ headers }) {
          calls += 1;
          if (calls === 1) {
            expect(headers?.Authorization).toBe('Bearer ya29.stale-tok');
            return {
              ok: false,
              status: 401,
              getHeader: () => null,
              text: async () => 'Invalid Credentials',
              bytes: async () => new Uint8Array(),
            };
          }
          expect(headers?.Authorization).toBe('Bearer ya29.fresh-tok');
          return {
            ok: true,
            status: 200,
            getHeader: () => null,
            text: async () => JSON.stringify({ files: [] }),
            bytes: async () => new Uint8Array(),
          };
        },
      },
      {
        getFileSize: async () => 0,
        readSlice: async () => new Uint8Array(),
        writeBytesAtomic: async () => undefined,
      }
    );

    await expect(driveClient.listBackups()).resolves.toEqual([]);
    expect(calls).toBe(2);

    // Disconnect revokes server-side token best-effort + clears native token + wipes Keystore even if offline
    httpPost.mockRejectedValueOnce(new Error('Network offline'));
    await client.disconnect();
    expect(httpPost).toHaveBeenCalledWith(
      GOOGLE_REVOKE_ENDPOINT,
      expect.objectContaining({
        method: 'POST',
        body: 'token=ya29.fresh-tok',
      })
    );
    expect(nativePort.clearToken).toHaveBeenCalledWith('ya29.fresh-tok');
    expect(await client.getConnectionStatus()).toBe('DISCONNECTED');

    // Silent expiration when user revoked consent transitions cleanly to NEEDS_REAUTH
    (nativePort.authorizeDriveAppData as jest.Mock).mockResolvedValueOnce({
      accessToken: 'ya29.will-expire',
      grantedScopes: [GOOGLE_DRIVE_APPDATA_SCOPE],
    });
    await client.connectInteractive();
    now += 55 * 60_000;
    (nativePort.authorizeDriveAppData as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('Consent needed'), { code: 'E_NEEDS_REAUTH' })
    );
    await expect(client.getValidAccessToken()).rejects.toThrow(/Reconnect Google Drive/i);
    expect(await client.getConnectionStatus()).toBe('NEEDS_REAUTH');
  });
});
