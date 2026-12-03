# Proposed Owner Approval: Production Native Cryptography Dependency (`ADR-011`)

**Proposal Date:** `2026-12-03`  
**Status:** `APPROVED & IMPLEMENTED` *(Owner approved `2026-12-03`; installed in root `package.json` & verified on OPPO A16)*  
**Branch:** `dev`  
**Supporting Evidence:** [native-crypto-investigation.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-investigation.md), [native-crypto-benchmark-results.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-benchmark-results.md), [native-crypto-compatibility-matrix.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-compatibility-matrix.md), [native-crypto-impact-report.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-impact-report.md)

---

## 1. Purpose

Step 7.2B physical device verification proved pure-JS `PBKDF2-HMAC-SHA256` (`600,000` iterations) takes `~256 seconds` per key slot (`~514 seconds` for dual-slot `.rvbak` backup creation) on Android (`OPPO A16`). Step 7.3 benchmarked native/JSI alternatives under identical security parameters. Production `src/` currently wires [PendingApprovalCryptoProvider](file:///d:/learning/RUVILO/src/infrastructure/crypto/CryptoService.ts) (refusing execution without pure-JS fallback) pending explicit owner authorization.

---

## 2. Approved & Installed Production Dependencies (`2026-12-03`)

Installed with exact versions in root `package.json` and `package-lock.json`:
- `react-native-quick-crypto@1.1.10` (MIT)
- `react-native-nitro-modules@0.37.2` (MIT)
- `react-native-quick-base64@3.0.3` (MIT — resolved peer dependency of `react-native-quick-crypto@1.1.10`)

### Production Verification Evidence (`OPPO A16 CPH2269`, Android `12` / API `31`, `arm64-v8a`)
- **`PBKDF2-HMAC-SHA256` (`600,000` iters × 5, Nitro/C `fastpbkdf2` async):** Step 7.3 PoC measured **`99 ms` median** (`[134, 102, 98, 99, 97] ms`, `jsMaxGap: 70 ms`); Step 7.4 production `com.ruvilo.app` Release APK measured **`112 ms` median** (`[149, 105, 121, 111, 112] ms`).
- **`AES-256-GCM` + `AAD` + `128-bit` Tag + Tamper / Wrong-Key / Wrong-AAD Reject:** Production Release APK measured `1 MB` `55.6/111.1 MB/s`, `10 MB` `161.3/144.9 MB/s`, `RVBAK2=PASS`.
- **`CSPRNG` (`randomBytes` / OpenSSL `RAND_bytes`) & OpenSSL Cross-Vectors:** **`PASS`** (ASCII + Unicode PBKDF2 + AES-GCM vectors).
- **SQLCipher Coexistence:** Debug (`66,993,292` B) & Release (`44,705,116` B) `arm64-v8a` APKs package `libQuickCrypto.so`, `libNitroModules.so`, `libcrypto.so`, `libexpo-sqlite.so`; live runtime confirmed `SQLCipher active: 4.7.0 community`.
- **Expo Config Plugin:** `"react-native-quick-crypto"` configured in [app.json](file:///d:/learning/RUVILO/app.json) and verified via `npx expo prebuild --platform android --clean --no-install` (`EXIT=0`).

---

## 3. Ratified `ADR-011` Amendment

[ADR-011.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-011.md) has been amended on `2026-12-03` to record:
1. Production adoption of `react-native-quick-crypto@1.1.10`, `react-native-nitro-modules@0.37.2`, and `react-native-quick-base64@3.0.3` inside [QuickCryptoProvider.ts](file:///d:/learning/RUVILO/src/infrastructure/crypto/QuickCryptoProvider.ts) and [FileChunkedStreamAdapters.ts](file:///d:/learning/RUVILO/src/infrastructure/crypto/FileChunkedStreamAdapters.ts) (`RVBAK2` 1 MiB chunked streaming).
2. Unchanged retention of all immutable `ADR-011` cryptographic parameters (`PBKDF2-HMAC-SHA256` `600,000` iterations, 128-bit CSPRNG salt, `AES-256-GCM`, 256-bit DEK, 96-bit IV, 128-bit tag, `SHA-256` manifest).
3. iOS (`15.1+`) remains **`SKIPPED — OUT OF SCOPE`** under the Android-only directive.
