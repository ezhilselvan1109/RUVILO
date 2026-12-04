# RUVILO — Wave 3 Feature 7 (`W3-F7` Payroll) Project Owner Decision Review

- **Document Type:** Formal Project Owner Decision Review & Recorded Selections (`W3-F7-Q1`–`W3-F7-Q4` Selected **Option A** on `2026-12-04` — **Documentation Only; Zero Implementation Authorized**)
- **Feature:** `W3-F7` — Wave 3, Feature 7: **Payroll & Installment Payments** (`src/features/payroll/`, `SCR-14`, `SCR-15`, `SCR-16`)
- **Date:** `2026-12-04`
- **Repository & Branch:** `https://github.com/ezhilselvan1109/RUVILO` (`dev`)
- **Verified Baseline Commit (`HEAD` & `origin/dev`):** `b3819c182b1e42aae31747ae20a2689079c966bf` (`docs(governance): add W3-F7 payroll readiness assessment (CONDITIONALLY READY)`)
- **Primary Source Assessment:** [wave-3-feature-7-readiness-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-readiness-assessment.md)

---

## 1. Purpose & Scope

This document packages the four open implementation-edge decisions (**`W3-F7-Q1`–`W3-F7-Q4`**) surfaced in [wave-3-feature-7-readiness-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-readiness-assessment.md) for formal **Project Owner** decision.

- **Decision Authority Boundary:** On **`2026-12-04`**, the Project Owner explicitly selected **Option A** for **`W3-F7-Q1`**, **`W3-F7-Q2`**, **`W3-F7-Q3`**, and **`W3-F7-Q4`**. These selections resolve the four specification choices only and **do NOT authorize starting `W3-F7` implementation**.
- **Scope Boundary:** Documentation-only update. Existing question text and options are preserved intact, no code or migrations were written, no native Android configuration or `package.json` changes were made, and **`W3-F7` remains `NOT_STARTED / NOT_AUTHORIZED`**.

---

## 2. Current Governance State

| Governance Item | Preserved Status | Notes / Scope Boundary |
|---|---|---|
| **`WAVE-2`** (`W2-F3`..`W2-F10`) | **`COMPLETED / OWNER_APPROVED`** | All `6` deferred Wave 2 QA items, `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED`, and `STEP-7.7: DEFERRED` remain open. |
| **`W3-Q1` through `W3-Q10`** | **`OWNER_APPROVED — Option A`** | Locked `2026-12-04` across [wave-3-readiness-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-readiness-assessment.md) and [wave-3-feature-breakdown.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-breakdown.md). |
| **`W3-F6` (`Salary Advance`)** | **`OWNER_APPROVED`** (`2026-12-04`) | `F6-T01`–`F6-T12 COMPLETED` ([wave-3-feature-6-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-approval-record.md)). |
| **`WAVE-3`** | **`IN_PROGRESS`** | Sequential `W3-F7` execution gated behind Owner decisions + separate authorization. |
| **`W3-F7` (`Payroll & Installments`)** | **`NOT_STARTED / NOT_AUTHORIZED`** | Assessment verdict: `CONDITIONALLY READY`; `0` source files present. |
| **`W3-F7-Q1`–`W3-F7-Q4`** | **`OWNER_APPROVED — Option A`** (`2026-12-04`) | Project Owner selected **Option A** across all `4` decisions (`2026-12-04`); implementation remains **`NOT_AUTHORIZED`**. |
| **`WAVE-4`** | **`NOT_STARTED / NOT_AUTHORIZED`** | Out of scope until Wave 3 closure. |
| **`Database Schema v2`** | **`ACTIVE`** | [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts), [0002_salary_templates.ts](file:///d:/learning/RUVILO/src/database/migrations/0002_salary_templates.ts). |
| **`Database Schema v3`** | **`PLANNED — NOT IMPLEMENTED`** | Approved under `W3-Q5` Option A for future `W3-F7`; zero migrations added yet. |

---

## 3. Detailed Decision Reviews (`W3-F7-Q1`–`W3-F7-Q4`)

### 3.1 `W3-F7-Q1` — Mid-Period Salary Revision Handling

- **Question:** When an employee has a salary revision `effective_from_date` strictly inside a generated payroll period `(period_start_date, period_end_date)` (for example, `₹15,000/month` for `1–15 Dec` and `₹18,000/month` for `16–31 Dec`), how should `PayrollCalculator` compute earnings given `payroll_items` holds one set of rate snapshot columns?
- **Existing Assessment Recommendation:** **Option A** *(Selected by Project Owner on `2026-12-04` -> `OWNER_APPROVED — Option A`; implementation remains NOT authorized)*

#### Option A — Segment-by-Segment Calculation
Split `[period_start_date, period_end_date]` at each `salary_structure_history` boundary, compute earnings and OT independently per date segment, sum segment totals into `payroll_items`, record segment breakdown explanation on the slip, and store the period-end effective salary tuple on `payroll_items.*_snapshot`.

- **Calculation Implications:** Splits period attendance/days strictly by segment dates (`Segment 1`: `[start, revDate - 1]`, `Segment 2`: `[revDate, end]`); `MONTHLY`/`DAILY`/`HOURLY` rates use integer/`BigInt` `round_half_up` per segment (`FR-SALARY-002` effective-date semantics without altering [SalaryStructureRepository.ts](file:///d:/learning/RUVILO/src/features/salary/repositories/SalaryStructureRepository.ts)).
- **Snapshot & Audit Implications:** `payroll_items` freezes the period-end effective rate snapshot (`*_snapshot*`) plus immutable summed `basic_earned_paise`, `overtime_pay_paise`, and `gross_pay_paise`. Historical `salary_structure_history` rows remain immutable so segment figures remain deterministically auditable.
- **Payslip Presentation (`SCR-16`):** Displays combined `basic_earned_paise` alongside a clear rate-revision breakdown line/note showing the two effective date segments and rates (`AC-PAYROLL-004`).
- **Database Impact:** **No additional column beyond planned `v3`**; uses existing `payroll_items` snapshot columns and immutable `salary_structure_history` (`effective_from_date`, `effective_to_date`), preserving `trg_payroll_items_immutable_snapshot`. *(Optional descriptive note field can persist segment summary text if desired, or render from `salary_structure_history` versions locked prior to `finalized_at_utc`, noting backdating after finalization is already blocked by `W2-F5`.)*
- **Testing Requirements:** Unit & SQLite integration tests covering mid-month promotions (`MONTHLY`, `DAILY`, `HOURLY`, `FIXED`), half-days/unpaid leave across split boundary, `round_half_up` parity (`segment1 + segment2`), and slip display after subsequent revision.
- **Consequences of Postponing:** Mid-month salary revisions (`FR-SALARY-002`) cannot be safely finalized without risking silent overpayment/underpayment using only one rate across the entire month.

#### Option B — Block or Split Payroll Periods
Disallow generating a `payroll_periods` row spanning a mid-period salary `effective_from_date`, requiring separate sub-periods (`1–15 Dec` and `16–31 Dec`) or blocking generation until aligned to period boundaries.

- **Calculation Implications:** Single salary tuple applies identically to every day in `[period_start_date, period_end_date]`; zero segment-splitting logic required.
- **Snapshot & Audit Implications:** `1:1` direct parity between `payroll_items.*_snapshot` and computed `basic_earned_paise`; zero explanatory multi-rate notes needed.
- **Payslip Presentation (`SCR-16`):** Employees with mid-month hikes receive two separate monthly payslips (`1–15 Dec` and `16–31 Dec`) instead of one consolidated December slip.
- **Database Impact:** None beyond planned `v3`; however, period-level `UNIQUE (business_id, period_start_date, period_end_date)` and non-overlapping active period validation (`W3-Q8`) force splitting the whole business's period OR running per-employee split periods that complicate business-wide monthly generation (`SCR-14`).
- **Testing Requirements:** Overlap/revision-split rejection tests + sub-period `MONTHLY` proration (`active_days / D_m`) tests.
- **Consequences of Postponing:** Same — `PayrollCalculator` and `SCR-14` period validation behavior remains undefined for mid-period effective dates.

---

### 3.2 `W3-F7-Q2` — Allowance and Standard Deduction Proration

- **Question:** When an employee joins or exits mid-month under `W3-Q6` (`active_days < D_m`), should configured `allowances_paise` and `standard_deductions_paise` be prorated by `active_days / D_m`, or applied as flat full-period amounts? *(Note: full-month employed staff continue using [payroll-and-advance-design.md](file:///d:/learning/RUVILO/docs/02-architecture/payroll-and-advance-design.md#L64-L66), where absence/unpaid leave deducts solely from `base_amount_paise`.)*
- **Existing Assessment Recommendation:** **Option A** *(Selected by Project Owner on `2026-12-04` -> `OWNER_APPROVED — Option A`; implementation remains NOT authorized)*

#### Option A — Prorate Allowances & Standard Deductions for Partial-Month Employment
Prorate both `allowances_paise` and `standard_deductions_paise` strictly when an employee has non-employed calendar days in the period (`< joining_date` or `> exit_date`): `prorated = round_half_up(configured * active_days / D_m)`.

- **Calculation Implications:** Applies active employment factor `active_days / D_m` across fixed monthly salary components (`allowances_paise` and `standard_deductions_paise`) for partial-month join/exit spans (`MONTHLY` and `FIXED`), while full-month employees (`active_days === D_m`) receive 100% of both.
- **Net Payable Impact (`W3-Q7`):** Prevents an employee who joins on `29 Dec` (`2` active days) from hitting a negative `net_payable_paise` blocker (`W3-Q7` forbids finalizing `< 0`) caused by a full-month `standard_deductions_paise` deduction exceeding 2 days of earned base pay.
- **Rounding Requirements:** Integer `BigInt` intermediate arithmetic (`(amount_paise * active_days + floor(D_m / 2)) / D_m`) using deterministic `round_half_up` across `28`/`29`/`30`/`31`-day months (`OD-003`).
- **Payslip Transparency (`SCR-16`):** Clearly displays snapshotted base/allowance/deduction rates alongside active employment window (`e.g. Joined 16 Dec · 16/31 days prorated`) so owners understand exact figures (`FR-PAYROLL-004`).
- **Testing Scenarios:** Join mid-month (`29 Dec` in `31`-day month, `15 Feb` in `28`-/`29`-day leap year), exit mid-month, join+exit in same month, and full-month employee verification (`allowances` & `standard_deductions` unchanged when `active_days === D_m`).
- **Consequences of Postponing:** Cannot finalize exact `PayrollCalculator` formulas for `gross_pay_paise` and `standard_deduction_paise` on joiners/leavers.

#### Option B — Apply Flat Full Amounts (Prorate Base Salary Only)
Always pay 100% of `allowances_paise` and deduct 100% of `standard_deductions_paise` whenever an employee appears in the payroll period; only `base_amount_paise` prorates across active employment days.

- **Calculation Implications:** Eliminates proration math on `allowances_paise` and `standard_deductions_paise`.
- **Net Payable Impact (`W3-Q7`):** Higher risk of late-month joiners or early-month exits producing `net_payable_paise < 0` when fixed deductions exceed a few earned days, forcing owners to resolve `W3-Q7` blockers via manual `manual_adjustment_paise` edits in `SCR-15`.
- **Rounding Requirements:** No additional rounding for allowances/deductions; `base_amount_paise` still uses `BigInt` `round_half_up`.
- **Payslip Transparency (`SCR-16`):** Full configured values appear directly in `allowances_snapshot_paise` and `standard_deduction_paise`, requiring manual owner adjustment lines whenever partial-month adjustment is desired.
- **Testing Scenarios:** Full-period flat allowance/deduction assertions on partial-month join/exit + negative-net blocking & manual override workflow verification.
- **Consequences of Postponing:** Same ambiguity remains for `PayrollCalculator` join/exit math.

---

### 3.3 `W3-F7-Q3` — `OD-007` Closed-Month Interaction with Payroll Finalization and Reversal

- **Question:** `W3-Q9` Option A already locks `salary_payments.payment_date` against `closed_periods` (`OD-007`). Should `OD-007` also restrict non-cash `FinalizePayroll` (`FINALIZED`), and how should `closed_periods` restrict administrative reversal (`REVERSED`) of a `FINALIZED`/`PARTIALLY_PAID` payroll item?
- **Existing Assessment Recommendation:** **Option A** *(Selected by Project Owner on `2026-12-04` -> `OWNER_APPROVED — Option A`; implementation remains NOT authorized)*

#### Option A — Protect Closed Cash and Expense Periods (Accrual Finalization Allowed)
Allow `FinalizePayroll` (`CALCULATED -> FINALIZED`) even if the payroll period falls in a `CLOSED` month (because finalization is strictly non-cash liability recognition accruing `Payable Salaries`), **while** strictly blocking both (1) recording `salary_payments` dated in a `CLOSED` month (`W3-Q9`), and (2) reversing (`REVERSED`) a payroll item whose linked active `salary_payments.payment_date` falls in a `CLOSED` month unless that month is first reopened in `SCR-21` ([ClosedPeriodRepository](file:///d:/learning/RUVILO/src/features/expenses/repositories/ClosedPeriodRepository.ts)).

- **Cash & Expense Accounting Implications (`FIN-REC-001`):** `Payable Salaries` recognizes unpaid accrued liability without altering Expense or Cash ledgers (`CashRepository.ts:609-620`). Closed monthly Expense (`SALARY_PAYMENTS`) and Cash/UPI/Bank/Card totals are 100% protected from silent retroactive mutation upon reversal.
- **Payroll Liability Implications:** Owners who close `Nov` non-salary expenses (`W2-F9`) early can still finalize `Nov` payroll on `2 Dec` and disburse wages in `Dec` (`Payable Salaries -> Cash-Basis Net Profit` upon `Dec` payout date).
- **Reversal Behavior (`W3-Q8`):** Reversing an unpaid `FINALIZED` payroll in a closed month succeeds with mandatory audit reason (`advance_repayments` restored cleanly without touching `payment_records`); reversing a `PARTIALLY_PAID` / `FINALIZED` payroll with `COMPLETED` payouts dated in a `CLOSED` month aborts with a clear prompt to reopen the payout month in `SCR-21` first.
- **Closed-Period Integrity (`OD-007`):** Preserves strict parity with Feature 8 (`Income`) and Feature 9 (`Expense` + `Month Close` `period_unlock_logs`) without modifying `ClosedPeriodRepository` or `ExpenseRepository`.
- **Testing Requirements:** Integration tests confirming: (1) `FINALIZED` succeeds when payroll month is `CLOSED`, (2) `PaySalary` in `CLOSED` month rejects, (3) `REVERSED` of unpaid finalized item succeeds cleanly, (4) `REVERSED` of paid item with closed-month payout rejects until `SCR-21` reopen, then atomically voids payouts/expenses/`payment_records`/advances cleanly.
- **Consequences of Postponing:** Reversal cascade rules across closed months remain undefined, risking accidental mutation of locked `CLOSED` Expense/Cash ledgers.

#### Option B — Strict Period Lock on Finalization, Payout, and Reversal
Block `FinalizePayroll` (and `REVERSED`) whenever the payroll period's `period_end_date` month is `CLOSED` in `closed_periods`, in addition to blocking payouts/reversals touching closed `payment_date` months.

- **Cash & Expense Accounting Implications (`FIN-REC-001`):** Same cash/expense protection, plus treats payroll liability accrual itself as period-locked once a month is closed.
- **Payroll Liability Implications:** Closing a month early (`SCR-21`) prevents generating/finalizing unpaid payroll for that month unless the owner reopens and recloses the month (`period_unlock_logs` `'REOPENED'`/`'RECLOSED'`).
- **Reversal Behavior (`W3-Q8`):** Reversing even an unpaid `FINALIZED` payroll requires reopening the period month in `SCR-21`.
- **Closed-Period Integrity (`OD-007`):** Maximum uniformity at period level (every mutation in a closed month routes through `SCR-21`), at the cost of extra unlock/reclose steps when closing monthly bills prior to processing payroll.
- **Testing Requirements:** Closed-month rejection tests for `FinalizePayroll`, `PaySalary`, and `ReversePayroll`, plus `SCR-21` unlock-and-retry workflow tests.
- **Consequences of Postponing:** Same — `FinalizePayrollUseCase` and `ReversePayrollUseCase` closed-month guards cannot be coded cleanly.

---

### 3.4 `W3-F7-Q4` — Native Android `FLAG_SECURE` Enforcement Scope (`SCR-16`)

- **Question:** [ApplicationSettingsRepository.ts](file:///d:/learning/RUVILO/src/features/settings/repositories/ApplicationSettingsRepository.ts#L9) (`flagSecureEnabled`, default `true`) and [SettingsHubScreen.tsx](file:///d:/learning/RUVILO/src/features/settings/screens/SettingsHubScreen.tsx#L191) already store and toggle screenshot privacy, and [screen-inventory.md](file:///d:/learning/RUVILO/docs/03-ui-ux/screen-inventory.md#L13-L26) specifies `FLAG_SECURE` on `SCR-16` Salary Slip & `SCR-03` App Lock—yet zero native `FLAG_SECURE` implementation exists in `src/`, `package.json`, or `android/`. Should native `FLAG_SECURE` enforcement be implemented during `W3-F7` or deferred to Phase 6 hardening?
- **Existing Assessment Recommendation:** **Option A** *(Selected by Project Owner on `2026-12-04` -> `OWNER_APPROVED — Option A`; implementation remains NOT authorized)*

#### Option A — Implement Native `FLAG_SECURE` During `W3-F7`
Add lightweight native Android `FLAG_SECURE` control (`WindowManager.LayoutParams.FLAG_SECURE` via custom Expo config plugin / Kotlin bridge, or approved Expo screen-capture module) honoring `flagSecureEnabled` on `SCR-16` (`SalarySlip`) and `SCR-03` (`AppLock`).

- **Privacy Implications:** Immediately enforces [security-architecture.md](file:///d:/learning/RUVILO/docs/02-architecture/security-architecture.md#L56) and `screen-inventory.md` screenshot/App-Switcher thumbnail masking when `flagSecureEnabled = true`, eliminating the gap where the Security Settings toggle has no native effect.
- **Android Implementation Impact:** Requires Kotlin native module / window flag toggle synced cleanly on React Native screen focus/blur and Settings state updates (`flagSecureEnabled`).
- **Expo/Native Integration Considerations:** Must survive `npx expo prebuild --platform android --clean` (idempotent Expo config plugin pattern matching `withSqlCipherOpenSsl.js` without broken `prebuild`) or use verified Expo SDK `55` screen-capture API if compatible.
- **APK Rebuild Requirements:** Requires clean Android prebuild (`STEP-7.6` pattern) and fresh `arm64-v8a` Release APK build (mandatory anyway for `W3-F7` QA). Note for QA workflow: because `flagSecureEnabled` defaults to `true`, QA testers capturing `f7_*.png` screenshots on `SCR-16` via `adb screencap` will explicitly test `FLAG_SECURE` block first, then toggle `flagSecureEnabled = false` in `SCR-27` to capture legible UI evidence.
- **Device Testing Requirements:** Physical OPPO A16 test verifying: (1) screenshot blocked / blacked out on `SCR-16` & `SCR-03` when `flagSecureEnabled = true`, (2) allowed on non-sensitive screens and when toggled `false` in `SCR-27`, (3) survives app restart & `expo prebuild --clean`.
- **Consequences of Postponing:** Release build readiness & Android native build scope of `W3-F7` remains unsettled (`package.json`/plugin scope).

#### Option B — Defer Native Enforcement to Phase 6 Security Hardening
Retain `flagSecureEnabled` in `ApplicationSettingsRepository` and `SettingsHubScreen` cleanly, leave `SCR-16` without native `FLAG_SECURE` in `W3-F7`, and formally track native enforcement as an explicit Phase 6 open security-hardening item.

- **Privacy Implications:** Employee Salary Slips (`SCR-16`) remain screenshot-capturable even when `flagSecureEnabled = true` in Settings until Phase 6 hardening completes.
- **Android Implementation Impact:** Zero native Kotlin / config-plugin changes required in `W3-F7` (`W3-F7` remains strictly JS/TypeScript + SQLite `v3`).
- **Expo/Native Integration Considerations:** None in `W3-F7` (`prebuild:android` untouched).
- **APK Rebuild Requirements:** Standard `W3-F7` Release APK rebuild still runs (`F7-T14`), with zero native module diff.
- **Device Testing Requirements:** Only UI toggle persistence verification; screenshot blocking test deferred to Phase 6 alongside `REAL_DEVICE_BIOMETRIC_AUTHENTICATION` and timed auto-relock QA.
- **Consequences of Postponing:** Leaves UI-to-native behavior discrepancy unresolved through Wave 3 unless tracked transparently.

---

## 4. Comparison Matrix & Existing Recommendations Summary

### 4.1 Decision Status & Option Comparison

| Decision ID | Option A | Option B | Existing Recommendation | Owner Decision |
|---|---|---|---|---|
| **`W3-F7-Q1`** | Segment calculation (`effective_from_date` split + period-end snapshot) | Block/split periods across mid-period revisions | **A** | **`OWNER_APPROVED — Option A`** (`2026-12-04`) |
| **`W3-F7-Q2`** | Prorate `allowances` & `standard_deductions` by `active_days / D_m` | Flat amounts (prorate base salary only) | **A** | **`OWNER_APPROVED — Option A`** (`2026-12-04`) |
| **`W3-F7-Q3`** | Protect closed cash/expense periods (`PaySalary` + paid `REVERSED`); allow non-cash `FINALIZED` accrual | Strict period lock (`FinalizePayroll`, `PaySalary`, & `REVERSED` blocked on closed period) | **A** | **`OWNER_APPROVED — Option A`** (`2026-12-04`) |
| **`W3-F7-Q4`** | Implement native Android `FLAG_SECURE` during `W3-F7` | Defer native `FLAG_SECURE` to Phase 6 hardening | **A** | **`OWNER_APPROVED — Option A`** (`2026-12-04`) |

### 4.2 Engineering Trade-Off Dimensions (`Option A` vs `Option B`)

| Decision ID | Technical Complexity | Data Integrity | Security | User Experience | Testing Effort | Key Dependencies |
|---|---|---|---|---|---|---|
| **`W3-F7-Q1`** | **A:** Moderate (segment loop)<br>**B:** Low (period guard) | **A:** High (`FR-SALARY-002` parity; period-end snapshot note)<br>**B:** High (`1:1` single rate) | Neutral (both SQLCipher scoped) | **A:** High (1 unified monthly slip)<br>**B:** Lower (forced split periods) | **A:** Higher (segment edge matrix)<br>**B:** Lower (block validation tests) | `SalaryStructureRepository.getSalaryEffectiveOnDate`, `SCR-16` |
| **`W3-F7-Q2`** | **A:** Low-Mod (`BigInt` proration)<br>**B:** Minimal | **A:** High (consistent join/exit net pay)<br>**B:** High (raw flat figures) | Neutral | **A:** High (avoids false negative-net blockers)<br>**B:** Manual adjustments often required | **A:** Moderate (28/29/30/31-day join/exit cases)<br>**B:** Low | `W3-Q6`, `W3-Q7`, `Employees` (`joining_date`/`exit_date`) |
| **`W3-F7-Q3`** | **A:** Moderate (`payment_date` query on reversal)<br>**B:** Low (single end-date check) | **A:** High (protects `FIN-REC-001` Cash/Expense + allows overdue accrual)<br>**B:** High (strict period seal) | Audit parity identical (`OD-007`) | **A:** Flexible (close bills before running payroll)<br>**B:** Extra `SCR-21` reopen/reclose steps | **A:** Moderate (paid vs unpaid reversal in closed month)<br>**B:** Moderate | `ClosedPeriodRepository`, `salary_payments`, `SCR-21` |
| **`W3-F7-Q4`** | **A:** Moderate (Android native `FLAG_SECURE` bridge + focus hook)<br>**B:** Zero in `W3-F7` | Neutral | **A:** High (`SCR-16`/`SCR-03` screenshot protection live)<br>**B:** Delayed exposure until Phase 6 | **A:** Honors Settings toggle immediately<br>**B:** Toggle preference inactive until Phase 6 | **A:** Requires device screenshot-block test + QA toggle handling<br>**B:** Deferred to Phase 6 | `ApplicationSettingsRepository`, `SCR-27`, `SCR-16`, `SCR-03`, `android/` prebuild |

---

## 5. Implementation Dependency Map (`F7-T01`–`F7-T16`)

*(All tasks remain **`PROPOSED — NOT AUTHORIZED`** until explicit Owner decisions + separate Start Authorization.)*

| Proposed Task ID(s) | Scope Area | How `W3-F7-Q1`–`W3-F7-Q4` Shape Execution | Proposed Status |
|---|---|---|---|
| **`F7-T01`** | Requirements clarification | Records explicit Project Owner choices for `W3-F7-Q1`–`W3-F7-Q4` into governance docs (`open-decisions.md` / planning records). Direct prerequisite before coding calculators or native hooks. | **`PROPOSED — NOT AUTHORIZED`** |
| **`F7-T02`, `F7-T03`, `F7-T06`** | Data model & migration planning | `v3` (`0003_standard_work_minutes.ts`) executes `W3-Q5` regardless of `Q1`–`Q4`. Under `W3-F7-Q1` Option A, `F7-T06` batch-loads all `salary_structure_history` versions overlapping `[start, end]` and persists period-end snapshot; under `W3-F7-Q3` Option A, `F7-T06` verifies `closed_periods` against `salary_payments.payment_date` before allowing `REVERSED`. | **`PROPOSED — NOT AUTHORIZED`** |
| **`F7-T04`, `F7-T05`** | Validation & domain policy | `F7-T05` (`PayrollCalculator`) encodes exact `W3-F7-Q1` segment-split vs period-block rule and `W3-F7-Q2` allowance/deduction proration rule; `F7-T04` keeps `OD-002` `computeControlledPayrollDeltaPaise` aligned (`standard_work_minutes_snapshot`). | **`PROPOSED — NOT AUTHORIZED`** |
| **`F7-T07`** | Security | Implements `W3-F7-Q4` directly: Option A wires native Android `FLAG_SECURE` (`SCR-16`, `SCR-03`) honoring `flagSecureEnabled`; Option B keeps `SessionGuard` + `OD-001` archive guards while logging `FLAG_SECURE` native deferral. | **`PROPOSED — NOT AUTHORIZED`** |
| **`F7-T08`** | UI/UX | Reflects `W3-F7-Q1` Option A (multi-rate segment note on `SCR-15`/`SCR-16`) vs Option B (revision-span error prompt on `SCR-14`), plus `W3-F7-Q2` proration breakdown labels and `W3-F7-Q3` closed-month unlock guidance. | **`PROPOSED — NOT AUTHORIZED`** |
| **`F7-T09`, `F7-T10`, `F7-T11`** | Frontend implementation | `PayrollUseCases` & `SCR-14`/`SCR-15`/`SCR-16` surface exact blockers/banners matching `W3-F7-Q1`/`Q3` rules, prorated slip figures (`Q2`), and optional `FLAG_SECURE` screen focus hook (`Q4`). | **`PROPOSED — NOT AUTHORIZED`** |
| **`F7-T12`, `F7-T13`, `F7-T14`** | Testing & Android QA | `F7-T12` unit tests verify `Q1`/`Q2`; `F7-T13` SQLite integration suite verifies `Q1`–`Q3` + `NFR-PERF-002`; `F7-T14` Release APK + OPPO A16 QA verifies `FLAG_SECURE` behavior (`Q4` Option A) alongside live `SCR-14`/`15`/`16`. | **`PROPOSED — NOT AUTHORIZED`** |
| **`F7-T15`, `F7-T16`** | Documentation & Owner approval gate | Updates architecture/planning/CHANGELOG/TASKS with approved `Q1`–`Q4` rules (`F7-T15`), followed by final Owner review & approval gate (`F7-T16`) before Wave 4. | **`PROPOSED — NOT AUTHORIZED`** |

---

## 6. Owner Decision Recording Section (`OWNER_APPROVED — Option A` on `2026-12-04`)

Recorded Project Owner explicit selections (`W3-F7-Q1`–`W3-F7-Q4`):

| Decision ID | Topic | Selected Option (`A / B / PENDING`) | Owner Rationale | Date Approved | Approval Status |
|---|---|---|---|---|---|
| **`W3-F7-Q1`** | Mid-Period Salary Revision (`Segment calculation` vs `Block/split periods`) | **A** | Owner rationale not separately provided | `2026-12-04` | **`OWNER_APPROVED — Option A`** *(Decision only; implementation NOT authorized)* |
| **`W3-F7-Q2`** | Allowance & Standard Deduction Proration (`Prorate` vs `Flat amounts`) | **A** | Owner rationale not separately provided | `2026-12-04` | **`OWNER_APPROVED — Option A`** *(Decision only; implementation NOT authorized)* |
| **`W3-F7-Q3`** | Closed-Month Payroll Finalization & Reversal (`Protect closed cash` vs `Strict period lock`) | **A** | Owner rationale not separately provided | `2026-12-04` | **`OWNER_APPROVED — Option A`** *(Decision only; implementation NOT authorized)* |
| **`W3-F7-Q4`** | Native Android `FLAG_SECURE` Scope (`Implement in W3-F7` vs `Defer to Phase 6`) | **A** | Owner rationale not separately provided | `2026-12-04` | **`OWNER_APPROVED — Option A`** *(Decision only; implementation NOT authorized)* |

### 6.1 Decision History
- **`2026-12-04` (Initial Review Packet):** Surfaced `W3-F7-Q1`–`W3-F7-Q4` from [wave-3-feature-7-readiness-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-readiness-assessment.md) with all four questions initially `PENDING`.
- **`2026-12-04` (Project Owner Decision Selection):** The Project Owner explicitly selected **Option A** for all four decisions (`W3-F7-Q1 = A`, `W3-F7-Q2 = A`, `W3-F7-Q3 = A`, `W3-F7-Q4 = A`), locking segment-by-segment mid-period calculation + period-end snapshot (`W3-F7-Q1`), integer/`BigInt` `round_half_up` proration of allowances and standard deductions for partial-month employment (`W3-F7-Q2`), non-cash accrual finalization with `OD-007` closed-month payout/paid-reversal locks via `SCR-21` (`W3-F7-Q3`), and native Android `FLAG_SECURE` enforcement on `SCR-16`/`SCR-03` during `W3-F7` with Release APK + OPPO A16 QA (`W3-F7-Q4`).
- **Governance Authorization Lock:** Recording these selections does **not** authorize `W3-F7` implementation; **`W3-F7` remains `NOT_STARTED / NOT_AUTHORIZED`** and all `F7-T01`–`F7-T16` tasks remain `PROPOSED — NOT AUTHORIZED`.

---

## 7. Outstanding Risks & Authorization Requirements

### 7.1 Outstanding Risks (Unresolved Until Decisions & Execution Controls Lock)
- **Data Integrity Risk (`CRITICAL`):** `schema v3` recreation of `trg_payroll_items_immutable_snapshot` must protect every existing snapshot column plus `standard_work_minutes_snapshot` with zero regressions.
- **Calculation Consistency Risk (`HIGH`):** `W2-F4` `computeControlledPayrollDeltaPaise` and `W3-F7` `PayrollCalculator` must share deterministic `BigInt` `round_half_up` rules across `HOURLY`, `MULTIPLIER` OT, and `W3-F7-Q1`/`Q2`.
- **Closed-Period Accounting Risk (`HIGH`):** Without `W3-F7-Q3` clarity, reversing partially paid payroll across `closed_periods` boundaries could mutate locked monthly Expense/Cash ledgers.
- **Privacy Discrepancy Risk (`MEDIUM`):** Without resolving `W3-F7-Q4`, `SettingsHubScreen` renders an active `flagSecureEnabled` switch that has no native enforcement on Android.
- **Performance & Backup Risk (`MEDIUM`):** Per-employee SQLite query loops risk breaching `1.5s` (`100` staff, `NFR-PERF-002`), and `v3` `.rvbak` archives require app `>= v3` upon restore.

### 7.2 Explicit Authorization Requirements Before `W3-F7` Starts
1. **`W3-F7-Q1`–`W3-F7-Q4` Decision Prerequisite (Satisfied `2026-12-04`):** Project Owner explicitly selected **Option A** for all four decisions in Section 6 above.
2. **Remaining Start Authorization Gate (`PENDING`):** Project Owner must issue **separate explicit implementation authorization** transitioning **`W3-F7`** from **`NOT_STARTED / NOT_AUTHORIZED`** to **`IN_PROGRESS`** (authorizing `schema v3`, `W2-F4`/`W2-F5` aligned updates, `FLAG_SECURE` Android integration, and `src/features/payroll/*` tasks `F7-T01`–`F7-T15`).
3. Until explicit Start Authorization is granted, **`W3-F7`** and **`WAVE-4`** remain strictly **`NOT_STARTED / NOT_AUTHORIZED`**, **`W3-F7`** is not `OWNER_APPROVED`, and **`schema v2`** remains active (`schema v3` remains `PLANNED — NOT IMPLEMENTED`).
