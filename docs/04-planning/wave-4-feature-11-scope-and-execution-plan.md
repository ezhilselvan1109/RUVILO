# RUVILO — `W4-F11` Reports & Exports: Scope Definition & Execution Plan

- **Document Status:** **`W4_F11_SCOPE_APPROVED / IMPLEMENTATION_NOT_AUTHORIZED`** *(Owner scope and Q1–Q4 decisions recorded; implementation NOT authorized and NOT started)*
- **Date:** `2026-12-06`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev` (`8f54b1b8770a9577889442b6563282caf28d6bd4`, post-merge `ui-redesign` -> `dev` at `4c6e95b242f3edf4b80248c04bebbc686082482f`)
- **Feature:** `W4-F11 — Feature 11: Reports & Exports`
- **Target Screens:** `SCR-22` (Business Reports) & `SCR-23` (Owner Consolidated Reports)
- **Proposed Feature Directory:** `src/features/reports/`

---

## 1. Feature Overview

`W4-F11` delivers 100% offline SQLite/SQLCipher reporting across individual businesses (`SCR-22`) and owner-level multi-business portfolios (`SCR-23`), paired with strictly offline PDF/CSV summary export (`BRD.md`, `FR-REPORT-001`–`004`, `AC-REPORT-001`–`003`, `NFR-OFFLINE-001`, `NFR-PERF-002`).

Currently on `dev`:
- `src/features/reports/` does **not** exist (`NOT_IMPLEMENTED`).
- [WorkspaceShellScreen.tsx](../../src/navigation/WorkspaceShellScreen.tsx) renders an explicit `Wave 4 Reports Module Pending` placeholder inside the `Reports` tab.
- [screen-inventory.md](../03-ui-ux/screen-inventory.md) and [RED-015-IMPLEMENTATION-REPORT.md](../03-ui-ux/redesign/RED-015-IMPLEMENTATION-REPORT.md) explicitly mark `SCR-22` and `SCR-23` as `NOT_IMPLEMENTED`.

---

## 2. Scope & Explicit Exclusions

### Included in `W4-F11`
1. **Business Reports (`SCR-22`):** Read-only Daily & Monthly Income, Daily & Monthly Expense, Period Cash Flow & Payment Channel Breakdown, Employee, Attendance, Salary/Payroll Snapshot, and Salary Advance reports scoped strictly to the active business (`business_id`, `owner_id`).
2. **Owner Consolidated Reports (`SCR-23`):** Read-only multi-business aggregation across all businesses belonging strictly to `active_owner_id` (including `ARCHIVED` businesses per `OD-001`), grouped strictly by `currency_code` (`OD-010`).
3. **Offline Exports (CSV & PDF per Owner Decision `W4-F11-Q1`/`Q2`):** Offline generation, temporary sandbox file management, and Android sharing/saving without cloud calls or auto-closing accounting periods (`OD-007`).

### Explicitly Excluded (Out of Scope)
- **`W4-F12` Google Drive Backup & Restore (`SCR-24`–`SCR-26`, `SCR-28`):** Google OAuth/PKCE, Drive `appDataFolder` sync, WorkManager backup scheduling, Restore Wizard, Recovery Credentials Vault, Restore Recovery Diagnostics, and `STEP-7.7` 2-device transfer.
- **Schema Migrations & Core Logic Edits:** Zero SQLite schema changes (`schema v3` remains fixed unless an explicit `NFR-PERF-002` index migration is separately approved per `AGENTS.md` §2.2), and zero edits to existing domain policies, payroll/salary/advance/income/expense/cash calculations, or dashboard behavior.
- **Unapproved Features:** Exchange-rate currency conversion, accrual/tax accounting, report view auto-closing months (`OD-007`), employee photos/avatars/initials (`D3`), cloud report hosting, and unrelated app shell changes.

---

## 3. Source Requirement & Policy Traceability

| Reference ID | Authoritative Source | Exact Rule / Requirement |
|---|---|---|
| `FR-REPORT-001` | [functional-requirements.md](../01-requirements/functional-requirements.md) | Daily/Monthly Income and Expense reports scoped to `active_business_id`, filterable by date/month/category/payment method; totals match SQLite records 100%; rejects `end < start`; export/share summary (`P2 if approved`). |
| `FR-REPORT-002` | [functional-requirements.md](../01-requirements/functional-requirements.md) | Employee, Attendance, Salary (using immutable finalized `payroll_items` snapshots — unaffected by later salary rate changes), and Advance reports scoped to `active_business_id` with employee/status filters. |
| `FR-REPORT-003` | [functional-requirements.md](../01-requirements/functional-requirements.md) | Cash Flow report showing opening cash, period Cash/UPI/Bank/Card inflows & outflows, closing Cash Balance, Operating Surplus, and Cash-Basis Net Profit; **Day $N$ closing cash == Day $N+1$ opening cash**. |
| `FR-REPORT-004` | [functional-requirements.md](../01-requirements/functional-requirements.md) | Owner-Level Consolidated Reports across all or selected owned businesses (`WHERE owner_id = active_owner_id`) with per-business comparison rows and strict currency grouping (`OD-010`); zero cross-owner leakage. |
| `AC-REPORT-001`–`003` | [acceptance-criteria.md](../01-requirements/acceptance-criteria.md) | Offline 100% reconciliation against SQLite ledgers, channel balances, immutable payroll snapshots, attendance, advances, and multi-business per-owner consolidation with zero Owner B leakage. |
| `OD-001` | [open-decisions.md](../01-requirements/open-decisions.md) | `ARCHIVED` businesses remain hidden from quick daily switchers while remaining inspectable and **included in Owner Consolidated Reports (`SCR-23`)**. |
| `OD-007` (Opt B) | [open-decisions.md](../01-requirements/open-decisions.md) | Viewing or exporting any report **never automatically closes a month**. Closing (`closed_periods`) remains strictly explicit. |
| `OD-010` (Opt A) | [open-decisions.md](../01-requirements/open-decisions.md) | English UI; configurable `currency_code` per business (`INR` default); consolidated reports **must group separately per `currency_code` and never sum unlike currencies**. |
| `FIN-REC-001` | [financial-data-design.md](../02-architecture/financial-data-design.md) | Strictly separate **Cash Balance**, **Operating Surplus**, **Cash-Basis Net Profit** (explicitly labeled cash-basis management metric), and **Payable Salaries**; exclude opening cash, drawer adjustments, and advances/repayments from P&L. |
| `NFR-OFFLINE-001` / `NFR-PERF-002` | [non-functional-requirements.md](../01-requirements/non-functional-requirements.md) | 100% offline operation; monthly/consolidated monthly report generation `<= 1.5 seconds`; 5-year consolidated report `<= 3.0 seconds`. |
| `D1–D5` & `D3` | [REDESIGN-APPROVAL-RECORD.md](../03-ui-ux/redesign/REDESIGN-APPROVAL-RECORD.md) | Violet Light (default) + Dark Ledger themes, canonical `Home / Money / Team / Reports / More` tabs, `>= 48 dp` targets, `tabular-nums`, text-only `CodeBadge` employee presentation (zero avatars/initials). |

---

## 4. Screen Mapping (`SCR-22` & `SCR-23`)

| Screen ID | Canonical Screen | UI Hosting & Navigation Mapping | Preserved UI Guardrails |
|---|---|---|---|
| `SCR-22` | **Business Reports & Export** | Replaces the temporary `Reports` tab Wave 4 pending view inside [WorkspaceShellScreen.tsx](../../src/navigation/WorkspaceShellScreen.tsx) via new `BusinessReportsScreen.tsx` (`src/features/reports/screens/`). | Canonical 5-tab `BottomTabBar` (`Reports` active), persistent `ContextHeader` (`Owner` + `Business (CCY)`), top `SegmentedControl` (`Business` \| `Consolidated` per `W4-F11-Q3`), segmented category strip (`FilterChipGroup`), `MetricCard`, `ReportChartCard`, `KeyValueRow`, `ListCard`, `StateBanner`, `EmptyState`, `LoadingSkeleton`. *(SCR-22 transaction-row drilldown: approved Option B — navigate to existing `IncomeDetail`, `ExpenseDetail`, and `SalarySlip` routes; preserve archived-business read-only protections.)* |
| `SCR-23` | **Owner Consolidated Reports** | Renders inside `WorkspaceShellScreen` -> `Reports` tab via a top `SegmentedControl` (`Business` \| `Consolidated`) per **approved Owner Decision `W4-F11-Q3`**, preserving `RootStackParamList` (`src/navigation/types.ts`) untouched with **no new `SCR-23` stack route**. | `GradientHeader` (or active-owner pill), explicit owner scope banner (`Owner: <Name> · Strict Owner Isolation`), per-currency grouped cards (`OD-010`), `Active`/`Archived` `StatusPill` (`OD-001`), multi-business toggle chips (`All Owned Businesses` vs selected subset), zero currency cross-addition. |

*(No additional screens beyond `SCR-22` and `SCR-23` are required; Daily vs Monthly Income/Expense, Cash Flow, Employee, Attendance, Salary, and Advance reports live cleanly as selectable report modes inside `SCR-22`.)*

---

## 5. Complete Report Catalogue (`FR-REPORT-001`–`004`)

### A. Business Reports (`SCR-22`)

All `SCR-22` reports share common rules: strictly filtered by `(business_id = activeBusinessId, owner_id = activeOwnerId)`, `!isLocked` + `requestIdRef` guards matching `DashboardScreen`, read-only SQLite access (`OD-007` compliant), `tabular-nums`, explicit `ARCHIVED` business read-only notice when active business is archived, loading skeleton, empty-period `EmptyState`, date validation (`endDate < startDate` inline error), and offline export CTA (`W4-F11-Q1`/`Q2`).

1. **Income Report (`Daily` & `Monthly` — `FR-REPORT-001`, `AC-REPORT-001`):**
   - **Filters:** Preset (`Daily` / `Monthly` / `Custom`), Date or `YYYY-MM` or `[startDate, endDate]`, optional `category_id` (`All Categories`), optional `payment_method` (`All`, `Cash`, `UPI`, `Bank`, `Card`).
   - **Source Tables:** `income_transactions` joined with `income_categories` (`status = 'ACTIVE'`, `deleted_at_utc IS NULL`).
   - **Totals & Breakdowns:** Total Active Income (`MoneyPaise`), Count of entries, Category breakdown (`SUM`, `%`), Payment-channel breakdown (`Cash`, `UPI`, `Bank`, `Card`), reversed-count disclosure note (excluded from sums), optional paged/top transaction rows.
2. **Expense Report (`Daily` & `Monthly` — `FR-REPORT-001`, `AC-REPORT-001`):**
   - **Filters:** `Daily` / `Monthly` / `Custom`, optional `category_id`, optional `payment_method`, optional `Expense Scope` (`All Expenses`, `Non-Salary OpEx`, `Paid Salaries Only`).
   - **Source Tables:** `expense_transactions` joined with `expense_categories` (`status = 'ACTIVE'`, `deleted_at_utc IS NULL`).
   - **Totals & Breakdowns:** Total Active Expenses, split between **Non-Salary Operating Expenses** (`salary_payment_id IS NULL`) and **Paid Salary Expenses** (`salary_payment_id IS NOT NULL`), Category breakdown, Channel breakdown, and `SALARY_PAYMENTS` badge parity (`AC-EXPENSE-002`).
3. **Cash Flow & Channel Report (`FR-REPORT-003`, `FR-CASH-001`–`002`, `FIN-REC-001`, `OD-014`, `AC-REPORT-001`):**
   - **Filters:** Date / Month / `[startDate, endDate]`.
   - **Source Tables:** `payment_records` (`status = 'POSTED'`), `cash_adjustments`, `income_transactions`, `expense_transactions`, `payroll_items`.
   - **Aggregation & Invariants:**
     - **Opening Cash Balance (`< startDate`):** Cumulative sum of `CASH` `INFLOW` minus `CASH` `OUTFLOW` strictly prior to `startDate` (`payment_records` where `transaction_date < startDate AND payment_method = 'CASH' AND status = 'POSTED'`). Ensures Day $N$ closing cash == Day $N+1$ opening cash (`FR-REPORT-003` AC).
     - **Period Channel Flows (`[startDate, endDate]`):** `Inflows`, `Outflows`, and `Net` per `CASH`, `UPI`, `BANK`, `CARD` broken down by `source_type` (`INCOME`, `EXPENSE`, `SALARY_ADVANCE`, `ADVANCE_REPAYMENT`, `CASH_ADJUSTMENT`) — reusing `computeCashAndChannelSummary` from [cashPolicy.ts](../../src/features/cash/domain/cashPolicy.ts).
     - **Closing Cash Balance (`<= endDate`):** `Opening Cash + Period Cash Net` (matches `Cash Balance` in `MoneyOverviewScreen` & `DashboardScreen`).
     - **`FIN-REC-001` Comparison Strip:** `Operating Surplus`, `Cash-Basis Net Profit` (labeled cash-basis management metric), and `Payable Salaries` (separately surfaced unpaid finalized liability `<= endDate`). Optionally shows daily Day $N$ running cash roll-up.
4. **Employee Report (`FR-REPORT-002`, `AC-REPORT-002`):**
   - **Filters:** Status (`All`, `Active`, `Inactive`), Search (name/code/role).
   - **Source Tables:** `employees` + latest `salary_structures` summary + open `salary_advances` count/outstanding.
   - **Totals & Breakdowns:** Total / Active / Inactive headcounts, strictly text-only `CodeBadge` roster (`joining_date`, `exit_date`, salary type label, active open advance count/outstanding). Zero employee photos/avatars/initials (`D3`).
5. **Attendance Report (`FR-REPORT-002`, `AC-REPORT-002`, `OD-002`, `OD-012`):**
   - **Filters:** Month (`YYYY-MM`) or `[startDate, endDate]`, Employee Scope (`All`, `Active`, `Inactive` with history preserved), specific employee filter.
   - **Source Tables:** `attendance`, `employees`, `attendance_correction_history`.
   - **Totals & Breakdowns:** Business totals + per-employee counts of `Present`, `Absent`, `Half-Day`, `Paid Leave`, `Unpaid Leave`, `Holiday`, `Overtime Minutes` (HHh MMm), Unmarked active working days warning, and post-finalization correction count (`OD-002` audit history).
6. **Salary & Payroll Report (`FR-REPORT-002`, `AC-REPORT-002`, `FR-PAYROLL-002`–`003`, `OD-005`):**
   - **Filters:** Date range / Period status (`Finalized & Paid` default, `All Non-Cancelled`, `Finalized Only`, `Partially Paid`, `Fully Paid`), optional employee filter.
   - **Source Tables:** `payroll_periods`, `payroll_items`, `salary_payments` (strictly using frozen `*_snapshot*` fields on `payroll_items` for finalized/paid items — never re-computing from mutated `salary_structures`).
   - **Totals & Breakdowns:** Periods covered, finalized item count, summed `basic_earned_paise`, `overtime_pay_paise`, `gross_pay_paise`, `unpaid_deduction_paise`, `standard_deduction_paise`, `controlled_adjustment_paise`, `manual_adjustment_paise`, `advance_deduction_paise`, `net_payable_paise`, `paid_paise`, remaining `Payable Salaries` balance (`net - paid`), and per-employee snapshot breakdown (`CodeBadge`, period dates, human-readable status pill).
7. **Salary Advance Report (`FR-REPORT-002`, `AC-REPORT-002`, `OD-004`):**
   - **Filters:** Date range (`issue_date` or `repayment_date` snapshot view), Status (`All`, `Open` [`CREATED`+`PARTIALLY_REPAID`], `Fully Repaid`, `Cancelled`), optional employee filter.
   - **Source Tables:** `salary_advances`, `advance_repayments` (`status = 'APPLIED'`), `employees`.
   - **Totals & Breakdowns:** Total Issued (`CREATED`+`PARTIALLY_REPAID`+`FULLY_REPAID` non-cancelled/non-reversed), Total Repaid (`MANUAL` vs `PAYROLL_DEDUCTION` split), Total Outstanding verifying `Issued − Repaid == Outstanding`, per-employee & per-advance breakdown with text-only `CodeBadge`.

### B. Owner Consolidated Reports (`SCR-23` — `FR-REPORT-004`, `AC-REPORT-003`, `OD-001`, `OD-010`)

- **Scope:** Queries **strictly `WHERE owner_id = activeOwnerId`** across `businesses` (`status IN ('ACTIVE', 'ARCHIVED')`).
- **Business Selector:** Defaults to **All Owned Businesses** (including Archived businesses per `OD-001`), with multi-select filter chips to inspect a chosen subset of the active owner's businesses (always displaying explicit `Active` or `Archived` badge next to each business).
- **Currency Segregation (`OD-010`):**
  - Groups every owned business strictly by `business.currency_code` (e.g., `INR Group`, `USD Group`).
  - **Computes consolidated totals solely within each currency group**: `Consolidated Income`, `Consolidated Non-Salary OpEx`, `Consolidated Paid Salaries`, `Consolidated Operating Surplus`, `Consolidated Cash-Basis Net Profit`, `Consolidated Ending Cash Balance`, `Consolidated Payable Salaries`, `Consolidated Payroll Net Payable`, and `Consolidated Open Advance Outstanding`.
  - Renders an explicit banner when `>= 2` distinct currencies exist: `"Multi-Currency Portfolio (OD-010): Totals are strictly grouped per currency and are never combined or converted."`
- **States:** Empty owner workspace (`0 businesses`), single-currency consolidation, multi-currency segregated sections, archived-only history business inclusion, loading skeleton, error retry, and `!isLocked` guard.

---

## 6. Database Source & Index Mapping (`SQLite schema v3`)

Read-only queries operate purely over existing `schema v3` tables documented in [0001_initial_mvp_schema.ts](../../src/database/migrations/0001_initial_mvp_schema.ts):

| Domain | Tables Read (Strictly `SELECT` inside Read-Only Query Repo) | Existing Leading Indexes Exploited |
|---|---|---|
| Tenant & Scope | `owners`, `businesses` | `idx_businesses_owner_status(owner_id, status)` |
| Income & Expense | `income_transactions`, `income_categories`, `expense_transactions`, `expense_categories` | `idx_inc_biz_date(business_id, transaction_date, status)`, `idx_exp_biz_date(business_id, transaction_date, status)` |
| Cash & Channels | `payment_records`, `cash_adjustments`, `closed_periods` | `idx_payrec_biz_date_method(business_id, transaction_date, payment_method, status)`, `idx_cashadj_biz_date(business_id, adjustment_date, status)` |
| Staff & Attendance | `employees`, `attendance`, `attendance_correction_history` | `idx_employees_biz_status(business_id, status)`, `idx_attendance_biz_date(business_id, attendance_date)`, `idx_attendance_emp_date(employee_id, attendance_date)` |
| Salary & Payroll | `payroll_periods`, `payroll_items`, `salary_payments` | `idx_payroll_periods_biz(business_id, period_start_date)`, `idx_payroll_items_emp(employee_id, status)`, `idx_sal_pay_item(payroll_item_id)` |
| Advances | `salary_advances`, `advance_repayments` | `idx_adv_emp_status(business_id, employee_id, status)`, `idx_adv_rep_adv(salary_advance_id)` |

---

## 7. Financial Rules & Invariants

1. **`FIN-REC-001` Exact Metric Equations (Integer Minor Units `MoneyPaise`):**
   - `Cash Balance (as of D)` = `SUM(CASH INFLOW <= D) - SUM(CASH OUTFLOW <= D)` from `payment_records(status = 'POSTED')`.
   - `Operating Surplus [D1, D2]` = `Active Income [D1, D2] - (Non-Salary Expenses [D1, D2] + Paid Salary Expenses [D1, D2])`.
   - `Cash-Basis Net Profit [D1, D2]` = `Active Income [D1, D2] - Non-Salary Expenses [D1, D2] - Paid Salary Expenses [D1, D2]` (labeled *"Cash-basis management metric — excludes unpaid finalized payroll, advances, and cash drawer adjustments"*).
   - `Payable Salaries (as of D)` = `SUM(net_payable_paise - paid_paise)` across `payroll_items` joined with `payroll_periods` where `status IN ('FINALIZED', 'PARTIALLY_PAID')` (unpaid liability, never deducted from Cash-Basis Net Profit).
2. **Non-P&L Items Never Leak:** `OPENING_BALANCE`, `OWNER_DEPOSIT`, `OWNER_WITHDRAWAL`, `DRAWER_CORRECTION`, `salary_advances`, and `advance_repayments` appear in Cash Flow / Advance reports only and never inflate Income, OpEx, Operating Surplus, or Net Profit.
3. **Finalized Snapshot Immutability (`FR-REPORT-002`):** Salary reports read `employee_name_snapshot`, `employee_code_snapshot`, `basic_earned_paise`, `gross_pay_paise`, deductions, and `net_payable_paise` directly from `payroll_items` rather than `salary_structures`.

---

## 8. Owner Isolation & Currency Segregation Rules

- **Business Reports (`SCR-22`):** `GenerateBusinessReportUseCase` calls `SessionGuard.requireTenantScope()` and rejects mismatched `requestedScope` with `TenantIsolationError` before querying SQLite. SQL `WHERE business_id = ?` is reinforced by verifying `businesses.owner_id = activeScope.ownerId`.
- **Consolidated Reports (`SCR-23`):** `GenerateConsolidatedOwnerReportUseCase` calls `SessionGuard.requireOwnerId()` (note: does NOT fail if `activeBusinessId` is unselected or if viewing `ARCHIVED` businesses!). Every selected `businessId` must pass ownership validation `business.owner_id === activeOwnerId`; foreign `businessId` throws `TenantIsolationError`.
- **Currency Grouping (`OD-010`):** Domain policy groups `BusinessConsolidatedRow[]` via `Map<CurrencyCode, CurrencyGroupBucket>` sorted deterministically (`INR` / primary owner currency first or alphabetical ISO code). No function signature in `reportPolicy.ts` accepts mixed currencies into a single `MoneyPaise` sum.

---

## 9. Offline PDF & CSV Export Design (`W4-F11-Q1` & `W4-F11-Q2` Locked)

### What Existing Repo Has Today
- **`expo-file-system` (`55.0.26`):** Already installed and actively used via the modern SDK 55 `Directory`, `File`, and `Paths` APIs (`ExpoFileSystemAdapter.ts`, `container.ts`).
- **`Share.share` (React Native core):** Used by `SalarySlipScreen.tsx` (`W3-Q10` Option A) for formatted text summaries.
- **Selected PDF & Share Packages (`W4-F11-Q1` = Option A, NOT Yet Installed):** `package.json` does not yet include `expo-print` or `expo-sharing`. Per `node_modules/expo/bundledNativeModules.json` and npm metadata, SDK 55 targets **`expo-print@~55.0.19`** and **`expo-sharing@~55.0.25`** (`peerDependencies: { "expo": "*", "react-native": "*" }`). Installation and clean `expo prebuild` verification are deferred to `F11-T01` after explicit start authorization.

### Architectural Export Design (`src/features/reports/services/` & `use-cases/`)
1. **100% Offline Generation (`NFR-OFFLINE-001`):** Build CSV and printable HTML/PDF payload deterministically from already-loaded typed `BusinessReportResult` / `ConsolidatedOwnerReportResult` objects (zero remote fonts, CDNs, or network calls).
2. **RFC 4180 CSV Formatter & Spreadsheet-Injection Guard (`reportExportFormatter.ts` — pure TS unit-tested):**
   - UTF-8 with BOM (`\uFEFF`) optional/explicit for Android/Excel INR `₹` rendering.
   - Escape double quotes (`"` -> `""`), neutralize leading formula triggers (`=`, `+`, `-`, `@` prefixed cleanly with `'` unless numeric column, or dedicated numeric columns) so Excel/Sheets cannot execute CSV formulas.
   - Explicit metadata header rows: Report Title, Business/Owner Name, Currency (`OD-010`), Period (`YYYY-MM-DD..YYYY-MM-DD`), Generated Timestamp, Cash-Basis Metric Notice (`FIN-REC-001`), and `Closed Months Never Auto-Closed (OD-007)`.
3. **Deterministic Safe Filenames & Temp Staging Cleanup:**
   - Filename pattern (sanitized ASCII `[A-Za-z0-9_-]`): `RUVILO_<BizOrOwnerSlug>_<ReportType>_<PeriodTag>_<YYYYMMDD_HHmmss>.(csv|pdf)`
   - Written inside app cache subdirectory (`FileSystem.cacheDirectory + 'ruvilo_exports/'`), never polluting persistent `documents` attachments; stale export files older than current session or after share handoff are swept cleanly via `cleanupStaleReportExports()`.
4. **Bounded Memory Handling:**
   - Summary/aggregate tables write row chunks incrementally rather than buffering unbounded nested JSON clones. Large raw detail sections (e.g., > 500 transaction rows on `100k`-row benchmarks) paginate or cap in-PDF HTML table rendering with an explicit summary disclosure (`"Top N / Aggregate summary in PDF; full rows in streamed CSV"`), keeping Android Hermes heap well under OOM bounds on OPPO A16 (`3 GB` RAM / API 31).
5. **Locked Owner Export Decisions (`2026-12-06`, verified in [WAVE-4-AUTHORIZATION-GATE-AUDIT.md](WAVE-4-AUTHORIZATION-GATE-AUDIT.md)):**
   - **`W4-F11-Q1` (Offline PDF Engine) = Option A (`APPROVED`):** Install `expo-print` (`~55.0.19`) + `expo-sharing` (`~55.0.25`) at `F11-T01` for offline Android `PrintManager` / WebView-to-PDF rendering alongside pure-TS RFC 4180 CSV.
   - **`W4-F11-Q2` (Android Export Delivery Channel) = Both (`APPROVED`):** Support both **Android Share Sheet** (via `expo-sharing` `Sharing.shareAsync()` / `FileProvider` content URI) and **Save to Device / Downloads** (via Android Storage Access Framework — Expo SDK 55 `Directory.pickDirectoryAsync()` + `dir.createFile(fileName, mimeType)` or `expo-file-system/legacy` `StorageAccessFramework`, handling user picker cancellation cleanly without error toast or orphaned cache files).
   - **Temp File & Failure Handling:** Write generated exports to app cache (`Paths.cache` / `ruvilo_exports/`) only, sweep stale cache files and `expo-print` cache artifacts deterministically via `cleanupStaleReportExports()` (`try/finally` after share/save handoff and on startup/reset), and surface non-fatal, recoverable error banners without leaking sensitive ledger/employee/currency amounts to logs.

---

## 10. Proposed `W4-F11` Architecture & `W4-F2` Dependency Assessment

Following `ADR-006` 5-layer isolation (enforced by `eslint.config.mjs`):
```text
src/features/reports/
├── domain/
│   ├── reportPolicy.ts              # Pure TS contracts, FIN-REC-001 report totals, Cash Flow Day N->N+1 invariants, OD-010 currency grouping
│   └── reportExportFormatter.ts     # Pure TS RFC 4180 CSV builder + sanitized HTML/PDF document template builder
├── repositories/
│   ├── ReportQueryRepository.ts     # Interface + SQLite read-only business report queries (SCR-22)
│   └── ConsolidatedReportRepository.ts # Interface + SQLite read-only owner consolidated queries (SCR-23)
├── use-cases/
│   ├── GenerateBusinessReportUseCase.ts          # SessionGuard.requireTenantScope() + validation + FIN-REC-001 parity
│   ├── GenerateConsolidatedOwnerReportUseCase.ts # SessionGuard.requireOwnerId() + ownership verification + OD-010 grouping
│   └── ExportReportUseCase.ts                    # Temp staging, CSV/PDF export, cleanup & error mapping
├── services/
│   └── ReportFileExporterPort.ts / LocalReportExporterAdapter.ts # Infra/FS adapter wired cleanly in container.ts
├── components/                      # Modular report filter sheets, currency group cards, export sheet (Violet Light + Dark Ledger)
└── screens/
    ├── BusinessReportsScreen.tsx    # SCR-22 (WorkspaceShell -> Reports tab)
    └── ConsolidatedReportsScreen.tsx # SCR-23
```

### Dependency Assessment (`W4-F2` -> `W4-F11`)
- **Required `W4-F2` Contracts Reused by `W4-F11`:**
  1. `dashboardPolicy.ts` / `cashPolicy.ts` `computeCashAndChannelSummary` & `FIN-REC-001` separation model (identical `Cash Balance`, `Operating Surplus`, `Cash-Basis Net Profit`, and `Payable Salaries` definitions so Dashboard `SCR-07`, Money `SCR-17`, and Reports `SCR-22`/`SCR-23` reconcile to the last paise!).
  2. `SQLiteDashboardSummaryQueryRepository` tenant verification (`SELECT id, status FROM businesses WHERE id = ? AND owner_id = ?`) and batched parallel read-only query pattern.
- **Current Blocker Status:** Although `W4-F2` (`F2-T01`–`F2-T06`) is technically completed on `dev` (`4c6e95b`), W4-F2 was explicitly approved by the Project Owner on 2026-12-06; see [wave-4-owner-decision-record.md](wave-4-owner-decision-record.md). The W4-F2 dependency approval gate is satisfied. W4-F11 implementation remains not authorized because the separate implementation-start instruction is still outstanding; SCR-22 transaction-row drilldown is approved as Option B.

---

## 11. Performance Target & Benchmark Plan (`NFR-PERF-002`)

- **Targets:**
  - Monthly business report & Monthly consolidated owner report: **`<= 1,500 ms`** (`<= 1.5 s`).
  - Five-year (`60`-month) business / consolidated owner report: **`<= 3,000 ms`** (`<= 3.0 s`).
- **Benchmark Dataset (`tests/integration/features/reportsPerformance.test.ts`):**
  - Seed isolated SQLite DB with **`100,000` payment/ledger rows** spanning **5 years (`2022-01-01`–`2026-12-31`)** across **4 owned businesses (`3 INR` incl. 1 `ARCHIVED`, `1 USD`)**, plus **200 employees**, **24 months of attendance & finalized `payroll_items`**, and **100 advances** alongside a separate Owner B tenant.
  - Measure wall-clock `performance.now()` over SQL aggregation queries (`SUM`/`GROUP BY` in SQLite without loading `100,000` rows into JS memory) and CSV generation for monthly & 5-year windows.
  - *Index Check Note:* High-volume tables (`income_transactions`, `expense_transactions`, `payment_records`, `cash_adjustments`, `attendance`, `payroll_periods`, `salary_advances`) already have `business_id` + date/status indexes (`schema v3`). Benchmark execution in `F11-T08` will verify whether `salary_payments` / `advance_repayments` joins meet `<= 3.0 s` without needing a separate owner-approved index migration `v4`.

---

## 12. Security, Privacy & Accessibility Considerations

- **Fail-Closed Auth & Lock (`D4`):** Screens gate on `!isLocked`; use cases call `SessionGuard.requireTenantScope()` / `SessionGuard.requireOwnerId()`.
- **`FLAG_SECURE` & Temp Cleanup (`OD-009`, `W3-F7-Q4`):** When displaying Salary/Payroll reports (`SCR-22` Salary mode & `SCR-23` payroll totals), honor user's `security.flagSecureEnabled` preference (`useFlagSecureScreen`); never log monetary amounts, vendor names, employee names, or file contents in `Logger`; clean exported cache files deterministically.
- **No Employee Imagery (`D3`):** Strict text + `CodeBadge` identification only.
- **Accessibility (`NFR-ACCESSIBILITY-001`):** `>= 48 dp` controls, `tabular-nums`, semantic status pills pairing hue + icon/prefix + label, WCAG AA contrast across `Violet Light` & `Dark Ledger`.

---

## 13. Sequential Implementation Task Breakdown (`F11-T01` through `F11-T08`)

Sequence respects bottom-up `ADR-006` dependencies: **(1) Architecture & decisions -> (2) Pure domain policy & export formatter -> (3) Business query repository -> (4) Consolidated query repository -> (5) Use cases, DI container & exporter -> (6) `SCR-22` UI -> (7) `SCR-23` UI -> (8) Performance `100k`-row benchmark, Release APK & OPPO A16 QA**. *(Repositories split into `T03`/`T04` cleanly before `T05` use-cases/DI wiring so every repository query contract has SQLite integration proof prior to UI or export wiring.)*

| Task ID | Task Name | Objective | Dependencies | Requirements | Files (Expected) | Tests | Acceptance Criteria | Review Gate |
|---|---|---|---|---|---|---|---|---|
| **`F11-T01`** | Export Package Integration, Preflight & `SCR-22` Drilldown Lock | Confirm `W4-F2 = OWNER_APPROVED` and `W4-F11-Q1`–`Q4` (`Option A`, `Both`, `Reports tab`, `FLAG_SECURE Yes`), lock approved `SCR-22` transaction-row drilldown (Option B: existing `IncomeDetail`, `ExpenseDetail`, and `SalarySlip` routes), install `expo-print` (`~55.0.19`) + `expo-sharing` (`~55.0.25`), and complete live Android prebuild & export compatibility verification (`FileProvider`, SAF Save-to-Downloads, cleanup). | approved `SCR-22` Option B route behavior, completed technical preflight (`PENDING / AUDIT REQUIRED`), explicit `W4-F11` start authorization | `FR-REPORT-001`–`004`, `OD-001`/`007`/`010`, `D1–D5` | `package.json`, `package-lock.json` (`expo-print`, `expo-sharing`), [wave-4-owner-decision-record.md](wave-4-owner-decision-record.md), [WAVE-4-AUTHORIZATION-GATE-AUDIT.md](WAVE-4-AUTHORIZATION-GATE-AUDIT.md) | Clean `expo prebuild` + Android build / runtime smoke check (`expo-print` + `expo-sharing` + SAF) | `W4-F11-Q1`–`Q4` & `SCR-22` drilldown locked; live preflight passes; `schema v3` and `RootStackParamList` untouched | Technical Preflight & Owner Start Sign-off |
| **`F11-T02`** | Pure `reportPolicy.ts` & `reportExportFormatter.ts` | Implement pure TS report contracts, `FIN-REC-001` & Cash Flow Day $N \to N+1$ parity helpers, `OD-010` currency segregation reducer, RFC 4180 CSV + HTML/PDF template builder (`ADR-006` pure TS). | `F11-T01` | `FR-REPORT-001`–`004`, `FIN-REC-001`, `OD-010` | `src/features/reports/domain/reportPolicy.ts`, `src/features/reports/domain/reportExportFormatter.ts`, `tests/unit/features/reportPolicy.test.ts` | Unit tests covering all 7 business metrics, currency grouping (mixed INR/USD never summed), CSV escaping & formula injection guard | `tsc=0`, `eslint=0` (`domain/` zero RN/DB imports), 100% unit tests passing | Policy Code & Math Review |
| **`F11-T03`** | Read-Only `ReportQueryRepository` (Business `SCR-22`) | Implement batched SQLite `SELECT` aggregations for Daily/Monthly Income & Expense, Cash Flow + Opening Cash, Employee, Attendance + Correction counts, Finalized Salary Snapshots, and Advances (`(business_id, owner_id)` scoped). | `F11-T02` | `FR-REPORT-001`–`003`, `AC-REPORT-001`–`002`, `OD-001`, `OD-007` | `src/features/reports/repositories/ReportQueryRepository.ts`, `tests/integration/features/businessReports.test.ts` | SQLite integration tests: Income/Expense/Channel parity vs `MoneyOverview`, Day $N$ closing == Day $N+1$ opening, rate-change post-finalization snapshot immutability, open/closed months untouched (`closed_periods` count unchanged), `ARCHIVED` readable, cross-biz/owner isolation | All 7 report types reconcile 100% with SQLite domain records; `closed_periods` untouched | Repository & SQL Accuracy Review |
| **`F11-T04`** | Read-Only `ConsolidatedReportRepository` (Owner `SCR-23`) | Implement `owner_id`-scoped multi-business read queries across `ACTIVE` + `ARCHIVED` owned businesses grouped by `currency_code`. | `F11-T02`, `F11-T03` | `FR-REPORT-004`, `AC-REPORT-003`, `OD-001`, `OD-010` | `src/features/reports/repositories/ConsolidatedReportRepository.ts`, `tests/integration/features/consolidatedReports.test.ts` | Integration tests: Owner A 2 INR + 1 Archived INR + 1 USD vs Owner B `0` leakage, subset filter, currency segregation invariant | Combined per-currency totals exact; zero Owner B data; zero cross-currency sum | Isolation & `OD-010` Review |
| **`F11-T05`** | Report Use Cases, Export Service & DI Container Wiring | Implement `GenerateBusinessReportUseCase` (`SessionGuard.requireTenantScope()`), `GenerateConsolidatedOwnerReportUseCase` (`SessionGuard.requireOwnerId()`), `ExportReportUseCase`, file adapter, and wire into `AppContainer`. | `F11-T03`, `F11-T04` | `FR-OWNER-004`, `FR-BUSINESS-005`, `FR-REPORT-001`–`004`, `OD-007`, `NFR-OFFLINE-001` | `src/features/reports/use-cases/*`, `src/features/reports/services/*`, `src/app/container.ts`, `tests/integration/features/reportUseCasesAndExport.test.ts` | Auth/isolation tests (`TenantIsolationError` on foreign owner/biz, `requestId`), CSV/PDF file creation, cache cleanup, failure recovery tests | Fail-closed tenant checks; clean CSV/PDF bytes & cleanup verified offline | Security & DI Boundary Review |
| **`F11-T06`** | `SCR-22` `BusinessReportsScreen` & `WorkspaceShell` Tab Wiring | Replace the `WorkspaceShell` `Reports` pending boundary with `BusinessReportsScreen` supporting all 7 business report views, filters, charts, export modal, dual themes, `!isLocked` guard, and `FLAG_SECURE` on salary mode. | `F11-T05` | `FR-REPORT-001`–`003`, `FIN-REC-001`, `D1–D3`, `D5` | `src/features/reports/screens/BusinessReportsScreen.tsx`, `src/features/reports/components/*`, `src/navigation/WorkspaceShellScreen.tsx`, `tests/unit/features/reportsScreensUi.test.tsx` | Component/UI tests: empty/loading/error/invalid-date/archived states, `FIN-REC-001` labels, zero avatars, Light/Dark parity, `>= 48 dp` targets, `!isLocked` guard | Passes `reportsScreensUi` tests, `tsc=0`, `eslint=0`, `HardcodedColors=0` | UI & Redesign Rule Review |
| **`F11-T07`** | `SCR-23` `ConsolidatedReportsScreen` UI & `Reports` Tab Mode | Implement `SCR-23` Owner Consolidated Reports mode inside `WorkspaceShell` -> `Reports` tab (`SegmentedControl`: `Business` \| `Consolidated` per `W4-F11-Q3`, zero new `RootStackParamList` route), currency-segregated cards, business subset & `Archived` pills, `FLAG_SECURE` in salary view (`W4-F11-Q4`), and consolidated export sheet. | `F11-T06` | `FR-REPORT-004`, `AC-REPORT-003`, `OD-001`, `OD-010`, `D1–D3` | `src/features/reports/screens/ConsolidatedReportsScreen.tsx`, `src/navigation/WorkspaceShellScreen.tsx` *(no `RootNavigator.tsx`/`types.ts` route additions)*, `tests/unit/features/reportsScreensUi.test.tsx` | UI tests: multi-currency banner + separate totals, Owner switch reset, archived badge visibility, Light/Dark & `>= 48 dp` | Passes `reportsScreensUi` tests + `appShellAndNavigation` parity | Navigation & UI Review |
| **`F11-T08`** | `NFR-PERF-002` `100k`-Row Benchmark, Release APK & Physical QA | Execute `100,000`-row 5-year benchmark, full Jest suite, `arm64-v8a` Release APK (`ANDROID_HOME=R:\`), read-only OPPO A16 QA (`Violet Light` & `Dark Ledger`), sync `screen-inventory.md`, `TASKS.md`, `CHANGELOG.md`. | `F11-T07` | `NFR-PERF-002`, `AC-REPORT-001`–`003`, all governance rules | `tests/integration/features/reportsPerformance.test.ts`, `docs/03-ui-ux/device-verification/w4_f11_*.png`, `docs/04-planning/wave-4-feature-11-completion-report.md`, docs sync | Full `tsc`, `eslint`, `npx jest --runInBand`, `NFR-PERF-002` (`<= 1.5 s` / `<= 3.0 s`), APK SHA-256, OPPO A16 screenshots | Monthly `<= 1.5 s` & 5-yr `<= 3.0 s` proven on SQLite; all checks green | Final Owner Acceptance Gate (`W4-F11`) |

---

## 14. Required Verification, Testing & Android QA Plan

1. **Automated Unit & SQLite Integration Suites (Isolated Test DBs Only):**
   - `reportPolicy.test.ts`: `FIN-REC-001` metric calculation, Day $N$ closing == Day $N+1$ opening cash, `OD-010` multi-currency non-summation, RFC 4180 CSV escaping + formula neutralization.
   - `businessReports.test.ts` & `consolidatedReports.test.ts`: All 7 report categories (`FR-REPORT-001`–`003`), finalized payroll snapshot immutability after salary rate edit (`AC-REPORT-002`), attendance history & correction audit trail, advance `Issued - Repaid == Outstanding`, closed-period `COUNT(*) == unchanged` after report view/export (`OD-007`), Owner A vs Owner B `0`-leakage (`AC-REPORT-003`), and `ARCHIVED` business inclusion (`OD-001`).
   - `reportUseCasesAndExport.test.ts`: `SessionGuard` fail-closed `TenantIsolationError`, invalid date rejection, offline PDF/CSV file write + cleanup, disk/export failure handling.
   - `reportsScreensUi.test.tsx`: `SCR-22` & `SCR-23` rendering, filter/date interactions, `FIN-REC-001` disclaimers, `OD-010` currency cards, text-only `CodeBadge` staff rows, `>= 48 dp` targets, `tabular-nums`, Light/Dark theme parity, `!isLocked` guard, and `FLAG_SECURE` call in Salary mode.
   - `reportsPerformance.test.ts`: Deterministic `100,000`-row 5-year seeded SQLite timing proving `NFR-PERF-002` (`<= 1.5 s` monthly / `<= 3.0 s` 5-year).
2. **Android Release Build & Physical OPPO A16 (`CPH2269`) QA:**
   - Prebuild & Release build (`$env:ANDROID_HOME = 'R:\'; $env:ANDROID_SDK_ROOT = 'R:\'; .\gradlew.bat assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a`).
   - Live device verification on OPPO A16 without modifying live `Beta` financial records (multi-business / populated report tests executed either on isolated disposable owner profile or verified automated SQLite tests so `Beta` stays untouched), verifying `Violet Light` & `Dark Ledger`, offline export/share intent, scrolling, and zero console/logcat sensitive leaks.

---

## 15. Risks & Owner Decision Status

### Key Technical Risks & Mitigations
1. **Large-Dataset Aggregation Latency (`NFR-PERF-002`):** `salary_payments` (`idx_sal_pay_item`) and `advance_repayments` (`idx_adv_rep_adv`) lack leading `(business_id, date)` indexes in `schema v3`. *Mitigation:* Aggregate via indexed `payroll_periods` / `salary_advances` / `payment_records` joins in SQLite and measure against the `100,000`-row benchmark in `F11-T08`; request separate explicit Project Owner approval before any `v4` index migration.
2. **Hermes Memory Pressure During Large Exports:** Buffering thousands of formatted rows into DOM/HTML strings on `3 GB` Android devices (`OPPO A16`) can cause OOM. *Mitigation:* Stream aggregate CSV chunks via `expo-file-system` and cap raw detail tables in PDF exports with explicit aggregate summaries.
3. **Live `Beta` DB Integrity During Physical QA:** Populating fake financial transactions into `Beta` violates device QA discipline (`DEF-014-003`). *Mitigation:* Run physical QA read-only on `Beta` and exercise populated/multi-currency report flows via isolated SQLite/Jest integration tests (or disposable isolated owner profile only if approved).

### Owner Decision Resolution (`2026-12-06`) — SCR-22 Drilldown Approved
- **Resolved (`W4-F11-Q1`–`Q4`):** `Q1 = Option A` (`expo-print` + `expo-sharing`, pure-TS CSV), `Q2 = Both` (Share Sheet + Save to Downloads), `Q3 = Reports tab` (`Business` | `Consolidated` mode; no `RootStack` route), `Q4 = YES` (`FLAG_SECURE` for Salary/Payroll reports when `security.flagSecureEnabled` is on). See §17 and [wave-4-owner-decision-record.md](wave-4-owner-decision-record.md).
- **Resolved Owner Decision (2026-12-06):** **`SCR-22` Transaction-Row Drilldown = Option B (APPROVED).** Eligible transaction/detail rows navigate to existing `IncomeDetail` (`{ incomeId }`), `ExpenseDetail` (`{ expenseId }`), and `SalarySlip` (`{ payrollItemId }`) routes. No new route or `RootStackParamList` change is authorized; archived-business read-only protections remain unchanged.

---

## 16. Acceptance Criteria & Authorization Gate Status

### Acceptance Criteria (`W4-F11` Complete Only When All Pass)
1. `FR-REPORT-001`–`004` & `AC-REPORT-001`–`003` pass 100% in unit + SQLite integration + UI suites.
2. `FIN-REC-001`, `OD-001`, `OD-007`, and `OD-010` invariants hold across both `SCR-22` and `SCR-23`.
3. `NFR-PERF-002` benchmarks pass (`<= 1.5 s` monthly, `<= 3.0 s` 5-year on seeded `100,000`-row SQLite DB).
4. `tsc=0`, `eslint=0`, full `npx jest --runInBand` passes with zero weakened/skipped tests, and `arm64-v8a` Release APK + OPPO A16 captures are verified.
5. `W4-F12` (`SCR-24`–`SCR-26`, `SCR-28`) remains strictly untouched (`NOT_IMPLEMENTED`).

### Authorization Gate Status Summary (Synchronized `2026-12-06`)

See [WAVE-4-AUTHORIZATION-GATE-AUDIT.md](WAVE-4-AUTHORIZATION-GATE-AUDIT.md) for the complete preflight & governance audit:

| Scope / Gate | Exact Status |
|---|---|
| `W4-F2` | `COMPLETED / OWNER_APPROVED` (`2026-12-06`; see [f2-t06-dashboard-final-completion-report.md](../05-testing/f2-t06-dashboard-final-completion-report.md)) |
| `W4-F11` scope & `Q1`–`Q4` | `SCOPE_APPROVED` |
| `W4-F11` `SCR-22` drilldown | `APPROVED — Option B` (existing detail routes) |
| `W4-F11` technical preflight | `PENDING / AUDIT REQUIRED` *(static check done; package install, `expo prebuild`, and device verification pending post-start `F11-T01`)* |
| `W4-F11` implementation | `NOT_STARTED / START_AUTHORIZATION_REQUIRED` |
| `W4-F12` | `NOT_IMPLEMENTED / NOT_AUTHORIZED` |


---

## 17. Project Owner Decision Resolution — 2026-12-06

The Project Owner explicitly approved W4-F2, approved the W4-F11 scope, selected Q1–Q4, and approved SCR-22 transaction-row drilldown Option B on 2026-12-06. The canonical decision record is [wave-4-owner-decision-record.md](wave-4-owner-decision-record.md).

| Decision | Approved choice |
|---|---|
| W4-F2 dependency | Approved; W4-F2 is COMPLETED / OWNER_APPROVED |
| W4-F11 scope | Approved: SCR-22 and SCR-23 within the exclusions in this document |
| W4-F11-Q1 | Option A: expo-print + expo-sharing for PDF; pure-TypeScript CSV |
| W4-F11-Q2 | Both Share Sheet and Save to Downloads |
| W4-F11-Q3 | Business / Consolidated mode inside the existing Reports tab; no new SCR-23 stack route |
| W4-F11-Q4 | Salary/Payroll reports honor security.flagSecureEnabled and apply FLAG_SECURE when enabled |

The former unresolved-decision list in §15 is retained as historical context; the decisions above supersede it.

### Implementation authorization remains separate

The Project Owner approved the scope and decisions, but did not issue an explicit instruction to start implementation. W4-F11 is therefore SCOPE_APPROVED / NOT_STARTED / SCR-22 DRILLDOWN APPROVED (Option B) / START_AUTHORIZATION_REQUIRED. Before F11-T01 begins, preserve the approved Option B navigation behavior, then complete live Expo SDK/package compatibility verification, offline Android PDF generation, Share Sheet and Downloads delivery, temporary-file lifecycle, and privacy behavior. Any required schema/index or route-contract change must return for separate approval.

W4-F12 remains NOT_IMPLEMENTED and excluded.

---

## 18. F11-T01 Preflight Preparation (Documentation Only)

The execution checklist is prepared in [W4-F11-T01-PREFLIGHT-PREPARATION.md](W4-F11-T01-PREFLIGHT-PREPARATION.md). It records the current SDK/package baseline, the ignored Android workspace safety condition, and the future dependency, prebuild, PDF/offline, Share Sheet, SAF, privacy, and regression verification sequence.

This preparation performed no package installation, expo prebuild, Gradle build, device verification, application source/test change, schema change, or navigation change. Live technical preflight remains NOT_RUN / PENDING; W4-F11 remains NOT_STARTED / START_AUTHORIZATION_REQUIRED.

## Project Owner Final Decision — W4-F11 Acceptance & W4-F12 Authorization — 2026-12-07

Authenticated Project Owner: `ezhilselvan1109` (repository owner), acting through the connected GitHub account.

### W4-F11 — Final Owner Acceptance

- **Decision:** `OWNER_APPROVED` — Wave 4 Feature 11 (Reports & Exports: `SCR-22` Business Reports and `SCR-23` Consolidated Reports) is formally accepted as completed on `dev`.
- **Accepted implementation:** `F11-T01` through `F11-T08`, ending at commit `8cbcbd11710d4afe97fea9eeb6cc2e9b07ae446f`.
- **Evidence accepted:** Completion report, recorded typecheck/lint results, Jest (`50/50` suites; `239/239` tests), 100,000-row benchmark, Android arm64-v8a Release APK and SHA-256, and five committed OPPO A16 QA screenshots.
- **Known QA limitations retained:** The additional physical Dark Ledger screenshot and the post-Salary `FLAG_SECURE` release/logcat check were not completed because the device disconnected. Those checks remain explicitly unverified; this acceptance does not relabel them as passed.
- **CI qualification:** No GitHub Actions workflow run or commit status check was found for the final commit during this review. The recorded test results are accepted as documented local execution results, not represented as GitHub-hosted CI results.
- **Disposition:** W4-F11 status is `COMPLETED / OWNER_APPROVED`. No further F11 implementation is authorized or required by this decision.

### W4-F12 — Explicit Start Authorization

- **Decision:** `OWNER_AUTHORIZED_TO_START` — The Project Owner explicitly authorizes commencement of Wave 4 Feature 12, Google Drive Backup & Restore (`SCR-24`, `SCR-25`, `SCR-26`, `SCR-28`), effective `2026-12-07`.
- **Authorized work:** Begin with requirements/architecture and existing backup foundation inspection, then produce a scoped execution plan, dependency/security review, and implementation sequence for the approved W4-F12 screens and flows. Proceed sequentially under the repository's existing governance, test, privacy, encryption, offline-first, and migration guardrails.
- **Status remains:** `AUTHORIZED / NOT_STARTED` until implementation actually begins; then update to `IN_PROGRESS`. It is **not** marked implemented or completed by this authorization.
- **Existing deferral:** `STEP-7.7` physical Device A → Device B backup/restore verification remains `DEFERRED` pending availability of a second physical Android device. This authorization permits planning and implementation work but does not falsely close that hardware acceptance requirement.
- **Guardrails:** Preserve encrypted `RVBAK2` backup format, fail-closed crypto behavior, authenticated Google Drive integration, tenant isolation, and safe restore/migration semantics. Do not weaken tests, fabricate physical-device evidence, or use live Beta financial data for destructive QA. Any material schema/ADR/security decision requiring Owner resolution must be documented and presented before crossing that decision gate.
- **Scope boundary:** This authorization covers W4-F12 only; it does not authorize unrelated features or change previously approved exclusions.

