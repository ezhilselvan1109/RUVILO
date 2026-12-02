# Database Migration Strategy — RUVILO

**Document Status:** `APPROVED` (`2026-12-02` — Subject to `ADR-003` SQLCipher Encrypted Migration PoC)  
**Scope:** Versioned forward-only SQLite schema migration pipeline supporting offline upgrades, SQLCipher encrypted DBs, and cross-version backup restoration.  
*(Executable SQL migration files are deferred to implementation phase.)*

---

## 1. Initial Schema Version & Numbering

- **Initial Version:** `v1` (integer `1`), corresponding to the baseline MVP `25`-table schema in [database-design.md](file:///d:/learning/RUVILO/docs/02-architecture/database-design.md).
- **Version Tracking:**
  - SQLite `PRAGMA user_version` stores the current integer schema version (`1`, `2`, `3`, ...).
  - A companion `schema_migrations` internal metadata table (`version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum_sha256 TEXT NOT NULL, applied_at_utc TEXT NOT NULL`) records audit details for every applied migration.
- **Migration Naming Convention:** Sequential zero-padded integers paired with descriptive TypeScript module names:
  - `0001_initial_mvp_schema.ts`
  - `0002_add_example_column.ts`

---

## 2. Forward Migrations & Transaction Handling

1. **Forward-Only Discipline:** Once a migration version is shipped in a release build, its definition is immutable. Schema fixes in subsequent releases add a new migration (`N + 1`) rather than editing past migrations.
2. **Startup Execution:** On app startup (after opening the SQLCipher DB with key from Secure Storage and clearing/recovering any restore-in-progress crash marker per `ARCH-FIX-001` §G, and immediately after a Drive restore), `MigrationRunner` inspects `PRAGMA user_version` and runs all pending migrations `current + 1 ... TARGET_VERSION` sequentially before exposing repositories to the Application layer.
3. **Atomic Per-Migration Transactions:**
   - Every migration executes inside `BEGIN EXCLUSIVE` / `BEGIN IMMEDIATE`:
     1. Execute DDL/DML statements.
     2. Insert row into `schema_migrations`.
     3. Update `PRAGMA user_version = <N>`.
     4. Execute `PRAGMA foreign_key_check` inside the transaction before `COMMIT`.
   - Note: Changes to `PRAGMA foreign_keys` cannot occur inside a transaction—`MigrationRunner` disables/re-enables `foreign_keys` only outside the transaction when SQLite table-rebuild (`CREATE TABLE new ... INSERT ... DROP ... RENAME`) is required, and always verifies `PRAGMA foreign_key_check` returning 0 violations prior to commit.

---

## 3. Pre-Migration Safety Backup & Failure Recovery

- **Pre-Upgrade Local Safety Copy:** Before executing migrations when `current_version < TARGET_VERSION`, `MigrationRunner` creates and verifies a local point-in-time file copy of the SQLite database (`ruvilo_pre_migration_v{current}.db.bak`) in app-private storage. Under `ADR-003`, encrypted migration execution must pass the mandatory 8-point SQLCipher PoC before implementation.
- **Failure Recovery:**
  1. If any migration SQL statement or `foreign_key_check` fails, the transaction executes `ROLLBACK`, leaving `user_version` at the last known good version.
  2. If the OS kills the process mid-upgrade or corruption is detected, startup recovery restores the `ruvilo_pre_migration_v{current}.db.bak` file cleanly and presents a clear diagnostic screen (`Recovery / Restore from Google Drive` option) rather than launching against a half-migrated schema.
  3. Upon successful completion of all migrations up to `TARGET_VERSION`, the temporary pre-migration `.bak` file is cleaned up after verification.

---

## 4. Database Upgrades & Backward Compatibility (Restore Scenarios)

Because users can restore an older Google Drive backup onto a newer installed version of RUVILO:

| Scenario | Behavior |
|---|---|
| `backup.schema_version == app.TARGET_VERSION` | Direct atomic swap; `MigrationRunner` confirms `0` pending migrations. |
| `backup.schema_version < app.TARGET_VERSION` | Restore swaps in the older SQLite file in staging/atomic step, then immediately executes forward migrations `backup.schema_version + 1 ... TARGET_VERSION`. All migrations must preserve historical financial and payroll data without loss. |
| `backup.schema_version > app.TARGET_VERSION` | **Incompatible Newer Backup:** Restore aborts cleanly before touching local data and instructs the user to update RUVILO to the latest app version before restoring. |

*(Note: App downgrade against an already-migrated local database is unsupported; therefore destructive migrations require pre-upgrade local safety backups and prior user backup guidance.)*

---

## 5. Testing Migrations

Every migration (`v1`, `v2`, ...) requires automated tests under `tests/integration/database/`:
1. **Fresh Install Test:** Apply `0001..N` onto an empty DB and verify all tables, indexes, and constraints.
2. **Incremental Upgrade Test:** Seed a `v(N-1)` fixture database containing realistic multi-owner, multi-business, payroll snapshot, advance, and transaction rows; run migration `N`; assert 100% row preservation and monetary invariance.
3. **Rollback / Fault-Injection Test:** Simulate failure mid-migration and assert clean rollback / safety-backup recovery.
4. **Restore-and-Migrate Test:** Restore a `v1` snapshot into a `vN` runner and verify forward migration passes `PRAGMA foreign_key_check`.

---

## 6. Illustrative Migration Versioning Example

```text
Migration Registry (Illustrative Only):
  v1 -> 0001_initial_mvp_schema
        Creates 25 baseline MVP tables, composite tenant FKs, triggers, unique constraints, and indexes.
        Sets PRAGMA user_version = 1.

  v2 -> 0002_example_add_payroll_note_index  (hypothetical future upgrade)
        BEGIN IMMEDIATE;
          ALTER TABLE payroll_items ADD COLUMN internal_note TEXT NULL;
          CREATE INDEX idx_payroll_items_period_status ON payroll_items(payroll_period_id, status);
          INSERT INTO schema_migrations(version, name, checksum_sha256, applied_at_utc) VALUES (...);
          PRAGMA foreign_key_check;
          PRAGMA user_version = 2;
        COMMIT;
```
