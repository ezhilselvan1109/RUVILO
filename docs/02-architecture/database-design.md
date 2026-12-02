# Database Architecture & Schema Design — RUVILO

**Document Status:** Proposed for Architecture Review  
**Database Engine:** Local SQLite (`PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`)  
**Scope:** Conceptual and logical SQLite data design covering all 21 tables. *(Actual SQL migration files are deferred to implementation phase.)*

---

## 1. Core Schema Conventions & Invariants

1. **UUID Primary Keys:** Every table uses `id TEXT PRIMARY KEY` (canonical 36-char UUID v4/v7).
2. **Integer Minor Units for Money:** Every monetary column uses `INTEGER` storing minor units (e.g., **paise**, where `₹100.50` = `10050`). Zero floating-point (`REAL`) monetary columns exist.
3. **UTC Audit Timestamps:** All system timestamps (`created_at_utc`, `updated_at_utc`, `finalized_at_utc`, `archived_at_utc`, `deleted_at_utc`) use ISO-8601 UTC strings (`YYYY-MM-DDTHH:MM:SS.SSSZ`).
4. **Local Business Dates:** Operational calendar dates (`attendance_date`, `transaction_date`, `joining_date`, `period_start_date`, `period_end_date`, `payment_date`, `issue_date`) use explicit `YYYY-MM-DD` calendar strings representing the business's local date, preventing timezone shifts from moving transactions across days.
5. **Composite Tenant Foreign Keys (Structural Isolation):**
   - `businesses` defines `UNIQUE (id, owner_id)`.
   - `employees`, `payroll_periods`, `salary_advances`, `income_categories`, `expense_categories` define `UNIQUE (id, business_id)`.
   - Business-scoped child tables carry `business_id` (and `owner_id` on `businesses` roots or via composite FK `(entity_id, business_id)`) so **SQLite itself rejects** any attempt to link an employee, category, advance, or payroll from Business A to a record in Business B, or Business B to Owner A.
6. **Non-Destructive Financial History:** Foreign keys default to `ON DELETE RESTRICT`. Financial, employee, and payroll records use `status` (`ARCHIVED`, `INACTIVE`, `REVERSED`) or soft-archival rather than hard deletion (`OD-001`, `OD-007`).
7. **ACID Transactions:** Multi-table mutations (payroll finalization + advance deduction, salary payout + expense + payment record, advance issuance/repayment) execute inside `BEGIN IMMEDIATE` SQLite transactions.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    OWNERS ||--o{ BUSINESSES : owns
    BUSINESSES ||--o{ EMPLOYEES : employs
    BUSINESSES ||--o{ ATTENDANCE : tracks
    EMPLOYEES ||--o{ ATTENDANCE : logs
    EMPLOYEES ||--o{ LEAVE_RECORDS : takes
    EMPLOYEES ||--|| SALARY_STRUCTURES : has_current
    EMPLOYEES ||--o{ SALARY_STRUCTURE_HISTORY : versions
    BUSINESSES ||--o{ PAYROLL_PERIODS : runs
    PAYROLL_PERIODS ||--o{ PAYROLL_ITEMS : contains
    EMPLOYEES ||--o{ PAYROLL_ITEMS : receives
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
    BUSINESSES ||--o{ ATTACHMENTS : stores_files
```

---

## 3. Table Specifications

### 3.1 Owner and Business Tables

#### `owners`
- **Purpose:** Local owner profiles on the device (`FR-OWNER-001`–`004`).
- **Columns:** `id` (`TEXT PK`), `display_name` (`TEXT NOT NULL`), `phone` (`TEXT NULL`), `email` (`TEXT NULL`), `pin_hash` (`TEXT NULL`, if per-owner lock enabled per `OD-009`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / Unique / Indexes:** `PK (id)`; `INDEX idx_owners_status (status)`.
- **Relationships:** `1:N` with `businesses`.
- **Business Rules:** Strictly isolated root tenant; no business table may exist without a valid `owner_id`.

#### `businesses`
- **Purpose:** Isolated businesses owned by a local owner (`FR-BUSINESS-001`–`005`).
- **Columns:** `id` (`TEXT PK`), `owner_id` (`TEXT NOT NULL`), `name` (`TEXT NOT NULL`), `business_type` (`TEXT NOT NULL`), `currency_code` (`TEXT NOT NULL DEFAULT 'INR'` per `OD-010`), `currency_minor_units` (`INTEGER NOT NULL DEFAULT 2`), `address` (`TEXT NULL`), `phone` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | ARCHIVED`), `archived_at_utc` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (owner_id) REFERENCES owners(id) ON DELETE RESTRICT`; `UNIQUE (id, owner_id)` (for tenant FK enforcement); `UNIQUE (owner_id, name)` (for active/unique naming); `INDEX idx_businesses_owner_status (owner_id, status)`.
- **Relationships:** `N:1` to `owners`; parent of all business-scoped tables.
- **Business Rules:** Archival preferred over hard delete when historical records exist (`OD-001`).

---

### 3.2 Workforce Tables

#### `employees`
- **Purpose:** Workforce directory scoped to one business (`FR-EMPLOYEE-001`–`004`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `employee_code` (`TEXT NOT NULL`), `full_name` (`TEXT NOT NULL`), `phone` (`TEXT NULL`), `role_title` (`TEXT NULL`), `joining_date` (`TEXT NOT NULL`), `exit_date` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | INACTIVE`), `notes` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, employee_code)`; `INDEX idx_employees_biz_status (business_id, status)`.
- **Relationships:** `N:1` to `businesses`; parent to `attendance`, `leave_records`, `salary_structures`, `salary_structure_history`, `payroll_items`, `salary_advances`.
- **Business Rules:** Hard deletion prohibited once operational history exists; deactivation sets `status = 'INACTIVE'` while preserving all child records.

#### `attendance`
- **Purpose:** Daily attendance log per employee and date (`FR-ATTENDANCE-001`–`004`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `attendance_date` (`TEXT NOT NULL`, `YYYY-MM-DD`), `status` (`TEXT NOT NULL` — `PRESENT | ABSENT | HALF_DAY | LEAVE | HOLIDAY`), `is_paid` (`INTEGER NOT NULL` — `1 | 0`, supporting `OD-012`), `overtime_minutes` (`INTEGER NOT NULL DEFAULT 0`), `notes` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (business_id, employee_id, attendance_date)` (Constraint #12); `INDEX idx_attendance_biz_date (business_id, attendance_date)`; `INDEX idx_attendance_emp_date (employee_id, attendance_date)`.
- **Relationships:** `N:1` to `employees` within same `business_id`.
- **Business Rules:** Strictly one row per `(business_id, employee_id, attendance_date)`; edits subject to finalized payroll lock (`OD-002`).

#### `leave_records` *(Conditional / Extension per `OD-012`)*
- **Purpose:** Optional detailed leave metadata linked when `attendance.status = 'LEAVE'` (tracks leave paid/unpaid designation or multi-day reason if approved by `OD-012`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `attendance_id` (`TEXT NULL`), `leave_date` (`TEXT NOT NULL`), `is_paid` (`INTEGER NOT NULL`), `reason` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `FK (attendance_id) REFERENCES attendance(id) ON DELETE RESTRICT`; `UNIQUE (business_id, employee_id, leave_date)`.
- **Business Rules:** Activated only if `OD-012` requires separate leave tracking beyond `attendance.is_paid`; never implies employee self-service or invented leave quotas.

---

### 3.3 Salary and Payroll Tables

#### `salary_structures`
- **Purpose:** Current active salary configuration per employee (`FR-SALARY-001`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `salary_type` (`TEXT NOT NULL` — `MONTHLY | DAILY | HOURLY | FIXED`), `base_amount_paise` (`INTEGER NOT NULL`), `allowances_paise` (`INTEGER NOT NULL DEFAULT 0`), `standard_deductions_paise` (`INTEGER NOT NULL DEFAULT 0`), `half_day_ratio_bps` (`INTEGER NOT NULL DEFAULT 5000` per `OD-011`), `overtime_rate_type` (`TEXT NOT NULL DEFAULT 'NONE'` — `NONE | FIXED_HOURLY | MULTIPLIER | MANUAL`), `overtime_rate_value` (`INTEGER NOT NULL DEFAULT 0`), `proration_basis` (`TEXT NOT NULL DEFAULT 'CALENDAR_DAYS'` per `OD-003`), `effective_from_date` (`TEXT NOT NULL`), `current_version` (`INTEGER NOT NULL DEFAULT 1`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (employee_id)` (one current structure per employee).

#### `salary_structure_history`
- **Purpose:** Immutable append-only version history of salary revisions (`FR-SALARY-002`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `salary_structure_id` (`TEXT NOT NULL`), `version_number` (`INTEGER NOT NULL`), `salary_type` (`TEXT NOT NULL`), `base_amount_paise` (`INTEGER NOT NULL`), `allowances_paise` (`INTEGER NOT NULL`), `standard_deductions_paise` (`INTEGER NOT NULL`), `half_day_ratio_bps` (`INTEGER NOT NULL`), `overtime_rate_type` (`TEXT NOT NULL`), `overtime_rate_value` (`INTEGER NOT NULL`), `proration_basis` (`TEXT NOT NULL`), `effective_from_date` (`TEXT NOT NULL`), `effective_to_date` (`TEXT NULL`), `recorded_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `FK (salary_structure_id) REFERENCES salary_structures(id) ON DELETE RESTRICT`; `UNIQUE (employee_id, version_number)`; `INDEX idx_sal_hist_emp_eff (employee_id, effective_from_date)`.
- **Business Rules:** Every salary create/update inserts a new immutable version row.

#### `payroll_periods`
- **Purpose:** Groups a payroll run for a business over a defined date window (`FR-PAYROLL-001`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `period_label` (`TEXT NOT NULL`), `period_start_date` (`TEXT NOT NULL`), `period_end_date` (`TEXT NOT NULL`), `status` (`TEXT NOT NULL` — `DRAFT | CALCULATED | FINALIZED | PARTIALLY_PAID | FULLY_PAID | CANCELLED`), `finalized_at_utc` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, period_start_date, period_end_date)` (or guarded against duplicate overlapping active periods); `INDEX idx_payroll_periods_biz (business_id, period_start_date)`.

#### `payroll_items`
- **Purpose:** Employee-level payroll calculation & immutable finalized snapshot (`FR-PAYROLL-002`, `FR-PAYROLL-004`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `payroll_period_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `employee_name_snapshot` (`TEXT NOT NULL`), `employee_code_snapshot` (`TEXT NOT NULL`), `salary_type_snapshot` (`TEXT NOT NULL`), `base_amount_snapshot_paise` (`INTEGER NOT NULL`), `allowances_snapshot_paise` (`INTEGER NOT NULL`), `proration_basis_snapshot` (`TEXT NOT NULL`), `present_days` (`INTEGER NOT NULL`), `absent_days` (`INTEGER NOT NULL`), `half_days` (`INTEGER NOT NULL`), `paid_leave_days` (`INTEGER NOT NULL`), `unpaid_leave_days` (`INTEGER NOT NULL`), `holiday_days` (`INTEGER NOT NULL`), `overtime_minutes` (`INTEGER NOT NULL`), `basic_earned_paise` (`INTEGER NOT NULL`), `overtime_pay_paise` (`INTEGER NOT NULL`), `gross_pay_paise` (`INTEGER NOT NULL`), `unpaid_deduction_paise` (`INTEGER NOT NULL`), `standard_deduction_paise` (`INTEGER NOT NULL`), `manual_adjustment_paise` (`INTEGER NOT NULL DEFAULT 0`), `advance_deduction_paise` (`INTEGER NOT NULL DEFAULT 0`), `net_payable_paise` (`INTEGER NOT NULL`), `paid_paise` (`INTEGER NOT NULL DEFAULT 0`), `status` (`TEXT NOT NULL` — `DRAFT | CALCULATED | FINALIZED | PARTIALLY_PAID | FULLY_PAID | CANCELLED | REVERSED`), `finalized_at_utc` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (payroll_period_id, business_id) REFERENCES payroll_periods(id, business_id) ON DELETE RESTRICT`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (payroll_period_id, employee_id)`; `INDEX idx_payroll_items_emp (employee_id, status)`.
- **Business Rules:** Once `status` reaches `FINALIZED`, `*_snapshot*` and calculated earnings/deductions are strictly read-only.

#### `salary_payments`
- **Purpose:** Tracks individual salary disbursements (single or installment per `OD-005`) against a finalized `payroll_items` record (`FR-PAYROLL-003`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `payroll_item_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `payment_date` (`TEXT NOT NULL`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `reference_no` (`TEXT NULL`), `notes` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'COMPLETED'` — `COMPLETED | REVERSED`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `INDEX idx_sal_pay_item (payroll_item_id)`.
- **Business Rules:** Sum of `COMPLETED` payments per `payroll_item_id` must never exceed `net_payable_paise`.

#### `salary_advances`
- **Purpose:** Records employee salary advances issued (`FR-ADVANCE-001`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `employee_id` (`TEXT NOT NULL`), `issue_date` (`TEXT NOT NULL`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `advance_amount_paise` (`INTEGER NOT NULL CHECK (advance_amount_paise > 0)`), `repaid_amount_paise` (`INTEGER NOT NULL DEFAULT 0`), `outstanding_paise` (`INTEGER NOT NULL`), `status` (`TEXT NOT NULL` — `CREATED | PARTIALLY_REPAID | FULLY_REPAID | CANCELLED | REVERSED`), `notes` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `INDEX idx_adv_emp_status (business_id, employee_id, status)`.
- **Business Rules:** Invariant `outstanding_paise == advance_amount_paise - repaid_amount_paise >= 0`.

#### `advance_repayments`
- **Purpose:** Immutable ledger of manual repayments and payroll advance deductions (`FR-ADVANCE-002`, `FR-ADVANCE-003`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `salary_advance_id` (`TEXT NOT NULL`), `payroll_item_id` (`TEXT NULL`), `repayment_source` (`TEXT NOT NULL` — `MANUAL | PAYROLL_DEDUCTION`), `repayment_date` (`TEXT NOT NULL`), `payment_method` (`TEXT NULL` — required for `MANUAL`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `status` (`TEXT NOT NULL DEFAULT 'APPLIED'` — `APPLIED | REVERSED`), `notes` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (salary_advance_id, business_id) REFERENCES salary_advances(id, business_id) ON DELETE RESTRICT`; `FK (payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT`; `UNIQUE (payroll_item_id, salary_advance_id)` WHERE `payroll_item_id IS NOT NULL AND status = 'APPLIED'` (partial unique index **guaranteeing zero duplicate payroll deductions**); `INDEX idx_adv_rep_adv (salary_advance_id)`.

---

### 3.4 Financial Records Tables

#### `income_categories`
- **Purpose:** Business-isolated income classification (`FR-INCOME-003`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `name` (`TEXT NOT NULL`), `is_system_default` (`INTEGER NOT NULL DEFAULT 0`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique:** `PK (id)`; `FK (business_id) REFERENCES businesses(id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, name)`.

#### `income_transactions`
- **Purpose:** Business income ledger (`FR-INCOME-001`, `FR-INCOME-002`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `category_id` (`TEXT NOT NULL`), `transaction_date` (`TEXT NOT NULL`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `reference_no` (`TEXT NULL`), `description` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | REVERSED | DELETED`), `deleted_at_utc` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `FK (category_id, business_id) REFERENCES income_categories(id, business_id) ON DELETE RESTRICT`; `INDEX idx_inc_biz_date (business_id, transaction_date, status)`.

#### `expense_categories`
- **Purpose:** Business-isolated expense classification (`FR-EXPENSE-003`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `name` (`TEXT NOT NULL`), `system_code` (`TEXT NULL` — e.g., `'SALARY_PAYMENTS'`), `is_system_default` (`INTEGER NOT NULL DEFAULT 0`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique:** `PK (id)`; `FK (business_id) REFERENCES businesses(id) ON DELETE RESTRICT`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, name)`.

#### `expense_transactions`
- **Purpose:** Business operating and payroll expense ledger (`FR-EXPENSE-001`, `FR-EXPENSE-002`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `category_id` (`TEXT NOT NULL`), `salary_payment_id` (`TEXT NULL`), `transaction_date` (`TEXT NOT NULL`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `vendor_name` (`TEXT NULL`), `description` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | REVERSED | DELETED`), `deleted_at_utc` (`TEXT NULL`), `created_at_utc` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `FK (category_id, business_id) REFERENCES expense_categories(id, business_id) ON DELETE RESTRICT`; `FK (salary_payment_id) REFERENCES salary_payments(id) ON DELETE RESTRICT`; `UNIQUE (salary_payment_id)` WHERE `salary_payment_id IS NOT NULL` (prevents duplicate expense creation per salary payout); `INDEX idx_exp_biz_date (business_id, transaction_date, status)`.

#### `payment_records`
- **Purpose:** Unified append-friendly cash/payment-channel movement ledger powering Cash Management (`Cash`, `UPI`, `Bank`, `Card`) without duplicating source transactions (see [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md)).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `source_type` (`TEXT NOT NULL` — `INCOME | EXPENSE | SALARY_ADVANCE | ADVANCE_REPAYMENT | CASH_ADJUSTMENT`), `source_id` (`TEXT NOT NULL`), `direction` (`TEXT NOT NULL` — `INFLOW | OUTFLOW`), `payment_method` (`TEXT NOT NULL` — `CASH | UPI | BANK | CARD`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `transaction_date` (`TEXT NOT NULL`), `status` (`TEXT NOT NULL DEFAULT 'POSTED'` — `POSTED | REVERSED`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Unique / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `UNIQUE (source_type, source_id)` WHERE `status = 'POSTED'` (guarantees every source event posts at most one active channel movement); `INDEX idx_payrec_biz_date_method (business_id, transaction_date, payment_method, status)`.
- **Note on Salary Payments:** Salary payouts create an `expense_transactions` row (`salary_payment_id != NULL`) which posts to `payment_records` as `source_type = 'EXPENSE'` (or directly as `SALARY_PAYMENT` without also posting `EXPENSE` — defined strictly in [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md) so salary payouts are **never double-counted**!).

#### `cash_adjustments`
- **Purpose:** Records Opening Cash Balance and non-P&L drawer movements (owner cash injection, owner withdrawal, drawer reconciliation) per `OD-014` (`FR-CASH-001`, `FR-CASH-002`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `adjustment_type` (`TEXT NOT NULL` — `OPENING_BALANCE | OWNER_DEPOSIT | OWNER_WITHDRAWAL | DRAWER_CORRECTION`), `direction` (`TEXT NOT NULL` — `INFLOW | OUTFLOW`), `amount_paise` (`INTEGER NOT NULL CHECK (amount_paise > 0)`), `adjustment_date` (`TEXT NOT NULL`), `notes` (`TEXT NULL`), `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'` — `ACTIVE | REVERSED`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `INDEX idx_cashadj_biz_date (business_id, adjustment_date, status)`.

---

### 3.5 Application and Backup Tables

#### `attachments`
- **Purpose:** Tracks receipt images/documents stored in app-private storage (`FR-INCOME-003`, `FR-EXPENSE-003`, `DR-005`).
- **Columns:** `id` (`TEXT PK`), `business_id` (`TEXT NOT NULL`), `owner_id` (`TEXT NOT NULL`), `entity_type` (`TEXT NOT NULL` — `INCOME | EXPENSE`), `entity_id` (`TEXT NOT NULL`), `relative_path` (`TEXT NOT NULL`), `mime_type` (`TEXT NOT NULL`), `file_size_bytes` (`INTEGER NOT NULL`), `sha256_hex` (`TEXT NOT NULL`), `created_at_utc` (`TEXT NOT NULL`).
- **PK / FK / Indexes:** `PK (id)`; `FK (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`; `INDEX idx_attach_entity (entity_type, entity_id)`.

#### `application_settings`
- **Purpose:** Stores global local app configuration and last-known device metadata (`FR-SETTINGS-001`, `FR-SETTINGS-002`).
- **Columns:** `key` (`TEXT PK`), `value_json` (`TEXT NOT NULL`), `updated_at_utc` (`TEXT NOT NULL`).
- **Examples of Keys:** `locale_code`, `app_lock_enabled`, `biometric_enabled`, `auto_backup_enabled`, `auto_backup_cadence`, `wifi_only_backup`, `last_local_mutation_utc` (`OD-008`), `active_owner_id`, `active_business_id`.
- **Security Rule:** Sensitive tokens/PIN hashes/recovery keys are **never** stored in `application_settings`; they reside in OS Secure Storage (`Keychain` / `Keystore`).

#### `backup_history`
- **Purpose:** Local audit log of manual and automatic Google Drive backup/restore events (`FR-BACKUP-004`).
- **Columns:** `id` (`TEXT PK`), `trigger_type` (`TEXT NOT NULL` — `MANUAL | AUTOMATIC | RESTORE`), `drive_file_id` (`TEXT NULL`), `archive_name` (`TEXT NOT NULL`), `schema_version` (`INTEGER NOT NULL`), `archive_size_bytes` (`INTEGER NULL`), `sha256_hex` (`TEXT NULL`), `status` (`TEXT NOT NULL` — `IN_PROGRESS | SUCCEEDED | FAILED | CANCELLED`), `error_code` (`TEXT NULL`), `error_summary` (`TEXT NULL`), `started_at_utc` (`TEXT NOT NULL`), `completed_at_utc` (`TEXT NULL`).
- **PK / Indexes:** `PK (id)`; `INDEX idx_backup_hist_time (started_at_utc DESC)`.

---

## 4. Index, Constraint & Data Retention Strategy

- **Index Strategy:** All high-volume operational tables (`attendance`, `income_transactions`, `expense_transactions`, `payment_records`, `payroll_items`) carry leading composite indexes starting with `(business_id, <date_or_status>)` to keep dashboard and report queries fast under `NFR-SCALABILITY-001` (100,000+ rows).
- **Constraint Strategy:** SQLite `PRAGMA foreign_keys = ON` is executed on every opened connection. Composite tenant FKs + `CHECK (amount_paise > 0)` + partial unique indexes (`attendance` date uniqueness, `advance_repayments` payroll deduction uniqueness, `payment_records` active source uniqueness) enforce invariants inside the database engine.
- **Data Retention Strategy:** Historical workforce, payroll, advance, and financial records are never silently purged. Archival (`ARCHIVED`, `INACTIVE`, `REVERSED`) preserves multi-year reporting and audit trails while backup archives retain snapshots according to the retention policy in [backup-architecture.md](file:///d:/learning/RUVILO/docs/02-architecture/backup-architecture.md).
