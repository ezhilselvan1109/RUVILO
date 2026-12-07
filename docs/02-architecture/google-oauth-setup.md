# Google Drive Android Authorization Configuration — RUVILO

- **Architecture Basis:** `ADR-010` (Revised `2026-12-07`), `SEC-003`, `SEC-005`
- **Target Platform:** Android (`com.ruvilo.app`)
- **Required Scope:** Strictly `https://www.googleapis.com/auth/drive.appdata` (`appDataFolder` hidden backup folder only)

---

## 1. Security Rules

1. **Zero `client_secret` in Source or APKs:** RUVILO uses native Android **Google Play Services `Identity.getAuthorizationClient`** tied directly to Android package `com.ruvilo.app` and its signing certificate SHA-1. Never commit or inject any OAuth `client_secret`.
2. **No Browser Redirects / Custom URI Schemes:** Google Auth Platform blocks custom URI scheme browser redirects for new Android OAuth clients. Native `AuthorizationClient` exchanges no browser redirect URL and requires zero `expo-web-browser` redirects.
3. **Minimal Scope & PII Discipline:** Requests strictly `https://www.googleapis.com/auth/drive.appdata` — no `openid`, `profile`, or `email` scopes.
4. **Hardware Token Storage:** Short-lived access tokens (`refreshToken: null`) are persisted exclusively in Android Keystore via `ExpoSecureStorageService` (`ruvilo.google_oauth.appdata.v1`), never in SQLite `application_settings` or logs. Renewal uses silent `authorizeDriveAppData(false)` when needed.

---

## 2. Google Cloud Console Setup Required for Live Drive QA / Release

1. In Google Cloud Console, enable the **Google Drive API**.
2. Configure **Google Auth Platform**:
   - **Branding:** App name `RUVILO`, User support & Developer contact email.
   - **Audience:** External (`Testing` with approved Gmail test users during QA, or `Production` for release).
   - **Data access:** Add strictly **`https://www.googleapis.com/auth/drive.appdata`**.
3. Create an **OAuth 2.0 Client ID** for **Android**:
   - **Package name:** `com.ruvilo.app`
   - **SHA-1 signing-certificate fingerprint:** matches your release/debug Android keystore (`5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` for `android/app/debug.keystore`).
4. Supply the public Android Client ID at build/bundle time via gitignored `.env` (template tracked in [.env.example](../../.env.example); never commit local `.env` or any `client_secret`):

```text
EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID=<your-public-google-oauth-client-id>.apps.googleusercontent.com
```

5. If `EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID` is unset at runtime, offline SQLite operations and all automated unit/integration tests continue unaffected, and Backup UI surfaces an explicit configuration notice without crashing.
