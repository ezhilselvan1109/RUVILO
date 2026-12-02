# Decision Dependency Matrix — RUVILO

**Document Status:** `AWAITING_OWNER_APPROVAL`  
**Purpose:** Maps every unresolved business decision (`OD-001`–`OD-014`), financial recognition policy (`FIN-REC-001`), and key architectural choices to affected requirements, ADRs, database tables, code components, and UI screens, classifying each dependency as `BLOCKING`, `NON_BLOCKING`, or `CONFIGURABLE`.

---

## 1. Classification Definitions

| Classification | Meaning |
|---|---|
| `BLOCKING` | Implementation of affected domain logic, DB constraints, or UI flows **cannot** be finalized until the owner approves a specific choice. |
| `CONFIGURABLE` | Core schema and domain interfaces accommodate any option cleanly via a small policy/rule flag; can be wired safely once confirmed without structural rework. |
| `NON_BLOCKING` | Does not constrain schema or core module architecture; affects only a localized trigger or minor UI control. |

---

## 2. Unresolved Decision Dependency Matrix

| Decision ID | Topic (Preliminary Recommendation) | Affected Requirements | Affected ADRs | Affected Database Tables | Affected Architecture Components | Affected UI Screens | Blocks Implementation? | Classification |
|---|---|---|---|---|---|---|---|---|
| `OD-001` | Business deletion vs. archival (**A: Archive with history**) | `FR-BUSINESS-004`, `BR-002` | `ADR-007` | `businesses` (and FK `ON DELETE` rules on all child tables) | `BusinessLifecyclePolicy`, `ArchiveBusinessUseCase`, `ConsolidatedReportsUseCase` | Business Settings, Business Switcher, Consolidated Reports | Yes (FK cascade & delete UX) | `BLOCKING` |
| `OD-002` | Attendance edit after payroll finalization (**C: Controlled adjustments**) | `FR-ATTENDANCE-003`, `FR-PAYROLL-002`, `DR-002` | `ADR-008` | `attendance`, `payroll_items`, *(new `payroll_adjustments` if C)* | `AttendanceLockPolicy`, `CorrectAttendanceUseCase`, `PayrollCalculator` | Attendance Edit/Bulk, Payroll Draft Preview, Salary Slip | Yes (domain rules & schema) | `BLOCKING` |
| `OD-003` | Unpaid absence salary calculation (**A: Calendar days for Monthly; explicit Fixed policy**) | `FR-PAYROLL-001`, `FR-SALARY-001` | `ADR-008` | `salary_structures`, `salary_structure_history`, `payroll_items` | `ProrationStrategy`, `PayrollCalculator` | Salary Config Form, Payroll Preview, Salary Slip | Yes (payroll math engine) | `BLOCKING` |
| `OD-004` | Multiple concurrent salary advances (**A: Allow multiple**) | `FR-ADVANCE-001`, `FR-ADVANCE-003` | `ADR-009` | `salary_advances`, `advance_repayments` | `AdvanceIssuancePolicy`, `IssueAdvanceUseCase`, `PayrollAdvanceAllocator` | Issue Advance Screen, Advance Ledger, Payroll Draft | No (schema 1:N ready; single guard/FIFO rule) | `CONFIGURABLE` |
| `OD-005` | Installment salary payments (**A: Allow installments**) | `FR-PAYROLL-003`, `FR-EXPENSE-001`, `FR-CASH-001` | `ADR-008`, `ADR-009` | `payroll_items`, `salary_payments`, `expense_transactions`, `payment_records` | `SalaryPaymentPolicy`, `PayrollStateMachine`, `PaySalaryUseCase` | Payroll List, Pay Salary Modal, Salary Slip | Yes (payout state machine & UI) | `BLOCKING` |
| `OD-006` | Manual vs. auto payroll draft (**A: Manual trigger**) | `FR-PAYROLL-001`, `FR-DASH-001` | `ADR-006` | `payroll_periods` | `GeneratePayrollPeriodUseCase`, Dashboard banner | Payroll Home, Dashboard | No (trigger mechanism only) | `NON_BLOCKING` |
| `OD-007` | Edit/delete transactions after monthly reports (**B: Controlled month close**) | `FR-INCOME-002`, `FR-EXPENSE-002`, `FR-REPORT-001` | `ADR-009` | `income_transactions`, `expense_transactions`, *(new `closed_periods` if B)* | `PeriodLockService`, `TransactionEditPolicy`, `ReversalUseCase` | Income/Expense Edit, Reports / Month Close Screen | Yes if Option B requires `closed_periods` schema & close UX | `CONFIGURABLE` *(BLOCKING for Month-Close feature if B approved)* |
| `OD-008` | Restoring older backup over newer local data (**B: Local safety backup + warning**) | `FR-RESTORE-003`, `BRR-006`, `NFR-RESTORE-001` | `ADR-011`, `ADR-012` | `application_settings`, `backup_history` | `RestoreConflictCheck`, `ExecuteAtomicRestoreUseCase`, Staging Manager | Restore Confirmation Modal | Yes (restore safety flow) | `BLOCKING` |
| `OD-009` | Mandatory vs. optional PIN/biometric (**A: Optional app lock**) | `FR-OWNER-003`, `FR-SETTINGS-001`, `SEC-001` | `ADR-001`, `ADR-007` | `owners`, `application_settings` | `AuthGate`, `AppLockPolicy`, `PinService`, `BiometricAuthService` | Onboarding Flow, Lock Screen, Owner Switcher, Security Settings | Yes (onboarding & auth gate) | `BLOCKING` |
| `OD-010` | MVP languages & currencies (**A: English UI, per-business currency, default INR**) | `FR-BUSINESS-001`, `FR-REPORT-004`, `FR-SETTINGS-002` | `ADR-001` | `businesses`, `application_settings` | `CurrencyFormatter`, `i18n`, `ConsolidatedReportsUseCase` | All UI Screens, Business Form, Consolidated Reports | Yes (UI localization & consolidated grouping) | `BLOCKING` |
| `OD-011` | Half-day ratio & overtime calculation (**C: Configurable per structure**) | `FR-SALARY-001`, `FR-PAYROLL-001` | `ADR-008` | `salary_structures`, `salary_structure_history`, `payroll_items`, `attendance` | `CompensationFormulaConfig`, `PayrollCalculator` | Salary Config Form, Daily/Bulk Attendance (OT), Salary Slip | Yes (payroll math & snapshot columns) | `BLOCKING` |
| `OD-012` | Paid vs. unpaid `Leave` & `Holiday` (**A: Holiday paid; Leave explicit**) | `FR-ATTENDANCE-001`, `FR-PAYROLL-001` | `ADR-008` | `attendance`, `leave_records` *(conditional)* | `AttendancePayWeightResolver`, `MarkAttendanceUseCase`, `PayrollCalculator` | Daily/Bulk Attendance, Attendance Summary, Payroll Preview | Yes (attendance schema & payroll days count) | `BLOCKING` |
| `OD-013` | Portable backup recovery mechanism (**C: Passphrase + optional Recovery Key**) | `FR-BACKUP-002`, `FR-RESTORE-002`, `SEC-004`, `NFR-SECURITY-002` | `ADR-011` | `backup_history` | `CryptoService`, `RecoveryCredentialManager`, `ExecuteAtomicRestoreUseCase` | Backup Setup Wizard, Recovery Key Export, New-Device Restore | Yes (encryption header & key UX) | `BLOCKING` |
| `OD-014` | Opening cash & non-P&L cash adjustments (**A: Separate `cash_adjustments`**) | `FR-CASH-001`, `FR-CASH-002`, `FR-REPORT-003` | `ADR-009` | `cash_adjustments`, `payment_records` | `RecordCashAdjustmentUseCase`, `CashSummaryCalculator` | Cash Management, Daily Cash Summary, Cash Flow Report | Yes (Cash Balance baseline & UI) | `BLOCKING` |
| `FIN-REC-001` | Net Profit payroll recognition (**Cash-Paid vs. Accrual Payroll**) | `FR-CASH-002`, `FR-REPORT-001`, `FR-REPORT-003`, `FR-REPORT-004` | `ADR-009` | `payroll_items`, `salary_payments`, `expense_transactions` | `CashSummaryCalculator`, `ReportsUseCase` | Dashboard, Daily Cash Summary, Cash Flow & Consolidated Reports | Yes (Net Profit query formula & labels) | `BLOCKING` |

---

## 3. Architectural Decisions Blocking Project Setup (`Step 5`)

Even before feature coding, the following architectural ADRs block **Step 5 (Project Initialization & Base Setup)**:
- `ADR-002` (Expo Development Builds vs. Bare RN CLI) — determines project template and native config plugin setup.
- `ADR-003` (SQLite library & SQLCipher encryption-at-rest decision) — determines native SQLite dependency and migration bootstrap.
- `ADR-010` (`appDataFolder` vs. `drive.file`) — determines Google Cloud OAuth scope configuration.
- `NFR-COMPAT-002` (iOS 14.0 vs. iOS 15.1+ minimum deployment target) — determines Podfile / Xcode deployment setting under React Native 0.76+.
