# Proposed Owner Approval: Production Native Cryptography Dependency (`ADR-011`)

**Proposal Date:** `2026-12-03`  
**Status:** `PROPOSED — AWAITING OWNER APPROVAL` *(Not installed in production `package.json`; not ratified)*  
**Branch:** `dev`  
**Supporting Evidence:** [native-crypto-investigation.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-investigation.md), [native-crypto-benchmark-results.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-benchmark-results.md), [native-crypto-compatibility-matrix.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-compatibility-matrix.md)

---

## 1. Purpose

Step 7.2B physical device verification proved pure-JS `PBKDF2-HMAC-SHA256` (`600,000` iterations) takes `~256 seconds` per key slot (`~514 seconds` for dual-slot `.rvbak` backup creation) on Android (`OPPO A16`). Step 7.3 benchmarked native/JSI alternatives under identical security parameters. Production `src/` currently wires [PendingApprovalCryptoProvider](file:///d:/learning/RUVILO/src/infrastructure/crypto/CryptoService.ts) (refusing execution without pure-JS fallback) pending explicit owner authorization.

---

## 2. Proposed Production Dependency Addition

Add the following MIT-licensed packages to root `package.json`:
- `react-native-quick-crypto@1.1.10`
- `react-native-nitro-modules@0.37.2`
- `react-native-quick-base64@>=3.0.0` *(peer requirement of `react-native-quick-crypto@1.1.10`)*

### Verified Evidence (`OPPO A16`, Android `12` / API `31`, `arm64-v8a`)
- **`PBKDF2-HMAC-SHA256` (`600,000` iters, async Nitro/C `fastpbkdf2`):** **`99 ms` median** (`runs: [134, 102, 98, 99, 97] ms`, `jsMaxGap: 70 ms`; `~2,591×` faster than pure TS).
- **`AES-256-GCM` (`1 MB / 10 MB / 50 MB`, AAD + 128-bit tag + tamper reject):** **`162–250 MB/s`** (`PASS`).
- **`CSPRNG` (`randomBytes` / OpenSSL `RAND_bytes`):** **`PASS`**.
- **Cross-Implementation Parity:** Bit-for-bit match against Node OpenSSL & pure TS (`PASS`).
- **SQLCipher Coexistence:** Static OpenSSL `3.6.2-3` (`-Wl,--exclude-libs,ALL`), zero `libcrypto.so` collision with `expo-sqlite@55.0.20` (`PRAGMA cipher_version = 4.7.0 community`).
- **Expo Config Plugin:** Uses bundled `react-native-quick-crypto/app.plugin.js` cleanly with `npx expo prebuild --clean`.

---

## 3. Proposed `ADR-011` Amendment (Pending Approval)

Upon owner sign-off, update `ADR-011` Decision Consequences/Implementation section to:
1. Adopt **`react-native-quick-crypto@1.1.10`** (+ `react-native-nitro-modules@0.37.2`) as the production implementation of [NativeCryptoProvider](file:///d:/learning/RUVILO/src/infrastructure/crypto/CryptoService.ts) backing [ChunkedBackupStreamCodec](file:///d:/learning/RUVILO/src/infrastructure/crypto/ChunkedArchiveFormat.ts) (`RVBAK2` 1 MiB chunked authenticated streaming to keep mobile RAM bounded).
2. Retain all immutable `ADR-011` cryptographic parameters (`PBKDF2-HMAC-SHA256` `600,000` iterations, 128-bit CSPRNG salt, `AES-256-GCM`, 256-bit DEK, 96-bit IV, 128-bit tag, `SHA-256` manifest).
3. Explicitly note iOS (`15.1+`) verification remains `NOT TESTED` until executed on macOS/Xcode.
