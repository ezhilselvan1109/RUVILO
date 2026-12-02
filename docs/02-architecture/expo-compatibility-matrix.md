# Expo SDK, React Native & OS Compatibility Matrix — RUVILO

**Document Date:** `2026-12-02`  
**Branch:** `dev`  
**Related Decisions:** [ADR-002.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-002.md), [ADR-003.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-003.md), `NFR-COMPAT-001` (Android `8.0 / API 26+`), `NFR-COMPAT-002` (iOS `15.1+`)

---

## 1. Compatibility Matrix (`2026-12-02`)

| Component | Target Version (`Expo SDK 55` Baseline) | Newer `latest` Observed (`Expo SDK 58`) | Android Requirement (`API 26+` / `NFR-COMPAT-001`) | iOS Requirement (`15.1+` / `NFR-COMPAT-002`) | Verification Status (`2026-12-02`) |
|---|---|---|---|---|---|
| **Expo SDK (`expo`)** | `55.0.32` | `58.1.0` *(higher OS baseline — see §2)* | **Verified in Gradle config:** `minSdkVersion = 24` (`>= API 26` compatible), `compileSdk = 36`, `targetSdk = 36` | **Verified in `ExpoSQLite.podspec`:** `:ios => '15.1'` | Android Prebuild **`PASS`**; Android Compile **`FAIL` (host NDK)**; iOS Prebuild/Compile **`NOT TESTED`** (Windows host) |
| **React Native (`react-native`)** | `0.83.10` (`react@19.2.0`, New Architecture) | `0.88.1` (`react@19.3.0`) | Supported (`API 24+`) | Supported on `15.1+` under SDK 55 | **Node.js Warning:** requires **`node >= 20.19.4`** (host had `v20.17.0`) |
| **SQLite + SQLCipher (`expo-sqlite`)** | `55.0.20` (`useSQLCipher: true`, `await-lock@^2.2.2`) | `58.0.18` | Config plugin writes `expo.sqlite.useSQLCipher=true`; links `vendor/sqlcipher` + `OpenSSL 3.3.2-1` | `ExpoSQLite.podspec` links `vendor/sqlcipher` + CommonCrypto (`-DSQLITE_HAS_CODEC=1`) | Prebuild & TS **`PASS`**; Android Gradle **`FAIL`** on incomplete NDK `27.0.12077973`; Runtime **`NOT TESTED`** |
| **Secure Storage (`expo-secure-store`)** | `55.0.18` | `58.0.3` | Android Keystore / EncryptedSharedPreferences (`API 23+`) | iOS Keychain (`15.1+`, `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) | TypeScript **`PASS`**; Device Runtime **`NOT TESTED`** |
| **Filesystem (`expo-file-system`)** | `55.0.26` | `58.0.15` | App-private directories via `Paths.document` / `Paths.cache` + `File` | App-private directories via `Paths.document` / `Paths.cache` + `File` | TypeScript **`PASS`** *(note breaking removal of `FileSystem.cacheDirectory` on default export in v55)*; Runtime **`NOT TESTED`** |
| **Build Properties (`expo-build-properties`)** | `55.0.18` | `58.0.12` | Allows explicit `ndkVersion`, `minSdkVersion` (`26`), `compileSdkVersion` pinning if needed | Allows explicit iOS deployment target pinning | Verified on npm (`2026-12-02`); **`NOT TESTED`** in runtime build |
| **Background Tasks (`expo-background-task`)** | `~55.x` (`58.0.13` `latest`) | `58.0.13` | `WorkManager` (`API 23+`, best-effort) | `BGTaskScheduler` (`iOS 13+`, best-effort) | **`NOT TESTED`** (deferred beyond SQLCipher PoC) |
| **Fallback Candidate (`@op-engineering/op-sqlite`)** | `19.0.6` (`latest`) | `19.0.6` | Supports SQLCipher C++ JSI | Supports SQLCipher C++ JSI | **Researched only (`NOT TESTED`)**; fallback if `expo-sqlite` SQLCipher PoC fails on device |

---

## 2. Key Compatibility Conclusions & Required Constraints

1. **Pin Target Baseline to Expo SDK `55` (Not SDK `58`):**
   - `expo@55.0.32` / `react-native@0.83.10` / `expo-sqlite@55.0.20` explicitly preserve **iOS `15.1+`** compatibility (`NFR-COMPAT-002`) and **Android `API 24+`** (`NFR-COMPAT-001` requires `API 26+`).
   - Upgrading to `expo@58.1.0` (`latest`, `RN 0.88.1`) would raise the minimum iOS deployment target above `15.1`, violating approved `NFR-COMPAT-002` unless formally amended by the project owner.
2. **Android NDK Version Alignment:**
   - Default AGP/Expo C++ modules expected **Android NDK `27.0.12077973`**. Passing `-PndkVersion=27.1.12297006` at root updated `[ExpoRootProject]` (`ndk: 27.1.12297006`), but `:expo-sqlite` native evaluation still failed looking for incomplete `ndk/27.0.12077973`. All Android dev/CI hosts must install the exact NDK version pinned by Expo SDK 55 (`27.0.12077973`) or test pinning `ndkVersion` via `expo-build-properties` once SDK/NDK is clean.
3. **Node.js Runtime Floor (`>= 20.19.4`):**
   - Development workstations and CI runners building Expo SDK 55 / React Native `0.83.10` must run **Node.js `>= 20.19.4`** (`v20.17.0` triggers `EBADENGINE` warnings).
4. **Honest Platform Verification Scope:**
   - **Android (`API 26+`):** Prebuild plugin injection verified; native C++ SQLCipher compilation blocked on host NDK `27.0.12077973`; **on-device runtime verification is `NOT TESTED`**.
   - **iOS (`15.1+`):** Podspec deployment target (`15.1`) and SQLCipher compile flags (`-DSQLITE_HAS_CODEC=1 -DSQLCIPHER_CRYPTO_CC`) verified by code inspection; **native generation, Xcode build, and simulator/device runtime are `NOT TESTED` on this Windows host**.
