# SQLCipher Proof-of-Concept Plan — RUVILO (`ADR-003`)

**Document Status:** `APPROVED` Plan (`2026-12-02`)  
**Related ADR:** [ADR-003.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-003.md)  
**Isolated PoC Location:** `poc/sqlcipher-poc/` *(strictly isolated from future `src/`, `tests/`, and `assets/`)*

---

## 1. Objective

Validate technical feasibility of **Expo Development Builds (`ADR-002`)** + **`expo-sqlite` with SQLCipher (`ADR-003`)** + **Keystore/Keychain (`PoC-003`)** + **WAL snapshot export (`ARCH-FIX-001` §H)** + **AES-256-GCM / PBKDF2-HMAC-SHA256 `600,000` iterations portable backup & replacement-device restore (`ADR-011`, `OD-013`)** prior to starting production RUVILO implementation.

---

## 2. Candidate Evaluation Scope (Phase A)

Evaluate using official documentation and live npm registry metadata (`2026-12-02`):
1. `expo-sqlite` (standard unencrypted baseline — for comparison only; not production target)
2. `expo-sqlite` with `useSQLCipher: true` (Expo SDK 55: `55.0.20` vs. Expo SDK 58: `58.0.18`)
3. `@op-engineering/op-sqlite` (`19.0.6`) with `sqlcipher: true`
4. `react-native-nitro-sqlite` (`10.5.0`, evaluated as secondary non-SQLCipher/JSI reference)

---

## 3. Eight Mandatory Verification Tests (Phase B)

| PoC ID | Area | Verification Procedure & Pass Criteria |
|---|---|---|
| `PoC-001` | **Native Compatibility** | Configure `expo-sqlite` `{ "useSQLCipher": true }` + `expo-secure-store`, run `npx expo prebuild`, compile Android Development Build (and iOS Development Build where macOS/Xcode is available), and assert `PRAGMA cipher_version;` returns a non-empty SQLCipher version string at runtime. |
| `PoC-002` | **Database Encryption** | Create encrypted DB with `PRAGMA key`, insert sample rows, close, reopen with correct key (assert rows readable), and attempt reopen with missing/wrong key (assert failure/exception). |
| `PoC-003` | **Secure Key Storage** | Generate CSPRNG 256-bit DB key at runtime, store exclusively in Android Keystore / iOS Keychain (`expo-secure-store`), never hardcode keys or store in `application_settings`. |
| `PoC-004` | **WAL Mode** | Enable `PRAGMA journal_mode = WAL`, insert committed data across reopen, and verify snapshot consistency while active transactions exist. |
| `PoC-005` | **Encrypted DB Migration** | Initialize `v1` schema (`PRAGMA user_version = 1`), execute transactional migration to `v2`, reopen encrypted DB, and assert `user_version = 2` and row integrity. |
| `PoC-006` | **Consistent Snapshot Export** | Test `VACUUM INTO` and `backupDatabaseAsync` on encrypted WAL SQLite, verify committed WAL frames are included, and verify encryption/re-key behavior for portable export. |
| `PoC-007` | **Portable Backup Encryption** | Package snapshot + manifest (`SHA-256`) into compressed bundle, encrypt with AES-256-GCM + `PBKDF2-HMAC-SHA256` (`600,000` iterations, 128-bit CSPRNG salt) + optional 256-bit Recovery Key slot, and verify AES-GCM auth tag & manifest checksums. |
| `PoC-008` | **Replacement-Device Restore** | Simulate Device A backup creation and Device B clean restore without Device A Keystore/Keychain using portable passphrase/recovery key; verify restored DB open, schema version, rows, and negative rejection of wrong passphrase & tampered archive bytes. |
