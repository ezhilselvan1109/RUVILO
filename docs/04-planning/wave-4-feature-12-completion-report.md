# RUVILO — Wave 4 Feature 12 (`W4-F12`: Google Drive Backup & Restore) Completion Report

- **Date:** `2026-12-07`
- **Branch:** `dev`
- **Scope:** Wave 4 Feature 12 — **Google Drive Backup & Restore (`SCR-24`, `SCR-25`, `SCR-26`, `SCR-28`, `SCR-01` Restore Entry, `SCR-27` Navigation Link)**
- **Tasks Covered:** `F12-T01` through `F12-T10` (`COMPLETED` pending Final Project Owner Acceptance)
- **Database Schema Version:** `v3` (`LATEST_SCHEMA_VERSION === 3`; zero schema/migration modifications)
- **Prior Risk Closure:** **`F7-REV-003`** (`schema v2 -> v3` restore & migration verification) **`CLOSED`**
- **Hardware Deferral Retained:** **`STEP-7.7`** (Physical Device A -> Device B transfer/restore) remains honestly **`DEFERRED`** pending availability of a second physical Android handset

---

## 1. Executive Summary

Wave 4 Feature 12 (`W4-F12`) delivers end-to-end encrypted, portable, zero-knowledge Google Drive backup and replacement-device restore cleanly on top of RUVILO's offline-first SQLCipher (`schema v3`) architecture (`ADR-003`, `ADR-010`, `ADR-011`, `OD-008`, `OD-013`, `ARCH-FIX-001` §G–H).

SQLite remains the primary local operational database on device; Google Drive's app-private `appDataFolder` stores `.rvbak` (`RVBAK2`) encrypted snapshots exclusively—never serving live queries or multi-device synchronization.

---

## 2. Sequential Commit & Task Ledger (`dev`)

| Task | Description | Commit (`dev`) | Status |
|---|---|---|---|
| `F12-T01` | Existing backup foundation audit & 10-task W4-F12 plan | `f8dda97` | `COMPLETED` |
| `F12-T02` | Close `F7-REV-003` (`v2 -> v3` restore + migration failure rollback test) | `22b5451` | `COMPLETED` |
| `F12-T03` | Google OAuth 2.0 PKCE (`drive.appdata`, Keystore tokens, zero `client_secret`) | `a64c90d` | `COMPLETED` |
| `F12-T04` | Google Drive `appDataFolder` REST v3 resumable upload & download client | `8de7e59` | `COMPLETED` |
| `F12-T05` | `fflate` ZIP archive service + `VACUUM INTO` / `PRAGMA rekey` + `RunBackupPipeline` | `486fd4f` | `COMPLETED` |
| `F12-T06` | `BackupCredentialVaultService`, `BackupPreferencesRepository`, `WorkManager` scheduler & DI | `f1ffc0a` | `COMPLETED` |
| `F12-T07` | 24-step atomic `ExecuteDriveRestoreUseCase`, `RestoreStateStore` & boot rollback | `d76940a` | `COMPLETED` |
| `F12-T08` | `SCR-24`, `SCR-25`, `SCR-26`, `SCR-28`, `SCR-01` & `SCR-27` UI + navigation + `FLAG_SECURE` | `02b4729` | `COMPLETED` |
| `F12-T09` | Comprehensive policy, failure-injection, fail-closed crypto & secret-redaction audit | `c24e401` | `COMPLETED` |
| `F12-T10` | Clean Android Release APK build, OPPO A16 physical QA, docs sync & completion report | Pending F12-T10 commit | `COMPLETED` |

---

## 3. Architecture & Implemented Files

### Domain Layer (Zero Framework/IO Imports)
- [backupManifestPolicy.ts](../../src/features/backup/domain/backupManifestPolicy.ts): Typed manifest Zod schema, `assertSafeArchiveEntryPath` traversal blocker, recovery passphrase strength policy (`>= 8` chars with letter + number/symbol), 256-bit recovery key grouping/normalization, and `OD-008` `isBackupOlderThanLocal()` comparison.
- [backupSchedulePolicy.ts](../../src/features/backup/domain/backupSchedulePolicy.ts): Best-effort `DAILY` / `WEEKLY` cadence intervals, Wi-Fi constraint checks, dirty mutation cursor skipping (`SKIPPED_NO_CHANGES`), revoked auth (`NEEDS_REAUTH`) / credential (`NEEDS_CREDENTIALS`) gating, and `isForegroundCatchUpDue()`.

### Infrastructure: Google OAuth PKCE & Drive `appDataFolder` (`ADR-010`)
- [GoogleDriveClient.ts](../../src/infrastructure/google-drive/GoogleDriveClient.ts): Contracts enforcing strict `https://www.googleapis.com/auth/drive.appdata`.
- [SecureOAuthTokenStore.ts](../../src/infrastructure/google-drive/SecureOAuthTokenStore.ts): Keystore token persistence + granted scope check + needs-reauth state.
- [GoogleOAuthPkceClient.ts](../../src/infrastructure/google-drive/GoogleOAuthPkceClient.ts): Mobile PKCE (`S256`) + CSRF `state` enforcement, coalesced concurrent token refresh, token revocation / disconnect, and zero embedded `client_secret`.
- [ExpoOAuthBrowserTransport.ts](../../src/infrastructure/google-drive/ExpoOAuthBrowserTransport.ts): Expo `WebBrowser` / `Crypto` / `fetch` adapters (`"scheme": "ruvilo"` in `app.json`).
- [GoogleDriveAppDataClient.ts](../../src/infrastructure/google-drive/GoogleDriveAppDataClient.ts) & [ExpoDriveTransport.ts](../../src/infrastructure/google-drive/ExpoDriveTransport.ts): Paginated `spaces=appDataFolder` listing with `appProperties`, chunked `uploadType=resumable` (`256 KiB` aligned) blocking plaintext `SQLite format 3\0` uploads, atomic media downloads, and typed `401`/`403` (`NEEDS_REAUTH` vs `storageQuotaExceeded`) / offline mapping.

### Storage, Packaging, Snapshots & Scheduler
- [ZipArchiveService.ts](../../src/features/backup/services/ZipArchiveService.ts): `fflate` Deflate packaging (`manifest.json`, `ruvilo_snapshot.db`, `attachments/`) + path-traversal validation + SHA-256 verification.
- [ExpoSqliteBackupSnapshotAdapter.ts](../../src/features/backup/services/ExpoSqliteBackupSnapshotAdapter.ts): WAL-consistent `VACUUM INTO` export + SQLCipher `PRAGMA rekey` to portable archive key + staging/live DB swap prep (`WAL`/`SHM` cleanup).
- [SqliteBackupMetadataCollector.ts](../../src/features/backup/services/SqliteBackupMetadataCollector.ts) & [ExpoBackupPipelineIoAdapter.ts](../../src/features/backup/services/ExpoBackupPipelineIoAdapter.ts): Multi-table row counts, latest local mutation timestamp, and chunked disk stream readers/writers.
- [BackupPreferencesRepository.ts](../../src/features/backup/repositories/BackupPreferencesRepository.ts) & [BackupHistoryRepository.ts](../../src/features/backup/repositories/BackupHistoryRepository.ts): `application_settings` schedule persistence, `getLastSucceeded()`, and interrupted run cleanup (`markStaleInProgressAsFailed`).
- [BackupCredentialVaultService.ts](../../src/features/backup/services/BackupCredentialVaultService.ts): PBKDF2-HMAC-SHA256 (`600,000` iterations) verifier + Hardware Keystore cached credentials + rotation & passphrase-gated recovery key reveal.
- [AndroidBackgroundBackupScheduler.ts](../../src/features/backup/services/AndroidBackgroundBackupScheduler.ts): `expo-background-task` (Android WorkManager) + `expo-task-manager` + `expo-network` Wi-Fi constraint inspection.
- [FileSystemPort.ts](../../src/infrastructure/storage/FileSystemPort.ts), [ExpoFileSystemAdapter.ts](../../src/infrastructure/storage/ExpoFileSystemAdapter.ts), and [RestoreStateStore.ts](../../src/infrastructure/storage/RestoreStateStore.ts): Persistent `restore_state.json` crash recovery with `ROLLBACK_PENDING`, SHA-256 safety verification, DB + attachments + sidecar rollback, and `ENOSPC` safety preservation.

### Use Cases & DI Wiring
- [RunBackupPipeline.ts](../../src/features/backup/use-cases/RunBackupPipeline.ts) & [BackupManagementUseCases.ts](../../src/features/backup/use-cases/BackupManagementUseCases.ts): `ConfigureRecoveryCredentialsUseCase`, `RunManualBackupUseCase`, `BackupPreferencesAndHistoryUseCase` (manual backup, automatic checks, foreground catch-up, retry).
- [ExecuteDriveRestoreUseCase.ts](../../src/features/restore/use-cases/ExecuteDriveRestoreUseCase.ts): Two-phase `stageAndVerifyBackup` (download, decrypt, checksums, `OD-008` comparison — zero live mutation) -> `confirmAndApplyRestore` (safety copy, `restore_state.json` marker, atomic DB+attachments swap, `PRAGMA rekey`, forward `MigrationRunner`, `PRAGMA foreign_key_check`, sanity read, marker cleanup, `reinitializeAppContainer()`).
- [container.ts](../../src/app/container.ts) & [SecurityAndSettingsUseCases.ts](../../src/features/settings/use-cases/SecurityAndSettingsUseCases.ts): Full DI wiring + `inspectRecoveryBootDiagnostics()`, `rolledBackOnStartup`, and SecureStore backup/OAuth key wipe on Danger Zone workspace reset.

### Presentation Layer (`SCR-24`, `SCR-25`, `SCR-26`, `SCR-28`, `SCR-01`, `SCR-27`)
- [BackupRestoreHubScreen.tsx](../../src/features/backup/screens/BackupRestoreHubScreen.tsx) (`SCR-24`)
- [RecoveryCredentialsScreen.tsx](../../src/features/backup/screens/RecoveryCredentialsScreen.tsx) (`SCR-26` + `useFlagSecureScreen`)
- [DriveRestoreFlowScreen.tsx](../../src/features/restore/screens/DriveRestoreFlowScreen.tsx) (`SCR-25` + `useFlagSecureScreen` + `OD-008` warning + `BackHandler` lock during active swap)
- [RestoreRecoveryDiagnosticScreen.tsx](../../src/features/restore/screens/RestoreRecoveryDiagnosticScreen.tsx) (`SCR-28` + redacted `Share`)
- Wired in [types.ts](../../src/navigation/types.ts), [RootNavigator.tsx](../../src/navigation/RootNavigator.tsx), [WorkspaceShellScreen.tsx](../../src/navigation/WorkspaceShellScreen.tsx), [OnboardingScreen.tsx](../../src/features/owner/screens/OnboardingScreen.tsx), [SettingsHubScreen.tsx](../../src/features/settings/screens/SettingsHubScreen.tsx), and [DatabaseProvider.tsx](../../src/app/providers/DatabaseProvider.tsx).

---

## 4. Verification Summary

### Automated Checks (Post-Implementation & Pre-APK)
- `npm run typecheck` (`tsc --noEmit`): **`0` errors**
- `npm run lint` (`eslint "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"`): **`0` errors, `0` warnings**
- `npx jest --runInBand`: **`59/59` suites passed, `259/259` tests passed** (`backupPolicies.test.ts`, `backupRestoreScreensUi.test.tsx`, `backupRestoreSecurityAudit.test.ts`, `backupUseCasesAndScheduler.test.ts`, `atomicRestoreAndCrashRecovery.test.ts`, `fullBackupPipeline.test.ts`, `v2ToV3RestoreMigration.test.ts`, `googleOAuthPkce.test.ts`, `googleDriveAppDataClient.test.ts`, `quickCryptoAndStreaming.test.ts`, plus full existing Waves 1–4 regression).
- `npx expo install --check`: **`Dependencies are up to date`**

### Android Release Build (`arm64-v8a`)
- Clean prebuild: `npx expo prebuild --platform android --clean` (`EXIT=0`)
- Release Gradle build: `.\gradlew.bat assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a` (`ANDROID_HOME=R:\`, `BUILD SUCCESSFUL`)
- Output APK: `android/app/build/outputs/apk/release/app-release.apk`
- **File Size:** **`48,130,552` bytes**
- **SHA-256:** **`2846DE1434FABB30DA35B00115422A365971C0B95AEFDF9A80FA06F1E7EC5BDF`**

### Physical Device QA — OPPO A16 (`CPH2269`, Android `12` / API `31`, Serial `LRDYR8SKTW6HFE4D`)
- Installed via `adb -s LRDYR8SKTW6HFE4D install -r` (`Performing Streamed Install -> Success`).
- Cold launch `am start -W`: `Status: ok`, `LaunchState: COLD`, `TotalTime: 4272 ms`.
- Verified **strictly read-only** (zero mutations to existing `Beta` financial ledger):
  - `More` (`SettingsHubScreen`): Confirmed `SQLCipher Engine: 4.7.0 community`, `Database Schema: v3`, `Crypto Provider: REACT_NATIVE_QUICK_CRYPTO_NITRO`, and `Google Drive Backup & Restore (Not Connected)` row ([w4_f12_settings_backup_entry.png](../03-ui-ux/device-verification/w4_f12_settings_backup_entry.png), `491,268` B).
  - `SCR-24` (`BackupRestoreHubScreen`): Confirmed `drive.appdata` & `RVBAK2` disclosures, honest `OAuth Client ID Required` banner, `Recovery Passphrase Required`, schedule controls, empty `backup_history`, and diagnostics entry ([w4_f12_backup_hub.png](../03-ui-ux/device-verification/w4_f12_backup_hub.png) `446,986` B; [w4_f12_backup_hub_schedule_history.png](../03-ui-ux/device-verification/w4_f12_backup_hub_schedule_history.png) `412,522` B).
  - `SCR-26` (`RecoveryCredentialsScreen`): Verified zero-escrow unrecoverable warning & hardware **`FLAG_SECURE`** via `dumpsys window windows` (`fl=... SECURE ...`), `screencap` returning **`0` bytes**, and clean flag release on back (`OplusScreenSecurityMask ... list size: 0 isFromSetSecure: true`).
  - `SCR-28` (`RestoreRecoveryDiagnosticScreen`): Confirmed clean marker/safety status evaluation & redacted diagnostic export trigger ([w4_f12_recovery_diagnostics.png](../03-ui-ux/device-verification/w4_f12_recovery_diagnostics.png), `273,434` B).
  - `SCR-25` (`DriveRestoreFlowScreen`): Confirmed `Connect Google Drive` step & **`FLAG_SECURE`** (`fl=... SECURE ...`, `0`-byte screencap).
  - `adb logcat`: Zero `FATAL`, zero `AndroidRuntime` uncaught exceptions, zero OAuth/passphrase/key leaks.

---

## 5. Known Qualifications & Deferred Items

1. **`STEP-7.7` (Physical Device A -> Device B Restoration):** Remains honestly **`DEFERRED`** until a second physical Android device (`Device B`) + build-time Google OAuth Client ID (`EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID`) are attached for live two-device Drive round-trip QA. Two-device transfer, `PRAGMA rekey`, `v2 -> v3` forward migration, `OD-008`, and crash rollback are thoroughly verified in Node integration tests (`atomicRestoreAndCrashRecovery.test.ts`, `v2ToV3RestoreMigration.test.ts`).
2. **Live Google OAuth Client Integration Attempt (`2026-12-07`):**
   - Configured Android OAuth Client ID `176651374044-1vp7bir82r2a1trldfkmeqe6ss6bvm44.apps.googleusercontent.com` and `EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI=ruvilo://oauth2redirect` in gitignored `.env` (+ tracked template `.env.example`), rebuilt clean `arm64-v8a` Release APK (`48,130,736` bytes; SHA-256 `A9C445E4919BBBED4CCF0E65457035EF13CFF9B2225435719BB3A58E4B9A438B`), and verified on OPPO A16 (`2073 ms` cold launch).
   - Opening **`Connect Google Drive`** on `DriveRestoreFlowScreen` launched Chrome Custom Tabs (`https://accounts.google.com`) cleanly, and closing Chrome verified clean cancellation handling (`Google Drive authorization was cancelled before completion.`).
   - **Observed Real Google OAuth Blocker (`FAILED`):** `accounts.google.com` rejected `redirect_uri=ruvilo://oauth2redirect` with **`Error 400: invalid_request`** (*"You can't sign in to this app because it doesn't comply with Google's OAuth 2.0 policy for keeping apps secure"*), and HTTP `/o/oauth2/v2/auth` checks for `com.ruvilo.app:/oauth2redirect` and `com.googleusercontent.apps.176651374044-1vp7bir82r2a1trldfkmeqe6ss6bvm44:/oauth2redirect` returned **`Custom URI scheme is not enabled for your Android client`**.
   - **Required Console Action Before Live Drive Round-Trip:** In Google Cloud Console for Android client `176651374044-1vp7bir82r2a1trldfkmeqe6ss6bvm44`, enable **"Enable custom URI scheme"**, align `EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI` & `app.json` `"scheme"` to `com.ruvilo.app:/oauth2redirect` (or reversed client ID `com.googleusercontent.apps.<prefix>:/oauth2redirect`), rebuild, and complete interactive Google account authorization + live Drive upload/restore QA. Live Drive upload/restore/account-switch remain **unexecuted / blocked** until this Google Cloud Console setting is enabled.
