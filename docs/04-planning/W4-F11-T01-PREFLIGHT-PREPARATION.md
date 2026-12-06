# RUVILO — W4-F11 / F11-T01 Preflight Preparation

- **Preparation date:** 2026-12-06
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch reviewed:** `dev`
- **Reviewed HEAD:** `ad8df13fb9161b6073f80afb8dbb8d439016fdce` *(Owner-authorized F11-T01 starting HEAD)*
- **Preparation status:** `COMPLETED`
- **Live technical preflight (`F11-T01` Gates A–D + APK/device install + FlagSecure tests):** `PASSED` *(live PDF/Tamil/Share-Sheet/SAF/Reports-Salary device checks `NOT_RUN` until `F11-T02`–`F11-T06`)*
- **F11-T01 implementation:** `COMPLETED` *(awaiting Project Owner review)*
- **F11-T02+ / W4-F11 feature coding:** `NOT_STARTED`
- **W4-F12:** `NOT_AUTHORIZED`

## 1. Purpose and strict boundary

This document prepares the execution checklist for `F11-T01` only. It does not authorize implementation or live preflight execution.

No package installation, lockfile modification, `expo prebuild`, Gradle build, device launch, runtime test, source edit, test edit, schema/migration change, navigation change, or Android native project generation was performed during this preparation.

Do not begin `F11-T01` until the Project Owner separately authorizes W4-F11 implementation start. This preparation does not count as that authorization.

## 2. Repository facts verified read-only

| Area | Verified state |
|---|---|
| Expo / React Native | `expo@55.0.32`, `react@19.2.0`, `react-native@0.83.10` |
| Existing file-system package | `expo-file-system@55.0.26` (pinned in `package.json` line 18 and `package-lock.json` line 5154) |
| Requested PDF package | `expo-print` absent from `package.json` and `package-lock.json` |
| Requested sharing package | `expo-sharing` absent from `package.json` and `package-lock.json` |
| SDK-compatible package versions | `node_modules/expo/bundledNativeModules.json` pins `"expo-print": "~55.0.19"` (line 73) and `"expo-sharing": "~55.0.25"` (line 81); npm metadata confirms `55.0.19` and `55.0.25` both declare `peerDependencies: { "expo": "*", "react-native": "*" }` |
| Expo app config (`app.json`) | Android-only; `com.ruvilo.app`; `newArchEnabled: true`; `android.allowBackup: false`; `expo-sqlite` (`useSQLCipher: true`), `expo-secure-store`, `expo-local-authentication`, `react-native-quick-crypto`, `./plugins/withSqlCipherOpenSsl`, `./plugins/withFlagSecure` |
| Gradle properties | `android/gradle.properties`: `newArchEnabled=true`, `hermesEnabled=true`, `edgeToEdgeEnabled=true`, `reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64` |
| Existing package script | `prebuild:android` runs `npx expo prebuild --platform android --clean` |
| Ignored paths in workspace (`git ls-files --others -i`) | `android/`, `node_modules/`, `poc/native-crypto-poc/android/`, `poc/native-crypto-poc/modules/ruvilo-native-crypto/android/build/`, `poc/native-crypto-poc/node_modules/`, `poc/sqlcipher-poc/.expo/`, `poc/sqlcipher-poc/android/`, `poc/sqlcipher-poc/node_modules/` |
| Local ignored `android/` contents | Present in workspace: `build.gradle`, `gradle.properties`, `settings.gradle`, `gradlew`, `gradlew.bat`, `gradle/`, `.gradle/`, `.kotlin/`, `build/`, `app/build.gradle` (uses `signingConfigs.debug` for release), `app/debug.keystore`, `app/proguard-rules.pro`, `app/src/main/AndroidManifest.xml`, generated Kotlin `MainActivity.kt` / `MainApplication.kt` / `FlagSecureModule.kt` / `FlagSecurePackage.kt`, and existing approved Release APK `android/app/build/outputs/apk/release/app-release.apk` (`47,297,918` bytes) |
| Existing secure-screen implementation | `src/infrastructure/security/FlagSecureService.ts` (`FlagSecureController` `activeScreenKeys` `Set<string>` ref-counting, `useFlagSecureScreen`, `syncFlagSecurePreference`) + `plugins/withFlagSecure.js` (`RuviloFlagSecure`, marker `// @ruvilo/flag-secure`) |
| Existing salary slip | `src/features/payroll/screens/SalarySlipScreen.tsx` calls `useFlagSecureScreen('salary-slip', true)` and syncs `prefs.security.flagSecureEnabled` |
| Existing navigation contracts | `src/navigation/types.ts` (`MainTabKey = 'Home' \| 'Money' \| 'Team' \| 'Reports' \| 'More'`; detail routes `IncomeDetail`, `ExpenseDetail`, `SalarySlip`); zero `SCR-23` route added |
| Existing filesystem adapters | `ExpoFileSystemAdapter.ts` & `container.ts` use SDK 55 `Directory` / `File` / `Paths`; `FileSystemDirectory.kt:60-61` requires `createFile(mimeType, name)` (not `create()`) on SAF `content://` URIs; `AttachmentStoragePort.ts` / `AttachmentStorageService.ts` isolate persistent app-private receipts |

The prior authorization audit contains static SDK package-version observations. Those observations are not a substitute for installed-package, generated-manifest, build, or device verification.

## 3. Critical workspace-safety condition

The repository's `prebuild:android` script includes `--clean`, and `android/` is Git-ignored. A clean prebuild can replace generated native project contents that Git cannot restore.

When execution is later authorized:
1. Inspect `git branch --show-current`, `git rev-parse HEAD`, `git status --short`, `git ls-files --others -i --exclude-standard --directory`, and local `android/` contents.
2. Stop if there are uncommitted, untracked, ignored, or user-owned files that could be affected. Do not stash, reset, clean (`git clean`), delete, overwrite, or regenerate them without explicit approval.
3. Confirm the exact target branch and HEAD against the approved baseline.
4. Preserve the existing local ignored `android/` project **before** any `--clean` prebuild:
   - Copy `android/` to an external off-repo backup folder (e.g., outside `d:\learning\RUVILO`, or preserving at minimum `app/build/outputs/apk/release/app-release.apk`, `app/debug.keystore`, `app/src/`, `app/build.gradle`, `app/proguard-rules.pro`, `build.gradle`, `gradle.properties`, `settings.gradle`, `gradle/`) and record the backup location + `app-release.apk` SHA-256 (`18EB3488...`) if rollback is ever required.
   - Do **not** store temporary copies inside tracked folders or run `git clean`.
   - Ensure Windows Gradle junction (`ANDROID_HOME=R:\`, `ANDROID_SDK_ROOT=R:\`) is ready before native builds.
   - If preservation cannot be done safely, do not run `--clean` prebuild; return for owner direction.
5. Verify both idempotent plugin markers (`// @ruvilo/sqlcipher-openssl-start` in `app/build.gradle` and `// @ruvilo/flag-secure` + `FlagSecurePackage()` in `MainApplication.kt`) survive prebuild regeneration cleanly.

## 4. Prepared execution sequence — only after separate start authorization

### Gate A — Baseline and dependency preparation
- Reconfirm branch, HEAD, working-tree status (including ignored files), Node/npm versions, and installed Expo CLI resolution.
- Re-read current `package.json`, lockfile root dependency set, `app.json`, Expo SDK bundled native-module metadata, and installed dependency tree.
- Confirm the SDK 55 compatible package versions before changing anything.
- If authorized, install only `expo-print@~55.0.19` and `expo-sharing@~55.0.25` using the repository's package manager; inspect the exact `package.json` and lockfile diff immediately.
- Do not upgrade Expo, React, React Native, or unrelated packages. Do not use floating versions.

### Gate B — Native generation and build
- Only after the ignored Android workspace is safely preserved, run the approved Android prebuild process.
- Inspect generated `AndroidManifest.xml` and merged manifest for Expo Sharing's FileProvider authority and paths; verify no collision with existing providers and preserve `android:allowBackup=false`.
- Verify the custom `withFlagSecure` config plugin still registers its Kotlin module and does not conflict with generated MainApplication structure.
- Run the Android `arm64-v8a` Release build and capture complete logs, tool versions, exit codes, and artifact SHA-256.
- Do not edit generated native files as a workaround without a separate owner-approved plan.

### Gate C — PDF and offline behavior (`W4-F11-Q1` Option A Verification Matrix)
- Verify each scenario explicitly once `F11-T01` is authorized:

| Scenario | Verification Check & Expected Pass Criterion |
|---|---|
| **1. PDF generation via Expo Print** | `Print.printToFileAsync({ html })` resolves with a readable `file://` `.pdf` URI (`exists === true`, non-empty `%PDF-` header bytes, opens cleanly in Android PDF viewer). |
| **2. Offline PDF generation** | Enable Android Airplane Mode (Wi-Fi & cellular off) on physical device; export Business & Consolidated PDFs and confirm 100% offline success with zero network errors or period mutation (`OD-007`). |
| **3. Local HTML & CSS rendering** | Verify HTML builder emits inline `<style>` only (zero `<link>`, `<script>`, CDN URLs, or remote `@font-face`), preserving readable layout, borders, header metadata, and `tabular-nums`. |
| **4. English & Tamil Unicode text** | Render HTML containing English + Tamil Unicode strings (business name, employee name, category notes) and visually inspect output PDF pages on OPPO A16 to confirm clean glyph shaping with no `□□□` / tofu boxes or HTML injection (`<`, `>`, `&` escaped). |
| **5. Currency formatting** | Verify integer `MoneyPaise` renders cleanly (`₹`, `$`, comma grouping, negative cash adjustments) and multi-currency Consolidated PDFs preserve separate currency groups (`OD-010`, never mixed/converted). |
| **6. Long tables & page breaks** | Generate >500-row / 24-month test report HTML with `thead { display: table-header-group; }` and `tr { break-inside: avoid; }` (plus bounded aggregate cap disclosure); verify clean page breaks and zero WebView OOM on 3 GB RAM OPPO A16. |
| **7. Empty report handling** | Export empty business / empty date range (`0` rows); confirm clean zero-summary PDF renders cleanly without layout errors or throwing. |
| **8. Temporary file cleanup** | Stage temp outputs only under `Paths.cache` (`ruvilo_exports/`) + `expo-print` cache dir; verify `try/finally` and startup `cleanupStaleReportExports()` remove temporary files on success, cancellation, and error without touching `documents/` attachments. |
| **9. PDF sharing** | Confirm generated `.pdf` URI hands off cleanly to `Sharing.shareAsync()` without `FileUriExposedException` and displays intended filename/preview in target apps. |

### Gate D — Share Sheet and Save-to-Downloads (`W4-F11-Q2` Both Verification Matrix)
- Verify each Android delivery scenario explicitly once `F11-T01` is authorized:

| Scenario | Verification Check & Expected Pass Criterion |
|---|---|
| **1. Android Share Sheet** | Confirm `Sharing.isAvailableAsync() === true` and `Sharing.shareAsync(uri, { mimeType, dialogTitle })` opens native Android chooser cleanly for both `.pdf` and `.csv`. |
| **2. PDF & CSV MIME types** | Verify `application/pdf` for PDF and `text/csv` for RFC 4180 CSV (with UTF-8 BOM `\uFEFF`, escaped quotes, and formula neutralization `=`, `+`, `-`, `@`); open both in external Android viewer/Sheets. |
| **3. `FileProvider` configuration** | Inspect prebuild `android/app/src/main/AndroidManifest.xml` and `manifest-merger-release-report.txt` for `SharingFileProvider` (`${applicationId}.SharingFileProvider`), `grantUriPermissions="true"`, zero provider authority collisions, and `android:allowBackup="false"`. |
| **4. Save-to-Downloads via SAF** | Exercise `Directory.pickDirectoryAsync()` + `dir.createFile(fileName, mimeType)` (never calling `Directory.create()` on SAF `content://` URIs) writing binary `.pdf` bytes and UTF-8 `.csv`; verify saved files appear in Android Downloads/Files app with matching byte size. |
| **5. Directory picker cancellation** | Back out / cancel the Android folder picker; confirm clean neutral return (`cancelled`), zero error alert/crash, zero orphaned SAF zero-byte files, and cache temp cleanup runs. |
| **6. Duplicate filenames** | Save two identical reports in the same second or into a Downloads folder that already contains that filename; confirm SAF suffix/collision-safe handling creates a readable file without overwriting unexpectedly or crashing. |
| **7. Permission errors** | Revoke or select an unwriteable SAF provider / simulate missing chooser availability; verify recoverable non-fatal UI message, zero ledger mutation, and zero sensitive amount/PII leakage in `Logger`/logcat. |
| **8. File write failures** | Simulate disk/stream/copy failure during staging or SAF transfer; verify `try/finally` removes partial temp artifacts cleanly and UI remains responsive. |

### Gate E — Privacy (`FLAG_SECURE` `W4-F11-Q4`) and Regression Verification Matrix
- Review basis: [FlagSecureService.ts](../../src/infrastructure/security/FlagSecureService.ts), [withFlagSecure.js](../../plugins/withFlagSecure.js), and [SalarySlipScreen.tsx](../../src/features/payroll/screens/SalarySlipScreen.tsx). Execute all 6 test scenarios below when `F11-T01` / `F11-T06`–`T08` are authorized:

| Scenario | Test Condition & Expected Verification Result |
|---|---|
| **1. `flagSecureEnabled = true`** | With preference ON, open Salary/Payroll report mode (both Business `SCR-22` Salary & Consolidated `SCR-23` Payroll totals); confirm `FlagSecureController.isEffectiveSecureEnabled === true`, `RuviloFlagSecure.setFlagSecureEnabled(true)` called, and `adb exec-out screencap` / Android Recents blocks capture (`0`-byte proof on OPPO A16). |
| **2. `flagSecureEnabled = false`** | Toggle Screenshot Shield OFF in Settings (`SCR-27`); confirm `isEffectiveSecureEnabled === false`, `FLAG_SECURE` clears immediately even while Salary report remains open, and re-enabling restores shield cleanly. |
| **3. Entering & leaving sensitive report views** | Switch from Income/Expense/Cash/Attendance/Advance modes -> Salary/Payroll mode, and switch `Reports` tab -> `Home`/`Money`/`Team`/`More` tabs; confirm `useFlagSecureScreen('reports-salary', isSalaryActive && isFocused)` removes `'reports-salary'` cleanly on tab/mode exit so screenshots work normally elsewhere. |
| **4. Nested protected screens (`SCR-22` Option B)** | Tap a row from Salary Report (`'reports-salary'`) -> push `SalarySlip` (`'salary-slip'`), then navigate back -> `'reports-salary'`: confirm both keys coexist in `activeScreenKeys` without dropping `FLAG_SECURE` on push or prematurely clearing on back-pop. |
| **5. Background & foreground transitions** | Background app while viewing protected Salary report (confirm OS App Switcher shows blank/protected card), return with optional App Lock (`'app-lock'` + `'reports-salary'`), unlock -> confirm `'reports-salary'` stays protected while focused without breaking lock flow. |
| **6. Screen unmount & cleanup** | Unmount report view, trigger lock (`!isLocked` guard), or render error/empty fallback -> confirm `useEffect` cleanup removes `'reports-salary'` cleanly; verify `SalarySlipScreen.tsx` behavior remains 100% unchanged; preserve `schema v3`, `RootStackParamList`, and run `tsc=0`, `eslint=0`, full Jest suite. |

## 5. Prepared acceptance evidence

The live preflight report must include:
- Exact branch and starting/ending HEAD.
- Before/after `git status --short` and `git status --short --ignored`.
- Exact package versions and package-lock diff.
- Expo prebuild command, logs, exit code, and generated Android manifest evidence.
- Gradle command, logs, exit code, APK size, and SHA-256.
- Physical Android device model / OS version and test results.
- Offline PDF, Share Sheet, SAF, cancellation, cleanup, and FLAG_SECURE evidence.
- Explicit list of files changed and confirmation that no schema or route contract changed.
- Open defects, accepted limitations, and owner review gate.

## 6. Current decision and gate state

| Gate | State |
|---|---|
| W4-F2 predecessor | `COMPLETED / OWNER_APPROVED` |
| W4-F11 scope and Q1–Q4 | `SCOPE_APPROVED` |
| SCR-22 transaction-row behavior | `APPROVED — OPTION B` |
| Preparation | `COMPLETED` *(static SDK 55, workspace safety, and Gate C/D/E test matrices prepared)* |
| Live dependency installation (`F11-T01` Gate C) | `PASSED` (`expo-print@~55.0.19`, `expo-sharing@~55.0.25`; `app.json` `"expo-sharing"` plugin added; `npx expo install --check` `EXIT=0`) |
| Android backup (`F11-T01` Gate B) | `PASSED` (`d:\learning\RUVILO_BACKUPS\android_pre_f11_t01_ad8df13fb9\android`; APK SHA-256 `BD9E4B62...` match `True`) |
| Android prebuild & Release APK (`F11-T01` Gate D) | `PASSED` (`prebuild --clean EXIT=0`; `assembleRelease EXIT=0`; `47,314,806` B APK SHA-256 `2BF76E39...`; `SharingFileProvider`, `allowBackup=false`, SQLCipher, `withFlagSecure` verified) |
| Live PDF/Tamil/Share-Sheet/SAF/Reports-Salary runtime checks | `NOT_RUN` *(pending `F11-T02`–`F11-T06` export/screen implementation; OPPO A16 APK boot, `SQLCipher 4.7.0`, `v3`, `SharingFileProvider` & `FlagSecureController` unit tests `PASSED`)* |
| `F11-T01` implementation | `COMPLETED` *(awaiting Owner Review; `F11-T02`+ `NOT_STARTED`)* |
| `W4-F12` | `NOT_AUTHORIZED` *(NOT_IMPLEMENTED)* |

**Stop condition:** End this preparation here. Do not execute the commands in §4 until the Project Owner separately instructs: `Authorize W4-F11 / F11-T01 implementation start`.
