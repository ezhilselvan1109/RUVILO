import type { DatabaseMigration } from './types';

/**
 * Initial approved RUVILO MVP 25-table schema (`database-design.md` v1).
 * Tables are ordered topologically so all composite tenant FKs (`ADR-007`,
 * `ARCH-FIX-001` §A) and immutability triggers (`ARCH-FIX-001` §C) apply cleanly.
 */
const SCHEMA_V1_STATEMENTS: readonly string[] = [
  // 1. owners
  `CREATE TABLE IF NOT EXISTS owners (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    phone TEXT NULL,
    email TEXT NULL,
    pin_hash TEXT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_owners_status ON owners(status);`,

  // 2. businesses
  `CREATE TABLE IF NOT EXISTS businesses (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    business_type TEXT NOT NULL,
    currency_code TEXT NOT NULL DEFAULT 'INR',
    currency_minor_units INTEGER NOT NULL DEFAULT 2 CHECK (currency_minor_units >= 0 AND currency_minor_units <= 4),
    address TEXT NULL,
    phone TEXT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    archived_at_utc TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (owner_id) REFERENCES owners(id) ON DELETE RESTRICT,
    UNIQUE (id, owner_id),
    UNIQUE (owner_id, name)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_businesses_owner_status ON businesses(owner_id, status);`,

  // 3. employees
  `CREATE TABLE IF NOT EXISTS employees (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    employee_code TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT NULL,
    role_title TEXT NULL,
    joining_date TEXT NOT NULL,
    exit_date TEXT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    notes TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (business_id, employee_code)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_employees_biz_status ON employees(business_id, status);`,

  // 4. payroll_periods
  `CREATE TABLE IF NOT EXISTS payroll_periods (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    period_label TEXT NOT NULL,
    period_start_date TEXT NOT NULL,
    period_end_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('DRAFT', 'CALCULATED', 'FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID', 'CANCELLED')),
    finalized_at_utc TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (business_id, period_start_date, period_end_date)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_payroll_periods_biz ON payroll_periods(business_id, period_start_date);`,

  // 5. attendance
  `CREATE TABLE IF NOT EXISTS attendance (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    attendance_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY')),
    is_paid INTEGER NOT NULL CHECK (is_paid IN (0, 1)),
    overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
    notes TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (business_id, employee_id, attendance_date)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_biz_date ON attendance(business_id, attendance_date);`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_emp_date ON attendance(employee_id, attendance_date);`,

  // 6. leave_records
  `CREATE TABLE IF NOT EXISTS leave_records (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    attendance_id TEXT NULL,
    leave_date TEXT NOT NULL,
    is_paid INTEGER NOT NULL CHECK (is_paid IN (0, 1)),
    reason TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (attendance_id, business_id) REFERENCES attendance(id, business_id) ON DELETE RESTRICT,
    UNIQUE (business_id, employee_id, leave_date)
  );`,

  // 7. salary_structures
  `CREATE TABLE IF NOT EXISTS salary_structures (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    salary_type TEXT NOT NULL CHECK (salary_type IN ('MONTHLY', 'DAILY', 'HOURLY', 'FIXED')),
    base_amount_paise INTEGER NOT NULL CHECK (base_amount_paise >= 0),
    allowances_paise INTEGER NOT NULL DEFAULT 0 CHECK (allowances_paise >= 0),
    standard_deductions_paise INTEGER NOT NULL DEFAULT 0 CHECK (standard_deductions_paise >= 0),
    half_day_ratio_bps INTEGER NOT NULL DEFAULT 5000 CHECK (half_day_ratio_bps >= 0 AND half_day_ratio_bps <= 10000),
    overtime_rate_type TEXT NOT NULL DEFAULT 'NONE' CHECK (overtime_rate_type IN ('NONE', 'FIXED_HOURLY', 'MULTIPLIER', 'MANUAL')),
    overtime_rate_value INTEGER NOT NULL DEFAULT 0 CHECK (overtime_rate_value >= 0),
    proration_basis TEXT NOT NULL DEFAULT 'CALENDAR_DAYS' CHECK (proration_basis IN ('CALENDAR_DAYS', 'NONE')),
    effective_from_date TEXT NOT NULL,
    current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (employee_id)
  );`,

  // 8. salary_structure_history
  `CREATE TABLE IF NOT EXISTS salary_structure_history (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    salary_structure_id TEXT NOT NULL,
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    salary_type TEXT NOT NULL CHECK (salary_type IN ('MONTHLY', 'DAILY', 'HOURLY', 'FIXED')),
    base_amount_paise INTEGER NOT NULL CHECK (base_amount_paise >= 0),
    allowances_paise INTEGER NOT NULL CHECK (allowances_paise >= 0),
    standard_deductions_paise INTEGER NOT NULL CHECK (standard_deductions_paise >= 0),
    half_day_ratio_bps INTEGER NOT NULL,
    overtime_rate_type TEXT NOT NULL,
    overtime_rate_value INTEGER NOT NULL,
    proration_basis TEXT NOT NULL,
    effective_from_date TEXT NOT NULL,
    effective_to_date TEXT NULL,
    recorded_at_utc TEXT NOT NULL,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (salary_structure_id, business_id) REFERENCES salary_structures(id, business_id) ON DELETE RESTRICT,
    UNIQUE (employee_id, version_number)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_sal_hist_emp_eff ON salary_structure_history(employee_id, effective_from_date);`,

  // 9. payroll_items
  `CREATE TABLE IF NOT EXISTS payroll_items (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    payroll_period_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    employee_name_snapshot TEXT NOT NULL,
    employee_code_snapshot TEXT NOT NULL,
    salary_type_snapshot TEXT NOT NULL,
    base_amount_snapshot_paise INTEGER NOT NULL,
    allowances_snapshot_paise INTEGER NOT NULL,
    standard_deductions_snapshot_paise INTEGER NOT NULL,
    half_day_ratio_bps_snapshot INTEGER NOT NULL,
    overtime_rate_type_snapshot TEXT NOT NULL,
    overtime_rate_value_snapshot INTEGER NOT NULL,
    proration_basis_snapshot TEXT NOT NULL,
    present_days INTEGER NOT NULL,
    absent_days INTEGER NOT NULL,
    half_days INTEGER NOT NULL,
    paid_leave_days INTEGER NOT NULL,
    unpaid_leave_days INTEGER NOT NULL,
    holiday_days INTEGER NOT NULL,
    overtime_minutes INTEGER NOT NULL,
    basic_earned_paise INTEGER NOT NULL,
    overtime_pay_paise INTEGER NOT NULL,
    gross_pay_paise INTEGER NOT NULL,
    unpaid_deduction_paise INTEGER NOT NULL,
    standard_deduction_paise INTEGER NOT NULL,
    controlled_adjustment_paise INTEGER NOT NULL DEFAULT 0,
    manual_adjustment_paise INTEGER NOT NULL DEFAULT 0,
    advance_deduction_paise INTEGER NOT NULL DEFAULT 0,
    net_payable_paise INTEGER NOT NULL,
    paid_paise INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('DRAFT', 'CALCULATED', 'FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID', 'CANCELLED', 'REVERSED')),
    finalized_at_utc TEXT NULL,
    reversed_at_utc TEXT NULL,
    reversal_reason TEXT NULL,
    reverses_id TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (payroll_period_id, business_id) REFERENCES payroll_periods(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (payroll_period_id, employee_id)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_payroll_items_emp ON payroll_items(employee_id, status);`,

  // Immutability trigger on finalized payroll snapshots (`ARCH-FIX-001` §C)
  `CREATE TRIGGER IF NOT EXISTS trg_payroll_items_immutable_snapshot
    BEFORE UPDATE ON payroll_items
    WHEN OLD.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
    BEGIN
      SELECT CASE
        WHEN NEW.id != OLD.id
          OR NEW.business_id != OLD.business_id
          OR NEW.payroll_period_id != OLD.payroll_period_id
          OR NEW.employee_id != OLD.employee_id
          OR NEW.employee_name_snapshot != OLD.employee_name_snapshot
          OR NEW.employee_code_snapshot != OLD.employee_code_snapshot
          OR NEW.salary_type_snapshot != OLD.salary_type_snapshot
          OR NEW.base_amount_snapshot_paise != OLD.base_amount_snapshot_paise
          OR NEW.allowances_snapshot_paise != OLD.allowances_snapshot_paise
          OR NEW.standard_deductions_snapshot_paise != OLD.standard_deductions_snapshot_paise
          OR NEW.half_day_ratio_bps_snapshot != OLD.half_day_ratio_bps_snapshot
          OR NEW.overtime_rate_type_snapshot != OLD.overtime_rate_type_snapshot
          OR NEW.overtime_rate_value_snapshot != OLD.overtime_rate_value_snapshot
          OR NEW.proration_basis_snapshot != OLD.proration_basis_snapshot
          OR NEW.present_days != OLD.present_days
          OR NEW.absent_days != OLD.absent_days
          OR NEW.half_days != OLD.half_days
          OR NEW.paid_leave_days != OLD.paid_leave_days
          OR NEW.unpaid_leave_days != OLD.unpaid_leave_days
          OR NEW.holiday_days != OLD.holiday_days
          OR NEW.overtime_minutes != OLD.overtime_minutes
          OR NEW.basic_earned_paise != OLD.basic_earned_paise
          OR NEW.overtime_pay_paise != OLD.overtime_pay_paise
          OR NEW.gross_pay_paise != OLD.gross_pay_paise
          OR NEW.unpaid_deduction_paise != OLD.unpaid_deduction_paise
          OR NEW.standard_deduction_paise != OLD.standard_deduction_paise
          OR NEW.controlled_adjustment_paise != OLD.controlled_adjustment_paise
          OR NEW.manual_adjustment_paise != OLD.manual_adjustment_paise
          OR NEW.advance_deduction_paise != OLD.advance_deduction_paise
          OR NEW.net_payable_paise != OLD.net_payable_paise
          OR COALESCE(NEW.finalized_at_utc, '') != COALESCE(OLD.finalized_at_utc, '')
          OR NEW.created_at_utc != OLD.created_at_utc
          OR (NEW.status NOT IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REVERSED'))
        THEN RAISE(ABORT, 'Finalized payroll snapshot is immutable')
      END;
    END;`,

  // 10. attendance_correction_history
  `CREATE TABLE IF NOT EXISTS attendance_correction_history (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    attendance_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    attendance_date TEXT NOT NULL,
    previous_status TEXT NOT NULL,
    new_status TEXT NOT NULL,
    previous_is_paid INTEGER NOT NULL CHECK (previous_is_paid IN (0, 1)),
    new_is_paid INTEGER NOT NULL CHECK (new_is_paid IN (0, 1)),
    previous_overtime_minutes INTEGER NOT NULL,
    new_overtime_minutes INTEGER NOT NULL,
    reason TEXT NOT NULL,
    covered_by_finalized_payroll_item_id TEXT NULL,
    corrected_at_utc TEXT NOT NULL,
    FOREIGN KEY (attendance_id, business_id) REFERENCES attendance(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (covered_by_finalized_payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_att_corr_att ON attendance_correction_history(attendance_id, corrected_at_utc);`,

  // 11. payroll_adjustments
  `CREATE TABLE IF NOT EXISTS payroll_adjustments (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    source_payroll_item_id TEXT NOT NULL,
    attendance_correction_id TEXT NOT NULL,
    target_payroll_item_id TEXT NULL,
    adjustment_amount_paise INTEGER NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPLIED', 'CANCELLED')),
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (source_payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (target_payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (attendance_correction_id, business_id) REFERENCES attendance_correction_history(id, business_id) ON DELETE RESTRICT
  );`,
  `CREATE INDEX IF NOT EXISTS idx_pay_adj_emp_status ON payroll_adjustments(business_id, employee_id, status);`,

  // 12. salary_payments
  `CREATE TABLE IF NOT EXISTS salary_payments (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    payroll_item_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    payment_date TEXT NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'BANK', 'CARD')),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    reference_no TEXT NULL,
    notes TEXT NULL,
    status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'REVERSED')),
    reversed_at_utc TEXT NULL,
    reversal_reason TEXT NULL,
    reverses_id TEXT NULL,
    created_at_utc TEXT NOT NULL,
    FOREIGN KEY (payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_sal_pay_item ON salary_payments(payroll_item_id);`,

  // 13. salary_advances
  `CREATE TABLE IF NOT EXISTS salary_advances (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    issue_date TEXT NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'BANK', 'CARD')),
    advance_amount_paise INTEGER NOT NULL CHECK (advance_amount_paise > 0),
    repaid_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (repaid_amount_paise >= 0),
    outstanding_paise INTEGER NOT NULL CHECK (outstanding_paise >= 0),
    status TEXT NOT NULL CHECK (status IN ('CREATED', 'PARTIALLY_REPAID', 'FULLY_REPAID', 'CANCELLED', 'REVERSED')),
    notes TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (employee_id, business_id) REFERENCES employees(id, business_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_adv_emp_status ON salary_advances(business_id, employee_id, status);`,

  // 14. advance_repayments
  `CREATE TABLE IF NOT EXISTS advance_repayments (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    salary_advance_id TEXT NOT NULL,
    payroll_item_id TEXT NULL,
    repayment_source TEXT NOT NULL CHECK (repayment_source IN ('MANUAL', 'PAYROLL_DEDUCTION')),
    repayment_date TEXT NOT NULL,
    payment_method TEXT NULL CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'UPI', 'BANK', 'CARD')),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    status TEXT NOT NULL DEFAULT 'APPLIED' CHECK (status IN ('APPLIED', 'REVERSED')),
    reversed_at_utc TEXT NULL,
    reversal_reason TEXT NULL,
    reverses_id TEXT NULL,
    notes TEXT NULL,
    created_at_utc TEXT NOT NULL,
    FOREIGN KEY (salary_advance_id, business_id) REFERENCES salary_advances(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (payroll_item_id, business_id) REFERENCES payroll_items(id, business_id) ON DELETE RESTRICT
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_adv_rep_payroll_applied ON advance_repayments(payroll_item_id, salary_advance_id) WHERE payroll_item_id IS NOT NULL AND status = 'APPLIED';`,
  `CREATE INDEX IF NOT EXISTS idx_adv_rep_adv ON advance_repayments(salary_advance_id);`,

  // 15. income_categories
  `CREATE TABLE IF NOT EXISTS income_categories (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    name TEXT NOT NULL,
    is_system_default INTEGER NOT NULL DEFAULT 0 CHECK (is_system_default IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (business_id, name)
  );`,

  // 16. income_transactions
  `CREATE TABLE IF NOT EXISTS income_transactions (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    transaction_date TEXT NOT NULL,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'BANK', 'CARD')),
    reference_no TEXT NULL,
    description TEXT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVERSED', 'DELETED')),
    deleted_at_utc TEXT NULL,
    reversed_at_utc TEXT NULL,
    reversal_reason TEXT NULL,
    reverses_id TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT,
    FOREIGN KEY (category_id, business_id) REFERENCES income_categories(id, business_id) ON DELETE RESTRICT
  );`,
  `CREATE INDEX IF NOT EXISTS idx_inc_biz_date ON income_transactions(business_id, transaction_date, status);`,

  // 17. expense_categories
  `CREATE TABLE IF NOT EXISTS expense_categories (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    name TEXT NOT NULL,
    system_code TEXT NULL,
    is_system_default INTEGER NOT NULL DEFAULT 0 CHECK (is_system_default IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (business_id, name)
  );`,

  // 18. expense_transactions
  `CREATE TABLE IF NOT EXISTS expense_transactions (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    salary_payment_id TEXT NULL,
    transaction_date TEXT NOT NULL,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'BANK', 'CARD')),
    vendor_name TEXT NULL,
    description TEXT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVERSED', 'DELETED')),
    deleted_at_utc TEXT NULL,
    reversed_at_utc TEXT NULL,
    reversal_reason TEXT NULL,
    reverses_id TEXT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT,
    FOREIGN KEY (category_id, business_id) REFERENCES expense_categories(id, business_id) ON DELETE RESTRICT,
    FOREIGN KEY (salary_payment_id, business_id) REFERENCES salary_payments(id, business_id) ON DELETE RESTRICT
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_exp_salary_payment_active ON expense_transactions(salary_payment_id) WHERE salary_payment_id IS NOT NULL AND status = 'ACTIVE';`,
  `CREATE INDEX IF NOT EXISTS idx_exp_biz_date ON expense_transactions(business_id, transaction_date, status);`,

  // 19. payment_records
  `CREATE TABLE IF NOT EXISTS payment_records (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('INCOME', 'EXPENSE', 'SALARY_ADVANCE', 'ADVANCE_REPAYMENT', 'CASH_ADJUSTMENT')),
    source_id TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('INFLOW', 'OUTFLOW')),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'BANK', 'CARD')),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    transaction_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
    reversed_at_utc TEXT NULL,
    reversal_reason TEXT NULL,
    reverses_id TEXT NULL,
    created_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_payrec_source_posted ON payment_records(source_type, source_id) WHERE status = 'POSTED';`,
  `CREATE INDEX IF NOT EXISTS idx_payrec_biz_date_method ON payment_records(business_id, transaction_date, payment_method, status);`,

  // 20. cash_adjustments
  `CREATE TABLE IF NOT EXISTS cash_adjustments (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('OPENING_BALANCE', 'OWNER_DEPOSIT', 'OWNER_WITHDRAWAL', 'DRAWER_CORRECTION')),
    direction TEXT NOT NULL CHECK (direction IN ('INFLOW', 'OUTFLOW')),
    payment_method TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_method = 'CASH'),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    adjustment_date TEXT NOT NULL,
    notes TEXT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVERSED')),
    reversed_at_utc TEXT NULL,
    reversal_reason TEXT NULL,
    reverses_id TEXT NULL,
    created_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT
  );`,
  `CREATE INDEX IF NOT EXISTS idx_cashadj_biz_date ON cash_adjustments(business_id, adjustment_date, status);`,

  // 21. closed_periods
  `CREATE TABLE IF NOT EXISTS closed_periods (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    period_month TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('CLOSED', 'REOPENED')),
    closed_at_utc TEXT NOT NULL,
    reopened_at_utc TEXT NULL,
    notes TEXT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (business_id, period_month)
  );`,

  // 22. period_unlock_logs
  `CREATE TABLE IF NOT EXISTS period_unlock_logs (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    closed_period_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('REOPENED', 'RECLOSED')),
    reason TEXT NOT NULL,
    acted_at_utc TEXT NOT NULL,
    FOREIGN KEY (closed_period_id, business_id) REFERENCES closed_periods(id, business_id) ON DELETE RESTRICT
  );`,

  // 23. attachments
  `CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('INCOME', 'EXPENSE')),
    entity_id TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes >= 0),
    sha256_hex TEXT NOT NULL,
    created_at_utc TEXT NOT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT
  );`,
  `CREATE INDEX IF NOT EXISTS idx_attach_entity ON attachments(entity_type, entity_id);`,

  // 24. application_settings (never stores OAuth tokens, PIN hashes, DB keys, or recovery secrets)
  `CREATE TABLE IF NOT EXISTS application_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
  );`,

  // 25. backup_history
  `CREATE TABLE IF NOT EXISTS backup_history (
    id TEXT PRIMARY KEY,
    trigger_type TEXT NOT NULL CHECK (trigger_type IN ('MANUAL', 'AUTOMATIC', 'RESTORE')),
    drive_file_id TEXT NULL,
    archive_name TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    archive_size_bytes INTEGER NULL,
    sha256_hex TEXT NULL,
    encryption_scheme_version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL CHECK (status IN ('IN_PROGRESS', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
    error_code TEXT NULL,
    error_summary TEXT NULL,
    started_at_utc TEXT NOT NULL,
    completed_at_utc TEXT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_backup_hist_time ON backup_history(started_at_utc DESC);`,
];

export const MIGRATION_0001_INITIAL_MVP_SCHEMA: DatabaseMigration = {
  version: 1,
  name: '0001_initial_mvp_schema',
  checksumSha256: 'ruvilo_schema_v1_25_tables_arch_fix_001',
  async up(db) {
    for (const stmt of SCHEMA_V1_STATEMENTS) {
      await db.execAsync(stmt);
    }
  },
};
