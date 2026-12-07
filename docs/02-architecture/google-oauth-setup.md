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
3. Create an **OAuth 2.0 Client ID** for **Android** (or native mobile PKCE client supporting custom scheme `ruvilo://oauth2redirect` / Android package `com.ruvilo.app`):
   - **Package name:** `com.ruvilo.app`
   - **SHA-1 signing-certificate fingerprint:** matches your release/debug Android keystore.
   - *(If using Google's Android OAuth client reverse-ID redirect, override `EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI=com.googleusercontent.apps.<PREFIX>:/oauth2redirect/google`; otherwise default `ruvilo://oauth2redirect` matches `app.json` `"scheme": "ruvilo"`.)*
4. Supply the public client ID at build/bundle time via environment variables (never commit real production credentials if restricted by release ops):

```text
EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID=<your-public-google-oauth-client-id>.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI=ruvilo://oauth2redirect
```

5. If `EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID` is unset at runtime, offline SQLite operations and all automated unit/integration tests continue unaffected, and Backup UI surfaces an explicit configuration/offline notice without crashing.
