# SQLCipher Proof-of-Concept Results & Compatibility Report — RUVILO (`ADR-003`)

**Execution Date:** `2026-12-03` *(Updated after Step 7.2B Physical Android Device Execution on OPPO A16)*  
**Branch:** `dev`  
**Base Commit at Step 7.2 Start:** `57d5c1423499341934678cd496d425d5394492d6` (`chore(step7.1): fix SQLCipher PoC test harness, verify OpenSSL host crypto, and document Windows NDK blocker`)  
**Decision Gate Outcome:** **`OUTCOME C — PARTIAL PASS (Android Runtime Verified with Packaging Fixes; 2-Device Physical Restore & iOS NOT TESTED)`**  
**Related Plan:** [sqlcipher-poc-plan.md](file:///d:/learning/RUVILO/docs/02-architecture/sqlcipher-poc-plan.md)  
**Isolated PoC Workspace:** `poc/sqlcipher-poc/` *(production `src/`, `tests/`, and `assets/` remain untouched at `0` files)*

---

## 1. Strictly Separated Verification Layer Summary

Each verification layer reports strictly one status from **`PASS`**, **`FAIL`**, **`BLOCKED`**, **`NOT TESTED`**. Implementation and compilation do **not** imply runtime success.

| Verification Layer | Status | Concrete Evidence Observed (`2026-12-02` – `2026-12-03`) |
|---|---|---|
| **1. Source-Code Inspection (`expo-sqlite@55.0.20` & `expo-file-system@55.0.26`)** | **`PASS`** | Inspected [SQLiteDatabase.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-sqlite/src/SQLiteDatabase.ts), `expo-sqlite/android/build.gradle`, [ExpoSQLite.podspec](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-sqlite/ios/ExpoSQLite.podspec), and [withSQLite.js](file:///d:/learning/RUVILO/poc/sqlcipher-poc/node_modules/expo-sqlite/plugin/build/withSQLite.js). Identified three critical issues: (a) `withExclusiveTransactionAsync()` uses `useNewConnection: true` without `PRAGMA key`; (b) `expo-sqlite/android/build.gradle` declares `compileOnly 'io.github.ronickg:openssl:3.3.2-1'`, omitting `libcrypto.so` from debug/release APKs; (c) Android Hermes lacks `globalThis.crypto.getRandomValues` out of the box. |
| **2. TypeScript Validation** | **`PASS`** | Re-executed `npx tsc --noEmit` inside `poc/sqlcipher-poc/` (`strict: true`): **`TSC_EXIT=0`**. |
| **3. Host Cryptographic & Archive Simulation (`node poc-crypto-verify.mjs`)** | **`PASS`** | Re-executed `node poc-crypto-verify.mjs` (`CRYPTO_EXIT=0`, Node `v22.23.5`): verified pure-TS [pocPortableCrypto.ts](file:///d:/learning/RUVILO/poc/sqlcipher-poc/src/pocPortableCrypto.ts) (`SHA-256`, `PBKDF2-HMAC-SHA256` `600,000` iterations in **`513 ms`** after SHA-256 compression inlining, `AES-256-GCM`) matches OpenSSL `node:crypto` bit-for-bit, plus dual key slots, tamper/wrong-credential rejection, and `'SWAPPING'` rollback simulation. |
| **4a. Expo Prebuild — Android** | **`PASS`** | Executed `npx expo prebuild --clean --no-install`; `poc/sqlcipher-poc/android/gradle.properties` contains `expo.sqlite.useSQLCipher=true`. |
| **4b. Expo Prebuild — iOS** | **`NOT TESTED`** | Host OS is Windows; requires macOS + Xcode + CocoaPods. |
| **5a. Native Compilation — Android** | **`FAIL` *(Default)* / `PASS` *(With Gradle `jniLibs` Fix)*** | **Default `expo-sqlite@55.0.20` (`useSQLCipher: true`):** Build succeeds only after repairing NDK `27.0.12077973` and eliminating spaces in the SDK path via session-only `subst R:`, **but produces a broken APK missing `libcrypto.so`** that crashes on launch (`UnsatisfiedLinkError: dlopen failed: library "libcrypto.so" not found`).<br>**With PoC fix in [build.gradle](file:///d:/learning/RUVILO/poc/sqlcipher-poc/android/app/build.gradle):** Added `implementation("io.github.ronickg:openssl:3.3.2-1")` + `copyOpenSslJniLibs` extracting Prefab `libcrypto.so` (`4,978,952 bytes` for `arm64-v8a`) alongside `libexpo-sqlite.so` (`2,389,016 bytes`) into `app-debug.apk` (`65,092,352 bytes`). |
| **5b. Native Compilation — iOS** | **`NOT TESTED`** | Host lacks macOS & Xcode. |
| **6a. Physical Android Runtime (`PoC-001`–`PoC-006`)** | **`PASS` *(on OPPO A16)* / `NOT TESTED` *(iOS)*** | Executed on **OPPO A16 (`CPH2269`, Android `12`, API `31`, `arm64-v8a`, Serial `LRDYR8SKTW6HFE4D`)**, `com.ruvilo.sqlcipherpoc`: `PRAGMA cipher_version = 4.7.0 community`, SecureStore `64`-hex key persistence, wrong-key/corrupted-key/unkeyed rejection, non-corruption, persisted `v1 -> v2` migration + atomic rollback, WAL mode, encrypted `VACUUM INTO` (`26 ms`, `12,288 bytes`), and `backupDatabaseAsync` (`51 ms` & `60 ms`) all verified **`PASS`**. |
| **6b. Portable Archive & Single-Device Restore Simulation (`PoC-007` & Single-Device `PoC-008`)** | **`PASS` *(Single-Device Sim on OPPO A16)* / `NOT TESTED` *(Physical 2-Device `PoC-008`)*** | On OPPO A16, verified `VACUUM INTO` -> `PRAGMA rekey` -> old-key rejection, `RVBAK_V1` dual-slot archive creation, wrong passphrase & tampered archive rejection, SHA-256 verification, passphrase & recovery-key unwrap, interrupted restore rollback, and single-device restore into a fresh Device B SecureStore key (`v2` schema & rows intact). Physical replacement-device restore across **two separate devices** (`PoC-008`) remains **`NOT TESTED`** (only 1 physical Android device available). |

---

## 2. Per-Test Matrix (`PoC-001` through `PoC-008`)

| PoC / Stage | Test Case | Host / TS / Inspection | Native Compile Status | Physical Device Runtime Status |
|---|---|---|---|---|
| `PoC-001` *(Stage 2)* | Expo SQLCipher `useSQLCipher: true`, `PRAGMA key` first, `PRAGMA cipher_version = 4.7.0 community`, restart reopen, missing & malformed/corrupted key rejection | **`PASS`** | Android: **`FAIL` out-of-the-box** (`libcrypto.so` omitted) -> **`PASS` with PoC `jniLibs` fix**<br>iOS: **`NOT TESTED`** | Android (OPPO A16 API 31): **`PASS`** (`init=32 ms`, `keyFetch=42 ms`, `reopen=41 ms`)<br>iOS: **`NOT TESTED`** |
| `PoC-002` *(Stage 3)* | Wrong-key 8-step negative check & non-corruption verification | **`PASS`** | Android: **`PASS`** *(with PoC fix)* / iOS: **`NOT TESTED`** | Android (OPPO A16 API 31): **`PASS`**<br>iOS: **`NOT TESTED`** |
| `PoC-003` *(Stage 2)* | CSPRNG 256-bit key persisted in Android Keystore (`expo-secure-store`) *(note: PoC added OpenSSL `randomblob(len)` CSPRNG helper because Hermes lacked WebCrypto `getRandomValues`)* | **`PASS`** | Android: **`PASS`** *(with PoC fix)* / iOS: **`NOT TESTED`** | Android (OPPO A16 API 31): **`PASS`** (`64 hex chars`, `833 ms`)<br>iOS: **`NOT TESTED`** |
| `PoC-004` *(Stage 5)* | WAL mode persistence (`PRAGMA journal_mode = wal`), uncommitted rollback isolation, concurrent read consistency | **`PASS`** | Android: **`PASS`** *(with PoC fix)* / iOS: **`NOT TESTED`** | Android (OPPO A16 API 31): **`PASS`**<br>iOS: **`NOT TESTED`** |
| `PoC-005` *(Stage 4)* | True persisted `v1 -> v2` migration across simulated restarts + atomic DDL/DML failure rollback | **`PASS`** | Android: **`PASS`** *(with PoC fix)* / iOS: **`NOT TESTED`** | Android (OPPO A16 API 31): **`PASS`**<br>iOS: **`NOT TESTED`** |
| `PoC-006` *(Stage 5)* | Encrypted export via `VACUUM INTO` & `backupDatabaseAsync` (non-plaintext magic header verified, unkeyed query rejection, mixed encrypted->unkeyed `backupDatabaseAsync` rejected) | **`PASS`** | Android: **`PASS`** *(with PoC fix)* / iOS: **`NOT TESTED`** | Android (OPPO A16 API 31): **`PASS`** (`VACUUM INTO 26 ms / 12,288 bytes`, `backupDatabaseAsync 51 ms` [run 2: `60 ms`])<br>iOS: **`NOT TESTED`** |
| `PoC-007` *(Stage 6)* | `.rvbak` `RVBAK_V1` envelope (`PBKDF2-HMAC-SHA256` `600,000` + `AES-256-GCM` + `SHA-256` manifest + dual key slots) | **`PASS`** *(Node V8 `513 ms` pure-TS vs OpenSSL)* | Android: **`PASS`** *(with PoC fix)* / iOS: **`NOT TESTED`** | Android (OPPO A16 API 31): **`PASS` functionally / PERFORMANCE RISK CONFIRMED** (`~256 s` per single `600k` PBKDF2 slot in pure JS; `514,476 ms` full 2-slot backup; requires native/JSI crypto investigation before production)<br>iOS: **`NOT TESTED`** |
| `PoC-008` *(Stage 6)* | Replacement-device restore without Device A Keystore (`PRAGMA rekey` + passphrase & recovery key unwrap + tamper/wrong-key rejection + interrupted `'SWAPPING'` rollback) | **`PASS`** *(Host mock simulation)* | Android: **`PASS`** *(with PoC fix)* / iOS: **`NOT TESTED`** | **Single-Device Sim (OPPO A16): `PASS`**<br>**Physical 2-Device Restore (Device A -> Device B): `NOT TESTED`** *(only 1 physical Android device)*<br>iOS: **`NOT TESTED`** |

---

## 3. Observed PBKDF2-HMAC-SHA256 (`600,000` Iterations) Timings

No approved cryptographic parameters were altered (`PBKDF2-HMAC-SHA256`, `600,000` iterations, `AES-256-GCM`, `SHA-256`). Actual elapsed timings:

| Environment | Operation | Observed Elapsed Time | Notes |
|---|---|---|---|
| Host Node.js `v22.23.5` (V8 JIT, optimized `sha256Compress`) | `PBKDF2-HMAC-SHA256` (`600k`) | **`513 ms`** | Bit-for-bit identical to OpenSSL `node:crypto`. *(Prior un-inlined baseline was `2,511 ms` / `3,504 ms`.)* |
| OPPO A16 (Helio G35, Hermes JS) | `Stage 6 create_passphrase` (`600k`) | **`256,534 ms`** (`~4m 16.5s`) | UI slot timing: `256,550 ms`. |
| OPPO A16 (Helio G35, Hermes JS) | `Stage 6 create_recovery_key` (`600k`) | **`255,581 ms`** (`~4m 15.6s`) | Total 2-slot archive build: **`514,476 ms`** (`~8m 34.5s`). |
| OPPO A16 (Helio G35, Hermes JS) | `Stage 6 wrong_restore_passphrase` (`600k`) | **`255,754 ms`** (`~4m 15.8s`) | Negative passphrase check. |
| OPPO A16 (Helio G35, Hermes JS) | `Stage 6 restore_passphrase` (`600k`) | **`~256 s`** active compute *(inferred from `42,855 ms` @ 100k, `87,657 ms` @ 200k; **`1,057,296 ms` logcat / `1,059,363 ms` UI wall-clock**)* | Wall-clock included ~13 minutes paused while another app was foregrounded (`08:35` -> `08:45`). |
| OPPO A16 (Helio G35, Hermes JS) | `Stage 6 restore_recovery_key` (`600k`) | Observed `100k = 42,724 ms`, `200k = 85,560 ms`; final completion confirmed in Stage 6 **`PASS`** | Exact final 600k logcat line rotated out of ColorOS ring buffer before capture; active rate `~42.8 s / 100k` ≈ `~257 s`. |

### Architectural Implication for Production (`ADR-011`)
Pure-JavaScript PBKDF2-HMAC-SHA256 (`600,000` iterations) takes **~4.25 minutes per key slot (~8.5 minutes for dual-slot creation)** on budget/mid-range Android hardware (`OPPO A16 / Helio G35`). While functional for PoC verification, **a native/JSI cryptographic implementation investigation is mandatory** before production backup/restore implementation (without weakening the approved `600,000`-iteration PBKDF2 / `AES-256-GCM` parameters).

---

## 4. Critical Android Build, Packaging & Runtime Defects Discovered

1. **CRITICAL Upstream Defect — `expo-sqlite@55.0.20` Omits OpenSSL `libcrypto.so` on Android (`useSQLCipher: true`):**
   - `expo-sqlite/android/build.gradle:98` declares `compileOnly 'io.github.ronickg:openssl:3.3.2-1'`.
   - `io.github.ronickg:openssl:3.3.2-1` is a Prefab AAR (`prefab/modules/crypto/libs/android.<abi>/libcrypto.so`) without a standard `jni/` directory.
   - Without an app Gradle packaging rule (or custom Expo config plugin in production), `app-debug.apk` compiles cleanly yet **crashes on device launch** with `UnsatisfiedLinkError: dlopen failed: library "libcrypto.so" not found`.
   - Fixed locally in `poc/sqlcipher-poc/android/app/build.gradle` via `implementation("io.github.ronickg:openssl:3.3.2-1")` + `copyOpenSslJniLibs` task. Production RUVILO must automate this cleanly in an Expo config plugin and verify `libcrypto.so` inside release/debug APKs/AABs.
2. **Hermes Missing `globalThis.crypto.getRandomValues` CSPRNG:**
   - Bare `react-native@0.83.10` Hermes Android runtime in Expo SDK 55 lacks `globalThis.crypto.getRandomValues` (`Stage 2` threw `CSPRNG globalThis.crypto.getRandomValues is unavailable`).
   - PoC added a native OpenSSL `SELECT lower(hex(randomblob(len)))` fallback via `:memory:` SQLCipher DB. Production RUVILO must include an owner-approved native CSPRNG module (e.g., `expo-crypto` or `react-native-get-random-values`).
3. **Avoid `withExclusiveTransactionAsync()` on Encrypted Databases:**
   - Verified `SQLiteDatabase.ts` spawns a separate un-keyed connection (`useNewConnection: true`). Production `TransactionManager` must serialize `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` on the keyed connection.
4. **Windows Host SDK Path Spaces & OPPO ColorOS ADB Install:**
   - Spaces in Windows profile paths (`C:\Users\EZHIL SELVAN P\...`) cause CMake/NDK `27.0.12077973` short-path `CLANG_~1.EXE` link failures (`undefined symbol: operator new`); solved session-only via space-free `subst R:` drive mapping + `.cxx` clean.
   - OPPO ColorOS drops streamed `adb install`; installing with `adb install --no-streaming -r` succeeds reliably (`65.3 MB/s`, `0.951 s`).
5. **Documented Manual NDK `27.0.12077973` Recovery (`2026-12-03`):**
   - Host upgraded to Node.js `v22.23.5`, session `JAVA_HOME` pinned to JDK `21.0.7`, official Android Command-line Tools `22.0` installed into `%ANDROID_HOME%\cmdline-tools\latest`.
   - Incomplete `.installer`-only `ndk/27.0.12077973` was manually recovered (distinct from `sdkmanager`) by extracting the retained, SHA-256-verified `.temp\PackageOperation01\android-ndk-r27-windows.zip` (`SHA-256: 342CEAFD7581AE26A0BD650A5E0BBCD0AA2EE15EADFD7508B3DEDEB1372D7596`, `8,386` entries -> `7,935` extracted files; `PackageOperation01` and `ndk/27.1.12297006` left completely intact). Note: `package.xml` is absent because restoration was manual ZIP extraction rather than `sdkmanager` installation.

---

## 5. Decision Gate Verdict

- **Current Verdict:** **`OUTCOME C — PARTIAL PASS (Android Runtime Verified with PoC Packaging Fixes; `PoC-008` 2-Device Physical Restore & iOS Remain `NOT TESTED`)`**.
- **Actions Enforced:**
  - Keep `ADR-003` **`Conditionally Approved`** and keep `TASK-002` in **`REVIEW`** (`TASK-003` remains **`NOT_STARTED`**).
  - Remaining gates before unblocking production implementation:
    1. Approve and execute **native/JSI PBKDF2 + AES-GCM crypto & CSPRNG investigation** (`ADR-011`) plus automated Expo config plugin for Android `libcrypto.so` packaging.
    2. Execute **`PoC-008`** end-to-end across **two physical devices** (export `.rvbak` on Device A -> restore on distinct clean Device B).
    3. Execute full **iOS (`15.1+`)** Expo prebuild, Xcode compile, and runtime validation (`PoC-001`–`PoC-008`) on macOS.
