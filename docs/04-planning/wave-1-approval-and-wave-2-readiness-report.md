# RUVILO — Wave 1 Approval Reconciliation & Wave 2 Readiness Report

- **Date:** `2026-12-03`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Active Branch:** `dev`
- **Wave 1 Status:** `OWNER_APPROVED` (`2026-12-03`)
- **Wave 2 Gate Status:** `READY_FOR_OWNER_AUTHORIZATION` (No Wave 2 implementation started)

---

## 1. Git State Reconciliation Result

Inspected directly before documentation reconciliation:

- **Active branch (`git branch --show-current`):** `dev`
- **Working tree prior to edits (`git status`):** `On branch dev / Your branch is up to date with 'origin/dev'. nothing to commit, working tree clean`
- **Local `HEAD` (`git rev-parse HEAD`):** `8f370059977a03c34550c490f68059bfc814eba7`
- **Tracking ref (`git rev-parse origin/dev`):** `8f370059977a03c34550c490f68059bfc814eba7`
- **Remote branch ref (`git ls-remote origin refs/heads/dev`):** `8f370059977a03c34550c490f68059bfc814eba7`
- **Divergence (`HEAD..origin/dev` and `origin/dev..HEAD`):** Empty (`0` ahead, `0` behind)
- **Verified Commit on Both Local & Remote (`origin/dev`):**
  - Hash: `8f370059977a03c34550c490f68059bfc814eba7`
  - Message: `feat(wave-1): implement owner/business management, security app lock, and step-24 approval`
- **Reconciliation Conclusion:** Commit `8f370059977a03c34550c490f68059bfc814eba7` is already pushed and identical across local `HEAD` and remote `origin/dev`. Subsequent documentation-only changes made during this reconciliation remain uncommitted locally pending explicit owner commit authorization.

---

## 2. Wave 1 Owner Approval Record

- **Wave 1 Status:** `OWNER_APPROVED`
- **Owner Approval Date:** `2026-12-03`
- **Approved Features:**
  - **Feature 1 — Owner & Business Management:** First-launch onboarding (`SCR-02`), multi-owner creation/editing (`SCR-05`), owner switching (`SCR-04`) with `PIN_REQUIRED` gate and `activeBusinessId` reset, multi-business creation/editing (`SCR-08`) & switching (`SCR-06`), atomic `4` Income + `8` Expense default category seeding (with protected `SALARY_PAYMENTS`), currency lock (`OD-010`), and `OD-001` archive-if-used vs. empty-business deletion.
  - **Feature 13 — Security & App Lock (`OD-009`):** `expo-local-authentication@~55.0.18` Android manifest integration (`USE_BIOMETRIC`, `USE_FINGERPRINT`, `allowBackup="false"`), `PBKDF2-HMAC-SHA256` (`600,000` iterations via `QuickCryptoProvider`) PIN hash stored strictly inside `SecureKeyStorePort`, persisted exponential lockout (`30s`–`300s`), `AppLockScreen` (`SCR-03`), `SettingsHubScreen` (`SCR-27`), `Dark Ledger` / `Daylight Light` theme persistence, custom category management, canonical 5-tab navigation shell, and Danger Zone full local reset.
- **Preserved Governance Statuses ([TASKS.md](file:///d:/learning/RUVILO/TASKS.md)):**
  - `STEP-24`: `COMPLETED` — Owner Approved `2026-12-03`
  - `TASK-003`: `COMPLETED` (`2026-12-03`)
  - `PHASE-4`: `IN_PROGRESS`
  - `TASK-004`: `REVIEW` (preserved; remaining acceptance criteria span completed Phase 4 waves)
  - `STEP-7.7`: `DEFERRED` (Owner-Approved Deferral `2026-12-03`)
  - `WAVE-1`: `OWNER_APPROVED` (`2026-12-03`)
  - `WAVE-2`: `READY_FOR_OWNER_AUTHORIZATION`

---

## 3. Automated Test Evidence

Post-code automated checks verified cleanly on `8f370059977a03c34550c490f68059bfc814eba7` (no source files changed since):

- **TypeScript strict check (`npm run typecheck`):** `PASS` (`TSC_EXIT=0`)
- **ESLint (`npm run lint`):** `PASS` (`LINT_EXIT=0`, enforcing modular layer boundaries)
- **Jest (`npm test`):** `8/8` suites, `33/33` tests `PASS` (`TEST_EXIT=0`, zero skipped assertions), including:
  - Unit suite [wave1SecurityAndPolicy.test.ts](file:///d:/learning/RUVILO/tests/unit/features/wave1SecurityAndPolicy.test.ts): PIN validation, constant-time compare, exponential lockout curve, foreground relock timeout policy, protected category seeds.
  - Integration suite [ownerBusinessAndSecurity.test.ts](file:///d:/learning/RUVILO/tests/integration/features/ownerBusinessAndSecurity.test.ts): `NodeSQLiteConnection` + OpenSSL `QuickCryptoProvider` verification for multi-owner isolation, atomic category seeding & `SALARY_PAYMENTS` guard, `OD-001` archive/empty-delete & currency lock, 5-attempt PIN lockout, `PIN_REQUIRED` switch challenge, mocked biometric unlock + PIN fallback, `AppState` foreground relock calculation, secret-storage hygiene, and Danger Zone full reset.

---

## 4. Physical Android Verification Evidence

- **Target Hardware:** **OPPO A16 (`CPH2269`, Android `12` / API `31`, `arm64-v8a`)**
- **Release APK Build:** `PASS` (`GRADLE_EXIT=0`, `BUILD_SEC=707.06`, `44,970,621` B; `USE_BIOMETRIC`, `USE_FINGERPRINT`, `allowBackup="false"` verified in Android manifest)
- **SQLCipher Runtime (`adb logcat`):** `PASS` (`[RUVILO][AppBootstrap] SQLCipher active: 4.7.0 community`, `Schema up-to-date at v1.`)
- **QuickCrypto Nitro Provider (`adb logcat`):** `PASS` (`[RUVILO][AppBootstrap] Crypto provider ready: REACT_NATIVE_QUICK_CRYPTO_NITRO`)
- **Owner / Business Screens:** Visually inspected via screenshots under `docs/03-ui-ux/device-verification/` (`wave1_launch.png`, `wave1_owner_form.png`, `wave1_onboarding.png`, `wave1_home_light.png`, `wave1_biz_switcher.png`, `wave1_settings_light.png`), plus live multi-owner switch isolation (`selvan` seeing `No Active Business` while `Ezhil` retains `Ez`).
- **App PIN Enforcement:** Visually inspected (`wave1_applock.png` showing `Incorrect PIN (1/5 attempts).`, full keypad, Bio fallback trigger button, `wave1_biometric_guard.png` enforcing PIN-before-biometrics, and verified PIN unlock).
- **Foreground Relock:** Verified by automated unit and integration test evidence (`shouldRelockOnForeground` & `SecurityAndSettingsUseCases`); full end-to-end timed background-to-foreground device sweeps remain scheduled for Phase 6 QA.

---

## 5. Biometric Verification Qualification

`REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED`

- Integration tests in [ownerBusinessAndSecurity.test.ts](file:///d:/learning/RUVILO/tests/integration/features/ownerBusinessAndSecurity.test.ts) exercise biometric unlock behavior using a mocked `BiometricAuthPort` service.
- Physical OPPO A16 screenshots (`wave1_biometric_guard.png`, `wave1_settings_light.png`) verify the `OD-009` guard preventing enabling Biometric Unlock before configuring an App Lock PIN and render the Settings toggle + Lock Screen biometric fallback control, **but do not establish successful real Android BiometricPrompt authentication on the OPPO A16 hardware**.
- Biometric hardware authentication on physical Android devices is **not** marked `PASS` and remains an explicit open verification item for Phase 6 QA.

---

## 6. Remaining Open QA Items

1. `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED` — real Android fingerprint/biometric prompt enrollment & unlock verification on OPPO A16 (`CPH2269`) queued for Phase 6 QA.
2. Timed real-device background-to-foreground auto-relock sweep (`30s`, `60s`, `300s`) queued for Phase 6 QA.
3. Physical 2-Device Restore (`STEP-7.7`: Device A -> Google Drive `appDataFolder` -> Device B) remains `DEFERRED` until Device B is available during Backup & Restore QA.
4. `TASK-004` remaining Wave 2–4 acceptance criteria stay open until respective Phase 4 waves finish.

---

## 7. `TASK-004` Status

- **`TASK-004` Status:** `REVIEW` (preserved unchanged).
- Early production foundation (`TASK-004`) acceptance criteria for database encryption, schema/migrations, `QuickCryptoProvider`, Step 24 component library, and Wave 1 are verified, while full-application UI & multi-module integration criteria remain in review across Waves 2–4 of `PHASE-4` (`IN_PROGRESS`).

---

## 8. `STEP-7.7` Deferral

- **`STEP-7.7` Status:** `DEFERRED` (Owner-Approved Deferral `2026-12-03`).
- Physical Device A-to-Device B encrypted restore has **not** passed hardware validation because only one physical Android device (`OPPO A16`) is currently available. Single-device `RVBAK2` streaming encryption/decryption and crash-rollback simulations pass in Jest, while two-device hardware transfer stays explicitly deferred to Backup & Restore QA.

---

## 9. Wave 2 Feature Scope & Readiness Specifications

All 6 Wave 2 features follow Android-only (`API 26+`), offline-first (`NFR-OFFLINE-001`), parameterized SQLite/SQLCipher, `SessionGuard` / `TenantScope` isolation (`owner_id`, `business_id`, composite FKs, archived business read-only guard `OD-001`), `MoneyPaise` integer minor units, `BusinessDate`, canonical 5-tab navigation ([navigation-architecture.md](file:///d:/learning/RUVILO/docs/03-ui-ux/navigation-architecture.md)), and the `19`-component design library ([design-system.md](file:///d:/learning/RUVILO/docs/03-ui-ux/design-system.md), [component-library-specification.md](file:///d:/learning/RUVILO/docs/03-ui-ux/component-library-specification.md)).

### Feature 3: Employee Management (`src/features/employees/`)
- **Feature Objective:** Provide full offline workforce directory management per active business, supporting registration, profile editing, status deactivation/reactivation without destroying financial/payroll audit history, and fast search for up to `200+` employees.
- **Requirement Document References:** [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md) (`FR-EMPLOYEE-001`..`004`), [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md) (`NFR-OFFLINE-001`, `NFR-INTEGRITY-001`, `NFR-SCALABILITY-001`), [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md) (`AC-EMPLOYEE-001`, `AC-EMPLOYEE-002`), [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md) §2 Feature 3.
- **Dependencies:** Feature 1 (`OWNER_APPROVED`), SQLCipher v1 schema (`0001_initial_mvp_schema.ts`), `SessionGuard`, Step 24 UI components.
- **Database Entities / Tables:** `employees` (composite `UNIQUE (id, business_id)`, business-scoped `employee_code` uniqueness).
- **Repository & Use-Case Responsibilities:** `SQLiteEmployeeRepository` (parameterized CRUD, paginated/indexed search, active/inactive filtering, duplicate `employee_code` check within `business_id`, exit-date + unrecovered advance check on deactivation); `CreateEmployeeUseCase`, `UpdateEmployeeUseCase`, `ToggleEmployeeStatusUseCase`, `SearchEmployeesUseCase`.
- **UI Screens & Navigation:** `EmployeeDirectoryScreen` (`SCR-09`, **Team** Tab 3 root) -> `EmployeeProfileScreen` (`SCR-10`, stacked profile/create/edit/deactivate/reactivate hub with links to Salary/Attendance/Advances); uses `AppInput`, `DatePickerField`, `ListCard`, `ConfirmationModal`, `EmptyState`, `LoadingSkeleton`.
- **Business Rules & Owner Decisions:** Trimmed non-empty `full_name`, valid `joining_date`, optional/auto-generated unique `employee_code` scoped strictly per business; hard deletion prohibited once history exists (`FR-EMPLOYEE-003`); deactivation warns when unrecovered `salary_advances` exist but preserves historical payroll/attendance visibility; read-only on `ARCHIVED` businesses (`OD-001`).
- **Unit Testing Requirements:** Input/name/date/code schema validation; active/inactive transition rules; historical immutability assertions when profile metadata edits occur.
- **Integration Testing Requirements:** Real SQLite duplicate `employee_code` rejection in same business while allowing identical `employee_code` across different businesses; composite FK isolation; deactivation excluding employee from default active roster while retaining historical queries.
- **Tenant Isolation Requirements:** All reads/writes require `SessionGuard` active `(ownerId, businessId)` and filter by `business_id = ?`; cannot reassign employee `business_id`.
- **Offline-First Requirements:** Zero network dependencies (`NFR-OFFLINE-001`); directory/search operates locally offline.
- **Acceptance Criteria:** `AC-EMPLOYEE-001`, `AC-EMPLOYEE-002`.
- **Definition of Done:** Domain validation, repository, use cases, `SCR-09`/`SCR-10` UI, unit + integration tests passing under `tsc`, `eslint`, and `jest`, and physical Android runtime check cleanly verified.

---

### Feature 4: Attendance (`src/features/attendance/`)
- **Feature Objective:** Record daily single and bulk employee attendance (`Present`, `Absent`, `Half-day`, `Leave`, `Holiday`) plus overtime accurately offline, preventing duplicates and preserving finalized payroll immutability via post-finalization audit corrections and carry-forward adjustments.
- **Requirement Document References:** [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md) (`FR-ATTENDANCE-001`..`004`), [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md) (`OD-002` Option C, `OD-012` Option A), [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md) (`NFR-OFFLINE-001`, `NFR-PERF-001`, `NFR-INTEGRITY-001`), [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md) (`AC-ATTENDANCE-001`..`004`).
- **Dependencies:** Feature 3 (Employees), SQLite finalized-payroll detection (`payroll_periods` / `payroll_items` check for `OD-002`), Feature 1.
- **Database Entities / Tables:** `attendance`, `attendance_correction_history`, `leave_records`, `payroll_adjustments` (all business-scoped with composite FKs to `employees`).
- **Repository & Use-Case Responsibilities:** `SQLiteAttendanceRepository`, `AttendanceCorrectionRepository` (enforces unique `(business_id, employee_id, attendance_date)`, atomic batch upsert inside `TransactionManager`, post-finalization correction diff logging); `MarkSingleAttendanceUseCase`, `BulkMarkAttendanceUseCase`, `CorrectAttendanceWithAuditUseCase`, `GetMonthlyAttendanceSummaryUseCase`.
- **UI Screens & Navigation:** `AttendanceBoardScreen` (`SCR-11`, Team Tab stack accessed from `SCR-09`/`SCR-10` & Dashboard quick link) using `AttendanceRow`, `DatePickerField`, `AppSwitch`, `ConfirmationModal`, `ToastBanner`.
- **Business Rules & Owner Decisions:**
  - `OD-012` Option A: `Holiday` defaults to `is_paid = 1`; `Leave` requires explicit Paid vs. Unpaid (`is_paid = 1 | 0`) classification at entry time.
  - Duplicate `(business_id, employee_id, attendance_date)` blocked on insert and routed to correction path.
  - `OD-002` Option C: Finalized payroll snapshots remain `100%` immutable; correcting an already-finalized date logs `attendance_correction_history` (with mandatory reason) and creates a pending `payroll_adjustments` delta entry for the next open cycle.
  - Overtime `>= 0`; unmarked calendar days reported explicitly as unmarked (`FR-ATTENDANCE-004`).
- **Unit Testing Requirements:** Pure `OD-012` `is_paid` defaults/validation; overtime & half-day state rules; `OD-002` pay-delta calculation tests; duplicate conflict & pre-joining-date checks.
- **Integration Testing Requirements:** Unique constraint rejection test; `200`-employee bulk mark single-transaction benchmark (`<= 600 ms` target per `NFR-PERF-001`); post-finalization correction verifying `payroll_items` untouched while `attendance_correction_history` + `payroll_adjustments` persist atomically; monthly count reconciliation.
- **Tenant Isolation Requirements:** Composite FK `(employee_id, business_id)` prevents marking or correcting employees from another business; `SessionGuard` required on every query/write.
- **Offline-First Requirements:** All daily/bulk saves and monthly summaries execute purely on encrypted local SQLite (`NFR-OFFLINE-001`).
- **Acceptance Criteria:** `AC-ATTENDANCE-001`..`AC-ATTENDANCE-004`.
- **Definition of Done:** Domain calculators/validators, repositories, use cases, `SCR-11`, unit + bulk benchmark + `OD-002`/`OD-012` integration tests passing `tsc`/`eslint`/`jest`, and verified on physical Android.

---

### Feature 5: Salary Configuration (`src/features/salary/`)
- **Feature Objective:** Configure and revise employee compensation structures (`Monthly`, `Daily`, `Hourly`, `Fixed`) with configurable allowances, deductions, half-day ratios, and overtime methods while preserving complete effective-dated revision history and historical payroll snapshots.
- **Requirement Document References:** [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md) (`FR-SALARY-001`, `FR-SALARY-002`), [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md) (`OD-003` Hybrid, `OD-011` Option C), [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md) (`NFR-OFFLINE-001`, `NFR-INTEGRITY-001`), [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md) (`AC-SALARY-001`, `AC-SALARY-002`), [payroll-and-advance-design.md](file:///d:/learning/RUVILO/docs/02-architecture/payroll-and-advance-design.md).
- **Dependencies:** Feature 3 (Employees), Feature 1.
- **Database Entities / Tables:** `salary_structures`, `salary_structure_history` (versioned effective-from / effective-to records linked via composite FK `(employee_id, business_id)`).
- **Repository & Use-Case Responsibilities:** `SQLiteSalaryStructureRepository` (atomic active structure upsert, closing prior revision `effective_to_date` and appending incremented `version_number` into `salary_structure_history`); `UpsertSalaryStructureUseCase`, `GetSalaryRevisionHistoryUseCase`.
- **UI Screens & Navigation:** `SalaryStructureScreen` (`SCR-12`, Team Tab stack launched from Employee Profile `SCR-10`); uses `CurrencyInput`, `SelectDropdown`, `DatePickerField`, `ListCard`, `ConfirmationModal`.
- **Business Rules & Owner Decisions:**
  - `4` supported salary types (`Monthly`, `Daily`, `Hourly`, `Fixed`) with non-negative `*_paise` amounts (`MoneyPaise`) and valid `effective_from_date`.
  - `OD-003` Hybrid: `Monthly` defaults to calendar-days absence proration; `Fixed` defaults to `NONE` (no automatic absence proration unless explicitly configured/adjusted).
  - `OD-011` Option C: Configurable `half_day_ratio_bps` (default `5000` = 50% or custom) and overtime rate rule (`None`, `Fixed`, `Multiplier`, `Manual`).
  - Updating salary NEVER overwrites prior revision history (`salary_structure_history`) or finalized payroll snapshots (`FR-SALARY-002`); warns/blocks overlapping backdated changes into finalized periods.
- **Unit Testing Requirements:** Policy rule validation for all `4` salary types, `OD-003` proration defaults (`Monthly` vs `Fixed`), `OD-011` `half_day_ratio_bps` & OT rate bounds, negative monetary value rejection.
- **Integration Testing Requirements:** Atomic version closing + `version_number` increment in `salary_structure_history`; historical lookup correctness across effective dates; non-mutation of prior finalized payroll snapshots & composite FK isolation.
- **Tenant Isolation Requirements:** Strictly scoped by `(owner_id, business_id)` and composite employee FK; archived businesses read-only.
- **Offline-First Requirements:** Full structure setup and revision timeline inspection operate offline (`NFR-OFFLINE-001`).
- **Acceptance Criteria:** `AC-SALARY-001`, `AC-SALARY-002`.
- **Definition of Done:** Domain validators/policy, repository, use cases, `SCR-12` UI, unit + SQLite revision-history tests passing `tsc`/`eslint`/`jest`, verified on Android.

---

### Feature 8: Income Management (`src/features/income/`)
- **Feature Objective:** Record, browse, edit, reverse, and categorize business income (`Cash`, `UPI`, `Bank`, `Card`) with optional app-private receipt attachments while maintaining atomic `payment_records` synchronization and `OD-007` controlled month-close protection.
- **Requirement Document References:** [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md) (`FR-INCOME-001`..`003`), [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md) (`OD-007` Option B), [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md) (`NFR-OFFLINE-001`, `NFR-DB-001`), [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md) (`AC-INCOME-001`, `AC-INCOME-002`), [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md).
- **Dependencies:** Feature 1 (seeded `income_categories`), Feature 9/10 coordination (`closed_periods`, `payment_records`, `attachments`).
- **Database Entities / Tables:** `income_categories`, `income_transactions`, `payment_records` (`INFLOW`), `attachments`, `closed_periods`.
- **Repository & Use-Case Responsibilities:** `SQLiteIncomeRepository` (atomic transaction writing `income_transactions` + matching `payment_records` `INFLOW` + optional `attachments` SHA-256 metadata, enforcing `closed_periods` check on edits/deletes, auditable reversals linking `reverses_id`); `CreateIncomeUseCase`, `UpdateOrDeleteIncomeUseCase`, `ReverseIncomeUseCase`, `ListIncomeTransactionsUseCase`.
- **UI Screens & Navigation:** `TransactionsHubScreen` (`SCR-18`, Money Tab stack) and `TransactionDetailScreen` (`SCR-19`, Money Tab stack); uses `CurrencyInput`, `SelectDropdown`, `DatePickerField`, `TransactionRow`, `BottomSheetModal`, `ConfirmationModal`.
- **Business Rules & Owner Decisions:**
  - Amount `> 0` paise, valid `BusinessDate`, valid business-scoped active `income_category_id`, valid payment method (`CASH`, `UPI`, `BANK`, `CARD`).
  - `OD-007` Option B: Direct edit/delete blocked when transaction's `YYYY-MM` exists in `closed_periods`; owners use auditable reversal (`ReverseIncomeUseCase`) or explicit Unlock (`period_unlock_logs`); viewing reports never auto-closes a month.
  - Attachments copied to app-private storage with SHA-256 verification and safe warning fallback (transaction can still save without attachment if file attach fails); deleting entry cleans orphan attachment metadata cleanly.
- **Unit Testing Requirements:** Amount/date/method/category validation; closed-period gate decision logic; reversal sign/linkage invariants.
- **Integration Testing Requirements:** Atomic write to `income_transactions` + `payment_records` (`INFLOW`) & rollback on simulated fault (`NFR-DB-001`); UPI income increasing UPI inflows without altering Physical Cash Balance (`AC-INCOME-001`); open vs closed month edit block & controlled reversal chain (`reverses_id`).
- **Tenant Isolation Requirements:** Composite FKs enforce `(category_id, business_id)`; all reads/writes scoped strictly by `SessionGuard` `(ownerId, businessId)`.
- **Offline-First Requirements:** 100% functional offline including local attachment storage (`NFR-OFFLINE-001`).
- **Acceptance Criteria:** `AC-INCOME-001`, `AC-INCOME-002`.
- **Definition of Done:** Domain, repository, atomic attachment/ledger integration, `SCR-18`/`SCR-19` Income flows, unit + SQLite integration tests passing `tsc`/`eslint`/`jest`, verified on Android.

---

### Feature 9: Expense Management & Month Closing (`src/features/expenses/`)
- **Feature Objective:** Record, filter, modify, reverse, and categorize operational expenses with app-private receipt attachments, enforce explicit month closing/reopening (`OD-007` Option B), and protect payroll-linked salary expenses from out-of-sync mutation.
- **Requirement Document References:** [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md) (`FR-EXPENSE-001`..`003`), [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md) (`OD-007` Option B), [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md) (`NFR-OFFLINE-001`, `NFR-DB-001`), [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md) (`AC-EXPENSE-001`, `AC-EXPENSE-002`), [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md).
- **Dependencies:** Feature 1 (seeded `expense_categories` including protected `SALARY_PAYMENTS`), Feature 8/10 shared ledger/cash/attachment infrastructure (`closed_periods`, `payment_records`, `attachments`), and schema guard on `salary_payment_id` (read-only until Wave 3 creates salary payouts).
- **Database Entities / Tables:** `expense_categories`, `expense_transactions`, `payment_records` (`OUTFLOW`), `attachments`, `closed_periods`, `period_unlock_logs`.
- **Repository & Use-Case Responsibilities:** `SQLiteExpenseRepository` & `SQLiteClosedPeriodRepository` (atomic expense + `OUTFLOW` `payment_records` + attachment persistence, blocking direct edit/delete if `salary_payment_id IS NOT NULL` or `closed_periods` marks month closed, closing `YYYY-MM`, reopening `YYYY-MM` with mandatory written reason persisted to `period_unlock_logs`); `CreateExpenseUseCase`, `UpdateOrDeleteExpenseUseCase`, `ReverseExpenseUseCase`, `CloseMonthUseCase`, `ReopenMonthWithAuditUseCase`.
- **UI Screens & Navigation:** `TransactionsHubScreen` (`SCR-18`), `TransactionDetailScreen` (`SCR-19`), and `ClosedPeriodsScreen` (`SCR-21`) under **Money** Tab stack; uses `CurrencyInput`, `SelectDropdown`, `TransactionRow`, `ConfirmationModal`, `AppInput`.
- **Business Rules & Owner Decisions:**
  - `OD-007` Option B: Months default open; viewing/exporting reports never closes a month; closing inserts explicit `closed_periods` record (`Closed`); reopening requires explicit owner confirmation + non-empty audit reason recorded in `period_unlock_logs` (`Open`).
  - Any `expense_transactions` row with `salary_payment_id IS NOT NULL` is system-badged read-only and cannot be edited/deleted in Expense Management (`FR-EXPENSE-002`).
  - Referenced categories protected cleanly from destructive removal (`FR-EXPENSE-003`).
- **Unit Testing Requirements:** Expense field validation; month-close / reopen reason validation; salary-linked row protection rule; attachment MIME/size validation.
- **Integration Testing Requirements:** Closed-month mutation block & reopen audit trail verification; `salary_payment_id IS NOT NULL` direct edit/delete rejection test; non-locked Cash expense deletion restoring Physical Cash Balance cleanly + removing orphan attachment (`AC-EXPENSE-001`, `AC-EXPENSE-002`).
- **Tenant Isolation Requirements:** Business-scoped `(business_id)` across expenses, categories, `closed_periods`, `period_unlock_logs`, and `payment_records`.
- **Offline-First Requirements:** 100% functional offline (`NFR-OFFLINE-001`).
- **Acceptance Criteria:** `AC-EXPENSE-001`, `AC-EXPENSE-002`.
- **Definition of Done:** Domain, repositories, use cases, `SCR-18`/`SCR-19`/`SCR-21` screens, unit + integration tests passing `tsc`/`eslint`/`jest`, verified on Android.

---

### Feature 10: Cash Management (`src/features/cash/`)
- **Feature Objective:** Maintain an exact offline payment-channel ledger (`Cash`, `UPI`, `Bank`, `Card`), support dedicated `CASH`-only opening cash balances and owner drawer adjustments (`OD-014`), and enforce `FIN-REC-001` Option A four-metric separation (`Cash Balance`, `Operating Surplus`, `Cash-Basis Net Profit`, and separate `Payable Salaries`).
- **Requirement Document References:** [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md) (`FR-CASH-001`, `FR-CASH-002`), [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md) (`OD-014` Option A, `FIN-REC-001` Option A), [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md) (`NFR-OFFLINE-001`, `NFR-DB-001`), [acceptance-criteria.md](file:///d:/learning/RUVILO/docs/01-requirements/acceptance-criteria.md) (`AC-CASH-001`, `AC-CASH-002`), [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md).
- **Dependencies:** Feature 1, Feature 8 (Income), Feature 9 (Expenses); forward schema compatibility with Wave 3 `salary_advances`, `advance_repayments`, `payroll_items`, `salary_payments` (returning zero until populated in Wave 3).
- **Database Entities / Tables:** `payment_records`, `cash_adjustments` (`CASH`-only DB check constraint), plus read aggregation over `income_transactions`, `expense_transactions`, `salary_advances`, `advance_repayments`, `payroll_items`.
- **Repository & Use-Case Responsibilities:** `SQLiteCashRepository` (inserting validated `OPENING_BALANCE`, `OWNER_DEPOSIT`, `OWNER_WITHDRAWAL`, `DRAWER_CORRECTION` entries strictly on `CASH` channel, aggregating channel inflows/outflows, computing exact `FIN-REC-001` figures); `RecordCashAdjustmentUseCase`, `GetCashAndChannelSummaryUseCase`, pure `FinancialSummary` domain calculator.
- **UI Screens & Navigation:** `MoneyOverviewScreen` (`SCR-17`, **Money** Tab 2 root) and `CashAdjustmentScreen` (`SCR-20`, Money Tab stack); uses `MetricCard`, `CurrencyInput`, `SelectDropdown`, `TransactionRow`, `ToastBanner`.
- **Business Rules & Owner Decisions:**
  - `OD-014` Option A: Opening cash and owner deposits/withdrawals/drawer corrections live in `cash_adjustments`, apply strictly to the physical `CASH` drawer, and are explicitly excluded from Operating Surplus and Cash-Basis Net Profit.
  - `FIN-REC-001` Option A exact metrics:
    - **Cash Balance** = `Opening Cash + Cash Adjustments (in - out) + Cash Inflows - Cash Outflows`
    - **Operating Surplus** = `Total Active Income (all channels) - Total Paid Operating & Salary Expenses (all channels)` (excluding opening cash, cash adjustments, and employee advances/repayments)
    - **Cash-Basis Net Profit** *(cash-basis management metric, not accrual/tax accounting)* = `Total Active Income - (Non-Salary Operating Expenses + Paid Salary Expenses)`
    - **Payable Salaries** *(shown separately)* = `SUM(net_payable_paise - paid_paise)` across `FINALIZED` / `PARTIALLY_PAID` payrolls (`₹0.00` in Wave 2 before Wave 3 payroll).
- **Unit Testing Requirements:** Pure `FinancialSummary` reconciliation tests proving `Cash Balance != Cash-Basis Net Profit` when `UPI`/opening cash/drawer deposits exist, and excluding advances/adjustments from P&L (`FIN-REC-001`).
- **Integration Testing Requirements:** Non-`CASH` channel rejection on `cash_adjustments`; `AC-CASH-001` channel separation (`Cash` vs `UPI`/`Bank`/`Card`); `AC-CASH-002` full multi-table SQLite reconciliation (`Opening Cash + Sales + Expenses`); strict business scoping.
- **Tenant Isolation Requirements:** All `payment_records`, `cash_adjustments`, and summary queries scoped strictly by `(owner_id, business_id)`; archived business mutations blocked.
- **Offline-First Requirements:** 100% offline SQLite aggregation and cash adjustment entry (`NFR-OFFLINE-001`).
- **Acceptance Criteria:** `AC-CASH-001`, `AC-CASH-002`.
- **Definition of Done:** Domain `FinancialSummary` calculator, repository, use cases, `SCR-17`/`SCR-20` UI enforcing distinct `FIN-REC-001` labels, unit + SQLite integration tests passing `tsc`/`eslint`/`jest`, verified on Android.

---

## 10. Wave 2 Readiness Status

- **Wave 2 Status:** `READY_FOR_OWNER_AUTHORIZATION`
- **Implementation Started:** **No** (`0` Wave 2 source files, migrations, screens, or Wave 2 tests created or modified).
- **Next Gate:** Awaiting explicit Owner authorization to transition `WAVE-2` from `READY_FOR_OWNER_AUTHORIZATION` to `IN_PROGRESS` and begin executing Feature 3 (`Employees`), Feature 4 (`Attendance`), Feature 5 (`Salary Configuration`), Feature 8 (`Income`), Feature 9 (`Expenses`), and Feature 10 (`Cash Management`).

---

## 11. Files Modified / Created in This Reconciliation

- Modified [TASKS.md](file:///d:/learning/RUVILO/TASKS.md) — updated `WAVE-1` to `OWNER_APPROVED` (`2026-12-03`), preserved `STEP-24`/`TASK-003`/`PHASE-4`/`TASK-004`/`STEP-7.7`, added `WAVE-2` as `READY_FOR_OWNER_AUTHORIZATION`.
- Modified [CHANGELOG.md](file:///d:/learning/RUVILO/CHANGELOG.md) — logged Wave 1 Owner Approval reconciliation, exact verification qualifications (`REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED`), and Wave 2 readiness.
- Modified [wave-1-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-1-completion-report.md) — reconciled status to `OWNER_APPROVED` (`8f370059977a03c34550c490f68059bfc814eba7`) and separated automated/mocked vs. real-device verification evidence.
- Modified [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md) — added Section 3 Wave 2 Execution Readiness Specification (`READY_FOR_OWNER_AUTHORIZATION`).
- Created [wave-1-approval-and-wave-2-readiness-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-1-approval-and-wave-2-readiness-report.md) — this reconciliation and readiness report.

---

## 12. Git Status & Diff Summary

See final validation output run immediately after all documentation edits:

- Working tree stays strictly on `dev`; zero application source files (`src/`, `app.json`, `package.json`, `android/`) modified.
- `git diff --check` reports zero whitespace or merge-marker errors.
- No commits or pushes were executed during this reconciliation.
