# Business Decision Review — RUVILO

**Document Status:** `APPROVED` (`2026-12-02`)  
**Source Register:** [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md)  
**Owner Approval Record:** [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md)  
**Architecture Impact Reference:** [open-decisions-impact.md](file:///d:/learning/RUVILO/docs/02-architecture/open-decisions-impact.md)

---

## `OD-001` — Business Deletion Versus Archival

- **Original Question:** Can an owner delete a business that already contains historical employee, payroll, or financial records?
- **Existing Options:** **A.** Archive/Deactivate once history exists (hard delete only if empty); **B.** Full cascade hard delete; **C.** Soft-delete with restore window.
- **Owner-Approved Decision:** **A — Archive businesses containing historical records. Hard deletion is allowed only when no historical records exist.**
- **Business Reasoning:** Preserves multi-year historical revenue, expense, and salary records for owner consolidated reviews and audits without cluttering active switchers.
- **Financial & Database Impact:** Enforces `ON DELETE RESTRICT` on child FKs referencing `businesses(id)`; sets `businesses.status = 'ARCHIVED'` and `archived_at_utc`. Empty businesses with zero historical records may hard-delete cleanly.
- **UI/UX Impact:** Business Switcher displays `ACTIVE` businesses by default; Consolidated Reports allow including archived businesses for historical queries.
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-002` — Attendance Editing After Payroll Finalization

- **Original Question:** Can attendance records be edited or deleted after payroll for that period has been finalized?
- **Existing Options:** **A.** Strict lock; **B.** Edit with warning only; **C.** Controlled post-finalization adjustments.
- **Owner-Approved Decision:** **C — Preserve finalized payroll. Handle subsequent attendance corrections through controlled adjustments.**
- **Mandatory Rules & Clarifications:**
  1. Finalized payroll records (`FINALIZED`, `PARTIALLY_PAID`, `FULLY_PAID`) **must remain immutable** (`payroll_items` snapshots are never silently rewritten).
  2. Attendance corrections **must preserve their audit history** (recording previous status/overtime/is_paid, corrected values, reason, and timestamp in `attendance_correction_history`).
  3. Financial pay differences caused by post-finalization corrections **must be handled through controlled payroll adjustments** (`payroll_adjustments` linked to the next open/draft payroll period or explicit settlement adjustment).
- **Database & UI Impact:** Adds `attendance_correction_history` and `payroll_adjustments` tables (`database-design.md`); editing attendance covered by a finalized payroll clearly explains that the finalized slip stays unchanged and creates a controlled adjustment record.
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-003` — Unpaid Absence Salary Calculation (`Monthly` and `Fixed`)

- **Original Question:** How should unpaid absence (and unpaid leave) affect `Monthly` and `Fixed` salary calculations?
- **Existing Options:** **A.** Calendar-days proration; **B.** Fixed 30-day divisor; **C.** Configurable working-days divisor; **D.** `Fixed` unprorated by default while `Monthly` prorates.
- **Owner-Approved Decision:** **Custom hybrid decision — `Monthly` salary uses calendar-day proration. `Fixed` salary has no automatic absence proration by default; deductions require an explicitly configured policy or authorized manual adjustment.**
- **Formulas & Edge Cases:**
  - **Let `D_m` = actual calendar days in the relevant month/pay period** (e.g., `28` in non-leap Feb, `29` in leap Feb, `30` in Apr/Jun/Sep/Nov, `31` in Jan/Mar/May/Jul/Aug/Oct/Dec).
  - **Monthly Salary (`salary_type = 'MONTHLY'`):**
    - `unpaid_units = absent_days + unpaid_leave_days + (half_days * (1 - half_day_ratio))` *(where `half_day_ratio = half_day_ratio_bps / 10000`, default `0.50`)*.
    - `unpaid_deduction_paise = round_half_up((base_amount_paise * unpaid_units) / D_m)` (using exact integer minor-unit arithmetic; clamped so `unpaid_deduction_paise <= base_amount_paise`).
    - `basic_earned_paise = base_amount_paise - unpaid_deduction_paise`.
    - *Edge cases:* Mid-month joiners/exits prorate over active calendar days using the same `D_m` divisor; multi-month periods split by calendar month so each month uses its exact `D_m`.
  - **Fixed Salary (`salary_type = 'FIXED'`):**
    - Default `proration_basis = 'NONE'`: `unpaid_deduction_paise = 0`, `basic_earned_paise = base_amount_paise` regardless of `Absent` or `Unpaid Leave` entries.
    - Any deduction on a `Fixed` salary requires either an explicitly configured per-structure policy (e.g., opting into `CALENDAR_DAYS` proration) or an authorized `manual_adjustment_paise` entered during payroll draft review.
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-004` — Multiple Concurrent Open Salary Advances

- **Original Question:** Can an employee receive multiple concurrent open salary advances?
- **Owner-Approved Decision:** **A — Allow multiple concurrent salary advances.**
- **Impact:** Modeled via `1:N` `salary_advances`; employee outstanding advance balance is the exact sum across all open advances; payroll deductions allocate deterministically (FIFO by `issue_date` or explicit per-advance selection).
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-005` — Partial / Installment Salary Payments

- **Original Question:** Can a finalized salary (payroll) be paid in multiple installments?
- **Owner-Approved Decision:** **A — Allow salary payments in installments.**
- **Impact:** Supported via `1:N` `salary_payments` child table (`FINALIZED` → `PARTIALLY_PAID` → `FULLY_PAID`), each linked 1:1 to `expense_transactions` (`SALARY_PAYMENTS`) and `payment_records` without double-counting.
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-006` — Manual vs. Automatic Payroll Draft Generation

- **Original Question:** Should period payroll be generated manually by the owner or automatically as a scheduled draft?
- **Owner-Approved Decision:** **A — Manual payroll draft generation.**
- **Impact:** Owner explicitly triggers draft calculation for a chosen period; no background auto-draft creation.
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-007` — Editing Income/Expenses After Monthly Reports

- **Original Question:** Should income and expense transactions be editable/deletable after monthly reports are viewed/generated or after a period closes?
- **Existing Options:** **A.** Always editable; **B.** Controlled month closing and correction workflow; **C.** Auto-lock on report view/export.
- **Owner-Approved Decision:** **B — Controlled month closing and correction workflow.**
- **Mandatory Rules & Clarifications:**
  1. Viewing, filtering, or exporting a report **must never automatically close a month**.
  2. Month closing **must be an explicit owner action** recorded in `closed_periods` (`business_id`, `period_month` `YYYY-MM`, `closed_at_utc`, `status = 'CLOSED' | 'REOPENED'`).
  3. Direct in-place edits/deletions of transactions inside a `CLOSED` month are blocked; corrections must use a controlled, auditable workflow (either explicit dated reversal + replacement entry linking `reverses_id`, or logged administrative reopen with reason in `period_unlock_logs`).
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-008` — Older Backup Restoration Over Newer Local Data

- **Original Question:** What should happen when restoring an older Google Drive backup over newer local data?
- **Owner-Approved Decision:** **B — Create and verify a local safety backup before restoring an older Drive snapshot.**
- **Mandatory Rules & Clarifications:**
  1. Before initiating destructive local replacement, create and **verify** (checksum/integrity check) a local safety backup of the current database and attachments.
  2. Preserve a recoverable copy until the restore swap and post-restore migrations succeed cleanly.
  3. Persist a restore-in-progress marker so an interrupted restore recovers automatically on the next app launch (`ARCH-FIX-001` §G).
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-009` — Mandatory vs. Optional PIN / Biometric Protection

- **Original Question:** Should application PIN / biometric protection be mandatory or optional?
- **Owner-Approved Decision:** **A — Optional application PIN/biometric lock.**
- **Impact:** Users enable/configure PIN and optional OS biometric unlock in Security Settings (`FR-SETTINGS-001`); biometric unlock always falls back to local PIN.
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-010` — MVP Languages and Currencies

- **Original Question:** Which languages and currencies should the MVP support?
- **Owner-Approved Decision:** **A — English MVP UI, configurable currency per business, default `INR`. Consolidated reports must not combine unlike currencies.**
- **Impact:** UI strings in English (isolated for future i18n); `businesses.currency_code` defaults to `INR`; Owner Consolidated Reports (`FR-REPORT-004`) group totals separately per `currency_code` and never sum different currencies together.
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-011` — Half-Day Pay Ratio and Overtime Calculation

- **Original Question:** How should `Half-day` pay ratio and `Overtime` pay be calculated?
- **Owner-Approved Decision:** **C — Configurable half-day ratio and overtime method.**
- **Impact:** Configured per employee salary structure (`half_day_ratio_bps`, `overtime_rate_type`, `overtime_rate_value`) and snapshotted onto `payroll_items` (`ARCH-FIX-001` §B).
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-012` — Paid vs. Unpaid Treatment of `Leave` and `Holiday`

- **Original Question:** Are `Leave` and `Holiday` attendance statuses paid or unpaid by default?
- **Owner-Approved Decision:** **A — Holidays paid by default; leave explicitly classified as paid or unpaid.**
- **Impact:** `attendance.is_paid` (`1 | 0`) records paid/unpaid treatment at entry time (`HOLIDAY` defaults to `1`; `LEAVE` explicitly chosen as Paid `1` or Unpaid `0`).
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-013` — Portable Backup Encryption Recovery Mechanism

- **Original Question:** Which recovery credential mechanism should encrypt/decrypt Google Drive backups for replacement-device recovery?
- **Owner-Approved Decision:** **C — Recovery passphrase with optional portable recovery key.**
- **Mandatory Rules & Clarifications:**
  1. Recovery credentials **must** decrypt Drive backups on a clean replacement device without access to the original device's Keystore/Keychain.
  2. UI setup must clearly warn that **losing both the device and the portable recovery credentials makes Drive backups permanently unrecoverable** (zero backdoor / central key server).
- **Status:** `APPROVED` (`2026-12-02`)

---

## `OD-014` — Opening Cash Balance and Non-P&L Cash Adjustments

- **Original Question:** How should Opening Cash Balance and non-income/non-expense Cash Drawer Adjustments be recorded?
- **Owner-Approved Decision:** **A — Separate opening cash and non-P&L cash adjustments.**
- **Impact:** Stored in `cash_adjustments` (`CASH`-only enforced at DB level per `ARCH-FIX-001` §F), posting to `payment_records` (`CASH`) while excluded from P&L Operating Surplus and Net Profit.
- **Status:** `APPROVED` (`2026-12-02`)
