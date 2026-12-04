# RUVILO — Wave 2 Feature 9 (`W2-F9`) Plan Reconciliation Report

- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev`
- **Reviewed Baseline Commit (`HEAD` & `origin/dev`):** `06f5931c00b2b127575a73d95e273119fa054dd3` (`docs(wave-2): record W2-F8 Owner Approval and sync implementation plan`)
- **Governance State:**
  - `W2-F8` (Income Management): `OWNER_APPROVED` (`2026-12-04`)
  - `W2-F9` (Expense Management & Month Closing): `NOT_STARTED` (preserved; implementation NOT started)
  - `W2-F10` (Cash Drawer Management): `NOT_STARTED` (untouched)
- **Review Mode:** Strictly read-only architectural, requirements, schema, Feature 8 compatibility, and risk reconciliation. Zero `src/`, `tests/`, or `TASKS.md` edits made.

---

## 1. Git State & Plan Location Verification

Inspected directly before creating this report:

- **Branch (`git branch --show-current`):** `dev`
- **Local `HEAD` (`git rev-parse HEAD`):** `06f5931c00b2b127575a73d95e273119fa054dd3`
- **Remote `origin/dev` (`git rev-parse origin/dev`):** `06f5931c00b2b127575a73d95e273119fa054dd3` (local and remote synchronized: `0` ahead, `0` behind)
- **Working Tree Prior to Report Creation (`git status --short`, `git diff --stat`, `git diff --check`):** Clean working tree, zero uncommitted modifications, zero untracked files.
- **Prepared Plan Artifact Location:**
  - Confirmed `feature-9-implementation-plan.md` does **not** exist in `D:\learning\RUVILO` (neither tracked nor untracked inside the repository).
  - It exists exclusively as a conversation artifact at `C:\Users\EZHIL SELVAN P\.gemini\antigravity\brain\225aaf84-d914-49b5-ad8d-a7102b5e8cc6\feature-9-implementation-plan.md`.
  - **Recommendation:** Persist or mirror the reconciled plan into `docs/04-planning/` when Feature 9 implementation is authorized if an in-repo planning document is desired alongside this reconciliation report.

---

## 2. Requirements & `AC-EXPENSE` Discrepancy Resolution

Reconciled across:
- [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md) (`FR-EXPENSE-001..003`, `FR-CASH-001..002`, `FR-REPORT-001..004`)
- [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md)
- [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md) (`OD-001`, `OD-007` Option B, `OD-010`, `OD-014` Option A)
- [requirements-traceability.md](file:///d:/learning/RUVILO/docs/01-requirements/requirements-traceability.md) (`BR-009`)
- [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md)
- [wave-1-approval-and-wave-2-readiness-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-1-approval-and-wave-2-readiness-report.md)

### Discrepancy Resolution (`AC-EXPENSE-001..002` vs `AC-EXPENSE-003`)
- **Authoritative Reality:** `AC-EXPENSE-003` does **not** exist anywhere in the specification suite.
  - [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md#L169-L180) defines only **`AC-EXPENSE-001`** (Cash `1,800` Electricity expense reduces `Physical Cash Balance` and increases category expense) and **`AC-EXPENSE-002`** (direct editing/deleting of a payroll-linked expense row is blocked cleanly).
  - [requirements-traceability.md](file:///d:/learning/RUVILO/docs/01-requirements/requirements-traceability.md#L28) (`BR-009`) maps `FR-EXPENSE-001`, `FR-EXPENSE-002`, `FR-EXPENSE-003` -> `US-EXPENSE-001` -> `AC-EXPENSE-001, AC-EXPENSE-002` (`TC-EXPENSE-001`, `TC-EXPENSE-002`, `TC-PERIOD-001`).
  - [wave-1-approval-and-wave-2-readiness-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-1-approval-and-wave-2-readiness-report.md#L201) and [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md#L179) (Section 5 dependency/verification table) both list `AC-EXPENSE-001..002`.
  - [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md#L119) line 119 contains a stale typo (`AC-EXPENSE-001..003`, mirroring line 109's earlier stale `AC-INCOME-001..003`), while `FR-EXPENSE-003`'s acceptance criterion (`Unable to delete a category referenced by existing expenses; archived/disabled for future selection cleanly`) lives inline inside [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md#L606).
- **Resolution Status:** The Feature 9 plan correctly maps **`FR-EXPENSE-001..003`** and **`AC-EXPENSE-001..002`**. Line 119 in `feature-implementation-plan.md` should be corrected during Feature 9 execution (left untouched during this read-only review).

---

## 3. Database Schema & Migration Verification (`PRAGMA user_version = 2`)

Verified directly against [migrations/index.ts](file:///d:/learning/RUVILO/src/database/migrations/index.ts), [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts), [0002_salary_templates.ts](file:///d:/learning/RUVILO/src/database/migrations/0002_salary_templates.ts), [MigrationRunner.ts](file:///d:/learning/RUVILO/src/database/MigrationRunner.ts), [BusinessRepository.ts](file:///d:/learning/RUVILO/src/features/business/repositories/BusinessRepository.ts), and [SecurityAndSettingsUseCases.ts](file:///d:/learning/RUVILO/src/features/settings/use-cases/SecurityAndSettingsUseCases.ts):

| Check Area | Schema / Repo Evidence | Status |
|---|---|---|
| Schema Version | `LATEST_SCHEMA_VERSION = 2` (`0001_initial_mvp_schema`, `0002_salary_templates`) | **No migration required** |
| `expense_categories` | Composite `UNIQUE (id, business_id)`, `UNIQUE (business_id, name)`, `system_code` (`SALARY_PAYMENTS`), `status IN ('ACTIVE','INACTIVE')`, `ON DELETE RESTRICT` | **Verified Ready** |
| `expense_transactions` | `amount_paise > 0`, `payment_method IN ('CASH','UPI','BANK','CARD')`, `status IN ('ACTIVE','REVERSED','DELETED')`, `salary_payment_id`, `reverses_id`, composite FKs `(business_id, owner_id)`, `(category_id, business_id)`, `(salary_payment_id, business_id)`, partial unique index `uq_exp_salary_payment_active`, `idx_exp_biz_date` | **Verified Ready** |
| `payment_records` | `source_type = 'EXPENSE'`, `direction = 'OUTFLOW'`, `status IN ('POSTED','REVERSED')`, partial unique index `uq_payrec_source_posted` (`ON payment_records(source_type, source_id) WHERE status = 'POSTED'`) | **Verified Ready** |
| `closed_periods` | `status IN ('CLOSED','REOPENED')`, `closed_at_utc NOT NULL`, `reopened_at_utc NULL`, `UNIQUE (id, business_id)`, `UNIQUE (business_id, period_month)` | **Verified Ready** |
| `period_unlock_logs` | `action CHECK (action IN ('REOPENED','RECLOSED'))`, `reason NOT NULL`, `acted_at_utc NOT NULL`, composite FK `(closed_period_id, business_id)` | **Verified Ready (Strict Enum Constraint — see Section 5)** |
| `attachments` | `entity_type IN ('INCOME','EXPENSE')`, SHA-256 checksum & byte size, `idx_attach_entity` | **Verified Ready** |
| `OD-001` & Danger Zone Reset | `BusinessRepository.HISTORICAL_CHILD_TABLES` already checks `expense_transactions`, `payment_records`, `closed_periods`, `attachments`; `SecurityAndSettingsUseCases.resetLocalWorkspaceData()` already deletes `period_unlock_logs`, `closed_periods`, `attachments`, `payment_records`, `expense_transactions`, `expense_categories` in valid FK order | **Verified Ready** |

---

## 4. Feature 8 (`W2-F8`) Compatibility & Boundary Review

Verified directly against [container.ts](file:///d:/learning/RUVILO/src/app/container.ts), [eslint.config.mjs](file:///d:/learning/RUVILO/eslint.config.mjs), [IncomeRepository.ts](file:///d:/learning/RUVILO/src/features/income/repositories/IncomeRepository.ts), [IncomeUseCases.ts](file:///d:/learning/RUVILO/src/features/income/use-cases/IncomeUseCases.ts), [AttachmentStorageService.ts](file:///d:/learning/RUVILO/src/features/income/services/AttachmentStorageService.ts), [IncomeFormModal.tsx](file:///d:/learning/RUVILO/src/features/income/components/IncomeFormModal.tsx), [MoneyOverviewScreen.tsx](file:///d:/learning/RUVILO/src/features/income/screens/MoneyOverviewScreen.tsx), [IncomeLedgerScreen.tsx](file:///d:/learning/RUVILO/src/features/income/screens/IncomeLedgerScreen.tsx), [IncomeDetailScreen.tsx](file:///d:/learning/RUVILO/src/features/income/screens/IncomeDetailScreen.tsx), [RootNavigator.tsx](file:///d:/learning/RUVILO/src/navigation/RootNavigator.tsx), and [WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx):

1. **`FIN-REC-001` Compatibility (`IncomeRepository.getFinRecMetrics`):**
   - **Verified Compatible (Zero Feature 8 edits needed):** `getFinRecMetrics` already queries `expense_transactions WHERE business_id = ? AND owner_id = ? AND status = 'ACTIVE'` partitioned into `non_salary_paise` (`salary_payment_id IS NULL`) and `paid_salary_paise` (`salary_payment_id IS NOT NULL`), and computes `Cash Balance` from `payment_records WHERE status = 'POSTED'` (`INFLOW` minus `OUTFLOW`). Feature 9 `OUTFLOW` dual-writes feed `DashboardScreen` and `MoneyOverviewScreen` automatically.
2. **Closed-Period Sync (`IncomeRepository.assertPeriodOpen`):**
   - **Verified Compatible (Zero Feature 8 edits needed):** Feature 8 already checks `closed_periods WHERE business_id = ? AND period_month = ? AND status = 'CLOSED'`. Once `SQLiteClosedPeriodRepository` writes `CLOSED` / `REOPENED` rows, Feature 8's closed-month restrictions (`FR-INCOME-003`, `AC-INCOME-002`) activate and unlock automatically.
3. **ESLint & Feature Boundary Enforcement (`eslint.config.mjs`):**
   - Pure domain modules (`src/**/domain/**/*.ts`) are strictly forbidden from importing `react`, `react-native`, `zustand`, `expo-*`, `@database/*`, `@infra/*`, `@app/*`, `@navigation/*`, or `@features/*/repositories/*`.
   - Screens (`src/features/**/screens/**/*`) cannot import repositories or `@database/*`.
   - **Plan Adjustment Needed for Zero Feature 8 Modification:** The initial Feature 9 plan drafted *"Move/share `AttachmentStorageService.ts`"*. Moving `src/features/income/services/AttachmentStorageService.ts` would modify Feature 8 files (`IncomeUseCases.ts`, `IncomeFormModal.tsx`, `IncomeDetailScreen.tsx`).
     - **Reconciled Strategy:** Leave `src/features/income/services/AttachmentStorageService.ts` **untouched**. Introduce a shared interface/type module (e.g., `src/shared/services/AttachmentStoragePort.ts` or pure types used via `container.ts` dependency injection) that `LocalAttachmentStorageService` satisfies structurally via TypeScript, keeping Feature 8 untouched and `ExpenseUseCases` cleanly decoupled.
4. **Shared Hub Integration Touchpoint (`MoneyOverviewScreen.tsx` / `SCR-17`):**
   - `MoneyOverviewScreen.tsx` currently resides under `src/features/income/screens/MoneyOverviewScreen.tsx`.
   - Wiring Feature 9 navigation/action buttons (`+ Record Expense`, `Expense Ledger`, `Manage Expense Categories`, `Month Close Control -> SCR-21`) and recent/summary visibility into `SCR-17` requires adding navigation callback props and UI triggers to `MoneyOverviewScreen.tsx` + `WorkspaceShellScreen.tsx` (without changing any Feature 8 Income logic). This integration touchpoint is explicitly flagged for owner confirmation below.

---

## 5. Step 3 Plan Checklist & Step 5 Financial / Architectural Risk Register

### Plan Review Summary (All 15 Alignment Areas Checked)
- Offline-first SQLite / SQLCipher (`TransactionManager.runInTransaction` with `BEGIN IMMEDIATE`), integer `MoneyPaise` (`> 0`), `BusinessDate` (`YYYY-MM-DD`) and `PeriodMonth` (`YYYY-MM`), `SessionGuard.requireTenantScope()`, parameterized SQL (`?`), `OD-001` archived-business lock, `CategoryRepository` `SALARY_PAYMENTS` rename/disable guard, and `NodeSQLiteConnection` + unit/device QA parity all align cleanly with approved architecture (`database-design.md`, `financial-data-design.md`, `payroll-and-advance-design.md`, `test-strategy.md`).

### Critical Risks & Invariants Confirmed
1. **`period_unlock_logs` CHECK Constraint on Initial Month Close:** `period_unlock_logs.action` only allows `'REOPENED'` and `'RECLOSED'`. Initial close (`INSERT INTO closed_periods ... status = 'CLOSED'`) **must NOT** insert into `period_unlock_logs`; only `CLOSED -> REOPENED` (`'REOPENED'`) and `REOPENED -> CLOSED` (`'RECLOSED'`) write audit rows. Closing an already `CLOSED` month or reopening an unclosed / already `REOPENED` month inside `BEGIN IMMEDIATE` must reject cleanly.
2. **Payroll-Linked Row Precedence (`FR-EXPENSE-002` / `AC-EXPENSE-002`):** `SQLiteExpenseRepository` must check `salary_payment_id IS NOT NULL` **before** closed-period checks on `updateExpense`, `deleteExpense`, and `reverseExpense`, rejecting direct mutation/reversal cleanly even inside an open or reopened period (payroll reversals belong exclusively to Wave 3 Payroll).
3. **`SALARY_PAYMENTS` System Category Protection (`FR-EXPENSE-003`):** `validateExpenseInput` and `SQLiteExpenseRepository.createExpense`/`updateExpense` must reject selecting `system_code = 'SALARY_PAYMENTS'` for manual expenses (filtering it out of `ExpenseFormModal` dropdowns while keeping it visible/protected in category management).
4. **Reversal Accounting Without `uq_payrec_source_posted` Collision:** Consistent with Feature 8 `IncomeRepository`, `reverseExpense` marks `expense_transactions.status = 'REVERSED'` and marks the linked `payment_records` row `status = 'REVERSED'` (`changes === 1` verified) rather than inserting a second `POSTED` row—avoiding index collisions and preventing double-counting in `Cash Balance`, `Operating Surplus`, and `Cash-Basis Net Profit`.
5. **Cross-Period Target Validation on Edit & `Reverse & Replace`:** Updating an open-period expense's `transactionDate` into a `CLOSED` month—or creating the replacement row in `Reverse & Replace` inside another `CLOSED` month—must both be rejected by `assertPeriodOpen` inside `BEGIN IMMEDIATE`.
6. **Atomic Dual-Write & Post-Commit File Hygiene:** `payment_records` updates/deletes/reversals must check `changes === 0` to abort cleanly if no matching `POSTED` ledger row exists; attachment replacement/removal deletes old files strictly **after** commit, and `rollback` removes only newly staged files.
7. **Tenant-Authorized Attachment Verification (`verifyExpenseAttachment`):** Must run a strict SQLite join (`business_id`, `owner_id`, `entity_type = 'EXPENSE'`, `status != 'DELETED'`) before any filesystem read/hash (`0` FS calls on cross-tenant / missing rows).
8. **Out-of-Scope Guardrails:** Feature 10 (`src/features/cash/`, `cash_adjustments`, `SCR-20`) and Wave 3 Payroll payouts (`salary_payments`) remain strictly untouched.

---

## 6. Decisions Requiring Owner Confirmation Before Implementation Starts

1. **`SCR-18` / `SCR-19` Screen Topology (Parallel Feature 8 Parity vs Unified Ledger):**
   - `screen-inventory.md` / `navigation-architecture.md` sketched `SCR-18` as a combined `Income / Expense Ledger & Form`, whereas Feature 8 shipped dedicated `IncomeLedgerScreen` (`SCR-18`) and `IncomeDetailScreen` (`SCR-19`).
   - **Recommended Plan Choice:** Keep Feature 8's `IncomeLedgerScreen` and `IncomeDetailScreen` untouched and ship parallel `ExpenseLedgerScreen` (`SCR-18 Expenses`), `ExpenseDetailScreen` (`SCR-19 Expenses`), and `ClosedPeriodsScreen` (`SCR-21`) wired from `MoneyOverviewScreen` (`SCR-17`).
2. **`MoneyOverviewScreen.tsx` (`SCR-17`) & `DashboardScreen.tsx` Wiring Authorization:**
   - Confirm authorization to add Feature 9 navigation buttons/summary rows (`+ Record Expense`, `Expense Ledger`, `Manage Expense Categories`, `Month Close Control -> SCR-21`) into `MoneyOverviewScreen.tsx` (located under `src/features/income/screens/`) and an optional `+ Expense` quick action into `DashboardScreen.tsx`, strictly without modifying any Feature 8 Income business rules or `IncomeRepository.ts`.
3. **Zero-Edit Attachment Port (`AttachmentStoragePort`) vs Moving Feature 8's File:**
   - **Recommended Plan Choice:** Leave `src/features/income/services/AttachmentStorageService.ts` untouched and inject it into `ExpenseUseCases` via a shared TypeScript interface (`AttachmentStoragePort`) in `container.ts`.

---

## 7. Readiness Gate Recommendation

- **Governance Verification:** `W2-F8 = OWNER_APPROVED`, `W2-F9 = NOT_STARTED`, `W2-F10 = NOT_STARTED`.
- **Gate Determination:** **`READY_FOR_OWNER_IMPLEMENTATION_AUTHORIZATION`**
  *(Contingent solely on the owner's explicit confirmation of the three lightweight design decisions in Section 6 and explicit authorization to change `W2-F9` to `IN_PROGRESS` and begin implementation.)*
