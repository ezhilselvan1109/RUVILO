# Expo SDK, React Native & OS Compatibility Matrix — RUVILO

**Document Date:** `2026-12-02` *(Updated Step 7.1)*  
**Branch:** `dev`  
**Related Decisions:** [ADR-002.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-002.md), [ADR-003.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-003.md), `NFR-COMPAT-001` (Android `8.0 / API 26+`), `NFR-COMPAT-002` (iOS `15.1+`)

---

## 1. Compatibility Matrix (`2026-12-02`)

| Component | Target Version (`Expo SDK 55` Baseline) | Newer `latest` Observed (`Expo SDK 58`) | Android Requirement (`API 26+` / `NFR-COMPAT-001`) | iOS Requirement (`15.1+` / `NFR-COMPAT-002`) | Verification Status (`2026-12-02`) |
|---|---|---|---|---|---|
| **Expo SDK (`expo`)** | `55.0.32` | `58.1.0` *(higher OS baseline — see §2)* | Gradle resolves `minSdkVersion = 24` (`>= API 26` compatible), `compileSdk = 36`, `targetSdk = 36` | `ExpoSQLite.podspec` declares `:ios => '15.1'` | Android Prebuild **`PASS`**; Android Compile **`FAIL`** (host NDK); iOS **`NOT TESTED`** |
| **React Native (`react-native`)** | `0.83.10` (`react@19.2.0`, New Architecture) | `0.88.1` (`react@19.3.0`) | Supported (`API 24+`) | Supported on `15.1+` under SDK 55 | **Node Floor:** requires **`node >= 20.19.4`** (host has `v20.17.0`) |
| **SQLite + SQLCipher (`expo-sqlite`)** | `55.0.20` (`useSQLCipher: true`, `await-lock@^2.2.2`) | `58.0.18` | Config plugin writes `expo.sqlite.useSQLCipher=true`; links `vendor/sqlcipher` + `OpenSSL 3.3.2-1` | `ExpoSQLite.podspec` links `vendor/sqlcipher` + CommonCrypto (`-DSQLITE_HAS_CODEC=1`) | Source/TS/Prebuild **`PASS`**; Android Compile **`FAIL`** (`NDK 27.0.12077973`); Runtime **`NOT TESTED`** |
| **Secure Storage (`expo-secure-store`)** | `55.0.18` | `58.0.3` | Android Keystore / EncryptedSharedPreferences (`API 23+`) | iOS Keychain (`15.1+`, `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) | TypeScript **`PASS`**; Device Runtime **`NOT TESTED`** |
| **Filesystem (`expo-file-system`)** | `55.0.26` | `58.0.15` | `File`, `Directory`, `Paths.cache` / `Paths.document` API | `File`, `Directory`, `Paths.cache` / `Paths.document` API | Source/TS **`PASS`** *(note breaking removal of `FileSystem.cacheDirectory` in v55)*; Runtime **`NOT TESTED`** |
| **Build Properties (`expo-build-properties`)** | `55.0.18` | `58.0.12` | Supports explicit Android SDK/NDK properties | Supports iOS deployment target properties | Researched (`NOT TESTED` in PoC build) |
| **Background Tasks (`expo-background-task`)** | `~55.x` (`58.0.13` `latest`) | `58.0.13` | `WorkManager` (`API 23+`, best-effort) | `BGTaskScheduler` (`iOS 13+`, best-effort) | **`NOT TESTED`** *(out of scope of SQLCipher PoC)* |
| **Fallback Target (`@op-engineering/op-sqlite`)** | `19.0.6` (`latest`) | `19.0.6` | C++ JSI SQLCipher | C++ JSI SQLCipher | Researched only (`NOT TESTED`); fallback if `expo-sqlite` SQLCipher PoC fails |

---

## 2. Key Compatibility Conclusions & Required Constraints

1. **Pin Target Baseline to Expo SDK `55` (Not SDK `58`):**
   - `expo@55.0.32` / `react-native@0.83.10` / `expo-sqlite@55.0.20` explicitly preserve **iOS `15.1+`** (`NFR-COMPAT-002`) and **Android `API 24+`** (`NFR-COMPAT-001` requires `API 26+`).
   - Adopting `expo@58.1.0` (`latest`, `RN 0.88.1`) would break `iOS 15.1+` compatibility unless `NFR-COMPAT-002` is formally amended by the owner.
2. **`expo-sqlite@55.0.20` SQLCipher API Constraint (`withExclusiveTransactionAsync` Pitfall):**
   - Source inspection of `SQLiteDatabase.ts` lines `787-797` revealed that `withExclusiveTransactionAsync()` spawns a separate native connection (`useNewConnection: true`) and executes `BEGIN` *without* `PRAGMA key`. Encrypted production code must serialize `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` (or `withTransactionAsync`) via an app-level mutex on an already-keyed `SQLiteDatabase` connection.
3. **Android NDK & Host Toolchain Requirements:**
   - `:expo-sqlite` expects **Android NDK `27.0.12077973`** (`:app` `-PndkVersion` alone does not override library subproject NDK selection cleanly).
   - Host builds require **Node.js `>= 20.19.4`**, **Java `21`** (`JAVA_HOME`), valid `ANDROID_HOME` / `ANDROID_SDK_ROOT`, and **macOS + Xcode** for iOS builds/testing.
4. **Honest Platform Verification Status:**
   - **Android (`API 26+`):** Prebuild **`PASS`**; Native Compile **`FAIL`** (corrupted `ndk/27.0.12077973`); Device Runtime **`NOT TESTED`**.
   - **iOS (`15.1+`):** Podspec inspection **`PASS`**; Prebuild / Compile / Runtime **`NOT TESTED`** (Windows host).
