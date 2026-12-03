# Native Cryptography Investigation — RUVILO (Step 7.3, `ADR-011`)

**Research & Verification Date:** `2026-12-03`  
**Branch:** `dev`  
**Related ADRs:** [ADR-002.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-002.md), [ADR-003.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-003.md), [ADR-011.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-011.md)  
**Isolated Benchmark Harness:** `poc/native-crypto-poc/` *(production `src/`, `tests/`, `assets/` remain untouched at `0` files)*

---

## 1. Context & Problem Statement

Physical Android verification of [sqlcipher-poc](file:///d:/learning/RUVILO/docs/02-architecture/sqlcipher-poc-results.md) on **OPPO A16 (`CPH2269`, Android `12`, API `31`, Helio G35, `arm64-v8a`)** measured pure-TypeScript `PBKDF2-HMAC-SHA256` (`600,000` iterations) at **`~256 seconds` (`~4.25 minutes`) per key slot** (`514.5 seconds` for dual-slot backup creation).  
Per **Section 4 Immutable Security Requirements**, RUVILO must **not** weaken approved `ADR-011` cryptography (`PBKDF2-HMAC-SHA256` `600,000` iterations, 128-bit CSPRNG salt, `AES-256-GCM` with 256-bit DEK, 96-bit IV, 128-bit tag, `SHA-256` manifest, zero `Math.random()`, zero silent JS fallback). This investigation evaluates native, JSI, and JS candidates capable of meeting these parameters cleanly.

---

## 2. Candidate Evaluation Comparison

| Candidate | PBKDF2-HMAC-SHA256 (`600k`) | AES-256-GCM (AAD + 128b tag) | CSPRNG | Execution Model | Expo SDK `55` / RN `0.83` / New Arch | License & Maintenance (`2026-12-03`) | Android OpenSSL / Build Footprint | Suitability Verdict |
|---|---|---|---|---|---|---|---|---|
| **`react-native-quick-crypto@1.1.10`** + `react-native-nitro-modules@0.37.2` | **Yes** (`fastpbkdf2` C async off JS thread) — **`99 ms`** median on OPPO A16 | **Yes** (`createCipheriv` / `createDecipheriv`, OpenSSL `3.6.2-3`) — **`162–250 MB/s`** | **Yes** (`randomBytes` / OpenSSL `RAND_bytes`) | **Native C++ via Nitro JSI** | Yes (`peerDeps: expo >=48`, `nitro >=0.31.2`; Dev Build required; Expo Go unsupported) | **MIT**, active (Margelo; modified `2026-11-30`) | Links OpenSSL `3.6.2-3` **statically** (`-Wl,--exclude-libs,ALL`), zero `libcrypto.so` collision with `expo-sqlite`; adds ~10–15 min cold C++/Nitro build & native `.so` weight | **STRONGEST JSI / PERFORMANCE CANDIDATE** *(pending macOS iOS verification)* |
| **Custom Local Expo Module (`RuviloNativeCrypto`, `expo-modules-core`)** | **Yes** (Android JCA `PBKDF2WithHmacSHA256`; iOS CommonCrypto `CCKeyDerivationPBKDF`) — **`2,619 ms`** median on OPPO A16 | **Yes** (Android JCA `AES/GCM/NoPadding`; iOS CryptoKit `AES.GCM`) — **`67–118 MB/s`** | **Yes** (Android `SecureRandom`; iOS `SecRandomCopyBytes`) | **Native Kotlin / Swift via Expo Modules JSI** | Yes (zero extra npm deps; uses `expo-modules-core` bundled with `expo@55.0.32`) | **MIT** (first-party repo module; zero external maintainers) | Zero external C++ deps, zero OpenSSL collisions, tiny binary overhead (~KB), supports native file-streaming extension cleanly | **CLEANEST LOW-FOOTPRINT CANDIDATE** (`~2.6 s/slot`, requires iOS compile test) |
| **`expo-crypto@55.0.19`** | **No** (no native or JS PBKDF2 API) | **Yes** (`AESEncryptionKey`, `aesEncryptAsync` / `aesDecryptAsync`, AAD supported) — **`46–124 MB/s`** | **Yes** (`getRandomValues`, `getRandomBytes` — Android `SecureRandom`, iOS `SecRandomCopyBytes`) | **Native Kotlin / Swift via Expo Modules** | Yes (official first-party Expo SDK 55 module) | **MIT**, official Expo (`2026-12-02`) | Zero config needed; smallest dependency surface | **INCOMPLETE ALONE** (excellent CSPRNG & AES-GCM, cannot satisfy `PBKDF2 600k`) |
| **`react-native-nitro-crypto@0.3.5`** | Claimed (Node 24 / Rust API) | Claimed | Claimed | **Rust + Nitro JSI** | **Peer conflict** (`react-native-nitro-modules: 0.35.0 - 0.37.1`, latest `0.37.2`); requires Rust Android/iOS cross-compile toolchain | **ISC** (`iwater`; `2026-09-26`), small community | Heavy toolchain burden (Rust `cargo` targets on Windows & macOS) | **NOT RECOMMENDED** (peer cap conflict + Rust build complexity) |
| **`@op-engineering/op-sqlite@19.0.7`** | DB-internal only (SQLCipher `PBKDF2-HMAC-SHA512`) | DB-internal only (`AES-256-CBC` + `HMAC-SHA512`) | No general crypto JS API | C++ JSI SQLite | Yes (`sqlcipher: true` via `package.json`) | **MIT**, active (`2026-12-03`) | Bundles SQLCipher + OpenSSL cleanly for DB encryption, not archive encryption | **DB ENGINE ONLY** (alternative if replacing `expo-sqlite`, does not solve `.rvbak` envelope crypto) |
| **`@noble/hashes@2.4.0` + `@noble/ciphers@2.4.0`** | **Yes** (pure JS) — **`846 ms`** Node V8 *(63% slower than inlined PoC TS; `~250–400 s` projected on Hermes)* | **Yes** (pure JS) | Relies on `globalThis.crypto.getRandomValues` | **Pure JavaScript** (Hermes interpreter on mobile) | Pure JS (`no` native speedup) | **MIT**, audited (`paulmillr`; `2026-08-27`) | Zero native build | **REJECTED FOR MOBILE RUNTIME** (JS-thread bottleneck violates `ADR-011` performance requirements) |
| **`react-native-aes-gcm-crypto@0.2.2`** | **No** | Bridge-based AES-GCM only | No | Legacy RN Bridge | **No** (no New Arch / TurboModule) | **MIT**, unmaintained (`2022-07-20`, 4+ yrs stale) | Legacy bridge | **REJECTED** (stale, no PBKDF2, no New Architecture) |

---

## 3. Official Sources & Repositories Consulted (`2026-12-03`)

- **`expo-crypto@55.0.19`:** `https://github.com/expo/expo/tree/main/packages/expo-crypto` and `https://docs.expo.dev/versions/v55.0.0/sdk/crypto/` (also verified installed Kotlin & TypeScript source under `poc/native-crypto-poc/node_modules/expo-crypto/`).
- **`react-native-quick-crypto@1.1.10`:** `https://github.com/margelo/react-native-quick-crypto` (also verified `HybridPbkdf2.cpp`, `android/build.gradle`, `android/CMakeLists.txt`, `app.plugin.js` under `poc/native-crypto-poc/node_modules/react-native-quick-crypto/`).
- **`react-native-nitro-modules@0.37.2`:** `https://github.com/margelo/nitro`
- **`@noble/hashes@2.4.0` & `@noble/ciphers@2.4.0`:** `https://github.com/paulmillr/noble-hashes` and `https://github.com/paulmillr/noble-ciphers`
- **`@op-engineering/op-sqlite@19.0.7`:** `https://github.com/OP-Engineering/op-sqlite`
- **`react-native-nitro-crypto@0.3.5`:** `https://github.com/iwater/react-native-nitro-crypto`
- **`react-native-aes-gcm-crypto@0.2.2`:** `https://github.com/craftzdog/react-native-aes-gcm-crypto`

---

## 4. Android `expo-sqlite@55.0.20` `libcrypto.so` Packaging Resolution (Step 8)

### Root Cause
In `node_modules/expo-sqlite/android/build.gradle:98`, `expo-sqlite` declares `compileOnly 'io.github.ronickg:openssl:3.3.2-1'` (a Prefab-only AAR with headers/libs under `prefab/modules/crypto/libs/android.<abi>/libcrypto.so` and no `jni/` directory). Therefore, `npx expo prebuild --clean` builds an APK lacking `libcrypto.so`, crashing at runtime with `UnsatisfiedLinkError`.

### Clean Production Approaches Evaluated
1. **Recommended Minimal Fix — Automated Expo Config Plugin ([withSqlCipherOpenSsl.js](file:///d:/learning/RUVILO/poc/native-crypto-poc/plugins/withSqlCipherOpenSsl.js)):**
   - Hooks `withAppBuildGradle` cleanly (idempotent marker block), adds `implementation("io.github.ronickg:openssl:3.3.2-1")` + a `copyRuviloOpenSslJniLibs` `Sync` task wired before `preBuild` and into `android.sourceSets.main.jniLibs`.
   - **Verified on `poc/native-crypto-poc/`:** Survived `npx expo prebuild --platform android --clean` and packaged `lib/arm64-v8a/libcrypto.so` alongside `lib/arm64-v8a/libexpo-sqlite.so`, `lib/arm64-v8a/libQuickCrypto.so`, and `lib/arm64-v8a/libNitroModules.so` in **both Debug (`61.17 MB`) and Release (`41.97 MB`) APKs** with zero symbol collisions (`react-native-quick-crypto` statically links OpenSSL `3.6.2-3` with `-Wl,--exclude-libs,ALL`).
2. **Alternative (Fallback Only) — Switch SQLite Library to `@op-engineering/op-sqlite` (`sqlcipher: true`):**
   - Only warranted if future `expo-sqlite` updates or iOS validation reveal unresolvable SQLCipher issues (`ADR-003` stop-and-escalate gate).

---

## 5. Architecture Decision & Production Recommendation

- **Gate Classification:** **`OUTCOME B — Android verified; iOS requires follow-up`**.
- **Recommended Candidate:** **`react-native-quick-crypto@1.1.10` (`Nitro` + `fastpbkdf2` + OpenSSL `3.6.2-3`)** for cryptographic primitives **paired with native file-streaming chunked encryption or `RuviloNativeCrypto` hybrid streaming for large `>50 MB` archives**, OR **`RuviloNativeCrypto` (Custom Expo Module)** if minimizing third-party C++ build times (~10+ min cold C++ build vs seconds for Kotlin) and APK binary size is prioritized (`~2.6 s` per 600k PBKDF2 vs `~0.099 s` for `react-native-quick-crypto`).
- **Overall Recommendation:** **`react-native-quick-crypto` (`99 ms` PBKDF2, `162–250 MB/s` AES-GCM, MIT, exact Node OpenSSL parity, static symbol isolation)** is the strongest technical candidate for `ADR-011`, **conditional on**:
  1. Owner approval before adding it to production `package.json`,
  2. macOS Xcode + iOS (`15.1+`) build/runtime verification (`NOT TESTED`), and
  3. Implementing file-chunked/streaming `.rvbak` AES-GCM handling (or explicit memory ceiling guard) so backups >50 MB do not hold full duplicate buffers on low-RAM devices.
