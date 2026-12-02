# Architecture Review Findings — RUVILO

**Document Status:** `AWAITING_OWNER_APPROVAL`  
**Scope:** Independent architectural and technical consistency review of all 11 architecture documents and 12 `PROPOSED` ADRs under `docs/02-architecture/`.  
**Governance Note:** Per Step 4 instructions, existing architecture documents were **not** silently modified. All identified defects, ambiguities, and proposed corrections are documented here for explicit owner approval.

---

## 1. Summary Review of All 12 ADRs

| ADR ID | Title | Current Status | Review Assessment |
|---|---|---|---|
| `ADR-001` | React Native Project Configuration | `PROPOSED` | Sound. Strict TS + New Arch 0.76+ + ESLint boundary rules align with `NFR-MAINTAINABILITY-001`. Needs iOS deployment target alignment (`NFR-COMPAT-002`: iOS 15.1+ vs 14.0+). |
| `ADR-002` | Expo Development Build vs React Native CLI | `PROPOSED` | **Detailed review in §2.1.** Recommended without accepting; Expo Development Builds offer strongest alignment with native needs. |
| `ADR-003` | SQLite Library Selection | `PROPOSED` | **Detailed review in §2.2.** `expo-sqlite` (Expo Dev Build) or `op-sqlite` (Bare CLI) are valid; SQLCipher trade-off & `VACUUM INTO` behavior require explicit confirmation. |
| `ADR-004` | Database Access & Repository Pattern | `PROPOSED` | Sound. Explicit parameterized SQL repositories + `TransactionManager` give full control over composite tenant FKs, partial unique indexes, and `VACUUM INTO`. |
| `ADR-005` | State Management | `PROPOSED` | Sound. Keeping Zustand strictly for transient session/UI state prevents dual-source-of-truth bugs against SQLite. |
| `ADR-006` | Feature-Based Modular Architecture | `PROPOSED` | Sound. 5-layer isolation keeps domain rules pure and Jest-testable across all 15 MVP modules. |
| `ADR-007` | Owner & Business Data Isolation | `PROPOSED` | Strong defense-in-depth (`SessionGuard` + composite tenant FKs). Minor composite FK gaps on 3 secondary references identified in §3. |
| `ADR-008` | Payroll Snapshot Strategy | `PROPOSED` | Sound core pattern. Missing 4 snapshot columns (`half_day_ratio_bps`, `overtime_rate_type`, `overtime_rate_value`, `standard_deductions`) and DB immutability triggers noted in §3. |
| `ADR-009` | Financial Transaction Architecture | `PROPOSED` | **Detailed review in §2.3.** Hybrid model validated; minor audit-trail & `cash_adjustments` clarity improvements noted in §3. |
| `ADR-010` | Google Drive Backup Storage Approach | `PROPOSED` | **Detailed review in §2.4.** Both `appDataFolder` and `drive.file` are viable; trade-offs between user visibility and accidental deletion require owner decision. |
| `ADR-011` | Backup Encryption & Recovery | `PROPOSED` | **Detailed review in §2.5.** Portable envelope encryption design is sound; key rotation, auto-backup KEK caching, and recovery key loss mitigations reviewed below. |
| `ADR-012` | Database Migration Approach | `PROPOSED` | Sound. Versioned forward-only migrations + `.db.bak` safety copies + post-restore migration path address offline & cross-version upgrades cleanly. |

---

## 2. Deep-Dive Architecture Reviews

### 2.1 `ADR-002` — Expo Development Builds vs. React Native CLI
- **Native Module Requirements:** RUVILO requires SQLite (`VACUUM INTO`, WAL, optional SQLCipher), Keychain/Keystore, Biometrics, private filesystem + image/document pickers, native AES-GCM/zip, Google OAuth, and background tasks (`WorkManager`/`BGTaskScheduler`). Standard **Expo Go** cannot support this stack; only **Expo Development Builds (`expo prebuild`)** or **Bare React Native CLI** are viable.
- **Development Workflow:** Expo Development Builds generate editable `/android` and `/ios` directories via Config Plugins while providing unified CLI tooling (`npx expo run:android`, `npx expo run:ios`), whereas Bare RN CLI requires manual native edits in Gradle, Podfiles, `AppDelegate`, and `MainActivity` for every library.
- **Android & iOS Build Support:** Both compile completely locally on developer machines and standard CI without requiring Expo cloud services (EAS is optional, not mandatory).
- **Google OAuth:** Both support PKCE OAuth (`expo-auth-session` / `react-native-app-auth`) and native Google Sign-In (`@react-native-google-signin/google-signin`) via custom URL schemes / native SDK setup.
- **SQLite:** Expo Development Builds pair seamlessly with first-party `expo-sqlite` (JSI, New Architecture, optional SQLCipher flag). Bare RN CLI pairs cleanly with `@op-engineering/op-sqlite`.
- **Backup Scheduling:** `expo-background-task` wraps Android `WorkManager` and iOS `BGTaskScheduler` with declarative `app.json` plugin config; Bare RN CLI uses `react-native-background-fetch` with manual Info.plist/Manifest setup.
- **Native Compatibility & Long-Term Maintenance:** Expo SDK synchronizes React Native core upgrades across `expo-sqlite`, `expo-secure-store`, `expo-file-system`, `expo-local-authentication`, and `expo-background-task` in one tested matrix, significantly lowering multi-library upgrade breakage compared to maintaining 6–8 independent community native packages in Bare RN CLI.
- **Preliminary Recommendation (Unaccepted):** **Expo Development Builds (`expo prebuild` / CNG)** remain the recommended option, subject to owner sign-off on `ADR-002`.

---

### 2.2 `ADR-003` — SQLite and SQLCipher
- **`expo-sqlite` vs. `@op-engineering/op-sqlite`:**
  - `expo-sqlite` (modern JSI): First-party maintained, supports sync/async queries, `backupDatabaseAsync`, and optional `useSQLCipher` build flag in Expo Config.
  - `@op-engineering/op-sqlite`: Fastest raw C++ JSI throughput, mature SQLCipher support, ideal if Bare RN CLI is selected.
- **Standard SQLite Sandbox Protection vs. SQLCipher Encryption at Rest:**
  - *Standard SQLite (Baseline):* Relies on Android File-Based Encryption + app-private `/data/data/<pkg>/` isolation and iOS Data Protection + app sandbox (`android:allowBackup="false"`, `NSURLIsExcludedFromBackupKey`). **Does not encrypt the `.db` file itself** against physical extraction on rooted/jailbroken devices.
  - *SQLCipher (Encrypted at Rest):* Encrypts SQLite pages with AES-256 using a random 256-bit DB key stored in Android Keystore / iOS Keychain.
- **Snapshot & Restore Compatibility (Critical Finding):**
  - If SQLCipher is enabled on the live DB, `VACUUM INTO` or SQLite backup export **must** handle key translation carefully: Device B (replacement device) does **not** have Device A's Keystore/Keychain SQLCipher key! Therefore, the backup pipeline must export/re-key the snapshot inside app-private staging into the outer AES-256-GCM `.rvbak` envelope encrypted by the portable recovery credential (`OD-013`), and never leave an unencrypted staging `.db` file behind on disk.
- **Migration Complexity & Native Compatibility:** SQLCipher adds native C/OpenSSL/CommonCrypto binary footprint and requires passing `PRAGMA key` prior to `MigrationRunner` / `PRAGMA user_version` inspection on every connection open.
- **Security Trade-Off Summary:** Standard SQLite maximizes simplicity and backup/restore robustness (`VACUUM INTO`) while relying on OS sandbox protection; SQLCipher protects against rooted/jailbroken filesystem inspection at the cost of native binary complexity and careful key/snapshot staging hygiene.

---

### 2.3 `ADR-009` — Financial Architecture
- **Source Transactions & Unified `payment_records`:** Domain tables (`income_transactions`, `expense_transactions`, `salary_advances`, `advance_repayments`, `cash_adjustments`) retain domain semantics while `payment_records` provides a unified, indexed channel ledger (`CASH`, `UPI`, `BANK`, `CARD`).
- **Validation of Single Active Payment Movement:**
  - Every posting into `payment_records` uses `(source_type, source_id)` with partial unique index `UNIQUE (source_type, source_id) WHERE status = 'POSTED'`.
  - **Income:** Creates 1 `income_transactions` → posts 1 `payment_records` (`INFLOW`).
  - **Direct Expense:** Creates 1 `expense_transactions` (`salary_payment_id IS NULL`) → posts 1 `payment_records` (`OUTFLOW`).
  - **Salary Payment (`FR-PAYROLL-003`):** Creates 1 `salary_payments` → creates 1 `expense_transactions` (`UNIQUE (salary_payment_id)` prevents duplicate expense) → posts 1 `payment_records` (`source_type = 'EXPENSE'`, linked to that expense ID). *Note:* `salary_payments` does **not** directly post a second `payment_records` row, ensuring **at most one active payment movement per payout installment**.
  - **Advance Issuance:** Creates 1 `salary_advances` → posts 1 `payment_records` (`SALARY_ADVANCE`, `OUTFLOW`, no P&L expense).
  - **Manual Advance Repayment:** Creates 1 `advance_repayments` (`MANUAL`) → posts 1 `payment_records` (`ADVANCE_REPAYMENT`, `INFLOW`, no P&L income).
  - **Payroll Advance Deduction:** Creates `advance_repayments` (`PAYROLL_DEDUCTION`) → **0** `payment_records` movements (already netted out of cash paid).
  - **Cash Adjustments (`OD-014`):** Creates 1 `cash_adjustments` → posts 1 `payment_records` (`CASH_ADJUSTMENT`, `CASH` only, no P&L impact).
- **Reversal Workflows:** Reversing any source record marks `status = 'REVERSED'` on both source and paired `payment_records` row inside one `BEGIN IMMEDIATE` transaction. *(Minor improvement flagged in §3: add explicit reversal metadata columns and restrict partial unique index on `expense_transactions(salary_payment_id)` to `WHERE salary_payment_id IS NOT NULL AND status = 'ACTIVE'`.)*

---

### 2.4 `ADR-010` — Google Drive Storage
- **`appDataFolder` (`drive.appdata` scope):**
  - *OAuth Permissions:* Narrow app-private folder scope; cannot read user Drive files.
  - *Visibility:* Hidden from normal Drive file lists (visible only as total storage under Drive → Manage Apps).
  - *Accidental Deletion Risk:* **Lowest** — users cannot accidentally delete, move, or rename `.rvbak` snapshots in Drive UI.
  - *Replacement-Device Restore:* Automatically visible to RUVILO on Device B when signed in with the same Google account and app OAuth client ID.
- **User-Visible Folder e.g. `My Drive/RUVILO Backups/` (`drive.file` scope):**
  - *OAuth Permissions:* Narrow per-file scope (RUVILO accesses only files/folders created by RUVILO itself).
  - *Visibility:* High user reassurance (users see `.rvbak` files with dates/sizes in their Drive).
  - *Accidental Deletion Risk:* **Higher** — users may accidentally trash or rename files in Google Drive.
  - *Replacement-Device Restore:* Works across devices sharing the same Google account and RUVILO OAuth client ID (`drive.file` grants access to files created by the same app client).
- **Review Note:** Both options satisfy least privilege (`NFR-PRIVACY-001`). Stakeholder decision is requested on whether **tamper safety (`appDataFolder`)** or **user Drive visibility (`drive.file`)** is preferred.

---

### 2.5 `ADR-011` — Backup Encryption
- **AES-256-GCM & Integrity Verification:** Provides authenticated encryption (confidentiality + ciphertext tamper detection via GCM auth tag) wrapping a ZIP containing `manifest.json` (with per-file SHA-256 digests), `ruvilo_snapshot.db`, and `attachments/`.
- **Key Derivation & Portable Recovery Credentials (`OD-013`):** Deriving KEK from the user's passphrase/recovery key via **Argon2id** (or PBKDF2-HMAC-SHA256 ≥ 310,000 iterations + 128-bit random salt) wraps a random 256-bit DEK stored in the `.rvbak` header. **No original-device Keystore/Keychain key is required for Device B decryption.**
- **Automatic Background Backup Compatibility (Important Architectural Detail):**
  - Background tasks (`WorkManager`/`BGTaskScheduler`) run while the user is not present to type a passphrase.
  - Solution in `ADR-011`: During backup setup, cache **a copy of the backup wrapping public/vault DEK (or KEK)** in Device A's OS Secure Storage (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` / Android Keystore) solely to allow Device A's background worker to encrypt snapshots unattended—while **always** writing the portable Recovery-Passphrase/Recovery-Key-wrapped DEK slot into every `.rvbak` header so Device B can always decrypt without Device A!
- **Key Rotation:** Envelope encryption allows changing the Recovery Passphrase (`KEK_new` re-wraps DEK or generates new `DEK_new` for subsequent backups) without blocking recovery of older snapshots encrypted under the prior passphrase (prompting clearly if restoring an older snapshot created before a passphrase change).
- **Recovery Key Loss:** Zero-knowledge portable encryption means **no backdoor exists**: if both device and recovery credential are lost, Drive backups are unrecoverable (`TR-004`). Mandatory setup verification (re-enter passphrase / confirm saved recovery key) is required.

---

### 2.6 Financial Recognition Policy (`financial-data-design.md`)
`financial-data-design.md` §4 currently leaves open whether MVP **Net Profit** uses **Cash-Paid** or **Accrual** payroll recognition when a payroll is finalized in Month 1 and paid in Month 2.

- **Exact Distinctions Recommended for MVP Clarity:**
  1. **Cash Balance (Physical Drawer Liquidity as of Date $D$):** Opening Cash + Cash Adjustments + Cash Inflows (Cash Income + Cash Advance Repayments) − Cash Outflows (Cash Expenses + Cash Salary Payouts + Cash Salary Advances). *Excludes UPI, Bank, Card.*
  2. **Operating Surplus (Period Cash/Digital Operating Flow $[D_1, D_2]$):** Total Active Income (all payment methods) − Total Paid Operating & Salary Payout Expenses (all payment methods). *Excludes Opening Cash, Owner Cash Adjustments, and Employee Advances/Repayments.*
  3. **Net Profit (Period Economic Performance $[D_1, D_2]$):**
     - **Option A — Cash-Paid Basis (Recommended MVP Default for Small Businesses):** `Total Active Income − (Non-Salary Operating Expenses + Paid Salary Expenses)` *(identical to Operating Surplus over a period when P&L items are cash-basis, while unpaid finalized payrolls are displayed explicitly alongside as **Payable Salaries**)*.
     - **Option B — Accrual Payroll Basis:** `Total Active Income − (Non-Salary Operating Expenses WHERE salary_payment_id IS NULL + Finalized Payroll Gross/Net Cost in period)`, creating a deliberate distinction between Operating Surplus (cash/bank outflow basis) and Net Profit (incurred payroll obligation basis).
  4. **Payable Salaries (Unpaid Liability Snapshot):** $\sum (\text{payroll\_items.net\_payable\_paise} - \text{paid\_paise})$ across `FINALIZED` and `PARTIALLY_PAID` payrolls.
- **Recommended MVP Policy (`FIN-REC-001`, `AWAITING_OWNER_APPROVAL`):** Adopt **Option A (Cash-Paid Basis for MVP)** paired with a prominent **Payable Salaries** metric—OR explicitly approve **Option B (Accrual Payroll Basis)** if unpaid finalized payrolls must immediately reduce Net Profit before cash leaves the bank.

---

## 3. Technical Consistency Review (Checklist & Findings)

| # | Check Item | Result | Finding / Ambiguity / Required Correction (Requires Approval) |
|---|---|---|---|
| 1 | All 21 database tables covered | **PASS** | All 21 requested tables are defined in `database-design.md`. |
| 2 | Every business-scoped table enforces business ownership | **PASS (with 2 minor gaps)** | `leave_records.attendance_id` and `salary_structure_history.salary_structure_id` and `expense_transactions.salary_payment_id` use single-column FKs instead of composite `(id, business_id)` FKs. **Correction needed:** add `UNIQUE (id, business_id)` on `attendance`, `salary_structures`, and `salary_payments` and convert those 3 FKs to composite `(col, business_id)` FKs. Also document explicitly that `cash_adjustments` is `CASH`-channel only (or add `payment_method TEXT NOT NULL CHECK (payment_method = 'CASH')`). |
| 3 | Composite foreign keys consistent | **PASS (see #2)** | Primary tenant FKs `(business_id, owner_id)` and `(employee_id, business_id)` are consistent; apply the 3 composite FK upgrades in #2. |
| 4 | Attendance uniqueness includes business, employee, and date | **PASS** | `UNIQUE (business_id, employee_id, attendance_date)` verified on `attendance`. |
| 5 | Finalized payroll snapshots cannot be modified | **AMBIGUITY / ENHANCEMENT** | 1. Add 4 missing config snapshot columns to `payroll_items`: `half_day_ratio_bps_snapshot`, `overtime_rate_type_snapshot`, `overtime_rate_value_snapshot`, `standard_deductions_snapshot_paise` (`OD-011`).<br>2. Enforce immutability in SQLite via `BEFORE UPDATE` triggers (not just app code) once `status IN ('FINALIZED','PARTIALLY_PAID','FULLY_PAID')`.<br>3. Align with `OD-002` preliminary shift (Option A lock → Option C controlled post-payroll adjustment table if approved). |
| 6 | Installment payments do not double-count expenses | **PASS (with minor SQL fix)** | Each `salary_payments` row maps `1:1` to `expense_transactions`. **Correction needed:** `expense_transactions` partial unique index should be `UNIQUE (salary_payment_id) WHERE salary_payment_id IS NOT NULL AND status = 'ACTIVE'` so a reversed payout can be re-entered cleanly. Also, if Accrual Net Profit (`FIN-REC-001` Option B) is chosen, Net Profit queries must filter `salary_payment_id IS NULL` on `expense_transactions` to avoid double-counting finalized + paid salary. |
| 7 | Advance deductions cannot be posted twice | **PASS (with clarity note)** | Partial unique index `UNIQUE (payroll_item_id, salary_advance_id) WHERE payroll_item_id IS NOT NULL AND status = 'APPLIED'` prevents duplicate deduction of any advance on a payroll. **Enhancement:** document deterministic multi-advance allocation rule (FIFO by `issue_date`) and assert `payroll_items.advance_deduction_paise == SUM(APPLIED advance_repayments)`. |
| 8 | Cash movements distinct from P&L transactions | **PASS** | `cash_adjustments`, `salary_advances`, and `advance_repayments` post to `payment_records` without creating `income_transactions` or `expense_transactions`. |
| 9 | Reversals preserve an audit trail | **AMBIGUITY / ENHANCEMENT** | `payment_records`, `cash_adjustments`, `salary_payments`, and `advance_repayments` support `status = 'REVERSED'`, but lack `reversed_at_utc`, `reversal_reason`, and `reverses_id` audit columns; `OD-007` Option B (controlled month close) would also need `closed_periods` table if approved. |
| 10 | Attachments included in backups | **PASS** | `attachments/` bundled with `manifest.json` SHA-256 verification and `attachments` table rows. |
| 11 | Restore recoverable after interruption | **PASS (with startup marker enhancement)** | Atomic swap with temp safety copy + rollback is defined. **Enhancement:** add a persistent restore-in-progress marker file so if OS kills the app mid-swap, `AppBootstrap` detects and rolls back cleanly on next launch. |
| 12 | SQLite backup behavior compatible with WAL mode | **PASS (with SQLCipher caveat)** | `VACUUM INTO` consolidates WAL frames cleanly into a standalone snapshot. **Clarification needed if SQLCipher (`ADR-003`) is approved:** explicitly specify key handling during `VACUUM INTO` / staging export so Device B can open `ruvilo_snapshot.db` without Device A's keystore. |
| 13 | No original-device-only key required for backup recovery | **PASS** | Envelope DEK wrapped by portable KDF-derived KEK (`OD-013`) works on any clean replacement device. |

---

## 4. Architecture Changes Requiring Owner Approval Before Implementation

1. **Approval of `OD-002` Option C & `OD-007` Option B Impact:** If approved, authorize adding `payroll_adjustments` / `attendance_correction_history` (`OD-002`) and `closed_periods` + reversal audit columns (`OD-007`) to `database-design.md` and `payroll-and-advance-design.md`.
2. **Schema Refinements from Technical Consistency Review (§3):**
   - Composite FKs on `leave_records.attendance_id`, `salary_structure_history.salary_structure_id`, and `expense_transactions.salary_payment_id`.
   - 4 additional compensation snapshot columns + `BEFORE UPDATE` immutability trigger on `payroll_items`.
   - `AND status = 'ACTIVE'` on `expense_transactions(salary_payment_id)` partial unique index.
   - Reversal audit columns (`reversed_at_utc`, `reversal_reason`, `reverses_id`) and explicit `CASH` constraint on `cash_adjustments`.
   - Startup crash-recovery marker for interrupted restore swaps.
3. **Financial Recognition Policy (`FIN-REC-001`):** Cash-Paid vs. Accrual payroll recognition for period **Net Profit**.
4. **All 12 `PROPOSED` ADRs (`ADR-001`–`ADR-012`)** in [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md).
