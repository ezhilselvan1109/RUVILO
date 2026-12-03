# Expo SDK, React Native & OS Compatibility Matrix — RUVILO

**Document Date:** `2026-12-03` *(Updated Step 7.2B Physical Android Runtime Verification)*  
**Branch:** `dev`  
**Related Decisions:** [ADR-002.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-002.md), [ADR-003.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-003.md), `NFR-COMPAT-001` (Android `8.0 / API 26+`), `NFR-COMPAT-002` (iOS `15.1+`)

---

## 1. Compatibility Matrix (`2026-12-03`)

| Component | Target Version (`Expo SDK 55` Baseline) | Newer `latest` Observed (`Expo SDK 58`) | Android Requirement (`API 26+` / `NFR-COMPAT-001`) | iOS Requirement (`15.1+` / `NFR-COMPAT-002`) | Verification Status (`2026-12-03`) |
|---|---|---|---|---|---|
| **Expo SDK (`expo`)** | `55.0.32` | `58.1.0` *(higher OS baseline — see §2)* | Gradle resolves `minSdkVersion = 24` (`>= API 26` compatible), `compileSdk = 36`, `targetSdk = 36` | `ExpoSQLite.podspec` declares `:ios => '15.1'` | Android Prebuild & Compile **`PASS`**; OPPO A16 (`API 31`) Runtime **`PASS`**; iOS **`NOT TESTED`** |
| **React Native (`react-native`)** | `0.83.10` (`react@19.2.0`, New Architecture) | `0.88.1` (`react@19.3.0`) | Supported (`API 24+`); requires `node >= 20.19.4` *(host verified `v22.23.5`)* | Supported on `15.1+` under SDK 55 | Android Runtime **`PASS`** *(note Hermes lacks `crypto.getRandomValues` out of the box)*; iOS **`NOT TESTED`** |
| **SQLite + SQLCipher (`expo-sqlite`)** | `55.0.20` (`useSQLCipher: true`, `await-lock@^2.2.2`) | `58.0.18` | Config plugin writes `expo.sqlite.useSQLCipher=true`; **default Gradle omits `libcrypto.so`** (`compileOnly` Prefab OpenSSL `3.3.2-1`); requires `implementation` + `jniLibs` packaging rule | `ExpoSQLite.podspec` links `vendor/sqlcipher` + CommonCrypto (`-DSQLITE_HAS_CODEC=1`) | **Out-of-box Android APK: `FAIL`** (`libcrypto.so` missing)<br>**With PoC `jniLibs` fix: Android Runtime `PASS`** (`SQLCipher 4.7.0 community`, `WAL`, `VACUUM INTO`, `backupDatabaseAsync`, `PRAGMA rekey`)<br>**iOS: `NOT TESTED`** |
| **Secure Storage (`expo-secure-store`)** | `55.0.18` | `58.0.3` | Android Keystore / EncryptedSharedPreferences (`API 23+`) | iOS Keychain (`15.1+`, `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) | Android Runtime (OPPO A16 `API 31`) **`PASS`**; iOS **`NOT TESTED`** |
| **Filesystem (`expo-file-system`)** | `55.0.26` | `58.0.15` | `File`, `Directory`, `Paths.cache` / `Paths.document` API | `File`, `Directory`, `Paths.cache` / `Paths.document` API | Android Runtime (OPPO A16 `API 31`) **`PASS`**; iOS **`NOT TESTED`** |
| **Portable Crypto / CSPRNG Gap** | PoC pure-TS `PBKDF2`/`AES-GCM` + SQLCipher `randomblob` | Native/JSI crypto + `expo-crypto` | Pure-JS `PBKDF2 600k` measured `~256 s/slot` on OPPO A16 (`Helio G35`) | Requires macOS/iOS validation | **Native/JSI crypto investigation required (`ADR-011`)** before production |
| **Build Properties (`expo-build-properties`)** | `55.0.18` | `58.0.12` | Supports explicit Android SDK/NDK properties | Supports iOS deployment target properties | Researched (`NOT TESTED` in PoC build) |
| **Background Tasks (`expo-background-task`)** | `~55.x` (`58.0.13` `latest`) | `58.0.13` | `WorkManager` (`API 23+`, best-effort) | `BGTaskScheduler` (`iOS 13+`, best-effort) | **`NOT TESTED`** *(out of scope of SQLCipher PoC)* |
| **Fallback Target (`@op-engineering/op-sqlite`)** | `19.0.6` (`latest`) | `19.0.6` | C++ JSI SQLCipher | C++ JSI SQLCipher | Researched only (`NOT TESTED`); fallback if native crypto/packaging proves cleaner or iOS PoC fails |

---

## 2. Key Compatibility Conclusions & Required Constraints

1. **Pin Target Baseline to Expo SDK `55` (Not SDK `58`):**
   - `expo@55.0.32` / `react-native@0.83.10` / `expo-sqlite@55.0.20` preserve **iOS `15.1+`** (`NFR-COMPAT-002`) and **Android `API 24+`** (`NFR-COMPAT-001` requires `API 26+`).
   - Adopting `expo@58.1.0` (`RN 0.88.1`) would break `iOS 15.1+` compatibility unless `NFR-COMPAT-002` is formally amended.
2. **`expo-sqlite@55.0.20` Android `useSQLCipher` Packaging Defect & Required Config Plugin:**
   - Out of the box, `expo-sqlite/android/build.gradle` uses `compileOnly 'io.github.ronickg:openssl:3.3.2-1'` (a Prefab-only AAR), causing runtime `UnsatisfiedLinkError: dlopen failed: library "libcrypto.so" not found`.
   - Production RUVILO must automate bundling Prefab `libcrypto.so` into APK/AAB `jniLibs` via a custom Expo config plugin (verified manually in `poc/sqlcipher-poc/android/app/build.gradle`).
3. **`expo-sqlite@55.0.20` `withExclusiveTransactionAsync` Pitfall:**
   - `withExclusiveTransactionAsync()` spawns a separate un-keyed native connection (`useNewConnection: true`). Production `TransactionManager` must serialize `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` via an app-level mutex on the keyed connection.
4. **Native CSPRNG & Native/JSI PBKDF2/AES-GCM Required in Production:**
   - Hermes on Android lacks `globalThis.crypto.getRandomValues` out of the box -> add an owner-approved CSPRNG (`expo-crypto` or `react-native-get-random-values`).
   - Pure-JS `PBKDF2-HMAC-SHA256` (`600,000` iterations) measured **`~256 seconds` per key slot (~8.5 min dual-slot backup)** on `OPPO A16 (Helio G35)` -> investigate native/JSI crypto before production (`ADR-011`) while preserving all approved security parameters.
5. **Android Host Toolchain Constraints (Windows):**
   - Requires **Node.js `>= 20.19.4`** (`v22.23.5` verified), **JDK `21`** (`21.0.7` verified), **NDK `27.0.12077973`**, Command-line Tools (`22.0`), and a space-free Android SDK path during NDK CMake compilation (Windows profile spaces break NDK `CLANG_~1.EXE` C++ stdlib linking).
   - OPPO ColorOS Android 12 requires `adb install --no-streaming -r`.
6. **Honest Platform Verification Status:**
   - **Android (`API 26+`):** Prebuild, patched APK compile, and physical runtime on **OPPO A16 (`API 31`, `arm64-v8a`)** **`PASS`** for `PoC-001`–`PoC-007` + single-device `PoC-008` simulation; out-of-the-box `expo-sqlite` APK **`FAIL`**; **2-physical-device `PoC-008`** **`NOT TESTED`**.
   - **iOS (`15.1+`):** Podspec inspection **`PASS`**; Prebuild / Compile / Runtime **`NOT TESTED`** (Windows host).
