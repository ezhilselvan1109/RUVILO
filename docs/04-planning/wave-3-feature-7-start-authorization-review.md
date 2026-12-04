# RUVILO — Wave 3 Feature 7 (`W3-F7` Payroll) Implementation Start Authorization Review

- **Document Type:** Formal Pre-Implementation Start Authorization Record (**`OWNER_AUTHORIZED — 2026-12-04`**)
- **Feature:** `W3-F7` — Wave 3, Feature 7: **Payroll & Installment Payments** (`src/features/payroll/`, `SCR-14`, `SCR-15`, `SCR-16`)
- **Date:** `2026-12-04`
- **Repository & Branch:** `https://github.com/ezhilselvan1109/RUVILO` (`dev`)
- **Verified Repository Baseline (`HEAD` & `origin/dev`):** `3392054fed3a4e23897d707c19c62d24ace2e5cc` (`docs(governance): add W3-F7 implementation start authorization review`)
- **`W3-F7 Start Authorization`:** **`OWNER_AUTHORIZED`** (`2026-12-04` — explicit Project Owner start authorization for `W3-F7` `F7-T01`–`F7-T15`, planned `schema v3`, aligned `W2-F4`/`W2-F5`/`SCR-10`, and native Android `FLAG_SECURE`)

---

## 1. Executive Summary

All functional specifications, upstream Wave 1/Wave 2/`W3-F6` (`OWNER_APPROVED`) dependencies, `W3-Q1`–`W3-Q10` Option A decisions, and `W3-F7-Q1`–`W3-F7-Q4` Option A decisions for **`W3-F7` (`Payroll & Installment Payments`)** are complete and locked. Codebase inspection verifies that core SQLite tables, triggers, `W3-F6` advance deduction primitives, and Wave 2 financial/attendance/salary hooks are ready on `schema v2`.

However, executing `W3-F7` requires **explicit Owner authorization** covering: (a) creating forward-only **SQLite `schema v3` migration** (`0003_standard_work_minutes.ts` + recreating `trg_payroll_items_immutable_snapshot`), (b) coordinated updates to `W2-F4` (`computeControlledPayrollDeltaPaise`), `W2-F5`/`W2-F5-EXT` (`standard_work_minutes_per_day`), and `SCR-10` profile links, and (c) implementing native Android **`FLAG_SECURE`** enforcement (`W3-F7-Q4` Option A) with Release APK rebuild and OPPO A16 QA.

**Verdict:** Technical prerequisites are satisfied (**`READY FOR EXPLICIT OWNER IMPLEMENTATION START AUTHORIZATION`**). Implementation remains strictly paused at **`W3-F7 = NOT_STARTED / NOT_AUTHORIZED`** until explicit Owner start sign-off is granted.

---

## 2. Verified Repository Baseline

Inspected directly against workspace `D:\learning\RUVILO`:
- **Active Branch (`git branch --show-current`):** `dev`
- **Local `HEAD` (`git rev-parse HEAD`):** `2e37834413be3877d638db9a5aeb8da3e55b63f2`
- **Remote `origin/dev` (`git rev-parse origin/dev`):** `2e37834413be3877d638db9a5aeb8da3e55b63f2` (`0` commits ahead, `0` commits behind)
- **Working Tree (`git status --short`):** Clean prior to creating this review document (`0` source, migration, native, or package changes).
- **`src/features/payroll/`:** Does not exist (`0` files).

---

## 3. Current Governance Status

| Governance Item | Preserved Status | Notes |
|---|---|---|
| **`WAVE-2`** (`W2-F3`..`W2-F10`) | **`COMPLETED / OWNER_APPROVED`** (`2026-12-04`) | Preserves all `6` deferred Wave 2 QA items, `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED`, and `STEP-7.7: DEFERRED`. |
| **`W3-Q1`–`W3-Q10`** | **`OWNER_APPROVED — Option A`** (`2026-12-04`) | Locked specification rules including planned `schema v3` (`W3-Q5`). |
| **`W3-F7-Q1`–`W3-F7-Q4`** | **`OWNER_APPROVED — Option A`** (`2026-12-04`) | Selections recorded in [wave-3-feature-7-owner-decision-review.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-owner-decision-review.md); selections do NOT grant start authorization. |
| **`W3-F6` (`Salary Advance`)** | **`OWNER_APPROVED`** (`2026-12-04`) | `F6-T01`–`F6-T12 COMPLETED` ([wave-3-feature-6-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-approval-record.md)). |
| **`WAVE-3`** | **`IN_PROGRESS`** | Sequential `W3-F7` execution blocked until explicit Start Authorization. |
| **`W3-F7` (`Payroll & Installments`)** | **`IN_PROGRESS`** *(Start Authorized `2026-12-04`)* | **`W3-F7 Start Authorization = OWNER_AUTHORIZED` (`2026-12-04`)**; final completion `OWNER_APPROVED` gated behind `F7-T16`. |
| **`WAVE-4`** | **`NOT_STARTED / NOT_AUTHORIZED`** | Out of scope until Wave 3 closure. |
| **`Database Schema v2`** | **`ACTIVE`** | [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts), [0002_salary_templates.ts](file:///d:/learning/RUVILO/src/database/migrations/0002_salary_templates.ts). |
| **`Database Schema v3`** | **`PLANNED — NOT IMPLEMENTED`** | Planned for `W3-F7` only; zero migration edits created yet. |

---

## 4. Approved Owner Decisions (`W3-Q5`–`Q10` & `W3-F7-Q1`–`Q4`)

All relevant `W3-F7` policy decisions are ratified (`OWNER_APPROVED — Option A`):
- **`W3-Q5` (`2026-12-04`):** `HOURLY` Paid `LEAVE`/`HOLIDAY` (`is_paid=1`) earn standard daily minutes; `MONTHLY`/`FIXED` `MULTIPLIER` OT hourly rate uses `base_amount_paise / (D_m × standard_hours_per_day)` (`DAILY = base_amount_paise / standard_hours_per_day`) via integer/`BigInt` `round_half_up`; introduce `standard_work_minutes_per_day` (`480`) via planned `schema v3`.
- **`W3-Q6`–`W3-Q10` (`2026-12-04`):** Non-employed days prorate cleanly while active `MONTHLY` `UNMARKED` days block finalization (`W3-Q6`); advance deductions capped at `min(outstanding, max(0, available_net))`, FIFO default + override, hard-block `net_payable_paise < 0` (`W3-Q7`); clean discard of unfinalized drafts + strict non-overlap + audited `REVERSED` history (`W3-Q8`); `OD-007` payout lock + atomic installment reversal (`W3-Q9`); offline `SCR-16` snapshot slip + `Share.share` text (`W3-Q10`).
- **`W3-F7-Q1` (`2026-12-04`):** Segment-by-segment mid-period salary revision calculation + summed period earnings + period-end snapshot + payslip revision breakdown.
- **`W3-F7-Q2` (`2026-12-04`):** Prorate `allowances_paise` and `standard_deductions_paise` for partial-month join/exit spans via integer/`BigInt` `round_half_up(configured × active_days / D_m)`.
- **`W3-F7-Q3` (`2026-12-04`):** Allow non-cash `FinalizePayroll`; block closed-month `PaySalary`; block `REVERSED` payroll reversal if linked `COMPLETED` `salary_payments` fall in a `CLOSED` month until reopened in `SCR-21`.
- **`W3-F7-Q4` (`2026-12-04`):** Implement native Android `FLAG_SECURE` during `W3-F7` honoring `flagSecureEnabled` on `SCR-16` & `SCR-03`, verified via fresh Release APK & OPPO A16 QA.

---

## 5. Requirements Readiness

| Assessment Criterion | Current Evidence | Required Work | Dependencies | Risk | Readiness Status |
|---|---|---|---|---|---|
| **1. Requirements Completeness** | `FR-PAYROLL-001`–`004` ([functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md)), `AC-PAYROLL-001`–`004` ([acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md)), `SCR-14`–`16` ([screen-inventory.md](file:///d:/learning/RUVILO/docs/03-ui-ux/screen-inventory.md), [wireframes.md](file:///d:/learning/RUVILO/docs/03-ui-ux/wireframes.md)). | Ratify `W3-F7-Q1`–`Q4` details into `open-decisions.md` / `payroll-and-advance-design.md` (`F7-T01`). | `W3-F7` Start Authorization | **LOW** | **READY** |
| **2. Approved Decisions (`W3-F7-Q1`..`Q4` & `W3-Q5`..`Q10`)** | All `10` W3 rules + all `4` W3-F7 edge rules recorded `OWNER_APPROVED — Option A` ([wave-3-feature-7-owner-decision-review.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-owner-decision-review.md)). | Zero additional decision discovery required before coding. | None | **LOW** | **READY** |

---

## 6. Architecture, Schema Migration & Integration Readiness

| Assessment Criterion | Current Evidence | Required Work | Dependencies | Risk | Readiness Status |
|---|---|---|---|---|---|
| **3. Schema `v2 -> v3` Migration Strategy** | [MigrationRunner.ts](file:///d:/learning/RUVILO/src/database/MigrationRunner.ts) enforces sequential ordering, pre-migration safety backup (`line 60`), `PRAGMA foreign_key_check` (`line 72`), and transactional upgrade tested in `databaseFoundation.test.ts`. | Author `0003_standard_work_minutes.ts` adding `standard_work_minutes_per_day` (`480`, `1..1440`) to `salary_structures`, `salary_structure_history`, `salary_templates`, and `standard_work_minutes_snapshot` (`480`) to `payroll_items`; bump `LATEST_SCHEMA_VERSION = 3`; update `databaseFoundation.test.ts`. | `F7-T01` | **HIGH** | **READY FOR AUTHORIZED EXECUTION** *(Not Implemented)* |
| **4. Immutable Snapshot Trigger Protection** | `trg_payroll_items_immutable_snapshot` exists in [0001_initial_mvp_schema.ts:210-250](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L210-L250) and tamper abort is verified in [databaseFoundation.test.ts:272-280](file:///d:/learning/RUVILO/tests/integration/database/databaseFoundation.test.ts#L272-L280). | In `v3`, `DROP TRIGGER IF EXISTS` & recreate trigger preserving all existing `WHEN` guards plus `OR NEW.standard_work_minutes_snapshot != OLD.standard_work_minutes_snapshot`, preserving whitelist (`paid_paise`, `status`, `reversed_at_utc`, `reversal_reason`, `updated_at_utc`). | `F7-T02` | **CRITICAL** | **READY FOR AUTHORIZED EXECUTION** *(Verification Required in `F7-T02`/`F7-T13`)* |
| **5. `W2-F4` Attendance Formula Alignment** | [attendancePolicy.ts:249-302](file:///d:/learning/RUVILO/src/features/attendance/domain/attendancePolicy.ts#L249-L302) (`computeControlledPayrollDeltaPaise`) & [AttendanceRepository.ts:277-307](file:///d:/learning/RUVILO/src/features/attendance/repositories/AttendanceRepository.ts#L277-L307) built on `v2` do not handle `W3-Q5` `HOURLY` base deltas or `MONTHLY`/`FIXED`/`DAILY` `MULTIPLIER` OT deltas. | Extend `FinalizedPayrollSnapshotForDelta`, `findCoveringFinalizedSnapshot`, and `computeControlledPayrollDeltaPaise` to read `standard_work_minutes_snapshot` and apply exact `W3-Q5` formulas identically to `PayrollCalculator`. | `F7-T02`, Owner approval to modify `W2-F4` policy (`AGENTS.md` §2.2/2.4) | **HIGH** | **PREREQUISITE UPDATE SCOPED (`F7-T04`)** |
| **6. `W2-F5` Salary Structure Alignment** | [SalaryStructureRepository.ts:195-216,604-624](file:///d:/learning/RUVILO/src/features/salary/repositories/SalaryStructureRepository.ts#L195-L216), `SalaryTemplateRepository`, `SCR-12`, and `SalaryTemplateForm` operational (`OWNER_APPROVED`). | Expose & validate `standard_work_minutes_per_day` (default `480`) in `salaryPolicy.ts`, `salaryTemplatePolicy.ts`, repositories, `SCR-12`, and `SalaryTemplateForm` while keeping backdating lock aligned. | `F7-T02` | **MEDIUM** | **PREREQUISITE UPDATE SCOPED (`F7-T03`)** |
| **7. `W3-F6` Salary Advance Integration** | [AdvanceRepository.ts:837-1045](file:///d:/learning/RUVILO/src/features/advances/repositories/AdvanceRepository.ts#L837-L1045) & [advancePolicy.ts:431-526](file:///d:/learning/RUVILO/src/features/advances/domain/advancePolicy.ts#L431-L526) (`listOpenAdvancesForEmployeeInConn`, `allocateAdvanceDeductionsFifo`, `applyPayrollDeductionInConn`, `reversePayrollDeductionInConn`) verified & `OWNER_APPROVED` (`2026-12-04`). | Consume directly inside `FinalizePayroll` & `ReversePayroll` transactions without duplicating `payment_records` (`FIN-REC-001`). | None (`OWNER_APPROVED`) | **LOW** | **READY** |
| **8. Closed-Period Accounting Rules (`OD-007`, `FIN-REC-001`)** | `ClosedPeriodRepository`, [ExpenseRepository.ts:626-630](file:///d:/learning/RUVILO/src/features/expenses/repositories/ExpenseRepository.ts#L626-L630) (`salary_payment_id` guard), [CashRepository.ts:609-645](file:///d:/learning/RUVILO/src/features/cash/repositories/CashRepository.ts#L609-L645) (`Payable Salaries` & `paidSalaryExpensePaise`), and `BusinessRepository` `SALARY_PAYMENTS` category verified. | Enforce `W3-Q9` & `W3-F7-Q3` Option A inside `PayrollRepository` (`PaySalary` & paid-payout `REVERSED` checks) and write `1:1` `SALARY_PAYMENTS` expenses + `payment_records` `OUTFLOW`. | None (`OWNER_APPROVED`) | **LOW** | **READY** |
| **9. Encrypted Drive Backup & Restore Compatibility** | `BackupCoordinator`, `RestoreCoordinator`, [ChunkedArchiveFormat.ts:284-286](file:///d:/learning/RUVILO/src/infrastructure/crypto/ChunkedArchiveFormat.ts#L284-L286) enforce `LATEST_SCHEMA_VERSION` + `OD-008` safety backup; `SecurityAndSettingsUseCases` clears Wave 3 tables in FK order. | Bump `LATEST_SCHEMA_VERSION` automatically via `APP_MIGRATIONS` v3; add SQLite `v2 -> v3` restore upgrade verification test in `F7-T13`. Note: `STEP-7.7` physical 2-device Drive transfer remains `DEFERRED`. | `F7-T02` | **MEDIUM** | **ENGINE READY** *(`v3` restore test unverified until `F7-T13`)* |

---

## 7. Security Readiness (`FLAG_SECURE` Assessment)

| Assessment Criterion | Current Evidence | Required Work | Dependencies | Risk | Readiness Status |
|---|---|---|---|---|---|
| **10. Native Android `FLAG_SECURE` Implementation Approach** | [ApplicationSettingsRepository.ts:9,20](file:///d:/learning/RUVILO/src/features/settings/repositories/ApplicationSettingsRepository.ts#L9) & [SettingsHubScreen.tsx:191](file:///d:/learning/RUVILO/src/features/settings/screens/SettingsHubScreen.tsx#L191) store/toggle `flagSecureEnabled` (default `true`), **with zero native enforcement currently in `src/`, `package.json`, or `android/`**. Existing native Expo config plugin pattern proven in [plugins/withSqlCipherOpenSsl.js](file:///d:/learning/RUVILO/plugins/withSqlCipherOpenSsl.js). | Implement lightweight Android native `FlagSecureModule` via idempotent Expo config plugin (Kotlin bridge toggling `WindowManager.LayoutParams.FLAG_SECURE` on main activity window) wired to `SCR-16` (`SalarySlipScreen`) & `SCR-03` (`AppLockScreen`) respecting `flagSecureEnabled`, surviving `npx expo prebuild --platform android --clean`. Document `flagSecureEnabled = false` QA toggle workflow for `adb screencap` evidence after testing block behavior. | `W3-F7-Q4` Option A, Start Authorization | **MEDIUM** | **APPROACH READY** *(Not Implemented; Unverified until `F7-T14`)* |
| **Tenant & Business Locks (`ADR-007`, `OD-001`)** | `SessionGuard`, composite `(business_id, owner_id)` FKs, `OD-001` archive guards proven across W1–W3-F6. | Apply identically to `PayrollUseCases` and `PayrollRepository`. | None | **LOW** | **READY** |

---

## 8. Testing, Performance & Physical-Device QA Readiness

| Assessment Criterion | Current Evidence | Required Work | Dependencies | Risk | Readiness Status |
|---|---|---|---|---|---|
| **11. SQLCipher Performance (`100` Employees, `NFR-PERF-002` `<= 1.5s`)** | Benchmark target `<= 1.5s` approved ([owner-approval-register.md:43](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md#L43)); `200`-staff attendance tx passed in `W2-F4`. **100-employee SQLCipher payroll runtime is UNVERIFIED.** | Design `PayrollRepository` draft generation using `<= 5` bulk indexed queries (not per-employee loops) and execute seeded `100`-staff latency test in `F7-T13` + device check in `F7-T14`. | `F7-T06` | **MEDIUM** | **UNVERIFIED BENCHMARK** *(Design Mitigation Defined)* |
| **12. Unit, Integration, Regression & Device QA Strategy** | Baseline `24/24` Jest suites (`102/102` tests), ESLint architecture guards, `ANDROID_HOME=R:\` `arm64-v8a` Release APK workflow, and OPPO A16 `CPH2269` pipeline proven in W3-F6 (`45,418,685` B APK, `19` screenshots). | Author `payrollPolicy.test.ts` (`F7-T12`) + `payrollManagement.test.ts` (`F7-T13`); extend `W2-F4`, `W2-F5`, `W2-F5-EXT`, `databaseFoundation.test.ts`, and `streamingAndCrashRecovery.test.ts`; run clean prebuild + Release APK + **both `Dark Ledger` and `Daylight Light`** OPPO A16 QA (`F7-T14`). | `F7-T09`–`F7-T13` | **MEDIUM** | **STRATEGY READY** |

---

## 9. Risk Register Summary

1. **Trigger & `v3` Migration Integrity (`CRITICAL`):** Recreating `trg_payroll_items_immutable_snapshot` in `v3` must omit zero snapshot/calculated columns.
2. **Cross-Feature Delta Parity (`HIGH`):** `W2-F4` `computeControlledPayrollDeltaPaise` must match `PayrollCalculator` across `W3-Q5` + `W3-Q6`.
3. **Closed-Period Reversal Cascade (`HIGH`):** Reversing `PARTIALLY_PAID` / `FINALIZED` payrolls must enforce `W3-F7-Q3` Option A across `salary_payments`, `expense_transactions`, `payment_records`, `advance_repayments`, and `payroll_items` atomically.
4. **Native Android `FLAG_SECURE` & Prebuild (`MEDIUM`):** Plugin must survive `expo prebuild --clean` and pass real OPPO A16 block/unblock verification.
5. **`NFR-PERF-002` Latency (`100` Employees <= `1.5s`) (`MEDIUM`):** Requires bulk SQLite reads instead of per-employee queries; remains unverified until `F7-T13`.
6. **Backward `.rvbak` Version Compatibility (`MEDIUM`):** `v3` backups cannot restore onto older `v2` binaries (`ChunkedArchiveFormat.ts:284-286`); `v2 -> v3` upgrade path must be tested.

---

## 10. `F7-T01` to `F7-T16` Execution Dependency Plan (Review Findings Included)

*(All tasks strictly remain **`PROPOSED — NOT AUTHORIZED`**.)*

### 10.1 Task Review Findings (Adjustments Applied to Execution Sequencing Without Changing Statuses)
1. **Unblock `F7-T07` Native `FLAG_SECURE` From `F7-T06`:** Native `FLAG_SECURE` Expo config plugin + Kotlin hook (`F7-T07`) only depends on `F7-T01` (already resolved `W3-F7-Q4` Option A) and `ApplicationSettingsRepository`, not `PayrollRepository` (`F7-T06`). Running native `FLAG_SECURE` wiring in parallel with backend `v3`/`PayrollCalculator` avoids blocking clean Android prebuild readiness.
2. **Explicit Container & Navigation Wiring (`F7-T08` / `F7-T09`):** Ensure [container.ts](file:///d:/learning/RUVILO/src/app/container.ts), [types.ts](file:///d:/learning/RUVILO/src/navigation/types.ts), [RootNavigator.tsx](file:///d:/learning/RUVILO/src/navigation/RootNavigator.tsx), `WorkspaceShellScreen.tsx`, and `EmployeeProfileScreen.tsx` (`Payroll Slips` CTA) are covered explicitly across `F7-T08`–`F7-T11`.
3. **Explicit `v3` Regression Coverage (`F7-T02` / `F7-T13`):** Include [databaseFoundation.test.ts](file:///d:/learning/RUVILO/tests/integration/database/databaseFoundation.test.ts) and [streamingAndCrashRecovery.test.ts](file:///d:/learning/RUVILO/tests/integration/backup-restore/streamingAndCrashRecovery.test.ts) checks when advancing `LATEST_SCHEMA_VERSION` to `3`.

### 10.2 Critical-Path & Task Matrix (`F7-T01`–`F7-T16`)

**Critical Path:** `Start Authorization` → `F7-T01` → `F7-T02` → `F7-T04` → `F7-T05` → `F7-T06` → `F7-T09` → `F7-T10` → `F7-T11` → `F7-T13` → `F7-T14` → `F7-T15` → `F7-T16`

| Task ID | Task Summary | Execution Dependencies | Acceptance Criteria Summary | Required Test Evidence | Status |
|---|---|---|---|---|---|
| `F7-T01` | Requirements Clarification & Ratification (`W3-F7-Q1`–`Q4` Option A into design docs) | Start Authorization | All `4` Option A specs locked in `payroll-and-advance-design.md` & `open-decisions.md` | Governance doc consistency check | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T02` | Schema `v3` (`0003_standard_work_minutes.ts`) + Recreated Snapshot Trigger | `F7-T01` | `v2 -> v3` passes `PRAGMA foreign_key_check`; trigger aborts `standard_work_minutes_snapshot` tamper | `databaseFoundation.test.ts` + migration unit/integration checks | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T03` | `W2-F5` Salary & Template `standard_work_minutes_per_day` (`480`) | `F7-T02` | Structures & templates save/validate `1..1440` min across `SCR-12` & Template Form | Updated `salaryPolicy`, `salaryTemplatePolicy`, `salaryConfiguration`, `salaryTemplates` tests | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T04` | `W2-F4` `OD-002` `computeControlledPayrollDeltaPaise` Parity (`W3-Q5`) | `F7-T02` | Post-finalization deltas handle `HOURLY` base + `MONTHLY`/`FIXED`/`DAILY` `MULTIPLIER` OT | Updated `attendancePolicy.test.ts` & `attendanceManagement.test.ts` | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T05` | `PayrollCalculator` & `PayrollStateMachine` (`payrollPolicy.ts`) | `F7-T01`, `F7-T04` | Integer/`BigInt` `round_half_up` across 4 types, `W3-F7-Q1`/`Q2`, `W3-Q5`–`Q8` guards | Pure unit assertions (`F7-T12`) | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T06` | `PayrollRepository.ts` (`BEGIN IMMEDIATE` Batch Calc, Finalize, Pay & Reversals) | `F7-T02`, `F7-T05` | Atomic finalization (`OD-002` + `W3-F6`), `1:1` `SALARY_PAYMENTS` payout, `W3-F7-Q3` closed checks | Integration suite (`F7-T13`) incl. trigger tamper & fault rollback | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T07` | Security Guards (`PayrollUseCases`) & Native Android `FLAG_SECURE` Plugin | `F7-T01` *(native)*; `F7-T06` *(use cases)* | `SessionGuard` + `OD-001`; native `FLAG_SECURE` honors `flagSecureEnabled` on `SCR-16`/`SCR-03`, survives `prebuild --clean` | Cross-tenant isolation tests (`F7-T13`) + OPPO A16 screenshot-block test (`F7-T14`) | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T08` | Navigation, Container (`container.ts`) & `SCR-14`–`16` UI Specs | `F7-T01` | Routes registered in `types.ts`/`RootNavigator.tsx`; tenant-switch resets; `48 dp` Step 24 layout | `tsc --noEmit` & route parity audit | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T09` | `PayrollPeriodsScreen` (`SCR-14`) & `PayrollUseCases` | `F7-T06`, `F7-T07`, `F7-T08` | Manual period creation (`OD-006`), overlap check, discard `DRAFT`/`CALCULATED` (`W3-Q8`) | `tsc=0`, `eslint=0` + live period create/discard walkthrough | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T10` | `PayrollPeriodDetailScreen` (`SCR-15`) (`UNMARKED`, Finalize, Installment Pay, Reversal) | `F7-T09` | Draft overrides, `UNMARKED -> SCR-11` jump, confirmation gates, `OD-005` payout, `Money`/`Advances` sync | `tsc=0`, `eslint=0` + live `SCR-15` UI walkthrough | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T11` | `SalarySlipScreen` (`SCR-16`), `Share.share` & `SCR-10` Profile Links | `F7-T10` | Offline snapshot slip (`AC-PAYROLL-004`), revision note (`Q1`), proration note (`Q2`), `SCR-10` slip CTA | `tsc=0`, `eslint=0` + post-revision slip immutability UI check | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T12` | Unit Test Suite (`tests/unit/features/payrollPolicy.test.ts`) | `F7-T05` | 28/29/30/31-day proration, `Q1`/`Q2`, `W3-Q5`–`Q9`, FIFO + negative net guards (`0` skipped) | Jest full unit pass log | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T13` | SQLite Integration & Perf Suite (`tests/integration/features/payrollManagement.test.ts`) | `F7-T06`, `F7-T07` | `AC-PAYROLL-001`–`004`, `100`-staff `<= 1.5s`, `v2 -> v3` restore test, `W2` & `W3-F6` regressions | Full Jest pass log + measured `100`-employee timing | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T14` | `expo prebuild --clean`, Release `arm64-v8a` APK & OPPO A16 QA (`Dark Ledger` + `Daylight Light`) | `F7-T11`, `F7-T12`, `F7-T13` | `app-release.apk` builds; `FLAG_SECURE`, both themes, cold boot `v2 -> v3`, & restart persistence verified | APK path/size + `f7_*.png` screenshots | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T15` | Technical, Architecture & Governance Documentation (`CHANGELOG`, `TASKS`, Completion Report) | `F7-T14` | Docs & final review report synchronized without erasing historical records | `git diff --check` + cross-doc scan | **`PROPOSED — NOT AUTHORIZED`** |
| `F7-T16` | Final Project Owner Review & Approval Gate for `W3-F7` (Wave 3 Closure) | `F7-T15` | Explicit Owner sign-off (`OWNER_APPROVED`) | Approval record | **`PROPOSED — NOT AUTHORIZED`** |

---

## 11. Outstanding Blockers

1. **Mandatory Governance Blocker (`PRIMARY`):** Explicit Project Owner Implementation Start Authorization for **`W3-F7`** (`W3-F7 Start Authorization: PENDING`).
2. **Governance Scope Confirmations Included in Start Authorization:** Because `W3-F7` requires forward-only **`schema v3`**, native Android **`FLAG_SECURE`** config-plugin wiring (`W3-F7-Q4`), and coordinated updates inside **`W2-F4` (`attendancePolicy.ts` / `AttendanceRepository.ts`)** and **`W2-F5` (`SCR-12` / Templates)**, the Project Owner's start authorization must explicitly include those cross-module modifications (`AGENTS.md` §§2.2, 2.4).
3. *(Non-Blocking Deferred Items Preserved Outside `W3-F7`: `6` Wave 2 deferred QA items, `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED`, `STEP-7.7: DEFERRED`, `WAVE-4: NOT_STARTED / NOT_AUTHORIZED`.)*

---

## 12. Final Readiness Verdict

- **Technical Readiness Verdict:** **`READY FOR EXPLICIT OWNER IMPLEMENTATION START AUTHORIZATION`**
- **Official Governance Status:** **`W3-F7 = NOT_STARTED / NOT_AUTHORIZED`**
- **Schema State:** **`Schema v2 ACTIVE`** (`Schema v3 = PLANNED — NOT IMPLEMENTED`)

---

## 13. Project Owner Authorization Recording Section

**`W3-F7 Start Authorization: OWNER_AUTHORIZED`** (`2026-12-04`)

| Field | Value |
|---|---|
| **Owner Decision** | **`OWNER_AUTHORIZED`** (`Approve Start`) |
| **Authorization Date** | `2026-12-04` |
| **Approved Scope** | `W3-F7` (`F7-T01`–`F7-T15`) including forward-only `schema v3` (`0003_standard_work_minutes.ts` + recreated `trg_payroll_items_immutable_snapshot`), coordinated `W2-F4` & `W2-F5`/`W2-F5-EXT` updates, `SCR-10` payroll links, native Android `FLAG_SECURE` (`SCR-16`, `SCR-03`), unit/integration/perf (`100`-staff `<= 1.5s`) & regression tests, Release APK, OPPO A16 QA (`Dark Ledger` & `Daylight Light`), and documentation updates. *(Excludes `F7-T16` final `OWNER_APPROVED` gate & `WAVE-4`.)* |
| **Constraints** | Preserve `W3-Q1`–`W3-Q10 = Option A`, `W3-F7-Q1`–`W3-F7-Q4 = Option A`, `WAVE-3 = IN_PROGRESS`, `W3-F6 = OWNER_APPROVED`, `WAVE-4 = NOT_STARTED / NOT_AUTHORIZED`, `6` deferred Wave 2 QA items, `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED`, `STEP-7.7: DEFERRED`. Do not commit or push without separate instruction. |
| **Owner Notes** | Explicit Project Owner start authorization issued on `2026-12-04` (`F7-T07` native Android `FLAG_SECURE` may proceed in parallel once prerequisites pass). |
