# User Stories — RUVILO

**Document Status:** Draft for Review  
**Format:** As a `[user]`, I want `[functionality]`, so that `[business value]`.

---

## 1. Owner Management

### `US-OWNER-001` — Create and Switch Local Owner Profiles
- **Story:** As a device owner or multi-owner household member, I want to create and switch between separate local owner profiles on one device, so that each owner can manage their own businesses independently offline.
- **Module:** Owner Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-OWNER-001`, `AC-OWNER-002`
- **Dependencies:** None (`FR-OWNER-001`, `FR-OWNER-002`, `FR-OWNER-003`)

### `US-OWNER-002` — Enforce Strict Inter-Owner Data Isolation
- **Story:** As a business owner sharing a device with another owner, I want my businesses, staff, and financial records to be completely isolated from other owner profiles, so that private business information never leaks across owners.
- **Module:** Owner Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-OWNER-003`
- **Dependencies:** `US-OWNER-001` (`FR-OWNER-004`)

---

## 2. Business Management

### `US-BUSINESS-001` — Create and Switch Between Multiple Businesses
- **Story:** As an owner managing multiple ventures, I want to create multiple business profiles under my owner account and switch between them quickly, so that I can manage all my businesses from one mobile app.
- **Module:** Business Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-BUSINESS-001`, `AC-BUSINESS-002`
- **Dependencies:** `US-OWNER-001` (`FR-BUSINESS-001`, `FR-BUSINESS-002`, `FR-BUSINESS-003`)

### `US-BUSINESS-002` — Isolate Business Operations and Manage Lifecycle
- **Story:** As a multi-business owner, I want each business's employees, attendance, payroll, cash, and transactions to remain strictly isolated and safely archived if closed, so that one business's records never corrupt another's.
- **Module:** Business Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-BUSINESS-003`, `AC-BUSINESS-004`
- **Dependencies:** `US-BUSINESS-001`, `OD-001` (`FR-BUSINESS-004`, `FR-BUSINESS-005`)

---

## 3. Dashboard

### `US-DASH-001` — View Active Business Operational Summary
- **Story:** As an active business owner, I want to see today's attendance, income, expenses, cash balance, and outstanding advances on a single dashboard, so that I know my business's health at a glance without internet access.
- **Module:** Dashboard
- **Priority:** P1
- **Acceptance Criteria:** `AC-DASH-001`
- **Dependencies:** `US-BUSINESS-001` (`FR-DASH-001`, `FR-DASH-002`)

---

## 4. Employee Management

### `US-EMPLOYEE-001` — Register and Update Employees
- **Story:** As a business owner, I want to register employees with an ID/code, joining date, and profile details in the active business, so that I can track their attendance, advances, and salaries accurately.
- **Module:** Employee Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-EMPLOYEE-001`
- **Dependencies:** `US-BUSINESS-001` (`FR-EMPLOYEE-001`, `FR-EMPLOYEE-002`)

### `US-EMPLOYEE-002` — Deactivate Employees While Preserving History
- **Story:** As a business owner, I want to deactivate employees who leave while keeping all their historical attendance, advances, and salary records intact, so that past reports and audits remain accurate.
- **Module:** Employee Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-EMPLOYEE-002`
- **Dependencies:** `US-EMPLOYEE-001` (`FR-EMPLOYEE-003`, `FR-EMPLOYEE-004`)

---

## 5. Attendance Management

### `US-ATTENDANCE-001` — Mark Daily and Bulk Attendance Without Duplicates
- **Story:** As a business owner, I want to mark daily or bulk attendance (`Present`, `Absent`, `Half-day`, `Leave`, `Holiday`) with duplicate prevention, so that attendance entry is fast and an employee is never counted twice on the same date.
- **Module:** Attendance Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-ATTENDANCE-001`, `AC-ATTENDANCE-002`
- **Dependencies:** `US-EMPLOYEE-001` (`FR-ATTENDANCE-001`, `FR-ATTENDANCE-002`)

### `US-ATTENDANCE-002` — Correct Attendance and View Monthly Summary
- **Story:** As a business owner, I want to correct attendance entries when allowed and review monthly attendance summaries per employee, so that payroll calculations reflect verified attendance.
- **Module:** Attendance Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-ATTENDANCE-003`, `AC-ATTENDANCE-004`
- **Dependencies:** `US-ATTENDANCE-001`, `OD-002` (`FR-ATTENDANCE-003`, `FR-ATTENDANCE-004`)

---

## 6. Salary Configuration

### `US-SALARY-001` — Configure Flexible Employee Salary Structures
- **Story:** As a business owner, I want to assign `Monthly`, `Daily`, `Hourly`, or `Fixed` salary structures with allowances, overtime, and deductions per employee, so that diverse staff pay arrangements are supported.
- **Module:** Salary Configuration
- **Priority:** P0
- **Acceptance Criteria:** `AC-SALARY-001`
- **Dependencies:** `US-EMPLOYEE-001`, `OD-011` (`FR-SALARY-001`)

### `US-SALARY-002` — Update Salary Without Altering Past Payrolls
- **Story:** As a business owner, I want salary revisions to apply going forward without altering previously finalized payroll records, so that historical financial records remain audit-accurate.
- **Module:** Salary Configuration
- **Priority:** P0
- **Acceptance Criteria:** `AC-SALARY-002`
- **Dependencies:** `US-SALARY-001` (`FR-SALARY-002`)

---

## 7. Salary Advance

### `US-ADVANCE-001` — Issue Advances and Track Outstanding Balances
- **Story:** As a business owner, I want to record salary advances given to employees and track each employee's remaining balance, so that I never forget or miscalculate money owed back to the business.
- **Module:** Salary Advance
- **Priority:** P0
- **Acceptance Criteria:** `AC-ADVANCE-001`
- **Dependencies:** `US-EMPLOYEE-001`, `OD-004` (`FR-ADVANCE-001`, `FR-ADVANCE-004`)

### `US-ADVANCE-002` — Record Partial Repayments and Prevent Duplicate Payroll Deductions
- **Story:** As a business owner, I want to accept partial manual repayments or deduct advances during payroll without any risk of duplicate deduction, so that both employee and business records stay fair and exact.
- **Module:** Salary Advance
- **Priority:** P0
- **Acceptance Criteria:** `AC-ADVANCE-002`, `AC-ADVANCE-003`
- **Dependencies:** `US-ADVANCE-001` (`FR-ADVANCE-002`, `FR-ADVANCE-003`)

---

## 8. Payroll

### `US-PAYROLL-001` — Calculate and Finalize Immutable Period Payroll
- **Story:** As a business owner, I want to calculate period payroll from attendance, salary structure, overtime, deductions, and advances and finalize it as a locked snapshot, so that past payroll amounts remain permanent even if rates change later.
- **Module:** Payroll
- **Priority:** P0
- **Acceptance Criteria:** `AC-PAYROLL-001`, `AC-PAYROLL-002`
- **Dependencies:** `US-ATTENDANCE-002`, `US-SALARY-002`, `US-ADVANCE-002`, `OD-003`, `OD-006`, `OD-011`, `OD-012` (`FR-PAYROLL-001`, `FR-PAYROLL-002`)

### `US-PAYROLL-002` — Record Salary Payouts and View Salary Slips
- **Story:** As a business owner, I want to record salary payments (linked cleanly to expenses and cash) and view detailed salary slips, so that staff payouts are documented and never double-counted.
- **Module:** Payroll
- **Priority:** P0
- **Acceptance Criteria:** `AC-PAYROLL-003`, `AC-PAYROLL-004`
- **Dependencies:** `US-PAYROLL-001`, `OD-005` (`FR-PAYROLL-003`, `FR-PAYROLL-004`)

---

## 9. Income Management

### `US-INCOME-001` — Record and Manage Categorized Income Transactions
- **Story:** As a business owner, I want to log daily sales, service income, and other revenue with payment method, date, and optional receipt attachments offline, so that all business earnings are accurately tracked.
- **Module:** Income Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-INCOME-001`, `AC-INCOME-002`
- **Dependencies:** `US-BUSINESS-001`, `OD-007` (`FR-INCOME-001`, `FR-INCOME-002`, `FR-INCOME-003`)

---

## 10. Expense Management

### `US-EXPENSE-001` — Record and Manage Categorized Expense Transactions
- **Story:** As a business owner, I want to log rent, utilities, transport, maintenance, purchases, and other expenses with payment methods and receipt photos offline, so that I control operating costs accurately.
- **Module:** Expense Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-EXPENSE-001`, `AC-EXPENSE-002`
- **Dependencies:** `US-BUSINESS-001`, `OD-007` (`FR-EXPENSE-001`, `FR-EXPENSE-002`, `FR-EXPENSE-003`)

---

## 11. Cash Management

### `US-CASH-001` — Track Cash Balance Separately From Digital Channels
- **Story:** As a business owner, I want to see physical cash received, cash paid, and cash balance separately from UPI, Bank, and Card transactions, so that I can reconcile my cash drawer accurately every day.
- **Module:** Cash Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-CASH-001`
- **Dependencies:** `US-INCOME-001`, `US-EXPENSE-001`, `OD-014` (`FR-CASH-001`)

### `US-CASH-002` — Distinguish Cash Balance, Operating Surplus, and Net Profit
- **Story:** As a business owner, I want the daily cash summary to clearly distinguish physical Cash Balance, Operating Surplus, and Net Profit, so that I do not mistake cash in hand for business profit.
- **Module:** Cash Management
- **Priority:** P0
- **Acceptance Criteria:** `AC-CASH-002`
- **Dependencies:** `US-CASH-001`, `US-PAYROLL-002`, `US-ADVANCE-001` (`FR-CASH-002`)

---

## 12. Reports

### `US-REPORT-001` — View Business Operational and Financial Reports
- **Story:** As a business owner, I want to generate daily/monthly income and expense, employee, attendance, salary, advance, and cash flow reports for the active business offline, so that I can review performance anytime.
- **Module:** Reports
- **Priority:** P1
- **Acceptance Criteria:** `AC-REPORT-001`, `AC-REPORT-002`
- **Dependencies:** `US-INCOME-001`, `US-EXPENSE-001`, `US-PAYROLL-001`, `US-CASH-002` (`FR-REPORT-001`, `FR-REPORT-002`, `FR-REPORT-003`)

### `US-REPORT-002` — View Owner-Level Consolidated Multi-Business Reports
- **Story:** As an owner of multiple businesses, I want to view consolidated reports across all of my own businesses without exposing any other owner's data, so that I can evaluate my overall portfolio performance.
- **Module:** Reports
- **Priority:** P1
- **Acceptance Criteria:** `AC-REPORT-003`
- **Dependencies:** `US-OWNER-002`, `US-BUSINESS-002`, `US-REPORT-001` (`FR-REPORT-004`)

---

## 13. Google Drive Backup

### `US-BACKUP-001` — Connect Google Account Strictly for Drive Backups
- **Story:** As a business owner, I want to connect my Google account solely for Drive backup storage without turning Google into my app login or live database, so that my offline workflow stays independent while my data stays safe.
- **Module:** Google Drive Backup
- **Priority:** P0
- **Acceptance Criteria:** `AC-BACKUP-001`
- **Dependencies:** None (`FR-BACKUP-001`)

### `US-BACKUP-002` — Create Manual and Automatic Encrypted Backups With Status Tracking
- **Story:** As a business owner, I want to run manual backups and configure best-effort automatic backups (including attachments) with clear status and failure messages, so that I always know whether my records are safely backed up.
- **Module:** Google Drive Backup
- **Priority:** P0
- **Acceptance Criteria:** `AC-BACKUP-002`, `AC-BACKUP-003`, `AC-BACKUP-004`
- **Dependencies:** `US-BACKUP-001`, `OD-013` (`FR-BACKUP-002`, `FR-BACKUP-003`, `FR-BACKUP-004`)

---

## 14. Restore

### `US-RESTORE-001` — Recover Data Safely on Same or Replacement Device
- **Story:** As a business owner replacing a lost or broken phone, I want to list my Google Drive backups, decrypt and verify integrity using my recovery credential, and restore all my businesses and attachments atomically, so that I never lose my business records.
- **Module:** Restore
- **Priority:** P0
- **Acceptance Criteria:** `AC-RESTORE-001`, `AC-RESTORE-002`
- **Dependencies:** `US-BACKUP-002`, `OD-013` (`FR-RESTORE-001`, `FR-RESTORE-002`)

### `US-RESTORE-002` — Receive Warning When Restoring Older Backup Over Newer Local Data
- **Story:** As a business owner restoring a backup onto a device that already has newer local entries, I want an explicit warning and atomic rollback protection before overwriting data, so that I do not accidentally wipe recent transactions.
- **Module:** Restore
- **Priority:** P0
- **Acceptance Criteria:** `AC-RESTORE-003`
- **Dependencies:** `US-RESTORE-001`, `OD-008` (`FR-RESTORE-003`)

---

## 15. Settings and Security

### `US-SETTINGS-001` — Protect App Access With Local PIN or Biometrics
- **Story:** As a business owner storing sensitive staff and financial records on my phone, I want local PIN/biometric lock protection, so that unauthorized users cannot open my business data.
- **Module:** Settings and Security
- **Priority:** P1
- **Acceptance Criteria:** `AC-SETTINGS-001`
- **Dependencies:** `OD-009` (`FR-SETTINGS-001`)

### `US-SETTINGS-002` — Configure Language, Currency, and Backup Preferences
- **Story:** As a business owner, I want to configure my preferred language, currency formatting, and backup preferences offline, so that RUVILO fits my regional and operational habits.
- **Module:** Settings and Security
- **Priority:** P1
- **Acceptance Criteria:** `AC-SETTINGS-002`
- **Dependencies:** `OD-010` (`FR-SETTINGS-002`)
