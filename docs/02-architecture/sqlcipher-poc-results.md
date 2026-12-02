# SQLCipher Proof-of-Concept Results & Compatibility Report — RUVILO (`ADR-003`)

**Execution Date:** `2026-12-02`  
**Branch:** `dev`  
**Base Commit Examined:** `1ee9460` (`feat: add core requirements, system architecture, and owner approval documentation`)  
**Decision Gate Outcome:** **`OUTCOME D — NOT TESTED`** *(On-device Android & iOS SQLCipher runtime execution could not be completed on this host; Android native Gradle build failed at `:expo-sqlite` NDK resolution; Node.js cryptographic envelope checks & Expo prebuild/TypeScript checks passed)*  
**Related Plan:** [sqlcipher-poc-plan.md](file:///d:/learning/RUVILO/docs/02-architecture/sqlcipher-poc-plan.md)  
**Isolated PoC Workspace:** `poc/sqlcipher-poc/` *(strictly separate from production `src/`, `tests/`, and `assets/`, which remain untouched at `0` files)*

---

## 1. Executive Summary (Strict Honesty Separating Researched, Implemented, Tested, Failed, and Not Tested)

| Category | What Happened |
|---|---|
| **Researched (Phase A)** | Verified npm package metadata (`2026-12-02`) and inspected installed `expo-sqlite@55.0.20` native Android (`build.gradle`) and iOS (`ExpoSQLite.podspec`) plugin/build wiring, plus `@op-engineering/op-sqlite@19.0.6` and `react-native-nitro-sqlite@10.5.0`. Identified critical iOS deployment target boundary (`expo@55.0.32` / `expo-sqlite@55.0.20` targets **iOS `15.1`**, matching `NFR-COMPAT-002`, whereas newer Expo SDK `58.1.0` targets newer iOS baselines and RN `0.88.1`). |
| **Implemented in Isolated PoC** | Created isolated Expo project in `poc/sqlcipher-poc/` with `app.json` (`expo-sqlite` `{ "useSQLCipher": true }`, `expo-secure-store`), `App.tsx` (implementing `PoC-001` through `PoC-006`), and `poc-crypto-verify.mjs` (implementing `PoC-007` and `PoC-008` cryptographic envelope simulation). |
| **Successfully Tested (Host Workstation)** | 1) `npx tsc --noEmit` in `poc/sqlcipher-poc/` exited `0`.<br>2) `npx expo prebuild --clean --no-install` generated `poc/sqlcipher-poc/android/` and verified `expo.sqlite.useSQLCipher=true` at line `63` of `poc/sqlcipher-poc/android/gradle.properties`.<br>3) `node poc-crypto-verify.mjs` exited `0`, passing `PoC-007` and `PoC-008` Node.js (`node:crypto`) envelope encryption/decryption/tamper simulation. |
| **Failed (Host Workstation)** | 1) Initial Gradle wrapper download (`gradle-9.0.0-bin`) and automatic Android SDK NDK `27.0.12077973` download (`android-ndk-r27-windows.zip`, `0` bytes) stalled on network/SDK install.<br>2) Running cached `gradle-9.3.1` with `-PndkVersion=27.1.12297006` failed in `33s` during `:expo-sqlite` configuration with `[CXX1101] NDK at C:\Users\EZHIL SELVAN P\AppData\Local\Android\Sdk\ndk\27.0.12077973 did not have a source.properties file` and `SoftwareComponent with name 'release' not found` (under `:expo`).<br>3) `npx expo prebuild --platform ios` could not generate iOS native files on Windows (`Skipping generating the iOS native project files. Run npx expo prebuild again from macOS or Linux to generate the iOS project.`). |
| **Not Tested (Environment Blockers)** | **All on-device Android (`API 26+`) and iOS (`15.1+`) runtime tests** (`PoC-001` runtime `PRAGMA cipher_version;`, `PoC-002` wrong/right key reopen, `PoC-003` real hardware Keystore/Keychain, `PoC-004` WAL persistence, `PoC-005` encrypted migration, `PoC-006` `VACUUM INTO` / `backupDatabaseAsync` encrypted export behavior, and on-device `PoC-008` SQLite DB replacement-device restore) are **`NOT TESTED`** (`0` attached `adb` devices, `0` AVDs configured, incomplete NDK `27.0.12077973`, no macOS/Xcode). |

---

## 2. Phase A — Candidate SQLite Library Evaluation (`2026-12-02`)

Evaluated directly against npm registry metadata (`npm view`, `2026-12-02`) and inspected native source/config inside `poc/sqlcipher-poc/node_modules/`:

| Candidate | Version Observed (`2026-12-02`) | Native SQLCipher Support | Key APIs Observed | Expo Development Build Fit | Findings & Risks |
|---|---|---|---|---|---|
| **`expo-sqlite` (standard, `useSQLCipher: false`)** | `55.0.20` (`sdk-55`) / `58.0.18` (`latest`) | None (OS sandbox only) | JSI sync/async APIs, `backupDatabaseAsync` | Built-in first-party | **Not approved for production** (`ADR-003` forbids silent fallback to unencrypted SQLite). Useful only as unencrypted reference baseline. |
| **`expo-sqlite` with `useSQLCipher: true`** *(Primary Target)* | `55.0.20` (`sdk-55`) / `58.0.18` (`latest`) | **Yes** (observed in `withSQLite.js`, `android/build.gradle`, `ExpoSQLite.podspec`) | `openDatabaseAsync`, `execAsync`, `withTransactionAsync`, `backupDatabaseAsync` (`SQLiteDatabase.ts`), config plugin sets `expo.sqlite.useSQLCipher=true` | First-party Expo config plugin (no manual Gradle/Podfile patching) | Android links `vendor/sqlcipher` + `io.github.ronickg:openssl:3.3.2-1` with `-DSQLITE_HAS_CODEC=1 -DSQLCIPHER_CRYPTO_OPENSSL`. iOS podspec (`:ios => '15.1'`) sets `-DSQLITE_HAS_CODEC=1 -DSQLCIPHER_CRYPTO_CC`. Requires real-device check for `VACUUM INTO` / `backupDatabaseAsync` re-key behavior on encrypted DBs (`PoC-006`). |
| **`@op-engineering/op-sqlite`** *(Fallback Target)* | `19.0.6` (`latest`) | Yes (`sqlcipher: true` package/pod config) | Fast C++ JSI, `attach`/`export` & SQLCipher bindings | Supported via Expo Config Plugin / prebuild | Strong fallback if `expo-sqlite` `useSQLCipher` fails Android/iOS runtime PoC; requires owner escalation & ADR update before switching (`ADR-003`). |
| **`react-native-nitro-sqlite`** *(Secondary Reference)* | `10.5.0` (`latest`) | Requires Nitro/SQLCipher setup | Requires `expo >= 55.0.0`, `react-native >= 0.75.0` | Compatible with Expo `55+` | Smaller adoption footprint than `expo-sqlite` / `op-sqlite`; does not solve RUVILO's Expo-first requirement better than `op-sqlite`. |

### Critical Technical Findings from Phase A
1. **Expo SDK 55 vs. Expo SDK 58 (`iOS 15.1+` Constraint):** `expo@55.0.32` (`react@19.2.0`, `react-native@0.83.10`, `expo-sqlite@55.0.20`) explicitly targets `:ios => '15.1'` in `ExpoSQLite.podspec` and `minSdk = 24` in `ExpoModulesCorePlugin.gradle`, matching **`NFR-COMPAT-001` (Android `8.0 / API 26+`)** and **`NFR-COMPAT-002` (iOS `15.1+`)**. Newer Expo SDKs (`58.1.0` `latest`, `react@19.3.0`, `react-native@0.88.1`) raise minimum iOS baselines (`16.4+` / `17+`), creating an OS-compatibility conflict with `NFR-COMPAT-002` unless requirements are formally updated.
2. **Node.js Engine Prerequisite:** `react-native@0.83.10` and `metro@0.83.8` declare `node >= 20.19.4`. Running on `v20.17.0` produces `EBADENGINE` warnings during `npm install` and stderr notices during `npx expo prebuild`. Development/CI machines MUST run Node `>= 20.19.4` (Node `20.19.4+` or `22 LTS`).
3. **`expo-file-system` v55 API Shift:** In `expo-file-system@55.0.26`, legacy `FileSystem.cacheDirectory` is absent on the default export; RUVILO file/backup paths under SDK 55 must use `Paths.cache` / `Paths.document` and `File` (`app.tsx` PoC fixed accordingly and verified with `tsc --noEmit`).
4. **Encrypted Snapshot Export Semantic (`PoC-006` Risk — Unverified at Runtime):** By SQLCipher semantics, `VACUUM INTO` on an open encrypted SQLCipher connection inherits the active key of the live DB unless explicitly exported/re-keyed during `.rvbak` staging. Because Device B (`OD-013`) does **not** possess Device A's hardware Keystore/Keychain key, Device B restore design (`backup-architecture.md` / `ADR-003`) **must test on-device** whether portable backups decrypt via SQLCipher key rotation inside staging or plaintext-inside-encrypted-`.rvbak` staging before final AES-256-GCM wrapping.

---

## 3. Phase B — Detailed PoC Verification Matrix (`PoC-001` through `PoC-008`)

| Test ID | Scope & Method | Status | Observed Evidence & Notes |
|---|---|---|---|
| `PoC-001` | **Native Compatibility (`useSQLCipher: true`, prebuild, compile, `PRAGMA cipher_version;`)** | **PARTIAL (`PREBUILD PASS` / `ANDROID COMPILE FAIL` / `RUNTIME NOT TESTED`)** | - **Prebuild (Host):** `npx expo prebuild --clean --no-install` generated `android/` and wrote `expo.sqlite.useSQLCipher=true` (`gradle.properties:63`).<br>- **Android Native Compile (Host):** Failed configuring `:expo-sqlite` (`[CXX1101] NDK at ...\ndk\27.0.12077973 did not have a source.properties file`; `27.0.12077973` download stalled at `0` bytes; `-PndkVersion=27.1.12297006` resolved root NDK only).<br>- **iOS Prebuild/Compile:** `NOT TESTED` (Windows host; Expo CLI skipped iOS generation).<br>- **Device Runtime `PRAGMA cipher_version;`:** `NOT TESTED` (`App.tsx` implemented, never run on device/emulator). |
| `PoC-002` | **Database Encryption (`PRAGMA key`, wrong-key negative check)** | **`NOT TESTED` (Device Runtime)** | Query logic implemented in [App.tsx](file:///d:/learning/RUVILO/poc/sqlcipher-poc/App.tsx) (`L43-L82`), typechecked (`tsc` exit `0`), never executed on Android/iOS runtime. |
| `PoC-003` | **Secure Key Storage (`expo-secure-store` Keystore/Keychain)** | **`NOT TESTED` (Device Runtime)** | CSPRNG 256-bit key creation & `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` storage implemented in `App.tsx` (`L10-L29`), typechecked, never executed on Android/iOS hardware Keystore/Keychain. |
| `PoC-004` | **WAL Mode Persistence** | **`NOT TESTED` (Device Runtime)** | `PRAGMA journal_mode = WAL;` and persisted write implemented in `App.tsx` (`L54-L67`), never executed at runtime. |
| `PoC-005` | **Encrypted DB Migration (`user_version` `1 -> 2`)** | **`NOT TESTED` (Device Runtime)** | Transactional `ALTER TABLE` + `UPDATE` + `PRAGMA user_version = 2` implemented in `App.tsx` (`L84-L94`), never executed at runtime. |
| `PoC-006` | **Consistent Snapshot Export (`VACUUM INTO` / `backupDatabaseAsync`)** | **`NOT TESTED` (Device Runtime)** | `VACUUM INTO` flow implemented in `App.tsx` (`L96-L100`) and `backupDatabaseAsync` verified present in `expo-sqlite/src/SQLiteDatabase.ts` (`L701-L748`), never executed at runtime. |
| `PoC-007` | **Portable Backup Encryption (`PBKDF2-HMAC-SHA256` `600k` + `AES-256-GCM` + `SHA-256`)** | **`PASS` (Node.js Simulation) / `NOT TESTED` (RN Mobile Runtime)** | Executed `node poc-crypto-verify.mjs` (`CRYPTO_EXIT=0`): verified `600,000`-iteration `PBKDF2-HMAC-SHA256` DEK wrapping, gzip bundle + `SHA-256` manifest, `AES-256-GCM` encryption (`313` bytes payload). Native RN JSI crypto module performance on low-end mobile devices remains `NOT TESTED`. |
| `PoC-008` | **Replacement-Device Restore (Device A -> Device B, negative tamper/passphrase checks)** | **`PASS` (Node.js Envelope) / `NOT TESTED` (Device SQLCipher Restore)** | Executed `node poc-crypto-verify.mjs` (`CRYPTO_EXIT=0`): verified Device B recovery via `passphrase` and `recovery_key` key slots without Device A keystore, plus AES-GCM rejection of wrong passphrase & tampered archive bytes. Full SQLite/SQLCipher DB reopen on real Device B remains `NOT TESTED`. |

---

## 4. Exact Host Environment & Blockers Observed (`2026-12-02`)

- **OS:** Windows `10.0.26300` (no macOS / Xcode available for iOS builds or iOS Simulator).
- **Node.js / npm:** `v20.17.0` / `11.2.0` (below React Native `0.83.10` engine minimum `20.19.4`).
- **Java:** `JDK 21.0.7` (`C:\Program Files\Java\jdk-21.0.7`) used for Gradle (`23.0.2` also installed).
- **Android SDK (`ANDROID_HOME`):** `C:\Users\EZHIL SELVAN P\AppData\Local\Android\Sdk` (`ANDROID_SDK_ROOT` unset); platforms installed include `android-26`, `android-35`, `android-36`; build-tools `36.0.0`; `cmake/3.22.1`; complete `ndk/27.1.12297006`; incomplete `ndk/27.0.12077973` (lacks `source.properties`; `android-ndk-r27-windows.zip` stalled at `0` bytes).
- **Devices / Emulators:** `adb 35.0.2` reports `0` connected devices; `$env:USERPROFILE\.android` contains `0` AVDs.

---

## 5. Reproduction Steps on a Properly Provisioned Workstation / CI Runner

1. Upgrade Node.js to **`>= 20.19.4`** (`v20.19.4+` or `v22 LTS`).
2. Provision **Android NDK `27.0.12077973`** cleanly (remove broken partial `ndk/27.0.12077973` directory and install via Android Studio SDK Manager or `sdkmanager "ndk;27.0.12077973"`) and configure an Android AVD (`API 26+` / `API 35`) or attach an Android device with USB debugging enabled.
3. From `poc/sqlcipher-poc/`:
   - `npm install`
   - `npx expo run:android` -> tap **"Run SQLCipher PoC"** in the app and record outputs for `PoC-001` through `PoC-006`.
   - On macOS with Xcode & CocoaPods: `npx expo prebuild --platform ios --clean` and `npx expo run:ios`, then execute the same PoC harness on iOS (`15.1+` simulator/device).
4. Execute Device A -> Device B physical/two-emulator SQLCipher restore check (`PoC-008`) verifying exact snapshot re-key / decryption strategy before beginning production database development (`TASK-003+`).

---

## 6. Decision Gate Summary (`Phase E`)

- **PoC Verdict:** **`OUTCOME D — NOT TESTED`** *(for native Android & iOS SQLCipher runtime execution)*.
- **Architecture Governance Consequence:**
  - `ADR-003` (`expo-sqlite` with `useSQLCipher: true`) remains **`ACCEPTED` (Conditionally Approved — Unverified Until Runtime PoC Passes)**.
  - **`TASK-002` remains in `REVIEW`** (cannot move to `VERIFIED` or `COMPLETED`).
  - Do **not** silently replace SQLCipher with unencrypted SQLite.
  - Lock **Expo SDK `55`** (`expo@55.0.32`, `react-native@0.83.10`, `expo-sqlite@55.0.20`) as the candidate compatibility baseline in [expo-compatibility-matrix.md](file:///d:/learning/RUVILO/docs/02-architecture/expo-compatibility-matrix.md) because it is the current SDK retaining **iOS `15.1+`** deployment support (`NFR-COMPAT-002`).
