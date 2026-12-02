# Functional Requirements — RUVILO

**Document Status:** Draft for Review  
**Scope:** Detailed MVP functional requirements across all 15 RUVILO modules.  
**Related Documents:** [BRD.md](file:///d:/learning/RUVILO/docs/01-requirements/BRD.md), [SRS.md](file:///d:/learning/RUVILO/docs/01-requirements/SRS.md), [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md)

---

## 1. Owner Management

### `FR-OWNER-001` — Create Owner Profile
- **Feature Name:** Create Local Owner Profile
- **Description:** Allows creating a new local owner profile on the device to manage one or more isolated businesses.
- **Actor:** Device User / Prospective Owner
- **Preconditions:** Application is launched; storage is writable.
- **Main Workflow:**
  1. User selects **Create Owner Profile**.
  2. User enters owner name and optional contact/profile details (and local PIN if configured per `OD-009`).
  3. System validates inputs, generates a unique `owner_id`, and stores the profile in SQLite.
- **Alternative Workflow:** If no owner profiles exist yet on first launch, system prompts directly for creating the initial owner profile.
- **Validation Rules:** Owner name is required, non-empty after trimming, and unique or distinguishable by `owner_id`; profile metadata lengths within safe bounds.
- **Expected Result:** Owner profile is persisted locally offline and available for selection and business creation.
- **Error Scenarios:** Blank owner name rejected inline; SQLite write error preserves previous state and notifies user.
- **Acceptance Criteria:** Owner profile persists across offline app restarts and appears in the owner switcher.
- **Priority:** P0

### `FR-OWNER-002` — Edit Owner Profile
- **Feature Name:** Update Local Owner Profile Details
- **Description:** Allows updating an existing owner profile's display name and metadata.
- **Actor:** Active Owner
- **Preconditions:** Target owner profile exists and is active.
- **Main Workflow:**
  1. Active owner opens Owner Profile settings.
  2. Owner modifies allowed fields and saves.
  3. System validates and updates the record in SQLite.
- **Alternative Workflow:** Owner cancels edit; no changes are persisted.
- **Validation Rules:** Name cannot be emptied; updates apply strictly to `active_owner_id`.
- **Expected Result:** Updated owner metadata reflects across owner header and consolidated reports without altering business records.
- **Error Scenarios:** Validation error blocks save; storage failure rolls back update.
- **Acceptance Criteria:** Updated owner name displays immediately and persists offline.
- **Priority:** P1

### `FR-OWNER-003` — Switch Active Owner Profile
- **Feature Name:** Switch Active Local Owner
- **Description:** Enables switching between multiple local owner profiles stored on the same device.
- **Actor:** Device User / Owner
- **Preconditions:** Two or more owner profiles exist locally.
- **Main Workflow:**
  1. User opens the Owner Switcher.
  2. User selects another owner profile (completing PIN/biometric verification if enabled per `OD-009`).
  3. System switches `active_owner_id`, clears previous owner's in-memory UI state, and loads the selected owner's business list.
- **Alternative Workflow:** If the newly selected owner has no businesses yet, system displays an empty-state prompt to create a business.
- **Validation Rules:** Target `owner_id` must exist locally; authentication check must pass when lock is enabled.
- **Expected Result:** App context switches cleanly to the chosen owner offline.
- **Error Scenarios:** Invalid/failed PIN denies switch and keeps prior session locked/unchanged.
- **Acceptance Criteria:** After switching owners, only the selected owner's businesses and summaries are visible.
- **Priority:** P0

### `FR-OWNER-004` — Enforce Owner-Level Data Isolation
- **Feature Name:** Strict Cross-Owner Data Isolation
- **Description:** Guarantees that all businesses, employees, attendance, payroll, advances, income, expenses, cash totals, and reports of one owner are completely isolated from other owners on the same device.
- **Actor:** System (enforced across all owner-facing modules)
- **Preconditions:** Multiple owner profiles exist on the device.
- **Main Workflow:**
  1. Every query and mutation scopes data explicitly by `active_owner_id`.
  2. Owner-level consolidated reports aggregate only businesses where `business.owner_id == active_owner_id`.
- **Alternative Workflow:** None (invariant rule).
- **Validation Rules:** Any cross-owner entity reference is rejected at domain and data-access layers.
- **Expected Result:** Zero visibility or leakage of another owner's data in any screen, search, or report.
- **Error Scenarios:** Attempted access to a `business_id` belonging to another `owner_id` fails safely with authorization/isolation error.
- **Acceptance Criteria:** Automated isolation tests confirm Owner A cannot view, edit, or aggregate Owner B's records.
- **Priority:** P0

---

## 2. Business Management

### `FR-BUSINESS-001` — Create Business
- **Feature Name:** Create Business Under Active Owner
- **Description:** Allows an owner to create one or more distinct businesses under their profile.
- **Actor:** Active Owner
- **Preconditions:** An owner profile is active.
- **Main Workflow:**
  1. Owner selects **Add Business**.
  2. Owner enters business name, business category/type (e.g., Shop, Restaurant, Café, Service), currency preference (per `OD-010`), and optional address/contact info.
  3. System generates unique `business_id` bound to `active_owner_id` and saves it in SQLite.
- **Alternative Workflow:** Owner creates their first business during initial onboarding and it becomes the active business automatically.
- **Validation Rules:** Business name is mandatory; duplicate business names under the same owner prevented or explicitly disambiguated.
- **Expected Result:** New isolated business workspace is created and selectable.
- **Error Scenarios:** Missing name rejected; SQLite error aborts without partial record.
- **Acceptance Criteria:** New business starts with empty employees, transactions, and cash balance, isolated from existing businesses.
- **Priority:** P0

### `FR-BUSINESS-002` — Edit Business Profile
- **Feature Name:** Update Business Details
- **Description:** Allows modifying business name, type, and non-destructive profile metadata.
- **Actor:** Active Owner
- **Preconditions:** Target business belongs to `active_owner_id`.
- **Main Workflow:**
  1. Owner opens Business Settings for the selected business.
  2. Owner updates details and saves.
  3. System validates and persists changes.
- **Alternative Workflow:** Currency change on a business with existing financial transactions is restricted or warned per `OD-010`.
- **Validation Rules:** Name must remain non-empty; ownership check `business.owner_id == active_owner_id`.
- **Expected Result:** Updated metadata appears in business switcher, dashboard header, and salary slips/reports.
- **Error Scenarios:** Unauthorized cross-owner edit blocked.
- **Acceptance Criteria:** Business details update without altering historical transaction amounts.
- **Priority:** P1

### `FR-BUSINESS-003` — Switch Active Business
- **Feature Name:** Switch Active Business Context
- **Description:** Allows an owner with multiple businesses to switch the active working business.
- **Actor:** Active Owner
- **Preconditions:** Active owner has at least one business.
- **Main Workflow:**
  1. Owner opens the Business Switcher from header/navigation.
  2. Owner selects a business belonging to `active_owner_id`.
  3. System updates `active_business_id`, resets active module filters/state, and reloads Dashboard/module views for that business.
- **Alternative Workflow:** Owner selects "All My Businesses" only inside Owner Consolidated Reports (`FR-REPORT-004`).
- **Validation Rules:** Selected `business_id` must belong to `active_owner_id` and be active (or explicitly selected in archive view).
- **Expected Result:** All operational screens immediately reflect only the chosen business.
- **Error Scenarios:** Attempt to switch to an inactive/archived business for daily entry warns owner or restricts to read-only.
- **Acceptance Criteria:** Switching from Business 1 to Business 2 replaces all employee, attendance, cash, and transaction lists with Business 2's records.
- **Priority:** P0

### `FR-BUSINESS-004` — Archive / Deactivate / Delete Business
- **Feature Name:** Lifecycle Management for Businesses With or Without History
- **Description:** Allows an owner to archive/deactivate a business with historical records, or permanently delete a business only when zero historical employee, payroll, or financial records exist (per approved `OD-001` Option A).
- **Actor:** Active Owner
- **Preconditions:** Target business belongs to `active_owner_id`.
- **Main Workflow:**
  1. Owner selects Archive/Deactivate (or Delete) on a business.
  2. System checks whether historical employees, payroll, or financial transactions exist.
  3. Per approved `OD-001` (Option A): if any historical records exist, hard deletion is prohibited and the system enforces archival (`status = 'ARCHIVED'`, `archived_at_utc`) preserving historical audit and owner consolidated reporting; only empty businesses with zero history may be hard-deleted after explicit confirmation.
- **Alternative Workflow:** Empty business with zero historical records may be deleted cleanly after confirmation.
- **Validation Rules:** Cannot leave active operations pointing to a deleted/archived business without resetting `active_business_id`; requires explicit user confirmation.
- **Expected Result:** Archived business is hidden from daily quick-switchers while preserving historical reports; deleted empty business is removed cleanly.
- **Error Scenarios:** Accidental single-tap deletion blocked by confirmation dialog.
- **Acceptance Criteria:** Business lifecycle state updates atomically and enforces `OD-001` policy.
- **Priority:** P1

### `FR-BUSINESS-005` — Enforce Business-Level Data Isolation
- **Feature Name:** Strict Cross-Business Data Isolation
- **Description:** Ensures employees, attendance, salary configurations, advances, payrolls, income, expenses, cash balances, and business reports of one business never appear in or affect another business.
- **Actor:** System
- **Preconditions:** Active owner owns two or more businesses.
- **Main Workflow:**
  1. All business-scoped queries filter strictly by `business_id = active_business_id` and verify `owner_id = active_owner_id`.
  2. All mutations stamp `business_id = active_business_id`.
- **Alternative Workflow:** None (invariant rule).
- **Validation Rules:** Foreign keys across entities (e.g., payroll referencing employee, advance referencing employee, attendance referencing employee) must share the exact same `business_id`.
- **Expected Result:** Complete isolation between Business A and Business B in all daily operations and business-level reports.
- **Error Scenarios:** Mismatched `business_id` linkage rejected before persistence.
- **Acceptance Criteria:** Cross-business queries return zero foreign records; employee IDs/codes in Business A never collide with Business B.
- **Priority:** P0

---

## 3. Dashboard

### `FR-DASH-001` — Active Business Dashboard Summary
- **Feature Name:** Operational & Financial Overview Dashboard
- **Description:** Displays key real-time local metrics for the currently active business computed offline from SQLite.
- **Actor:** Active Owner
- **Preconditions:** Active owner and active business are selected.
- **Main Workflow:**
  1. Owner navigates to Dashboard.
  2. System queries SQLite for the active business: today's attendance counts (Present, Absent, Half-day, Leave, Holiday, Unmarked), today's & current month's income and expense totals, current physical cash balance, UPI/Bank/Card period totals, and total outstanding employee salary advances.
  3. System renders cards with clear active business name and owner indicator.
- **Alternative Workflow:** For a newly created business with zero data, displays zeroed metrics and onboarding quick-start prompts.
- **Validation Rules:** All figures strictly scoped to `active_business_id`; Cash Balance labeled distinctly from Operating Surplus / Net Profit.
- **Expected Result:** Accurate offline snapshot of the active business's state.
- **Error Scenarios:** Query failure displays safe error banner without crashing app.
- **Acceptance Criteria:** Adding an income, expense, attendance, or advance record updates Dashboard totals immediately upon return/refresh offline.
- **Priority:** P1

### `FR-DASH-002` — Dashboard Quick Actions & Recent Activity
- **Feature Name:** Quick Entry Shortcuts & Recent Activity Feed
- **Description:** Provides one-tap navigation to frequent daily tasks and displays recent transactions/events for the active business.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner views Dashboard quick actions (Mark Attendance, Add Income, Add Expense, Issue Advance, Run Payroll).
  2. Owner taps a quick action or inspects the recent transactions list.
- **Alternative Workflow:** None.
- **Validation Rules:** Recent activity items belong solely to `active_business_id`.
- **Expected Result:** Faster daily workflow execution with clear active-business context.
- **Error Scenarios:** None beyond standard navigation/query handling.
- **Acceptance Criteria:** Quick actions navigate to the active business's corresponding entry screen and recent activity updates after save.
- **Priority:** P1

---

## 4. Employee Management

### `FR-EMPLOYEE-001` — Register Employee
- **Feature Name:** Create Employee Record
- **Description:** Registers a new employee within the active business, capturing identification, joining date, status, and initial salary link.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner selects **Add Employee**.
  2. Owner enters full name, optional/auto-generated business-scoped employee code/ID, phone/contact, role/designation, joining date, and initial salary configuration (`FR-SALARY-001`).
  3. System validates fields and stores the employee with `status = Active` and `business_id = active_business_id`.
- **Alternative Workflow:** Owner saves employee profile first and configures salary details immediately in the next step before payroll eligibility.
- **Validation Rules:** Full name required; joining date valid calendar date; employee code unique within `active_business_id` if provided.
- **Expected Result:** Employee is created in the active business and eligible for attendance, advances, and payroll.
- **Error Scenarios:** Duplicate employee code in the same business rejected; missing required fields flagged.
- **Acceptance Criteria:** Registered employee appears in active employee list and attendance sheet for the active business only.
- **Priority:** P0

### `FR-EMPLOYEE-002` — Edit Employee Details
- **Feature Name:** Update Employee Profile Metadata
- **Description:** Updates non-retroactive employee profile fields (name, phone, role, notes, joining date correction if no conflicting prior payroll).
- **Actor:** Active Owner
- **Preconditions:** Employee exists in `active_business_id`.
- **Main Workflow:**
  1. Owner selects employee and taps **Edit**.
  2. Owner modifies details and saves.
  3. System validates and persists changes.
- **Alternative Workflow:** Salary changes are routed through `FR-SALARY-002` to preserve effective-dated history.
- **Validation Rules:** Employee code remains unique within business; employee `business_id` cannot be reassigned across businesses.
- **Expected Result:** Employee profile updates without corrupting historical payroll snapshots or attendance logs.
- **Error Scenarios:** Code collision rejected.
- **Acceptance Criteria:** Edited employee name/role reflects on profile while finalized historical payroll records retain their stored snapshot.
- **Priority:** P0

### `FR-EMPLOYEE-003` — Deactivate / Reactivate Employee
- **Feature Name:** Employee Status Lifecycle Management
- **Description:** Marks an employee as `Inactive` (e.g., left/resigned) while preserving all historical attendance, advances, and payroll records, and allows reactivation if rehired.
- **Actor:** Active Owner
- **Preconditions:** Employee exists in `active_business_id`.
- **Main Workflow:**
  1. Owner chooses **Deactivate Employee** and optionally records exit date/reason.
  2. System checks for pending unrecovered salary advances and warns owner (without blocking deactivation if owner confirms).
  3. System sets `status = Inactive`.
- **Alternative Workflow:** Owner reactivates an `Inactive` employee back to `Active` for new attendance and payroll cycles.
- **Validation Rules:** Inactive employees are excluded from future daily attendance default lists, while remaining accessible in historical filters and advance settlement.
- **Expected Result:** Historical records remain intact and auditable; future payroll/attendance excludes inactive staff unless within active dates.
- **Error Scenarios:** Hard deletion of an employee with attendance, advance, or payroll history is prohibited to preserve financial audit integrity.
- **Acceptance Criteria:** Deactivated employee disappears from active daily attendance roster while all past payrolls, advances, and attendance reports remain intact.
- **Priority:** P0

### `FR-EMPLOYEE-004` — View Employee Profile & Historical Records
- **Feature Name:** Employee 360° Profile & History View
- **Description:** Displays employee details, active salary configuration, salary change history, attendance summary, advance ledger, and payroll history.
- **Actor:** Active Owner
- **Preconditions:** Employee belongs to `active_business_id`.
- **Main Workflow:**
  1. Owner selects an employee from the directory (active or inactive filter).
  2. System loads employee metadata plus scoped history tabs (Attendance, Salary History, Advances, Payrolls).
- **Alternative Workflow:** Owner searches/filters employees by name, code, or status.
- **Validation Rules:** Strictly scoped to `active_business_id`.
- **Expected Result:** Unified, offline historical audit trail per employee.
- **Error Scenarios:** Empty states displayed cleanly when employee has no prior records.
- **Acceptance Criteria:** Viewing an inactive employee still displays complete past attendance, advances, and finalized salary slips.
- **Priority:** P1

---

## 5. Attendance Management

### `FR-ATTENDANCE-001` — Record Daily Attendance
- **Feature Name:** Individual Daily Attendance Entry
- **Description:** Records an employee's attendance status for a specific date (`Present`, `Absent`, `Half-day`, `Leave`, `Holiday`) with optional overtime minutes/hours and notes; `Holiday` defaults to paid and `Leave` requires explicit Paid vs. Unpaid classification (per approved `OD-012` Option A).
- **Actor:** Active Owner
- **Preconditions:** Employee belongs to `active_business_id` and was active on the target date (date ≥ joining date, unless overridden with confirmation).
- **Main Workflow:**
  1. Owner selects target date and employee.
  2. Owner picks one of the 5 supported statuses (`Present`, `Absent`, `Half-day`, `Leave`, `Holiday`) and optional overtime/notes.
  3. System checks that no attendance record already exists for `(business_id, employee_id, attendance_date)` and saves the record.
- **Alternative Workflow:** If a record already exists for that employee and date, system routes the action to Attendance Correction (`FR-ATTENDANCE-003`) instead of inserting a duplicate.
- **Validation Rules:** Status must be one of the 5 valid enum values; duplicate `(employee_id, attendance_date)` strictly prohibited; overtime hours ≥ 0.
- **Expected Result:** Single attendance record stored offline for the employee and date.
- **Error Scenarios:** Duplicate insert attempt blocked; negative overtime rejected; marking before joining date warns or blocks.
- **Acceptance Criteria:** Attempting to record a second attendance entry for the same employee and date cannot create a duplicate row.
- **Priority:** P0

### `FR-ATTENDANCE-002` — Bulk Daily Attendance Marking
- **Feature Name:** Bulk Attendance Entry for a Date
- **Description:** Enables marking attendance across all active employees of the active business for a selected date in a single batch workflow.
- **Actor:** Active Owner
- **Preconditions:** Active business has one or more active employees.
- **Main Workflow:**
  1. Owner opens **Bulk Attendance** for a selected date (default: today).
  2. System lists active employees with any existing statuses pre-loaded.
  3. Owner sets statuses (e.g., "Mark all Present" then adjust exceptions like Absent/Half-day/Leave/Holiday) and taps **Save**.
  4. System upserts records inside a single SQLite transaction, enforcing duplicate prevention and payroll-lock rules (`OD-002`).
- **Alternative Workflow:** Owner marks only a subset of employees and leaves others unmarked for later entry.
- **Validation Rules:** Single atomic transaction; respects unique `(employee_id, attendance_date)` constraint and finalized-payroll lock (`OD-002`).
- **Expected Result:** All submitted attendance statuses save together atomically.
- **Error Scenarios:** If any record violates lock rules (`OD-002`), transaction aborts or skips locked rows with clear notice.
- **Acceptance Criteria:** Marking 20 employees in bulk persists all 20 records in one operation with zero duplicates.
- **Priority:** P0

### `FR-ATTENDANCE-003` — Correct / Update Attendance
- **Feature Name:** Attendance Correction & Audit Trail
- **Description:** Allows correcting an existing attendance entry's status, paid/unpaid flag, or overtime; preserves finalized payroll immutability and handles post-finalization corrections through controlled audit history and payroll adjustments (per approved `OD-002` Option C).
- **Actor:** Active Owner
- **Preconditions:** Attendance record exists for `(employee_id, date)` in `active_business_id`.
- **Main Workflow:**
  1. Owner selects an existing attendance entry and updates status, paid/unpaid flag, or overtime/notes.
  2. System records the prior and new values, reason, and timestamp in `attendance_correction_history`.
  3. If a finalized payroll covers that employee and date, the finalized payroll snapshot remains **100% immutable** (`DR-002`), and system generates a controlled `payroll_adjustments` entry for the pay difference to be applied in the next open payroll cycle.
- **Alternative Workflow:** If no finalized payroll covers the date, attendance updates directly (still preserving correction history) and feeds the upcoming payroll calculation.
- **Validation Rules:** Valid status enum; non-negative overtime; finalized payroll records are never silently rewritten (`OD-002` Option C).
- **Expected Result:** Accurate attendance correction with full audit trail and controlled financial reconciliation.
- **Error Scenarios:** Missing adjustment reason/invalid status rejected cleanly.
- **Acceptance Criteria:** Pre-payroll correction updates monthly summary immediately; post-payroll correction leaves finalized payroll unchanged and creates a controlled adjustment entry for the next cycle.
- **Priority:** P0

### `FR-ATTENDANCE-004` — View Attendance History & Monthly Summary
- **Feature Name:** Attendance Calendar, History & Monthly Totals
- **Description:** Displays daily attendance history and aggregated monthly counts (`Present`, `Absent`, `Half-day`, `Leave`, `Holiday`, `Overtime`) per employee and per business.
- **Actor:** Active Owner
- **Preconditions:** Active business exists.
- **Main Workflow:**
  1. Owner selects month/year or date range and optional employee filter.
  2. System aggregates counts from SQLite for `active_business_id`.
- **Alternative Workflow:** Owner drills down from monthly summary into individual daily entries.
- **Validation Rules:** Aggregates strictly for `active_business_id`; unmarked days shown clearly as unmarked (never silently counted as Present or Absent).
- **Expected Result:** Accurate monthly attendance breakdown feeding payroll preview and reports.
- **Error Scenarios:** None beyond empty-state display.
- **Acceptance Criteria:** Monthly summary counts match exact sum of daily records for that employee and month.
- **Priority:** P0

---

## 6. Salary Configuration

### `FR-SALARY-001` — Configure Employee Salary Structure
- **Feature Name:** Initial Salary Structure Setup
- **Description:** Assigns a salary structure (`Monthly`, `Daily`, `Hourly`, or `Fixed`) and compensation components (basic salary, allowances, overtime rate/eligibility, standard deductions) to an employee.
- **Actor:** Active Owner
- **Preconditions:** Employee exists in `active_business_id`.
- **Main Workflow:**
  1. Owner opens Salary Configuration for an employee.
  2. Owner selects salary type (`Monthly`, `Daily`, `Hourly`, `Fixed`).
  3. Owner enters base amount/rate, optional allowances (named items or total), optional overtime rate/eligibility (`OD-011`), optional recurring deductions, and effective-from date.
  4. System validates and saves the configuration record.
- **Alternative Workflow:** None.
- **Validation Rules:** Base rate ≥ 0; allowances ≥ 0; deductions ≥ 0; salary type must be one of the 4 supported types; effective date valid.
- **Expected Result:** Employee has an active salary configuration usable for payroll calculations.
- **Error Scenarios:** Negative monetary values rejected; missing base amount rejected.
- **Acceptance Criteria:** Employee can be configured under any of the 4 salary types (`Monthly`, `Daily`, `Hourly`, `Fixed`) offline.
- **Priority:** P0

### `FR-SALARY-002` — Update Salary Configuration & Preserve Effective History
- **Feature Name:** Versioned Salary Revisions
- **Description:** Allows updating an employee's salary structure or rates by creating a new effective-dated configuration version without overwriting historical configurations or altering finalized payrolls.
- **Actor:** Active Owner
- **Preconditions:** Employee has an existing salary configuration.
- **Main Workflow:**
  1. Owner initiates **Update Salary** on an employee.
  2. Owner enters revised salary type/rates/allowances/deductions and effective date.
  3. System closes/retains prior configuration record and saves a new versioned configuration record.
- **Alternative Workflow:** Owner views chronological salary revision history.
- **Validation Rules:** Historical salary configurations remain readable; finalized payroll snapshots never recompute when salary configuration changes.
- **Expected Result:** New salary applies only to future/unfinalized payroll periods from its effective date forward.
- **Error Scenarios:** Attempting to backdate an effective change into an already finalized payroll period warns or blocks.
- **Acceptance Criteria:** After revising an employee's salary from 15,000 to 18,000, all previously finalized payroll records still display 15,000 and original net pay.
- **Priority:** P0

---

## 7. Salary Advance

### `FR-ADVANCE-001` — Issue Salary Advance
- **Feature Name:** Record Employee Salary Advance
- **Description:** Records a monetary advance given to an employee in the active business, updating their outstanding advance balance and cash/payment channel records.
- **Actor:** Active Owner
- **Preconditions:** Employee is active in `active_business_id`.
- **Main Workflow:**
  1. Owner selects **Issue Advance** for an employee.
  2. Owner enters advance amount, issue date, payment method (`Cash`, `UPI`, `Bank`, `Card`), and optional notes.
  3. System checks `OD-004` (multiple concurrent advances policy).
  4. System creates advance record with `outstanding_balance = advance_amount` and records the corresponding payment outflow in Cash Management.
- **Alternative Workflow:** If `OD-004` restricts multiple open advances, system warns or blocks when an open advance already exists.
- **Validation Rules:** Advance amount > 0; valid payment method; employee belongs to `active_business_id`.
- **Expected Result:** Advance is recorded, outstanding balance increases by exact advance amount, and cash/payment channel outflow is reflected.
- **Error Scenarios:** Zero/negative advance amount rejected; inactive employee blocked or warned.
- **Acceptance Criteria:** Issuing a cash advance of 2,000 increases employee's outstanding advance by 2,000 and reduces cash balance by 2,000.
- **Priority:** P0

### `FR-ADVANCE-002` — Record Partial or Full Advance Repayment
- **Feature Name:** Manual Advance Repayment Entry
- **Description:** Records a direct partial or full repayment from an employee outside payroll, updating outstanding balance and repayment history.
- **Actor:** Active Owner
- **Preconditions:** Employee has an open advance with `outstanding_balance > 0`.
- **Main Workflow:**
  1. Owner selects **Record Repayment** on an employee's advance.
  2. Owner enters repayment amount, date, payment method (`Cash`, `UPI`, `Bank`, `Card`), and notes.
  3. System validates `0 < repayment_amount <= outstanding_balance`.
  4. Inside an atomic SQLite transaction, system inserts repayment ledger entry, decrements `outstanding_balance`, updates status to `Settled` if balance reaches 0, and records cash/payment inflow.
- **Alternative Workflow:** Partial repayment leaves remaining `outstanding_balance > 0` for future repayments or payroll deduction.
- **Validation Rules:** Repayment cannot exceed current `outstanding_balance`; amount > 0.
- **Expected Result:** Exact remaining balance and complete repayment history entry stored.
- **Error Scenarios:** Overpayment exceeding outstanding balance rejected with current balance displayed.
- **Acceptance Criteria:** On a 5,000 advance, recording a 2,000 manual repayment updates outstanding balance to 3,000 and logs repayment history.
- **Priority:** P0

### `FR-ADVANCE-003` — Apply Advance Deduction in Payroll Without Duplication
- **Feature Name:** Payroll-Linked Advance Recovery
- **Description:** Allows deducting part or all of an employee's outstanding advance balance during payroll generation/finalization while strictly preventing duplicate deductions.
- **Actor:** Active Owner (during Payroll `FR-PAYROLL-001` / `FR-PAYROLL-002`)
- **Preconditions:** Employee has `outstanding_balance > 0` and an unfinalized payroll draft exists.
- **Main Workflow:**
  1. During payroll calculation, system displays current `outstanding_balance`.
  2. Owner specifies or confirms the deduction amount (`0 <= deduction <= min(outstanding_balance, gross_after_other_deductions)`).
  3. Upon payroll finalization (`FR-PAYROLL-002`), inside one atomic SQLite transaction, system creates a repayment ledger entry linked uniquely to `(payroll_id, advance_id)` and reduces `outstanding_balance`.
- **Alternative Workflow:** Owner defers deduction (`deduction = 0`) to a subsequent payroll cycle.
- **Validation Rules:** Duplicate deduction link for the same finalized `payroll_id` and `advance_id` prevented at domain and DB levels; total repayments never exceed `advance_amount`.
- **Expected Result:** Advance deduction reduces net payable salary and reduces outstanding advance balance in lockstep.
- **Error Scenarios:** Retry or re-submission of payroll finalization cannot deduct the same advance twice; deduction > outstanding balance rejected.
- **Acceptance Criteria:** Finalizing payroll with a 1,500 advance deduction creates exactly one linked repayment entry and reduces outstanding balance by exactly 1,500; re-opening payroll never deducts again.
- **Priority:** P0

### `FR-ADVANCE-004` — View Advance Balance & Repayment Ledger
- **Feature Name:** Advance History & Ledger View
- **Description:** Displays all advances (open and settled), current outstanding balances, and chronological repayments (both manual and payroll-deducted) per employee and per business.
- **Actor:** Active Owner
- **Preconditions:** Active business selected.
- **Main Workflow:**
  1. Owner opens Salary Advances module or employee advance tab.
  2. System lists employees with total outstanding balance and detailed advance/repayment events.
- **Alternative Workflow:** Filter by Open vs Settled advances.
- **Validation Rules:** `outstanding_balance == advance_amount - sum(repayments)` invariant holds for every advance.
- **Expected Result:** Transparent audit trail of every rupee/unit issued and recovered.
- **Error Scenarios:** None beyond empty state.
- **Acceptance Criteria:** Sum of repayments plus remaining balance equals original advance amount for every record.
- **Priority:** P0

---

## 8. Payroll

### `FR-PAYROLL-001` — Generate / Preview Period Payroll Calculation
- **Feature Name:** Payroll Calculation & Preview
- **Description:** Calculates period gross pay, deductions, advance recovery, and net payable salary for one or all active employees in the active business based on attendance, salary configuration, overtime, and advances.
- **Actor:** Active Owner
- **Preconditions:** Active business has employees with salary configurations; pay period (start/end date or month) is selected.
- **Main Workflow:**
  1. Owner selects pay period and initiates payroll generation/preview (manual trigger per approved `OD-006` Option A).
  2. For each employee, system reads attendance summary for the period, active salary configuration as of period, overtime logged, pending `payroll_adjustments` (`OD-002`), and open advance balance.
  3. System computes:
     - **Basic Earnings** (`Monthly` prorated by actual calendar days in the month per `OD-003` Hybrid; `Fixed` unprorated by default unless explicitly configured or manually adjusted per `OD-003` Hybrid; `Daily` and `Hourly` per unit worked; half-day ratio per `OD-011` Option C; paid `Holiday`/Paid `Leave` vs Unpaid `Leave` per `OD-012` Option A)
     - **Allowances**
     - **Overtime Pay** (configurable method per `OD-011` Option C)
     - **Gross Salary** = `Basic Earnings + Allowances + Overtime Pay`
     - **Standard / Manual Deductions** + **Unpaid Absence Deductions** + **Controlled Payroll Adjustments** (`OD-002`)
     - **Advance Deduction** (allocated across one or more open advances per `OD-004` & `FR-ADVANCE-003`)
     - **Net Payable Salary** = `Gross Salary − Total Deductions ± Adjustments − Advance Deduction`
  4. System displays editable draft breakdown before finalization.
- **Alternative Workflow:** Owner adjusts manual bonus/allowance/deduction or advance deduction amount on draft before finalizing.
- **Validation Rules:** Prevents duplicate payroll finalization for the same employee and overlapping/identical pay period; `Net Payable >= 0` (or warns if deductions exceed gross).
- **Expected Result:** Transparent draft payroll breakdown ready for review.
- **Error Scenarios:** Employee missing salary configuration is flagged with prompt to configure salary first; unmarked attendance days are highlighted for review.
- **Acceptance Criteria:** Draft payroll clearly shows attendance breakdown, basic pay, allowances, overtime, unpaid absence impact, advance deduction, and net payable before finalization.
- **Priority:** P0

### `FR-PAYROLL-002` — Finalize Payroll as Immutable Snapshot
- **Feature Name:** Immutable Payroll Finalization
- **Description:** Locks a calculated payroll record as finalized, persisting a complete snapshot of salary structure, attendance counts, earnings, deductions, and advance recovery so later changes never alter historical payroll numbers.
- **Actor:** Active Owner
- **Preconditions:** Draft payroll is reviewed and valid; no finalized payroll exists for the same employee and period.
- **Main Workflow:**
  1. Owner clicks **Finalize Payroll** and confirms.
  2. Inside a single SQLite transaction, system persists the finalized payroll snapshot (storing frozen salary config snapshot, attendance counts snapshot, line items, and totals), applies any linked advance deduction (`FR-ADVANCE-003`), and sets status to `Finalized (Unpaid)` or transitions to payment.
- **Alternative Workflow:** Batch finalization for selected employees in the period.
- **Validation Rules:** Once finalized, calculated salary components cannot be silently recalculated by later salary configuration edits (`FR-SALARY-002`).
- **Expected Result:** Audit-safe, immutable historical payroll record.
- **Error Scenarios:** Failure mid-transaction rolls back both payroll finalization and advance deduction cleanly.
- **Acceptance Criteria:** Editing an employee's salary after finalizing January payroll leaves January payroll's basic, gross, deductions, and net payable 100% unchanged.
- **Priority:** P0

### `FR-PAYROLL-003` — Record Salary Payment & Expense/Cash Integration
- **Feature Name:** Salary Payout Recording
- **Description:** Records actual disbursement (full or installment per approved `OD-005` Option A) of finalized payroll to the employee, updating payroll payment status and logging the corresponding salary payment in Expense and Cash Management without double-counting.
- **Actor:** Active Owner
- **Preconditions:** Finalized payroll record exists with remaining payable amount > 0.
- **Main Workflow:**
  1. Owner selects **Pay Salary** on a finalized payroll.
  2. Owner enters payment date, payment method (`Cash`, `UPI`, `Bank`, `Card`), payment amount (full or partial installment per `OD-005` Option A), and notes.
  3. Inside an atomic SQLite transaction, system records the salary payment transaction, updates payroll payment status (`PARTIALLY_PAID` or `FULLY_PAID`), and creates the linked `Salary Payment` expense/cash outflow record (`UNIQUE (salary_payment_id) WHERE status = 'ACTIVE'`).
- **Alternative Workflow:** Multiple installments accumulate against `paid_paise` until `paid_paise == net_payable_paise`.
- **Validation Rules:** Sum of salary payments for a payroll record cannot exceed `net_payable`; linked expense entry must prevent duplicate manual/auto double-entry of the same salary payout.
- **Expected Result:** Payroll status, Expense ledger, and Cash/Payment channel balances stay synchronized.
- **Error Scenarios:** Overpayment rejected; transaction error rolls back both payment and expense entry.
- **Acceptance Criteria:** Paying a finalized 12,000 salary via Bank marks payroll as Paid, records a 12,000 Salary Payment expense under Bank, and preserves Net Payable/Paid history.
- **Priority:** P0

### `FR-PAYROLL-004` — Generate & View Salary Slips and Payroll History
- **Feature Name:** Salary Slip & Historical Payroll Archive
- **Description:** Displays detailed salary slips from finalized payroll snapshots and provides searchable payroll history by employee or pay period.
- **Actor:** Active Owner
- **Preconditions:** One or more finalized payrolls exist in `active_business_id`.
- **Main Workflow:**
  1. Owner opens Payroll History or selects a finalized payroll record.
  2. System renders the salary slip from the frozen snapshot (business header, employee details/code, pay period, attendance summary, earnings breakdown, deductions, advance recovered, net payable, paid amount, payment method/dates).
- **Alternative Workflow:** Owner exports/shares salary slip summary (e.g., PDF/printable view if approved as P2).
- **Validation Rules:** Reads exclusively from frozen payroll snapshot values; strictly scoped to `active_business_id`.
- **Expected Result:** Verifiable salary slip matching exact finalized figures regardless of subsequent employee/salary edits.
- **Error Scenarios:** Missing optional export capability degrades gracefully to in-app view.
- **Acceptance Criteria:** Viewing a 6-month-old salary slip shows the exact salary rate and attendance counts that were active at finalization time.
- **Priority:** P0

---

## 9. Income Management

### `FR-INCOME-001` — Record Income Transaction
- **Feature Name:** Create Business Income Entry
- **Description:** Records incoming revenue for the active business (e.g., Daily sales, Service income, Other income) with category, payment method, date, description, and optional attachment.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner selects **Add Income**.
  2. Owner enters amount, category (`Daily sales`, `Service income`, `Other income`, or custom category), payment method (`Cash`, `UPI`, `Bank`, `Card`), transaction date, optional reference/notes, and optional receipt attachment.
  3. System validates inputs and stores the record in SQLite under `active_business_id`, updating Cash Management channel totals.
- **Alternative Workflow:** None.
- **Validation Rules:** Amount > 0; valid transaction date; valid category and payment method belonging to active business.
- **Expected Result:** Income entry persisted offline and immediately reflected in Dashboard, Cash Management, and Income Reports.
- **Error Scenarios:** Zero/negative amount or missing category rejected; attachment copy failure warns without losing ability to save transaction without attachment.
- **Acceptance Criteria:** Adding a 4,500 UPI Daily Sales income updates total income and UPI inflows by 4,500 offline.
- **Priority:** P0

### `FR-INCOME-002` — Edit / Delete Income Transaction
- **Feature Name:** Modify or Remove Income Record
- **Description:** Allows editing or deleting an income record in open periods, while enforcing controlled month-closing locks (`OD-007` Option B) where closed periods require explicit unlock or auditable reversal/replacement entries. Viewing or exporting reports never closes a month automatically.
- **Actor:** Active Owner
- **Preconditions:** Income record exists in `active_business_id`.
- **Main Workflow:**
  1. Owner selects an income entry and chooses **Edit** or **Delete**.
  2. System checks whether `transaction_date` falls in a `CLOSED` month (`closed_periods` per `OD-007`).
  3. If period is open, owner updates fields or confirms soft-deletion/reversal; SQLite updates atomically and recalculates Cash/Report aggregates.
- **Alternative Workflow:** If the month is `CLOSED`, direct in-place edit/deletion is blocked and system offers the controlled reversal/adjustment or logged period-reopen workflow.
- **Validation Rules:** Same field validations as `FR-INCOME-001`; delete requires explicit confirmation.
- **Expected Result:** Accurate updated ledger and cash totals with no orphaned attachment files.
- **Error Scenarios:** Locked record modification blocked with explanatory notice.
- **Acceptance Criteria:** Editing a Cash income from 1,000 to 1,200 increases Cash Balance by 200 immediately.
- **Priority:** P0

### `FR-INCOME-003` — Manage Income Categories & Attachments
- **Feature Name:** Income Category & Receipt Attachment Management
- **Description:** Provides default income categories (`Daily sales`, `Service income`, `Other income`), supports custom categories per business, and manages local receipt attachments.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner views/adds/renames custom income categories scoped to `active_business_id`.
  2. When viewing or editing an income entry, owner attaches, previews, or removes an image/document stored in app-private storage.
- **Alternative Workflow:** Default system categories remain available even without customization.
- **Validation Rules:** Category name non-empty and unique per business; cannot delete a category referenced by existing transactions without archiving/reassigning.
- **Expected Result:** Organized business-specific income categorization and self-contained attachment storage ready for backups.
- **Error Scenarios:** Unsupported/unreadable file type rejected safely.
- **Acceptance Criteria:** Custom category created in Business A does not appear in Business B; attached file persists offline and is included in backup manifest.
- **Priority:** P1

---

## 10. Expense Management

### `FR-EXPENSE-001` — Record Expense Transaction
- **Feature Name:** Create Business Expense Entry
- **Description:** Records business expenditures (e.g., Rent, Electricity, Water, Internet, Transport, Maintenance, Purchases, Salary payments) with category, payment method, date, notes, and optional receipt attachment.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner selects **Add Expense**.
  2. Owner enters amount, category, payment method (`Cash`, `UPI`, `Bank`, `Card`), transaction date, optional vendor/notes, and optional receipt attachment.
  3. System validates and persists the expense under `active_business_id`, updating Cash Management outflows.
- **Alternative Workflow:** Salary payment expenses created via Payroll (`FR-PAYROLL-003`) are tagged as payroll-linked to prevent manual duplication.
- **Validation Rules:** Amount > 0; valid date, category, and payment method.
- **Expected Result:** Expense entry persisted offline and reflected in Dashboard, Cash Management, and Expense Reports.
- **Error Scenarios:** Invalid/negative amount rejected; missing category blocked.
- **Acceptance Criteria:** Recording a 1,200 Cash Electricity expense reduces physical Cash Balance by 1,200 and increases Electricity category expense by 1,200.
- **Priority:** P0

### `FR-EXPENSE-002` — Edit / Delete Expense Transaction
- **Feature Name:** Modify or Remove Expense Record
- **Description:** Allows editing or deleting an expense transaction in open periods, protecting payroll-linked entries and enforcing explicit month-close rules (`OD-007` Option B) where viewing/exporting reports never closes a month automatically.
- **Actor:** Active Owner
- **Preconditions:** Expense record exists in `active_business_id`.
- **Main Workflow:**
  1. Owner selects an expense entry and taps **Edit** or **Delete**.
  2. System checks whether the entry is system-linked to a finalized Payroll payout (`FR-PAYROLL-003`) and checks `closed_periods` (`OD-007` Option B).
  3. If open and non-payroll-linked, owner updates fields or confirms deletion/reversal; SQLite updates atomically.
- **Alternative Workflow:** Payroll-linked salary payment expenses cannot be edited/deleted directly from Expense Management; closed-month entries require controlled reversal or logged period reopen.
- **Validation Rules:** Payroll-link integrity preserved; `OD-007` enforced; deletion requires confirmation.
- **Expected Result:** Expense ledger, Cash Management, and Payroll stay 100% consistent.
- **Error Scenarios:** Attempting to delete a payroll-linked expense directly is blocked with reference to the linked payroll record.
- **Acceptance Criteria:** Deleting a non-locked 500 Cash expense restores Cash Balance by 500 and deletes orphaned attachment safely.
- **Priority:** P0

### `FR-EXPENSE-003` — Manage Expense Categories & Attachments
- **Feature Name:** Expense Category & Receipt Attachment Management
- **Description:** Pre-populates standard operational categories (`Rent`, `Electricity`, `Water`, `Internet`, `Transport`, `Maintenance`, `Purchases`, `Salary payments`, `Other`), allows business-specific custom categories, and stores receipt attachments locally.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner manages custom expense categories scoped to `active_business_id`.
  2. Owner attaches/previews/removes receipt files on expense entries.
- **Alternative Workflow:** None.
- **Validation Rules:** Unique category name per business; categories in use cannot be hard-deleted while referenced.
- **Expected Result:** Clean expense categorization and portable attachments included in Google Drive backups.
- **Error Scenarios:** File size/type validation failures handled gracefully.
- **Acceptance Criteria:** Predefined categories are available immediately on new business creation; custom categories remain isolated per business.
- **Priority:** P1

---

## 11. Cash Management

### `FR-CASH-001` — Track Cash & Non-Cash Payment Channels
- **Feature Name:** Payment Channel Ledger (Cash, UPI, Bank, Card)
- **Description:** Aggregates and displays inflows, outflows, and net movement separately across `Cash`, `UPI`, `Bank`, and `Card` channels for the active business.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Whenever an income, expense, salary payout, advance issuance, or manual advance repayment is saved with a payment method (`Cash`, `UPI`, `Bank`, `Card`), Cash Management reflects it under that channel.
  2. Owner opens Cash Management and filters by date/period to inspect Cash Received, Cash Paid, Cash Balance, UPI Totals, Bank Totals, and Card Totals.
  3. Opening cash / manual cash adjustments (e.g., cash put into drawer / owner withdrawal) are handled per `OD-014`.
- **Alternative Workflow:** None.
- **Validation Rules:** Payment method must be one of `Cash`, `UPI`, `Bank`, `Card`; Cash Balance counts physical `Cash`-method flows only (plus approved opening/adjustment cash per `OD-014`).
- **Expected Result:** Clear separation of physical drawer cash from digital/bank channels.
- **Error Scenarios:** Unclassified payment method prohibited.
- **Acceptance Criteria:** Recording a 3,000 UPI sale increases UPI Receipts by 3,000 and leaves Physical Cash Balance unchanged.
- **Priority:** P0

### `FR-CASH-002` — Daily Cash Summary & Financial Metric Separation
- **Feature Name:** Daily Cash Summary with Distinct Cash Balance, Operating Surplus & Net Profit
- **Description:** Generates the Daily Cash Summary and explicitly separates **Cash Balance**, **Operating Surplus**, **Cash-Basis Net Profit**, and **Payable Salaries** (per approved `FIN-REC-001` Option A and `OD-014` Option A) so owners never treat them as interchangeable.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner opens **Daily Cash Summary** for a selected date (default: today) or date range.
  2. System computes and displays four clearly labeled, distinct metrics:
     - **Cash Balance:** Physical cash on hand (`Opening Cash + Cash Adjustments + Cash Received − Cash Paid`, including cash advances/repayments).
     - **Operating Surplus:** `Total Active Income (all payment methods) − Total Paid Operating & Salary Expenses (all payment methods)`, excluding opening cash, non-P&L cash adjustments, and employee advances/repayments.
     - **Cash-Basis Net Profit (Management Metric):** `Total Active Income − Non-Salary Operating Expenses − Paid Salary Expenses` (explicitly labeled as a cash-basis management metric, not accrual accounting or tax statement).
     - **Payable Salaries:** Unpaid finalized payroll liability (`SUM(net_payable_paise − paid_paise)` across `FINALIZED` and `PARTIALLY_PAID` payrolls).
  3. System also displays daily Cash Received, Cash Paid, and UPI / Bank / Card breakdowns.
- **Alternative Workflow:** Owner expands explanatory info tooltips clarifying why Cash Balance differs from Operating Surplus and Net Profit (e.g., UPI/Bank revenue increases Operating Surplus/Net Profit without increasing Cash Balance; issuing a Cash Salary Advance lowers Cash Balance without immediately counting as Net Profit loss until earned/deducted in payroll).
- **Validation Rules:** Labels and formulas must never conflate physical Cash Balance with Operating Surplus or Net Profit; advance issuance is tracked as an employee receivable rather than double-counted as an operating expense alongside payroll.
- **Expected Result:** Accurate, financially sound daily cash and profitability visibility.
- **Error Scenarios:** None beyond zero-activity empty state.
- **Acceptance Criteria:** Test case with mixed Cash/UPI sales, a Cash Salary Advance, and Bank Payroll payout displays distinct, mathematically exact values for Cash Balance, Operating Surplus, and Net Profit.
- **Priority:** P0

---

## 12. Reports

### `FR-REPORT-001` — Generate Business Income & Expense Reports
- **Feature Name:** Daily & Monthly Income and Expense Reports
- **Description:** Generates filterable Daily Income, Monthly Income, Daily Expense, and Monthly Expense reports for the active business with category and payment-method breakdowns.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner opens **Reports** and selects Daily/Monthly Income or Daily/Monthly Expense report.
  2. Owner picks date or month/year (and optional category/payment method filter).
  3. System queries SQLite offline and displays totals, category breakdown, payment-method breakdown, and underlying transactions.
- **Alternative Workflow:** Export/share summary (P2 if approved).
- **Validation Rules:** Strictly scoped to `active_business_id`; totals reconcile exactly with transaction records.
- **Expected Result:** Accurate daily and monthly revenue and cost reporting offline.
- **Error Scenarios:** Invalid date range (`end < start`) rejected.
- **Acceptance Criteria:** Monthly Expense Report totals equal the exact sum of all expenses in `active_business_id` for that month.
- **Priority:** P1

### `FR-REPORT-002` — Generate Employee, Attendance, Salary & Advance Reports
- **Feature Name:** Workforce & Payroll Reports
- **Description:** Generates Employee Report (directory/status), Attendance Report (monthly/period counts per status & overtime), Salary Report (payroll totals, paid/unpaid, deductions), and Advance Report (issued, recovered, outstanding balances) for the active business.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner selects Employee, Attendance, Salary, or Advance report and sets period/status filters.
  2. System aggregates directly from SQLite (using immutable finalized payroll snapshots for Salary Report).
- **Alternative Workflow:** Filter to specific employee or active/inactive staff.
- **Validation Rules:** Strictly scoped to `active_business_id`; Salary Report reflects finalized snapshots rather than current edited salary rates.
- **Expected Result:** Comprehensive workforce audit and management reports offline.
- **Error Scenarios:** None beyond empty state.
- **Acceptance Criteria:** Salary Report matches finalized payroll snapshots even after an employee's salary is updated later.
- **Priority:** P1

### `FR-REPORT-003` — Generate Cash Flow Report
- **Feature Name:** Period Cash Flow & Payment Channel Report
- **Description:** Generates a Cash Flow Report showing opening cash, period inflows and outflows across Cash, UPI, Bank, and Card, closing Cash Balance, Operating Surplus, and Net Profit for the active business.
- **Actor:** Active Owner
- **Preconditions:** Active business is selected.
- **Main Workflow:**
  1. Owner selects **Cash Flow Report** and chooses a date range/month.
  2. System computes inflows, outflows, closing cash balance, digital channel net totals, Operating Surplus, and Net Profit.
- **Alternative Workflow:** Drill down by day or payment channel.
- **Validation Rules:** Strictly scoped to `active_business_id`; preserves distinct Cash Balance, Operating Surplus, and Net Profit definitions (`FR-CASH-002`).
- **Expected Result:** Clear visibility into liquidity vs profitability over time.
- **Error Scenarios:** Invalid date range rejected.
- **Acceptance Criteria:** Closing cash balance on day $N$ equals opening cash balance on day $N+1$.
- **Priority:** P1

### `FR-REPORT-004` — Generate Owner-Level Consolidated Reports
- **Feature Name:** Multi-Business Consolidated Reporting (Same Owner Only)
- **Description:** Aggregates Income, Expenses, Payroll Totals, Outstanding Advances, and Cash Flow across all businesses (or a selected subset of businesses) belonging to the active owner, while strictly excluding any other owner's businesses.
- **Actor:** Active Owner
- **Preconditions:** Active owner has one or more businesses.
- **Main Workflow:**
  1. Owner navigates to **Consolidated Reports** and selects a date range/month and target businesses (all owned businesses by default).
  2. System queries SQLite filtering strictly by `owner_id = active_owner_id`, displays combined totals and per-business comparison rows.
- **Alternative Workflow:** If businesses use different currencies (`OD-010`), system **must** group totals separately per `currency_code` and must never combine unlike currencies.
- **Validation Rules:** Strict isolation `business.owner_id == active_owner_id`; never crosses owner boundary.
- **Expected Result:** Owner gets unified portfolio visibility across their businesses without compromising cross-owner privacy.
- **Error Scenarios:** Attempting to include a business not owned by `active_owner_id` is impossible/blocked.
- **Acceptance Criteria:** Consolidated total for Owner A equals the exact sum of Owner A's businesses and never includes any amount from Owner B's businesses.
- **Priority:** P1

---

## 13. Google Drive Backup

### `FR-BACKUP-001` — Connect & Disconnect Google Account for Drive Backup
- **Feature Name:** Google Drive OAuth Authorization (Backup Only)
- **Description:** Links a Google account via OAuth 2.0 strictly for storing and restoring RUVILO backup snapshots in Google Drive—never for authenticating RUVILO owner profiles.
- **Actor:** Owner / Device Backup Operator
- **Preconditions:** Internet connectivity is available during OAuth consent; device has browser/Google Play Services or iOS ASWebAuthenticationSession support.
- **Main Workflow:**
  1. User opens Backup Settings and taps **Connect Google Drive**.
  2. System launches Google OAuth flow requesting minimal Drive backup scope.
  3. Upon consent, system stores tokens in OS secure storage (`SEC-003`) and displays connected Google email/status.
  4. User may **Disconnect** at any time, clearing local OAuth tokens without deleting local business data.
- **Alternative Workflow:** User uses RUVILO completely offline without ever connecting a Google account.
- **Validation Rules:** OAuth tokens stored only in Android Keystore / iOS Keychain; never used as local owner identity.
- **Expected Result:** Authorized Google Drive backup target ready for manual/automatic snapshots.
- **Error Scenarios:** Offline OAuth attempt informs user internet is needed to connect; user cancellation or revoked permission handled cleanly.
- **Acceptance Criteria:** Connecting or disconnecting Google Drive does not alter local owner profiles or business records.
- **Priority:** P0

### `FR-BACKUP-002` — Create Manual Encrypted Snapshot Backup
- **Feature Name:** On-Demand Manual Backup to Google Drive
- **Description:** Creates an encrypted, integrity-verified snapshot of the entire local SQLite database (all owners and businesses on the device) plus local attachments and uploads it to Google Drive.
- **Actor:** Owner / Device Backup Operator
- **Preconditions:** Google account is connected (`FR-BACKUP-001`), backup recovery credential (`OD-013`) is configured, and internet is available.
- **Main Workflow:**
  1. User taps **Back Up Now**.
  2. System creates a consistent point-in-time SQLite snapshot (without corrupting live DB), gathers referenced attachment files, generates a manifest (app version, schema version, timestamp, record counts, SHA-256 checksums), encrypts the archive (`NFR-SECURITY-002`), and uploads it to Google Drive.
  3. System records backup metadata (`Success`, timestamp, size, version ID) in local Backup History.
- **Alternative Workflow:** User cancels upload in progress; temporary staging files are cleaned up and no partial remote backup is treated as valid.
- **Validation Rules:** SQLite remains primary DB; no partial/unencrypted snapshot uploaded; checksum generated before encryption/upload.
- **Expected Result:** Complete, self-contained encrypted snapshot stored on Google Drive, recoverable on a replacement device.
- **Error Scenarios:** Offline status, expired token, Drive quota full, or upload interruption logs `Failed` status with reason and preserves local DB 100%.
- **Acceptance Criteria:** Manual backup succeeds online, records a verifiable snapshot in Drive and Backup History, and fails cleanly offline without touching local data.
- **Priority:** P0

### `FR-BACKUP-003` — Schedule & Execute Best-Effort Automatic Backup
- **Feature Name:** Automatic Snapshot Backup Scheduling
- **Description:** Allows enabling periodic automatic backups (e.g., Daily/Weekly, optional Wi-Fi-only) executed on a best-effort basis via OS background task frameworks without assuming guaranteed execution timing by Android or iOS.
- **Actor:** Owner / Device Backup Operator (configuration); OS Scheduler (execution trigger)
- **Preconditions:** Google account connected and recovery credential configured.
- **Main Workflow:**
  1. User enables **Automatic Backup** and selects cadence (e.g., Daily, Weekly) and network preference (e.g., Wi-Fi only).
  2. System registers OS background job (WorkManager / BGTaskScheduler).
  3. When triggered by OS and preconditions hold (connected, network available, Wi-Fi constraint met, new changes since last backup), system runs the same snapshot/encrypt/upload pipeline as `FR-BACKUP-002`.
  4. If OS defers background execution, system surfaces accurate "Last Backup" timestamp and optionally offers a non-blocking foreground catch-up prompt when app opens online.
- **Alternative Workflow:** User disables automatic backup and relies solely on manual backups.
- **Validation Rules:** Never guarantees exact clock execution due to OS battery optimization; never uploads unencrypted snapshots; skips redundant upload if no local changes occurred since last successful backup (optional optimization).
- **Expected Result:** Hands-off periodic backups with honest, transparent status reporting.
- **Error Scenarios:** Background run fails due to network drop/revoked token -> logs failure in history and notifies user safely next time app opens.
- **Acceptance Criteria:** Automatic backup preference persists; missed/deferred background windows never corrupt local SQLite data or report false success.
- **Priority:** P1

### `FR-BACKUP-004` — View Backup History, Status & Handle Failures
- **Feature Name:** Backup Monitoring & Diagnostics
- **Description:** Displays last backup timestamp, current backup state (`Idle`, `In Progress`, `Succeeded`, `Failed`, `Not Configured`), historical backup log (manual vs automatic, size, failure reason), and retry action.
- **Actor:** Owner / Device Backup Operator
- **Preconditions:** Backup module opened.
- **Main Workflow:**
  1. User opens Backup & Restore screen.
  2. System displays last backup summary, current schedule status, and local/remote backup history entries.
  3. On failure entries, user views actionable guidance (e.g., "Reconnect Google account", "Check internet connection", "Free Google Drive space") and can tap **Retry**.
- **Alternative Workflow:** Offline inspection still shows local backup attempt history.
- **Validation Rules:** Failure reason sanitized (no raw OAuth tokens or secrets logged).
- **Expected Result:** Clear operational confidence and rapid troubleshooting.
- **Error Scenarios:** Remote listing failure offline falls back to locally cached history with offline indicator.
- **Acceptance Criteria:** Failed backup explicitly displays `Failed` status with human-readable cause and one-tap retry.
- **Priority:** P1

---

## 14. Restore

### `FR-RESTORE-001` — List & Inspect Google Drive Backup Versions
- **Feature Name:** Browse Available Backup Snapshots
- **Description:** Fetches and lists available RUVILO backup snapshots from the connected Google Drive account with timestamps, device/app metadata, and file sizes so the user can choose a version to restore (including on a brand-new replacement device).
- **Actor:** Owner / Device Backup Operator
- **Preconditions:** Google account connected (`FR-BACKUP-001`) and internet available.
- **Main Workflow:**
  1. User opens **Restore from Google Drive** (either from Settings or fresh-install onboarding on a replacement device).
  2. System queries Google Drive for RUVILO backup snapshots and lists versions sorted newest-first with backup timestamp, size, and version metadata.
- **Alternative Workflow:** No backups found -> system displays clear empty state.
- **Validation Rules:** Lists only valid RUVILO snapshot files; handles Drive API pagination/errors cleanly.
- **Expected Result:** User can inspect and select a specific backup version for recovery.
- **Error Scenarios:** Offline state or invalid Drive permission prompts clear error/reconnect flow.
- **Acceptance Criteria:** On a fresh replacement device signed into the same Google account, user sees backups created on the original device.
- **Priority:** P0

### `FR-RESTORE-002` — Verify Backup Integrity & Decrypt with Recovery Credentials
- **Feature Name:** Pre-Restore Decryption & Integrity Verification
- **Description:** Downloads the selected backup snapshot, prompts for the user's recovery passphrase/key (which must work on a replacement device without original-device hardware keys), decrypts the archive, verifies SHA-256 checksums, and checks schema compatibility before modifying local data.
- **Actor:** Owner / Device Backup Operator
- **Preconditions:** A backup version is selected (`FR-RESTORE-001`).
- **Main Workflow:**
  1. User selects a backup snapshot and enters recovery credential (`OD-013`).
  2. System downloads archive to temporary staging, decrypts it, validates manifest checksums against extracted SQLite DB and attachments, and verifies schema version compatibility.
- **Alternative Workflow:** If backup is from an older RUVILO schema version, system prepares documented schema migration step after verification.
- **Validation Rules:** Never relies exclusively on original-device keystore keys; rejects corrupted, tampered, or incompatible-newer-schema backups before altering live local DB.
- **Expected Result:** Verified, intact backup staged and ready for atomic swap.
- **Error Scenarios:** Wrong recovery credential displays clear retry message without touching local DB; checksum mismatch aborts restore with corruption alert.
- **Acceptance Criteria:** Wrong passphrase or corrupted file fails verification cleanly with zero impact on existing local SQLite database.
- **Priority:** P0

### `FR-RESTORE-003` — Execute Atomic Restore with Conflict Warning & Rollback
- **Feature Name:** Atomic Local Data Restoration & Older-Backup Safeguard
- **Description:** Compares the selected backup's timestamp/revision against existing local SQLite data, warns explicitly if restoring an older backup would replace newer local data (`OD-008`), and atomically replaces local SQLite DB + attachments with full rollback on error.
- **Actor:** Owner / Device Backup Operator
- **Preconditions:** Backup passed `FR-RESTORE-002` verification.
- **Main Workflow:**
  1. System checks if local SQLite already contains data and compares latest local modification timestamp vs backup timestamp.
  2. System creates and verifies a local safety backup of the current database and attachments before swapping (`OD-008` Option B), compares latest local modification timestamp vs backup timestamp, and if local data is newer displays an explicit warning detailing what will be overwritten.
  3. Upon confirmation, system writes a persistent restore-in-progress marker, swaps in the restored SQLite DB (applying any forward schema migration) and attachments while keeping the recoverable safety copy until swap + validation succeed, then removes the marker and safety copy.
- **Alternative Workflow:** User cancels at warning prompt -> local data remains untouched. If interrupted mid-swap (OS kill/crash), `AppBootstrap` detects the persistent marker on next launch and recovers the preserved safety copy automatically.
- **Validation Rules:** All-or-nothing swap; if any step fails, automatic rollback restores the pre-restore local DB/attachments safety copy.
- **Expected Result:** Complete, working local dataset (owners, businesses, employees, attendance, payroll, advances, transactions, attachments) active offline immediately after restore.
- **Error Scenarios:** Disk full or migration failure triggers automatic rollback and preserves pre-restore data.
- **Acceptance Criteria:** Restoring a backup onto a replacement device recovers all owners, businesses, payroll snapshots, advances, and receipt attachments offline; canceling an older-backup warning preserves newer local data.
- **Priority:** P0

---

## 15. Settings and Security

### `FR-SETTINGS-001` — Configure App Lock (PIN / Biometric)
- **Feature Name:** Local Application Access Protection
- **Description:** Enables setting, changing, and verifying a local PIN (and optional OS biometric unlock) to protect business records on the device (`OD-009`).
- **Actor:** Owner / Device User
- **Preconditions:** Application installed on device.
- **Main Workflow:**
  1. User opens Security Settings to configure or update App Lock PIN (and toggle biometric unlock if supported by OS).
  2. System stores salted/hashed PIN or secure credential in OS secure storage (never plaintext).
  3. On cold start or resume timeout, app requires PIN/biometric verification before showing business data.
- **Alternative Workflow:** Mandatory vs optional behavior follows approved decision `OD-009`.
- **Validation Rules:** PIN meets minimum length/format rules; biometric unlock always falls back to PIN; failed attempts throttled.
- **Expected Result:** Unauthorized device users cannot view sensitive financial or employee data.
- **Error Scenarios:** Incorrect PIN denies entry and shows remaining/wait notice after repeated failures.
- **Acceptance Criteria:** With app lock enabled, relaunching the app offline requires PIN/biometric verification before rendering Dashboard or business data.
- **Priority:** P1

### `FR-SETTINGS-002` — Configure Locale, Currency & Backup Preferences
- **Feature Name:** Application Preferences Management
- **Description:** Manages display language (`OD-010`), default currency formatting (`OD-010`), date format, and backup preferences (automatic backup toggle, cadence, Wi-Fi-only flag, recovery credential management).
- **Actor:** Active Owner / Device User
- **Preconditions:** Application is unlocked.
- **Main Workflow:**
  1. User opens Settings and updates preferred language, currency display, or backup preferences.
  2. System persists preferences locally in SQLite/secure local preferences and applies immediately offline.
- **Alternative Workflow:** None.
- **Validation Rules:** Only supported languages and currency codes (`OD-010`) selectable; changing display preferences never silently converts or alters stored historical monetary amounts.
- **Expected Result:** Consistent localized UI and backup policy configuration offline.
- **Error Scenarios:** Invalid configuration rejected cleanly.
- **Acceptance Criteria:** Changing currency or language preference persists offline across restarts without altering stored ledger numbers.
- **Priority:** P1
