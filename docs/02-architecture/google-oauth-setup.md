# Google OAuth 2.0 Mobile PKCE Configuration — RUVILO

- **Architecture Basis:** `ADR-010`, `SEC-003`, `SEC-005`
- **Target Platform:** Android (`com.ruvilo.app`)
- **Required Scope:** Strictly `https://www.googleapis.com/auth/drive.appdata` (`appDataFolder` hidden backup folder only)

---

## 1. Security Rules

1. **Zero `client_secret` in Source or APKs:** RUVILO uses an OAuth 2.0 public mobile/installed client with **PKCE (`S256`)** only. Never commit or inject any OAuth `client_secret`.
2. **Never Used for Local Login:** Google OAuth authorizes `appDataFolder` backup/restore only and never authenticates RUVILO local owner/business profiles.
3. **Hardware Token Storage:** Access and refresh tokens are stored exclusively in Android Keystore via `ExpoSecureStorageService` (`ruvilo.google_oauth.appdata.v1`), never in SQLite `application_settings` or logs.

---

## 2. Google Cloud Console Setup Required for Live Drive QA / Release

To enable live interactive Google sign-in on Android builds:

1. In Google Cloud Console, enable the **Google Drive API**.
2. Configure the **OAuth Consent Screen**:
   - Application Name: `RUVILO`
   - Authorized Scope: `https://www.googleapis.com/auth/drive.appdata`
3. Create an **OAuth 2.0 Client ID** for **Android** in Google Cloud Console:
   - **Package name:** `com.ruvilo.app`
   - **SHA-1 signing-certificate fingerprint:** matches your release/debug Android keystore (`5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` for `android/app/debug.keystore`).
   - **Required Google Cloud Console Setting for Expo Browser PKCE:** Open **Advanced settings** on the Android OAuth Client ID and toggle **"Enable custom URI scheme"** ON. Without this enabled in Google Cloud Console, Google's OAuth authorization endpoint rejects all browser-based Android redirects with **`Error 400: invalid_request` (`Custom URI scheme is not enabled for your Android client`)**.
   - **Redirect URI Format Rule:** Google OAuth 2.0 Policy (`#secure-response-handling`) **rejects arbitrary custom schemes** such as `ruvilo://oauth2redirect` for Android OAuth Client IDs (`Error 400: invalid_request`). Even with custom URI schemes enabled, Google requires either:
     - the reversed Client ID scheme: `com.googleusercontent.apps.<CLIENT_PREFIX>:/oauth2redirect` (single `:/`), **OR**
     - the package-scoped scheme: `com.ruvilo.app:/oauth2redirect`.
     Ensure `app.json` `"scheme"` and Android `<intent-filter>` include the exact scheme chosen via `EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI`.
4. Supply the public client ID at build/bundle time via gitignored `.env` (template tracked in `.env.example`; never commit local `.env` or any `client_secret`):

```text
EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID=<your-public-google-oauth-client-id>.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI=com.ruvilo.app:/oauth2redirect
```

5. If `EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID` is unset at runtime, offline SQLite operations and all automated unit/integration tests continue unaffected, and Backup UI surfaces an explicit configuration/offline notice without crashing.
