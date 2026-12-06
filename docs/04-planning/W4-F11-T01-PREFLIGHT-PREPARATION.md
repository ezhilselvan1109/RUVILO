# RUVILO — W4-F11 / F11-T01 Preflight Preparation

- **Preparation date:** 2026-12-06
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch reviewed:** `dev`
- **Reviewed HEAD:** `895111abfa1c88885a60fcb90da50b48d4922b22`
- **Preparation status:** `DOCUMENTATION_ONLY / PREPARED`
- **Live technical preflight:** `NOT_RUN / PENDING`
- **Implementation authorization:** `NOT_GRANTED`

## 1. Purpose and strict boundary

This document prepares the execution checklist for `F11-T01` only. It does not authorize implementation or live preflight execution.

No package installation, lockfile modification, `expo prebuild`, Gradle build, device launch, runtime test, source edit, test edit, schema/migration change, navigation change, or Android native project generation was performed during this preparation.

Do not begin `F11-T01` until the Project Owner separately authorizes W4-F11 implementation start. This preparation does not count as that authorization.

## 2. Repository facts verified read-only

| Area | Verified state |
|---|---|
| Expo / React Native | `expo@55.0.32`, `react@19.2.0`, `react-native@0.83.10` |
| Existing file-system package | `expo-file-system@55.0.26` |
| Requested PDF package | `expo-print` absent from `package.json` and lockfile root dependency set |
| Requested sharing package | `expo-sharing` absent from `package.json` and lockfile root dependency set |
| SDK-compatible package versions recorded in prior static audit | `expo-print@~55.0.19`; `expo-sharing@~55.0.25` |
| Expo app config | Android-only; `newArchEnabled: true`; `allowBackup: false`; SQLCipher, SecureStore, Local Authentication, Quick Crypto, SQLCipher OpenSSL plugin, and FlagSecure plugin configured |
| Existing package script | `prebuild:android` runs `npx expo prebuild --platform android --clean` |
| Android native project | `android/` is ignored by Git; Android manifest and Gradle files are not tracked in this repository snapshot |
| Existing secure-screen implementation | `FlagSecureService.ts`, `useFlagSecureScreen`, `syncFlagSecurePreference`, and `plugins/withFlagSecure.js` exist |
| Existing salary slip | `SalarySlipScreen.tsx` already uses the FlagSecure service and existing `SalarySlip` route |
| Existing filesystem adapter | Uses SDK 55 `Directory` / `File` APIs |

The prior authorization audit contains static SDK package-version observations. Those observations are not a substitute for installed-package, generated-manifest, build, or device verification.

## 3. Critical workspace-safety condition

The repository's `prebuild:android` script includes `--clean`, and `android/` is Git-ignored. A clean prebuild can replace generated native project contents that Git cannot restore.

When execution is later authorized:
1. Inspect `git branch --show-current`, `git rev-parse HEAD`, `git status --short --ignored`, and the presence/content of `android/`.
2. Stop if there are uncommitted, untracked, ignored, or user-owned files that could be affected. Do not stash, reset, clean, delete, overwrite, or regenerate them without explicit approval.
3. Confirm the exact target branch and HEAD against the approved baseline.
4. Preserve or separately back up the existing ignored Android project before any clean prebuild. If that cannot be done safely, do not run the clean prebuild; return for owner direction.
5. Do not assume the absence of tracked Android files means the local ignored Android directory is absent.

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

### Gate C — PDF and offline behavior
- Verify `Print.printToFileAsync({ html })` produces a readable PDF on Android.
- Use self-contained local HTML/CSS only. No remote fonts, images, scripts, stylesheets, CDN calls, or network-dependent resources.
- Test Unicode/Tamil/English text, currency formatting, long tables, page breaks, empty reports, and large report output.
- Confirm generation succeeds with network disabled and does not mutate accounting periods or source records.
- Verify temporary-file naming, collision handling, cleanup on success/failure/cancel, and no sensitive report content left in unintended shared/cache locations.

### Gate D — Share Sheet and Save-to-Downloads
- Verify `Sharing.isAvailableAsync()` and `Sharing.shareAsync()` with the generated PDF and CSV.
- Inspect the actual merged manifest/FileProvider URI and MIME types on device.
- Verify Android Storage Access Framework flow using the SDK-supported directory picker and file creation API, including user cancellation, permission revocation, duplicate filenames, and write failures.
- Never call a normal filesystem `Directory.create()` against a `content://` URI; use the supported SAF API for the selected directory.
- Confirm no cloud upload or Google Drive dependency is introduced.

### Gate E — privacy and regression
- Verify Salary/Payroll report views honor `security.flagSecureEnabled` through the existing reference-counted FlagSecure service.
- Test preference enabled/disabled, navigation into/out of sensitive report screens, nested protected screens, background/foreground, and error/unmount cleanup.
- Confirm no change to existing SalarySlip behavior.
- Run typecheck, lint, focused tests, and the full Jest suite after implementation begins; report results without marking the feature complete.
- Reconfirm schema v3, owner/business isolation, read-only reporting, currency segregation, and unchanged `RootStackParamList`.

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
| Static compatibility preparation | `PREPARED` |
| Live dependency installation | `NOT_RUN` |
| Android prebuild / manifest verification | `NOT_RUN` |
| Android build / device runtime checks | `NOT_RUN` |
| W4-F11 / F11-T01 start authorization | `REQUIRED — NOT GRANTED` |
| W4-F12 | `NOT_IMPLEMENTED / NOT_AUTHORIZED` |

**Stop condition:** End this preparation here. Do not execute the commands in §4 until the Project Owner separately instructs: `Authorize W4-F11 / F11-T01 implementation start`.
