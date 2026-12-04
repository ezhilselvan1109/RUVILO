# RUVILO — Wave 3 Dependency Matrix (`W3-F6` & `W3-F7`)

- **Document Type:** Cross-Module & Infrastructure Dependency Matrix (Planning Only)
- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev` (Final review baseline: `e6662111566e5990f1778370b6944534480b7383`; implementation commit: `d764ed9d5532a019ef209c013f9f6c50a603edd1`; prior start-auth baseline: `3392054fed3a4e23897d707c19c62d24ace2e5cc`)
- **Governance Status:** `WAVE-2 = COMPLETED / OWNER_APPROVED (2026-12-04)` *(all 6 deferred QA items explicitly preserved as open)* · `W3-Q1`–`W3-Q10` & `W3-F7-Q1`–`W3-F7-Q4 = OWNER_APPROVED — Option A (2026-12-04)` · `W3-F6 = OWNER_APPROVED (2026-12-04)` · `W3-F7 = OWNER_APPROVED (2026-12-04; F7-T01–F7-T16 COMPLETED)` · **`WAVE-3 = COMPLETED / OWNER_APPROVED (2026-12-04)`** · **`WAVE-4 = IN_PROGRESS` *(commenced `2026-12-04`)*** · `Schema v3 = ACTIVE / IMPLEMENTED (0003_standard_work_minutes.ts)`

---

## 1. End-to-End Dependency Topology

```text
Wave 1 (OWNER_APPROVED)
  ├── Owners / Businesses / Default Categories (incl. protected SALARY_PAYMENTS)
  ├── SQLCipher + TransactionManager + MigrationRunner (schema v2)
  └── SessionGuard / TenantScope / QuickCryptoProvider / Step 24 UI Library
        │
        ▼
Wave 2 (All 7 Governance Items OWNER_APPROVED; WAVE-2 = COMPLETED / OWNER_APPROVED 2026-12-04)
  ├── W2-F3 Employees ───────────────────────────────────────┐
  ├── W2-F4 Attendance (OD-002 adjustments, OD-012 paid/unpaid) ──┐
  ├── W2-F5 / W2-F5-EXT Salary Config & Templates (OD-003/011) ───┤
  ├── W2-F9 Expenses & Month Closing (SALARY_PAYMENTS, closed_periods) ──┐
  └── W2-F10 Cash Mgmt (payment_records, FIN-REC-001 Payable Salaries) ──┤
                                                                         ▼
Wave 3 (COMPLETED / OWNER_APPROVED 2026-12-04 — W3-F6 & W3-F7 OWNER_APPROVED)
  ├── W3-F6 Salary Advances (depends on: W1, W2-F3, W2-F9 OD-007 closed_periods, W2-F10)
  │     │
  │     ▼ (Sequential FR-ADVANCE-003 dependency)
  └── W3-F7 Payroll & Installments (depends on: W1, W2-F3, W2-F4, W2-F5, W2-F9, W2-F10, W3-F6)
        │
        ▼
Wave 4 (IN_PROGRESS — Commenced 2026-12-04)
  ├── W4-F2  Full Dashboard Metrics (consumes Open Advances + Payable Salaries + Payroll Feed)
  ├── W4-F11 Business & Owner Consolidated Reports (consumes Advances, Payroll, Expense, Cash)
  └── W4-F12 Google Drive Backup & Restore UI (snapshots all tables automatically)
```

---

## 2. Feature-Level Dependency Matrix

| Target Feature | Upstream Dependency | Dependency Type | Upstream Status | Integration Contract / Schema / Code Anchor | Blocks Wave 3? |
|---|---|---|---|---|---|
| **`W3-F6` Salary Advances** | `WAVE-1` (Owner/Business, DB, Crypto, UI) | Hard Technical | `OWNER_APPROVED` | [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L317-L357), [TransactionManager.ts](file:///d:/learning/RUVILO/src/database/TransactionManager.ts), [SessionGuard.ts](file:///d:/learning/RUVILO/src/core/session/SessionGuard.ts) | **No** |
| **`W3-F6` Salary Advances** | `W2-F3` (Employee Management) | Hard Functional / FK | `OWNER_APPROVED` | `employees(id, business_id)` composite FK; [EmployeeRepository.ts](file:///d:/learning/RUVILO/src/features/employees/repositories/EmployeeRepository.ts#L432-L441) open-advance summary query | **No** *(Employee profile already reads `salary_advances`)* |
| **`W3-F6` Salary Advances** | `W2-F10` (Cash Management / `payment_records`) | Hard Financial (`ADR-009`) | `OWNER_APPROVED` | `payment_records` (`SALARY_ADVANCE` `OUTFLOW`, `ADVANCE_REPAYMENT` `INFLOW`); [CashRepository.ts](file:///d:/learning/RUVILO/src/features/cash/repositories/CashRepository.ts#L571-L645) already aggregates advance cash flows separately | **No** |
| **`W3-F6` Salary Advances** | `W2-F9` (`closed_periods` / `OD-007`) | Hard Policy (`W3-Q1` Opt. A) | `OWNER_APPROVED` | [ClosedPeriodRepository.ts](file:///d:/learning/RUVILO/src/features/expenses/repositories/ClosedPeriodRepository.ts) enforces closed-month block on new advances & manual repayments (`SCR-21` reopen) | **No** *(Repository ready)* |
| **`W3-F6` Salary Advances** | Formal `WAVE-2` Closure Sign-Off | Governance Gate | `COMPLETED / OWNER_APPROVED (2026-12-04)` | [wave-2-closure-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-closure-assessment.md), [wave-3-feature-6-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-completion-report.md), [wave-3-feature-6-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-final-review-report.md), [wave-3-feature-6-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-approval-record.md) (`F6-T01`–`F6-T12 COMPLETED`) | **No (`OWNER_APPROVED` `2026-12-04`)** |
| **`W3-F7` Payroll & Installments** | **`W3-F6` (Salary Advances)** | **Hard Intra-Wave Dependency** | **`OWNER_APPROVED` (`2026-12-04`)** | `FR-ADVANCE-003` (`advance_repayments` `PAYROLL_DEDUCTION`, `uq_adv_rep_payroll_applied`, `salary_advances.outstanding_paise`); [wave-3-feature-7-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-completion-report.md), [wave-3-feature-7-owner-final-review.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-owner-final-review.md), [wave-3-feature-7-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-approval-record.md) | **No (`OWNER_APPROVED` `2026-12-04`; `F7-T01`–`F7-T16 COMPLETED`)** |
| **`W3-F7` Payroll & Installments** | `W2-F3` (Employees) | Hard Functional / FK | `OWNER_APPROVED` | `employees` identity snapshot, joining/exit dates, `EmployeeRepository.getEmployeeDetail` finalized slip counters ([line 442](file:///d:/learning/RUVILO/src/features/employees/repositories/EmployeeRepository.ts#L442-L450)) | **No** |
| **`W3-F7` Payroll & Installments** | `W2-F4` (Attendance & `OD-002` Adjustments) | Hard Functional / Bidirectional | `OWNER_APPROVED` | `attendance` (`is_paid`, `overtime_minutes`), `'PENDING'` `payroll_adjustments` -> `'APPLIED'`; [AttendanceRepository.ts](file:///d:/learning/RUVILO/src/features/attendance/repositories/AttendanceRepository.ts#L277-L307) reads finalized `payroll_periods` + `payroll_items` | **No** |
| **`W3-F7` Payroll & Installments** | `W2-F5` & `W2-F5-EXT` (Salary Config & Templates) | Hard Functional / Bidirectional | `OWNER_APPROVED` | `salary_structure_history` (`getSalaryEffectiveOnDate`), `OD-003`/`OD-011` snapshot fields; [SalaryStructureRepository.ts](file:///d:/learning/RUVILO/src/features/salary/repositories/SalaryStructureRepository.ts#L195-L207) checks finalized `payroll_items` to block backdated salary revisions | **No** |
| **`W3-F7` Payroll & Installments** | `W2-F9` (`SALARY_PAYMENTS` Expense & `closed_periods`) | Hard Financial / FK | `OWNER_APPROVED` | `salary_payments` -> `1:1` `expense_transactions` (`system_code = 'SALARY_PAYMENTS'`, `uq_exp_salary_payment_active`), read-only protection ([ExpenseRepository.ts](file:///d:/learning/RUVILO/src/features/expenses/repositories/ExpenseRepository.ts)), `OD-007` payment lock (`W3-Q9` Option A) | **No** |
| **`W3-F7` Payroll & Installments** | `W2-F10` (`payment_records` & `FIN-REC-001`) | Hard Financial | `OWNER_APPROVED` | `OUTFLOW` channel posting via linked salary expense; `CashRepository` & `IncomeRepository.getFinRecSummary` read `payroll_items` (`Payable Salaries`) automatically ([CashRepository.ts](file:///d:/learning/RUVILO/src/features/cash/repositories/CashRepository.ts#L609-L620)) | **No** |
| **`W3-F7` Payroll & Installments** | Owner Decision **`W3-Q5`** (`HOURLY` & `MULTIPLIER` OT) | **Governance & Formula Gate** | **`OWNER_APPROVED — OPTION A` (`2026-12-04`)** | `W3-Q5`–`W3-Q10` & `W3-F7-Q1`–`Q4` Option A approved; forward-only `schema v3` **IMPLEMENTED** ([0003_standard_work_minutes.ts](file:///d:/learning/RUVILO/src/database/migrations/0003_standard_work_minutes.ts)) | **No (`W3-Q5` Implemented; `W3-F7 = OWNER_APPROVED` `2026-12-04`)** |

---

## 3. Existing Wave 2 Code Hooks Already Reading Wave 3 Tables

Verified directly in `src/` that Wave 2 modules already query Wave 3 SQLite tables (`0001_initial_mvp_schema.ts`) and will activate seamlessly once Wave 3 writes real rows:

| File & Symbol | Wave 3 Table(s) Queried | Contract Expected From Wave 3 |
|---|---|---|
| [EmployeeRepository.ts](file:///d:/learning/RUVILO/src/features/employees/repositories/EmployeeRepository.ts#L225-L237) (`joining_date` guard) & [#L432-L460](file:///d:/learning/RUVILO/src/features/employees/repositories/EmployeeRepository.ts#L432-L460) | `salary_advances`, `payroll_items`, `payroll_periods` | Open advances use `status IN ('CREATED', 'PARTIALLY_REPAID') AND outstanding_paise > 0`; finalized periods use `pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')`. |
| [AttendanceRepository.ts](file:///d:/learning/RUVILO/src/features/attendance/repositories/AttendanceRepository.ts#L277-L307) (`findCoveringFinalizedSnapshot`) | `payroll_items`, `payroll_periods`, `payroll_adjustments` | Both `pp.status` and `pi.status` must match `'FINALIZED' \| 'PARTIALLY_PAID' \| 'FULLY_PAID'`; `payroll_adjustments` expects `'PENDING'` -> `'APPLIED'` when consumed. |
| [SalaryStructureRepository.ts](file:///d:/learning/RUVILO/src/features/salary/repositories/SalaryStructureRepository.ts#L195-L207) & [SalaryTemplateRepository.ts](file:///d:/learning/RUVILO/src/features/salary/repositories/SalaryTemplateRepository.ts#L247-L258) | `payroll_items`, `payroll_periods` | Backdating check reads `MAX(pp.period_end_date)` for finalized payroll items (`FINALIZED`, `PARTIALLY_PAID`, `FULLY_PAID`). |
| [ExpenseRepository.ts](file:///d:/learning/RUVILO/src/features/expenses/repositories/ExpenseRepository.ts) | `expense_transactions.salary_payment_id`, `salary_payments` | Salary payout must write `1:1` `expense_transactions` with `category_id` resolved by `system_code = 'SALARY_PAYMENTS'` and non-null `salary_payment_id` matching `salary_payments.id`. |
| [CashRepository.ts](file:///d:/learning/RUVILO/src/features/cash/repositories/CashRepository.ts#L571-L645) & [IncomeRepository.ts](file:///d:/learning/RUVILO/src/features/income/repositories/IncomeRepository.ts#L909-L925) | `payment_records`, `payroll_items`, `payroll_periods` | Advances post `SALARY_ADVANCE`/`ADVANCE_REPAYMENT` to `payment_records`; salary payouts post via `EXPENSE` (`payment_records`); `Payable Salaries` sums `MAX(pi.net_payable_paise - pi.paid_paise, 0)` where period & item status are `'FINALIZED' \| 'PARTIALLY_PAID'`. |
| [BusinessRepository.ts](file:///d:/learning/RUVILO/src/database/repositories/BusinessRepository.ts#L119-L129) (`HISTORICAL_CHILD_TABLES`) | `employees`, `payroll_periods`, `expense_transactions`, `payment_records` | Already blocks empty-business hard deletion (`OD-001`) if any `payroll_periods`, `employees`, or `payment_records` exist. |
| [SecurityAndSettingsUseCases.ts](file:///d:/learning/RUVILO/src/features/settings/use-cases/SecurityAndSettingsUseCases.ts#L326-L355) | `advance_repayments`, `salary_advances`, `salary_payments`, `payroll_adjustments`, `payroll_items`, `payroll_periods` | Danger Zone reset already deletes all 6 Wave 3 tables in topological FK order cleanly. |

---

## 4. Schema Migration, Package & Non-Blocking Deferred Dependencies

1. **Database Schema (`PRAGMA user_version = 3`, **`Schema v3 ACTIVE / IMPLEMENTED`**):** All `6` primary Wave 3 tables (`salary_advances`, `advance_repayments`, `payroll_periods`, `payroll_items`, `payroll_adjustments`, `salary_payments`) plus `trg_payroll_items_immutable_snapshot`, `uq_adv_rep_payroll_applied`, and `uq_exp_salary_payment_active` exist in [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts). Under finalized Option A for **`W3-Q2`** and **`W3-Q8`**, **no schema migration was required** for `W3-F6` (`schema v2`). Under **`W3-Q5` (`OWNER_APPROVED — OPTION A`, `2026-12-04`)**, forward-only **`schema v3`** ([0003_standard_work_minutes.ts](file:///d:/learning/RUVILO/src/database/migrations/0003_standard_work_minutes.ts) — `standard_work_minutes_per_day` default `480` across `salary_structures`, `salary_structure_history`, `salary_templates`, `payroll_items.standard_work_minutes_snapshot`, + recreated `trg_payroll_items_immutable_snapshot`) is implemented and **`OWNER_APPROVED`** under `W3-F7` (`2026-12-04`).
2. **NPM Dependencies ([package.json](file:///d:/learning/RUVILO/package.json)):** Core Wave 3 functionality requires **zero new native dependencies** under **`OWNER_APPROVED W3-Q10` Option A** (offline React Native `Share.share` text summary; `expo-print` / `expo-sharing` deferred to Wave 4 evaluation).
3. **Non-Blocking Deferred Trackers (Do NOT block Wave 3):** `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED` (Wave 1 Phase 6 QA), timed foreground relock sweep (Phase 6 QA), and `STEP-7.7` 2-device restore (`DEFERRED` until Device B is available for Wave 4 Backup & Restore QA).
