# Non-Functional Requirements — RUVILO

**Document Status:** `APPROVED` (`2026-12-02`)  
> **Note:** Numeric performance, scalability, accessibility, and OS targets below are **owner-approved acceptance targets** (`[APPROVED TARGET — UNVERIFIED UNTIL TESTED]`). None have been measured or verified on running code yet.

---

## 1. Offline Availability

### `NFR-OFFLINE-001` — Complete Offline Core Functionality
- **Requirement:** 100% of core business operations (Owner/Business management, Dashboard, Employees, Attendance, Salary Configuration, Salary Advances, Payroll, Income, Expenses, Cash Management, and Reports) shall operate without any active internet connection.
- **Measurement:** Execute full end-to-end test suite for all core modules with device Airplane Mode enabled; 0 network errors or blocked workflows.
- **Priority:** P0

---

## 2. Performance

### `NFR-PERF-001` — Screen Navigation & Local CRUD Latency `[APPROVED TARGET — UNVERIFIED UNTIL TESTED]`
- **Requirement:** Standard single-record local database writes (attendance, income/expense, advance) and screen transitions shall complete in **≤ 300 ms** at the 95th percentile on mid-range devices; bulk attendance for up to 200 employees shall complete in **≤ 600 ms**.
- **Measurement:** Automated UI/service timing benchmarks under simulated dataset (`NFR-SCALABILITY-001`).
- **Priority:** P1

### `NFR-PERF-002` — Report & Payroll Calculation Latency `[APPROVED TARGET — UNVERIFIED UNTIL TESTED]`
- **Requirement:** Monthly payroll calculation for up to 100 employees and monthly/consolidated monthly report aggregation shall complete in **≤ 1.5 seconds** on mid-range devices; five-year consolidated reports shall complete in **≤ 3.0 seconds**.
- **Measurement:** Integration benchmark testing payroll generation and report queries on seeded SQLite database.
- **Priority:** P1

---

## 3. Application Startup

### `NFR-STARTUP-001` — Cold & Warm Launch Time `[APPROVED TARGET — UNVERIFIED UNTIL TESTED]`
- **Requirement:** Cold application launch to the lock screen or active dashboard shall complete in **≤ 2.5 seconds** on mid-range Android and iOS devices; warm resume shall complete in **≤ 500 ms**.
- **Measurement:** Startup profiling on release builds on reference Android and iOS test devices.
- **Priority:** P1

---

## 4. Database Reliability

### `NFR-DB-001` — SQLite ACID Transactions & Crash Safety
- **Requirement:** All multi-step state mutations (e.g., payroll finalization + advance deduction + expense/cash entry; restore replacement) shall execute inside atomic SQLite transactions so a crash, battery loss, or OS termination never leaves partial or inconsistent records.
- **Measurement:** Automated fault-injection / rollback tests verifying all-or-nothing state on simulated errors.
- **Priority:** P0

---

## 5. Data Integrity

### `NFR-INTEGRITY-001` — Isolation, Uniqueness & Historical Immutability
- **Requirement:**
  1. Every business record shall remain strictly partitioned by `owner_id` and `business_id`.
  2. Duplicate attendance for the same employee and calendar date in a business shall be prevented at both domain and database levels.
  3. Finalized payroll records shall remain immutable against subsequent salary configuration edits.
  4. Advance outstanding balances shall always equal `advance_amount − sum(recorded_repayments)`.
- **Measurement:** Unit and integration invariant tests across isolation, attendance uniqueness, payroll snapshot immutability, and advance ledger reconciliation.
- **Priority:** P0

---

## 6. Security

### `NFR-SECURITY-001` — Local Access Control, Input Validation & Secret Hygiene
- **Requirement:**
  1. App lock (PIN/biometric per `OD-009`) shall gate entry when enabled/mandated.
  2. All user inputs shall be validated for type, range, and format before persistence; all SQL queries shall be parameterized.
  3. OAuth tokens shall reside solely in OS secure storage (Android Keystore / iOS Keychain).
  4. Zero API keys, OAuth secrets, or credentials shall exist in source control.
- **Measurement:** Static code/secret scan, SQL injection negative tests, and token storage audit.
- **Priority:** P0

### `NFR-SECURITY-002` — Encrypted Portable Backup Archives
- **Requirement:** Google Drive backup archives shall be encrypted client-side prior to upload using a cryptographic scheme recoverable on a replacement device without requiring the original device's hardware keystore.
- **Measurement:** Verify uploaded backup file cannot be parsed as plaintext SQLite/ZIP and can be decrypted and restored on a separate clean device using the recovery credential (`OD-013`).
- **Priority:** P0

---

## 7. Privacy

### `NFR-PRIVACY-001` — Local Custody & Minimal External Scope
- **Requirement:**
  1. RUVILO shall never transmit business, employee, or financial telemetry to third-party servers.
  2. Google OAuth scopes shall be restricted to the minimum Drive scope required for backup file management.
  3. Multiple local owner profiles on the same device shall not expose each other's business names, staff, or financial figures.
- **Measurement:** Network traffic inspection during offline and online usage; OAuth scope verification; cross-owner UI/query tests.
- **Priority:** P0

---

## 8. Backup Reliability

### `NFR-BACKUP-001` — Consistent Snapshot Creation & Failure Safety
- **Requirement:**
  1. Backups shall capture a consistent SQLite snapshot (no partial mid-write file copies) together with all referenced local attachments and an integrity manifest (SHA-256 checksum, app/schema version, timestamp).
  2. Failed or interrupted backups (offline, cancelled, Drive quota exceeded, expired OAuth) shall leave local data completely intact and record an accurate error state in backup history.
  3. Automatic backups shall gracefully handle OS background throttling without data corruption or silent false-success status.
- **Measurement:** Simulated mid-upload network drop, offline trigger, and manifest checksum verification tests.
- **Priority:** P0

---

## 9. Restore Reliability

### `NFR-RESTORE-001` — Atomic Verified Recovery on Same or Replacement Device
- **Requirement:**
  1. Restore shall validate backup integrity (checksum + decryption + schema compatibility) before touching live local data.
  2. Restoring over existing newer local data shall present an explicit warning and require confirmation (`OD-008`).
  3. Any failure during download, decryption, verification, or file replacement shall roll back cleanly so existing local data remains undamaged.
- **Measurement:** End-to-end backup-to-clean-device restore test and corrupted-archive negative test.
- **Priority:** P0

---

## 10. Usability

### `NFR-USABILITY-001` — Clear Financial Terminology & Destructive-Action Safeguards
- **Requirement:**
  1. The currently active Owner and Business context shall remain visibly indicated across operational screens to prevent accidental entry in the wrong business.
  2. Cash Balance, Operating Surplus, and Net Profit shall use distinct labels and brief explanatory tooltips/subtitles so they are never conflated.
  3. Irreversible or high-impact actions (payroll finalization, backup restore overwrite, deactivation/deletion) shall require explicit user confirmation.
- **Measurement:** UX checklist review and usability acceptance scenarios.
- **Priority:** P1

---

## 11. Accessibility

### `NFR-ACCESSIBILITY-001` — Mobile Accessibility Baseline `[APPROVED TARGET — UNVERIFIED UNTIL TESTED]`
- **Requirement:** Interactive controls on core flows shall provide accessibility labels/roles for TalkBack (Android) and VoiceOver (iOS), minimum touch targets of **44×44 pt (iOS) / 48×48 dp (Android)**, and WCAG AA text contrast (**≥ 4.5:1** for body text).
- **Measurement:** Accessibility linter checks and manual TalkBack/VoiceOver navigation pass on core flows.
- **Priority:** P2

---

## 12. Maintainability

### `NFR-MAINTAINABILITY-001` — Modular Feature Architecture & Test Coverage
- **Requirement:**
  1. Codebase shall use strict TypeScript (`strict: true`) organized by domain feature under `src/`.
  2. Business logic (payroll, advance balance, cash summaries, isolation filters) shall be decoupled from UI components so it can be unit-tested independently.
  3. Every implemented feature and bug fix shall have passing automated tests under `tests/`.
- **Measurement:** TypeScript compiler check, ESLint rules, and automated test suite execution.
- **Priority:** P0

---

## 13. Scalability of Local Data

### `NFR-SCALABILITY-001` — Local Dataset Volume Target `[APPROVED TARGET — UNVERIFIED UNTIL TESTED]`
- **Requirement:** The local SQLite database and UI lists shall remain responsive and stable up to **5 owner profiles**, **20 businesses per owner**, **200 employees per business**, **5 years of daily attendance records**, and **100,000 income/expense transactions** per device.
- **Measurement:** Seeded volume test verifying pagination/indexing performance and backup archive creation at target scale.
- **Priority:** P1

---

## 14. Android Compatibility

### `NFR-COMPAT-001` — Android Platform Support `[APPROVED TARGET — UNVERIFIED UNTIL TESTED]`
- **Requirement:** Application shall support **Android 8.0 (API 26)** and newer, covering standard phone form factors and modern scoped storage / WorkManager / Keystore APIs.
- **Measurement:** Build and smoke/regression test execution on minimum and latest supported Android API levels.
- **Priority:** P0

---

## 15. iOS Compatibility

### `NFR-COMPAT-002` — iOS Platform Support `[APPROVED TARGET — UNVERIFIED UNTIL TESTED]`
- **Requirement:** Application shall support **iOS 15.1** and newer across supported iPhone devices, using Keychain Services and Apple background task scheduling APIs appropriately.
- **Measurement:** Build and smoke/regression test execution on minimum and latest supported iOS versions.
- **Priority:** P0
