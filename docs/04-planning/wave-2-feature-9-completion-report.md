# RUVILO — Wave 2 Feature 9 (Expense Management & Month Closing) Completion Report

- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev`
- **Task ID & Status:** `W2-F9` -> **`OWNER_APPROVED`** (`2026-12-04`; Owner Authorized Start `2026-12-04`)
- **Preserved Governance:** `W2-F3` (`OWNER_APPROVED`), `W2-F4` (`OWNER_APPROVED`), `W2-F5` (`OWNER_APPROVED`), `W2-F5-EXT` (`OWNER_APPROVED`), `W2-F8` (`OWNER_APPROVED`), `W2-F10` (`NOT_STARTED`), `WAVE-1` (`OWNER_APPROVED`), `WAVE-2` (`IN_PROGRESS`), `TASK-004` (`REVIEW`), `STEP-7.7` (`DEFERRED`), `PHASE-4` (`IN_PROGRESS`)

---

## 1. Implemented Scope

Implemented offline-first **Wave 2 Feature 9 — Expense Management & Month Closing (`SCR-17`, `SCR-18`, `SCR-19`, `SCR-21`)** strictly isolated per active `(owner_id, business_id)` tenant, preserving Feature 8 Income logic and leaving Feature 10 (`src/features/cash/`, `SCR-20`) untouched:

- **Expense Domain & Shared Attachment Port (`FR-EXPENSE-001..003`):**
  - Added pure TypeScript policy module [expensePolicy.ts](file:///d:/learning/RUVILO/src/features/expenses/domain/expensePolicy.ts) enforcing integer minor-unit `MoneyPaise` (`amountPaise > 0`), valid `BusinessDate` (`YYYY-MM-DD`) and `PeriodMonth` (`YYYY-MM`), payment method normalization (`CASH`, `UPI`, `BANK`, `CARD`), bounded optional `vendorName` / `description`, mandatory `OD-007` reversal/unlock audit reasons, protection against manual selection of `SALARY_PAYMENTS`, and pre-period immutability checks on payroll-linked rows (`salaryPaymentId !== null`).
  - Defined structural shared interface [AttachmentStoragePort.ts](file:///d:/learning/RUVILO/src/shared/services/AttachmentStoragePort.ts) satisfied by Feature 8's untouched [AttachmentStorageService.ts](file:///d:/learning/RUVILO/src/features/income/services/AttachmentStorageService.ts) and injected via [container.ts](file:///d:/learning/RUVILO/src/app/container.ts).
- **Atomic Expense Ledger Dual-Write & Payroll Protection (`AC-EXPENSE-001`, `AC-EXPENSE-002`, `FIN-REC-001`):**
  - Added [ExpenseRepository.ts](file:///d:/learning/RUVILO/src/features/expenses/repositories/ExpenseRepository.ts) (`SQLiteExpenseRepository`) and [ExpenseUseCases.ts](file:///d:/learning/RUVILO/src/features/expenses/use-cases/ExpenseUseCases.ts) performing `BEGIN IMMEDIATE` atomic dual-writes across `expense_transactions`, `payment_records` (`source_type = 'EXPENSE'`, `direction = 'OUTFLOW'`, `status = 'POSTED'`), and `attachments` (`entity_type = 'EXPENSE'`).
  - Only `CASH` outflows affect `Physical Cash Balance`, while `UPI`, `BANK`, and `CARD` outflows affect channel net balances, `Operating Surplus`, and `Cash-Basis Net Profit` without disturbing physical drawer cash.
  - Enforces `salary_payment_id IS NULL` before closed-period checks on `updateExpense`, `deleteExpense`, and `reverseExpense`, rejecting direct mutation/reversal cleanly while keeping payroll-linked entries visible in ledger queries and `FIN-REC-001` paid salary metrics.
  - Preserves non-blocking receipt fallback warnings, post-commit deletion of superseded receipt files, rollback cleanup of staged files, and strict SQLite pre-FS tenant authorization in `verifyExpenseAttachment()`.
- **Explicit Month Closing & Controlled Unlock Audit (`OD-007` Option B):**
  - Added [ClosedPeriodRepository.ts](file:///d:/learning/RUVILO/src/features/expenses/repositories/ClosedPeriodRepository.ts) (`SQLiteClosedPeriodRepository`) and [PeriodClosingUseCases.ts](file:///d:/learning/RUVILO/src/features/expenses/use-cases/PeriodClosingUseCases.ts).
  - Months default to open; viewing or exporting reports never creates a `closed_periods` record.
  - Initial `closeMonth` inserts `closed_periods` (`status = 'CLOSED'`) **without** inserting into `period_unlock_logs` (respecting `CHECK (action IN ('REOPENED', 'RECLOSED'))`).
  - `reopenMonth` requires an explicit non-empty audit reason, sets `status = 'REOPENED'`, and records `'REOPENED'` in `period_unlock_logs`. Subsequent `closeMonth` transitions `REOPENED -> CLOSED` and logs `'RECLOSED'`, preserving full chronological history across repeated close/reopen cycles.
  - Closed months lock direct creates, edits, deletes, and cross-month date moves across **both** Feature 8 Income and Feature 9 Expenses while permitting auditable `Reverse` and `Reverse & Replace` (linking `reverses_id` into open replacement periods).
- **Screens, Navigation & Integration (`SCR-17`, `SCR-18`, `SCR-19`, `SCR-21`):**
  - Added [ExpenseFormModal.tsx](file:///d:/learning/RUVILO/src/features/expenses/components/ExpenseFormModal.tsx) (excluding `SALARY_PAYMENTS` from manual selection), [ExpenseLedgerScreen.tsx](file:///d:/learning/RUVILO/src/features/expenses/screens/ExpenseLedgerScreen.tsx) (`SCR-18`), [ExpenseDetailScreen.tsx](file:///d:/learning/RUVILO/src/features/expenses/screens/ExpenseDetailScreen.tsx) (`SCR-19`), and [ClosedPeriodsScreen.tsx](file:///d:/learning/RUVILO/src/features/expenses/screens/ClosedPeriodsScreen.tsx) (`SCR-21`), leaving Feature 8's `IncomeLedgerScreen` and `IncomeDetailScreen` unchanged.
  - Registered `ExpenseLedger`, `ExpenseDetail`, and `ClosedPeriods` in [types.ts](file:///d:/learning/RUVILO/src/navigation/types.ts), [RootNavigator.tsx](file:///d:/learning/RUVILO/src/navigation/RootNavigator.tsx), and [WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx).
  - Added Expense & Month Close controls + protected Expense Category manager (`Salary Payments` badged `Protected`) + `Recent Expense Entries` to [MoneyOverviewScreen.tsx](file:///d:/learning/RUVILO/src/features/income/screens/MoneyOverviewScreen.tsx) (`SCR-17`) and `+ Record Expense` quick action to [DashboardScreen.tsx](file:///d:/learning/RUVILO/src/features/dashboard/screens/DashboardScreen.tsx), keeping all existing Income logic intact.

---

## 2. Database Schema and Migration Decision

- **Decision:** **No schema migration created** (`PRAGMA user_version` remains at `2`).
- **Verification ([0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts)):** `expense_categories`, `expense_transactions`, `payment_records`, `closed_periods`, `period_unlock_logs`, and `attachments` already define all required tables, `amount_paise > 0` checks, composite tenant FKs, partial unique indexes (`uq_exp_salary_payment_active`, `uq_payrec_source_posted`), and `period_unlock_logs.action CHECK (action IN ('REOPENED', 'RECLOSED'))`.

---

## 3. Files Created and Modified

- **Created:**
  - [AttachmentStoragePort.ts](file:///d:/learning/RUVILO/src/shared/services/AttachmentStoragePort.ts)
  - [expensePolicy.ts](file:///d:/learning/RUVILO/src/features/expenses/domain/expensePolicy.ts)
  - [ExpenseRepository.ts](file:///d:/learning/RUVILO/src/features/expenses/repositories/ExpenseRepository.ts)
  - [ClosedPeriodRepository.ts](file:///d:/learning/RUVILO/src/features/expenses/repositories/ClosedPeriodRepository.ts)
  - [ExpenseUseCases.ts](file:///d:/learning/RUVILO/src/features/expenses/use-cases/ExpenseUseCases.ts)
  - [PeriodClosingUseCases.ts](file:///d:/learning/RUVILO/src/features/expenses/use-cases/PeriodClosingUseCases.ts)
  - [ExpenseFormModal.tsx](file:///d:/learning/RUVILO/src/features/expenses/components/ExpenseFormModal.tsx)
  - [ExpenseLedgerScreen.tsx](file:///d:/learning/RUVILO/src/features/expenses/screens/ExpenseLedgerScreen.tsx)
  - [ExpenseDetailScreen.tsx](file:///d:/learning/RUVILO/src/features/expenses/screens/ExpenseDetailScreen.tsx)
  - [ClosedPeriodsScreen.tsx](file:///d:/learning/RUVILO/src/features/expenses/screens/ClosedPeriodsScreen.tsx)
  - [expensePolicy.test.ts](file:///d:/learning/RUVILO/tests/unit/features/expensePolicy.test.ts)
  - [expenseManagement.test.ts](file:///d:/learning/RUVILO/tests/integration/features/expenseManagement.test.ts)
  - [wave-2-feature-9-plan-reconciliation-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-9-plan-reconciliation-report.md)
  - [wave-2-feature-9-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-9-completion-report.md)
  - [wave-2-feature-9-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-9-final-review-report.md)
- **Modified:**
  - [container.ts](file:///d:/learning/RUVILO/src/app/container.ts)
  - [types.ts](file:///d:/learning/RUVILO/src/navigation/types.ts), [RootNavigator.tsx](file:///d:/learning/RUVILO/src/navigation/RootNavigator.tsx), [WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx)
  - [MoneyOverviewScreen.tsx](file:///d:/learning/RUVILO/src/features/income/screens/MoneyOverviewScreen.tsx), [DashboardScreen.tsx](file:///d:/learning/RUVILO/src/features/dashboard/screens/DashboardScreen.tsx)
  - [TASKS.md](file:///d:/learning/RUVILO/TASKS.md), [CHANGELOG.md](file:///d:/learning/RUVILO/CHANGELOG.md), [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md)
