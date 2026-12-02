# SQLCipher Proof-of-Concept Plan — RUVILO (`ADR-003`)

**Document Status:** `APPROVED` Plan (Updated `2026-12-02` for Step 7.1 Test Harness Corrections)  
**Related ADR:** [ADR-003.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-003.md), [ADR-011.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-011.md)  
**Isolated PoC Location:** `poc/sqlcipher-poc/` *(strictly isolated from future `src/`, `tests/`, and `assets/`)*

---

## 1. Objective

Validate technical feasibility of **Expo Development Builds (`ADR-002`)** + **`expo-sqlite@55.0.20` with SQLCipher (`ADR-003`)** + **Keystore/Keychain (`PoC-003`)** + **WAL snapshot export (`ARCH-FIX-001` §H)** + **AES-256-GCM / PBKDF2-HMAC-SHA256 `600,000` iterations portable backup & replacement-device restore (`ADR-011`, `OD-013`)** prior to starting production RUVILO implementation.

---

## 2. Candidate Evaluation Scope (Phase A)

Evaluate using official documentation and live npm registry metadata (`2026-12-02`):
1. `expo-sqlite` (standard unencrypted baseline — comparison only; rejected as production target)
2. `expo-sqlite` with `useSQLCipher: true` (Expo SDK `55`: `55.0.20` vs. Expo SDK `58`: `58.0.18`)
3. `@op-engineering/op-sqlite` (`19.0.6`) with `sqlcipher: true` (fallback candidate if `expo-sqlite` SQLCipher fails)
4. `react-native-nitro-sqlite` (`10.5.0`, secondary non-primary JSI reference)

---

## 3. Mandatory Verification Stages & Pass Criteria (Updated Step 7.1)

Every test reports strictly one status: **`PASS`**, **`FAIL`**, **`BLOCKED`**, or **`NOT TESTED`**, explicitly separated across six layers: *(1) Source-code inspection, (2) TypeScript validation, (3) Expo prebuild, (4) Native compilation, (5) Device runtime testing, (6) Cross-device restore testing*.

| PoC ID / Stage | Area | Verification Procedure & Pass Criteria (`poc/sqlcipher-poc/`) |
|---|---|---|
| `PoC-001` *(Stage 2)* | **Native Compatibility & SQLCipher Init** | Configure `expo-sqlite` `{ "useSQLCipher": true }` + `expo-secure-store`; run `npx expo prebuild`; compile Android (`API 26+`) & iOS (`15.1+`) Development Builds. At runtime, enforce `{ useNewConnection: true }`, apply `PRAGMA key = "x'...'"` **before** any query, require non-empty `PRAGMA cipher_version;`, verify reopen after simulated restart via SecureStore, and prove missing/malformed/corrupted keys throw controlled errors. |
| `PoC-002` *(Stage 3)* | **Database Encryption & Wrong-Key Non-Corruption** | 1) Create DB with CSPRNG 256-bit key; 2) insert records; 3) close DB; 4) reopen (`{ useNewConnection: true }`) with wrong 256-bit key; 5) prove data & `sqlite_master` reads fail; 6) close failed handle cleanly; 7) reopen with original key; 8) prove all original records remain readable and unmodified. |
| `PoC-003` *(Stage 2/6)* | **Secure Key Storage** | Generate CSPRNG 256-bit DB key at runtime and store exclusively in Android Keystore / iOS Keychain (`expo-secure-store` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`); never hardcode keys or store in SQLite. |
| `PoC-004` *(Stage 5)* | **WAL Mode & Snapshot Consistency** | Enable `PRAGMA journal_mode = WAL;`; persist committed WAL rows across close/reopen; verify uncommitted/rolled-back writes never appear; verify concurrent reader transaction consistency. |
| `PoC-005` *(Stage 4)* | **Persisted Encrypted Migration & Rollback** | 1) Create true `v1` DB (`PRAGMA user_version = 1`) and close; 2) simulate restart and reopen confirming persisted `user_version = 1`; 3) simulate failed DDL+DML migration using single-connection `BEGIN IMMEDIATE` / `ROLLBACK` (avoiding `withExclusiveTransactionAsync`'s un-keyed new `Transaction` connection) and confirm `user_version` stays `1`; 4) execute clean `v1 -> v2` migration, close, reopen, and assert `user_version = 2` and original rows intact. |
| `PoC-006` *(Stage 5)* | **Encrypted Export (`VACUUM INTO` & `backupDatabaseAsync`)** | Export live WAL DB via `VACUUM INTO` and `SQLite.backupDatabaseAsync`; inspect raw file bytes to prove header does **not** contain plaintext `"SQLite format 3\0"`; prove unkeyed open fails; prove keyed open contains committed-only data; verify `backupDatabaseAsync` negative behavior on unkeyed destination. |
| `PoC-007` *(Stage 6)* | **Portable Backup Envelope Encryption** | Re-key `VACUUM INTO` staging snapshot via `PRAGMA rekey` to a per-backup portable DB key; compute `SHA-256` manifest (`db_sha256`, `attachments_sha256`); encrypt bundle + key with `AES-256-GCM` + `PBKDF2-HMAC-SHA256` (`600,000` iterations, 128-bit CSPRNG salt, AAD header) with `passphrase` & optional `recovery_key` slots (`ADR-011`). |
| `PoC-008` *(Stage 6)* | **Replacement-Device & Interrupted Restore** | Simulate Device B (`0` access to Device A SecureStore): verify wrong passphrase, wrong recovery key, header tamper & ciphertext tamper rejection; verify SHA-256 integrity; decrypt via passphrase & optional recovery key; simulate crash at `'SWAPPING'` with `restore_state.json` & safety-copy rollback; apply restored DB, re-key to fresh Device B SecureStore key, reopen, and verify schema & rows. |
