# Android Production Foundation Validation Report — RUVILO

**Date:** `2026-12-03`  
**Branch:** `dev`  
**Target Platform:** Android (`API 26+` / `NFR-COMPAT-001`, physical test device OPPO A16 `CPH2269`, Android `12` / API `31`, `arm64-v8a`)  
**iOS Status:** **`NOT TESTED`** *(Explicitly excluded from this Android fast-track phase)*  
**Cross-Device 2-Phone Physical Restore (`PoC-008`):** **`NOT TESTED`** *(Single physical device available)*

---

## 1. Automated Verification Summary

| Check | Command | Exit Code | Scope & Result |
|---|---|---|---|
| **TypeScript (`strict`)** | `npm run typecheck` (`tsc --noEmit`) | `0` | **`PASS`** across `index.js`, `src/**/*`, `tests/**/*` |
| **ESLint & Layer Boundaries** | `npm run lint` (`eslint "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"`) | `0` | **`PASS`** (`*/domain/**` purity & screen-to-repository restrictions enforced) |
| **Unit Tests** | `jest` (`tests/unit/core/corePrimitives.test.ts`) | `0` | **`5/5` `PASS`** (`MoneyPaise`, `BusinessDate`, `Logger` redaction, `SessionGuard`, `PendingApprovalCryptoProvider`) |
| **Database Integration Tests** | `jest` (`tests/integration/database/databaseFoundation.test.ts`, Node `node:sqlite`) | `0` | **`5/5` `PASS`** (`KeyManager`, 25 tables + `schema_migrations`, migration upgrade/rollback + safety backup, `TransactionManager` rollback, composite tenant FKs, `OD-001` delete guard, `FINALIZED` payroll immutability trigger) |
| **Streaming & Crash Recovery Tests** | `jest` (`tests/integration/backup-restore/streamingAndCrashRecovery.test.ts`) | `0` | **`2/2` `PASS`** (`RVBAK2` 1 MiB chunked AES-GCM order/truncation/duplicate/tamper rejection via test OpenSSL adapter; `RestoreStateStore` interrupted swap rollback) |
| **Expo Android Prebuild** | `npx expo prebuild --platform android --clean --no-install` | `0` | **`PASS`** (`newArchEnabled=true`, `expo.sqlite.useSQLCipher=true`, `withSqlCipherOpenSsl` injected) |
| **Android `arm64-v8a` Debug & Release APKs** | `.\gradlew.bat assembleDebug assembleRelease --no-daemon "-PreactNativeArchitectures=arm64-v8a"` | `0` | **`PASS`** in `20m 2s` (`1204.69s` cold dual build); Debug APK **`55,507,885` B (`52.9 MB`)**; Release APK **`33,548,641` B (`32.0 MB`)**; both bundle `lib/arm64-v8a/libcrypto.so` + `libexpo-sqlite.so` + `libhermesvm.so` + `librnscreens.so` |
| **Physical Device Install & Cold Boot** | `adb install --no-streaming -r` + `am start -W -S -n com.ruvilo.app/.MainActivity` | `0` | **`PASS`** on OPPO A16 (`46.3 MB/s`, `0.690s`, Cold `TotalTime: 2182 ms`), `SQLCipher 4.7.0 community`, Schema `v1`, `newlyProvisioned=true` |
| **DB Persistence Across App Restart** | Tap Create Workspace → `am force-stop com.ruvilo.app` → cold start | `0` | **`PASS`** (Restart Cold `TotalTime: 713 ms`; `newlyProvisioned=false`; `Schema up-to-date at v1`; UI shows `Persisted Owners: 1 · Businesses: 1` for `Primary Owner · Primary Business (INR)`) |

---

## 2. Pending Owner Approval Gate

- Native crypto dependency ([native-crypto-approval-proposal.md](file:///d:/learning/RUVILO/docs/02-architecture/native-crypto-approval-proposal.md)) is staged **without installing unapproved packages**. Backup/restore runtime encryption throws `CryptoProviderNotConfiguredError` via `PendingApprovalCryptoProvider` until `react-native-quick-crypto@1.1.10` + `react-native-nitro-modules@0.37.2` + `react-native-quick-base64` are explicitly approved by the owner.
