# Acceptance Criteria — RUVILO

**Document Status:** Draft for Review  
**Format:** Testable `Given / When / Then` scenarios covering all 15 MVP modules and critical business rules.

---

## 1. Owner Management

### `AC-OWNER-001` — Create Local Owner Profile Offline
- **Given** the device has no internet connection and RUVILO is open on the Owner setup screen,
- **When** the user enters a valid owner name and saves,
- **Then** a new local owner profile is persisted in SQLite, becomes selectable, and remains intact after restarting the app offline.

### `AC-OWNER-002` — Switch Active Owner Profile
- **Given** two local owner profiles ("Owner A" and "Owner B") exist on the device,
- **When** the user switches the active profile from Owner A to Owner B (passing PIN check if enabled per `OD-009`),
- **Then** the application clears Owner A's active business context and displays only Owner B's businesses.

### `AC-OWNER-003` — Strict Inter-Owner Data Isolation
- **Given** Owner A has "Cafe One" (with employees and income) and Owner B has "Shop Two",
- **When** Owner B views businesses, employees, transactions, search results, or owner-level consolidated reports,
- **Then** zero records belonging to Owner A are visible, selectable, editable, or included in Owner B's totals.

---

## 2. Business Management

### `AC-BUSINESS-001` — Create Multiple Businesses Under One Owner
- **Given** Owner A is active,
- **When** Owner A creates "Business 1" and "Business 2",
- **Then** both businesses are stored under Owner A in SQLite with distinct `business_id`s and independent empty operational ledgers.

### `AC-BUSINESS-002` — Switch Active Business Context
- **Given** Owner A has "Business 1" (active) and "Business 2",
- **When** Owner A switches the active business to "Business 2",
- **Then** the Dashboard, Employees, Attendance, Advances, Payroll, Income, Expenses, Cash Management, and Business Reports immediately reflect only "Business 2".

### `AC-BUSINESS-003` — Strict Inter-Business Data Isolation
- **Given** Business 1 has employee "Ravi" and a ₹5,000 cash sale, and Business 2 has employee "Meena" and a ₹2,000 expense,
- **When** Business 2 is active and Owner A accesses Employees, Attendance, Payroll, Cash, or Business Reports,
- **Then** neither "Ravi" nor the ₹5,000 sale from Business 1 appears or affects Business 2's totals.

### `AC-BUSINESS-004` — Business Archival / Deletion Protection (`OD-001`)
- **Given** Business 1 has historical employees, payrolls, and financial transactions,
- **When** Owner A attempts to delete or archive Business 1,
- **Then** the system enforces `OD-001` Option A by disallowing hard deletion while history exists, offering **Archive Business** instead (hard deletion permitted only when zero historical records exist), and updating active business selection safely.

---

## 3. Dashboard

### `AC-DASH-001` — Offline Active-Business Dashboard Accuracy
- **Given** Business 1 is active offline with today's attendance (3 Present, 1 Absent), ₹4,000 Cash Income, ₹1,000 Cash Expense, and ₹1,500 Open Advance,
- **When** Owner A opens the Dashboard,
- **Then** the Dashboard displays Business 1's active name and exact matching totals for attendance, income, expenses, cash balance, and outstanding advances with zero network dependency.

---

## 4. Employee Management

### `AC-EMPLOYEE-001` — Register and Update Employee Within Active Business
- **Given** Business 1 is active offline,
- **When** Owner A registers employee "Kiran" with a unique code within Business 1 and a valid joining date,
- **Then** "Kiran" is stored under Business 1 with status `Active`; attempting to register another employee in Business 1 with the exact same employee code is rejected.

### `AC-EMPLOYEE-002` — Deactivate Employee Without Losing History
- **Given** employee "Kiran" has 20 attendance entries, 1 settled advance, and 2 finalized payroll records in Business 1,
- **When** Owner A marks "Kiran" as `Inactive`,
- **Then** "Kiran" is excluded from future active daily attendance defaults, while all historical attendance, advance ledger entries, and finalized salary slips remain viewable and intact in reports.

---

## 5. Attendance Management

### `AC-ATTENDANCE-001` — Mark All Supported Attendance Statuses
- **Given** an active employee in Business 1,
- **When** Owner A marks attendance for distinct dates using each of `Present`, `Absent`, `Half-day`, `Leave`, and `Holiday`,
- **Then** each status persists accurately offline in SQLite.

### `AC-ATTENDANCE-002` — Duplicate Attendance Prevention
- **Given** employee "Kiran" already has an attendance entry (`Present`) for `2026-12-02` in Business 1,
- **When** an attempt is made (via single entry or bulk attendance) to insert a second attendance record for "Kiran" on `2026-12-02`,
- **Then** the system prevents creating a duplicate row and routes any allowed change through the update/correction path.

### `AC-ATTENDANCE-003` — Bulk Attendance Atomic Save & Post-Payroll Correction (`OD-002` Option C)
- **Given** Business 1 has 15 active employees and `2026-12-02` is selected in Bulk Attendance,
- **When** Owner A marks all 15 statuses and saves, and later edits a date covered by a finalized payroll,
- **Then** all 15 records save atomically in SQLite; the finalized payroll snapshot remains 100% immutable while the attendance correction logs audit history and creates a controlled payroll adjustment for the next cycle (`OD-002` Option C).

### `AC-ATTENDANCE-004` — Accurate Monthly Attendance Summary
- **Given** employee "Kiran" has 20 `Present`, 2 `Absent`, 1 `Half-day`, 1 `Leave`, 1 `Holiday`, and 4 overtime hours in December 2026,
- **When** Owner A views Kiran's December 2026 Attendance Summary,
- **Then** the summary displays exact counts (`20 / 2 / 1 / 1 / 1` and `4 hrs OT`) and explicitly distinguishes unmarked calendar days.

---

## 6. Salary Configuration

### `AC-SALARY-001` — Support All Salary Types
- **Given** four employees in Business 1,
- **When** Owner A configures them with `Monthly`, `Daily`, `Hourly`, and `Fixed` salary structures respectively (including basic rate, allowances, overtime rules, and standard deductions),
- **Then** each configuration saves cleanly offline and is available for payroll preview.

### `AC-SALARY-002` — Historical Salary Revision Isolation
- **Given** employee "Kiran" had a `Monthly` basic salary of `15,000` when January 2026 payroll was finalized,
- **When** Owner A updates Kiran's salary to `18,000` effective February 2026,
- **Then** February 2026 payroll calculations use `18,000`, while January 2026's finalized payroll record and salary slip continue to display `15,000` and original calculated totals.

---

## 7. Salary Advance

### `AC-ADVANCE-001` — Issue Advance and Track Balance
- **Given** active employee "Kiran" has `0` outstanding advance and Business 1 has `10,000` Cash Balance,
- **When** Owner A issues a `2,000` Cash salary advance to Kiran,
- **Then** Kiran's outstanding advance balance becomes `2,000`, the advance appears in the Advance Ledger, and Business 1's Cash Balance decreases by `2,000`.

### `AC-ADVANCE-002` — Partial Manual Advance Repayment
- **Given** Kiran has an open advance of `2,000` (`outstanding_balance = 2,000`),
- **When** Owner A records a `750` UPI manual repayment,
- **Then** `outstanding_balance` becomes `1,250`, the repayment is logged in Repayment History, UPI inflow increases by `750`, and attempting a manual repayment of `1,500` (> `1,250`) is rejected.

### `AC-ADVANCE-003` — Payroll Advance Deduction Without Duplication
- **Given** Kiran has `1,250` remaining advance balance and an unfinalized payroll draft with `15,000` gross pay,
- **When** Owner A applies a `1,250` advance deduction and finalizes payroll,
- **Then** Net Payable equals `13,750`, Kiran's `outstanding_balance` becomes `0` (`Settled`), exactly one repayment record linked to `(payroll_id, advance_id)` is created, and re-opening or re-triggering finalization cannot deduct the `1,250` a second time.

---

## 8. Payroll

### `AC-PAYROLL-001` — Accurate Payroll Preview Calculation
- **Given** an employee has configured salary structure (`Monthly` prorated by calendar days, or `Fixed` unprorated by default per `OD-003` Hybrid), recorded attendance (`Holiday` paid, `Leave` explicitly Paid/Unpaid per `OD-012`, configurable half-day & OT per `OD-011`), standard deductions, any controlled adjustments (`OD-002`), and open advance balance,
- **When** Owner A generates the period payroll preview,
- **Then** Gross Salary, Total Deductions, Advance Deduction, and Net Payable are calculated accurately and displayed item-by-item before finalization.

### `AC-PAYROLL-002` — Finalized Payroll Snapshot Immutability
- **Given** Owner A reviews and finalizes January payroll for an employee,
- **When** the employee's salary configuration, allowances, or profile name/role are later changed,
- **Then** the finalized January payroll record retains 100% of its original snapshot values and prevents duplicate finalization for the same employee and period.

### `AC-PAYROLL-003` — Salary Payout & Expense/Cash Integration
- **Given** a finalized payroll with `Net Payable = 13,750`,
- **When** Owner A records a `13,750` salary payment via `Bank`,
- **Then** the payroll status updates to `Paid` (or `Partially Paid` if an installment is recorded per `OD-005` Option A), exactly one `Salary payments` expense entry per payout installment under `Bank` is recorded atomically, and cumulative payments above `13,750` are blocked.

### `AC-PAYROLL-004` — Salary Slip Generation From Snapshot
- **Given** a finalized and paid payroll record,
- **When** Owner A opens its Salary Slip,
- **Then** the slip renders complete period, attendance, earnings, deductions, advance recovery, net payable, and payment method details directly from the immutable snapshot offline.

---

## 9. Income Management

### `AC-INCOME-001` — Record Categorized Income With Payment Method & Attachment
- **Given** Business 1 is active offline,
- **When** Owner A records `3,500` under `Daily sales` via `UPI` with today's date and a receipt image attachment,
- **Then** the transaction persists in SQLite, the image is stored in app-private storage, and UPI inflows increase by `3,500` without changing Physical Cash Balance.

### `AC-INCOME-002` — Edit and Delete Income Subject to Controlled Month Closing (`OD-007` Option B)
- **Given** an income record of `1,000` (`Cash`) in an open month vs. a month explicitly closed by the owner (viewing/exporting reports never closes a month automatically),
- **When** Owner A edits the open-month entry to `1,250` (or attempts to edit a `CLOSED`-month entry),
- **Then** the open-month edit updates Cash Balance (`+250`) immediately, whereas the `CLOSED`-month entry blocks direct in-place edit/delete and routes through the controlled reversal/unlock workflow (`OD-007` Option B).

---

## 10. Expense Management

### `AC-EXPENSE-001` — Record Categorized Expense With Payment Method & Attachment
- **Given** Business 1 is active offline,
- **When** Owner A records `1,800` under `Electricity` via `Cash` with a bill photo attachment,
- **Then** the expense persists in SQLite, Electricity category total increases by `1,800`, and Physical Cash Balance decreases by `1,800`.

### `AC-EXPENSE-002` — Protect Payroll-Linked Expense Integrity
- **Given** an expense entry auto-created by paying a finalized salary (`FR-PAYROLL-003`),
- **When** Owner A attempts to directly edit the amount or delete that expense in Expense Management,
- **Then** the system prevents out-of-sync modification and directs the user to Payroll so Payroll, Expense, and Cash remain reconciled.

---

## 11. Cash Management

### `AC-CASH-001` — Separate Cash Balance From UPI, Bank, and Card Channels
- **Given** Business 1 records on a single day: `5,000` Cash sale, `3,000` UPI sale, `2,000` Bank sale, `1,000` Card sale, and `1,500` Cash purchase expense,
- **When** Owner A views Cash Management,
- **Then** Cash Received = `5,000`, Cash Paid = `1,500`, Cash Balance = `3,500` (assuming `0` opening cash), UPI Total = `3,000`, Bank Total = `2,000`, and Card Total = `1,000`.

### `AC-CASH-002` — Distinct Cash Balance, Operating Surplus, Cash-Basis Net Profit & Payable Salaries (`FIN-REC-001` Option A)
- **Given** Business 1 has `Opening Cash = 1,000`, `Cash Sale = 5,000`, `UPI Sale = 6,000`, `Cash Purchase Expense = 1,500`, `Cash Salary Advance = 2,000`, `Finalized & Paid Bank Salary = 4,000`, and `Finalized Unpaid Payroll = 3,000`,
- **When** Owner A opens the Daily Cash Summary,
- **Then** the screen explicitly displays and differentiates:
  - **Cash Balance** = `1,000 + 5,000 − 1,500 − 2,000 = 2,500`
  - **Operating Surplus** = `(5,000 + 6,000) − (1,500 + 4,000) = 5,500`
  - **Cash-Basis Net Profit** (labeled as cash-basis management metric) = `11,000 − 1,500 − 4,000 = 5,500`
  - **Payable Salaries** (reported separately) = `3,000`
  with distinct labels and explanations so none of the metrics are conflated and advances/opening cash are never counted in P&L.

---

## 12. Reports

### `AC-REPORT-001` — Business Income, Expense, and Cash Flow Reports
- **Given** Business 1 has recorded multi-day income, expenses, and cash/digital flows in December 2026,
- **When** Owner A runs Daily/Monthly Income, Daily/Monthly Expense, and Cash Flow reports offline,
- **Then** all report totals reconcile 100% with underlying SQLite transactions and Cash Management channel balances.

### `AC-REPORT-002` — Employee, Attendance, Salary, and Advance Reports
- **Given** Business 1 has active and inactive employees, attendance entries, open/settled advances, and finalized payrolls,
- **When** Owner A runs Employee, Attendance, Salary, and Advance reports offline,
- **Then** every figure matches the source records and finalized payroll snapshots without being skewed by later salary rate changes.

### `AC-REPORT-003` — Owner-Level Consolidated Reports With Owner Isolation
- **Given** Owner A owns "Shop 1" (Income `10,000`, Expense `4,000`) and "Cafe 2" (Income `15,000`, Expense `6,000`), and Owner B owns "Salon 3" (Income `50,000`),
- **When** Owner A generates an Owner-Level Consolidated Report,
- **Then** the report displays combined totals for Owner A (`Income 25,000`, `Expense 10,000`) broken down by business, and includes `0` from Owner B.

---

## 13. Google Drive Backup

### `AC-BACKUP-001` — Google OAuth Strictly for Drive Access
- **Given** RUVILO has local owner profiles configured,
- **When** the user connects or disconnects a Google account in Backup Settings,
- **Then** OAuth tokens are stored in OS secure storage strictly for Google Drive API calls, owner login/profiles remain local and unchanged, and offline business workflows still function normally.

### `AC-BACKUP-002` — Manual Encrypted Backup Creation
- **Given** Google Drive is connected, a recovery credential (`OD-013`) is set, and the device is online with local SQLite records and receipt attachments,
- **When** the user taps **Back Up Now**,
- **Then** an encrypted snapshot archive containing SQLite DB, attachments, and integrity manifest is uploaded to Google Drive and logged as `Succeeded` in Backup History.

### `AC-BACKUP-003` — Best-Effort Automatic Backup & OS Constraint Compliance
- **Given** Automatic Backup is enabled (e.g., Daily, Wi-Fi only),
- **When** the OS schedules and executes the background task with preconditions met (or defers it due to offline/battery restrictions),
- **Then** successful runs create verified snapshots in Drive, and deferred/skipped runs never corrupt SQLite or falsely report a completed backup.

### `AC-BACKUP-004` — Graceful Backup Failure Handling
- **Given** the user triggers a backup while offline or with an expired/revoked OAuth token,
- **When** the backup attempt fails,
- **Then** 100% of local SQLite data and attachments remain intact, the failure is logged in Backup History with a clear user-friendly reason, and a retry option is presented.

---

## 14. Restore

### `AC-RESTORE-001` — Replacement Device Recovery & Version Listing
- **Given** backups were created on Device A and uploaded to Google Drive,
- **When** the user installs RUVILO on a clean replacement Device B, connects the same Google account, and opens Restore,
- **Then** Device B lists the available backup snapshots with timestamps and sizes, and allows restoring using the user's recovery credential (`OD-013`) without needing any key from Device A.

### `AC-RESTORE-002` — Pre-Restore Integrity & Decryption Verification
- **Given** a selected backup snapshot is downloaded for restore,
- **When** the user supplies an incorrect recovery credential OR the archive fails SHA-256 checksum validation,
- **Then** the restore aborts before modifying the local database, displays a clear error, and leaves existing local data completely intact.

### `AC-RESTORE-003` — Local Safety Backup, Older-Backup Warning & Crash Recovery (`OD-008` Option B)
- **Given** the device has local data modified at `18:00` and the user selects a Google Drive backup from `10:00`,
- **When** the user initiates Restore,
- **Then** the system creates and verifies a local safety backup prior to swap, warns that local data is newer, cancels cleanly if aborted, recovers automatically on next launch if interrupted mid-swap, and completes atomic replacement (including attachments) upon confirmation.

---

## 15. Settings and Security

### `AC-SETTINGS-001` — Local App Lock Enforcement (`OD-009`)
- **Given** App Lock PIN (and optional biometric) is enabled,
- **When** the user launches or resumes RUVILO offline,
- **Then** business screens remain inaccessible until valid PIN or biometric authentication succeeds.

### `AC-SETTINGS-002` — Persistent Offline Preferences (`OD-010`)
- **Given** the user updates display language, currency display, or backup preferences in Settings,
- **When** the user saves and restarts the app offline,
- **Then** all preferences remain applied without modifying historical monetary values in SQLite.
