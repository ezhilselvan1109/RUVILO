# Requirements Traceability Matrix — RUVILO

- **Document Status:** `APPROVED` (`2026-12-02`) — Aligned with [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md)
**Purpose:** Provides end-to-end bidirectional traceability from Business Requirements (`BR`) → Functional / Non-Functional Requirements (`FR` / `NFR`) → User Stories (`US`) → Acceptance Criteria (`AC`) → Planned Test Cases (`TC`).

---

## 1. End-to-End Traceability Matrix

| Business Req | Functional / Non-Functional Req | User Story | Acceptance Criteria | Planned Test Case ID | Module / Area |
|---|---|---|---|---|---|
| `BR-001` | `FR-OWNER-001`, `FR-OWNER-002`, `FR-OWNER-003` | `US-OWNER-001` | `AC-OWNER-001`, `AC-OWNER-002` | `TC-OWNER-001`, `TC-OWNER-002` | Owner Management |
| `BR-001` | `FR-OWNER-004`, `NFR-INTEGRITY-001`, `NFR-PRIVACY-001` | `US-OWNER-002` | `AC-OWNER-003` | `TC-OWNER-003` | Owner Isolation |
| `BR-002` | `FR-BUSINESS-001`, `FR-BUSINESS-002`, `FR-BUSINESS-003` | `US-BUSINESS-001` | `AC-BUSINESS-001`, `AC-BUSINESS-002` | `TC-BUSINESS-001`, `TC-BUSINESS-002` | Business Management |
| `BR-002` | `FR-BUSINESS-004`, `FR-BUSINESS-005`, `NFR-INTEGRITY-001` | `US-BUSINESS-002` | `AC-BUSINESS-003`, `AC-BUSINESS-004` | `TC-BUSINESS-003`, `TC-BUSINESS-004` | Business Isolation & Lifecycle |
| `BR-003` | `FR-DASH-001`, `FR-DASH-002`, `NFR-PERF-001` | `US-DASH-001` | `AC-DASH-001` | `TC-DASH-001` | Dashboard |
| `BR-004` | `FR-EMPLOYEE-001`, `FR-EMPLOYEE-002` | `US-EMPLOYEE-001` | `AC-EMPLOYEE-001` | `TC-EMPLOYEE-001` | Employee Registration & Edit |
| `BR-004` | `FR-EMPLOYEE-003`, `FR-EMPLOYEE-004` | `US-EMPLOYEE-002` | `AC-EMPLOYEE-002` | `TC-EMPLOYEE-002` | Employee Deactivation & History |
| `BR-005` | `FR-ATTENDANCE-001`, `FR-ATTENDANCE-002`, `NFR-INTEGRITY-001` | `US-ATTENDANCE-001` | `AC-ATTENDANCE-001`, `AC-ATTENDANCE-002` | `TC-ATTENDANCE-001`, `TC-ATTENDANCE-002` | Daily/Bulk Attendance & Dedup |
| `BR-005` | `FR-ATTENDANCE-003`, `FR-ATTENDANCE-004` | `US-ATTENDANCE-002` | `AC-ATTENDANCE-003`, `AC-ATTENDANCE-004` | `TC-ATTENDANCE-003`, `TC-ATTENDANCE-004`, `TC-PAYROLL-005` | Attendance Correction, Audit History & Controlled Payroll Adjustment (`OD-002`) |
| `BR-006` | `FR-SALARY-001` | `US-SALARY-001` | `AC-SALARY-001` | `TC-SALARY-001` | Salary Structure Configuration |
| `BR-006` | `FR-SALARY-002`, `NFR-INTEGRITY-001` | `US-SALARY-002` | `AC-SALARY-002` | `TC-SALARY-002` | Salary Revision History |
| `BR-007` | `FR-ADVANCE-001`, `FR-ADVANCE-004` | `US-ADVANCE-001` | `AC-ADVANCE-001` | `TC-ADVANCE-001` | Salary Advance Issuance & Ledger |
| `BR-007` | `FR-ADVANCE-002`, `FR-ADVANCE-003`, `NFR-DB-001`, `NFR-INTEGRITY-001` | `US-ADVANCE-002` | `AC-ADVANCE-002`, `AC-ADVANCE-003` | `TC-ADVANCE-002`, `TC-ADVANCE-003` | Advance Repayment & Dedup Deduction |
| `BR-008` | `FR-PAYROLL-001`, `FR-PAYROLL-002`, `NFR-DB-001`, `NFR-INTEGRITY-001`, `NFR-PERF-002` | `US-PAYROLL-001` | `AC-PAYROLL-001`, `AC-PAYROLL-002` | `TC-PAYROLL-001`, `TC-PAYROLL-002` | Payroll Calculation & Immutable Finalization |
| `BR-008` | `FR-PAYROLL-003`, `FR-PAYROLL-004`, `NFR-DB-001` | `US-PAYROLL-002` | `AC-PAYROLL-003`, `AC-PAYROLL-004` | `TC-PAYROLL-003`, `TC-PAYROLL-004` | Salary Payout & Salary Slips |
| `BR-009` | `FR-INCOME-001`, `FR-INCOME-002`, `FR-INCOME-003` | `US-INCOME-001` | `AC-INCOME-001`, `AC-INCOME-002` | `TC-INCOME-001`, `TC-INCOME-002`, `TC-PERIOD-001` | Income Management & Controlled Month Close (`OD-007`) |
| `BR-009` | `FR-EXPENSE-001`, `FR-EXPENSE-002`, `FR-EXPENSE-003` | `US-EXPENSE-001` | `AC-EXPENSE-001`, `AC-EXPENSE-002` | `TC-EXPENSE-001`, `TC-EXPENSE-002`, `TC-PERIOD-001` | Expense Management & Controlled Month Close (`OD-007`) |
| `BR-010` | `FR-CASH-001` | `US-CASH-001` | `AC-CASH-001` | `TC-CASH-001` | Cash & Payment Channels |
| `BR-010` | `FR-CASH-002`, `NFR-USABILITY-001` | `US-CASH-002` | `AC-CASH-002` | `TC-CASH-002` | Cash Balance vs Operating Surplus vs Net Profit |
| `BR-011` | `FR-REPORT-001`, `FR-REPORT-002`, `FR-REPORT-003`, `NFR-PERF-002` | `US-REPORT-001` | `AC-REPORT-001`, `AC-REPORT-002` | `TC-REPORT-001`, `TC-REPORT-002` | Business-Level Reports |
| `BR-011` | `FR-REPORT-004`, `NFR-PRIVACY-001` | `US-REPORT-002` | `AC-REPORT-003` | `TC-REPORT-003` | Owner-Level Consolidated Reports |
| `BR-012` | `NFR-OFFLINE-001`, `NFR-DB-001`, `NFR-STARTUP-001`, `NFR-SCALABILITY-001`, `NFR-COMPAT-001`, `NFR-COMPAT-002` | All Operational Stories (`US-OWNER-001` – `US-REPORT-002`) | `AC-DASH-001`, `AC-OWNER-001`, `AC-PAYROLL-001` | `TC-OFFLINE-001`, `TC-DB-001`, `TC-SCALE-001` | Offline SQLite Runtime & Compatibility |
| `BR-013` | `FR-BACKUP-001`, `NFR-SECURITY-001`, `NFR-PRIVACY-001` | `US-BACKUP-001` | `AC-BACKUP-001` | `TC-BACKUP-001` | Google Drive OAuth (Backup Only) |
| `BR-013` | `FR-BACKUP-002`, `FR-BACKUP-003`, `FR-BACKUP-004`, `NFR-BACKUP-001`, `NFR-SECURITY-002` | `US-BACKUP-002` | `AC-BACKUP-002`, `AC-BACKUP-003`, `AC-BACKUP-004` | `TC-BACKUP-002`, `TC-BACKUP-003`, `TC-BACKUP-004` | Manual/Auto Encrypted Backup & Failure Safety |
| `BR-013` | `FR-RESTORE-001`, `FR-RESTORE-002`, `FR-RESTORE-003`, `NFR-RESTORE-001`, `NFR-SECURITY-002` | `US-RESTORE-001`, `US-RESTORE-002` | `AC-RESTORE-001`, `AC-RESTORE-002`, `AC-RESTORE-003` | `TC-RESTORE-001`, `TC-RESTORE-002`, `TC-RESTORE-003`, `TC-RESTORE-004` | Backup Verification, Replacement-Device, Safety Backup & Crash Recovery (`OD-008`, `OD-013`) |
| `BR-014` | `FR-SETTINGS-001`, `NFR-SECURITY-001`, `NFR-ACCESSIBILITY-001` | `US-SETTINGS-001` | `AC-SETTINGS-001` | `TC-SETTINGS-001` | App Lock & Security |
| `BR-014` | `FR-SETTINGS-002`, `NFR-MAINTAINABILITY-001` | `US-SETTINGS-002` | `AC-SETTINGS-002` | `TC-SETTINGS-002` | Locale, Currency & Preferences |

---

## 2. Coverage Check Summary

- **Business Requirements Covered:** 14 / 14 (`BR-001` through `BR-014`)
- **Functional Requirements Covered:** 50 / 50 (`FR-OWNER-001` through `FR-SETTINGS-002`)
- **Non-Functional Requirements Covered:** 17 / 17 (`NFR-OFFLINE-001` through `NFR-COMPAT-002`)
- **User Stories Covered:** 27 / 27 (`US-OWNER-001` through `US-SETTINGS-002`)
- **Acceptance Criteria Covered:** 41 / 41 (`AC-OWNER-001` through `AC-SETTINGS-002`)
- **Open Decisions Resolved:** `14 / 14` (`OD-001`–`OD-014` `APPROVED` on `2026-12-02`)
- **Financial Policy Approved:** `FIN-REC-001` (Option A — Cash-Basis Net Profit + separate Payable Salaries)
- **NFR Benchmarks:** `7 / 7` targets `APPROVED` on `2026-12-02` *(unverified until tested)*
