# Native Cryptography Compatibility Matrix — RUVILO (Step 7.3)

**Document Date:** `2026-12-03`  
**Branch:** `dev`  
**Target Stack Baseline:** Expo SDK `55` (`expo@55.0.32`), React Native `0.83.10` (`New Architecture`), TypeScript `5.9.2`, Android `API 26+` (`NFR-COMPAT-001`), iOS `15.1+` (`NFR-COMPAT-002`)

---

## 1. Candidate Compatibility Matrix

| Candidate Package | PBKDF2-SHA256 | AES-256-GCM | CSPRNG | RN `0.83` / New Arch | Expo SDK `55` Dev Build | Android (`API 26+`) Status | iOS (`15.1+`) Status | OpenSSL / Plugin Notes |
|---|---|---|---|---|---|---|---|---|
| **`react-native-quick-crypto@1.1.10`** + `react-native-nitro-modules@0.37.2` | **Yes** (`fastpbkdf2`) | **Yes** | **Yes** | **Yes** (`Nitro JSI`) | **Yes** (`prebuild` required; no Expo Go) | **Verified `PASS`** on OPPO A16 (`API 31`, Debug & Release APKs) | **`NOT TESTED`** *(Windows host lacks macOS/Xcode)* | Uses static OpenSSL `3.6.2-3` (`-Wl,--exclude-libs,ALL`); clean coexistence with `expo-sqlite` SQLCipher; includes `app.plugin.js` |
| **Custom Expo Module (`RuviloNativeCrypto`)** | **Yes** (`JCA` / `CommonCrypto`) | **Yes** (`JCA` / `CryptoKit`) | **Yes** (`SecureRandom` / `SecRandomCopyBytes`) | **Yes** (`Expo Modules JSI`) | **Yes** (autolinked local module; `expo-modules-core`) | **Verified `PASS`** on OPPO A16 (`API 31`, Debug & Release APKs) | **`NOT TESTED`** *(Swift `15.1` podspec authored; uncompiled on Windows)* | Zero external C++ deps; no OpenSSL conflicts |
| **`expo-crypto@55.0.19`** | **No** *(Missing)* | **Yes** | **Yes** | **Yes** (`Expo Modules`) | **Yes** (First-party SDK 55) | **Verified `PASS`** (AES-GCM & CSPRNG on OPPO A16 `API 31`) | **`NOT TESTED`** | Cannot fulfill `ADR-011` KDF (`PBKDF2 600k`) alone |
| **`@noble/hashes@2.4.0` + `@noble/ciphers@2.4.0`** | **Yes** *(Pure JS)* | **Yes** *(Pure JS)* | Relies on `crypto.getRandomValues` | Pure JS | Yes | Host V8 verified (`846 ms`); **Unusable on mobile Hermes** (`~250–400 s` projected) | **`NOT TESTED`** | Pure JS fails interactive/background timing target |
| **`react-native-nitro-crypto@0.3.5`** | Claimed | Claimed | Claimed | Nitro JSI | **Peer conflict** (`nitro-modules <=0.37.1` vs `0.37.2`) | **`NOT TESTED`** (requires Rust toolchain) | **`NOT TESTED`** | Peer upper-bound mismatch + heavy Rust cross-compile setup |
| **`@op-engineering/op-sqlite@19.0.7`** | DB internal only | DB internal only | No | C++ JSI | Yes (`sqlcipher: true`) | Researched only (`NOT TESTED` in Step 7.3) | **`NOT TESTED`** | Database encryption engine only, not `.rvbak` envelope crypto |
| **`react-native-aes-gcm-crypto@0.2.2`** | **No** | Yes | No | **No** (Legacy Bridge) | Legacy | Rejected (unmaintained since `2022-07-20`) | Rejected | Stale legacy package |

---

## 2. iOS Follow-Up Verification Checklist (`NOT TESTED` on Windows Host)

Because Step 7.3 ran on Windows `10.0.26300` without macOS, Xcode, or CocoaPods, **no iOS compatibility claims are made**. Before ratifying native crypto for production:
1. Run `npx expo prebuild --platform ios --clean` inside `poc/native-crypto-poc/` on macOS.
2. Verify CocoaPods resolution for `react-native-quick-crypto`, `react-native-nitro-modules`, `expo-sqlite` (`useSQLCipher: true`), and `RuviloNativeCrypto.podspec` against `:ios => '15.1'`.
3. Verify zero duplicate OpenSSL / BoringSSL / symbol collisions in Xcode linking on `arm64` iOS device and simulator.
4. Execute `Test A`–`Test D` (`600k` PBKDF2 × 5, 1/10/50 MB AES-GCM, `SecRandomCopyBytes`, cross-vector parity, SQLCipher coexistence) on physical iOS (`15.1+`).
