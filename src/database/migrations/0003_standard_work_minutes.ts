import type { DatabaseMigration } from './types';

const SCHEMA_V3_STATEMENTS: readonly string[] = [
  // W3-Q5 Decision 3 Option A: standard working minutes per day (default 480 = 8h, range 1..1440)
  `ALTER TABLE salary_structures ADD COLUMN standard_work_minutes_per_day INTEGER NOT NULL DEFAULT 480 CHECK (standard_work_minutes_per_day > 0 AND standard_work_minutes_per_day <= 1440);`,
  `ALTER TABLE salary_structure_history ADD COLUMN standard_work_minutes_per_day INTEGER NOT NULL DEFAULT 480 CHECK (standard_work_minutes_per_day > 0 AND standard_work_minutes_per_day <= 1440);`,
  `ALTER TABLE salary_templates ADD COLUMN standard_work_minutes_per_day INTEGER NOT NULL DEFAULT 480 CHECK (standard_work_minutes_per_day > 0 AND standard_work_minutes_per_day <= 1440);`,

  // Immutable payroll snapshot of standard working minutes per day
  `ALTER TABLE payroll_items ADD COLUMN standard_work_minutes_snapshot INTEGER NOT NULL DEFAULT 480 CHECK (standard_work_minutes_snapshot > 0 AND standard_work_minutes_snapshot <= 1440);`,

  // Recreate finalized payroll snapshot immutability trigger to include standard_work_minutes_snapshot
  `DROP TRIGGER IF EXISTS trg_payroll_items_immutable_snapshot;`,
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
          OR NEW.standard_work_minutes_snapshot != OLD.standard_work_minutes_snapshot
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
];

export const MIGRATION_0003_STANDARD_WORK_MINUTES: DatabaseMigration = {
  version: 3,
  name: '0003_standard_work_minutes',
  checksumSha256: 'ruvilo-v3-standard-work-minutes-2026-12-04',
  async up(conn) {
    for (const statement of SCHEMA_V3_STATEMENTS) {
      await conn.execAsync(statement);
    }
  },
};
