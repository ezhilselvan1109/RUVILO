# RUVILO — Wave 3 Planning Readiness & Owner Decision Assessment

- **Document Type:** Wave 3 Readiness, Consistency Audit & Owner Decision Record (Governance Only — Zero Implementation Started)
- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev` (`5a067aeb1afef93031473837358652412c221a90`)
- **Governance Status (Strictly Preserved):**
  - `W2-F3`, `W2-F4`, `W2-F5`, `W2-F5-EXT`, `W2-F8`, `W2-F9`, `W2-F10`: **`OWNER_APPROVED`**
  - `WAVE-2`: **`IN_PROGRESS`** *(formal Wave 2 Closure Review ready per [wave-2-closure-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-closure-assessment.md); awaits separate Owner Closure Sign-Off)*
  - `W3-F6` (`Salary Advance`): **`NOT_STARTED` / `NOT_AUTHORIZED`** *(Readiness: **`READY_FOR_OWNER_REVIEW`** once `WAVE-2` closes)*
  - `W3-F7` (`Payroll & Installment Payments`): **`NOT_STARTED` / `NOT_AUTHORIZED`** *(Readiness: **`BLOCKED_BY_DEPENDENCY`** on `W3-F6` + **`NEEDS_CLARIFICATION`** on `W3-Q5`)*
  - `WAVE-3` & `WAVE-4`: **`NOT_STARTED` / `NOT_AUTHORIZED`**

---

## 1. Updated Feature Readiness Classification

| Feature ID & Name | Readiness Classification | Governance Status | Upstream / Dependency Blockers | Open Owner Confirmation | Explanation |
|---|---|---|---|---|---|
| **`W3-F6` — Salary Advance** (`src/features/advances/`) | **`READY_FOR_OWNER_REVIEW`** *(for implementation authorization once `WAVE-2` closes)* | `NOT_STARTED` / `NOT_AUTHORIZED` | Formal Owner `WAVE-2` Closure Sign-Off (all code/DB prerequisites `W1`, `W2-F3`, `W2-F9`, `W2-F10` are `OWNER_APPROVED`) | None (`W3-Q1`–`W3-Q4` Option A selected & validated) | All four Feature 6 design questions (`W3-Q1`–`W3-Q4`) have resolved Option A selections compatible with `schema v2`, `OD-001`–`OD-014`, `OD-007`, and `FIN-REC-001`. Ready for Owner Closure Sign-Off + explicit `W3-F6` start authorization. |
| **`W3-F7` — Payroll & Installment Payments** (`src/features/payroll/`) | **`BLOCKED_BY_DEPENDENCY`** *(+ **`NEEDS_CLARIFICATION`** on `W3-Q5`)* | `NOT_STARTED` / `NOT_AUTHORIZED` | Sequential dependency on **`W3-F6`** (`FR-ADVANCE-003` payroll deduction linkage) + `WAVE-2` Closure Sign-Off | **`W3-Q5` (`NEEDS_OWNER_CONFIRMATION`)** (`W3-Q6`–`W3-Q10` Option A selected & validated) | Cannot enter implementation until `W3-F6` (`Salary Advance`) completes and **`W3-Q5`** (`HOURLY` salary & `MULTIPLIER` OT rules) receives explicit Owner confirmation (determining whether `schema v3` is required). |
| **Wave 4 Features (`W4-F2`, `W4-F11`, `W4-F12`)** | **`NOT_ASSESSED`** | `NOT_STARTED` / `NOT_AUTHORIZED` | `WAVE-3` prerequisite | Out of Wave 3 scope | Untouched and not authorized. |

---

## 2. Finalized Decision Register (`W3-Q1`–`W3-Q4`, `W3-Q6`–`W3-Q10`) & Open `W3-Q5`

### 2.1 Feature 6 (`W3-F6` — Salary Advance) Decisions (`Selected: Option A`)

| Decision ID | Topic | Selected Decision Status | Approved Rule Specification | Migration Impact |
|---|---|---|---|---|
| **`W3-Q1`** | Closed-Month Enforcement (`OD-007`) | **Selected — Option A** | Block creating `salary_advances` or manual `advance_repayments` whose transaction date falls in a `CLOSED` month (`closed_periods`). Require explicit reopen through `SCR-21` (`period_unlock_logs`) before recording/editing; preserve audited reversal workflow. | **None (`schema v2`)** |
| **`W3-Q2`** | Advance Cancellation & Reversal | **Selected — Option A** | Keep `schema v2` (no migration). Allow advance cancellation (`CREATED -> CANCELLED`) **only when zero active repayments exist (`repaid_amount_paise = 0`)**, atomically reversing its `payment_records` row (`status = 'REVERSED'`, `reversed_at_utc`, `reversal_reason`). If manual `APPLIED` repayments exist, require reversing those repayments first (note: `PAYROLL_DEDUCTION` repayments are protected and can only be reversed via finalized payroll reversal in `W3-F7`). | **None (`schema v2`)** |
| **`W3-Q3`** | `INACTIVE` Staff & Negative Cash Policy | **Selected — Option A** | Block issuing **new** salary advances to `INACTIVE` employees (`FR-ADVANCE-001`). Permit manual repayment / settlement (`FR-ADVANCE-002`, `FR-EMPLOYEE-003`) against existing open advances of `INACTIVE` employees. Allow `CASH` advances to bring `Physical Cash Balance < 0` with a visible non-blocking warning banner (consistent with `W2-F10` Q5). | **None (`schema v2`)** |
| **`W3-Q4`** | `SCR-13` Navigation Scope | **Selected — Option A** | Support employee-scoped navigation (`{ employeeId }`) from `SCR-10` Employee Profile **and** business-wide Advances Ledger hub access (`SCR-07` Dashboard Quick Action / `SCR-09` Team tab) with employee selector + business-level Open Advances KPI (`FR-ADVANCE-004`). | **None (`schema v2`)** |

### 2.2 Feature 7 (`W3-F7` — Payroll & Installment Payments) Decisions (`W3-Q6`–`W3-Q10` Option A Selected; `W3-Q5` `NEEDS_OWNER_CONFIRMATION`)

| Decision ID | Topic | Selected Decision Status | Rule Specification / Analysis Summary | Migration Impact |
|---|---|---|---|---|
| **`W3-Q5`** | **`HOURLY` Salary Base & `MULTIPLIER` Overtime** | **`NEEDS_OWNER_CONFIRMATION`** *(Pending explicit Owner decision)* | See detailed Section 3 technical analysis, option comparison, recommendation, and missing inputs below. Must be confirmed before authorizing `W3-F7`. | **Depends on Owner Choice (`v3` if Option A; `v2` only if Option B restricts/prompts)** |
| **`W3-Q6`** | **`MONTHLY` Proration & Unmarked Days** | **Selected — Option A** | (1) Calendar days outside active employment (`< joining_date` or `> exit_date`) prorate automatically as non-employed days at `1 / D_m`. (2) Active-employment **`UNMARKED` days must be visibly highlighted** in `SCR-15` Payroll Draft Preview and **must never silently be treated as `Present` or `Absent`** (`FR-ATTENDANCE-004`, `FR-PAYROLL-001`). (3) **Finalization Gate:** Block `FinalizePayrollPeriodUseCase` while active-employment `UNMARKED` days remain unresolved (with 1-tap navigation to `SCR-11` Daily Attendance), guaranteeing `MONTHLY` base pay never silently defaults to paid-without-attendance. *(Note: `DAILY`/`HOURLY` only pay explicitly marked worked/paid units.)* | **None (`schema v2`)** |
| **`W3-Q7`** | **Negative `Net Payable` & Advance Cap** | **Selected — Option A** | Cap automatic advance deduction in draft calculation at `min(outstanding_paise, max(0, gross_pay + adjustments - unpaid_deduction - standard_deduction))` (`FR-ADVANCE-003`). Allocate deterministically FIFO (`issue_date ASC, created_at_utc ASC`) with controlled per-advance draft override within `[0, min(advance.outstanding_paise, remaining_net_available)]`. **Hard-block finalization if `net_payable_paise < 0`** (`DomainRuleError`), surfacing clear draft adjustment / deduction-reduction guidance in `SCR-15`. | **None (`schema v2`)** |
| **`W3-Q8`** | **`CANCELLED` Drafts, Overlap & Reversals** | **Selected — Option A** | Deleting/discarding an unfinalized `DRAFT` or `CALCULATED` payroll period deletes its draft `payroll_items` & `payroll_periods` rows cleanly inside `BEGIN IMMEDIATE` (zero financial mutations occurred), enabling regeneration for the exact same dates without schema changes (`UNIQUE (business_id, period_start_date, period_end_date)`). Enforce strict non-overlapping period windows across existing active/finalized `payroll_periods`. Preserve finalized payroll history and audited `payroll_items` reversals (`status = 'REVERSED'`, `reversed_at_utc`, `reversal_reason`, reversing linked `advance_repayments` & `salary_payments`/`expense_transactions`/`payment_records`). | **None (`schema v2`)** *(Note: in `schema v2`, `payroll_periods.status` does not include `'REVERSED'`, so period-wide voiding transitions `payroll_periods.status = 'CANCELLED'` while keeping all `REVERSED` `payroll_items` history & preventing duplicate reuse of the reversed date pair).* |
| **`W3-Q9`** | **Salary Payouts & Closed Months (`OD-007`)** | **Selected — Option A** | Enforce `assertPeriodOpen` (`OD-007`) on `salary_payments.payment_date` before inserting the payout and linked `1:1` `SALARY_PAYMENTS` `expense_transactions` + `payment_records` row (requiring `SCR-21` reopen or open `payment_date` if closed). Support controlled installment reversal: mandate non-empty `reversal_reason`, verify target/reversal period policy, atomically reverse `salary_payments` (`REVERSED`), linked `expense_transactions` (`REVERSED`), and `payment_records` (`REVERSED`), decrement `payroll_items.paid_paise`, and transition `FULLY_PAID`/`PARTIALLY_PAID` back to `PARTIALLY_PAID`/`FINALIZED` (permitted by `trg_payroll_items_immutable_snapshot`). | **None (`schema v2`)** |
| **`W3-Q10`** | **`SCR-16` Salary Slip Export / Share** | **Selected — Option A** | Deliver snapshot-backed offline `SalarySlipScreen` (`SCR-16`, respecting `FLAG_SECURE`) with React Native `Share.share` formatted itemized text sharing. Do **not** install `expo-print` or `expo-sharing` in Wave 3; evaluate unified native PDF export under Wave 4 (`W4-F11` Reports). | **None (`schema v2`)** |

---

## 3. Detailed `W3-Q5` Technical Analysis (`NEEDS_OWNER_CONFIRMATION`)

### 3.1 Observed Code & Schema Facts
1. **Attendance Schema ([0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L82-L96)):** Stores `status IN ('PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY')`, `is_paid (0 | 1)`, and `overtime_minutes (>= 0)`. There is **no `hours_worked` / `regular_minutes` column** on `attendance`.
2. **Salary Structure & History Schema ([0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L117-L160), [salaryPolicy.ts](file:///d:/learning/RUVILO/src/features/salary/domain/salaryPolicy.ts)):** `salary_type` includes `HOURLY`, and `overtime_rate_type` includes `MULTIPLIER` (`overtime_rate_value` stored in `bps`, e.g., `15000` = `1.50x`, verified up to `10.00x`). Currently, `SCR-12` (`SalaryStructureScreen`) **permits saving `MULTIPLIER` overtime on `MONTHLY`, `DAILY`, `FIXED`, and `HOURLY` structures**. There is **no `standard_hours_per_day` or `working_days_per_month` column** in schema `v2`.
3. **Existing `W2-F4` Overtime Policy ([attendancePolicy.ts](file:///d:/learning/RUVILO/src/features/attendance/domain/attendancePolicy.ts#L271-L299)):**
   - `FIXED_HOURLY` works across all 4 salary types (`diffOtMinutes * overtimeRateValue / 60`).
   - `MULTIPLIER` currently computes **only** when `salaryType === 'HOURLY'` (`diffOtMinutes * baseAmountPaise * overtimeRateValue / (60 * 10000)`), returning `0` for `MONTHLY`, `DAILY`, and `FIXED` because no hourly-rate denominator exists.
   - Likewise, `computeControlledPayrollDeltaPaise` currently computes `baseDelta = 0` for `HOURLY` because attendance rows lack regular hours per day.

### 3.2 Option Comparison Against Schema, UX, Accuracy & Migration Impact

| Dimension | Option A (Configured Standard Hours/Day + Migration `v3`) | Option B (Draft Worked Hours in `SCR-15` + Restrict/Fallback Non-Hourly `MULTIPLIER`) |
|---|---|---|
| **DB Schema & Migration** | Requires forward-only **`v3` migration**: add `standard_hours_per_day` (or `standard_work_minutes_per_day`, e.g., default `480`) to `salary_structures`, `salary_structure_history`, `salary_templates`, and `payroll_items` (+ recreate `trg_payroll_items_immutable_snapshot` to protect snapshot immutability). | **Zero migration** only if `HOURLY` regular hours are NOT persisted cleanly as a distinct snapshot column (`payroll_items` lacks `regular_worked_minutes`; storing hours accurately for historical slips `AC-PAYROLL-002`/`004` still strongly argues for `v3`!). |
| **Daily Data Entry & UX** | Zero extra daily attendance effort (`SCR-11` stays 1-tap); automatic draft computation in `SCR-15`. | Owner must manually enter total regular hours per `HOURLY` employee every pay cycle in `SCR-15`; error-prone for `20–200` staff. |
| **Calculation Accuracy** | 100% deterministic for `HOURLY` (`paidWorkUnits * standardHoursPerDay * baseHourlyRate`) and `DAILY` `MULTIPLIER` OT (`dailyRate / standardHoursPerDay`); still requires explicit monthly days divisor (`D_m` calendar days vs fixed `26`/`30` days) for `MONTHLY`/`FIXED` `MULTIPLIER` OT. | Manual hours break link to daily attendance statuses (`Present`, `Half-Day`, `Paid Leave`, `Holiday`), risking inconsistency with `OD-012` & `OD-002` audit adjustments; **conflicts with `W2-F5` (`SCR-12`)**, which already allows users to configure `MULTIPLIER` on `MONTHLY`/`DAILY`/`FIXED` employees in schema `v2`! |

### 3.3 Technical Recommendation & Exact Missing Confirmation Inputs
- **Recommendation:** Adopt **Option A (with forward-only migration `v3` adding integer `standard_work_minutes_per_day` default `480` [`8h`], plus recreating `trg_payroll_items_immutable_snapshot` cleanly, plus specifying the `MONTHLY`/`FIXED` `MULTIPLIER` OT divisor)** — and align `W2-F4` `computeControlledPayrollDeltaPaise` (`attendancePolicy.ts`) with the finalized `W3-Q5` formula for consistency.
- **Exact Inputs Required From Project Owner Before `W3-Q5` Closure:**
  1. **Approve `v3` `standard_work_minutes_per_day` (Option A — default `480` min = `8h`, editable per salary structure/template in `SCR-12`) vs. manual `HOURLY` draft hours (Option B)?**
  2. **Do `HOURLY` employees receive `standard_work_minutes_per_day` paid credit on Paid `LEAVE` and Paid `HOLIDAY` (`OD-012`), or only on worked `PRESENT` / `HALF_DAY` (`half_day_ratio_bps`)?**
  3. **For `MULTIPLIER` Overtime (`OD-011`) on `MONTHLY` / `FIXED` salary structures (already selectable in `W2-F5`):** Should the hourly base rate equal `base_amount_paise / (D_m * standard_hours_per_day)` *(calendar-days aligned with `OD-003`)*, or another fixed working-days divisor, OR be rejected/converted for `MONTHLY`/`FIXED`?

---

## 4. Phase 4 — Cross-Decision Consistency & Migration Audit

1. **`OD-001`–`OD-014` & `FIN-REC-001` Alignment:** Verified across all `9` selected decisions (`W3-Q1`–`W3-Q4`, `W3-Q6`–`W3-Q10`). Advances never touch `income_transactions` / `expense_transactions` (`FIN-REC-001`); salary payouts create `1:1` `SALARY_PAYMENTS` expense + `payment_records` (`OD-005`, `ADR-009`, `uq_exp_salary_payment_active`); finalized `payroll_items` snapshots stay `100%` immutable (`OD-002`, `ADR-008`, `trg_payroll_items_immutable_snapshot`); `OD-007` closed months guard advances, manual repayments, and salary payouts uniformly.
2. **Transaction Atomicity & Tenant Isolation:** All multi-table mutations (`IssueAdvance`, `RecordManualRepayment`, `CancelAdvance`, `FinalizePayroll`, `PaySalaryInstallment`, `ReverseSalaryPayment`) execute inside `TransactionManager.runInTransaction()` (`BEGIN IMMEDIATE`) gated by `SessionGuard.requireTenantScope()` and SQLite composite `(id, business_id)` FKs (`ON DELETE RESTRICT`).
3. **Migration Impact:**
   - **`W3-F6` (`W3-Q1`–`W3-Q4` Option A):** **Zero schema migrations needed** (stays on `schema v2`).
   - **`W3-F7` (`W3-Q6`–`W3-Q10` Option A):** **Zero schema migrations needed** (stays on `schema v2`).
   - **`W3-Q5` (`NEEDS_OWNER_CONFIRMATION`):** **Only potential trigger for `schema v3`** (recommended Option A adds `standard_work_minutes_per_day` & snapshot protection cleanly via `MigrationRunner` with `.db.bak` safety backup and `PRAGMA foreign_key_check` verification).
4. **Validated Implementation Safeguards Flagged During Consistency Review:**
   - `W3-Q2`: `PAYROLL_DEDUCTION` repayments must **never** be manually reversed from `SCR-13`; only finalized-payroll reversal (`W3-F7`) may reverse them cleanly alongside `payroll_items`.
   - `W3-Q6`: Blocking finalization on unresolved active-employment `UNMARKED` days prevents `MONTHLY` pay from silently treating unmarked days as paid `PRESENT`, preserving `FR-ATTENDANCE-004`.
   - `W3-Q8`: Under `v2` `payroll_periods.status` (`no 'REVERSED'`), voiding an entire finalized period sets `payroll_periods.status = 'CANCELLED'` after marking all items `'REVERSED'` and blocks duplicate `(period_start_date, period_end_date)` reuse.
   - `W3-Q5`: If Option B were selected prohibiting `MULTIPLIER` OT on `MONTHLY`/`DAILY`/`FIXED`, existing valid `W2-F5` `SCR-12` configurations would face a runtime validation conflict unless migration/guard rules are also updated.

---

## 5. Approved Governance Sequence & Lock Confirmation

1. **Gate 1 — Formal `WAVE-2` Closure Sign-Off** (`IN_PROGRESS -> COMPLETED / OWNER_APPROVED`, preserving deferred QA items).
2. **Gate 2 — Authorize & Implement `W3-F6` (`Salary Advance`)** (`W3-Q1`–`W3-Q4` Option A locked; zero migration `v2`) -> Verification, Release APK, OPPO A16 QA -> Owner Approval for `W3-F6`.
3. **Gate 3 — Owner Confirmation on `W3-Q5` (`HOURLY` & `MULTIPLIER` OT)** *(can be confirmed alongside Gate 1 or Gate 2 prior to `W3-F7` start)*.
4. **Gate 4 — Authorize & Implement `W3-F7` (`Payroll & Installments`)** (`W3-Q5` confirmed + `W3-Q6`–`W3-Q10` Option A + optional `v3` migration if Option A for `W3-Q5`) -> Verification, Release APK, OPPO A16 QA -> Owner Approval for `W3-F7`.

- **Mandatory Governance Lock Confirmation:** `W2-F3`..`W2-F10` remain `OWNER_APPROVED`; `WAVE-2` remains `IN_PROGRESS` (pending Owner Closure Sign-Off); `W3-F6`, `W3-F7`, `WAVE-3`, and `WAVE-4` remain strictly **`NOT_STARTED` / `NOT_AUTHORIZED`**.
