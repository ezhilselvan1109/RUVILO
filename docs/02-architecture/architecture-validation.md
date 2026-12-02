# Architecture Validation — RUVILO

**Document Status:** `APPROVED` (`2026-12-02` — Subject to `ADR-003` SQLCipher PoC & Unverified NFR Testing)  
**Purpose:** Validates that the approved architecture under `docs/02-architecture/` completely addresses every MVP module, core invariant, and platform requirement, and explicitly records unresolved technical risks and prerequisite PoC conditions.

---

## 1. MVP Module Coverage Validation

| # | MVP Module | Architecture Components Addressing Module | Database Tables | Related ADRs |
|---|---|---|---|---|
| 1 | **Owner Management** | `features/owners/*`, `SessionStore`, `SessionGuard`, `AuthGate` | `owners`, `application_settings` | `ADR-005`, `ADR-007` |
| 2 | **Business Management** | `features/businesses/*`, `BusinessLifecyclePolicy`, `SessionStore` | `businesses` | `ADR-007` |
| 3 | **Dashboard** | `features/dashboard/*` (read-only aggregated queries) | Reads `attendance`, `income_transactions`, `expense_transactions`, `payment_records`, `salary_advances` | `ADR-004`, `ADR-006` |
| 4 | **Employee Management** | `features/employees/*`, `EmployeeRepository` | `employees` | `ADR-006`, `ADR-007` |
| 5 | **Attendance Management** | `features/attendance/*`, `AttendanceCorrectionAudit` (`OD-002` Option C) | `attendance`, `attendance_correction_history`, `leave_records` *(optional)* | `ADR-006`, `ADR-007`, `ADR-008` |
| 6 | **Salary Configuration** | `features/salary/*`, `ProrationStrategy` | `salary_structures`, `salary_structure_history` | `ADR-008` |
| 7 | **Salary Advance** | `features/advances/*`, `PayrollAdvanceDeductionPort` | `salary_advances`, `advance_repayments`, `payment_records` | `ADR-008`, `ADR-009` |
| 8 | **Payroll** | `features/payroll/*`, `PayrollCalculator`, `PayrollStateMachine`, `TransactionManager` | `payroll_periods`, `payroll_items`, `payroll_adjustments`, `salary_payments`, `expense_transactions` | `ADR-004`, `ADR-008`, `ADR-009` |
| 9 | **Income Management** | `features/income/*`, `AttachmentFileStore` | `income_categories`, `income_transactions`, `payment_records`, `attachments` | `ADR-009` |
| 10 | **Expense Management** | `features/expenses/*`, `PayrollLinkGuard`, `AttachmentFileStore` | `expense_categories`, `expense_transactions`, `payment_records`, `attachments` | `ADR-009` |
| 11 | **Cash Management** | `features/cash/*`, `CashSummaryCalculator` | `payment_records`, `cash_adjustments` | `ADR-009` |
| 12 | **Reports** | `features/reports/*` (business-scoped, owner-consolidated grouped by currency, `CloseMonthUseCase` per `OD-007`) | Read queries + `closed_periods`, `period_unlock_logs` | `ADR-004`, `ADR-007`, `ADR-008`, `ADR-009` |
| 13 | **Google Drive Backup** | `features/backup/*`, `GoogleOAuthService`, `GoogleDriveClient`, `CryptoService`, `ArchiveService`, `BackgroundBackupScheduler` | `backup_history`, `application_settings`, `attachments` | `ADR-010`, `ADR-011` |
| 14 | **Restore** | `features/restore/*`, `ExecuteAtomicRestoreUseCase`, `MigrationRunner` | Restores full SQLite DB + `attachments` + logs `backup_history` | `ADR-010`, `ADR-011`, `ADR-012` |
| 15 | **Settings & Security** | `features/settings/*`, `SecureStorageService`, `PinService`, `BiometricAuthService` | `application_settings` (non-secrets) + OS Keychain/Keystore (secrets) | `ADR-001`, `ADR-005` |

---

## 2. Core Architectural & Cross-Cutting Requirements Validation

| Requirement / Invariant | Architecture Component(s) Ensuring Compliance | Verification Mechanism |
|---|---|---|
| **Offline-first operations (`NFR-OFFLINE-001`)** | All 12 operational & reporting modules read/write strictly to local SQLite (`SQLiteClient`); zero network dependencies outside `infrastructure/google-drive/`. | Airplane-mode E2E suite (`Maestro`) + offline Jest integration tests. |
| **Multiple owners (`BR-001`)** | `owners` table + `SessionStore.activeOwnerId` + `SwitchOwnerUseCase` clearing prior UI state. | Multi-owner Jest/integration tests + UI switcher tests. |
| **Multiple businesses (`BR-002`)** | `businesses` table (`owner_id` FK) + `SwitchBusinessUseCase`. | Multi-business switching integration tests. |
| **Strict owner isolation (`FR-OWNER-004`)** | `SessionGuard` + composite FK `(business_id, owner_id)` on `employees`, `payroll_periods`, `income_transactions`, `expense_transactions`, `payment_records`, `cash_adjustments`, `closed_periods`, `attachments` + `WHERE owner_id = ?` in Consolidated Reports. | Negative SQLite & repository isolation tests verifying Owner A cannot query/mutate/aggregate Owner B records. |
| **Strict business isolation (`FR-BUSINESS-005`)** | Composite FKs `(employee_id, business_id)`, `(attendance_id, business_id)`, `(attendance_correction_id, business_id)`, `(salary_structure_id, business_id)`, `(category_id, business_id)`, `(payroll_period_id, business_id)`, `(payroll_item_id, business_id)`, `(salary_payment_id, business_id)`, `(salary_advance_id, business_id)`, `(closed_period_id, business_id)` + mandatory `TenantScope` in all repositories. | Negative FK constraint tests confirming cross-business linkage fails at SQLite engine level. |
| **Payroll history preservation (`FR-PAYROLL-002`, `DR-002`)** | `salary_structure_history` versioning + materialized `*_snapshot*` columns on finalized `payroll_items` + read-only slip/report queries. | Integration test updating salary after finalization and asserting zero change to finalized slip/report. |
| **Salary advance recovery (`FR-ADVANCE-001`–`004`)** | `salary_advances` + `advance_repayments` ledger + partial unique index `UNIQUE (payroll_item_id, salary_advance_id) WHERE payroll_item_id IS NOT NULL AND status = 'APPLIED'` + `BEGIN IMMEDIATE` balance re-check. | Unit & integration tests covering issuance, partial manual repayment, payroll deduction, and duplicate-finalization prevention. |
| **Financial transaction consistency (`NFR-DB-001`)** | `TransactionManager` wrapping `income`/`expense`/`salary_payments`/`advances` + `payment_records` (`UNIQUE (source_type, source_id) WHERE status = 'POSTED'` + `UNIQUE (salary_payment_id) WHERE salary_payment_id IS NOT NULL AND status = 'ACTIVE'`). | Fault-injection rollback tests + double-posting negative tests. |
| **Cash vs. profit separation (`FR-CASH-002`)** | `payment_records` (`payment_method` = `CASH`/`UPI`/`BANK`/`CARD`), `cash_adjustments` (`CHECK (payment_method = 'CASH')`, excluded from P&L), and `CashSummaryCalculator` computing distinct `Cash Balance`, `Operating Surplus`, `Cash-Basis Net Profit`, and `Payable Salaries`. | Unit test suite (`AC-CASH-002`) with mixed Cash/UPI/Advance/Bank Salary scenarios. |
| **Backup & restore (`FR-BACKUP-*`, `FR-RESTORE-*`)** | WAL-compatible snapshot (`VACUUM INTO` / backup API, subject to `ADR-003` SQLCipher PoC) + attachment packaging + SHA-256 `manifest.json` + ZIP + AES-256-GCM + `appDataFolder` resumable upload + verified local safety backup & crash marker (`restore_state.json`). | Snapshot creation, SHA-256 tamper rejection, offline failure preservation, and rollback tests. |
| **Replacement device recovery (`NFR-SECURITY-002`)** | Portable envelope encryption (DEK wrapped by KEK derived from user Passphrase / optional Recovery Key via `PBKDF2-HMAC-SHA256`, `600,000` iterations) — zero dependency on Device A Keystore/Keychain. | Clean-environment restore test on Device B using only Google Drive + recovery credential. |
| **Android & iOS support (`NFR-COMPAT-001`, `002`)** | React Native New Architecture (0.76+), Expo Development Builds (`ADR-002`), `WorkManager` + `BGTaskScheduler`, Android `API 26+`, iOS `15.1+`. | Compatibility matrix check + cross-platform build & Maestro E2E flows. |

---

## 3. Unresolved Technical Risks & Mitigation Plan

| Risk ID | Technical Risk | Impact | Mitigation in Architecture |
|---|---|---|---|
| `TR-001` | **OS kills or indefinitely defers automatic background backups** (`WorkManager` Doze / iOS `BGTaskScheduler` 30s limit) | Automatic backups may lag behind user expectations. | Treat automatic backups strictly as best-effort; store `last_local_mutation_utc`; show honest "Last Backup" indicator and trigger non-blocking foreground catch-up prompt on app open when online. |
| `TR-002` | **Large attachment sets exceed background task time/memory limits** | Automatic backup timeout or OOM during zip/encrypt. | Compress/encrypt via streaming native libraries; avoid base64 whole-archive reads in JS; cap/compress uploaded receipt images and use resumable Drive uploads. |
| `TR-003` | **Google OAuth `client_secret` exposure risk** if native SDK requires server auth code exchange | Violates `SEC-005` ("zero secrets in source control"). | Use PKCE OAuth (`expo-auth-session` / `react-native-app-auth`) or verify native Google Sign-In flow works cleanly without embedding any client secret in APK/IPA. |
| `TR-004` | **User loses both device and recovery credential (`OD-013`)** | Encrypted Drive backups become permanently unrecoverable. | Require explicit user acknowledgment + recovery key export/verification test during backup encryption setup. |
| `TR-005` | **SQLCipher native compatibility / snapshot export under `expo-sqlite` (`ADR-003`)** | Blocks DB implementation if Expo SQLCipher breaks `VACUUM INTO`, migrations, or cross-device restore. | Mandatory 8-point SQLCipher PoC gate before coding; stop and escalate to owner rather than silently downgrading to unencrypted SQLite. |

---

## 4. Remaining Technical Prerequisites & Unverified Conditions

All `35` governance decisions (`OD-001`–`OD-014`, 7 `NFR-*` targets, `ADR-001`–`ADR-012`, `FIN-REC-001`, and `ARCH-FIX-001`) are **`APPROVED` (`2026-12-02`)**. Step 7 (`2026-12-02`) verified Phase D cross-document schema/crypto consistency ([architecture-consistency-review.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-consistency-review.md)), Expo SDK `55` (`RN 0.83.10`, `expo-sqlite@55.0.20`) prebuild configuration & Node.js cryptographic envelope simulation ([sqlcipher-poc-results.md](file:///d:/learning/RUVILO/docs/02-architecture/sqlcipher-poc-results.md), [expo-compatibility-matrix.md](file:///d:/learning/RUVILO/docs/02-architecture/expo-compatibility-matrix.md)), while recording **`OUTCOME D — NOT TESTED`** for on-device runtime checks. Implementation remains gated on:
1. **Mandatory 8-Point SQLCipher Proof-of-Concept (`ADR-003`)** passing on real/emulated Android (`API 26+`, clean NDK `27.0.12077973`) and iOS (`15.1+`, macOS/Xcode) runtimes (`PoC-001`–`PoC-006`, on-device `PoC-008`).
2. **Expo SDK `55` / React Native `0.83.10` Runtime OS Verification** (`NFR-COMPAT-001` Android `8.0+`, `NFR-COMPAT-002` iOS `15.1+`, `ADR-002`, `node >= 20.19.4`).
3. **NFR Benchmark Execution:** All 7 NFR targets remain **unverified until tested** on running release builds (`NFR-PERF-001`, `002`, `NFR-STARTUP-001`, `NFR-ACCESSIBILITY-001`, `NFR-SCALABILITY-001`, `NFR-COMPAT-001`, `002`).
