import type { DatabaseMigration } from './types';

const SCHEMA_V2_STATEMENTS: readonly string[] = [
  // Reusable per-business salary templates (starting configurations; never live payroll sources)
  `CREATE TABLE IF NOT EXISTS salary_templates (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    template_name TEXT NOT NULL,
    description TEXT NULL,
    current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
    salary_type TEXT NOT NULL CHECK (salary_type IN ('MONTHLY', 'DAILY', 'HOURLY', 'FIXED')),
    base_salary_paise INTEGER NOT NULL CHECK (base_salary_paise > 0),
    allowances_paise INTEGER NOT NULL DEFAULT 0 CHECK (allowances_paise >= 0),
    standard_deductions_paise INTEGER NOT NULL DEFAULT 0 CHECK (standard_deductions_paise >= 0),
    proration_method TEXT NOT NULL DEFAULT 'CALENDAR_DAYS' CHECK (proration_method IN ('CALENDAR_DAYS', 'NONE')),
    half_day_ratio_bps INTEGER NOT NULL DEFAULT 5000 CHECK (half_day_ratio_bps >= 0 AND half_day_ratio_bps <= 10000),
    overtime_rate_type TEXT NOT NULL DEFAULT 'NONE' CHECK (overtime_rate_type IN ('NONE', 'FIXED_HOURLY', 'MULTIPLIER', 'MANUAL')),
    overtime_rate_value INTEGER NOT NULL DEFAULT 0 CHECK (overtime_rate_value >= 0),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    archived_at_utc TEXT NULL,
    FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT,
    UNIQUE (id, business_id),
    UNIQUE (business_id, template_name)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_sal_tpl_biz_status ON salary_templates(business_id, status);`,

  // Provenance columns on active employee salary structures (nullable for custom structures)
  `ALTER TABLE salary_structures ADD COLUMN source_template_id TEXT NULL REFERENCES salary_templates(id) ON DELETE RESTRICT;`,
  `ALTER TABLE salary_structures ADD COLUMN source_template_version INTEGER NULL CHECK (source_template_version IS NULL OR source_template_version >= 1);`,
  `ALTER TABLE salary_structures ADD COLUMN source_template_name_snapshot TEXT NULL;`,
  `ALTER TABLE salary_structures ADD COLUMN applied_from_template_at_utc TEXT NULL;`,
  `CREATE INDEX IF NOT EXISTS idx_sal_struct_tpl ON salary_structures(business_id, source_template_id);`,

  // Provenance columns on immutable salary revision history records
  `ALTER TABLE salary_structure_history ADD COLUMN source_template_id TEXT NULL REFERENCES salary_templates(id) ON DELETE RESTRICT;`,
  `ALTER TABLE salary_structure_history ADD COLUMN source_template_version INTEGER NULL CHECK (source_template_version IS NULL OR source_template_version >= 1);`,
  `ALTER TABLE salary_structure_history ADD COLUMN source_template_name_snapshot TEXT NULL;`,
  `ALTER TABLE salary_structure_history ADD COLUMN applied_from_template_at_utc TEXT NULL;`,

  // Composite tenant isolation triggers preventing cross-business template provenance references
  `CREATE TRIGGER IF NOT EXISTS trg_sal_struct_tpl_tenant_ins
    BEFORE INSERT ON salary_structures
    WHEN NEW.source_template_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM salary_templates st
        WHERE st.id = NEW.source_template_id AND st.business_id = NEW.business_id
      )
    BEGIN
      SELECT RAISE(ABORT, 'Cross-business salary template reference rejected.');
    END;`,
  `CREATE TRIGGER IF NOT EXISTS trg_sal_struct_tpl_tenant_upd
    BEFORE UPDATE OF source_template_id, business_id ON salary_structures
    WHEN NEW.source_template_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM salary_templates st
        WHERE st.id = NEW.source_template_id AND st.business_id = NEW.business_id
      )
    BEGIN
      SELECT RAISE(ABORT, 'Cross-business salary template reference rejected.');
    END;`,
  `CREATE TRIGGER IF NOT EXISTS trg_sal_hist_tpl_tenant_ins
    BEFORE INSERT ON salary_structure_history
    WHEN NEW.source_template_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM salary_templates st
        WHERE st.id = NEW.source_template_id AND st.business_id = NEW.business_id
      )
    BEGIN
      SELECT RAISE(ABORT, 'Cross-business salary template reference rejected.');
    END;`,
  `CREATE TRIGGER IF NOT EXISTS trg_sal_hist_tpl_tenant_upd
    BEFORE UPDATE OF source_template_id, business_id ON salary_structure_history
    WHEN NEW.source_template_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM salary_templates st
        WHERE st.id = NEW.source_template_id AND st.business_id = NEW.business_id
      )
    BEGIN
      SELECT RAISE(ABORT, 'Cross-business salary template reference rejected.');
    END;`,
];

export const MIGRATION_0002_SALARY_TEMPLATES: DatabaseMigration = {
  version: 2,
  name: '0002_salary_templates',
  checksumSha256: 'ruvilo-v2-salary-templates-2026-12-03',
  async up(conn) {
    for (const statement of SCHEMA_V2_STATEMENTS) {
      await conn.execAsync(statement);
    }
  },
};
