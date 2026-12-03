# Step 7.4 — Native Cryptography Implementation & Security Impact Report

**Date:** `2026-12-03`  
**Branch:** `dev`  
**Phase / Step:** Phase 2 — Step 7.4 (`APPROVAL_PENDING` / `BLOCKED` on owner sign-off)  
**Proposed Packages (NOT INSTALLED):**
- `react-native-quick-crypto@1.1.10` (MIT)
- `react-native-nitro-modules@0.37.2` (MIT)
- `react-native-quick-base64@>=3.0.0` (MIT)

---

## 1. Existing Production & PoC Inspection

- **Production Guard Inspected:** [PendingApprovalCryptoProvider](file:///d:/learning/RUVILO/src/infrastructure/crypto/CryptoService.ts) is wired in [container.ts](file:///d:/learning/RUVILO/src/app/container.ts) and rejects backup/restore crypto operations with `CryptoProviderNotConfiguredError`—ensuring zero silent degradation to pure JavaScript.
- **Step 7.3 Benchmark Evidence Inspected:** Verified on OPPO A16 (`CPH2269`, Android `12` / API `31`, `arm64-v8a`) in [native-crypto-benchmark-results.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-benchmark-results.md):
  - `PBKDF2-HMAC-SHA256` (`600,000` iters × 5 runs, Nitro C `fastpbkdf2` async): **`99 ms` median** (`[134, 102, 98, 99, 97] ms`, `jsMaxGap: 70 ms`, `~2,591×` speedup vs `256,534 ms` pure-TS).
  - `AES-256-GCM` (`1 MB / 10 MB / 50 MB`, AAD + 128-bit tag + tamper reject): **`162–250 MB/s`**, `PASS`.
  - `CSPRNG` (`randomBytes` via OpenSSL `RAND_bytes`) and Node/Pure-TS bit-for-bit cross-vectors: **`PASS`**.
  - `SQLCipher 4.7.0 community` coexistence: **`PASS`** (`libQuickCrypto.so` statically links OpenSSL `3.6.2-3` with `-Wl,--exclude-libs,ALL`; zero `libcrypto.so` collision).

---

## 2. Security Impact Assessment

| Security Requirement | Compliance With Proposed Integration |
|---|---|
| `PBKDF2-HMAC-SHA256`, `600,000` iterations | **Preserved** (`HybridPbkdf2::pbkdf2` executes C `fastpbkdf2_hmac_sha256` off JS thread). |
| `128-bit` random salt & unique `96-bit` IV | **Preserved** via `QuickCrypto.randomBytes` (`OpenSSL RAND_bytes`) and `RVBAK2` per-chunk `noncePrefix(8) \|\| chunkIndex(4)` derivation in [ChunkedArchiveFormat.ts](file:///d:/learning/RUVILO/src/infrastructure/crypto/ChunkedArchiveFormat.ts). |
| `AES-256-GCM` + `AAD` + `128-bit` auth tag | **Preserved** via OpenSSL `createCipheriv('aes-256-gcm')` + `setAAD` + `getAuthTag` / `setAuthTag`. |
| `SHA-256` manifest | **Preserved** (`QuickCrypto.createHash('sha256')`). |
| Zero `Math.random()` & zero JS fallback | **Preserved** (`PendingApprovalCryptoProvider` replaced directly by native-only `QuickCryptoProvider`; no JS KDF fallback path). |
| Low-RAM memory safety | **Mitigated** via `RVBAK2` 1 MiB chunked streaming (`ChunkedBackupStreamCodec`) + `expo-file-system` `FileHandle`, avoiding `50 MB` full-buffer duplication seen in Step 7.3 (`370 MB` Java heap peak). |

---

## 3. Exact Planned Code Changes After Owner Approval

1. Install approved dependencies in root `package.json`: `react-native-quick-crypto@1.1.10`, `react-native-nitro-modules@0.37.2`, `react-native-quick-base64`.
2. Add `"react-native-quick-crypto"` plugin entry to [app.json](file:///d:/learning/RUVILO/app.json) and run `npx expo prebuild --platform android --clean`.
3. Add `src/infrastructure/crypto/QuickCryptoProvider.ts` implementing `NativeCryptoProvider` (`pbkdf2` async, `aes-256-gcm`, `sha256`, `randomBytes`), wire it in [container.ts](file:///d:/learning/RUVILO/src/app/container.ts), and amend [ADR-011.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-011.md).
4. Execute Android Debug + Release APK builds and on-device OPPO A16 encryption, decryption, tamper rejection, wrong-credential rejection, and cross-vector tests.
