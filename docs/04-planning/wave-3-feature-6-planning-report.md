# RUVILO — Wave 3 Feature 6 (`Salary Advance`) Implementation Authorization Proposal (`W3-F6`)

- **Document Type:** Implementation Authorization Proposal & Technical Plan (Governance Review Only — Zero Implementation Started)
- **Feature:** `W3-F6` — Wave 3, Feature 6: **Salary Advance** (`src/features/advances/`)
- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev` (`472b423e241bd182529c66d22aee7d8e7f1e365f`)
- **Governance Status:** **`W3-F6 = APPROVAL_PENDING / NOT_STARTED / NOT_AUTHORIZED`**
- **Wave Context:** `WAVE-2 = COMPLETED / OWNER_APPROVED (2026-12-04)` *(all `6` deferred QA items explicitly preserved open)* · `W3-Q1`–`W3-Q10 = OWNER_APPROVED — Option A (2026-12-04)` · `Schema v3 = Planned for W3-F7 only; NOT implemented` · `W3-F7 = NOT_STARTED / NOT_AUTHORIZED` *(blocked on `W3-F6`)* · `WAVE-3 = NOT_STARTED / NOT_AUTHORIZED` · `WAVE-4 = NOT_STARTED / NOT_AUTHORIZED`

---

## 1. Feature Overview & Authorization Gate

**Salary Advance (`W3-F6`)** is the first of two modules in **Wave 3 (Compensation & Financial Closing)**. It enables business owners to issue offline cash or digital (`CASH`, `UPI`, `BANK`, `CARD`) salary advances to employees prior to payday, manage multiple concurrent open advances per employee (`OD-004`), accept partial or full manual advance repayments, expose atomic payroll-deduction primitives (`FR-ADVANCE-003`) for downstream `W3-F7`, maintain an immutable repayment audit trail, and reflect liquidity inflows/outflows in `payment_records` **without distorting Business P&L expenses or Cash-Basis Net Profit (`FIN-REC-001`)**.

- **Authorization Status:** This proposal is submitted for **Project Owner explicit implementation authorization (`APPROVAL_PENDING`)**. Zero `W3-F6` application files, test files, navigation routes, or UI hooks have been written.
- **Database Migration Requirement:** **Zero migrations (`schema v2`)**. All tables (`salary_advances`, `advance_repayments`, `payment_records`, `closed_periods`) and uniqueness/FK constraints already exist in [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts).

---

## 2. Requirements & Authoritative Traceability

Per [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md), [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md), [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md), [payroll-and-advance-design.md](file:///d:/learning/RUVILO/docs/02-architecture/payroll-and-advance-design.md), and [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md):

| Requirement / Rule ID | Title & Scope | Proposed `W3-F6` Coverage |
|---|---|---|
| **`FR-ADVANCE-001`** (`P0`) | Issue Salary Advance | Record positive `advance_amount_paise`, `issue_date`, `payment_method` (`CASH \| UPI \| BANK \| CARD`), optional `notes`; allow multiple concurrent open advances per employee (`OD-004`); write `salary_advances` (`CREATED`) + `payment_records` (`SALARY_ADVANCE`, `OUTFLOW`); never write `expense_transactions`. |
| **`FR-ADVANCE-002`** (`P0`) | Manual Advance Repayment | Validate `0 < amount_paise <= outstanding_paise`; atomically insert `advance_repayments` (`MANUAL`, `APPLIED`), increment `repaid_amount_paise`, decrement `outstanding_paise`, transition status (`PARTIALLY_REPAID` / `FULLY_REPAID`), and insert `payment_records` (`ADVANCE_REPAYMENT`, `INFLOW`). Reject over-repayments. |
| **`FR-ADVANCE-003`** (`P0`) | Payroll Deduction Primitive | Expose open-advance query + atomic `applyPayrollAdvanceDeductionsTx(...)` repository/policy contract writing `advance_repayments` (`PAYROLL_DEDUCTION`, `(payroll_item_id, salary_advance_id)` guarded by `uq_adv_rep_payroll_applied`) and updating `salary_advances` without posting to `payment_records` — ready for `W3-F7` consumption without circular dependencies. |
| **`FR-ADVANCE-004`** (`P0`) | Advance Balance & Ledger View | Display employee-scoped and business-wide open/settled advances + chronological repayments (`MANUAL` & `PAYROLL_DEDUCTION`), enforcing `outstanding_paise === advance_amount_paise - SUM(APPLIED repayments)`. |
| **`AC-ADVANCE-001`..`003`** | End-to-End Acceptance Criteria | `AC-ADVANCE-001` (Cash advance lowers Physical Cash without touching Operating Surplus/Net Profit), `AC-ADVANCE-002` (UPI partial manual repayment reduces balance & blocks over-repayment), `AC-ADVANCE-003` (`PAYROLL_DEDUCTION` primitive & `uq_adv_rep_payroll_applied` duplicate-deduction protection). |
| **`FIN-REC-001` & `ADR-009`** | Cash vs P&L Separation | `SALARY_ADVANCE` (`OUTFLOW`) and `ADVANCE_REPAYMENT` (`INFLOW`) update `Cash` / `UPI` / `Bank` / `Card` balances strictly via `payment_records`, excluded from Operating Surplus and Cash-Basis Net Profit. |

---

## 3. Approved Owner Decisions (`W3-Q1`–`W3-Q4` Locked Option A)

Per [wave-3-readiness-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-readiness-assessment.md) §2.1 (all 4 Option A decisions validated):

1. **`W3-Q1` — Closed Month Protection (`OD-007` Option A):** Creating new `salary_advances` or manual `advance_repayments` whose `issue_date` / `repayment_date` falls in a `CLOSED` month (`closed_periods`) is **blocked**, directing the owner to reopen the period in `ClosedPeriodsScreen` (`SCR-21`). Audited reversal/cancellation flows carry mandatory audit metadata.
2. **`W3-Q2` — Advance Cancellation & Reversal (`OWNER_APPROVED — Option A`):** Standalone cancellation (`CREATED -> CANCELLED`) is allowed **only when zero repayments exist (`repaid_amount_paise === 0`)**; inside one transaction it transitions `salary_advances.status = 'CANCELLED'` and creates/marks the corresponding `payment_records` row (`REVERSED`) with a mandatory `reversalReason` (`>= 3` chars) so cash drawer balances remain accurate on `schema v2` without adding a schema migration. `repayment_source = 'PAYROLL_DEDUCTION'` rows are locked from manual reversal outside `W3-F7` payroll reversal. Manual `MANUAL` repayment reversals restore `repaid_amount_paise`, `outstanding_paise`, `salary_advances.status`, and reverse the linked `payment_records` row (`uq_payrec_source_posted`).
3. **`W3-Q3` — Inactive Staff & Negative Cash (`Option A`):**
   - Issuing a **new** advance to an `INACTIVE` employee is **blocked** (`FR-ADVANCE-001` / employee deactivation rule).
   - Recording **manual repayment** or viewing/reversing existing open advances for an `INACTIVE` employee remains **permitted** until settled (`FR-EMPLOYEE-003`).
   - Issuing a `CASH` advance when `Physical Cash Balance < amount_paise` displays a clear **non-blocking confirmation warning** and records cleanly if confirmed (matching `W2-F10` / `W2-F9` negative-cash UX policy).
4. **`W3-Q4` — `SCR-13` Entry Navigation Scope (`Option A`):** `SalaryAdvanceLedgerScreen` (`SCR-13`) accepts optional `{ employeeId?: string }` route params — acting as an employee-scoped advance ledger when opened from `EmployeeProfileScreen` (`SCR-10`) and a business-wide Advances Hub (with employee picker filter + business total open advances KPI) when opened from `DashboardScreen` (`SCR-07` `Issue Advance` quick action) or `EmployeeDirectoryScreen` (`SCR-09`).

---

## 4. Architecture & Wave 2 Integration Analysis

Verified directly against existing `src/` modules:

| Existing Module / File | Existing Integration Point | `W3-F6` Compatibility Behavior |
|---|---|---|
| [EmployeeRepository.ts](file:///d:/learning/RUVILO/src/features/employees/repositories/EmployeeRepository.ts#L432-L441) | Already queries `salary_advances` (`status IN ('CREATED', 'PARTIALLY_REPAID') AND outstanding_paise > 0`) to populate `openAdvanceCount` & `openAdvanceTotalPaise`. | Automatically reflects real open advance counts/totals once `W3-F6` inserts/settles rows. |
| [EmployeeProfileScreen.tsx](file:///d:/learning/RUVILO/src/features/employees/screens/EmployeeProfileScreen.tsx#L310-L315) | Renders employee `Open Advances` card (`SCR-10`). | Needs navigation action/CTA wiring (`EmployeeProfile` -> `SalaryAdvanceLedger` `{ employeeId }`). |
| [CashRepository.ts](file:///d:/learning/RUVILO/src/features/cash/repositories/CashRepository.ts#L571-L645) | Already aggregates `SALARY_ADVANCE` (`OUTFLOW`) into `advanceCashOutflowsPaise` and `ADVANCE_REPAYMENT` (`INFLOW`) into `advanceRepaymentCashInflowsPaise` across `CASH`/`UPI`/`BANK`/`CARD` while excluding both from P&L (`FIN-REC-001`). | Zero changes needed in `CashRepository`; dual-writes in `AdvanceRepository` feed `SCR-17` automatically. |
| [ClosedPeriodRepository.ts](file:///d:/learning/RUVILO/src/features/expenses/repositories/ClosedPeriodRepository.ts) | Queries `closed_periods` (`status = 'CLOSED'`) by `(business_id, period_month)`. | Reused directly (or inside transaction) by `AdvanceUseCases` / `AdvanceRepository` for `OD-007` check. |
| [BusinessRepository.ts](file:///d:/learning/RUVILO/src/database/repositories/BusinessRepository.ts#L119-L129) | `HISTORICAL_CHILD_TABLES` checks `employees` & `payment_records` before allowing delete (`OD-001`). | `W3-F6` respects `businesses.status === 'ARCHIVED'` read-only enforcement. |
| [SecurityAndSettingsUseCases.ts](file:///d:/learning/RUVILO/src/features/settings/use-cases/SecurityAndSettingsUseCases.ts#L326-L355) | `resetLocalWorkspaceData` deletes `advance_repayments` and `salary_advances` in FK-safe order. | Already compatible; no changes required. |
| `W3-F7` Forward Boundary | Future Payroll Finalization (`FR-ADVANCE-003`) & Payroll Reversal. | `W3-F6` exports clean domain allocation helper (`allocateAdvanceDeductionsFifo`) and transactional `applyPayrollDeductionTx` / `reversePayrollDeductionTx` primitives ready for `W3-F7` without circular module imports. |

---

## 5. UI/UX & Navigation Plan (`SCR-13`)

Aligned with [screen-inventory.md](file:///d:/learning/RUVILO/docs/03-ui-ux/screen-inventory.md), [wireframes.md](file:///d:/learning/RUVILO/docs/03-ui-ux/wireframes.md), and Step 24 design tokens (`Dark Ledger` & `Daylight Light`):

### Navigation Changes (Proposed Only)
1. [types.ts](file:///d:/learning/RUVILO/src/navigation/types.ts): Add `SalaryAdvanceLedger: { employeeId?: string } | undefined` to `RootStackParamList`.
2. [RootNavigator.tsx](file:///d:/learning/RUVILO/src/navigation/RootNavigator.tsx): Register `<Stack.Screen name="SalaryAdvanceLedger" component={SalaryAdvanceLedgerScreen} />`.
3. **Entry Points (`W3-Q4` Option A):**
   - `EmployeeProfileScreen.tsx` (`SCR-10`): Tap action on `Open Advances` card / `"Manage Advances"` button -> `SalaryAdvanceLedger` with `{ employeeId }`.
   - `EmployeeDirectoryScreen.tsx` (`SCR-09`) & [WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx): `"Salary Advances"` quick button -> `SalaryAdvanceLedger` (`{}`).
   - `DashboardScreen.tsx` (`SCR-07`): Wire `"Issue Advance"` / advance shortcut if surfaced to `SalaryAdvanceLedger`.

### `SalaryAdvanceLedgerScreen` (`SCR-13`) Layout & States
- **Header & Business Context:** Back button (`<- Salary Advances`), active business name + currency badge, optional `"Filtered: <Employee Name>"` chip with `"All Staff"` reset toggle when entered from `SCR-10`.
- **Summary Strip (`MetricCard`):** Total Open Advances (`₹`), Active Advance Count, Total Repaid (`₹`) across active business or scoped employee, plus `Archived` read-only banner (`OD-001`) if applicable.
- **Filter Chips (`>= 48 dp`):** `Open` | `Settled` | `Cancelled / Reversed` | `All` + Employee filter selector in hub mode.
- **Primary CTA (`!isArchivedBusiness`):** `+ Issue Advance` opening `BottomSheetModal` (Employee selector enforcing active staff per `W3-Q3`, `CurrencyInput` amount `> 0`, `DatePickerField` defaulting today, `PaymentMethod` `Cash | UPI | Bank | Card` chips `>= 48 dp`, optional `notes` `<= 240` chars, non-blocking low-cash warning if `CASH` exceeds current drawer balance).
- **Advance Cards & Repayment Timeline (`ListCard`):** Each advance renders original amount, issue date, method pill, repaid vs outstanding bar/amounts (`Advance − Repaid = Outstanding`), `StatusPill`, and expandable or `BottomSheetModal` chronological repayment rows (`MANUAL` vs `PAYROLL_DEDUCTION` + `payment_records` badge).
- **Row Actions (`!isArchivedBusiness`):**
  - `Record Repayment` (when `outstanding_paise > 0` — allowed even for `INACTIVE` staff per `W3-Q3`): opens repayment sheet (`CurrencyInput` prefilled or editable `<= outstanding_paise` with quick `"Full Balance"` pill, `DatePickerField`, `PaymentMethod`, optional notes).
  - `Cancel Advance` (only when `status === 'CREATED' && repaid_amount_paise === 0` per `W3-Q2`): opens `ConfirmationModal` requiring `reversalReason`.
  - `Reverse Manual Repayment` (only on `repayment_source === 'MANUAL' && status === 'APPLIED'`): opens `ConfirmationModal` requiring `reversalReason`; `PAYROLL_DEDUCTION` rows display locked badge `"Managed by Payroll (SCR-15)"`.
- **States:** `LoadingSkeleton`, `EmptyState` (`"No Salary Advances"` + `"+ Issue Advance"` CTA), `ToastBanner` feedback, keyboard-aware forms (`useKeyboardOverlap` / `ScrollView`), and `100%` offline persistence.

---

## 6. Database & Transaction Plan (`schema v2` — Zero Migration)

Verified against [0001_initial_mvp_schema.ts](file:///d:/learning/RUVILO/src/database/migrations/0001_initial_mvp_schema.ts#L317-L357):

1. **`salary_advances`:** `id`, `business_id`, `owner_id`, `employee_id`, `issue_date`, `payment_method` (`CASH | UPI | BANK | CARD`), `advance_amount_paise (> 0)`, `repaid_amount_paise (>= 0)`, `outstanding_paise (>= 0)`, `status` (`CREATED | PARTIALLY_REPAID | FULLY_REPAID | CANCELLED | REVERSED`), `notes`, `created_at_utc`, `updated_at_utc`; composite FK `(employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `idx_adv_emp_status (business_id, employee_id, status)`.
2. **`advance_repayments`:** `id`, `business_id`, `salary_advance_id`, `payroll_item_id (NULL)`, `repayment_source` (`MANUAL | PAYROLL_DEDUCTION`), `repayment_date`, `payment_method`, `amount_paise (> 0)`, `status` (`APPLIED | REVERSED`), `reversed_at_utc`, `reversal_reason`, `reverses_id`, `notes`, `created_at_utc`; composite FKs to `salary_advances(id, business_id)` & `payroll_items(id, business_id)`; partial unique index `uq_adv_rep_payroll_applied ON advance_repayments(payroll_item_id, salary_advance_id) WHERE payroll_item_id IS NOT NULL AND status = 'APPLIED'`.
3. **`payment_records`:** Atomic dual-write (`source_type = 'SALARY_ADVANCE'` `OUTFLOW`; `source_type = 'ADVANCE_REPAYMENT'` `INFLOW` for `MANUAL` repayments only), unique `uq_payrec_source_posted`.
4. **Atomic Transaction Boundaries (`TransactionManager.runInTransaction()` / `BEGIN IMMEDIATE`):**
   - `issueAdvance`: Verify `(owner_id, business_id)` active (`!ARCHIVED`), verify employee belongs to `(owner_id, business_id)` & `status === 'ACTIVE'`, verify `issue_date` month is not `CLOSED` (`OD-007`), `INSERT INTO salary_advances`, `INSERT INTO payment_records` (`SALARY_ADVANCE`, `OUTFLOW`).
   - `recordManualRepayment`: Verify `!ARCHIVED`, fetch `salary_advances` row (`CREATED | PARTIALLY_REPAID`), assert `0 < amount_paise <= outstanding_paise`, verify `repayment_date` month is not `CLOSED` (`OD-007`), `INSERT INTO advance_repayments` (`MANUAL`, `APPLIED`), `UPDATE salary_advances` (`repaid_amount_paise += amount`, `outstanding_paise -= amount`, `status`), `INSERT INTO payment_records` (`ADVANCE_REPAYMENT`, `INFLOW`).
   - `cancelAdvance`: Verify `!ARCHIVED`, assert `status === 'CREATED' && repaid_amount_paise === 0`, update `salary_advances.status = 'CANCELLED'`, update/append `payment_records` reversal (`status = 'REVERSED'`, `reversed_at_utc`, `reversal_reason`).
   - `reverseManualRepayment`: Verify `!ARCHIVED`, assert `repayment_source === 'MANUAL' && status === 'APPLIED'`, mark `advance_repayments` `REVERSED`, recompute `repaid_amount_paise` / `outstanding_paise` / `salary_advances.status` from `SUM(APPLIED)`, mark linked `payment_records` row `REVERSED`.
   - `applyPayrollDeductionTx` *(called inside `W3-F7` finalization transaction)*: Insert `PAYROLL_DEDUCTION` repayment guarded by `uq_adv_rep_payroll_applied`, update `salary_advances` balance/status, never touch `payment_records`.

---

## 7. Application Architecture (`ADR-006` Five-Layer Modular Structure)

Proposed file layout under `src/features/advances/` (not yet created):

- `src/features/advances/domain/advancePolicy.ts` — Pure validation, status derivation (`deriveAdvanceStatus`), balance invariant checks (`assertAdvanceBalanceInvariant`), FIFO allocation helper (`allocateAdvanceDeductionsFifo`), over-repayment / zero-repaid cancel / closed-month policy rules.
- `src/features/advances/repositories/AdvanceRepository.ts` — `SQLiteAdvanceRepository` extending `BaseRepository` with tenant-scoped `listAdvances`, `getAdvanceDetail`, `getAdvanceSummary`, `insertAdvanceWithPaymentRecord`, `applyManualRepaymentWithPaymentRecord`, `cancelZeroRepaidAdvance`, `reverseManualRepaymentWithPaymentRecord`, and transactional `W3-F7` helpers (`listOpenAdvancesForEmployeeTx`, `applyPayrollDeductionTx`).
- `src/features/advances/use-cases/AdvanceUseCases.ts` — Enforces `SessionGuard.requireTenantScope()`, `MoneyPaise`, `BusinessDate`, `OD-001` archive lock, `OD-007` closed-month check, `W3-Q1`–`W3-Q4` rules, optional cash-balance warning check via `CashRepository`, and `Logger` secret-free diagnostics.
- `src/features/advances/screens/SalaryAdvanceLedgerScreen.tsx` (`SCR-13`) — Presentation & local UI state consuming `AdvanceUseCases` + `EmployeeUseCases` + Step 24 shared components.
- `src/app/container.ts` — Register `advanceRepo` & `advanceUseCases` in the singleton DI container.

---

## 8. Security, Tenant Isolation & Offline-First Plan

- **Tenant Isolation:** Mandatory `SessionGuard.requireTenantScope()` on every use case; SQL queries join `businesses` (`owner_id = ? AND business_id = ?`); composite SQLite FKs (`ON DELETE RESTRICT`) prevent cross-business linkage.
- **Financial Precision:** Strict integer minor-unit `MoneyPaise` (`amount_paise > 0`), parameterized SQL (`?`), DB `CHECK` constraints, and zero floating-point math.
- **Auditability & Closed Months:** `OD-007` closed-month blocks on new advances/manual repayments; mandatory `reversalReason` on cancellations/reversals; no destructive edits or hard deletes on posted records.
- **Offline-First & Latency (`NFR-OFFLINE-001`, `NFR-PERF-001`):** 100% SQLCipher local persistence with `<= 300 ms` p95 single-write target and zero network dependency.

---

## 9. Proposed Implementation Task Breakdown (`F6-T01`–`F6-T12`, Not Started)

| Task ID | Summary | Scope |
|---|---|---|
| `F6-T01` | Domain policy & types | `src/features/advances/domain/advancePolicy.ts` (validation, status state machine, FIFO allocation) |
| `F6-T02` | Domain unit tests | `tests/unit/features/advancePolicy.test.ts` |
| `F6-T03` | SQLite repository | `src/features/advances/repositories/AdvanceRepository.ts` (`BEGIN IMMEDIATE` dual-writes & ledger queries) |
| `F6-T04` | Use cases & DI wiring | `src/features/advances/use-cases/AdvanceUseCases.ts` + `src/app/container.ts` |
| `F6-T05` | Integration tests (`AC-ADVANCE-001`..`003`, `FIN-REC-001`, isolation) | `tests/integration/features/salaryAdvances.test.ts` |
| `F6-T06` | `SCR-13` Ledger & Issue/Repay UI | `src/features/advances/screens/SalaryAdvanceLedgerScreen.tsx` |
| `F6-T07` | Navigation & Wave 2 entry hooks | `src/navigation/types.ts`, `RootNavigator.tsx`, `WorkspaceShellScreen.tsx`, `EmployeeProfileScreen.tsx`, `EmployeeDirectoryScreen.tsx`, `DashboardScreen.tsx` |
| `F6-T08` | Regression verification (`typecheck`, `lint`, `npm test`) | All unit + integration suites |
| `F6-T09` | Android `arm64-v8a` Release APK build | `app-release.apk` build verification |
| `F6-T10` | Physical OPPO A16 QA (`Dark Ledger` & `Daylight Light`, offline checks) | Screenshots & QA report |
| `F6-T11` | `W3-F6` Governance Completion Report & docs sync | `docs/04-planning/`, `CHANGELOG.md`, `TASKS.md` |
| `F6-T12` | Final Owner Approval Gate for `W3-F6` | Separate approval before `W3-F7` starts |

---

## 10. Testing & Verification Strategy (`W3-F6`)

- **Unit (`tests/unit/features/advancePolicy.test.ts`):** Balance invariant (`outstanding == advance - repaid`), multi-advance sum & FIFO allocation ordering (`OD-004`), over-repayment block, `W3-Q2` zero-repaid cancel check, `W3-Q3` inactive employee rule, closed-month guard, method/date/reason validations.
- **Integration (`tests/integration/features/salaryAdvances.test.ts`):**
  - `AC-ADVANCE-001` & `AC-ADVANCE-002` end-to-end against real SQLite + `CashUseCases` + `IncomeUseCases` verifying Physical Cash / UPI / Bank / Card drawer movements while Operating Surplus and Cash-Basis Net Profit stay unchanged (`FIN-REC-001`).
  - `AC-ADVANCE-003` (`applyPayrollDeductionTx` idempotency / `uq_adv_rep_payroll_applied` duplicate rejection).
  - Atomic `BEGIN IMMEDIATE` rollback on injected fault (`payment_records` failure rolls back `salary_advances` / `advance_repayments`).
  - `OD-007` closed-month rejection (`CLOSED` period blocks create/repay; reopen permits).
  - `OD-001` archived-business read-only enforcement & cross-owner / cross-business composite FK isolation.
  - `EmployeeUseCases` detail counters (`openAdvanceCount`, `openAdvanceTotalPaise`) live parity.
- **Release Gate:** `npm run typecheck`, `npm run lint`, full `npm test`, signed `arm64-v8a` Release APK, and OPPO A16 offline UI walkthrough (`>= 48 dp` controls, keyboard handling, hardware `Back`, cross-business switch isolation).

---

## 11. Risk Register & Complexity Estimate

| Risk | Severity | Mitigation |
|---|---|---|
| **Double counting in Cash vs P&L** | High | Never insert `expense_transactions` or `income_transactions` for advances; write strictly `salary_advances`/`advance_repayments` + `payment_records` (`SALARY_ADVANCE`/`ADVANCE_REPAYMENT`), verified against `CashUseCases` & `IncomeUseCases`. |
| **Partial write / orphan `payment_records` on error** | High | Wrap every mutation inside `TransactionManager.runInTransaction()` (`BEGIN IMMEDIATE`) + `uq_payrec_source_posted`. |
| **Bypassing `OD-007` on closed months** | Medium | Enforce `closed_periods` check inside `AdvanceUseCases` / `AdvanceRepository` using shared `ClosedPeriodRepository` logic. |
| **Schema mismatch with future `W3-F7`** | Medium | Keep `applyPayrollDeductionTx` aligned with `0001_initial_mvp_schema.ts` `uq_adv_rep_payroll_applied` and never post `payment_records` for `PAYROLL_DEDUCTION`. |

- **Estimated Complexity:** **Low-to-Moderate (`L/M`)** — Zero schema migration (`schema v2`), clean existing repositories (`EmployeeRepository`, `CashRepository`, `ClosedPeriodRepository`), and 1 primary screen (`SCR-13`).

---

## 12. Definition of Done & Owner Authorization Request

`W3-F6` will only be eligible for completion review after:
1. All `FR-ADVANCE-001`..`004`, `AC-ADVANCE-001`..`003`, `OD-004`, `OD-007`, and `FIN-REC-001` behaviors are implemented under `src/features/advances/`.
2. `npm run typecheck`, `npm run lint`, and full `npm test` pass with zero skipped/relaxed assertions.
3. Fresh `arm64-v8a` Release APK builds cleanly and physical OPPO A16 QA passes with captured screenshot evidence.
4. `W3-F7`, `WAVE-3`, and `WAVE-4` remain untouched (`NOT_STARTED` / `NOT_AUTHORIZED`) throughout `W3-F6`.

### Owner Authorization Status

| Decision Item | Current Status | Notes |
|---|---|---|
| **`W3-F6` Implementation Start (`F6-T01`–`F6-T11`)** | **`APPROVAL_PENDING` (`NOT_STARTED` / `NOT_AUTHORIZED`)** | Requires explicit Project Owner authorization before any source code or test edits begin. |
| **`W3-F7` Implementation Start** | **`NOT_STARTED` / `NOT_AUTHORIZED`** | Blocked sequentially by `W3-F6` completion & separate Owner authorization. |
| **Planned `schema v3` (`W3-Q5` Option A)** | **`NOT_IMPLEMENTED` (Planned for `W3-F7` Only)** | Zero schema migrations authorized or executed for `W3-F6`. |
