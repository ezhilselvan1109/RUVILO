# RUVILO — Wave 3 Planning Readiness & Owner Decision Assessment

- **Document Type:** Wave 3 Readiness, Consistency Audit & Owner Decision Record (`W3-F6` `OWNER_APPROVED` `2026-12-04`; `W3-F7` `NOT_STARTED` / `NOT_AUTHORIZED`)
- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev` (`72f7ed0c36bee2336286fc9f4d37d65f2e97cf37`; reviewed `W3-F6` implementation `31b7ab6cd8ef2735bc388883b8359b4212bf619a`, final review `5dbecf06b76556fd54ca7a1e7c497a1108880c53`)
- **Governance Status (Strictly Preserved):**
  - `W2-F3`, `W2-F4`, `W2-F5`, `W2-F5-EXT`, `W2-F8`, `W2-F9`, `W2-F10`: **`OWNER_APPROVED`**
  - `WAVE-2`: **`COMPLETED / OWNER_APPROVED` (`2026-12-04`)** *(formal Wave 2 Closure Record finalized in [wave-2-closure-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-closure-assessment.md); all 6 deferred QA items remain explicitly preserved as open)*
  - `W3-Q1`–`W3-Q10`: **`OWNER_APPROVED — Option A` (`2026-12-04`)** *(Schema `v3` planned for `W3-F7` only; NOT yet implemented)*
  - `W3-F6` (`Salary Advance`): **`OWNER_APPROVED` (`2026-12-04`)** *(`F6-T01`–`F6-T12 COMPLETED` per [wave-3-feature-6-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-final-review-report.md) & [wave-3-feature-6-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-approval-record.md))*
  - `W3-F7` (`Payroll & Installment Payments`): **`NOT_STARTED / NOT_AUTHORIZED`** *(Awaits separate explicit Project Owner authorization; planned `schema v3` NOT yet implemented)*
  - `WAVE-3`: **`IN_PROGRESS`** · `WAVE-4`: **`NOT_STARTED / NOT_AUTHORIZED`**

---

## 1. Updated Feature Readiness Classification

| Feature ID & Name | Readiness Classification | Governance Status | Upstream / Dependency Blockers | Open Owner Confirmation | Explanation |
|---|---|---|---|---|---|
| **`W3-F6` — Salary Advance** (`src/features/advances/`) | **`OWNER_APPROVED` (`2026-12-04`)** *(Implementation, final review & Owner approval complete)* | **`OWNER_APPROVED`** *(Start Authorized `2026-12-04`; final `OWNER_APPROVED` granted `2026-12-04`)* | None ([wave-3-feature-6-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-final-review-report.md), [wave-3-feature-6-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-approval-record.md)) | None (`W3-Q1`–`W3-Q4` Option A approved & implemented) | `F6-T01`–`F6-T12 COMPLETED` on `schema v2` (`31b7ab6`, review `5dbecf0`, `tsc=0`, `eslint=0`, `24/24` suites / `102/102` tests, `app-release.apk` `45,418,685` B, `19` OPPO A16 screenshots). |
| **`W3-F7` — Payroll & Installment Payments** (`src/features/payroll/`) | **`READY FOR AUTHORIZATION`** *(Technical prerequisites & `W3-F6` satisfied)* | `NOT_STARTED` / `NOT_AUTHORIZED` | Awaits **separate explicit Project Owner authorization** before starting (`W3-F6` dependency satisfied `2026-12-04`) | None (`W3-Q5` all 3 decisions Option A & `W3-Q6`–`W3-Q10` Option A approved `2026-12-04`) | Cannot enter implementation until explicit Project Owner start authorization is granted. Forward-only `schema v3` migration (`standard_work_minutes_per_day`, default `480`) is **planned only** for `W3-F7` and NOT yet implemented. |
| **Wave 4 Features (`W4-F2`, `W4-F11`, `W4-F12`)** | **`NOT_ASSESSED`** | `NOT_STARTED` / `NOT_AUTHORIZED` | `WAVE-3` prerequisite | Out of Wave 3 scope | Untouched and not authorized. |

---

## 2. Approved Decision Register (`W3-Q1`–`W3-Q10` — All `OWNER_APPROVED — Option A`)

### 2.1 Feature 6 (`W3-F6` — Salary Advance) Decisions (`OWNER_APPROVED — Option A`)

| Decision ID | Topic | Approved Decision Status | Approved Rule Specification | Migration Impact |
|---|---|---|---|---|
| **`W3-Q1`** | Closed-Month Enforcement (`OD-007`) | **`OWNER_APPROVED — Option A`** | Block creating `salary_advances` or manual `advance_repayments` whose transaction date falls in a `CLOSED` month (`closed_periods`). Require explicit reopen through `SCR-21` (`period_unlock_logs`) before recording/editing; preserve audited reversal workflow. | **None (`schema v2`)** |
| **`W3-Q2`** | Advance Cancellation & Reversal | **`OWNER_APPROVED — Option A`** | Keep `schema v2` (no migration). Allow advance cancellation (`CREATED -> CANCELLED`) **only when zero active repayments exist (`repaid_amount_paise = 0`)**, atomically reversing its `payment_records` row (`status = 'REVERSED'`, `reversed_at_utc`, `reversal_reason`). If manual `APPLIED` repayments exist, require reversing those repayments first (note: `PAYROLL_DEDUCTION` repayments are protected and can only be reversed via finalized payroll reversal in `W3-F7`). | **None (`schema v2`)** |
| **`W3-Q3`** | `INACTIVE` Staff & Negative Cash Policy | **`OWNER_APPROVED — Option A`** | Block issuing **new** salary advances to `INACTIVE` employees (`FR-ADVANCE-001`). Permit manual repayment / settlement (`FR-ADVANCE-002`, `FR-EMPLOYEE-003`) against existing open advances of `INACTIVE` employees. Allow `CASH` advances to bring `Physical Cash Balance < 0` with a visible non-blocking warning banner (consistent with `W2-F10` Q5). | **None (`schema v2`)** |
| **`W3-Q4`** | `SCR-13` Navigation Scope | **`OWNER_APPROVED — Option A`** | Support employee-scoped navigation (`{ employeeId }`) from `SCR-10` Employee Profile **and** business-wide Advances Ledger hub access (`SCR-07` Dashboard Quick Action / `SCR-09` Team tab) with employee selector + business-level Open Advances KPI (`FR-ADVANCE-004`). | **None (`schema v2`)** |

### 2.2 Feature 7 (`W3-F7` — Payroll & Installment Payments) Decisions (`W3-Q5`–`W3-Q10` All `OWNER_APPROVED — Option A` on `2026-12-04`)

| Decision ID | Topic | Approved Decision Status | Rule Specification / Analysis Summary | Migration Impact |
|---|---|---|---|---|
| **`W3-Q5`** | **`HOURLY` Salary Base & `MULTIPLIER` Overtime** | **`OWNER_APPROVED — Option A` (`2026-12-04`)** | All 3 decisions approved as Option A: (1) Paid `LEAVE`/`HOLIDAY` (`is_paid=1`) earn standard daily working minutes, `HALF_DAY` follows `half_day_ratio_bps`, unpaid leave earns `0` (`OD-012`); (2) `MONTHLY`/`FIXED` `Hourly Rate = base_amount_paise / (D_m × standard_hours_per_day)` (`DAILY = base_amount_paise / standard_hours_per_day`), integer/`BigInt`/overflow-safe `round_half_up`, preserving existing `MULTIPLIER` configs; (3) Introduce `standard_work_minutes_per_day` (default `480`) via **planned forward-only `schema v3`** *(planned only — NOT yet implemented)*. | **Planned `schema v3` for `W3-F7` only *(not yet implemented)*; `W3-F6` remains `schema v2`** |
| **`W3-Q6`** | **`MONTHLY` Proration & Unmarked Days** | **`OWNER_APPROVED — Option A`** | (1) Calendar days outside active employment (`< joining_date` or `> exit_date`) prorate automatically as non-employed days at `1 / D_m`. (2) Active-employment **`UNMARKED` days must be visibly highlighted** in `SCR-15` Payroll Draft Preview and **must never silently be treated as `Present` or `Absent`** (`FR-ATTENDANCE-004`, `FR-PAYROLL-001`). (3) **Finalization Gate:** Block `FinalizePayrollPeriodUseCase` while active-employment `UNMARKED` days remain unresolved (with 1-tap navigation to `SCR-11` Daily Attendance), guaranteeing `MONTHLY` base pay never silently defaults to paid-without-attendance. *(Note: `DAILY`/`HOURLY` only pay explicitly marked worked/paid units.)* | **None (`schema v2`)** |
| **`W3-Q7`** | **Negative `Net Payable` & Advance Cap** | **`OWNER_APPROVED — Option A`** | Cap automatic advance deduction in draft calculation at `min(outstanding_paise, max(0, gross_pay + adjustments - unpaid_deduction - standard_deduction))` (`FR-ADVANCE-003`). Allocate deterministically FIFO (`issue_date ASC, created_at_utc ASC`) with controlled per-advance draft override within `[0, min(advance.outstanding_paise, remaining_net_available)]`. **Hard-block finalization if `net_payable_paise < 0`** (`DomainRuleError`), surfacing clear draft adjustment / deduction-reduction guidance in `SCR-15`. | **None (`schema v2`)** |
| **`W3-Q8`** | **`CANCELLED` Drafts, Overlap & Reversals** | **`OWNER_APPROVED — Option A`** | Deleting/discarding an unfinalized `DRAFT` or `CALCULATED` payroll period deletes its draft `payroll_items` & `payroll_periods` rows cleanly inside `BEGIN IMMEDIATE` (zero financial mutations occurred), enabling regeneration for the exact same dates without schema changes (`UNIQUE (business_id, period_start_date, period_end_date)`). Enforce strict non-overlapping period windows across existing active/finalized `payroll_periods`. Preserve finalized payroll history and audited `payroll_items` reversals (`status = 'REVERSED'`, `reversed_at_utc`, `reversal_reason`, reversing linked `advance_repayments` & `salary_payments`/`expense_transactions`/`payment_records`). | **None (`schema v2`)** *(Note: in `schema v2`, `payroll_periods.status` does not include `'REVERSED'`, so period-wide voiding transitions `payroll_periods.status = 'CANCELLED'` while keeping all `REVERSED` `payroll_items` history & preventing duplicate reuse of the reversed date pair).* |
| **`W3-Q9`** | **Salary Payouts & Closed Months (`OD-007`)** | **`OWNER_APPROVED — Option A`** | Enforce `assertPeriodOpen` (`OD-007`) on `salary_payments.payment_date` before inserting the payout and linked `1:1` `SALARY_PAYMENTS` `expense_transactions` + `payment_records` row (requiring `SCR-21` reopen or open `payment_date` if closed). Support controlled installment reversal: mandate non-empty `reversal_reason`, verify target/reversal period policy, atomically reverse `salary_payments` (`REVERSED`), linked `expense_transactions` (`REVERSED`), and `payment_records` (`REVERSED`), decrement `payroll_items.paid_paise`, and transition `FULLY_PAID`/`PARTIALLY_PAID` back to `PARTIALLY_PAID`/`FINALIZED` (permitted by `trg_payroll_items_immutable_snapshot`). | **None (`schema v2`)** |
| **`W3-Q10`** | **`SCR-16` Salary Slip Export / Share** | **`OWNER_APPROVED — Option A`** | Deliver snapshot-backed offline `SalarySlipScreen` (`SCR-16`, respecting `FLAG_SECURE`) with React Native `Share.share` formatted itemized text sharing. Do **not** install `expo-print` or `expo-sharing` in Wave 3; evaluate unified native PDF export under Wave 4 (`W4-F11` Reports). | **None (`schema v2`)** |

---

## 3. `W3-Q5` Technical Specification & Approved Sub-Decisions (`OWNER_APPROVED — OPTION A`, `2026-12-04`)

### 3.1 Observed Code & Schema Facts (Inspected Directly)
1. **Attendance Schema ([0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L82-L96)):** Stores daily status (`PRESENT`, `ABSENT`, `HALF_DAY`, `LEAVE`, `HOLIDAY`), `is_paid (0 | 1)`, and `overtime_minutes (>= 0)`. **No `hours_worked` / `regular_minutes` column exists on `attendance`.**
2. **Salary Structure, History & Template Schemas ([0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L117-L160), [0002_salary_templates.ts](file:///d:/learning/RUVILO/src/database/migrations/0002_salary_templates.ts#L5-L42)):** Define `salary_type` (`MONTHLY`, `DAILY`, `HOURLY`, `FIXED`), `half_day_ratio_bps` (`0..10000`, default `5000`), and `overtime_rate_type` (`NONE`, `FIXED_HOURLY`, `MULTIPLIER`, `MANUAL`) with `overtime_rate_value` (`bps` for `MULTIPLIER`). **No `standard_hours_per_day` or `standard_work_minutes_per_day` column exists in schema `v2`.**
3. **Existing UI Configuration Scope ([SalaryStructureScreen.tsx](file:///d:/learning/RUVILO/src/features/salary/screens/SalaryStructureScreen.tsx#L70-L91), [CompensationFieldsSection.tsx](file:///d:/learning/RUVILO/src/features/salary/components/CompensationFieldsSection.tsx#L47-L68)):** Both `SCR-12` and Salary Template Form **unconditionally expose `MULTIPLIER` overtime across all `4` salary types** (`MONTHLY`, `DAILY`, `HOURLY`, `FIXED`), and both hide `Half-Day Pay Ratio (%)` when `HOURLY` is selected (storing default `5000` bps = `50%`).
4. **Existing `W2-F4` Attendance Overtime Delta Policy ([attendancePolicy.ts](file:///d:/learning/RUVILO/src/features/attendance/domain/attendancePolicy.ts#L271-L299)):**
   - `FIXED_HOURLY`: Deterministic across all `4` salary types (`roundHalfUpSigned(diffOtMinutes * overtimeRateValue, 60)`).
   - `MULTIPLIER`: Currently implemented **only when `salaryType === 'HOURLY'`** (`roundHalfUpSigned(diffOtMinutes * baseAmountPaise * overtimeRateValue, 60 * 10000)`); returns `0` for `MONTHLY`, `DAILY`, and `FIXED`, and `baseDelta = 0` for `HOURLY` because no daily working-hours divisor exists.

### 3.2 Option A vs. Option B Evaluation

#### Option A — Configured Standard Working Minutes (`standard_work_minutes_per_day`, Default `480` = `8h`, Migration `v3`)
- **Affected Tables & Trigger (`v3` Forward-Only Migration):**
  - `salary_structures` & `salary_structure_history`: Add `standard_work_minutes_per_day INTEGER NOT NULL DEFAULT 480 CHECK (standard_work_minutes_per_day > 0 AND standard_work_minutes_per_day <= 1440)`.
  - `salary_templates`: Add matching `standard_work_minutes_per_day` column so role templates stay `1:1` consistent.
  - `payroll_items`: Add `standard_work_minutes_snapshot INTEGER NOT NULL DEFAULT 480`.
  - **`trg_payroll_items_immutable_snapshot`:** Must drop and recreate trigger in `v3` to include `OR NEW.standard_work_minutes_snapshot != OLD.standard_work_minutes_snapshot`, ensuring retroactive snapshot immutability (`ADR-008`, `ARCH-FIX-001` §C).
- **Affected UI (`SCR-12`, Template Form, `SCR-15`) & Code:**
  - `SCR-12` ([SalaryStructureScreen.tsx](file:///d:/learning/RUVILO/src/features/salary/screens/SalaryStructureScreen.tsx)) and [CompensationFieldsSection.tsx](file:///d:/learning/RUVILO/src/features/salary/components/CompensationFieldsSection.tsx) gain a `Standard Working Hours / Day` numeric/time control (default `8h` / `480` min) validated in `salaryPolicy.ts` & `salaryTemplatePolicy.ts`.
  - `SCR-15` Payroll Preview calculates `HOURLY` basic pay automatically with zero manual per-employee hour entry; historical `v1`/`v2` rows default cleanly to `480` on forward upgrade.
- **Pros:** Zero daily attendance friction (`SCR-11` stays 1-tap `P/A/H/L/Hol`), deterministic batch calculation for `100+` staff (`NFR-PERF-002` `<= 1.5s`), 100% self-contained snapshot auditability (`AC-PAYROLL-002`/`004`), seamless `W2-F4` `OD-002` alignment.
- **Cons:** Introduces forward-only SQLite migration `v3` + trigger update.

#### Option B — Manually Entered Regular Worked Hours in `SCR-15` Draft
- **Data Validation & Missing Hours:** `FR-PAYROLL-001` must validate non-negative worked minutes/hours (`>= 0`) for every `HOURLY` employee during draft preview and block finalization if hours remain missing/unentered.
- **Recalculation & Multi-Employee Workflow (`NFR-PERF-002`):** Running payroll across `100` staff cannot auto-calculate `HOURLY` employees from attendance until the owner types regular hours employee-by-employee; clicking `Recalculate` risks clearing or desyncing typed hours against attendance date edits.
- **Audit History & Schema Trap:** `payroll_items` has **no `regular_worked_minutes` column** in `v2` (`0001_initial_mvp_schema.ts` stores only day counts + `overtime_minutes`). Without a `v3` snapshot column, finalized Salary Slips (`SCR-16`, `FR-PAYROLL-004`) cannot display verified regular worked hours alongside `basic_earned_paise` without overloading an existing column or misusing notes.
- **Compatibility With Existing Salary Configs:** Does **not** provide an hourly-base rule for `DAILY` `MULTIPLIER` OT and breaks `W2-F5` `SCR-12` `MONTHLY`/`FIXED` `MULTIPLIER` structures if `MULTIPLIER` is disallowed.

### 3.3 Approved Owner Decisions (`3` Sub-Decisions — `OWNER_APPROVED — OPTION A`, `2026-12-04`)

| Sub-Decision | Question & Approved Policy | Owner Decision (`2026-12-04`) | Authoritative Specification |
|---|---|---|---|
| **Decision 1 (`HOURLY` Paid Leave & Holiday)** | Should `HOURLY` staff earn `standard_work_minutes_per_day` on Paid `LEAVE` (`is_paid=1`) and Paid `HOLIDAY` (`is_paid=1`)?<br>- **A (Approved):** Yes — Paid `LEAVE` (`is_paid=1`) & Paid `HOLIDAY` (`is_paid=1`) earn standard daily working minutes; `HALF_DAY` earns `half_day_ratio_bps` (`50%` = `240` min default); Unpaid Leave earns `0` minutes.<br>- **B (Rejected):** No — Only `PRESENT` and `HALF_DAY` generate payable working hours. | **`OWNER_APPROVED — OPTION A` (`2026-12-04`)** | Preserves cross-feature parity with `OD-012` Option A (`Holiday` paid by default, `Leave` explicitly Paid/Unpaid toggle in `SCR-11`). Sets `PayrollCalculator` & `OD-002` unit-hour formula for `HOURLY`. |
| **Decision 2 (`MONTHLY`/`FIXED` `MULTIPLIER` OT Divisor)** | How does `MULTIPLIER` OT calculate hourly base rate for `MONTHLY`, `FIXED`, and `DAILY`?<br>- **A (Approved):** `MONTHLY` & `FIXED`: `Hourly Rate = base_amount_paise / (D_m × standard_hours_per_day)` (`D_m` = calendar days in payroll month); `DAILY`: `base_amount_paise / standard_hours_per_day`. Integer paise arithmetic with `BigInt` intermediate products (overflow-safe) and deterministic `round_half_up`.<br>- **B (Rejected):** Fixed working-days divisor.<br>- **C (Rejected):** Disallow existing `MULTIPLIER` OT configs. | **`OWNER_APPROVED — OPTION A` (`2026-12-04`)** | Aligns with `OD-003` Hybrid calendar-day proration (`D_m`), avoids a fixed working-days divisor, preserves existing `SCR-12` `MULTIPLIER` configs, and defines deterministic integer OT math across all `4` salary types. |
| **Decision 3 (Standard Working Hours Mechanism)** | Standard daily hours mechanism:<br>- **A (Approved):** Introduce `standard_work_minutes_per_day` (default `480` min = `8h`) via **planned forward-only `schema v3` migration** *(planned only — NOT yet implemented)* across `salary_structures`, `salary_structure_history`, `salary_templates`, `payroll_items.standard_work_minutes_snapshot`, recreated `trg_payroll_items_immutable_snapshot`, `SCR-12`, Template Form, and `SCR-15`.<br>- **B (Rejected):** Manual draft hours on `SCR-15`. | **`OWNER_APPROVED — OPTION A` (`2026-12-04`)** | Eliminates manual hours friction and locks immutable `standard_work_minutes_snapshot` in `payroll_items` when **`v3` migration** is executed during future `W3-F7` implementation *(planned only; zero schema edits authorized now)*. |

---

## 4. Phase 4 — Cross-Feature Consistency & Conflict Review

Audited all `W3-Q1`–`W3-Q10` rules across requirements, architecture, and schema (`v2` + planned `W3-F7` `v3`):

| Governance / Design Constraint | Consistency Audit Result | Schema / Implementation Guard Note |
|---|---|---|
| `OD-002` (Finalized Payroll & Corrections) | **PASS** | `attendance_correction_history` + `'PENDING'` `payroll_adjustments` integrate cleanly into draft `controlled_adjustment_paise` -> `'APPLIED'` at finalization; `W3-Q5` planned `v3` aligns `computeControlledPayrollDeltaPaise`. |
| `OD-003` (`Monthly` vs `Fixed` Proration) | **PASS** | `W3-Q6` prorates non-employed spans at `1/D_m` for `MONTHLY` (`CALENDAR_DAYS`) and leaves `FIXED` unprorated by default; blocks `FINALIZED` on active `UNMARKED` days so `FR-ATTENDANCE-004` holds. |
| `OD-004` (Multiple Open Advances) | **PASS** | `1:N` `salary_advances` + deterministic FIFO (`W3-Q7`) + `uq_adv_rep_payroll_applied` prevent double deduction (`FR-ADVANCE-003`). |
| `OD-005` (Installment Salary Payouts) | **PASS** | `1:N` `salary_payments` -> `1:1` `expense_transactions` (`SALARY_PAYMENTS`, `uq_exp_salary_payment_active`) + `W3-Q9` atomic installment reversal (`paid_paise` decremented safely via `trg_payroll_items_immutable_snapshot` whitelist). |
| `OD-006` (Manual Payroll Generation) | **PASS** | Manual draft trigger only (`SCR-14`); `W3-Q8` cleans discarded `DRAFT`/`CALCULATED` rows in `schema v2` with zero financial drift. |
| `OD-007` (Closed Months) | **PASS** | Uniformly enforced via `ClosedPeriodRepository` on `income_transactions`, `expense_transactions`, `cash_adjustments`, `salary_advances` / manual `advance_repayments` (`W3-Q1`), and `salary_payments` (`W3-Q9`). |
| `OD-011` (Half-Day bps & Overtime) | **PASS** | Integer `bps` + `BigInt`/GCD-safe half-up rounding; `OWNER_APPROVED W3-Q5` Decision 2 Option A (`2026-12-04`) preserves existing `W2-F5` `SCR-12` `MULTIPLIER` structures cleanly. |
| `OD-012` (Paid Leave & Holiday) | **PASS** | `OWNER_APPROVED W3-Q5` Decision 1 Option A (`2026-12-04`) maintains full `is_paid` parity across `DAILY`, `HOURLY`, and `MONTHLY`. |
| `FIN-REC-001` & `ADR-009` | **PASS** | Advances post strictly to `payment_records` (`SALARY_ADVANCE`/`ADVANCE_REPAYMENT`, `0` P&L); payroll finalization accrues `Payable Salaries`; salary installments post `1:1` `SALARY_PAYMENTS` expense + `payment_records` `OUTFLOW`. |
| Tenant Isolation & Immutable Snapshots | **PASS** | `SessionGuard` + composite `(id, business_id)` FKs + `ON DELETE RESTRICT` + recreated `trg_payroll_items_immutable_snapshot` in planned `v3` for `W3-F7` (not yet implemented). |
| **Schema Migration Impact** | **Verified** | **`W3-F6` (`schema v2`, zero migration).** **`W3-F7` (`schema v2` for `W3-Q6`–`Q10`; planned forward-only `schema v3` per `OWNER_APPROVED W3-Q5` Decision 3 Option A — planned for `W3-F7` only, NOT implemented).** |

---

## 5. Approved Governance Sequence & Lock Confirmation

1. **Gate 1 — Formal `WAVE-2` Closure Sign-Off (`COMPLETED / OWNER_APPROVED` on `2026-12-04`):** Closed Wave 2 (`W2-F3`..`W2-F10`) while preserving all 6 deferred QA items explicitly as open.
2. **Gate 2 — `W3-F6` (`Salary Advance`) Final Approval Gate (`OWNER_APPROVED` on `2026-12-04`):** `F6-T01`–`F6-T12 COMPLETED` on zero-migration `schema v2` (implementation `31b7ab6`, review `5dbecf0`, `24/24` Jest suites, `102/102` tests, prior Release APK `45,418,685` B & OPPO A16 QA; documented in [wave-3-feature-6-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-completion-report.md), [wave-3-feature-6-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-final-review-report.md), and [wave-3-feature-6-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-approval-record.md)).
3. **Gate 3 — Owner Confirmation on `W3-Q5` (`COMPLETED — OWNER_APPROVED — OPTION A` on `2026-12-04`):** All 3 `W3-Q5` Option A decisions locked; planned forward-only `schema v3` migration recorded for `W3-F7` *(planned only — NOT yet implemented)*.
4. **Gate 4 — Authorize & Implement `W3-F7` (`Payroll & Installments` — `NOT_STARTED` / `NOT_AUTHORIZED`):** Requires separate explicit Project Owner start authorization before starting `W3-Q5`–`W3-Q10` Option A + planned `schema v3` migration -> Verification, Release APK, OPPO A16 QA -> Owner Approval for `W3-F7`.

- **Mandatory Governance Lock Confirmation:** `W2-F3`..`W2-F10` and `WAVE-2` are **`COMPLETED / OWNER_APPROVED` (`2026-12-04`)**; `W3-Q1`–`W3-Q10` Option A decisions are **`OWNER_APPROVED — Option A` (`2026-12-04`)** (`schema v3` planned for `W3-F7` only, NOT implemented); **`W3-F6` is `OWNER_APPROVED` (`2026-12-04`, `F6-T01`–`F6-T12 COMPLETED`)**; `WAVE-3` is **`IN_PROGRESS`**; `W3-F7` and `WAVE-4` remain strictly **`NOT_STARTED / NOT_AUTHORIZED`**.
