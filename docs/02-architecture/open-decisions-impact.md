# Architecture Impact Analysis of Open Business Decisions — RUVILO

**Source of Truth:** [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md)  
**Purpose:** Evaluates all 14 `OPEN` business decisions (`OD-001`–`OD-014`) for architectural, database, and functional impact without silently approving or inventing business policies. Where architecture can remain configurable via strategy interfaces or metadata flags, those decoupling points are identified explicitly; where a decision blocks implementation lock-in, it is marked as a **Blocking Dependency**.

---

## 1. Summary Matrix

| Decision ID | Topic | Can Architecture Design Proceed Without Approval? | Blocking Dependency (Before Implementation)? | Key Design Flexibility |
|---|---|---|---|---|
| `OD-001` | Business deletion vs archival | Yes (with soft-archive + conditional hard-delete design) | **Yes** (before Business delete UI/FK cascade lock) | `archived_at` + `status` column supports Option A/C cleanly |
| `OD-002` | Attendance edit after payroll finalization | Yes (via lock-guard policy check) | **Yes** (before Attendance & Payroll mutation rules) | Policy guard `AttendanceLockPolicy` checks finalized payroll overlap |
| `OD-003` | Unpaid absence salary calculation | Yes (via pluggable proration strategy) | **Yes** (before Payroll calculation engine implementation) | `ProrationStrategy` interface (`calendar_days`, `fixed_30`, `working_days`, `none`) |
| `OD-004` | Multiple concurrent salary advances | Yes (multi-row `salary_advances` table supports all options) | **No** (single business-rule check at creation) | Multi-row advance table supports 1 or N advances; rule enforces limit if needed |
| `OD-005` | Partial / installment salary payments | Yes (separate `salary_payments` child table) | **Yes** (before Payroll payout UI & status transitions) | `salary_payments` 1:N child table natively supports 1 or N payouts |
| `OD-006` | Manual vs automatic payroll generation | Yes (use case triggered manually or by period detector) | **No** (UI/trigger layer only) | Domain `GeneratePayrollDraftUseCase` is trigger-agnostic |
| `OD-007` | Edit/delete income & expense after monthly report | Yes (via optional period-lock check) | **No** (default editable + optional lock metadata) | `PeriodLockService` hook before edit/delete |
| `OD-008` | Restoring older backup over newer local data | Yes (metadata comparison + confirmation gate) | **Yes** (before Restore UX finalization) | Manifest timestamp comparison + warning/safety-copy flow |
| `OD-009` | Mandatory vs optional PIN/biometric lock | Yes (configurable AuthGate policy) | **Yes** (before Onboarding & Owner Switcher UX) | `AppLockPolicy` supports optional, mandatory global, or per-owner PIN |
| `OD-010` | MVP languages & currencies | Yes (i18n abstraction + `currency_code` on `businesses`) | **Yes** (before UI copy & consolidated report formatting) | Currency stored per business; consolidated reports group by currency |
| `OD-011` | Half-day ratio & overtime calculation | Yes (parameterized rate fields in `salary_structures`) | **Yes** (before Salary Config & Payroll engine) | Configurable `half_day_factor` and `overtime_rate_type` |
| `OD-012` | Paid vs unpaid `Leave` and `Holiday` treatment | Yes (explicit `is_paid` flag / policy lookup) | **Yes** (before Attendance & Payroll engine) | `attendance.is_paid` or `leave_records` / business policy |
| `OD-013` | Portable backup encryption recovery mechanism | Yes (envelope encryption + KDF/key provider) | **Yes** (before Backup/Restore implementation) | Envelope DEK wrapped by Passphrase KDF and/or Recovery Key |
| `OD-014` | Opening cash balance & non-P&L cash adjustments | Yes (dedicated `cash_adjustments` table) | **Yes** (before Cash Management & P&L formulas) | `cash_adjustments` kept separate from `income_transactions` / `expense_transactions` |

---

## 2. Detailed Impact Analysis (`OD-001` – `OD-014`)

### `OD-001` — Business Deletion Versus Archival
- **Business Question:** Can an owner delete a business that already contains historical employee, payroll, or financial records?
- **Architecture Components Affected:** Business Management Use Cases, Business Repository, SQLite Foreign Key Constraints, Consolidated Reports Use Case, Attachment Cleanup Service.
- **Database Impact:** Determines `ON DELETE RESTRICT` vs `ON DELETE CASCADE` on `businesses` child tables, plus presence of `status` (`ACTIVE` / `ARCHIVED`) and `archived_at` columns.
- **Functional Impact:** Governs whether users see an Archive action vs Delete action when records exist, and whether consolidated reports include archived historical businesses for prior periods.
- **Available Implementation Approaches:**
  1. *Archive-only when history exists; hard-delete only when empty:* `ON DELETE RESTRICT` on all child tables; `status = 'ARCHIVED'` hides from daily switchers while preserving historical reports.
  2. *Cascade hard-delete with double confirmation:* Atomic transaction deleting all child tables and associated attachment files.
  3. *Soft-delete with tombstone flag (`deleted_at`):* Excluded from all normal queries unless restored.
- **Recommended Approach (Technically Justified):** **Approach 1 (Archive when history exists, hard-delete only when empty)** — Aligns directly with Database Constraint #7 ("Prefer archival or reversal over destructive deletion of financial records") and preserves auditability and owner consolidated history.
- **Proceed Without Approval / Blocking Status:** Architecture design can proceed using `status` + `archived_at` + `ON DELETE RESTRICT`; **Blocking before Business deletion implementation**.

---

### `OD-002` — Attendance Editing After Payroll Finalization
- **Business Question:** Can attendance records be edited or deleted after payroll for that period has been finalized?
- **Architecture Components Affected:** Attendance Domain Service, Attendance Repository, Payroll Domain Service, Audit Log / History.
- **Database Impact:** Optional `payroll_period_id` / lock check query against `payroll_items` joined with `payroll_periods` (`status IN ('FINALIZED','PARTIALLY_PAID','FULLY_PAID')`), plus optional `attendance_audit` metadata.
- **Functional Impact:** Determines whether Attendance Correction (`FR-ATTENDANCE-003`) blocks edits on locked dates or allows edits with a warning while finalized payroll remains immutable.
- **Available Implementation Approaches:**
  1. *Strict Lock:* Reject attendance edits/deletes on dates covered by a finalized payroll for that employee (unless payroll is explicitly cancelled/reversed prior to payment, if reversal is allowed).
  2. *Warning Only (Snapshot Preserved):* Allow attendance edit while keeping the finalized `payroll_items` snapshot unchanged (creates divergence between live attendance report and historical payroll slip).
  3. *Delta Adjustment:* Allow edit and generate a carry-forward adjustment item for the next payroll.
- **Recommended Approach (Technically Justified):** **Approach 1 (Strict Lock)** — Eliminates discrepancy between Attendance Reports and finalized Salary Slips while keeping the snapshot invariant airtight.
- **Proceed Without Approval / Blocking Status:** Architecture designs a `checkAttendanceEditable(businessId, employeeId, date)` domain policy guard; **Blocking before Attendance & Payroll implementation**.

---

### `OD-003` — Unpaid Absence Salary Calculation (`Monthly` and `Fixed`)
- **Business Question:** How should unpaid absence (and unpaid leave) affect `Monthly` and `Fixed` salary calculations?
- **Architecture Components Affected:** Payroll Calculation Engine (Domain Layer), Salary Configuration Entity, Salary Slip Breakdown Formatter.
- **Database Impact:** `salary_structures` and `salary_structure_history` require optional `proration_basis` / `working_days_divisor` configuration fields; `payroll_items` snapshot stores the applied formula metadata (`proration_basis_snapshot`, `divisor_days`, `unpaid_days`, `unpaid_deduction_paise`).
- **Functional Impact:** Directly changes calculated Basic Earnings / Unpaid Absence Deduction and Salary Slip line items.
- **Available Implementation Approaches:**
  1. *Calendar-days proration:* `daily_rate = monthly_amount / days_in_calendar_month`.
  2. *Fixed 30-day divisor:* `daily_rate = monthly_amount / 30`.
  3. *Configurable working-days divisor:* Owner sets standard working days (e.g., 26 or calendar days) per structure/business.
  4. *Type distinction:* `Monthly` prorates on unpaid absences; `Fixed` does not prorate automatically unless manual deduction is entered.
- **Recommended Approach (Technically Justified):** **Strategy Pattern (`ProrationStrategy`) supporting `CALENDAR_DAYS`, `FIXED_30`, `CUSTOM_DAYS`, and `NONE` (for `Fixed`)**, with integer-paise deterministic rounding recorded in the payroll snapshot.
- **Proceed Without Approval / Blocking Status:** Architecture defines the strategy interface and snapshot columns; **Blocking before Payroll calculation implementation**.

---

### `OD-004` — Multiple Concurrent Open Salary Advances
- **Business Question:** Can an employee receive multiple concurrent open salary advances?
- **Architecture Components Affected:** Salary Advance Domain Service, Advance Repository, Payroll Advance Deduction Selector.
- **Database Impact:** Schema already models `salary_advances` as a 1:N child table per employee (`outstanding_paise > 0`), supporting both single and multiple open advances cleanly.
- **Functional Impact:** Governs whether issuing a new advance blocks when an open advance exists, or sums multiple open advances (and in what order payroll deducts them—FIFO by issue date or per-advance allocation).
- **Available Implementation Approaches:**
  1. *Allow multiple open advances (FIFO or per-advance recovery):* Query all `OPEN`/`PARTIALLY_REPAID` advances for total balance.
  2. *Single active advance rule:* Domain validation checks `count(open_advances) == 0` before insert.
- **Recommended Approach (Technically Justified):** **Approach 1** — Modeling 1:N in DB is zero extra complexity and avoids restricting real-world small-business workflows.
- **Proceed Without Approval / Blocking Status:** Database design proceeds with 1:N `salary_advances`; **Non-blocking for architecture** (single domain guard if restricted).

---

### `OD-005` — Partial / Installment Salary Payments
- **Business Question:** Can a finalized salary (payroll) be paid in multiple installments?
- **Architecture Components Affected:** Payroll Lifecycle State Machine, `SalaryPaymentUseCase`, Expense/Cash Integration Service, Salary Slip View.
- **Database Impact:** Requires a dedicated `salary_payments` table (`1:N` with `payroll_items`) rather than storing a single `paid_at` / `payment_method` column on `payroll_items`, plus tracking `paid_paise` / derived remaining balance and `PARTIALLY_PAID` status.
- **Functional Impact:** Governs whether `PARTIALLY_PAID` state and partial payout entry exist, and how each installment posts to `payment_records` / `expense_transactions`.
- **Available Implementation Approaches:**
  1. *Installment-capable (`salary_payments` child table):* Allows 1 or more payments summing up to `net_payable_paise`, transitioning `FINALIZED` → `PARTIALLY_PAID` → `FULLY_PAID`.
  2. *Single-lump-sum only:* Enforces `payment_amount_paise == net_payable_paise`, transitioning directly `FINALIZED` → `FULLY_PAID`.
- **Recommended Approach (Technically Justified):** **Approach 1 (`salary_payments` table)** — Even if MVP initially restricts UI to full payment, having the `salary_payments` table avoids schema breaking changes later and cleanly links each payout to `payment_records` and `expense_transactions`.
- **Proceed Without Approval / Blocking Status:** Schema designs `salary_payments` cleanly; **Blocking before Payroll payout UI/state-machine implementation**.

---

### `OD-006` — Manual vs Automatic Payroll Draft Generation
- **Business Question:** Should period payroll be generated manually by the owner or automatically as a scheduled draft?
- **Architecture Components Affected:** Payroll Use Case Layer, Background/App-Open Hook, Dashboard Notification Banner.
- **Database Impact:** None (`payroll_periods` uses `DRAFT` state regardless of trigger).
- **Functional Impact:** Determines whether opening the app after month-end auto-creates a `DRAFT` payroll period or waits for owner action.
- **Available Implementation Approaches:**
  1. *Manual Trigger Only:* Owner picks period and taps **Generate Payroll**.
  2. *Auto-Draft Prompt on App Open:* On first foreground open past period end, system checks and optionally creates/prompts draft.
- **Recommended Approach (Technically Justified):** **Approach 1 (Manual Trigger)** — Predictable offline behavior and avoids premature drafts when attendance is still being entered.
- **Proceed Without Approval / Blocking Status:** **Non-blocking** for architecture (`GeneratePayrollPeriodUseCase` works identically for both).

---

### `OD-007` — Editing Income/Expenses After Monthly Reports
- **Business Question:** Should income and expense transactions be editable/deletable after monthly reports are viewed/generated or after a period closes?
- **Architecture Components Affected:** Income & Expense Use Cases, Optional Period-Lock Service, Cash & Report Queries.
- **Database Impact:** Optional `closed_periods` or `businesses.locked_until_date` field if period-close locking is desired; `updated_at` / `deleted_at` (soft-delete/reversal) preserves history.
- **Functional Impact:** Determines whether past-month transactions can be corrected freely or require period unlock/reversal.
- **Available Implementation Approaches:**
  1. *Editable (except payroll-linked salary expenses) with reversal/audit timestamps.*
  2. *Explicit "Close Month" lock* blocking direct edits prior to `locked_until_date` (requiring reversal entry).
- **Recommended Approach (Technically Justified):** **Approach 1 for MVP** (preserving audit trail via soft-delete/reversal where needed, and always blocking direct edits on payroll-linked expenses).
- **Proceed Without Approval / Blocking Status:** **Non-blocking** for architecture (guarded by `TransactionEditPolicy` interface).

---

### `OD-008` — Older Backup Restoration Over Newer Local Data
- **Business Question:** What should happen when restoring an older Google Drive backup over newer local data?
- **Architecture Components Affected:** Restore Orchestrator, Backup Manifest Comparator, Safety-Copy / Rollback Manager, Restore UI Flow.
- **Database Impact:** `application_settings` / metadata tracks `last_local_mutation_utc`; manifest stores `created_at_utc` and entity counts.
- **Functional Impact:** Determines conflict warning severity, confirmation friction, and whether an automatic pre-restore local safety backup/export is offered.
- **Available Implementation Approaches:**
  1. *Explicit Warning + High-Friction Confirmation:* Show local latest change timestamp vs backup timestamp + counts and require explicit user confirmation.
  2. *Warning + Optional Local Safety Snapshot:* Offer to save/upload current local state before overwriting with older snapshot.
  3. *Hard Block Until Manual Reset.*
- **Recommended Approach (Technically Justified):** **Approach 2 (with Approach 1 confirmation)** — Prevents irreversible accidental loss of recent business days while preserving user agency.
- **Proceed Without Approval / Blocking Status:** Architecture builds timestamp comparison + atomic staging/rollback; **Blocking before Restore UI confirmation flow**.

---

### `OD-009` — Mandatory vs Optional PIN / Biometric Protection
- **Business Question:** Should application PIN / biometric protection be mandatory or optional?
- **Architecture Components Affected:** App Startup Flow, Owner Switching Flow, Security Gate (`AppLockService`), Secure Storage (`Keychain`/`Keystore`).
- **Database Impact:** `owners` includes optional `pin_hash` / `lock_enabled` flag (or global flag in `application_settings` + secure storage).
- **Functional Impact:** Alters first-run onboarding and owner-switch flows.
- **Available Implementation Approaches:**
  1. *Optional global App Lock* (user toggles PIN/biometrics in Settings).
  2. *Mandatory PIN at onboarding* (biometric optional).
  3. *Optional global lock + optional/mandatory per-owner PIN* on owner switch.
- **Recommended Approach (Technically Justified):** **Approach 1 or 3** — Supports solo users with low friction and shared-device owners with profile separation.
- **Proceed Without Approval / Blocking Status:** Architecture places an `AuthGate` interceptor in startup and owner-switch flows; **Blocking before Auth/Onboarding implementation**.

---

### `OD-010` — MVP Languages and Currencies
- **Business Question:** Which languages and currencies should the MVP support?
- **Architecture Components Affected:** Presentation i18n Layer, Business Entity (`currency_code`, `minor_unit_digits`), Monetary Formatter, Consolidated Reports Engine.
- **Database Impact:** `businesses` stores `currency_code` (e.g., `'INR'`) and `currency_minor_units` (default `2`); `application_settings` stores `locale_code`. Note: all monetary columns store integer minor units; multi-currency businesses cannot be blindly summed in consolidated reports without grouping by currency!
- **Functional Impact:** Affects UI localization bundles and whether consolidated reports show single total or per-currency subtotals.
- **Available Implementation Approaches:**
  1. *English UI + configurable per-business ISO currency code* (consolidated reports group by `currency_code`).
  2. *Multi-language i18n JSON resource files + single or per-business currency.*
- **Recommended Approach (Technically Justified):** **Approach 1** — Zero FX conversion risk offline, clean integer minor-unit math, and straightforward i18n readiness.
- **Proceed Without Approval / Blocking Status:** Architecture includes `currency_code` on `businesses` and i18n wrapper; **Blocking before UI string extraction & consolidated report totals implementation**.

---

### `OD-011` — Half-Day Pay Ratio and Overtime Calculation
- **Business Question:** How should `Half-day` pay ratio and `Overtime` pay be calculated?
- **Architecture Components Affected:** Salary Structure Entity, Attendance Entity (`overtime_minutes`), Payroll Calculation Engine, Salary Slip Breakdown.
- **Database Impact:** `salary_structures` / `salary_structure_history` include `half_day_ratio_bps` (basis points, e.g., `5000` = 0.50) and `overtime_rate_type` (`NONE`, `FIXED_HOURLY`, `MULTIPLIER`, `MANUAL`) + `overtime_value`. `attendance` stores `overtime_minutes` as integer.
- **Functional Impact:** Determines exact arithmetic in `PayrollCalculator` for `Monthly`, `Daily`, and `Hourly` staff.
- **Available Implementation Approaches:**
  1. *Configurable per salary structure* (e.g., default `0.5` half-day + flat hourly OT rate or multiplier or manual lump sum).
  2. *Fixed global formula* (0.5 half-day; manual OT amount in payroll draft).
- **Recommended Approach (Technically Justified):** **Approach 1 (configurable per salary structure with explicit snapshot capture)** — Avoids hardcoding statutory multipliers that vary by jurisdiction and trade.
- **Proceed Without Approval / Blocking Status:** Schema includes configurable OT/half-day columns; **Blocking before Payroll calculation implementation**.

---

### `OD-012` — Paid vs Unpaid Treatment of `Leave` and `Holiday`
- **Business Question:** Are `Leave` and `Holiday` attendance statuses paid or unpaid by default?
- **Architecture Components Affected:** Attendance Entity, Optional `leave_records` / `attendance.leave_pay_type`, Payroll Calculation Engine.
- **Database Impact:** `attendance` includes `is_paid` boolean (or `pay_weight_bps`: `10000` for paid, `0` for unpaid, `5000` for half-day), resolved at attendance entry or via configurable business default (`Holiday = paid`, `Leave = user-selected Paid/Unpaid`).
- **Functional Impact:** Prevents Payroll from guessing whether a `Leave` day deducts pay.
- **Available Implementation Approaches:**
  1. *Explicit `Paid` / `Unpaid` flag on `Leave` entries (and default policy on business settings), `Holiday` paid by default.*
  2. *Both `Leave` and `Holiday` always paid; only `Absent` unpaid.*
- **Recommended Approach (Technically Justified):** **Approach 1** — Capturing `is_paid` per leave/attendance entry (or business default) makes historical attendance deterministic for payroll without inventing leave-quota rules.
- **Proceed Without Approval / Blocking Status:** Schema supports `is_paid` / `pay_weight_bps` cleanly; **Blocking before Attendance & Payroll implementation**.

---

### `OD-013` — Portable Backup Encryption Recovery Mechanism
- **Business Question:** Which recovery credential mechanism should encrypt/decrypt Google Drive backups for replacement-device recovery?
- **Architecture Components Affected:** Backup Encryption Service, Restore Verification Service, Recovery Credential Setup UI, Key Derivation Module.
- **Database Impact:** `backup_history` records `encryption_scheme_version` and key-wrapping mode (never storing the plaintext passphrase/recovery key).
- **Functional Impact:** Defines onboarding/backup setup UX and replacement-device restore UX; directly determines how a user recovers data if original phone is lost.
- **Available Implementation Approaches:**
  1. *User-defined Backup Passphrase* (Argon2id / PBKDF2-HMAC-SHA256 deriving KEK to unwrap random 256-bit DEK).
  2. *App-generated 256-bit Recovery Key* (formatted as human-readable mnemonic/hex blocks saved by user).
  3. *Dual-slot Envelope Encryption:* Random 256-bit DEK wrapped by **both** a user passphrase slot and an exported Recovery Key slot.
- **Recommended Approach (Technically Justified):** **Approach 3 (or 1)** — Envelope encryption allows changing passphrases without re-encrypting large archives and ensures zero dependency on Device A's hardware Keystore/Keychain.
- **Proceed Without Approval / Blocking Status:** Architecture designs envelope-encryption abstraction; **Blocking before Backup/Restore implementation**.

---

### `OD-014` — Opening Cash Balance and Non-P&L Cash Adjustments
- **Business Question:** How should Opening Cash Balance and non-income/non-expense Cash Drawer Adjustments (e.g., owner cash put into till or withdrawn) be recorded?
- **Architecture Components Affected:** Cash Management Domain, `cash_adjustments` table, `payment_records` ledger, Reports Engine (Cash Flow vs P&L).
- **Database Impact:** Requires a dedicated `cash_adjustments` table (`OPENING_BALANCE`, `OWNER_DEPOSIT`, `OWNER_WITHDRAWAL`, `DRAWER_CORRECTION`) separate from `income_transactions` and `expense_transactions`.
- **Functional Impact:** Ensures **Cash Balance** reflects actual drawer cash without falsely inflating **Operating Surplus** or **Net Profit** with owner capital injections or lowering profit on owner drawings.
- **Available Implementation Approaches:**
  1. *Dedicated `cash_adjustments` entity excluded from P&L.*
  2. *No adjustments (start from 0, operational cash flows only).*
- **Recommended Approach (Technically Justified):** **Approach 1** — Mathematically required in real small businesses to reconcile physical cash drawers while keeping `Cash Balance != Operating Surplus != Net Profit` accurate.
- **Proceed Without Approval / Blocking Status:** Schema includes `cash_adjustments`; **Blocking before Cash Management implementation**.
