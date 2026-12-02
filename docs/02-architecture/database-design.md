# Database Architecture & Schema Design — RUVILO

**Document Status:** `APPROVED` (`2026-12-02` — Updated with `ARCH-FIX-001`, `OD-002` Option C, `OD-007` Option B; `ADR-003` SQLCipher Subject to Mandatory 8-Point PoC)  
**Database Engine:** Local SQLite (`expo-sqlite` with SQLCipher pending PoC verification; `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`)  
**Scope:** Conceptual and logical SQLite data design covering all `25` tables (`21` baseline tables + `4` approved audit/period-control tables). *(Executable SQL migration files are deferred to implementation phase.)*

---

## 1. Core Schema Conventions & Invariants

1. **UUID Primary Keys:** Every table uses `id TEXT PRIMARY KEY` (canonical 36-char UUID v4/v7).
2. **Integer Minor Units for Money:** Every monetary column uses `INTEGER` storing minor units (e.g., **paise**, where `₹100.50` = `10050`). Zero floating-point (`REAL`) monetary columns exist.
3. **UTC Audit Timestamps:** All system timestamps (`created_at_utc`, `updated_at_utc`, `finalized_at_utc`, `archived_at_utc`, `deleted_at_utc`, `reversed_at_utc`, `closed_at_utc`) use ISO-8601 UTC strings (`YYYY-MM-DDTHH:MM:SS.SSSZ`).
4. **Local Business Dates:** Operational calendar dates (`attendance_date`, `transaction_date`, `joining_date`, `period_start_date`, `period_end_date`, `payment_date`, `issue_date`, `adjustment_date`) use explicit `YYYY-MM-DD` calendar strings (`period_month` uses `YYYY-MM`).
5. **Composite Tenant Foreign Keys (Structural Isolation — `ADR-007`, `ARCH-FIX-001` §A):**
   - `businesses` defines `UNIQUE (id, owner_id)`.
   - `employees`, `attendance`, `salary_structures`, `payroll_periods`, `payroll_items`, `salary_payments`, `salary_advances`, `income_categories`, and `expense_categories` all define `UNIQUE (id, business_id)`.
   - Every business-scoped child table uses composite FKs referencing `(parent_id, business_id)` so **SQLite physically rejects** any cross-business or cross-owner reference.
6. **Non-Destructive Financial History & Reversal Audit (`ARCH-FIX-001` §E):** Foreign keys use `ON DELETE RESTRICT` for historical entities. Reversible financial tables carry `reversed_at_utc`, `reversal_reason`, and `reverses_id` for full auditability.
7. **ACID Transactions:** Multi-table mutations execute inside `BEGIN IMMEDIATE` SQLite transactions.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    OWNERS ||--o{ BUSINESSES : owns
    BUSINESSES ||--o{ EMPLOYEES : employs
    BUSINESSES ||--o{ ATTENDANCE : tracks
    EMPLOYEES ||--o{ ATTENDANCE : logs
    ATTENDANCE ||--o{ ATTENDANCE_CORRECTION_HISTORY : audits
    EMPLOYEES ||--o{ LEAVE_RECORDS : takes
    EMPLOYEES ||--|| SALARY_STRUCTURES : has_current
    EMPLOYEES ||--o{ SALARY_STRUCTURE_HISTORY : versions
    SALARY_STRUCTURES ||--o{ SALARY_STRUCTURE_HISTORY : history_of
    BUSINESSES ||--o{ PAYROLL_PERIODS : runs
    PAYROLL_PERIODS ||--o{ PAYROLL_ITEMS : contains
    EMPLOYEES ||--o{ PAYROLL_ITEMS : receives
    PAYROLL_ITEMS ||--o{ PAYROLL_ADJUSTMENTS : source_or_applied
    EMPLOYEES ||--o{ PAYROLL_ADJUSTMENTS : adjusts
    PAYROLL_ITEMS ||--o{ SALARY_PAYMENTS : paid_by
    EMPLOYEES ||--o{ SALARY_ADVANCES : borrows
    SALARY_ADVANCES ||--o{ ADVANCE_REPAYMENTS : settled_by
    PAYROLL_ITEMS ||--o{ ADVANCE_REPAYMENTS : deducts
    BUSINESSES ||--o{ INCOME_CATEGORIES : defines
    INCOME_CATEGORIES ||--o{ INCOME_TRANSACTIONS : classifies
    BUSINESSES ||--o{ EXPENSE_CATEGORIES : defines
    EXPENSE_CATEGORIES ||--o{ EXPENSE_TRANSACTIONS : classifies
    SALARY_PAYMENTS ||--o| EXPENSE_TRANSACTIONS : posts_salary_expense
    BUSINESSES ||--o{ PAYMENT_RECORDS : records_flow
    BUSINESSES ||--o{ CASH_ADJUSTMENTS : adjusts_drawer
    BUSINESSES ||--o{ CLOSED_PERIODS : closes_month
    CLOSED_PERIODS ||--o{ PERIOD_UNLOCK_LOGS : audits_reopen
    BUSINESSES ||--o{ ATTACHMENTS : stores_files
```

---

## 3. Table Specifications (`25` Tables)

### 3.1 Owner and Business Tables

#### `owners`
- **Purpose:** Local owner profiles on the device (`FR-OWNER-001`–`004`).
- **Columns:** `id` (`TEXT PK`), `display_name` (`TEXT NOT NULL`), `phone` (`TEXT NULL`), `email` (`TEXT NULL`), `pin_hash` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / Indexes:** `PK (id)`; `INDEX idx_owners_status (status)`.

#### `businesses`
- **Purpose:** Isolated businesses owned by a local owner (`FR-BUSINESS-001`–`005`, `OD-001`, `OD-010`).
- **Columns:** `id` (`TEXT PK`), `owner_id` (`TEXT NOT NULL`), `name` (`TEXT NOT NULL`), `business_type` (`TEXT NOT NULL`), `currency_code` (`TEXT NOT NULL DEFAULT 'INR'`), `currency_minor_units` (`INTEGER NOT NULL DEFAULT 2`), `address` (`TEXT NULL`), `phone` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | ARCHIVED`), `archived_at_utc` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (owner_id) REFERENCES owners(id) ON DELETE RESTRICT`; `UNIQUE (id, owner_id)`; `UNIQUE (owner_id, name)`; `INDEX idx_businesses_owner_status (owner_id, status)`.
- **Business Rules (`OD-001`):** Businesses with any historical employee, payroll, or financial records must be archived (`ARCHIVED`); hard deletion is permitted only when zero historical records exist.

---

### 3.2 Workforce Tables

#### `employees`
- **Purpose:** Workforce directory scoped to one business (`FR-EMPLOYEE-001`–`004`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `employee_code` (`TEXT NOT NULL`), `full_name` (`TEXT NOT NULL`), `phone` (`TEXT NULL`), `role_title` (`TEXT NULL`), `joining_date` (`TEXT NOT NULL`), `exit_date` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | INACTIVE`), `notes` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, employee_code)`; `INDEX idx_employees_biz_status (business_id, status)`.

#### `attendance`
- **Purpose:** Daily attendance log per employee and date (`FR-ATTENDANCE-001`–`004`, `OD-012`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `attendance_date` (`TEXT NOT NULL`, `YYYY-MM-DD`), `status` (`TEXT NOT NULL` — `PRESENT | ABSENT | HALF_DAY | LEAVE | HOLIDAY`), `is_paid` (`INTEGER NOT NULL CHECK (is_paid IN (0, 1))`), `overtime_minutes` (`INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0)`), `notes` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)` (`ARCH-FIX-001` §A); `UNIQUE (business_id, employee_id, attendance_date)`; `INDEX idx_attendance_biz_date (business_id, attendance_date)`; `INDEX idx_attendance_emp_date (employee_id, attendance_date)`.

#### `attendance_correction_history` *(Added per `OD-002` Option C)*
- **Purpose:** Immutable audit trail of every attendance correction, preserving original vs. corrected status, paid flag, and overtime (`OD-002`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `attendance_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `attendance_date` (`TEXT NOT NULL`), `previous_status` (`TEXT NOT NULL`), `new_status` (`TEXT NOT NULL`), `previous_is_paid` (`INTEGER NOT NULL`), `new_is_paid` (`INTEGER NOT NULL`), `previous_overtime_minutes` (`INTEGER NOT NULL`), `new_overtime_minutes` (`INTEGER NOT NULL`), `reason` (`TEXT NOT NULL`), `covered_by_finalized_payroll_item_id` (`TEXT NULL`), `corrected_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Indexes:** `PK (id)`; `FK (attendance_id, business_id) REFERENCES attendance(id, business_id) ON DELETE RESTRICT`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `FK (covered_by_finalized_payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `INDEX idx_att_corr_att (attendance_id, corrected_at_utc)`.

#### `leave_records` *(Optional / Extension per `OD-012`)*
- **Purpose:** Optional extended leave note record linked when `attendance.status = 'LEAVE'` (`FR-ATTENDANCE-001`, `OD-012`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `attendance_id` (`TEXT NULL`), `leave_date` (`TEXT NOT NULL`), `is_paid` (`INTEGER NOT NULL CHECK (is_paid IN (0, 1))`), `reason` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `FK (attendance_id, business_id) REFERENCES attendance(id, business_id) ON DELETE RESTRICT` (`ARCH-FIX-001` §A); `UNIQUE (business_id, employee_id, leave_date)`.

---

### 3.3 Salary and Payroll Tables

#### `salary_structures`
- **Purpose:** Current active salary configuration per employee (`FR-SALARY-001`, `OD-003`, `OD-011`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `salary_type` (`TEXT NOT NULL` — `MONTHLY | DAILY | HOURLY | FIXED`), `base_amount_paise` (`INTEGER NOT NULL CHECK (base_amount_paise >= 0)`), `allowances_paise` (`INTEGER NOT NULL DEFAULT 0`), `standard_deductions_paise` (`INTEGER NOT NULL DEFAULT 0`), `half_day_ratio_bps` (`INTEGER NOT NULL DEFAULT 5000`), `overtime_rate_type` (`TEXT NOT NULL DEFAULT 'NONE'` — `NONE | FIXED_HOURLY | MULTIPLIER | MANUAL`), `overtime_rate_value` (`INTEGER NOT NULL DEFAULT 0`), `proration_basis` (`TEXT NOT NULL DEFAULT 'CALENDAR_DAYS'` — `CALENDAR_DAYS | NONE`), `effective_from_date` (`TEXT NOT NULL`), `current_version` (`INTEGER NOT NULL DEFAULT 1`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)` (`ARCH-FIX-001` §A); `UNIQUE (employee_id)`.

#### `salary_structure_history`
- **Purpose:** Immutable append-only version history of salary revisions (`FR-SALARY-002`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `salary_structure_id` (`TEXT NOT NULL`), `version_number` (`INTEGER NOT NULL`), `salary_type` (`TEXT NOT NULL`), `base_amount_paise` (`INTEGER NOT NULL`), `allowances_paise` (`INTEGER NOT NULL`), `standard_deductions_paise` (`INTEGER NOT NULL`), `half_day_ratio_bps` (`INTEGER NOT NULL`), `overtime_rate_type` (`TEXT NOT NULL`), `overtime_rate_value` (`INTEGER NOT NULL`), `proration_basis` (`TEXT NOT NULL`), `effective_from_date` (`TEXT NOT NULL`), `effective_to_date` (`TEXT NULL`), `recorded_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `FK (salary_structure_id, business_id) REFERENCES salary_structures(id, business_id) ON DELETE RESTRICT` (`ARCH-FIX-001` §A); `UNIQUE (employee_id, version_number)`; `INDEX idx_sal_hist_emp_eff (employee_id, effective_from_date)`.

#### `payroll_periods`
- **Purpose:** Groups a payroll run for a business over a defined date window (`FR-PAYROLL-001`, `OD-006`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `period_label` (`TEXT NOT NULL`), `period_start_date` (`TEXT NOT NULL`), `period_end_date` (`TEXT NOT NULL`), `status` (`TEXT NOT NULL` — `DRAFT | CALCULATED | FINALIZED | PARTIALLY_PAID | FULLY_PAID | CANCELLED`), `finalized_at_utc` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, period_start_date, period_end_date)`; `INDEX idx_payroll_periods_biz (business_id, period_start_date)`.

#### `payroll_items`
- **Purpose:** Employee-level payroll calculation & immutable finalized snapshot (`FR-PAYROLL-002`, `FR-PAYROLL-004`, `ARCH-FIX-001` §B–C).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `payroll_period_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `employee_name_snapshot` (`TEXT NOT NULL`), `employee_code_snapshot` (`TEXT NOT NULL`), `salary_type_snapshot` (`TEXT NOT NULL`), `base_amount_snapshot_paise` (`INTEGER NOT NULL`), `allowances_snapshot_paise` (`INTEGER NOT NULL`), `standard_deductions_snapshot_paise` (`INTEGER NOT NULL`), `half_day_ratio_bps_snapshot` (`INTEGER NOT NULL`), `overtime_rate_type_snapshot` (`TEXT NOT NULL`), `overtime_rate_value_snapshot` (`INTEGER NOT NULL`), `proration_basis_snapshot` (`TEXT NOT NULL`), `present_days` (`INTEGER NOT NULL`), `absent_days` (`INTEGER NOT NULL`), `half_days` (`INTEGER NOT NULL`), `paid_leave_days` (`INTEGER NOT NULL`), `unpaid_leave_days` (`INTEGER NOT NULL`), `holiday_days` (`INTEGER NOT NULL`), `overtime_minutes` (`INTEGER NOT NULL`), `basic_earned_paise` (`INTEGER NOT NULL`), `overtime_pay_paise` (`INTEGER NOT NULL`), `gross_pay_paise` (`INTEGER NOT NULL`), `unpaid_deduction_paise` (`INTEGER NOT NULL`), `standard_deduction_paise` (`INTEGER NOT NULL`), `controlled_adjustment_paise` (`INTEGER NOT NULL DEFAULT 0`), `manual_adjustment_paise` (`INTEGER NOT NULL DEFAULT 0`), `advance_deduction_paise` (`INTEGER NOT NULL DEFAULT 0`), `net_payable_paise` (`INTEGER NOT NULL`), `paid_paise` (`INTEGER NOT NULL DEFAULT 0`), `status` (`TEXT NOT NULL` — `DRAFT | CALCULATED | FINALIZED | PARTIALLY_PAID | FULLY_PAID | CANCELLED | REVERSED`), `finalized_at_utc` (`TEXT NULL`), `reversed_at_utc` (`TEXT NULL`), `reversal_reason` (`TEXT NULL`), `reverses_id` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (payroll_period_id, business_id) REFERENCES payroll_periods(id, business_id) ON DELETE RESTRICT`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (payroll_period_id, employee_id)`; `INDEX idx_payroll_items_emp (employee_id, status)`.
- **Database-Level Immutability Trigger (`ARCH-FIX-001` §C):**
  - `BEFORE UPDATE ON payroll_items WHEN OLD.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')`:
    - **Rejects (`RAISE(ABORT, 'Finalized payroll snapshot is immutable')`)** if any protected snapshot or calculated column changes (`employee_id`, `payroll_period_id`, `*_snapshot*`, `present_days`..`overtime_minutes`, `basic_earned_paise`, `overtime_pay_paise`, `gross_pay_paise`, `unpaid_deduction_paise`, `standard_deduction_paise`, `controlled_adjustment_paise`, `manual_adjustment_paise`, `advance_deduction_paise`, `net_payable_paise`, `finalized_at_utc`).
    - **Permits** only legitimate lifecycle transitions updating `paid_paise`, `status` (`FINALIZED` → `PARTIALLY_PAID` → `FULLY_PAID`, or `→ REVERSED`), `reversed_at_utc`, `reversal_reason`, and `updated_at_utc`.

#### `payroll_adjustments` *(Added per `OD-002` Option C)*
- **Purpose:** Stores controlled carry-forward pay adjustments resulting from post-finalization attendance corrections without mutating original finalized `payroll_items`.
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `source_payroll_item_id` (`TEXT NOT NULL`), `attendance_correction_id` (`TEXT NOT NULL`), `target_payroll_item_id` (`TEXT NULL`), `adjustment_amount_paise` (`INTEGER NOT NULL` — signed delta), `reason` (`TEXT NOT NULL`), `status` (`TEXT NOT NULL DEFAULT 'PENDING'` — `PENDING | APPLIED | CANCELLED`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `FK (source_payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT`; `FK (target_payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT`; `FK (attendance_correction_id, business_id) REFERENCES attendance_correction_history(id, business_id) ON DELETE RESTRICT`; `INDEX idx_pay_adj_emp_status (business_id, employee_id, status)`.

#### `salary_payments`
- **Purpose:** Tracks individual salary disbursements (single or installment per `OD-005`) against a finalized `payroll_items` record (`FR-PAYROLL-003`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `payroll_item_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `payment_date` (`TEXT NOT NULL`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `reference_no` (`TEXT NULL`), `notes` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'COMPLETED'` — `COMPLETED | REVERSED`), `reversed_at_utc` (`TEXT NULL`), `reversal_reason` (`TEXT NULL`), `reverses_id` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)` (`ARCH-FIX-001` §A); `INDEX idx_sal_pay_item (payroll_item_id)`.

#### `salary_advances`
- **Purpose:** Records employee salary advances issued (`FR-ADVANCE-001`, `OD-004`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `issue_date` (`TEXT NOT NULL`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `advance_amount_paise` (`INTEGER NOT NULL CHECK (advance_amount_paise > 0)`), `repaid_amount_paise` (`INTEGER NOT NULL DEFAULT 0`), `outstanding_paise` (`INTEGER NOT NULL`), `status` (`TEXT NOT NULL` — `CREATED | PARTIALLY_REPAID | FULLY_REPAID | CANCELLED | REVERSED`), `notes` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `INDEX idx_adv_emp_status (business_id, employee_id, status)`.

#### `advance_repayments`
- **Purpose:** Immutable ledger of manual repayments and payroll advance deductions (`FR-ADVANCE-002`, `FR-ADVANCE-003`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `salary_advance_id` (`TEXT NOT NULL`), `payroll_item_id` (`TEXT NULL`), `repayment_source` (`TEXT NOT NULL` — `MANUAL | PAYROLL_DEDUCTION`), `repayment_date` (`TEXT NOT NULL`), `payment_method` (`TEXT NULL`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `status` (`TEXT NOT NULL DEFAULT 'APPLIED'` — `APPLIED | REVERSED`), `reversed_at_utc` (`TEXT NULL`), `reversal_reason` (`TEXT NULL`), `reverses_id` (`TEXT NULL`), `notes` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (salary_advance_id, business_id) REFERENCES salary_advances(id, business_id) ON DELETE RESTRICT`; `FK (payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT`; `UNIQUE (payroll_item_id, salary_advance_id) WHERE payroll_item_id IS NOT NULL AND status = 'APPLIED'`; `INDEX idx_adv_rep_adv (salary_advance_id)`.

---

### 3.4 Financial Records & Period Control Tables

#### `income_categories`
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `name` (`TEXT NOT NULL`), `is_system_default` (`INTEGER NOT NULL DEFAULT 0`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique:** `PK (id)`; `FK (business_id) REFERENCES businesses(id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, name)`.

#### `income_transactions`
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `category_id` (`TEXT NOT NULL`), `transaction_date` (`TEXT NOT NULL`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `reference_no` (`TEXT NULL`), `description` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | REVERSED | DELETED`), `deleted_at_utc` (`TEXT NULL`), `reversed_at_utc` (`TEXT NULL`), `reversal_reason` (`TEXT NULL`), `reverses_id` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `FK (category_id, business_id) REFERENCES income_categories(id, business_id) ON DELETE RESTRICT`; `INDEX idx_inc_biz_date (business_id, transaction_date, status)`.

#### `expense_categories`
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `name` (`TEXT NOT NULL`), `system_code` (`TEXT NULL` — e.g., `'SALARY_PAYMENTS'`), `is_system_default` (`INTEGER NOT NULL DEFAULT 0`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique:** `PK (id)`; `FK (business_id) REFERENCES businesses(id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, name)`.

#### `expense_transactions`
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `category_id` (`TEXT NOT NULL`), `salary_payment_id` (`TEXT NULL`), `transaction_date` (`TEXT NOT NULL`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `vendor_name` (`TEXT NULL`), `description` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | REVERSED | DELETED`), `deleted_at_utc` (`TEXT NULL`), `reversed_at_utc` (`TEXT NULL`), `reversal_reason` (`TEXT NULL`), `reverses_id` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `FK (category_id, business_id) REFERENCES expense_categories(id, business_id) ON DELETE RESTRICT`; `FK (salary_payment_id, business_id) REFERENCES salary_payments(id, business_id) ON DELETE RESTRICT` (`ARCH-FIX-001` §A); `UNIQUE (salary_payment_id) WHERE salary_payment_id IS NOT NULL AND status = 'ACTIVE'` (`ARCH-FIX-001` §D); `INDEX idx_exp_biz_date (business_id, transaction_date, status)`.

#### `payment_records`
- **Purpose:** Unified channel movement ledger (`CASH`, `UPI`, `BANK`, `CARD`) enforcing single active movement per source event (`ADR-009`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `source_type` (`TEXT NOT NULL` — `INCOME | EXPENSE | SALARY_ADVANCE | ADVANCE_REPAYMENT | CASH_ADJUSTMENT`), `source_id` (`TEXT NOT NULL`), `direction` (`TEXT NOT NULL` — `INFLOW | OUTFLOW`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `transaction_date` (`TEXT NOT NULL`), `status` (`TEXT NOT NULL DEFAULT 'POSTED'` — `POSTED | REVERSED`), `reversed_at_utc` (`TEXT NULL`), `reversal_reason` (`TEXT NULL`), `reverses_id` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `UNIQUE (source_type, source_id) WHERE status = 'POSTED'`; `INDEX idx_payrec_biz_date_method (business_id, transaction_date, payment_method, status)`.

#### `cash_adjustments`
- **Purpose:** Opening Cash Balance and non-P&L drawer movements (`OD-014`, `ARCH-FIX-001` §F).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `adjustment_type` (`TEXT NOT NULL` — `OPENING_BALANCE | OWNER_DEPOSIT | OWNER_WITHDRAWAL | DRAWER_CORRECTION`), `direction` (`TEXT NOT NULL` — `INFLOW | OUTFLOW`), `payment_method` (`TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_method = 'CASH')`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `adjustment_date` (`TEXT NOT NULL`), `notes` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | REVERSED`), `reversed_at_utc` (`TEXT NULL`), `reversal_reason` (`TEXT NULL`), `reverses_id` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `INDEX idx_cashadj_biz_date (business_id, adjustment_date, status)`.

#### `closed_periods` *(Added per `OD-007` Option B)*
- **Purpose:** Tracks explicit owner-initiated month closings (`YYYY-MM`) per business. Viewing/exporting reports never inserts rows here.
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `period_month` (`TEXT NOT NULL`, `YYYY-MM`), `status` (`TEXT NOT NULL` — `CLOSED | REOPENED`), `closed_at_utc` (`TEXT NOT NULL`), `reopened_at_utc` (`TEXT NULL`), `notes` (`TEXT NULL`).
- **PK / FK / Unique:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, period_month)`.

#### `period_unlock_logs` *(Added per `OD-007` Option B)*
- **Purpose:** Immutable audit log whenever a closed month is explicitly reopened for controlled correction.
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `closed_period_id` (`TEXT NOT NULL`), `action` (`TEXT NOT NULL` — `REOPENED | RECLOSED`), `reason` (`TEXT NOT NULL`), `acted_at_utc` (`TEXT NOT NULL`).
- **PK / FK:** `PK (id)`; `FK (closed_period_id, business_id) REFERENCES closed_periods(id, business_id) ON DELETE RESTRICT`.

---

### 3.5 Application and Backup Tables

#### `attachments`
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `entity_type` (`TEXT NOT NULL` — `INCOME | EXPENSE`), `entity_id` (`TEXT NOT NULL`), `relative_path` (`TEXT NOT NULL`), `mime_type` (`TEXT NOT NULL`), `file_size_bytes` (`INTEGER NOT NULL`), `sha256_hex` (`TEXT NOT NULL`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `INDEX idx_attach_entity (entity_type, entity_id)`.

#### `application_settings`
- **Columns:** `key` (`TEXT PK`), `value_json` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **Security Rule:** Never stores OAuth tokens, PIN hashes, SQLCipher DB keys, or recovery credentials.

#### `backup_history`
- **Columns:** `id` (`TEXT PK`), `trigger_type` (`TEXT NOT NULL` — `MANUAL | AUTOMATIC | RESTORE`), `drive_file_id` (`TEXT NULL`), `archive_name` (`TEXT NOT NULL`), `schema_version` (`INTEGER NOT NULL`), `archive_size_bytes` (`INTEGER NULL`), `sha256_hex` (`TEXT NULL`), `encryption_scheme_version` (`INTEGER NOT NULL DEFAULT 1`), `status` (`TEXT NOT NULL` — `IN_PROGRESS | SUCCEEDED | FAILED | CANCELLED`), `error_code` (`TEXT NULL`), `error_summary` (`TEXT NULL`), `started_at_utc` (`TEXT NOT NULL`), `completed_at_utc` (`TEXT NULL`).
- **PK / Indexes:** `PK (id)`; `INDEX idx_backup_hist_time (started_at_utc DESC)`.

---

## 4. Index, Constraint & Data Retention Strategy

- **Index Strategy:** High-volume operational tables carry leading composite indexes starting with `(business_id, <date_or_status>)` to meet `NFR-SCALABILITY-001` targets (`100,000+` transactions).
- **Constraint Strategy:** `PRAGMA foreign_keys = ON` on every connection, composite tenant FKs, `CHECK (amount_paise > 0)`, `CHECK (payment_method = 'CASH')` on `cash_adjustments`, partial unique indexes on `attendance`, `advance_repayments`, `payment_records`, and `expense_transactions(salary_payment_id)`, plus `BEFORE UPDATE` immutability triggers on `payroll_items`.
- **Data Retention Strategy:** Historical workforce, payroll, advance, and financial records are never silently purged; archival, controlled month closing, and atomic reversals preserve full audit history.
