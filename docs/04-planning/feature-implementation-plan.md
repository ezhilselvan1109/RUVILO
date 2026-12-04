# RUVILO Feature Implementation Plan (`13` MVP Modules — Step 13)

**Document Version:** `1.0.0` (`2026-12-03`; Phase 4 Governance Sync `2026-12-04`) | **Phase / Step:** Phase 3 — Step 13 (`COMPLETED / Owner Approved 2026-12-03`)
**Target Platform:** Android (`API 26+`), TypeScript Strict, SQLite + SQLCipher (`25` Tables)  
**Dependencies Already Seeded in `src/`:** Core value objects (`MoneyPaise`, `BusinessDate`, `Logger`, `SessionStore`), SQLCipher DB foundation (`ExpoSQLiteClient`, `KeyManager`, `MigrationRunner`, `TransactionManager`, `0001_initial_mvp_schema.ts`), `OwnerRepository`, `BusinessRepository`, `BackupHistoryRepository`, `QuickCryptoProvider` + `RVBAK2` streaming (`FileChunkedStreamAdapters`), and `RestoreStateStore`.

---

## 1. Phase 4 Execution Sequence

Features build bottom-up along strict dependency edges so **every module delivers passing unit + integration tests before wiring UI**:

```text
Wave 1 (Foundation UI & Context):
  [Step 24 UI Component Library] -> [1. Owner & Business] + [13. Security & App Lock]
Wave 2 (Workforce & Daily Ledger):
  [3. Employees] -> [4. Attendance (OD-002)] & [5. Salary Config (OD-011)]
  [8. Income] + [9. Expenses (OD-007)] + [10. Cash Management (OD-014)]
Wave 3 (Compensation & Financial Closing):
  [6. Salary Advances (OD-004)] -> [7. Payroll & Installments (OD-002/003/005/006)]
Wave 4 (Insights & Disaster Recovery):
  [2. Full Dashboard Metrics] + [11. Business & Consolidated Reports (OD-010)]
  [12. Google Drive Backup & Restore (PKCE OAuth + appDataFolder + OD-008/013)]
```

---

## 2. Detailed Feature Module Breakdown

### Feature 1: Owner & Business Management (`src/features/owner/`, `src/features/business/`)
- **Requirements & Decisions:** `FR-OWNER-001`..`004`, `FR-BUSINESS-001`..`005`, `OD-001`, `OD-010`.
- **Dependencies:** SQLCipher DB foundation, `SessionStore`, `AppLock` (`OD-009` when PIN enabled).
- **SQLite Tables:** `owners`, `businesses`, `income_categories`, `expense_categories` (default category seeding on business creation).
- **Repositories:** Extend `SQLiteOwnerRepository`, `SQLiteBusinessRepository` + `CategoryRepository`.
- **Use Cases:** `CreateOwnerUseCase`, `UpdateOwnerUseCase`, `SwitchOwnerUseCase`, `CreateBusinessUseCase` (seeds default categories atomically), `UpdateBusinessUseCase`, `ArchiveOrDeleteBusinessUseCase` (`OD-001` count guard).
- **Screens & Components:** `SCR-01`, `SCR-02`, `SCR-04`, `SCR-05`, `SCR-06`, `SCR-08`; `ContextHeader`, `OwnerSwitcherModal`, `BusinessSwitcherModal`, `AppInput`, `SelectDropdown`, `ConfirmationModal`.
- **Tests:** Cross-owner isolation query tests, empty vs non-empty `OD-001` delete guard, default category seed transaction test, owner/business switch store reset test.
- **Acceptance Criteria:** `AC-OWNER-001`..`003`, `AC-BUSINESS-001`..`004`.

### Feature 2: Dashboard (`src/features/dashboard/`)
- **Requirements & Decisions:** `FR-DASH-001`, `FR-DASH-002`, `NFR-USABILITY-001`, `FIN-REC-001`.
- **Dependencies:** Features 1, 4, 6, 8, 9, 10 (falls back cleanly to `0` metrics if child modules empty).
- **SQLite Tables (Read-only queries):** `attendance`, `income_transactions`, `expense_transactions`, `payment_records`, `cash_adjustments`, `salary_advances`.
- **Repositories:** `DashboardSummaryQueryRepository` (strictly parameterized read aggregates scoped by `(business_id, owner_id)`).
- **Use Cases:** `GetDashboardSnapshotUseCase` (computes Today's Attendance pill, Month Income/Paid Expenses, **Cash Balance**, **Operating Surplus**, **Cash-Basis Net Profit** [`Total Active Income − (Non-Salary Operating Expenses + Paid Salary Expenses)`], separate **Payable Salaries**, Total Open Advances, Recent 10 activity items in `< 300 ms`).
- **Screens & Components:** `SCR-07`; `ContextHeader`, `MetricCard`, `TransactionRow`, `LoadingSkeleton`, `EmptyState`.
- **Tests:** Unit reconciliation asserting Cash Balance != Cash-Basis Net Profit when cash drawer deposits or advance issuances exist, and asserting unpaid finalized payroll increases Payable Salaries without reducing Cash-Basis Net Profit; business switch isolation test.
- **Acceptance Criteria:** `AC-DASH-001`, `NFR-USABILITY-001`.

### Feature 3: Employees (`src/features/employees/`)
- **Requirements & Decisions:** `FR-EMPLOYEE-001`..`004`, `NFR-SCALABILITY-001`.
- **Dependencies:** Feature 1.
- **SQLite Tables:** `employees`.
- **Repositories:** `SQLiteEmployeeRepository`.
- **Use Cases:** `CreateEmployeeUseCase`, `UpdateEmployeeUseCase`, `ToggleEmployeeStatusUseCase` (deactivate/reactivate preserving history), `SearchEmployeesUseCase`.
- **Screens & Components:** `SCR-09`, `SCR-10`; `AppInput`, `DatePickerField`, `ListCard`, `ConfirmationModal`, `EmptyState`.
- **Tests:** Composite FK isolation across businesses, duplicate `employee_code` rejection within same business (allowed across distinct businesses), deactivation retention test.
- **Acceptance Criteria:** `AC-EMPLOYEE-001`, `AC-EMPLOYEE-002`.

### Feature 4: Attendance (`src/features/attendance/`)
- **Requirements & Decisions:** `FR-ATTENDANCE-001`..`004`, `OD-002` Option C, `OD-012`.
- **Dependencies:** Feature 3, Feature 7 (`payroll_items` finalized check).
- **SQLite Tables:** `attendance`, `attendance_correction_history`, `leave_records`, `payroll_adjustments`.
- **Repositories:** `SQLiteAttendanceRepository`, `AttendanceCorrectionRepository`.
- **Use Cases:** `MarkSingleAttendanceUseCase`, `BulkMarkAttendanceUseCase` (`<= 600 ms` for `200` staff in single `BEGIN IMMEDIATE`), `CorrectAttendanceWithAuditUseCase` (records immutable correction history; if finalized payroll covers date, computes pay delta via `PayrollAdjustmentCalculator` without altering finalized `payroll_items`), `GetMonthlyAttendanceSummaryUseCase`.
- **Screens & Components:** `SCR-11`; `AttendanceRow`, `DatePickerField`, `AppSwitch`, `ConfirmationModal`, `ToastBanner`.
- **Tests:** Duplicate `(business_id, employee_id, attendance_date)` uniqueness rejection, `200`-employee bulk mark benchmark, finalized-payroll correction audit + pending `payroll_adjustments` generation test.
- **Acceptance Criteria:** `AC-ATTENDANCE-001`..`004`.

### Feature 5: Salary Configuration (`src/features/salary/`)
- **Requirements & Decisions:** `FR-SALARY-001`, `FR-SALARY-002`, `OD-003`, `OD-011`.
- **Dependencies:** Feature 3.
- **SQLite Tables:** `salary_structures`, `salary_structure_history`.
- **Repositories:** `SQLiteSalaryStructureRepository`.
- **Use Cases:** `UpsertSalaryStructureUseCase` (atomically updates active structure + closes previous `effective_to_date` and inserts next `version_number` into `salary_structure_history`), `GetSalaryRevisionHistoryUseCase`.
- **Screens & Components:** `SCR-12`; `CurrencyInput`, `SelectDropdown`, `DatePickerField`, `ListCard`.
- **Tests:** Policy rules for `MONTHLY` (`CALENDAR_DAYS`) vs `FIXED` (`NONE` default), `half_day_ratio_bps` validation, OT rate rules, immutability of prior revisions & finalized payrolls.
- **Acceptance Criteria:** `AC-SALARY-001`, `AC-SALARY-002`.

### Feature 6: Salary Advance (`src/features/advances/`)
- **Requirements & Decisions:** `FR-ADVANCE-001`..`004`, `OD-004`, `FIN-REC-001`.
- **Dependencies:** Feature 3, Feature 10 (`payment_records`).
- **SQLite Tables:** `salary_advances`, `advance_repayments`, `payment_records`.
- **Repositories:** `SQLiteSalaryAdvanceRepository`.
- **Use Cases:** `IssueSalaryAdvanceUseCase` (allows multiple concurrent advances per `OD-004`; posts single `OUTFLOW` in `payment_records`; never inserts an `expense_transactions` row or reduces Cash-Basis Net Profit!), `RecordManualAdvanceRepaymentUseCase` (validates `amount <= outstanding`, posts `INFLOW` in `payment_records`), `ReverseAdvanceUseCase`.
- **Screens & Components:** `SCR-13`; `MetricCard`, `CurrencyInput`, `ListCard`, `TransactionRow`, `ConfirmationModal`.
- **Tests:** Concurrent open advances balance sum invariant, over-repayment rejection, Cash-Basis Net Profit non-pollution verification (`payment_records` updated while `income_transactions`/`expense_transactions` untouched).
- **Acceptance Criteria:** `AC-ADVANCE-001`..`003`.

### Feature 7: Payroll & Installment Payments (`src/features/payroll/`)
- **Requirements & Decisions:** `FR-PAYROLL-001`..`004`, `OD-002`, `OD-003`, `OD-005`, `OD-006`, `OD-011`, `OD-012`, `ARCH-FIX-001` §B–D.
- **Dependencies:** Features 3, 4, 5, 6, 9, 10.
- **SQLite Tables:** `payroll_periods`, `payroll_items`, `payroll_adjustments`, `salary_payments`, `advance_repayments`, `expense_transactions`, `payment_records`.
- **Repositories:** `SQLitePayrollRepository`.
- **Use Cases:** `GeneratePayrollPeriodUseCase` (manual per `OD-006`, domain `PayrollCalculator` computes `Monthly`/`Daily`/`Hourly`/`Fixed`, proration, OT, half-day `bps`, unpaid leaves, pending `OD-002` adjustments), `FinalizePayrollPeriodUseCase` (snapshots all values + stamps `FINALIZED` activating DB trigger + applies selected advance deductions atomically with partial unique index guard), `PaySalaryInstallmentUseCase` (`OD-005` single or partial payout inside one `BEGIN IMMEDIATE`: inserts `salary_payments`, 1:1 `expense_transactions` under `'SALARY_PAYMENTS'`, and `payment_records` `OUTFLOW`), `BuildSalarySlipUseCase`.
- **Screens & Components:** `SCR-14`, `SCR-15`, `SCR-16`; `MetricCard`, `ListCard`, `CurrencyInput`, `ConfirmationModal`, `AppButton`.
- **Tests:** `100`-employee payroll calc benchmark (`<= 1.5s`), DB immutability trigger tamper rejection, duplicate advance deduction rejection, partial installment over-pay guard & 1:1 expense/cash double-counting prevention test.
- **Acceptance Criteria:** `AC-PAYROLL-001`..`004`.

### Feature 8: Income Management (`src/features/income/`)
- **Requirements & Decisions:** `FR-INCOME-001`..`003`, `OD-007`.
- **Dependencies:** Feature 1, Feature 9/10 (`closed_periods`, `payment_records`, `attachments`).
- **SQLite Tables:** `income_categories`, `income_transactions`, `payment_records`, `attachments`.
- **Repositories:** `SQLiteIncomeRepository`.
- **Use Cases:** `CreateIncomeUseCase` (checks `closed_periods`, writes transaction + `INFLOW` `payment_records` + attachment metadata atomically), `UpdateOrDeleteIncomeUseCase`, `ReverseIncomeUseCase` (for closed-month/audit corrections).
- **Screens & Components:** `SCR-18`, `SCR-19`; `CurrencyInput`, `SelectDropdown`, `DatePickerField`, `TransactionRow`, `BottomSheetModal`.
- **Tests:** Closed period write-block test, attachment SHA-256 cleanup/orphan prevention, atomic reversal rollback test.
- **Acceptance Criteria:** `AC-INCOME-001`..`003`.

### Feature 9: Expense Management (`src/features/expenses/`)
- **Requirements & Decisions:** `FR-EXPENSE-001`..`003`, `OD-007`, `ARCH-FIX-001` §D.
- **Dependencies:** Feature 1, Feature 7 (protecting salary-linked rows), Feature 10.
- **SQLite Tables:** `expense_categories`, `expense_transactions`, `payment_records`, `attachments`.
- **Repositories:** `SQLiteExpenseRepository`.
- **Use Cases:** `CreateExpenseUseCase`, `UpdateOrDeleteExpenseUseCase` (blocks manual edit/delete when `salary_payment_id IS NOT NULL` or month is `CLOSED`), `ReverseExpenseUseCase`, `CloseMonthUseCase` & `ReopenMonthWithAuditUseCase` (`OD-007`).
- **Screens & Components:** `SCR-18`, `SCR-19`, `SCR-21`; `CurrencyInput`, `SelectDropdown`, `TransactionRow`, `ConfirmationModal`.
- **Tests:** Closed month edit guard & reopen audit log test, salary-linked expense direct-mutation lock test, receipt attachment verification.
- **Acceptance Criteria:** `AC-EXPENSE-001`..`002`.

### Feature 10: Cash Management (`src/features/cash/`)
- **Requirements & Decisions:** `FR-CASH-001`, `FR-CASH-002`, `OD-014`, `FIN-REC-001`.
- **Dependencies:** Features 6, 7, 8, 9.
- **SQLite Tables:** `payment_records`, `cash_adjustments`.
- **Repositories:** `SQLiteCashRepository`.
- **Use Cases:** `RecordCashAdjustmentUseCase` (`OPENING_BALANCE`, `OWNER_DEPOSIT`, `OWNER_WITHDRAWAL`, `DRAWER_CORRECTION` strictly `CASH`), `GetCashAndChannelSummaryUseCase` (computes **Cash Balance**, channel `UPI`/`Bank`/`Card` inflows/outflows, **Operating Surplus**, **Cash-Basis Net Profit** per `FIN-REC-001`, and **Payable Salaries** separately).
- **Screens & Components:** `SCR-17`, `SCR-20`; `MetricCard`, `CurrencyInput`, `SelectDropdown`, `TransactionRow`.
- **Tests:** Non-CASH rejection check on `cash_adjustments`, exact `FIN-REC-001` equation reconciliation test (`Cash Balance` vs `Operating Surplus` vs `Cash-Basis Net Profit` vs `Payable Salaries`).
- **Acceptance Criteria:** `AC-CASH-001`, `AC-CASH-002`.

### Feature 11: Reports & Exports (`src/features/reports/`)
- **Requirements & Decisions:** `FR-REPORT-001`..`004`, `OD-001`, `OD-007`, `OD-010`, `NFR-PERF-002`.
- **Dependencies:** Features 1–10.
- **SQLite Tables (Read-Only):** All business financial & workforce tables + `businesses` + `owners`.
- **Repositories:** `ReportQueryRepository`, `ConsolidatedReportRepository`.
- **Use Cases:** `GenerateBusinessReportUseCase` (Income, Expense, Cash Flow, Attendance, Salary, Advances, Employees — verifying viewing NEVER creates a `closed_periods` row per `OD-007`), `GenerateConsolidatedOwnerReportUseCase` (strictly `active_owner_id`, includes `ARCHIVED` businesses, segregates currency buckets strictly per `OD-010`), `ExportReportPdfCsvUseCase` (offline Android share sheet).
- **Screens & Components:** `SCR-22`, `SCR-23`; `ReportChartCard`, `MetricCard`, `DatePickerField`, `AppButton`.
- **Tests:** `100,000`-row / `5`-year performance target verification, zero cross-owner leakage, zero cross-currency summation, CSV escaping & PDF generation tests.
- **Acceptance Criteria:** `AC-REPORT-001`..`003`.

### Feature 12: Google Drive Backup & Restore (`src/features/backup/`, `src/features/restore/`, `src/infrastructure/`)
- **Requirements & Decisions:** `FR-BACKUP-001`..`004`, `FR-RESTORE-001`..`003`, `OD-008`, `OD-013`, `ADR-010`, `ADR-011`, `ADR-012`.
- **Dependencies:** `QuickCryptoProvider` (`Step 7.4` verified), `ChunkedArchiveFormat` (`RVBAK2`), `FileChunkedStreamAdapters`, `RestoreStateStore`, `MigrationRunner`.
- **SQLite Tables:** `backup_history`, `application_settings`, plus snapshot of all 25 tables + `attachments/`.
- **Repositories & Infrastructure:** `BackupHistoryRepository`, `GoogleOAuthPkceClient` (`expo-auth-session` / PKCE using `drive.appdata` only, tokens in `expo-secure-store`), `GoogleDriveAppDataClient` (resumable upload, `files.list`, media download), `AndroidWorkManagerScheduler`, `ZipArchiveService`.
- **Use Cases:** `ConfigureRecoveryCredentialsUseCase`, `RunManualBackupUseCase` (`VACUUM INTO` snapshot -> bundle ZIP -> `manifest.json` SHA-256 -> `RVBAK2` dual-slot AES-256-GCM stream -> resumable Drive upload -> log `backup_history`), `ExecuteDriveRestoreUseCase` (download -> decrypt with Passphrase or Recovery Key -> verify GCM tag & SHA-256 -> warn if older (`OD-008`) -> create & verify safety copy -> write `restore_state.json` -> swap -> `MigrationRunner` + `PRAGMA foreign_key_check` -> clear marker).
- **Screens & Components:** `SCR-24`, `SCR-25`, `SCR-26`, `SCR-28`; `ConfirmationModal`, `ToastBanner`, `AppInput`, `AppSwitch`.
- **Tests:** Full encrypted ZIP+`RVBAK2` round-trip, wrong credential/tamper preservation test, offline & revoked OAuth graceful failure, interrupted swap crash-recovery restart test (`Step 7.7` physical Device A -> B queued in deferred QA milestone).
- **Acceptance Criteria:** `AC-BACKUP-001`..`003`, `AC-RESTORE-001`..`003`.

### Feature 13: Security & Settings (`src/features/settings/`, `src/core/`)
- **Requirements & Decisions:** `FR-SETTINGS-001`, `FR-SETTINGS-002`, `OD-009`, `OD-010`, `SEC-001`–`005`.
- **Dependencies:** `KeyManager`, `SessionStore`, `expo-local-authentication`.
- **SQLite / Secure Store:** `application_settings`, `income_categories`, `expense_categories`; `SecureStore` (`ruvilo.app_pin.hash`, lockout counters).
- **Use Cases:** `ConfigureAppLockUseCase` (salted PBKDF2-HMAC-SHA256 PIN verification & exponential lockout), `VerifyUnlockUseCase` (PIN + Biometric fallback), `UpdatePreferencesUseCase`, `ManageCustomCategoriesUseCase`, `ResetLocalApplicationDataUseCase`.
- **Screens & Components:** `SCR-03`, `SCR-27`; `AppSwitch`, `ConfirmationModal`, `AppInput`.
- **Tests:** PIN hashing + backoff lockout verification, biometric fallback, `Logger` secret-redaction check, full reset cleanup verification.
- **Acceptance Criteria:** `AC-SETTINGS-001`, `AC-SETTINGS-002`.

---

## 3. Wave 2 Execution Summary (`COMPLETED / OWNER_APPROVED` — `2026-12-04`)

- **Wave 2 Status:** **`COMPLETED / OWNER_APPROVED`** (`2026-12-04` — Owner Authorized Start `2026-12-03`; all `6` feature modules across `7` tracker rows `W2-F3`, `W2-F4`, `W2-F5`, `W2-F5-EXT`, `W2-F8`, `W2-F9`, & `W2-F10` `OWNER_APPROVED`, formally closed on `2026-12-04` per [wave-2-closure-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-closure-assessment.md); explicit preservation of `6` deferred QA items; **`WAVE-3` is `IN_PROGRESS` (`W3-F6` & `W3-F7` `OWNER_APPROVED`); `WAVE-4` remains `NOT_STARTED` / `NOT_AUTHORIZED`**)
- **Prerequisite Baseline:** `WAVE-1` (`OWNER_APPROVED 2026-12-03`, commit `8f370059977a03c34550c490f68059bfc814eba7`)
- **Cross-Cutting Mandatory Constraints Across All 6 Wave 2 Features:**
  - **Android-Only (`API 26+`):** No iOS targets, iOS UI, or iOS validation.
  - **Offline-First (`NFR-OFFLINE-001`):** `100%` of CRUD, search, attendance batching, salary revisions, transactions, month closing, and cash drawer calculations run locally on SQLCipher without network connectivity.
  - **Strict Tenant Isolation (`FR-OWNER-004`, `FR-BUSINESS-005`, `NFR-INTEGRITY-001`):** All queries and mutations pass through `SessionGuard` / `TenantScope`, stamp `owner_id` & `business_id`, use parameterized SQL (`?`), and rely on composite `UNIQUE (id, business_id)` foreign keys in `0001_initial_mvp_schema.ts`. Archived businesses (`OD-001`) are strictly read-only.
  - **Minor Units & Calendar Integrity:** All money stored as integer `*_paise` (`MoneyPaise`); calendar dates validated via `BusinessDate` (`YYYY-MM-DD`) and months via `YYYY-MM`.
  - **Full Readiness Matrix:** Detailed per-feature breakdown (objectives, requirement refs, dependencies, tables, repository/use-case contracts, screens/navigation, business rules & owner decisions, unit/integration testing, isolation, offline-first, acceptance criteria, and Definition of Done) is documented in [wave-1-approval-and-wave-2-readiness-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-1-approval-and-wave-2-readiness-report.md).

| # | Wave 2 Feature | Primary Tables | Screens & Route Scope | Key Approved Rules / ODs | Planned Gate Checks |
|---|---|---|---|---|---|
| **1** | **Employee Management** (`src/features/employees/`) — **`OWNER_APPROVED` (`2026-12-03`)** | `employees` | `SCR-09` (Team root), `SCR-10` | `FR-EMPLOYEE-001`..`004`, `AC-EMPLOYEE-001`..`002`, `NFR-SCALABILITY-001`, per-business unique `employee_code`, soft `Inactive` lifecycle preserving history | `tsc`, `eslint`, unit + SQLite integration tests (`43/43` `PASS`), Release APK (`45,005,421` B) + OPPO A16 regression ([wave-2-feature-3-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-3-completion-report.md)) |
| **2** | **Attendance** (`src/features/attendance/`) — **`OWNER_APPROVED` (`2026-12-03`)** | `attendance`, `attendance_correction_history`, `leave_records`, `payroll_adjustments` | `SCR-11` (Team stack) + `AttendanceHistory` | `FR-ATTENDANCE-001`..`004`, `AC-ATTENDANCE-001`..`004`, `OD-002` Option C, `OD-012` Option A (`Holiday` paid by default, `Leave` explicit `is_paid`), `<= 600 ms` bulk save (`NFR-PERF-001`) | `tsc`, `eslint`, Jest (`54/54` `PASS` — `200`-employee bulk tx + all `10` finalized-payroll `OD-002` + `OD-012` scenarios), Release APK (`45,064,209` B) + OPPO A16 ([wave-2-feature-4-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-4-completion-report.md)) |
| **3** | **Salary Configuration & Salary Templates** (`src/features/salary/`) — **`OWNER_APPROVED` (`2026-12-03`)** | `salary_structures`, `salary_structure_history`, `salary_templates` (`v2`) | `SCR-12` + `SalaryManagement`, `SalaryTemplateList`, `SalaryTemplateForm`, `SalaryTemplateDetails`, `AssignSalaryTemplate` (Team stack) | `FR-SALARY-001`..`002`, `AC-SALARY-001`..`002`, `OD-003` Hybrid (`Monthly` calendar-day vs `Fixed` unprorated default), `OD-011` Option C (`half_day_ratio_bps`, OT rules), non-mutating template versioning & archiving, atomic bulk assignment & explicit update rollout, `X current` / `Y older version` / `Z historical` count separation | `tsc`, `eslint`, Jest (`68/68` `PASS` — `v1 -> v2` migration, template CRUD/version/archive, multi-employee atomic assign + custom independence, finalized-payroll lock, `salary_structure_history` `INSERT`/`UPDATE` tenant triggers), Release APK (`45,167,065` B) + full 12-step OPPO A16 QA ([wave-2-feature-5-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-5-completion-report.md), [wave-2-feature-5-salary-templates-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-5-salary-templates-report.md)) |
| **4** | **Income** (`src/features/income/`) — **`OWNER_APPROVED` (`2026-12-04`)** | `income_categories`, `income_transactions`, `payment_records`, `attachments`, `closed_periods` | `SCR-17` (Money root), `SCR-18`, `SCR-19` (Money stack) | `FR-INCOME-001`..`003`, `AC-INCOME-001`..`002`, `OD-007` Option B (explicit close only; report view never closes month), atomic `INFLOW` `payment_records`, `FIN-REC-001` cash vs digital isolation, tenant-authorized SHA-256 app-private receipts | `tsc`, `eslint`, Jest (`18/18` suites, `76/76` tests `PASS` — `incomePolicy.test.ts` + `incomeManagement.test.ts`), clean Android prebuild + `arm64-v8a` Release APK (`45,241,813` B) + OPPO A16 `CPH2269` runtime ([wave-2-feature-8-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-8-completion-report.md), [wave-2-feature-8-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-8-final-review-report.md)) |
| **5** | **Expenses & Month Closing** (`src/features/expenses/`) — **`OWNER_APPROVED` (`2026-12-04`)** | `expense_categories`, `expense_transactions`, `payment_records`, `attachments`, `closed_periods`, `period_unlock_logs` | `SCR-17`, `SCR-18`, `SCR-19`, `SCR-21` (Money stack) | `FR-EXPENSE-001`..`003`, `AC-EXPENSE-001`..`002`, `OD-007` Option B (initial `CLOSED` omits unlock logs; auditable `REOPENED`/`RECLOSED`), `salary_payment_id IS NOT NULL` & `SALARY_PAYMENTS` protection, atomic `OUTFLOW` `payment_records`, shared `AttachmentStoragePort` | `tsc`, `eslint`, Jest (`20/20` suites, `86/86` tests `PASS`), clean Android prebuild + `arm64-v8a` Release APK (`45,322,457` B) + OPPO A16 `CPH2269` QA ([wave-2-feature-9-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-9-completion-report.md), [wave-2-feature-9-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-9-final-review-report.md)) |
| **6** | **Cash Management** (`src/features/cash/`) — **`OWNER_APPROVED` (`2026-12-04`)** | `payment_records`, `cash_adjustments`, `income_transactions`, `expense_transactions`, `salary_advances`, `advance_repayments`, `payroll_items` | `SCR-17` (Money root), `SCR-20` (Money stack), `SCR-07` (`Cash Drawer` quick action) | `FR-CASH-001`..`002`, `AC-CASH-001`..`002`, `OD-014` Option A, `FIN-REC-001` four-metric separation, & Owner `Q1`–`Q6` (`OPENING_BALANCE`/`OWNER_DEPOSIT` `INFLOW`-only, max 1 active `OPENING_BALANCE`, `OWNER_WITHDRAWAL` `OUTFLOW`-only, reversal-only `v2`, `OD-007` closed-month guard, `Today`-default `Payment Channels Summary` In/Out/Net, negative cash warning) | `tsc`, `eslint`, Jest (`22/22` suites, `93/93` tests `PASS`), clean Android prebuild + `arm64-v8a` Release APK (`45,363,609` B) + OPPO A16 `CPH2269` QA ([wave-2-feature-10-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-10-completion-report.md), [wave-2-feature-10-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-feature-10-final-review-report.md)) |

---

## 4. Wave 2 Formal Closure (`OWNER_APPROVED`) & Wave 3 Execution State (`IN_PROGRESS` — `W3-F6` & `W3-F7` `OWNER_APPROVED`)

- **Wave 2 Formal Closure (`COMPLETED / OWNER_APPROVED`, `2026-12-04`):** All `6` Wave 2 modules (`W2-F3`, `W2-F4`, `W2-F5`, `W2-F5-EXT`, `W2-F8`, `W2-F9`, `W2-F10`) are implemented, verified (`tsc=0`, `eslint=0`, `22/22` Jest suites / `93/93` tests, `app-release.apk` `45,363,609` B, `85` OPPO A16 Wave 2 screenshots), and formally closed on `2026-12-04`, explicitly preserving all `6` deferred QA items (`REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED`, timed `30s`/`60s`/`300s` background auto-relock QA, `STEP-7.7` `DEFERRED`, full-scale benchmarks [`200`-employee scrolling, `100`-employee payroll `<= 1.5s`, `100,000` transactions], `W2-F5` validation banner screenshot note, and Windows `ANDROID_HOME=R:\` junction requirement). See [wave-2-closure-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-2-closure-assessment.md).
- **Wave 3 & Wave 4 Authorization Lock:** **`W3-F6` (`OWNER_APPROVED` `2026-12-04` — `F6-T01`–`F6-T12 COMPLETED`, reviewed implementation `31b7ab6cd8ef2735bc388883b8359b4212bf619a`, review `5dbecf06b76556fd54ca7a1e7c497a1108880c53`, per [wave-3-feature-6-final-review-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-final-review-report.md) & [wave-3-feature-6-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-6-approval-record.md))**, **`W3-F7` (`OWNER_APPROVED` `2026-12-04` — `F7-T01`–`F7-T16 COMPLETED`, `schema v3 ACTIVE`, `W3-F7-Q1`–`Q4` Option A, prior start-auth `3392054fed3a4e23897d707c19c62d24ace2e5cc`, reviewed implementation `d764ed9d5532a019ef209c013f9f6c50a603edd1`, final review `e6662111566e5990f1778370b6944534480b7383`, per [wave-3-feature-7-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-completion-report.md), [wave-3-feature-7-owner-final-review.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-owner-final-review.md), & [wave-3-feature-7-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-approval-record.md))**, **`WAVE-3` (`IN_PROGRESS`)**, and **`WAVE-4` (`NOT_STARTED / NOT_AUTHORIZED`)**.
- **Owner-Approved Wave 3 Decisions (`W3-Q1`–`W3-Q10` — `OWNER_APPROVED — Option A`, Approved `2026-12-04`):**
  - `W3-Q1` (`OWNER_APPROVED — Option A`): Block advance/manual-repayment creation in `CLOSED` months (`SCR-21` reopen required); preserve audited reversals.
  - `W3-Q2` (`OWNER_APPROVED — Option A`): Keep `schema v2` (no migration); allow advance cancellation (`CREATED -> CANCELLED`) only when zero repayments exist, reversing `payment_records` atomically (`PAYROLL_DEDUCTION` repayments only reversible via `W3-F7`).
  - `W3-Q3` (`OWNER_APPROVED — Option A`): Block new advances for `INACTIVE` staff; allow manual repayment settlement (`FR-EMPLOYEE-003`); allow non-blocking negative cash warning (`W2-F10` Q5 parity).
  - `W3-Q4` (`OWNER_APPROVED — Option A`): `SCR-13` supports employee-scoped view (`SCR-10`) and business-wide ledger hub (`SCR-07` / `SCR-09`).
  - **`W3-Q5` (`OWNER_APPROVED — Option A`, `2026-12-04`):** All three decisions approved as Option A:
    - *Decision 1:* Paid `LEAVE` & Paid `HOLIDAY` (`is_paid = 1`) earn standard daily working minutes; `HALF_DAY` follows `half_day_ratio_bps`; Unpaid Leave = `0` (consistent with `OD-012`).
    - *Decision 2:* `MONTHLY`/`FIXED` `MULTIPLIER` OT `Hourly Rate = base_amount_paise / (D_m × standard_hours_per_day)` (`DAILY` = `base_amount_paise / standard_hours_per_day`) using integer/`BigInt`/overflow-safe `round_half_up`; no fixed working-days divisor; existing `SCR-12` `MULTIPLIER` configs preserved.
    - *Decision 3:* Introduce `standard_work_minutes_per_day` (default `480` min = `8h`) via **forward-only `schema v3` migration** *([0003_standard_work_minutes.ts](file:///d:/learning/RUVILO/src/database/migrations/0003_standard_work_minutes.ts) — `ACTIVE / IMPLEMENTED` & `OWNER_APPROVED` under `W3-F7`)* across `salary_structures`, `salary_structure_history`, `salary_templates`, `payroll_items.standard_work_minutes_snapshot`, recreated `trg_payroll_items_immutable_snapshot`, `SCR-12`, Template Form, and `SCR-15`.
  - `W3-Q6` (`OWNER_APPROVED — Option A`): Outside active employment dates prorate as non-employed days; active-employment `UNMARKED` days visibly highlighted and must be resolved (never silently counted Present/Absent) before finalizing `MONTHLY` payroll.
  - `W3-Q7` (`OWNER_APPROVED — Option A`): Cap advance deductions at `min(outstanding, max(0, available_net))`, FIFO default + controlled override, block finalization if `net_payable_paise < 0`.
  - `W3-Q8` (`OWNER_APPROVED — Option A`): Delete discarded unfinalized `DRAFT`/`CALCULATED` payrolls (`v2` reuse), block overlapping periods, preserve finalized history & reversals.
  - `W3-Q9` (`OWNER_APPROVED — Option A`): Enforce `OD-007` closed-period guard on `salary_payments.payment_date`; require reason & atomic multi-table installment reversal.
  - `W3-Q10` (`OWNER_APPROVED — Option A`): In-app snapshot-backed `SalarySlipScreen` (`SCR-16`) + `Share.share` text summary; zero new native PDF packages (`expo-print`/`expo-sharing`) in Wave 3.
- **Wave 3 Execution Sequence & Current Gate:** `W3-F6` (**`OWNER_APPROVED` `2026-12-04`** — `F6-T01`–`F6-T12 COMPLETED` on `schema v2`) -> **`W3-F7` (`OWNER_APPROVED` `2026-12-04` — `F7-T01`–`F7-T16 COMPLETED` on `schema v3`, documented in [wave-3-feature-7-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-completion-report.md), [wave-3-feature-7-owner-final-review.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-owner-final-review.md), & [wave-3-feature-7-approval-record.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-feature-7-approval-record.md))** -> **`WAVE-3` remains `IN_PROGRESS`** (formal Wave 3 closure separate) -> **`WAVE-4` remains `NOT_STARTED / NOT_AUTHORIZED`**.
