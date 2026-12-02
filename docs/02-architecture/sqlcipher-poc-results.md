# SQLCipher Proof-of-Concept Results & Compatibility Report — RUVILO (`ADR-003`)

**Execution Date:** `2026-12-02` *(Updated after Step 7.1 PoC Quality Review & Harness Corrections)*  
**Branch:** `dev`  
**Latest Commit at Step 7.1 Start:** `1169f2b` (`feat: add SQLCipher proof-of-concept workspace, architecture consistency review, and Expo compatibility matrix`)  
**Decision Gate Outcome:** **`OUTCOME D — NOT TESTED`** *(for on-device Android & iOS SQLCipher runtime and real cross-device restore execution)*  
**Related Plan:** [sqlcipher-poc-plan.md](file:///d:/learning/RUVILO/docs/02-architecture/sqlcipher-poc-plan.md)  
**Isolated PoC Workspace:** `poc/sqlcipher-poc/` *(production `src/`, `tests/`, and `assets/` remain completely empty at `0` files)*

---

## 1. Strictly Separated Verification Layer Summary

Each verification layer reports one explicit status from **`PASS`**, **`FAIL`**, **`BLOCKED`**, **`NOT TESTED`**. Implementation and compilation do **not** imply runtime success.

| Verification Layer | Status | Concrete Evidence Observed (`2026-12-02`) |
|---|---|---|
| **1. Source-Code Inspection (`expo-sqlite@55.0.20` & `expo-file-system@55.0.26`)** | **`PASS`** | Inspected [SQLiteDatabase.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-sqlite/src/SQLiteDatabase.ts), [ExpoSQLite.podspec](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-sqlite/ios/ExpoSQLite.podspec), [withSQLite.js](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-sqlite/plugin/build/withSQLite.js), and [ExpoFileSystem.types.d.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-file-system/build/ExpoFileSystem.types.d.ts). Discovered that `SQLiteDatabase.withExclusiveTransactionAsync()` spawns a new `Transaction` connection via `useNewConnection: true` and executes `BEGIN` *without* re-applying `PRAGMA key`; corrected PoC harness ([pocSqliteRunner.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/src/pocSqliteRunner.ts)) serializes `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` on the single keyed connection. |
| **2. TypeScript Validation** | **`PASS`** | Executed `npx tsc --noEmit` inside `poc/sqlcipher-poc/` (`tsconfig.json` `strict: true`): **`TSC_EXIT=0`**. |
| **3. Host Cryptographic & Archive Simulation (`node poc-crypto-verify.mjs`)** | **`PASS`** | Executed `node poc-crypto-verify.mjs` (`CRYPTO_EXIT=0`): verified pure-TS [pocPortableCrypto.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/src/pocPortableCrypto.ts) (`SHA-256`, `PBKDF2-HMAC-SHA256` `600,000` iterations in `2511 ms`, `AES-256-GCM`) matches OpenSSL `node:crypto` bit-for-bit, and verified [pocPortableArchive.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/src/pocPortableArchive.ts) dual key slots, SHA-256 manifest, tamper/wrong-credential rejection, and interrupted-restore rollback state machine. *(Mock binary DB bytes used in Node; NOT mobile SQLCipher runtime.)* |
| **4a. Expo Prebuild — Android** | **`PASS`** | Executed `npx expo prebuild --clean --no-install`; generated `poc/sqlcipher-poc/android/` with `expo.sqlite.useSQLCipher=true` at [gradle.properties](file:///d:/learning/RUVILO/poc/sqlcipher-poc/android/gradle.properties#L63). |
| **4b. Expo Prebuild — iOS** | **`NOT TESTED`** | Executed on Windows `10.0.26300`: Expo CLI exited skipping generation (`Skipping generating the iOS native project files. Run npx expo prebuild again from macOS or Linux to generate the iOS project.`). |
| **5a. Native Compilation — Android** | **`FAIL`** | `gradle.bat assembleDebug --no-daemon "-PndkVersion=27.1.12297006" "-PreactNativeArchitectures=x86_64,arm64-v8a"` failed in `33s` configuring `:expo-sqlite` with `[CXX1101] NDK at C:\Users\EZHIL SELVAN P\AppData\Local\Android\Sdk\ndk\27.0.12077973 did not have a source.properties file` and `SoftwareComponent with name 'release' not found` (see Stage 7 diagnosis in §4). |
| **5b. Native Compilation — iOS** | **`NOT TESTED`** | Host lacks macOS & Xcode. |
| **6a. Device Runtime Testing (`PoC-001`–`PoC-006`)** | **`NOT TESTED`** | Hardened mobile suite implemented in [App.tsx](file:///d:/learning/RUVILO/poc/sqlcipher-poc/App.tsx) & [pocSqliteRunner.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/src/pocSqliteRunner.ts), but unexecuted on Android (`API 26+`) or iOS (`15.1+`) (`0` `adb` devices, `0` AVDs, Android NDK failure, no Xcode). |
| **6b. Cross-Device SQLCipher Restore Testing (`PoC-008`)** | **`NOT TESTED`** | On-device `VACUUM INTO` + `PRAGMA rekey` + Device B SecureStore key provisioning + rollback recovery implemented in `runStage6CrossDeviceRestoreTest()`, unexecuted on mobile devices. |

---

## 2. Per-Test Matrix (`PoC-001` through `PoC-008` + Stage Mapping)

| PoC / Stage | Test Case | Inspection / TS / Host Status | Native Compile Status | Device Runtime Status |
|---|---|---|---|---|
| `PoC-001` *(Stage 2)* | Expo SQLCipher `useSQLCipher: true`, `PRAGMA key` first, `PRAGMA cipher_version`, restart reopen, missing & malformed/corrupted key rejection | **`PASS`** *(Code + TS check)* | Android: **`FAIL`** / iOS: **`NOT TESTED`** | **`NOT TESTED`** |
| `PoC-002` *(Stage 3)* | Wrong-key 8-step negative check & non-corruption verification | **`PASS`** *(Code + TS check)* | Android: **`FAIL`** / iOS: **`NOT TESTED`** | **`NOT TESTED`** |
| `PoC-003` *(Stage 2)* | CSPRNG 256-bit key persisted in Android Keystore / iOS Keychain (`expo-secure-store`) | **`PASS`** *(Code + TS check)* | Android: **`FAIL`** / iOS: **`NOT TESTED`** | **`NOT TESTED`** |
| `PoC-004` *(Stage 5)* | WAL mode persistence, uncommitted rollback isolation, concurrent read consistency | **`PASS`** *(Code + TS check)* | Android: **`FAIL`** / iOS: **`NOT TESTED`** | **`NOT TESTED`** |
| `PoC-005` *(Stage 4)* | True persisted `v1 -> v2` migration across simulated restarts + transactional DDL/DML failure rollback | **`PASS`** *(Code + TS check)* | Android: **`FAIL`** / iOS: **`NOT TESTED`** | **`NOT TESTED`** |
| `PoC-006` *(Stage 5)* | `VACUUM INTO` & `backupDatabaseAsync` encrypted export verification (non-plaintext magic header check, unkeyed query rejection, mixed encrypted->unkeyed `backupDatabaseAsync` check) | **`PASS`** *(Code + TS + Expo SQLite C API inspection)* | Android: **`FAIL`** / iOS: **`NOT TESTED`** | **`NOT TESTED`** |
| `PoC-007` *(Stage 6)* | `.rvbak` `RVBAK_V1` envelope (`PBKDF2-HMAC-SHA256` `600k` + `AES-256-GCM` + `SHA-256` manifest + dual key slots) | **`PASS`** *(Node OpenSSL bit-for-bit verification, `2511 ms` pure-TS KDF)* | Android: **`FAIL`** / iOS: **`NOT TESTED`** | **`NOT TESTED`** *(Production still requires native/JSI crypto per `ADR-011`)* |
| `PoC-008` *(Stage 6)* | Replacement-device restore without Device A Keystore (`PRAGMA rekey` + passphrase & recovery key + tamper/wrong-key rejection + interrupted restore `'SWAPPING'` rollback) | **`PASS`** *(Host archive + filesystem state-machine simulation)* / **`NOT TESTED`** *(Real Device SQLCipher)* | Android: **`FAIL`** / iOS: **`NOT TESTED`** | **`NOT TESTED`** |

---

## 3. Critical Architectural Findings Discovered During Source Audit (Stages 2, 5 & 6)

1. **CRITICAL (`expo-sqlite@55.0.20`): Avoid `withExclusiveTransactionAsync()` on Encrypted Databases:** Inspection of [SQLiteDatabase.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-sqlite/src/SQLiteDatabase.ts#L787-L797) proves `Transaction.createAsync()` opens a separate native handle (`useNewConnection: true`) and issues `BEGIN` before user code can apply `PRAGMA key`. RUVILO's `TransactionManager` must serialize transactions via an application mutex + `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` (or `withTransactionAsync`) on the already-keyed `SQLiteDatabase` connection.
2. **Encrypted Export Semantics (`Stage 5` & `Stage 6`):**
   - `VACUUM INTO` writes an encrypted snapshot using the **source DB's active key** (requires `PRAGMA rekey` or `sqlcipher_export` in staging before portable `.rvbak` encryption so Device B does not need Device A's Keystore key).
   - `SQLite.backupDatabaseAsync` wraps `sqlite3_backup_init`/`step`/`finish` ([SQLiteModule.swift](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-sqlite/ios/SQLiteModule.swift#L531-L541)), which SQLCipher 4.3+ restricts to homogeneous same-encryption targets.
3. **Pure-JS PBKDF2 Timing Observation:** Pure-TS 600,000-iteration PBKDF2 measured **`2511 ms`** even on a desktop Node V8 JIT; mobile Hermes devices would block significantly longer unless native/JSI PBKDF2 & AES-GCM is used in production (`ADR-011`).

---

## 4. Stage 7 — Exact Environment & Android NDK `27.0.12077973` Diagnosis

Non-destructive host inspection (`2026-12-02`) confirmed the exact root causes of Android build & runtime blockers:

| Check | Requirement | Observed Host State | Gap / Root Cause |
|---|---|---|---|
| **Node.js** | `>= 20.19.4` *(RN `0.83.10` / Metro `0.83.8`)* | **`v20.17.0`** | **BELOW MINIMUM** — emits `EBADENGINE` warnings. |
| **Java (`JAVA_HOME`)** | `JDK 21` *(Gradle 9 / AGP 8+)* | Global **`C:\Program Files\Java\jdk-19`**; `jdk-21.0.7` installed manually at `C:\Program Files\Java\jdk-21.0.7` | System `JAVA_HOME` still points to `jdk-19`; must be pointed to `jdk-21.0.7` (or overridden per shell). |
| **Android SDK Env** | Valid `ANDROID_HOME` & `ANDROID_SDK_ROOT` | `ANDROID_HOME=C:\Users\EZHIL SELVAN P\AppData\Local\Android\Sdk` (valid); **`ANDROID_SDK_ROOT=C:\AndroidSDK`** (missing dir) | Stale `ANDROID_SDK_ROOT` causes Gradle SDK warning. |
| **NDK `27.0.12077973`** | Complete NDK with `source.properties` | `ndk/27.0.12077973` has **`1` item (`.installer` only), `source.properties = False`**; `ndk/27.1.12297006` is complete (`20` items, `source.properties = True`) | Previous auto-download of `android-ndk-r27-windows.zip` stalled at `0` bytes. Furthermore, passing `-PndkVersion=27.1.12297006` only updates `:app/build.gradle:85` (`rootProject.ext.ndkVersion`), while library module `:expo-sqlite` resolves AGP's default NDK (`27.0.12077973`) and fails on the corrupted folder. |
| **Target Device / AVD** | Attached Android `API 26+` device or AVD | **`adb devices`: empty (`0`)**; **`emulator -list-avds`: empty (`0` AVDs)** | No Android emulator image configured and no physical device attached. |
| **iOS Toolchain** | macOS + Xcode + CocoaPods | Windows `10.0.26300` | Cannot run iOS prebuild, `xcodebuild`, or iOS Simulator. |

### Exact Manual Remediation Commands (User Action Outside Agent Sandbox)
1. **Upgrade Node.js** to `>= 20.19.4` (recommended `22 LTS`), set user/system `JAVA_HOME=C:\Program Files\Java\jdk-21.0.7`, and fix `ANDROID_SDK_ROOT` to `C:\Users\EZHIL SELVAN P\AppData\Local\Android\Sdk` (or unset stale `C:\AndroidSDK`).
2. **Repair broken NDK directory & install clean NDK `27.0.12077973`:**
   ```powershell
   # Verify partial directory contains only .installer, then remove & reinstall cleanly:
   Remove-Item -Recurse -Force "C:\Users\EZHIL SELVAN P\AppData\Local\Android\Sdk\ndk\27.0.12077973"
   & "C:\Users\EZHIL SELVAN P\AppData\Local\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat" "ndk;27.0.12077973"
   ```
   *(Or install NDK `27.0.12077973` via Android Studio -> SDK Manager -> SDK Tools -> Show Package Details -> NDK (Side by side) `27.0.12077973`.)*
3. **Create an Android AVD (`API 35` system image already cached locally):**
   ```powershell
   & "C:\Users\EZHIL SELVAN P\AppData\Local\Android\Sdk\cmdline-tools\latest\bin\avdmanager.bat" create avd -n RuviloApi35 -k "system-images;android-35;google_apis;x86_64"
   ```
4. **Run the PoC on Android & iOS:**
   ```powershell
   # Android (from d:\learning\RUVILO\poc\sqlcipher-poc)
   npx expo run:android
   # Then tap "Run All Stages (2-6)" and capture every PASS/FAIL line.
   ```
   On macOS with Xcode & CocoaPods:
   ```bash
   cd poc/sqlcipher-poc
   npm install
   npx expo prebuild --platform ios --clean
   npx expo run:ios
   ```

---

## 5. Decision Gate Verdict

- **Current Verdict:** **`OUTCOME D — NOT TESTED`** *(Device Runtime & Cross-Device Restore Unverified)*.
- **Actions Enforced:** Retain `ADR-003` as Conditionally Accepted (PoC required) and retain `TASK-002` in `REVIEW` until Android (`API 26+`) & iOS (`15.1+`) runtime tests pass `PoC-001` through `PoC-008`.
