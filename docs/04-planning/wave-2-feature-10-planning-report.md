# RUVILO — Wave 2 Feature 10 (`W2-F10`) Feature Planning & Readiness Assessment

- **Document Type:** Planning, Decision Record & Execution Baseline (`OWNER AUTHORIZED IMPLEMENTATION — 2026-12-04`)
- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev`
- **Verified Baseline Commit:** `ad0a69c90bdb397fb63514eb29bfe6bc854e8a97` (`docs: add planning and readiness assessment report for Wave 2 Feature 10 Cash Management`)
- **Prior Governance Commit:** `a0fa182e71f3b8edd8145f23447f2eafb36f1eff` (`docs(wave-2): record W2-F9 Owner Approval governance updates`)
- **Parent Implementation Commit:** `2b92f5312b941d3f22d17e4923953c9cb69b42df` (`feat(wave-2): implement expense management and month closing (W2-F9)`)
- **Governance Snapshot:**
  - `W2-F8` (Income Management): `OWNER_APPROVED` (`2026-12-04`)
  - `W2-F9` (Expense Management & Month Closing): `OWNER_APPROVED` (`2026-12-04`)
  - `W2-F10` (Cash Management): **`APPROVAL_PENDING`** *(Owner authorized `Q1`–`Q6` & implementation `F10-T01`–`F10-T10` on `2026-12-04`; `F10-T01`–`F10-T11` completed, final `OWNER_APPROVED` gate `F10-T12` pending Owner review)*
  - `WAVE-2`: `IN_PROGRESS`

> [!IMPORTANT]
> **Authorization Status (`2026-12-04`):** The Project Owner explicitly approved decisions `Q1`–`Q6` and authorized executing `W2-F10` (`F10-T01`–`F10-T10`) plus automated verification, Release APK packaging, OPPO A16 QA, and completion/final-review reporting (`APPROVAL_PENDING`). `W2-F10` must not be marked `OWNER_APPROVED` until final evidence is reviewed and explicitly approved by the Project Owner.

---

## 1. Feature Overview

- **Confirmed Feature Name:** **Feature 10: Cash Management** (`W2-F10`, module path `src/features/cash/`)
- **Business Objective:**
  Deliver an exact, 100% offline **Payment Channel Ledger** (`Cash`, `UPI`, `Bank`, `Card`), **Opening Cash Balance & Non-P&L Cash Drawer Adjustments** (`OD-014` Option A), and a period-filterable **Daily Cash Summary** (`FR-CASH-001`, `FR-CASH-002`) that preserves strict financial metric separation under approved **`FIN-REC-001` Option A**.
- **User Problems Addressed:**
  1. Small-business owners frequently confuse **physical cash in the cash drawer** with **total business revenue** or **net profit**, especially when `UPI`, `Bank`, and `Card` sales grow alongside cash sales.
  2. Owners need to record non-operating cash drawer movements (`Opening Cash`, `Owner Deposit`, `Owner Withdrawal`, and `Drawer Correction`) so their till reconciles physically **without** inflating P&L Income or Expenses.
  3. Owners need period-scoped visibility into **Cash Received**, **Cash Paid**, **Cash Balance**, and digital channel (`UPI`, `Bank`, `Card`) inflows/outflows/nets alongside **Operating Surplus**, **Cash-Basis Net Profit**, and unpaid **Payable Salaries**.
- **In-Scope (`W2-F10`):**
  - Pure domain cash & `FIN-REC-001` channel summary calculation (`src/features/cash/domain/cashPolicy.ts`) separating `Cash`, `UPI`, `Bank`, `Card` inflows/outflows/net balances and distinguishing operating flows, non-P&L cash adjustments, and advance movements.
  - Typed repository (`SQLiteCashRepository`) and use cases (`RecordCashAdjustmentUseCase` / `CashUseCases`, including reversal / audit replacement and channel/daily summary queries) backed by SQLCipher (`payment_records` + `cash_adjustments`).
  - Dedicated `CashAdjustmentScreen` (`SCR-20`) for Opening Cash & Drawer Adjustments (`CASH`-only, excluded from Operating Surplus & Cash-Basis Net Profit) plus ledger history and controlled reversal workflow.
  - Additive integration into `MoneyOverviewScreen` (`SCR-17`) for:
    - Date/period filterable **Daily Cash Summary & Channel Breakdown** (`Cash Received`, `Cash Paid`, `Cash Balance`, `UPI`, `Bank`, `Card` inflows/outflows/totals, explanatory `FIN-REC-001` tooltips).
    - Direct navigation CTA to `CashAdjustmentScreen` (`SCR-20`).
  - Optional quick-action entry (`Cash Drawer` -> `SCR-20` or `Money` tab) on `DashboardScreen` (`SCR-07`), matching [navigation-architecture.md](file:///d:/learning/RUVILO/docs/03-ui-ux/navigation-architecture.md) §2.2 if approved by owner.
- **Explicit Exclusions (Out of Scope for `W2-F10`):**
  - **Wave 3 Features (Untouched):** Feature 6 (`Salary Advances`: `salary_advances`, `advance_repayments`) and Feature 7 (`Payroll & Installments`: `payroll_periods`, `payroll_items`, `salary_payments`) remain `NOT_STARTED`. `W2-F10` reads `payment_records` and `payroll_items` read-only so Wave 3 postings reflect automatically when later implemented, returning `₹0.00` until then.
  - **Wave 4 Features (Untouched):** Feature 11 (`SCR-22` Business Reports & PDF/CSV Export, `SCR-23` Consolidated Owner Reports) and Feature 12 (`SCR-24`–`SCR-26`, `SCR-28` Google Drive Backup/Restore UI flows).
  - **Completed Features (No Behavior Regression):** Existing Feature 8 (`IncomeLedgerScreen.tsx`, `IncomeDetailScreen.tsx`, `IncomeFormModal.tsx`, `IncomeRepository.ts`, `IncomeUseCases.ts`, `incomePolicy.ts`, `AttachmentStorageService.ts`) and Feature 9 (`ExpenseLedgerScreen.tsx`, `ExpenseDetailScreen.tsx`, `ExpenseFormModal.tsx`, `ClosedPeriodsScreen.tsx`, `ExpenseRepository.ts`, `ExpenseUseCases.ts`, `PeriodClosingUseCases.ts`, `ClosedPeriodRepository.ts`, `expensePolicy.ts`) logic must remain intact without behavioral regressions.
  - **Non-Cash Adjustments Prohibited:** Opening/adjustment balances for `UPI`, `BANK`, or `CARD` are out of scope and physically blocked (`CHECK (payment_method = 'CASH')`).
  - **Platform & Cloud Exclusions:** No iOS targets, no backend APIs, no live Google Drive sync, no employee login.

---

## 2. Confirmed Requirements & Authoritative Traceability

All requirements below are verified directly against existing project documentation:

| ID / Artifact | Requirement / Decision Summary | Source Document |
|---|---|---|
| `FR-CASH-001` | **Track Cash & Non-Cash Payment Channels (`P0`):** Aggregate and display inflows, outflows, and net movement separately across `Cash`, `UPI`, `Bank`, `Card` for `active_business_id`; reflect income, expense, salary payout, advance issuance, manual advance repayment, and `OD-014` `CASH`-only opening cash / owner drawer adjustments; filterable by date/period. | [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md#L613-L627) |
| `FR-CASH-002` | **Daily Cash Summary & Financial Metric Separation (`P0`):** Filterable daily (default: today) or date-range summary displaying 4 distinct metrics (`Cash Balance`, `Operating Surplus`, `Cash-Basis Net Profit` labeled strictly as a cash-basis management metric, and `Payable Salaries`) plus `Cash Received`, `Cash Paid`, and `UPI`/`Bank`/`Card` breakdowns with explanatory tooltips. | [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md#L629-L647) |
| `US-CASH-001` | Track physical Cash Received, Cash Paid, and Cash Balance separately from `UPI`, `Bank`, and `Card` transactions to reconcile drawer daily. | [user-stories.md](file:///d:/learning/RUVILO/docs/01-requirements/user-stories.md#L169-L174) |
| `US-CASH-002` | Distinguish Cash Balance, Operating Surplus, and Net Profit in Daily Cash Summary so cash on hand is never mistaken for business profit. | [user-stories.md](file:///d:/learning/RUVILO/docs/01-requirements/user-stories.md#L176-L181) |
| `AC-CASH-001` | Mixed channel single-day test (`5,000` Cash sale, `3,000` UPI, `2,000` Bank, `1,000` Card, `1,500` Cash expense) => `Cash Received = 5,000`, `Cash Paid = 1,500`, `Cash Balance = 3,500`, `UPI = 3,000`, `Bank = 2,000`, `Card = 1,000`. | [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md#L185-L189) |
| `AC-CASH-002` | Full `FIN-REC-001` Option A test (`Opening Cash = 1,000`, `Cash Sale = 5,000`, `UPI Sale = 6,000`, `Cash Expense = 1,500`, `Cash Salary Advance = 2,000`, `Paid Bank Salary = 4,000`, `Unpaid Payroll = 3,000`) => `Cash Balance = 2,500`, `Operating Surplus = 5,500`, `Cash-Basis Net Profit = 5,500`, `Payable Salaries = 3,000`. | [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md#L190-L199) |
| `OD-014` | **Option A (`APPROVED 2026-12-02`):** Separate Opening Cash Balance and non-P&L cash adjustments in `cash_adjustments` (`CASH`-only), posting to `payment_records` (`CASH`) and excluded from P&L Operating Surplus & Cash-Basis Net Profit. | [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md#L23), [business-decision-review.md](file:///d:/learning/RUVILO/docs/01-requirements/business-decision-review.md#L154-L158) |
| `FIN-REC-001` | **Option A (`APPROVED 2026-12-02`):** Cash-Paid Payroll Basis (`Cash-Basis Net Profit = Total Active Income − Non-Salary Operating Expenses − Paid Salary Expenses`), explicit disclaimer, separate `Payable Salaries`, separate `Cash Balance` and `Operating Surplus`. | [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md#L42-L84), [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md#L79) |
| `OD-001`, `OD-007`, `OD-010` | Archived businesses strictly read-only (`OD-001`); closed months (`closed_periods`) lock direct edits/deletions & enforce controlled reversal/reopen (`OD-007` Option B); business currency formatting (`OD-010`, default `INR`, minor units). | [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md#L10-L19) |
| `ARCH-FIX-001` §E, §F | `ARCH-FIX-001` §E: Reversal audit columns (`reversed_at_utc`, `reversal_reason`, `reverses_id`) on `cash_adjustments` and `payment_records`. `ARCH-FIX-001` §F: DB `CHECK (payment_method = 'CASH')` on `cash_adjustments`. | [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md#L80), [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L458-L475) |
| `ADR-004`, `ADR-006`, `ADR-007`, `ADR-009` | Typed repositories, parameterized SQL, `TransactionManager` (`BEGIN IMMEDIATE`), 5-layer isolation, `SessionGuard` + `TenantScope`, unified `payment_records` ledger with `uq_payrec_source_posted`. | [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md#L61-L66) |
| `NFR-OFFLINE-001`, `NFR-DB-001`, `NFR-INTEGRITY-001`, `NFR-PERF-001`, `NFR-ACCESSIBILITY-001`, `NFR-USABILITY-001`, `NFR-COMPAT-001` | 100% offline operation; ACID rollback safety; strict `(owner_id, business_id)` isolation; `<= 300 ms` single CRUD/navigation p95 (target); `>= 48x48 dp` Android targets + `>= 4.5:1` contrast + tabular numerals; Android `API 26+` only. | [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md#L10-L120) |
| `SCR-17`, `SCR-20` | `SCR-17` Money Overview (Cash & Channels + `FIN-REC-001`); `SCR-20` Opening Cash & Cash Drawer Adjustments (`CASH`-only + exclusion badge + drawer history). | [screen-inventory.md](file:///d:/learning/RUVILO/docs/03-ui-ux/screen-inventory.md#L27-L30), [wireframes.md](file:///d:/learning/RUVILO/docs/03-ui-ux/wireframes.md#L125-L147) |

---

## 3. Owner Decisions Resolved During Planning (`2026-12-04`)

Inspection of the requirements ([functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md), [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md), [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts), [wireframes.md](file:///d:/learning/RUVILO/docs/03-ui-ux/wireframes.md)) and the existing Wave 2 `MoneyOverviewScreen.tsx` identified **6 specification clarifications**, all of which were answered by the Project Owner on `2026-12-04`:

| ID | Topic | Gap / Question | Owner-Confirmed Decision (`2026-12-04`) | Architectural / Schema Consequence |
|---|---|---|---|---|
| **Q1** | `adjustment_type` Direction & `OPENING_BALANCE` Cardinality (`SCR-20`) | `0001_initial_mvp_schema.ts` stores `adjustment_type` and `direction` separately and has no uniqueness rule on `OPENING_BALANCE`. | **Lock `OPENING_BALANCE` & `OWNER_DEPOSIT` to `INFLOW`, `OWNER_WITHDRAWAL` to `OUTFLOW`, bidirectional `DRAWER_CORRECTION`, and allow at most `1` active `OPENING_BALANCE` per business (reversible/replaceable).** | Pure `cashPolicy.ts` validates type/direction mapping; `SQLiteCashRepository.createCashAdjustment` verifies no existing active `OPENING_BALANCE` for `business_id` unless reversed first. |
| **Q2** | `cash_adjustments` Mutability (`OD-007` vs Schema) | `0001_initial_mvp_schema.ts` defines `cash_adjustments.status IN ('ACTIVE', 'REVERSED')` without `'DELETED'` or `updated_at_utc`. | **Controlled Reversal / Reverse & Replace only (matches v1 schema `ACTIVE`/`REVERSED`; zero DB migration).** | **Zero schema migration needed** (`schemaVersion` remains `v2`). `cash_adjustments` uses append + controlled reversal / reverse & replace with audit trail. |
| **Q3** | Closed-Month Behavior (`OD-007`) | Clarify how `closed_periods` (`SCR-21`) applies to cash adjustments. | **Mirror `W2-F8`/`W2-F9`: block creates and replacement target dates in `CLOSED` months; allow audited reversal (`REVERSED` + reason) or reopen first.** | `SQLiteCashRepository` checks `closed_periods` via `assertPeriodOpen` on `createCashAdjustment` and on replacement targets in `reverseCashAdjustment`. |
| **Q4** | `SCR-17` Default Period & Channel Summary | `FR-CASH-002` defaults to `Today`, `wireframes.md` showed `This Month`, and `SCR-17` had all-time `Income Channels Summary` only. | **Default to `Today` (`FR-CASH-002`) with `Today` / `This Month` / `All Time` / `Custom` pills, upgrading `"Income Channels Summary"` to all-source `"Payment Channels Summary"` (In / Out / Net).** | Preserves existing F8/F9 buttons & `testID`s; upgrades channel summary on `MoneyOverviewScreen.tsx` using SQLite `CashUseCases.getCashAndChannelSummary()`. |
| **Q5** | Negative Physical Cash Balance | Clarify whether outflows exceeding drawer cash should fail or warn. | **Allow negative Physical Cash Balance with a visible warning indicator/banner.** | Non-blocking warning banner/pill on `SCR-17` and `SCR-20` when `physicalCashBalancePaise < 0`. |
| **Q6** | `DashboardScreen` (`SCR-07`) Entry Point | Clarify if Dashboard gets a direct `Cash Drawer` quick action. | **Add a `Cash Drawer` quick-action button on Dashboard (`SCR-07`) in addition to `SCR-17` -> `SCR-20`.** | Adds additive `onOpenCashDrawer` CTA to `DashboardScreen.tsx` & `WorkspaceShellScreen.tsx` alongside existing `+ Record Income`, `+ Record Expense`, and `Money & Cash Drawer`. |

---

## 4. Architecture Impact Analysis

Evaluated against all RUVILO technical and governance constraints (`ADR-001`–`ADR-012`, `ARCH-FIX-001`, `FIN-REC-001`, `OD-001`–`OD-014`):

| Architecture Area | Impact Assessment |
|---|---|
| **1. Existing Modules & Features** | **New additive module `src/features/cash/`** only. Feature 8 (`src/features/income/`) and Feature 9 (`src/features/expenses/`) domain/use-case/repository/ledger/detail code need **zero behavioral modification**. Note: `MoneyOverviewScreen.tsx` (`SCR-17`) currently lives inside `src/features/income/screens/MoneyOverviewScreen.tsx`; adding Cash & Channel summary + `"Cash Drawer"` (`SCR-20`) entry there must preserve all existing F8/F9 props, `testID`s, and calculations. |
| **2. Database Tables & Relationships** | All required tables already exist in [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L436-L475): `cash_adjustments`, `payment_records`, `income_transactions`, `expense_transactions`, `salary_advances`, `advance_repayments`, `payroll_items`, `payroll_periods`, `closed_periods`. No new table or schema migration is required unless Owner Question 2 chooses open-month in-place edits/deletes on `cash_adjustments`. |
| **3. Tenant Isolation & Authorization** | `SessionGuard.requireTenantScope()` + `assertValidTenantScope()` + SQLite composite FK `FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT` on both `cash_adjustments` and `payment_records`. Every SQL query filters explicitly on `business_id = ? AND owner_id = ?`. Archived businesses (`OD-001`) are strictly read-only. |
| **4. Business Rules & Validation** | Pure domain validation in `src/features/cash/domain/cashPolicy.ts` enforcing: integer minor units (`MoneyPaise`, `amountPaise > 0`), `BusinessDate` (`YYYY-MM-DD`), strict `payment_method === 'CASH'` (`OD-014`), valid `adjustment_type` & `direction`, bounded `notes`/`reversalReason`, `FIN-REC-001` metric separation (`Cash Balance != Operating Surplus / Cash-Basis Net Profit`), and `OD-007` closed-period locks. |
| **5. Transaction Boundaries** | `SQLiteCashRepository` mutations (`createCashAdjustment`, `reverseCashAdjustment` / reverse-and-replace) run inside `TransactionManager.runInTransaction()` (`BEGIN IMMEDIATE`): atomically writing/reversing `cash_adjustments` **and** its `1:1` `payment_records` row (`source_type = 'CASH_ADJUSTMENT'`, `payment_method = 'CASH'`), guarded by `uq_payrec_source_posted` and `changes === 0` assertions (`NFR-DB-001`). |
| **6. Offline Behavior** | **100% offline (`NFR-OFFLINE-001`).** Zero network dependencies; all channel aggregations, date-range filters, `FIN-REC-001` breakdowns, and cash drawer adjustments execute locally on encrypted SQLite (`SQLCipher`). |
| **7. Navigation & Screens** | Add `CashAdjustment: { initialType?: CashAdjustmentType } \| undefined` to `RootStackParamList` ([types.ts](file:///d:/learning/RUVILO/src/navigation/types.ts)) and `RootNavigator.tsx`. Pass `onOpenCashAdjustments` from `WorkspaceShellScreen.tsx` to `MoneyOverviewScreen.tsx` (`SCR-17`). Preserve owner/business switch route reset hygiene (navigation to `CashAdjustment` pops cleanly on business/owner switch because `WorkspaceShell` handles context switching and detail stack resets). |
| **8. Shared Components & Services** | Full reuse of existing Step 24 library: `MetricCard`, `ListCard`, `CurrencyInput`, `DatePickerField`, `SelectDropdown`, `TransactionRow`, `StatusPill`, `AppButton`, `AppInput`, `BottomSheetModal`, `ConfirmationModal`, `ToastBanner`, `EmptyState`, `LoadingSkeleton`, `uiFormatters.ts`, `generateUuidV4` + `QuickCryptoProvider.randomBytes(16)`. |
| **9. Backup & Restore Compatibility** | **Automatically compatible (`ADR-010`, `ADR-011`).** `BackupCoordinator` exports the entire SQLite database via `VACUUM INTO` inside `RVBAK2` AES-256-GCM archives, and `MigrationRunner` + `PRAGMA foreign_key_check` validates all tables including `cash_adjustments` and `payment_records` on restore. `SecurityAndSettingsUseCases.resetLocalWorkspaceData()` ([line 331](file:///d:/learning/RUVILO/src/features/settings/use-cases/SecurityAndSettingsUseCases.ts#L331)) and `BusinessRepository` `HISTORICAL_CHILD_TABLES` ([line 126](file:///d:/learning/RUVILO/src/database/repositories/BusinessRepository.ts#L126)) **already include `'cash_adjustments'`**. |
| **10. Security & Data Integrity** | Parameterized SQL (`?`), `PRAGMA foreign_keys = ON`, SQLCipher encryption (no plaintext fallback), `Logger` secret-free diagnostics, `uq_payrec_source_posted` duplicate-ledger guard, and `CHECK (payment_method = 'CASH')` DB guard (`ARCH-FIX-001` §F). |
| **11. Existing Tests & Regression Risks** | Primary regression risk sits in `MoneyOverviewScreen.tsx` (`SCR-17`) and `DashboardScreen.tsx` (`SCR-07`) integration/UI consistency and `computeFinRecSummary` reconciliation contracts tested in [incomePolicy.test.ts](file:///d:/learning/RUVILO/tests/unit/features/incomePolicy.test.ts), [incomeManagement.test.ts](file:///d:/learning/RUVILO/tests/integration/features/incomeManagement.test.ts), [expensePolicy.test.ts](file:///d:/learning/RUVILO/tests/unit/features/expensePolicy.test.ts), and [expenseManagement.test.ts](file:///d:/learning/RUVILO/tests/integration/features/expenseManagement.test.ts). Keeping existing F8/F9 signatures and `testID`s intact and cross-checking `CashSummary` vs `getFinRecSummary` prevents drift. |

---

## 5. Dependency Analysis

### Upstream Feature Dependencies
- **Feature 1 (`OWNER_APPROVED`):** Multi-owner / multi-business context (`SessionStore`, `SessionGuard`, `businesses` status/currency/minor units, `OD-001` archived lock & `inspectBusinessHistory`).
- **Feature 8 (`OWNER_APPROVED`):** Writes `INCOME` `INFLOW` rows into `payment_records` and `income_transactions`; provides `MoneyOverviewScreen.tsx` (`SCR-17`) and existing `computeFinRecSummary` baseline.
- **Feature 9 (`OWNER_APPROVED`):** Writes `EXPENSE` `OUTFLOW` rows into `payment_records` and `expense_transactions`; owns `closed_periods` (`ClosedPeriodRepository` / `SCR-21`) used for `OD-007` period checks.
- **Wave 3 Forward Dependencies (Not Yet Implemented, Read-Only Schema Ready):** Feature 6 (`salary_advances`, `advance_repayments`) and Feature 7 (`payroll_periods`, `payroll_items`, `salary_payments`) post into `payment_records` (`SALARY_ADVANCE`, `ADVANCE_REPAYMENT`, salary-linked `EXPENSE`) and `payroll_items`. Cash Management queries will already incorporate them cleanly without requiring Wave 3 to exist first.

### Reuse vs New vs Compatibility vs Out-of-Scope

| Classification | Components / Files |
|---|---|
| **Existing Reused As-Is** | `TransactionManager`, `BaseRepository`, `SessionGuard`, `TenantScope`, `MoneyPaise`, `BusinessDate`, `PaymentMethod`, `AppError`, `generateUuidV4`, `QuickCryptoProvider`, `0001_initial_mvp_schema.ts` (`cash_adjustments`, `payment_records`, `closed_periods`), `BusinessRepository` (`HISTORICAL_CHILD_TABLES` already includes `cash_adjustments`), `SecurityAndSettingsUseCases` reset cleanup (already deletes `cash_adjustments`), all Step 24 UI components (`MetricCard`, `CurrencyInput`, `DatePickerField`, `TransactionRow`, `BottomSheetModal`, `ConfirmationModal`, `ToastBanner`, `EmptyState`, `StatusPill`, `ListCard`, `AppButton`, `AppInput`), `IncomeRepository` / `ExpenseRepository` (unchanged!). |
| **New Functionality Required** | `src/features/cash/domain/cashPolicy.ts` (`CashAdjustment` validation, `computeCashChannelLedgerSummary` & `FIN-REC-001` reconciliation); `src/features/cash/repositories/CashRepository.ts` (`SQLiteCashRepository`); `src/features/cash/use-cases/CashUseCases.ts`; `src/features/cash/screens/CashAdjustmentScreen.tsx` (`SCR-20`); `src/app/container.ts` registration (`cashRepo`, `cashUseCases`); unit & integration tests (`tests/unit/features/cashPolicy.test.ts`, `tests/integration/features/cashManagement.test.ts`). |
| **Minimal Compatibility Additions** | `src/navigation/types.ts` + `src/navigation/RootNavigator.tsx` + `src/navigation/WorkspaceShellScreen.tsx` (add `CashAdjustment` route & callback); `src/features/income/screens/MoneyOverviewScreen.tsx` (`SCR-17`: period filter + full `Cash`/`UPI`/`Bank`/`Card` inflows/outflows/net + `Adjust Drawer -> SCR-20` button, keeping all F8/F9 buttons & `testID`s); optional `Cash Drawer` quick action on `DashboardScreen.tsx` (`SCR-07`) if approved. |
| **Out of Scope** | Payroll calculation/payouts (Feature 7), Advance issuance/repayment UI (Feature 6), Consolidated / Exportable PDF & CSV Reports (Feature 11), Drive Backup/Restore UI (Feature 12), editing F8/F9 core behavior. |

---

## 6. UI/UX Plan (`SCR-17` & `SCR-20`)

Aligned with [design-system.md](file:///d:/learning/RUVILO/docs/03-ui-ux/design-system.md), [high-fidelity-designs.md](file:///d:/learning/RUVILO/docs/03-ui-ux/high-fidelity-designs.md), [wireframes.md](file:///d:/learning/RUVILO/docs/03-ui-ux/wireframes.md#L125-L147), and Step 24 tokens (`Dark Ledger` & `Daylight Light`):

### Screen 1: `MoneyOverviewScreen` (`SCR-17` — Money Tab Root, Existing File Enhanced Additively)
- **Role:** Primary Money Overview displaying **Physical Cash Balance**, **Daily / Period Cash Summary & Payment Channels (`Cash`, `UPI`, `Bank`, `Card`)**, **`FIN-REC-001` Metric Separation**, and direct navigation hubs (`+ Record Income`, `Income Ledger`, `+ Record Expense`, `Expense Ledger`, `Adjust Cash Drawer -> SCR-20`, `Month Close -> SCR-21`).
- **Period / Date Filter Bar (`FR-CASH-001`, `FR-CASH-002`):**
  - Filter chips (`>= 48 dp` height): `Today` | `This Month` | `All Time` | `Custom` (via `DatePickerField` start/end or single date picker — default pending Owner Question 4).
  - Clear visual label showing whether metrics are **As of End Date** (`Physical Cash Balance`, `Payable Salaries`) vs **For Selected Period** (`Cash Received`, `Cash Paid`, Channel Inflows/Outflows, `Operating Surplus`, `Cash-Basis Net Profit`).
- **Cards & Visual Hierarchy:**
  1. **Physical Cash Balance (`MetricCard` hero, Emerald `#10B981` accent, `tabular-nums`):** Cumulative `CASH` inflows minus outflows as of period end; info icon (`onInfoPress`) opens `FIN-REC-001` explanation modal. Displays warning pill/note if negative (pending Owner Question 5) or if archived (`OD-001`).
  2. **Cash Drawer & Channels Summary (`ListCard`):**
     - **Physical Cash Drawer Breakdown:** `Cash Received` (Operating Cash Inflows + Manual/Repayment Cash + Opening/Drawer Cash Inflows clearly broken out or labeled), `Cash Paid` (Cash Outflows), and `Period Net Cash Change` vs `Closing Physical Cash Balance`.
     - **4-Channel Grid (`Cash` `#10B981`, `UPI` `#8B5CF6`, `Bank` `#3B82F6`, `Card` `#F97316`):** Displays **Inflows (+)**, **Outflows (−)**, and **Net** per channel (`AC-CASH-001`).
  3. **`FIN-REC-001` Metric Separation Cards:**
     - **Operating Surplus** (`Total Active Income − Total Active Operating & Paid Salary Expenses`)
     - **Cash-Basis Net Profit** (subtitle: `Cash-basis management metric, not accrual/tax accounting`)
     - **Payable Salaries (Shown Separately)** (Amber `#F59E0B` accent, excluded from Cash-Basis Net Profit until paid)
  4. **Primary Actions:** Preserve all W2-F8/F9 buttons & `testID`s; add `Cash Drawer / Opening Cash` (`testID="money-open-cash-adjustments-btn"`) button navigating to `CashAdjustment` (`SCR-20`).
  5. **Recent Lists:** Preserve existing `Recent Income Entries` and `Recent Expense Entries` cards, plus optional compact `Recent Cash Drawer Movements` link/preview to `SCR-20`.

### Screen 2: `CashAdjustmentScreen` (`SCR-20` — Money Stack)
- **Header & Context:** Top back bar (`<- Cash Adjustments`), active business name & currency badge (`ContextHeader` / header bar), plus **prominent banner/pill:** `"CASH-ONLY · Excluded from Operating Surplus & Cash-Basis Net Profit (OD-014)"`.
- **Summary Strip:** Current **Physical Cash Balance** (`MetricCard` compact) + count of active adjustments.
- **Entry Form Card / Sheet (`!isArchivedBusiness`):**
  - **Adjustment Type Selector (`>= 48 dp` chips):**
    - `Opening Balance` (`OPENING_BALANCE`)
    - `Owner Deposit` (`OWNER_DEPOSIT`)
    - `Owner Withdrawal` (`OWNER_WITHDRAWAL`)
    - `Drawer Correction` (`DRAWER_CORRECTION`)
  - **Direction Indicator / Selector:** Locked or auto-set per Question 1 (`Inflow (+)` for Opening/Deposit, `Outflow (−)` for Withdrawal; toggleable `(+ ) Inflow` / `(-) Outflow` for `Drawer Correction`).
  - **Payment Method Indicator:** Read-only locked pill **`Cash Only (OD-014)`** — never exposes `UPI`/`Bank`/`Card`.
  - **Amount Input (`CurrencyInput`):** Positive integer minor units (`> 0`).
  - **Date (`DatePickerField`):** Defaults to today (`YYYY-MM-DD`); warns/blocks if target month is `CLOSED` (`OD-007`).
  - **Notes (`AppInput`):** Optional trimmed notes (`<= 240` chars, e.g. `"Morning till float"`, `"Owner bank deposit"`).
  - **Submit Button (`AppButton`):** `Save Cash Drawer Movement` (keyboard-aware `ScrollView` / `useKeyboardOverlap` so Android soft keyboard never obscures the CTA).
- **Cash Adjustments Ledger History (`ListCard` + `TransactionRow`):**
  - Filterable by status (`All` / `Active Only` / `Reversed`) or date/month.
  - Each row uses `TransactionRow` (`direction = INFLOW | OUTFLOW`, `paymentMethod = 'CASH'`, type label as `categoryName`, `statusBadge` `'REVERSED'` or `'CLOSED_MONTH'`).
  - Tapping a row opens a detail `BottomSheetModal` showing metadata (`adjustment_type`, `amount`, `date`, `notes`, `status`, `reversed_at_utc`, `reversal_reason`, replacement/original chain) and, when `ACTIVE` & `!isArchivedBusiness`, a **`Create Auditable Reversal`** / **`Reverse & Replace`** action (`ConfirmationModal` + mandatory non-empty `reversalReason`, respecting `OD-007` on replacement dates).

### Screen States Matrix (`SCR-17` & `SCR-20`)

| State | `SCR-17` (`MoneyOverviewScreen`) | `SCR-20` (`CashAdjustmentScreen`) |
|---|---|---|
| **Loading** | `LoadingSkeleton` metric + detail cards | `LoadingSkeleton` summary + list rows |
| **Empty** | Zero-valued `₹0.00` KPIs + channel `₹0.00` cells + existing EmptyStates | `EmptyState` ("No Cash Adjustments Yet" -> "+ Set Opening Cash Balance") |
| **Success** | Instant KPI + channel refresh; `ToastBanner` on return | `ToastBanner` confirmation ("Cash adjustment saved — Cash Drawer updated, P&L unaffected") + instant balance/list update |
| **Error / Guard** | `ToastBanner` error + retry; `OD-001` Archived warning banner | Inline field validation; `CLOSED` month block toast (`OD-007`); `OD-001` Archived read-only disables form & reversal |
| **Offline** | 100% functional | 100% functional |

---

## 7. Database Plan

### Existing Tables Used (Zero Schema Changes Planned Under Reversal-Only Policy)
Verified directly in [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L436-L490):

1. **`cash_adjustments`** *(Write + Read, `W2-F10` Primary Table)*
   - Columns: `id TEXT PK`, `business_id TEXT NOT NULL`, `owner_id TEXT NOT NULL`, `adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('OPENING_BALANCE', 'OWNER_DEPOSIT', 'OWNER_WITHDRAWAL', 'DRAWER_CORRECTION'))`, `direction TEXT NOT NULL CHECK (direction IN ('INFLOW', 'OUTFLOW'))`, `payment_method TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_method = 'CASH')`, `amount_paise INTEGER NOT NULL CHECK (amount_paise > 0)`, `adjustment_date TEXT NOT NULL`, `notes TEXT NULL`, `status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVERSED'))`, `reversed_at_utc TEXT NULL`, `reversal_reason TEXT NULL`, `reverses_id TEXT NULL`, `created_at_utc TEXT NOT NULL`.
   - Tenant & Integrity Constraints: `FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`, `INDEX idx_cashadj_biz_date ON cash_adjustments(business_id, adjustment_date, status)`.
2. **`payment_records`** *(Atomic 1:1 Write for `CASH_ADJUSTMENT` + Unified Read across all 5 `source_type`s)*
   - Columns: `id`, `business_id`, `owner_id`, `source_type IN ('INCOME', 'EXPENSE', 'SALARY_ADVANCE', 'ADVANCE_REPAYMENT', 'CASH_ADJUSTMENT')`, `source_id`, `direction IN ('INFLOW', 'OUTFLOW')`, `payment_method IN ('CASH', 'UPI', 'BANK', 'CARD')`, `amount_paise > 0`, `transaction_date`, `status IN ('POSTED', 'REVERSED')`, `reversed_at_utc`, `reversal_reason`, `reverses_id`, `created_at_utc`.
   - Constraints & Indexes: `FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`, `UNIQUE (source_type, source_id) WHERE status = 'POSTED'` (`uq_payrec_source_posted`), `INDEX idx_payrec_biz_date_method ON payment_records(business_id, transaction_date, payment_method, status)`.
3. **Read-Only Tables Queried by Cash Summary:**
   - `businesses` (verify `(id, owner_id)` tenant ownership & `status = 'ACTIVE' | 'ARCHIVED'`)
   - `closed_periods` (check `period_month` `'CLOSED'` status on adjustment create/replace)
   - `income_transactions` (`status = 'ACTIVE'` active income in `[startDate, endDate]`)
   - `expense_transactions` (`status = 'ACTIVE'` split by `salary_payment_id IS NULL` vs `IS NOT NULL`)
   - `payroll_items` + `payroll_periods` (`status IN ('FINALIZED', 'PARTIALLY_PAID')` for `Payable Salaries`)

### Transaction Boundaries & Rollback Guarantees
- Every `createCashAdjustment` executes inside a single `TransactionManager.runInTransaction()` (`BEGIN IMMEDIATE`):
  1. Assert business exists in `(owner_id, business_id)` and `status !== 'ARCHIVED'` (`OD-001`).
  2. Assert `period_month(adjustment_date)` is not `'CLOSED'` in `closed_periods` (`OD-007`).
  3. *(If Owner Question 1 locks single active `OPENING_BALANCE`)* Check no active non-reversed `OPENING_BALANCE` already exists for `business_id`.
  4. `INSERT INTO cash_adjustments (...)` (`payment_method = 'CASH'`, `status = 'ACTIVE'`).
  5. `INSERT INTO payment_records (..., source_type = 'CASH_ADJUSTMENT', source_id = adjustmentId, payment_method = 'CASH', status = 'POSTED')`.
- Every `reverseCashAdjustment` (standalone or with replacement) executes inside `TransactionManager.runInTransaction()`:
  1. Load existing `cash_adjustments` in `(business_id, owner_id)` -> require `status === 'ACTIVE'`.
  2. Load matching `POSTED` `payment_records` row (`source_type = 'CASH_ADJUSTMENT' AND source_id = ?`).
  3. Update `cash_adjustments` (`status = 'REVERSED'`, `reversed_at_utc`, `reversal_reason`) and `payment_records` (`status = 'REVERSED'`, `reversed_at_utc`, `reversal_reason`) with `changes === 0` assertions.
  4. If replacement provided: validate open period on replacement `adjustment_date`, insert replacement `cash_adjustments` (`reverses_id = originalId`) and replacement `payment_records` (`reverses_id = originalPaymentRecordId`). Any validation/DB error rolls back the entire reversal atomically.

### Migration Requirements
- **Zero migration required (`schemaVersion` stays at `v2`)** provided Owner Question 2 confirms append + controlled reversal only on `cash_adjustments`.
- If Owner Question 2 mandates open-month in-place `UPDATE` / `DELETED` on `cash_adjustments`, a forward-only `v3` migration (`0003_cash_adjustment_edits.ts`) following `ADR-012` (`VACUUM INTO` pre-migration backup + `PRAGMA user_version = 3` + `schema_migrations` row) would be added and verified before implementation.

---

## 8. Application Architecture (`ADR-006` Five-Layer Modular Structure)

1. **Domain Layer (`src/features/cash/domain/cashPolicy.ts` — Pure TypeScript, verified by `eslint.config.mjs` `no-restricted-imports`):**
   - Types: `CashAdjustmentType`, `CashDirection`, `CashAdjustmentStatus`, `CashAdjustmentRecord`, `CashAdjustmentListItem`, `ChannelFlowSummary`, `CashAndChannelSummary`, `RawCashAdjustmentInput`, `NormalizedCashAdjustmentInput`.
   - Validators: `validateCashAdjustmentInput()`, `validateCashReversalReason()`, strict `CASH`-only enforcement rejecting `UPI`/`BANK`/`CARD` at domain boundary.
   - Pure Calculator: `computeCashAndChannelSummary()` taking raw `payment_records` rows, active income/expense aggregates, and `payableSalariesPaise`, computing:
     - Cumulative `physicalCashBalancePaise` and `channelClosingNetPaise` (`<= asOfDate`)
     - Windowed (`[startDate, endDate]`) per-channel `inflowsPaise`, `outflowsPaise`, `netPaise` for `CASH`, `UPI`, `BANK`, `CARD`
     - Cash breakdown: `openingCashInflowPaise`, `drawerAdjustmentNetPaise`, `operatingCashInflowsPaise`, `operatingCashOutflowsPaise`, `advanceCashOutflowsPaise`, `advanceRepaymentCashInflowsPaise`, `totalCashReceivedPaise`, `totalCashPaidPaise`
     - `FIN-REC-001` metrics (`totalActiveIncomePaise`, `nonSalaryExpensePaise`, `paidSalaryExpensePaise`, `operatingSurplusPaise`, `cashBasisNetProfitPaise`, `payableSalariesPaise`)
2. **Infrastructure / Repository Layer (`src/features/cash/repositories/CashRepository.ts`):**
   - `CashRepository` interface + `SQLiteCashRepository` extending/using `SQLiteConnection` and `TransactionManager`.
   - Parameterized SQL queries only, scoped by `assertValidTenantScope(scope)`.
   - Methods: `listCashAdjustments`, `getCashAdjustmentDetail`, `createCashAdjustment`, `reverseCashAdjustment`, `getCashAndChannelSummary`.
3. **Application / Use-Case Layer (`src/features/cash/use-cases/CashUseCases.ts`):**
   - Pulls `TenantScope` solely from `SessionGuard.requireTenantScope()` (never accepts caller `ownerId`/`businessId`).
   - Generates UUID v4 via injected `QuickCryptoProvider.randomBytes(16)` helper (`generateUuidV4`).
   - Enforces pure validation + delegates transactional persistence & summary reads to `CashRepository`.
4. **Presentation Layer (`src/features/cash/screens/CashAdjustmentScreen.tsx` + `SCR-17` additive updates in `MoneyOverviewScreen.tsx`):**
   - Calls `getAppContainer().cashUseCases` exclusively (no direct repository or SQL imports, enforced by `eslint.config.mjs`).
   - Subscribes to `useSessionStore` (`activeOwnerId`, `activeBusinessId`, `activeBusinessName`, `activeCurrencyCode`) and refreshes automatically on business/owner change or focus.
5. **Dependency Injection (`src/app/container.ts`):**
   - Instantiate `cashRepo = new SQLiteCashRepository(connection, txManager)` and `cashUseCases = new CashUseCases(cashRepo, random16)`, and expose both on `AppContainer`.

---

## 9. Security & Offline-First Plan

- **SessionGuard & TenantScope (`ADR-007`):** Every call in `CashUseCases` calls `SessionGuard.requireTenantScope()`. Every query/mutation in `SQLiteCashRepository` joins/filters on `business_id = ? AND owner_id = ?` and relies on composite FK `REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`.
- **SQLCipher Compliance (`ADR-003`):** Uses the same encrypted `ExpoSQLiteConnection` managed by `KeyManager` + Android Keystore. Zero plaintext DB fallback, zero sensitive financial amounts or notes logged via `Logger`.
- **SQL Injection Prevention (`NFR-SECURITY-001`):** 100% `?`-parameterized queries across `SQLiteCashRepository`; zero interpolated user values.
- **Offline Operation (`NFR-OFFLINE-001`):** Zero network calls; `CashAdjustmentScreen` and `MoneyOverviewScreen` channel summaries work completely in Airplane Mode.
- **Backup & Restore Integrity (`ADR-010`, `ADR-011`, `OD-008`):** Any `cash_adjustments` and `CASH_ADJUSTMENT` `payment_records` written in `W2-F10` reside inside SQLite (`VACUUM INTO` snapshot) and automatically participate in encrypted `.rvbak` backup, SHA-256 manifest counts, and restore verification.
- **Input & Financial Integrity Guards:** Integer `MoneyPaise` (`amountPaise > 0`), valid `BusinessDate` (`YYYY-MM-DD`), non-empty `reversalReason` (`<= 240` chars), DB `CHECK (payment_method = 'CASH')`, and `uq_payrec_source_posted` preventing double ledger posting.

---

## 10. Implementation Task Breakdown (Authorized Sequence `F10-T01`–`F10-T10`, Final Gate `F10-T11`–`F10-T12`)

| Task ID | Phase | Description | Dependencies | Expected Files / Modules | Implementation Objective & Acceptance Criteria | Required Tests (Unit / Int / UI / Reg) | Completion Evidence |
|---|---|---|---|---|---|---|---|
| `F10-T01` | 1. Requirement Confirmation | Obtain explicit owner answers to Questions 1–6 in Section 3 | Owner review | This planning doc, [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md) *(if any OD clarification noted)* | Zero ambiguous rules on `OPENING_BALANCE` cardinality, direction locks, mutability (`REVERSED` vs edit), `SCR-17` default period, negative balance warning, and `SCR-07` entry point | N/A | Signed-off Owner decisions on Questions 1–6 |
| `F10-T02` | 2. Technical Design | Finalize `CashRepository` & `CashUseCases` contracts and `SCR-17` filter spec | `F10-T01` | [wave-2-feature-10-planning-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-10-planning-report.md) (or ADR note if schema touched) | Lock API signatures, date-window vs cumulative as-of semantics, and non-regression contract with `IncomeRepository` / `MoneyOverviewScreen` | N/A | Approved technical design checklist |
| `F10-T03` | 3. Database Design | Verify `0001_initial_mvp_schema.ts` constraints (`cash_adjustments`, `payment_records`, `closed_periods`) vs `F10-T01` | `F10-T01` | Read-only check of [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts); `0003_*.ts` *only* if Q2 requires edit/delete | Confirm `CHECK (payment_method = 'CASH')`, composite FKs, `idx_cashadj_biz_date`, `idx_payrec_biz_date_method`, and `uq_payrec_source_posted` satisfy all queries | DB constraint test in `cashManagement.test.ts` | Verified schema readiness (zero migration if reversal-only) |
| `F10-T04` | 4. Domain & Application Logic | Implement pure `cashPolicy.ts` (`computeCashAndChannelSummary`, validators) and `CashUseCases.ts` | `F10-T02` | `src/features/cash/domain/cashPolicy.ts`, `src/features/cash/use-cases/CashUseCases.ts` | Exact `AC-CASH-001` & `AC-CASH-002` integer paise math, `CASH`-only rejection, period-month validation, `SessionGuard` enforcement; pure domain ESLint passes | `tests/unit/features/cashPolicy.test.ts` | Pure unit tests green, `tsc` + `eslint` clean |
| `F10-T05` | 5. Repository & Infrastructure | Implement `SQLiteCashRepository` & wire `AppContainer` | `F10-T03`, `F10-T04` | `src/features/cash/repositories/CashRepository.ts`, `src/app/container.ts` | Transactional dual-write (`cash_adjustments` + `payment_records`), atomic reversal / reverse & replace, `OD-001`/`OD-007` guards, multi-channel + `FIN-REC-001` SQLite queries | `tests/integration/features/cashManagement.test.ts` (repo, DB constraints, rollback, isolation, `AC-CASH-001`/`002`) | Integration suite green (`node:sqlite` + F8/F9 parity verified) |
| `F10-T06` | 6. UI Implementation | Build `CashAdjustmentScreen` (`SCR-20`) & enhance `MoneyOverviewScreen` (`SCR-17`) | `F10-T04`, `F10-T05` | `src/features/cash/screens/CashAdjustmentScreen.tsx`, `src/features/income/screens/MoneyOverviewScreen.tsx` | Keyboard-safe Android `SCR-20` form + ledger + reversal flow; `SCR-17` period filter + In/Out/Net channel breakdown + `Adjust Drawer -> SCR-20`; Light & Dark Ledger parity; `>= 48 dp` targets | Component / screen policy assertions + `tsc` / `eslint` | Screenshots & static checks clean |
| `F10-T07` | 7. Integration | Wire `CashAdjustment` route in `RootNavigator`, `WorkspaceShellScreen`, `types.ts` (& `DashboardScreen` if Q6 approved) | `F10-T06` | `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx`, `src/navigation/WorkspaceShellScreen.tsx` (+ optional `DashboardScreen.tsx`) | Navigation to `SCR-20`, automatic refresh on return to `SCR-17`/`SCR-07`, business/owner switch resets cleanly | Full regression & screen flow verification | Navigation & cross-tab sync verified |
| `F10-T08` | 8. Automated Testing | Execute full verification gate across new & existing suites | `F10-T05`, `F10-T07` | `tests/unit/features/cashPolicy.test.ts`, `tests/integration/features/cashManagement.test.ts`, plus F8/F9 suites | `npm run typecheck`, `npm run lint`, `npm test`, `git diff --check` all exit `0` with `0` skipped or failed cases | Unit + Integration + W2-F8 + W2-F9 + Wave 1 regression | Command outputs & suite counts logged |
| `F10-T09` | 9. Android Build Verification | Clean prebuild & `arm64-v8a` Release APK build | `F10-T08` | Local Android build (`android/`), `app-release.apk` | `npx expo prebuild --platform android --clean --no-install` + `.\gradlew.bat assembleRelease` (`ANDROID_HOME=R:\`) succeeds cleanly; native crypto & SQLCipher libs intact | APK inspection (`arm64-v8a` `.so` bundle check) | Release APK size & build log recorded |
| `F10-T10` | 10. Physical-Device QA | End-to-end physical QA on OPPO A16 (`CPH2269`, Android 12) Release APK | `F10-T09` | `docs/03-ui-ux/device-verification/f10_*.png` | Upgrade install (`adb install -r`), Airplane Mode offline test, `AC-CASH-001`/`002` parity, `SCR-20` Opening/Deposit/Withdrawal/Correction/Reversal, `OD-007` closed-month lock, multi-business isolation, Light & Dark Ledger, `<= 300 ms` responsiveness check | Live device QA walkthrough & regression on F8/F9 | Numbered device screenshots & QA log |
| `F10-T11` | 11. Final Review | Security, tenant-isolation, `FIN-REC-001`, & governance audit | `F10-T10` | `docs/04-planning/wave-2-feature-10-completion-report.md`, `wave-2-feature-10-final-review-report.md`, `TASKS.md`, `CHANGELOG.md`, `feature-implementation-plan.md` | Zero open high/critical defects; documentation & traceability synchronized (`W2-F10 = APPROVAL_PENDING`) | Re-run full automated suite post-docs | Final Review Report (`APPROVE` recommendation) |
| `F10-T12` | 12. Owner Approval | Present evidence to owner for explicit sign-off | `F10-T11` | `TASKS.md`, `CHANGELOG.md`, `feature-implementation-plan.md`, F10 reports | Owner approves `W2-F10 = OWNER_APPROVED`, closing Wave 2 (`WAVE-2 -> OWNER_APPROVED`) and unlocking Wave 3 gate | N/A | Owner Approval commit on `dev` |

---

## 11. Testing Strategy (`W2-F10`)

Every test layer below must pass with **zero skipped assertions** before `W2-F10` can reach `APPROVAL_PENDING`:

1. **Static & Type Safety:**
   - `npm run typecheck` (`tsc --noEmit` strict mode -> `exit 0`).
   - `npm run lint` (`eslint "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"` enforcing `no-restricted-imports` domain/screen boundaries and zero `any` -> `exit 0`).
   - `git diff --check` (`exit 0`).
2. **Unit Tests (`tests/unit/features/cashPolicy.test.ts`):**
   - `validateCashAdjustmentInput`: rejects `<= 0` amounts, non-integer paise, invalid `YYYY-MM-DD` dates, non-`CASH` methods (`UPI`, `BANK`, `CARD`), invalid `adjustment_type` / `direction` pairs (per Question 1), and oversized `notes`/`reversalReason`.
   - `computeCashAndChannelSummary`:
     - Proves `AC-CASH-001` exact channel totals (`Cash Received = 5,000`, `Cash Paid = 1,500`, `Cash Balance = 3,500`, `UPI = 3,000`, `Bank = 2,000`, `Card = 1,000`).
     - Proves `AC-CASH-002` exact `FIN-REC-001` separation (`Opening Cash = 1,000`, `Cash Sale = 5,000`, `UPI Sale = 6,000`, `Cash Expense = 1,500`, `Cash Salary Advance = 2,000`, `Paid Bank Salary = 4,000`, `Unpaid Payroll = 3,000` => `Cash Balance = 2,500`, `Operating Surplus = 5,500`, `Cash-Basis Net Profit = 5,500`, `Payable Salaries = 3,000`).
     - Proves date-window vs cumulative `asOfDate` behavior (`Cash Balance` includes prior opening cash & prior days' cash movements while period Cash Received/Paid & P&L stay strictly inside `[startDate, endDate]`).
     - Proves negative cash balance detection flag/warning calculation.
3. **Repository & SQLite Database Tests (`tests/integration/features/cashManagement.test.ts` via `node:sqlite`):**
   - SQLite `CHECK (payment_method = 'CASH')` rejects direct raw SQL attempt to insert `UPI`/`BANK`/`CARD` into `cash_adjustments`.
   - `createCashAdjustment` inserts 1 `cash_adjustments` (`ACTIVE`) + 1 `payment_records` (`source_type = 'CASH_ADJUSTMENT'`, `payment_method = 'CASH'`, `status = 'POSTED'`) atomically.
   - `uq_payrec_source_posted` constraint rejects duplicate posted payment rows.
   - **Transaction & Rollback Tests:** Fault injection or closed-period target error during `Reverse & Replace` rolls back both `cash_adjustments` (`ACTIVE` unchanged) and `payment_records` (`POSTED` unchanged).
   - **Closed Period (`OD-007`) Integration:** Creating an adjustment in a month closed via `ClosedPeriodRepository` fails cleanly; reopening allows adjustment; standalone reversal records `REVERSED` + `reversal_reason` atomically.
   - **Tenant Isolation & Archived Guard (`OD-001`, `ADR-007`):** Cross-business and cross-owner reads/reversals fail with `TenantIsolationError` / `DomainRuleError`; archived business rejects writes while allowing historical ledger reads; composite FK violation rejected by SQLite.
   - **Business Empty-Delete Guard (`OD-001`):** Creating a `cash_adjustment` prevents `deleteBusinessIfEmpty` (`inspectBusinessHistory` detects `cash_adjustments > 0`), routing cleanly to Archive.
4. **Offline Tests:**
   - Physical OPPO A16 in Airplane Mode + Wi-Fi OFF executing all `SCR-17` filters and `SCR-20` Opening Cash / Deposit / Withdrawal / Correction / Reversal flows with zero errors.
5. **UI & Accessibility Checks:**
   - Verify Dark Ledger and Daylight Light contrast (`>= 4.5:1`), `>= 48x48 dp` chips/buttons, Android keyboard avoidance in `SCR-20`, tabular numerals (`tabular-nums`), and prominent `OD-014` exclusion notice.
6. **Mandatory Regression Coverage (`W2-F8`, `W2-F9`, Wave 1 & Early Wave 2):**
   - Zero failures across existing `incomePolicy.test.ts`, `incomeManagement.test.ts`, `expensePolicy.test.ts`, `expenseManagement.test.ts`, `salaryTemplates.test.ts`, `salaryConfiguration.test.ts`, `attendanceManagement.test.ts`, `employeeManagement.test.ts`, `ownerBusinessAndSecurity.test.ts`, `databaseFoundation.test.ts`, `quickCryptoAndStreaming.test.ts`, `streamingAndCrashRecovery.test.ts`, `componentLibraryAndTheme.test.ts`.
   - Cross-check parity: `CashUseCases.getCashAndChannelSummary()` and `IncomeUseCases.getFinRecSummary()` produce **identical** `physicalCashBalancePaise`, `operatingSurplusPaise`, `cashBasisNetProfitPaise`, and `payableSalariesPaise` for any given `(scope, asOfDate, startDate, endDate)`.
7. **Android Release Build & Physical-Device QA (`OPPO A16 CPH2269`, Android `12`):**
   - Clean prebuild + Release `arm64-v8a` APK (`ANDROID_HOME=R:\`) + `adb install --no-streaming -r` upgrade preservation + full offline & multi-business QA + screenshot capture.

---

## 12. Risk Register

| Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|
| **1. `MoneyOverviewScreen` (`SCR-17`) regression breaks existing F8/F9 flows or `testID`s** | **High** | Medium | Preserve all existing F8/F9 props, buttons, and `testID`s (`money-record-income-btn`, `money-record-expense-btn`, etc.); isolate new cash logic inside `src/features/cash/` and pass additive callbacks cleanly. |
| **2. Drift between `IncomeUseCases.getFinRecSummary()` (`SCR-07`) and `CashUseCases.getCashAndChannelSummary()` (`SCR-17`)** | **High** | Medium | Enforce exact parity assertions in `cashManagement.test.ts` comparing both outputs across mixed Cash/UPI/Bank/Card, Expense, Reversal, Advance, Payroll, and Cash Adjustment datasets; delegate/share pure aggregation rules cleanly without breaking F8 `incomePolicy.ts`. |
| **3. Misinterpreting `Physical Cash Balance` (cumulative `<= endDate`) vs period flows (`[startDate, endDate]`)** | **High** | Medium | Explicitly label cumulative KPIs (`As of <endDate>`) separately from window-filtered metrics (`Cash Received`, `Cash Paid`, `Channel In/Out`, `Operating Surplus`, `Cash-Basis Net Profit`) in domain types, UI captions, and unit tests. |
| **4. Double-counting or accidental P&L pollution from `OPENING_BALANCE` / `OWNER_DEPOSIT` / `OWNER_WITHDRAWAL`** | **High** | Low | `cash_adjustments` never writes to `income_transactions` or `expense_transactions`; `computeCashAndChannelSummary` computes P&L strictly from `income_transactions` & `expense_transactions` (`FIN-REC-001`). |
| **5. `OPENING_BALANCE` duplication or unwanted open-month edit schema conflict** | Medium | Medium | Surface Questions 1–2 explicitly to owner *before* implementation; zero migration (`schema v2`) if append + reversal is confirmed. |
| **6. Cross-tenant leakage across Owners or Businesses** | **High** | Low | Enforce `SessionGuard.requireTenantScope()` in every use-case, `(business_id, owner_id)` filters in every SQL query, SQLite composite FKs, and cross-tenant negative integration tests. |
| **7. Closed-period (`OD-007`) bypass on cash adjustments** | **High** | Low | Share exact `closed_periods` check logic inside `SQLiteCashRepository` transactions (`assertPeriodOpen`) and test `CLOSED` vs `REOPENED` months with F9 `ClosedPeriodRepository`. |
| **8. Backup / Restore incompatibility after adding `W2-F10` records** | Medium | Low | All rows reside inside existing v1 schema tables (`cash_adjustments`, `payment_records`) included in `VACUUM INTO` backups and `restore` foreign-key checks; verify backup-table history in `BusinessRepository` & `SecurityAndSettingsUseCases` (already covered). |
| **9. Large ledger aggregation slowdown (`NFR-PERF-001`, `100,000` txns target)** | Medium | Low | Use SQL aggregate `GROUP BY payment_method, direction, source_type` queries leveraging `idx_payrec_biz_date_method` rather than fetching 100k raw rows into JS memory when scale testing, keeping single-screen load fast on OPPO A16. *(Important improvement over scanning all raw rows!)* |
| **10. Android keyboard overlap / `720x1600` (`272` density) clipping on `SCR-20`** | Low | Medium | Reuse proven `ScrollView` + `useKeyboardOverlap` / `BottomSheetModal` patterns verified on OPPO A16 in W2-F4/F5/F8/F9 and validate visually in `F10-T10`. |
| **11. Windows CMake `CLANG_~1.EXE` build failure during Release APK packaging** | Medium | Low | Build using `ANDROID_HOME=R:\` junction cleanly documented in W2-F9 final review (`490` Gradle tasks, zero path-with-spaces bugs). |

---

## 13. Estimated Implementation Complexity

- **Overall Complexity:** **Medium** *(well-bounded because DB tables, composite FKs, indexes, `HISTORICAL_CHILD_TABLES`, workspace reset cleanup, Step 24 UI primitives, and baseline `FIN-REC-001` reconciliation already exist in `0001_initial_mvp_schema.ts` and `src/`).*
- **Scope Sizing Breakdown:**
  - **Domain & Pure Calculators:** 1 new policy module (`cashPolicy.ts`) + 1 comprehensive unit suite (`~10–15` test cases).
  - **Repository & Use Cases:** 1 new repository (`CashRepository.ts`), 1 use-case class (`CashUseCases.ts`), DI wiring (`container.ts`), + 1 thorough multi-table SQLite integration suite (`~12–16` test cases including `AC-CASH-001`, `AC-CASH-002`, `OD-007`, `OD-001`, isolation, rollback, and F8/F9 parity). *(Note: SQLite `GROUP BY` aggregation optimization in `getCashAndChannelSummary` adds minor query complexity to stay scalable.)*
  - **UI & Navigation:** 1 new screen (`CashAdjustmentScreen.tsx` / `SCR-20`), additive enhancements to 1 existing screen (`MoneyOverviewScreen.tsx` / `SCR-17`), minor route additions (`types.ts`, `RootNavigator.tsx`, `WorkspaceShellScreen.tsx`, optional `DashboardScreen.tsx`).
  - **Schema Risk:** `0` migrations if Owner Question 2 selects reversal-only (`v2`); `+1` migration (`v3`) if open-period `UPDATE` / `DELETED` is requested.

---

## 14. Definition of Done (`W2-F10`)

`W2-F10` (`Cash Management`) may be proposed for Final Review (`APPROVAL_PENDING`) **only when all of the following are satisfied and evidenced**:

1. All 6 Unresolved Owner Questions (Section 3) explicitly answered and recorded before implementation.
2. `src/features/cash/` implements clean 5-layer isolation (`domain`, `repositories`, `use-cases`, `screens`) passing `eslint.config.mjs` layer rules with zero `any`.
3. `SCR-20` (`CashAdjustmentScreen`) and `SCR-17` (`MoneyOverviewScreen`) enforce `CASH`-only opening cash & drawer adjustments (`OD-014`), period-filtered channel summaries (`Cash`, `UPI`, `Bank`, `Card`), and `FIN-REC-001` four-metric separation with explicit cash-basis disclaimer.
4. `npm run typecheck`, `npm run lint`, `npm test` (including new unit + integration suites and all existing F1/F3/F4/F5/F5-EXT/F8/F9/DB/Crypto/UI suites), and `git diff --check` exit `0` with zero failures or skipped tests.
5. `AC-CASH-001` and `AC-CASH-002` (including Wave 3 schema compatibility assertions) pass in automated tests.
6. Clean `npx expo prebuild --platform android --clean --no-install` + Release `arm64-v8a` APK builds cleanly with zero iOS targets.
7. Physical-device QA passes on OPPO A16 (`CPH2269`) in offline Airplane Mode, multi-business isolation, Dark Ledger & Daylight themes, with numbered screenshots and zero open high/critical defects.
8. Completion report, Final Review report, `TASKS.md`, `CHANGELOG.md`, and `feature-implementation-plan.md` are synchronized without unauthorized edits to Feature 8, Feature 9, or Wave 3/4 modules.

---

## 15. Owner Approval & Authorization Checklist (`2026-12-04`)

Design decisions `Q1`–`Q6` and implementation authorization were granted by the Project Owner on `2026-12-04`:

- [x] **Q1 (`adjustment_type` Direction & `OPENING_BALANCE` Cardinality):** Lock `OPENING_BALANCE`/`OWNER_DEPOSIT` -> `INFLOW`, `OWNER_WITHDRAWAL` -> `OUTFLOW`, bidirectional `DRAWER_CORRECTION`, and max `1` active `OPENING_BALANCE` per business (reversible/replaceable).
- [x] **Q2 (`cash_adjustments` Mutability):** Controlled reversal / reverse & replace only (matches v1 schema `ACTIVE`/`REVERSED`; zero DB migration, stays on `schema v2`).
- [x] **Q3 (`OD-007` Closed Months on Cash Adjustments):** Mirror `W2-F8`/`W2-F9` — block creates and replacement target dates in `CLOSED` months; allow audited reversal or reopen first.
- [x] **Q4 (`SCR-17` Period Filter & Channel Summary Upgrade):** Default to `Today` (`FR-CASH-002`) with `Today` / `This Month` / `All Time` / `Custom` pills, upgrading `"Income Channels Summary"` to all-source `"Payment Channels Summary"` (In / Out / Net).
- [x] **Q5 (Negative Physical Cash Balance):** Allow negative Physical Cash Balance with a visible warning indicator/banner.
- [x] **Q6 (`DashboardScreen` Quick Action):** Add `Cash Drawer` quick-action button on `SCR-07` in addition to `SCR-17` -> `SCR-20`.
- [x] **Authorization Grant (`2026-12-04`):** Owner authorized marking `W2-F10 = IN_PROGRESS` in [TASKS.md](file:///d:/learning/RUVILO/TASKS.md) and executing `F10-T01`–`F10-T10` plus final review (`APPROVAL_PENDING`).
- [ ] **Final Feature Sign-Off (`F10-T12`):** Explicit owner sign-off transitioning `W2-F10` from `APPROVAL_PENDING` to `OWNER_APPROVED` after evidence review.
