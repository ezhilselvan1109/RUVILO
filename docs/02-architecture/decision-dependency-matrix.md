# Decision Dependency Matrix — RUVILO

**Document Status:** `APPROVED` (`2026-12-02`) — Business Decisions Resolved; Implementation Remains Gated on Mandatory Technical Pre-Checks  
**Approval Record:** [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md)

---

## 1. Classification Definitions

| Classification | Meaning |
|---|---|
| `RESOLVED_APPROVED` | Business/financial/architectural decision is owner-approved (`2026-12-02`) and reflected in requirements & architecture specs. |
| `POC_GATED` | Decision approved conditionally; implementation is blocked until the mandatory technical Proof-of-Concept or SDK compatibility matrix check passes. |

---

## 2. Resolved Decision Dependency Matrix

| Decision ID | Approved Decision (`2026-12-02`) | Affected Requirements | Affected ADRs | Affected Database Tables | Affected Architecture Components | Affected UI Screens | Status |
|---|---|---|---|---|---|---|---|
| `OD-001` | **A:** Archive with history; hard delete only when empty | `FR-BUSINESS-004`, `BR-002` | `ADR-007` | `businesses` (`ON DELETE RESTRICT` on children) | `BusinessLifecyclePolicy`, `ArchiveBusinessUseCase`, `ConsolidatedReportsUseCase` | Business Settings, Business Switcher, Consolidated Reports | `RESOLVED_APPROVED` |
| `OD-002` | **C:** Preserve finalized payroll; controlled adjustments | `FR-ATTENDANCE-003`, `FR-PAYROLL-002`, `DR-002` | `ADR-008` | `attendance`, `attendance_correction_history`, `payroll_items`, `payroll_adjustments` | `CorrectAttendanceUseCase`, `PayrollAdjustmentService`, `PayrollCalculator` | Attendance Edit/Bulk, Payroll Draft Preview, Salary Slip | `RESOLVED_APPROVED` |
| `OD-003` | **Hybrid:** `Monthly` calendar-days; `Fixed` no auto proration | `FR-PAYROLL-001`, `FR-SALARY-001` | `ADR-008` | `salary_structures`, `salary_structure_history`, `payroll_items` | `ProrationStrategy`, `PayrollCalculator` | Salary Config Form, Payroll Preview, Salary Slip | `RESOLVED_APPROVED` |
| `OD-004` | **A:** Allow multiple concurrent advances | `FR-ADVANCE-001`, `FR-ADVANCE-003` | `ADR-009` | `salary_advances`, `advance_repayments` | `IssueAdvanceUseCase`, `PayrollAdvanceAllocator` | Issue Advance, Advance Ledger, Payroll Draft | `RESOLVED_APPROVED` |
| `OD-005` | **A:** Allow salary payments in installments | `FR-PAYROLL-003`, `FR-EXPENSE-001`, `FR-CASH-001` | `ADR-008`, `ADR-009` | `payroll_items`, `salary_payments`, `expense_transactions`, `payment_records` | `PayrollStateMachine`, `PaySalaryUseCase` | Payroll List, Pay Salary Modal, Salary Slip | `RESOLVED_APPROVED` |
| `OD-006` | **A:** Manual payroll draft generation | `FR-PAYROLL-001`, `FR-DASH-001` | `ADR-006` | `payroll_periods` | `GeneratePayrollPeriodUseCase` | Payroll Home, Dashboard | `RESOLVED_APPROVED` |
| `OD-007` | **B:** Controlled month closing & correction workflow | `FR-INCOME-002`, `FR-EXPENSE-002`, `FR-REPORT-001` | `ADR-009` | `income_transactions`, `expense_transactions`, `closed_periods`, `period_unlock_logs` | `PeriodLockService`, `CloseMonthUseCase`, `ReversalUseCase` | Income/Expense Edit, Reports / Month Close Screen | `RESOLVED_APPROVED` |
| `OD-008` | **B:** Verify local safety backup before older restore | `FR-RESTORE-003`, `BRR-006`, `NFR-RESTORE-001` | `ADR-011`, `ADR-012` | `application_settings`, `backup_history` | `RestoreConflictCheck`, `ExecuteAtomicRestoreUseCase`, `AppBootstrap` crash marker | Restore Confirmation Modal, Startup Recovery | `RESOLVED_APPROVED` |
| `OD-009` | **A:** Optional app PIN/biometric lock | `FR-OWNER-003`, `FR-SETTINGS-001`, `SEC-001` | `ADR-001`, `ADR-007` | `owners`, `application_settings` | `AuthGate`, `PinService`, `BiometricAuthService` | Lock Screen, Security Settings | `RESOLVED_APPROVED` |
| `OD-010` | **A:** English MVP UI, per-biz currency (`INR` default), never combine unlike currencies | `FR-BUSINESS-001`, `FR-REPORT-004`, `FR-SETTINGS-002` | `ADR-001` | `businesses`, `application_settings` | `CurrencyFormatter`, `i18n`, `ConsolidatedReportsUseCase` | All UI Screens, Business Form, Consolidated Reports | `RESOLVED_APPROVED` |
| `OD-011` | **C:** Configurable half-day ratio & overtime method | `FR-SALARY-001`, `FR-PAYROLL-001` | `ADR-008` | `salary_structures`, `salary_structure_history`, `payroll_items`, `attendance` | `CompensationFormulaConfig`, `PayrollCalculator` | Salary Config Form, Attendance (OT), Salary Slip | `RESOLVED_APPROVED` |
| `OD-012` | **A:** Holiday paid; Leave explicitly Paid/Unpaid | `FR-ATTENDANCE-001`, `FR-PAYROLL-001` | `ADR-008` | `attendance`, `leave_records` *(optional)* | `AttendancePayWeightResolver`, `MarkAttendanceUseCase`, `PayrollCalculator` | Daily/Bulk Attendance, Attendance Summary, Payroll Preview | `RESOLVED_APPROVED` |
| `OD-013` | **C:** Recovery passphrase + optional portable recovery key | `FR-BACKUP-002`, `FR-RESTORE-002`, `SEC-004`, `NFR-SECURITY-002` | `ADR-011` | `backup_history` | `CryptoService`, `RecoveryCredentialManager`, `ExecuteAtomicRestoreUseCase` | Backup Setup Wizard, Recovery Key Export, New-Device Restore | `RESOLVED_APPROVED` |
| `OD-014` | **A:** Separate opening cash & non-P&L `CASH` adjustments | `FR-CASH-001`, `FR-CASH-002`, `FR-REPORT-003` | `ADR-009` | `cash_adjustments`, `payment_records` | `RecordCashAdjustmentUseCase`, `CashSummaryCalculator` | Cash Management, Daily Cash Summary, Cash Flow Report | `RESOLVED_APPROVED` |
| `FIN-REC-001` | **Option A:** Cash-Basis Net Profit + separate Payable Salaries | `FR-CASH-002`, `FR-REPORT-001`, `FR-REPORT-003`, `FR-REPORT-004` | `ADR-009` | `payroll_items`, `salary_payments`, `expense_transactions` | `CashSummaryCalculator`, `ReportsUseCase` | Dashboard, Daily Cash Summary, Cash Flow & Consolidated Reports | `RESOLVED_APPROVED` |

---

## 3. Remaining Technical Prerequisites Blocking Implementation (`Step 5+`)

Although all `14` business decisions and `FIN-REC-001` are now `RESOLVED_APPROVED`, production implementation remains gated on two mandatory technical prerequisites:
1. **`ADR-003` Mandatory 8-Point SQLCipher Proof-of-Concept (`POC_GATED`):** Must prove `expo-sqlite` + SQLCipher compatibility across Android `API 26+` & iOS `15.1+`, encrypted migrations, WAL snapshot export (`VACUUM INTO`), `.rvbak` backup, cross-device restore without Device A key, and missing/invalid key failure handling before database implementation begins.
2. **Expo SDK / React Native OS Compatibility Matrix (`POC_GATED`):** Confirm selected Expo SDK + React Native (`0.76+`) + native plugin matrix supports `Android 8.0 / API 26+` (`NFR-COMPAT-001`) and `iOS 15.1+` (`NFR-COMPAT-002`) prior to project initialization.
