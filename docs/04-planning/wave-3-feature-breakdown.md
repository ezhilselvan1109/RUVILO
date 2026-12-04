# RUVILO — Wave 3 Official Feature Breakdown (`W3-F6` & `W3-F7`)

- **Document Type:** Wave 3 Planning & Requirements Breakdown (`W3-F6` `OWNER_APPROVED` `2026-12-04`; `W3-F7` **`OWNER_APPROVED` (`F7-T01`–`F7-T16 COMPLETED`, `2026-12-04`)**)
- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev` (Final review baseline: `e6662111566e5990f1778370b6944534480b7383`; implementation commit: `d764ed9d5532a019ef209c013f9f6c50a603edd1`; prior start-auth baseline: `3392054fed3a4e23897d707c19c62d24ace2e5cc`)
- **Governance Status:** **`WAVE-2 = COMPLETED / OWNER_APPROVED (2026-12-04)`** *(all 6 deferred QA items preserved open)* · **`W3-Q1`–`W3-Q10` & `W3-F7-Q1`–`W3-F7-Q4 = OWNER_APPROVED — Option A (2026-12-04)`** · **`W3-F6 = OWNER_APPROVED (2026-12-04)`** · **`W3-F7 = OWNER_APPROVED (2026-12-04; F7-T01–F7-T16 COMPLETED)`** · **`WAVE-3 = COMPLETED / OWNER_APPROVED (2026-12-04)`** ([wave-3-closure-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-closure-assessment.md)) · **`WAVE-4 = IN_PROGRESS`** *(commenced `2026-12-04`)* · **`Schema v3`: `ACTIVE / IMPLEMENTED`** (`0003_standard_work_minutes.ts`)
- **Authoritative Sources:** [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md), [product-modules.md](file:///d:/learning/RUVILO/docs/00-project-overview/product-modules.md), [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md), [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md), [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md), [payroll-and-advance-design.md](file:///d:/learning/RUVILO/docs/02-architecture/payroll-and-advance-design.md), [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md), [database-design.md](file:///d:/learning/RUVILO/docs/02-architecture/database-design.md), [screen-inventory.md](file:///d:/learning/RUVILO/docs/03-ui-ux/screen-inventory.md), [navigation-architecture.md](file:///d:/learning/RUVILO/docs/03-ui-ux/navigation-architecture.md), [wireframes.md](file:///d:/learning/RUVILO/docs/03-ui-ux/wireframes.md), [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts)

---

## 1. Official Wave 3 Scope (`2` Modules)

Per [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md) §1, Wave 3 (**Compensation & Financial Closing**) consists strictly of:

1. **`W3-F6` — Feature 6: Salary Advance** (`src/features/advances/`)
2. **`W3-F7` — Feature 7: Payroll & Installment Payments** (`src/features/payroll/`)

*(Wave 4 — Feature 2 Full Dashboard Metrics, Feature 11 Business & Consolidated Reports, Feature 12 Google Drive Backup & Restore — remains outside Wave 3 and `NOT_STARTED` / `NOT_AUTHORIZED`.)*

---

## 2. Feature 6 (`W3-F6`): Salary Advance (`src/features/advances/`)

### 2.1 Feature ID & Name
- **ID:** `W3-F6` (Product Module 2.7 / Implementation Feature 6)
- **Name:** Salary Advance (`src/features/advances/`)

### 2.2 Business Purpose
Issue cash or digital (`Cash`, `UPI`, `Bank`, `Card`) salary advances to employees prior to payday, track multiple concurrent open advances per employee (`OD-004`), support partial or full manual repayments and payroll-linked advance deductions without double deduction, preserve an immutable repayment audit trail (`outstanding_paise === advance_amount_paise - SUM(APPLIED repayments)`), and reflect cash/channel flows in `payment_records` **without polluting Business P&L expenses or Cash-Basis Net Profit** (`FIN-REC-001`).

### 2.3 Functional Requirements
- **`FR-ADVANCE-001` — Issue Salary Advance (`P0`):** Record `advance_amount_paise > 0`, `issue_date`, `payment_method` (`CASH | UPI | BANK | CARD`), optional notes under `active_business_id`; allow multiple concurrent open advances (`OD-004` Option A); atomically insert `salary_advances` (`status = 'CREATED'`, `outstanding_paise = advance_amount_paise`) + `payment_records` (`source_type = 'SALARY_ADVANCE'`, `OUTFLOW`); never insert an `expense_transactions` row.
- **`FR-ADVANCE-002` — Record Partial or Full Manual Advance Repayment (`P0`):** Validate `0 < amount_paise <= outstanding_paise`; atomically insert `advance_repayments` (`repayment_source = 'MANUAL'`, `status = 'APPLIED'`), increment `repaid_amount_paise`, decrement `outstanding_paise`, update status (`PARTIALLY_REPAID` or `FULLY_REPAID`), and insert `payment_records` (`source_type = 'ADVANCE_REPAYMENT'`, `INFLOW`). Reject over-repayments (`> outstanding_paise`).
- **`FR-ADVANCE-003` — Apply Advance Deduction in Payroll Without Duplication (`P0`):** Exposes open advances and atomic payroll-linked deduction primitive (`PAYROLL_DEDUCTION` linked cleanly to `(payroll_item_id, salary_advance_id)` enforced by DB unique index `uq_adv_rep_payroll_applied`), ensuring re-running or re-opening finalization never deducts the same advance twice (`W3-F7` consumes this during `FinalizePayroll`).
- **`FR-ADVANCE-004` — View Advance Balance & Repayment Ledger (`P0`):** Browse open and settled advances + chronological repayments (`MANUAL` & `PAYROLL_DEDUCTION`) per employee and per business, enforcing the balance invariant `outstanding_paise === advance_amount_paise - SUM(APPLIED repayments)`.

### 2.4 Acceptance Criteria
- **`AC-ADVANCE-001`:** Issuing `2,000` Cash advance increases Kiran's outstanding advance by `2,000` and decreases `Physical Cash Balance` by `2,000` (without affecting Operating Surplus / Cash-Basis Net Profit).
- **`AC-ADVANCE-002`:** Recording a `750` UPI manual repayment against `2,000` reduces `outstanding_balance` to `1,250`, increases UPI inflows by `750`, logs repayment history, and rejects a `1,500` (`> 1,250`) over-repayment attempt.
- **`AC-ADVANCE-003`:** Finalizing payroll with `1,250` advance deduction sets outstanding balance to `0` (`FULLY_REPAID`), writes exactly one `(payroll_id, advance_id)` repayment row, and blocks duplicate deduction on retry/reopen.

### 2.5 Screens & Navigation
- **`SCR-13` — `SalaryAdvanceLedgerScreen` (Tab 3: Team Stack):** Supports multiple concurrent advances, manual repayments, open/settled filters, `Advance − Repayments = Outstanding` balance summary, and cancellation/reversal controls ([screen-inventory.md](file:///d:/learning/RUVILO/docs/03-ui-ux/screen-inventory.md), [wireframes.md](file:///d:/learning/RUVILO/docs/03-ui-ux/wireframes.md)).
- **Entry Links & Navigation (`W3-Q4` `OWNER_APPROVED — Option A`):** Accepts optional `{ employeeId?: string }` supporting employee-scoped ledger access from `EmployeeProfileScreen` (`SCR-10`) **and** business-wide Advances Hub (employee selector + business total open advances KPI per `FR-ADVANCE-004`) from `DashboardScreen` (`SCR-07` `Issue Advance` quick action) and `EmployeeDirectoryScreen` (`SCR-09`).

### 2.6 Database Tables & Relationships (`0001_initial_mvp_schema.ts`, Schema `v2` Ready)
- **`salary_advances`:** `id`, `business_id`, `employee_id`, `issue_date`, `payment_method` (`CASH|UPI|BANK|CARD`), `advance_amount_paise (>0)`, `repaid_amount_paise (>=0)`, `outstanding_paise (>=0)`, `status` (`CREATED | PARTIALLY_REPAID | FULLY_REPAID | CANCELLED | REVERSED`), `notes`, timestamps; composite `FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `idx_adv_emp_status`.
- **`advance_repayments`:** `id`, `business_id`, `salary_advance_id`, `payroll_item_id (NULL)`, `repayment_source` (`MANUAL | PAYROLL_DEDUCTION`), `repayment_date`, `payment_method`, `amount_paise (>0)`, `status` (`APPLIED | REVERSED`), `reversed_at_utc`, `reversal_reason`, `reverses_id`, `notes`, `created_at_utc`; composite FKs `(salary_advance_id, business_id)` & `(payroll_item_id, business_id)`; partial unique index `uq_adv_rep_payroll_applied` on `(payroll_item_id, salary_advance_id) WHERE payroll_item_id IS NOT NULL AND status = 'APPLIED'`.
- **`payment_records`:** Dual-written inside `TransactionManager` (`source_type = 'SALARY_ADVANCE'` `OUTFLOW`; `source_type = 'ADVANCE_REPAYMENT'` `INFLOW` for manual repayments only — never for `PAYROLL_DEDUCTION`).
- **`closed_periods`:** Enforces `OD-007` closed-month protection on new advances & manual repayments per `OWNER_APPROVED W3-Q1` Option A.

### 2.7 Dependencies on Wave 1 & Wave 2
- **Wave 1 (`OWNER_APPROVED`):** `SessionGuard`, `TenantScope`, `TransactionManager`, `QuickCryptoProvider`, `MoneyPaise`, `BusinessDate`, `businesses` (`OD-001` archive/read-only guard).
- **Wave 2 (`W2-F3` Employees — `OWNER_APPROVED`):** Employee existence, `ACTIVE`/`INACTIVE` lifecycle, composite FK `(employee_id, business_id)`; [EmployeeRepository.ts](file:///d:/learning/RUVILO/src/features/employees/repositories/EmployeeRepository.ts#L432-L441) & [EmployeeProfileScreen.tsx](file:///d:/learning/RUVILO/src/features/employees/screens/EmployeeProfileScreen.tsx#L310-L315) already aggregate `openAdvanceCount` and `openAdvanceTotalPaise` (`status IN ('CREATED', 'PARTIALLY_REPAID') AND outstanding_paise > 0`).
- **Wave 2 (`W2-F9` Closed Periods & `W2-F10` Cash Management — `OWNER_APPROVED`):** Shared `payment_records` channel ledger (`CashRepository` already separates `advanceCashOutflowsPaise` & `advanceRepaymentCashInflowsPaise` and excludes them from P&L).

### 2.8 Security & Tenant-Isolation Requirements
- `SessionGuard.requireTenantScope()` on every use case; SQL `JOIN` / `WHERE business_id = ?` + `businesses.owner_id = ?` checks + composite SQLite FKs (`ON DELETE RESTRICT`).
- Archived businesses (`OD-001`) strictly read-only.
- Integer `MoneyPaise` (`amount_paise > 0`) validation, parameterized `?` queries, `Logger` secret-free audit diagnostics (`SEC-002`).
- **Security, Closed Months & Edge Rules (`W3-Q1`–`W3-Q3` `OWNER_APPROVED — Option A`):**
  - **`W3-Q1` (`OD-007` Closed Months):** Block issuing new `salary_advances` or manual `advance_repayments` dated in a `CLOSED` month (`closed_periods`), requiring `SCR-21` reopen first; preserve audited reversals.
  - **`W3-Q2` (Cancellation / Schema `v2`):** Cancel (`CREATED -> CANCELLED`) allowed only when zero repayments exist (`repaid_amount_paise = 0`), reversing `payment_records` atomically (`PAYROLL_DEDUCTION` repayments cannot be cancelled outside `W3-F7` payroll reversal).
  - **`W3-Q3` (`INACTIVE` Staff & Negative Cash):** Block issuing new advances to `INACTIVE` staff (`FR-ADVANCE-001`), permit manual settlement of existing advances (`FR-EMPLOYEE-003`), and allow negative physical cash with a non-blocking warning (`W2-F10` Q5 parity).

### 2.9 Offline-First Requirements
- 100% offline SQLCipher persistence and balance calculation (`NFR-OFFLINE-001`), ACID `BEGIN IMMEDIATE` dual-write into `payment_records` (`NFR-DB-001`), single-record write latency `<= 300 ms` p95 target (`NFR-PERF-001`).

### 2.10 Testing & Android QA Requirements
- **Unit (`tests/unit/features/advancePolicy.test.ts`):** Balance invariant (`outstanding == advance - repaid`), multi-advance sum/FIFO ordering, over-repayment block, method/date/reason checks, `FIN-REC-001` non-P&L assertion.
- **Integration (`tests/integration/features/salaryAdvances.test.ts`):** `AC-ADVANCE-001`, `AC-ADVANCE-002`, atomic `BEGIN IMMEDIATE` rollback on fault, `OD-004` multiple open advances, `uq_adv_rep_payroll_applied` DB uniqueness guard, cross-owner/cross-business composite FK isolation, `OD-001` archived-business lock, `CashUseCases` & `IncomeUseCases` `FIN-REC-001` reconciliation parity.
- **Android QA:** `npm run typecheck`, `npm run lint`, `npm test`, `arm64-v8a` Release APK + OPPO A16 offline UI walkthrough (`Dark Ledger` & `Daylight Light`, `>= 48 dp` targets, keyboard-safe forms, hardware `Back`, cross-business isolation).

---

## 3. Feature 7 (`W3-F7`): Payroll & Installment Payments (`src/features/payroll/`)

### 3.1 Feature ID & Name
- **ID:** `W3-F7` (Product Module 2.8 / Implementation Feature 7)
- **Name:** Payroll & Installment Payments (`src/features/payroll/`)

### 3.2 Business Purpose
Manually generate period payroll previews (`OD-006`) using attendance (`OD-012`), effective salary history (`OD-003` Hybrid, `OD-011` Option C), pending post-finalization corrections (`OD-002` `payroll_adjustments`), and advance recoveries (`OD-004`, `FR-ADVANCE-003`); freeze finalized payrolls into tamper-protected SQLite snapshots (`ADR-008`, `ARCH-FIX-001` §B–C); record single or installment salary payouts (`OD-005`) linked 1:1 to `SALARY_PAYMENTS` `expense_transactions` & `payment_records` without double-counting (`FIN-REC-001`); and render snapshot-backed salary slips.

### 3.3 Functional Requirements
- **`FR-PAYROLL-001` — Generate / Preview Period Payroll Calculation (`P0`):** Manual owner trigger (`OD-006` Option A) for a chosen `(period_start_date, period_end_date)` and selected/active employees; resolves date-effective salary configuration, attendance breakdown (`Present`, `Absent`, `Half-Day`, `Paid/Unpaid Leave`, `Holiday`, `Overtime`, flagging unmarked days), pending `payroll_adjustments` (`OD-002`), and open advances (`OD-004`); computes `Basic Earnings`, `Allowances`, `Overtime Pay`, `Gross Salary`, `Unpaid Absence & Standard Deductions`, `Controlled/Manual Adjustments`, `Advance Deduction`, and `Net Payable`. Prevents overlapping duplicate payroll runs.
- **`FR-PAYROLL-002` — Finalize Payroll as Immutable Snapshot (`P0`):** Atomically transitions draft `payroll_items` & `payroll_periods` to `FINALIZED`, stamps `finalized_at_utc` (activating `trg_payroll_items_immutable_snapshot`), marks included `payroll_adjustments` as `APPLIED`, creates unique `advance_repayments` (`PAYROLL_DEDUCTION`, guarded by `uq_adv_rep_payroll_applied`), decrements `salary_advances.outstanding_paise`, and increases `Payable Salaries` without modifying Cash Balance or Cash-Basis Net Profit.
- **`FR-PAYROLL-003` — Record Salary Payment & Expense/Cash Integration (`P0`):** Records full or partial installment disbursements (`OD-005` Option A) up to remaining `net_payable_paise - paid_paise`; inside one `BEGIN IMMEDIATE` transaction inserts `salary_payments` (`amount_paise > 0`), inserts `1:1` `expense_transactions` (`SALARY_PAYMENTS`, `salary_payment_id` enforced by `uq_exp_salary_payment_active`), posts `OUTFLOW` to `payment_records` (`source_type = 'EXPENSE'`), increments `payroll_items.paid_paise`, and updates status (`PARTIALLY_PAID` / `FULLY_PAID`), decreasing `Payable Salaries` and increasing `Paid Salary Expenses` (`Cash-Basis Net Profit`).
- **`FR-PAYROLL-004` — Generate & View Salary Slips and Payroll History (`P0`):** Searchable historical periods/slips rendering 100% from frozen `payroll_items` snapshot columns and `salary_payments` installment history; optional printable/PDF export flagged as `P2` with graceful degradation.

### 3.4 Acceptance Criteria
- **`AC-PAYROLL-001`:** Accurate draft preview calculation across salary types, `OD-003` Hybrid proration, `OD-011` half-day/OT rules, `OD-012` paid/unpaid classifications, `OD-002` adjustments, and advance balance before finalization.
- **`AC-PAYROLL-002`:** Finalized payroll snapshot stays `100%` unchanged after later employee profile or salary configuration edits and blocks duplicate finalization.
- **`AC-PAYROLL-003`:** Paying finalized `13,750` via `Bank` (full or partial installments per `OD-005`) updates status cleanly, creates exactly one `Salary Payments` expense per payout installment without double-counting, and blocks over-payment (`> 13,750`).
- **`AC-PAYROLL-004`:** Viewing historical finalized Salary Slips displays exact snapshotted rates, attendance counts, deductions, advance recovery, and payout details offline.

### 3.5 Screens & Navigation
- **`SCR-14` — `PayrollPeriodsScreen` (Tab 3: Team Stack):** Lists past/draft payroll periods (`Draft`, `Calculated`, `Finalized`, `Partially Paid`, `Fully Paid`) and `+ Generate Payroll` workflow (`OD-006` manual trigger). Reachable from `SCR-09` Team Directory & `DashboardScreen` (`FR-DASH-002` optional shortcut).
- **`SCR-15` — `PayrollPeriodDetailScreen` (Tab 3: Team Stack):** Employee breakdown review, manual adjustment / advance allocation edits while `Calculated`, `Finalize Payroll` confirmation gate, `Pay Salary` installment modal (`SCR-15` -> `OD-005`), and `Payable Balance`.
- **`SCR-16` — `SalarySlipScreen` (Tab 3: Team Stack):** Read-only `Finalized Snapshot` salary slip breakdown + installment payout log; also reachable from `SCR-10` Employee Profile (`Payroll Slips` card / CTA).
- **Navigation Types ([types.ts](file:///d:/learning/RUVILO/src/navigation/types.ts), [RootNavigator.tsx](file:///d:/learning/RUVILO/src/navigation/RootNavigator.tsx)):** Must register routes for `SCR-13`..`SCR-16` with standard owner/business context reset on switch.

### 3.6 Database Tables & Relationships ([0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts) & [0003_standard_work_minutes.ts](file:///d:/learning/RUVILO/src/database/migrations/0003_standard_work_minutes.ts), **`Schema v3 ACTIVE / IMPLEMENTED`**)
- **`payroll_periods`:** `id`, `business_id`, `owner_id`, `period_label`, `period_start_date`, `period_end_date`, `status` (`DRAFT | CALCULATED | FINALIZED | PARTIALLY_PAID | FULLY_PAID | CANCELLED`), `finalized_at_utc`, timestamps; `FOREIGN KEY (business_id, owner_id)`; `UNIQUE (business_id, period_start_date, period_end_date)`. *(Per `W3-Q8` Option A: unfinalized `DRAFT`/`CALCULATED` discards delete cleanly on `schema v2` so period dates regenerate without collision; active periods forbid overlap.)*
- **`payroll_items`:** `id`, `business_id`, `payroll_period_id`, `employee_id`, all `*_snapshot*` columns (`ARCH-FIX-001` §B), attendance snapshot counts, earnings/deductions/adjustments/advance totals, `net_payable_paise`, `paid_paise`, `status` (`DRAFT..REVERSED`), reversal audit columns; protected by **`trg_payroll_items_immutable_snapshot`** (`BEFORE UPDATE` trigger aborting any snapshot mutation while permitting `paid_paise`, `status`, `reversed_at_utc`, `reversal_reason`, `updated_at_utc`).
- **`payroll_adjustments`:** Consumes `'PENDING'` deltas (`OD-002`) created by Attendance corrections (`W2-F4`) and binds `target_payroll_item_id`, setting `status = 'APPLIED'` upon finalization.
- **`salary_payments`:** Individual payout installments (`CASH | UPI | BANK | CARD`, `amount_paise > 0`, `status IN ('COMPLETED', 'REVERSED')`, reversal audit columns) linked `1:1` into `expense_transactions` (`salary_payment_id`) via `uq_exp_salary_payment_active`.
- **Read Dependencies:** `employees`, `attendance`, `salary_structure_history` / `salary_structures`, `salary_advances`, `advance_repayments`, `expense_categories` (`system_code = 'SALARY_PAYMENTS'`), `closed_periods`.

### 3.7 Dependencies on Wave 1 & Wave 2 (Plus Sequential Intra-Wave 3)
- **Sequential Wave 3 Dependency:** **`W3-F6` (`Salary Advance`)** must be completed and owner-approved before `W3-F7` implementation begins (`FR-ADVANCE-003` deduction & `advance_repayments` linkage).
- **Wave 2 Dependencies (`OWNER_APPROVED`):**
  - `W2-F3` Employees (roster, joining/exit dates, `EmployeeRepository.getEmployeeDetail` payroll counters).
  - `W2-F4` Attendance (`attendance` counts, `OD-012` `is_paid`, `payroll_adjustments` `PENDING` rows, `AttendanceRepository.findCoveringFinalizedSnapshot` & `computeControlledPayrollDeltaPaise`).
  - `W2-F5` / `W2-F5-EXT` Salary Structures (`SalaryStructureRepository.getSalaryEffectiveOnDate`, `OD-003`/`OD-011` params, finalized-payroll backdating lock).
  - `W2-F9` Expenses & Month Closing (`SALARY_PAYMENTS` category seeded by `BusinessRepository`, `expense_transactions.salary_payment_id` immutability guard `AC-EXPENSE-002`, `closed_periods` `OD-007`).
  - `W2-F10` Cash Management (`payment_records` `OUTFLOW`, `CashRepository` `Payable Salaries` & `FIN-REC-001` reconciliation).

### 3.8 Security & Tenant-Isolation Requirements
- Mandatory `SessionGuard.requireTenantScope()` and composite `(business_id, owner_id)` ownership verification.
- Parameterized SQL (`?`), `PRAGMA foreign_keys = ON`, SQLCipher encrypted persistence.
- Strict DB immutability enforcement (`trg_payroll_items_immutable_snapshot`) verified against direct SQL tamper attempts.
- Protect `expense_transactions` rows with `salary_payment_id IS NOT NULL` (`W2-F9` guard preserved); enforce `OD-001` read-only on archived businesses.
- Privacy safeguard ([security-architecture.md](file:///d:/learning/RUVILO/docs/02-architecture/security-architecture.md) §6, [screen-inventory.md](file:///d:/learning/RUVILO/docs/03-ui-ux/screen-inventory.md) `SCR-16`): honor `FLAG_SECURE` when screenshot privacy is enabled ([ApplicationSettingsRepository](file:///d:/learning/RUVILO/src/features/settings/repositories/ApplicationSettingsRepository.ts) / `App.tsx` / `SCR-16`).

### 3.9 Offline-First Requirements
- 100% offline calculation, finalization, installment payouts, and Salary Slip viewing on SQLCipher (`NFR-OFFLINE-001`).
- ACID rollback safety (`NFR-DB-001`) across multi-table finalization (`payroll_periods` + `payroll_items` + `payroll_adjustments` + `advance_repayments` + `salary_advances`) and multi-table salary payouts (`salary_payments` + `expense_transactions` + `payment_records` + `payroll_items`).
- Performance benchmark target (`NFR-PERF-002`): Monthly payroll calculation for `100` employees **`<= 1.5 s`**.

### 3.10 Testing & Android QA Requirements
- **Unit (`tests/unit/features/payrollPolicy.test.ts`):** Pure `PayrollCalculator` & `PayrollStateMachine` checks across `MONTHLY` (`28`/`29`/`30`/`31`-day calendar months, mid-month join/exit), `FIXED` (`NONE` vs opt-in `CALENDAR_DAYS`), `DAILY`, `HOURLY`, `half_day_ratio_bps`, all OT modes (`NONE`/`FIXED_HOURLY`/`MULTIPLIER`/`MANUAL`), `OD-012` paid/unpaid `Holiday` & `Leave`, `OD-002` adjustment summing, FIFO advance allocation + cap, `Net Payable >= 0`, state transitions, and integer half-up rounding.
- **Integration (`tests/integration/features/payrollManagement.test.ts`):** End-to-end `AC-PAYROLL-001`..`004` + `AC-ADVANCE-003` + `AC-EXPENSE-002` + `AC-CASH-002`:
  - `100`-employee payroll generation latency benchmark (`NFR-PERF-002` `<= 1.5 s`).
  - `trg_payroll_items_immutable_snapshot` SQLite tamper rejection test (`RAISE(ABORT, ...)`).
  - Subsequent `SalaryUseCases` revision (`15k -> 18k`) preserving finalized slip & `W2-F5` backdate lock integration.
  - Subsequent `AttendanceUseCases` post-finalization edit (`W2-F4`) generating `OD-002` `payroll_adjustments` (`PENDING`) applied cleanly in next cycle (`APPLIED`).
  - Duplicate advance deduction rejection (`uq_adv_rep_payroll_applied`) & atomic rollback on fault.
  - Installment payouts (`OD-005`), over-pay rejection, `1:1` `SALARY_PAYMENTS` expense creation + `ExpenseUseCases` manual mutation lock verification (`AC-EXPENSE-002`), and `FIN-REC-001` / `CashUseCases` reconciliation (`Payable Salaries` dropping as installments pay into `Cash-Basis Net Profit`).
  - Cross-owner/cross-business composite FK isolation & `OD-001` archived lock.
- **Android QA:** `npm run typecheck`, `npm run lint`, `npm test`, `arm64-v8a` Release APK + OPPO A16 offline QA (`SCR-14`/`SCR-15`/`SCR-16`, `Money`/`Dashboard`/`Team` live parity, `Dark Ledger` & `Daylight Light`, `Back` navigation).

---

## 4. Owner Decisions Summary (`W3-Q1`–`W3-Q10` All `OWNER_APPROVED — OPTION A` on `2026-12-04`)

Per Project Owner governance approvals (`2026-12-04`; detailed analysis and consistency record in [wave-3-readiness-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-readiness-assessment.md) §§2–4 and [wave-3-feature-6-planning-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-planning-report.md)):

1. **`W3-Q1` (`W3-F6`) — `OWNER_APPROVED — Option A`:** `OD-007` closed-month guard blocks creating advances and manual repayments in `CLOSED` months (`SCR-21` reopen required).
2. **`W3-Q2` (`W3-F6`) — `OWNER_APPROVED — Option A` (`v2` Zero Migration):** Cancel allowed only when `repaid_amount_paise = 0`, reversing `payment_records` atomically (`repayment_source = 'PAYROLL_DEDUCTION'` reversed solely via `W3-F7`).
3. **`W3-Q3` (`W3-F6`) — `OWNER_APPROVED — Option A`:** New advances blocked for `INACTIVE` staff; manual repayment settlement permitted; negative cash allowed with non-blocking warning.
4. **`W3-Q4` (`W3-F6`) — `OWNER_APPROVED — Option A`:** `SCR-13` supports employee-scoped navigation (`SCR-10`) and business-wide ledger hub (`SCR-07`/`SCR-09`).
5. **`W3-Q5` (`W3-F7`) — `OWNER_APPROVED — Option A` (`2026-12-04`):** (Decision 1) `HOURLY` Paid `LEAVE`/`HOLIDAY` (`is_paid=1`) earn standard daily working minutes, `HALF_DAY` follows `half_day_ratio_bps`, unpaid leave earns `0` (`OD-012`); (Decision 2) `MONTHLY`/`FIXED` `Hourly Rate = base_amount_paise / (D_m × standard_hours_per_day)` (`DAILY = base_amount_paise / standard_hours_per_day`), integer/`BigInt`/overflow-safe `round_half_up`, preserving existing `MULTIPLIER` configs; (Decision 3) introduce `standard_work_minutes_per_day` (default `480`) via **forward-only `schema v3`** *(`src/database/migrations/0003_standard_work_minutes.ts` — `ACTIVE / IMPLEMENTED` under `W3-F7`)* across `salary_structures`, `salary_structure_history`, `salary_templates`, `payroll_items.standard_work_minutes_snapshot`, recreated `trg_payroll_items_immutable_snapshot`, `SCR-12`, Template Form, and `SCR-15`.
6. **`W3-Q6` (`W3-F7`) — `OWNER_APPROVED — Option A`:** Non-employed calendar days (`< joining_date` / `> exit_date`) prorate cleanly; active-employment `UNMARKED` days visibly highlighted, never silently treated as Present/Absent, and **block `MONTHLY` payroll finalization until resolved**.
7. **`W3-Q7` (`W3-F7`) — `OWNER_APPROVED — Option A`:** Automatic advance deductions capped at `min(outstanding, max(0, available_net))`, FIFO default + per-advance override; finalization blocked if `net_payable_paise < 0`.
8. **`W3-Q8` (`W3-F7`) — `OWNER_APPROVED — Option A` (`v2` Zero Migration):** Discard deletes unfinalized `DRAFT`/`CALCULATED` periods cleanly; strict non-overlapping active period check; finalized reversals preserve history.
9. **`W3-Q9` (`W3-F7`) — `OWNER_APPROVED — Option A`:** `PaySalary` enforces `OD-007` `closed_periods` on `payment_date`; installment reversal requires reason and atomically updates `salary_payments`, `expense_transactions`, `payment_records`, and `payroll_items`.
10. **`W3-Q10` (`W3-F7`) — `OWNER_APPROVED — Option A`:** Snapshot-backed offline `SCR-16` Salary Slip + React Native `Share.share` text summary; zero `expo-print`/`expo-sharing` added in Wave 3.
