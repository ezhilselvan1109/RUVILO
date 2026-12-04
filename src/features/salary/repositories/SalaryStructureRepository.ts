import { type BusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SQLiteConnection } from '@database/types';
import type { EmployeeStatus } from '@features/employees/domain/employeePolicy';
import {
  assertSalaryMutationAllowed,
  DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
  shiftBusinessDateByDays,
  type EmployeeSalaryDirectoryEntry,
  type EmployeeSalaryDirectoryResult,
  type EmployeeSalaryOverview,
  type NormalizedSalaryStructureInput,
  type OvertimeRateType,
  type ProrationBasis,
  type SalaryEmployeeSummary,
  type SalaryStructureHistoryRecord,
  type SalaryStructureRecord,
  type SalaryType,
} from '../domain/salaryPolicy';

export interface SalaryStructureDbRow {
  id: string;
  business_id: string;
  employee_id: string;
  salary_type: SalaryType;
  base_amount_paise: number;
  allowances_paise: number;
  standard_deductions_paise: number;
  half_day_ratio_bps: number;
  overtime_rate_type: OvertimeRateType;
  overtime_rate_value: number;
  proration_basis: ProrationBasis;
  standard_work_minutes_per_day: number;
  effective_from_date: string;
  current_version: number;
  source_template_id: string | null;
  source_template_version: number | null;
  source_template_name_snapshot: string | null;
  applied_from_template_at_utc: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

export interface SalaryHistoryDbRow {
  id: string;
  business_id: string;
  employee_id: string;
  salary_structure_id: string;
  version_number: number;
  salary_type: SalaryType;
  base_amount_paise: number;
  allowances_paise: number;
  standard_deductions_paise: number;
  half_day_ratio_bps: number;
  overtime_rate_type: OvertimeRateType;
  overtime_rate_value: number;
  proration_basis: ProrationBasis;
  standard_work_minutes_per_day: number;
  effective_from_date: string;
  effective_to_date: string | null;
  source_template_id: string | null;
  source_template_version: number | null;
  source_template_name_snapshot: string | null;
  applied_from_template_at_utc: string | null;
  recorded_at_utc: string;
}

export type { EmployeeSalaryOverview, SalaryEmployeeSummary };

export interface UpsertSalaryStructureResult {
  structure: SalaryStructureRecord;
  revision: SalaryStructureHistoryRecord;
  isRevision: boolean;
}

export interface SalaryStructureRepository {
  getEmployeeSalaryOverview(
    scope: TenantScope,
    employeeId: string
  ): Promise<EmployeeSalaryOverview>;
  listEmployeeSalaryDirectory(
    scope: TenantScope
  ): Promise<EmployeeSalaryDirectoryResult>;
  getCurrentSalaryStructure(
    scope: TenantScope,
    employeeId: string
  ): Promise<SalaryStructureRecord | null>;
  getSalaryRevisionHistory(
    scope: TenantScope,
    employeeId: string
  ): Promise<SalaryStructureHistoryRecord[]>;
  getSalaryEffectiveOnDate(
    scope: TenantScope,
    employeeId: string,
    businessDate: BusinessDate
  ): Promise<SalaryStructureHistoryRecord | null>;
  upsertSalaryStructure(
    scope: TenantScope,
    params: {
      salaryStructureId: string;
      historyId: string;
      input: NormalizedSalaryStructureInput;
    }
  ): Promise<UpsertSalaryStructureResult>;
}

export function mapSalaryStructureRow(row: SalaryStructureDbRow): SalaryStructureRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    employeeId: row.employee_id,
    salaryType: row.salary_type,
    baseAmountPaise: toMoneyPaise(row.base_amount_paise),
    allowancesPaise: toMoneyPaise(row.allowances_paise),
    standardDeductionsPaise: toMoneyPaise(row.standard_deductions_paise),
    halfDayRatioBps: row.half_day_ratio_bps,
    overtimeRateType: row.overtime_rate_type,
    overtimeRateValue: row.overtime_rate_value,
    prorationBasis: row.proration_basis,
    standardWorkMinutesPerDay:
      row.standard_work_minutes_per_day ?? DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
    effectiveFromDate: row.effective_from_date as BusinessDate,
    currentVersion: row.current_version,
    sourceTemplateId: row.source_template_id ?? null,
    sourceTemplateVersion: row.source_template_version ?? null,
    sourceTemplateName: row.source_template_name_snapshot ?? null,
    appliedAtUtc: row.applied_from_template_at_utc ?? null,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

export function mapSalaryHistoryRow(row: SalaryHistoryDbRow): SalaryStructureHistoryRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    employeeId: row.employee_id,
    salaryStructureId: row.salary_structure_id,
    versionNumber: row.version_number,
    salaryType: row.salary_type,
    baseAmountPaise: toMoneyPaise(row.base_amount_paise),
    allowancesPaise: toMoneyPaise(row.allowances_paise),
    standardDeductionsPaise: toMoneyPaise(row.standard_deductions_paise),
    halfDayRatioBps: row.half_day_ratio_bps,
    overtimeRateType: row.overtime_rate_type,
    overtimeRateValue: row.overtime_rate_value,
    prorationBasis: row.proration_basis,
    standardWorkMinutesPerDay:
      row.standard_work_minutes_per_day ?? DEFAULT_STANDARD_WORK_MINUTES_PER_DAY,
    effectiveFromDate: row.effective_from_date as BusinessDate,
    effectiveToDate: (row.effective_to_date ?? null) as BusinessDate | null,
    sourceTemplateId: row.source_template_id ?? null,
    sourceTemplateVersion: row.source_template_version ?? null,
    sourceTemplateName: row.source_template_name_snapshot ?? null,
    appliedAtUtc: row.applied_from_template_at_utc ?? null,
    recordedAtUtc: row.recorded_at_utc,
  };
}

/**
 * Shared atomic helper inside an active SQLite transaction ensuring manual salary
 * configurations and template-applied assignments follow identical Feature 5 validation,
 * version-closing, provenance recording, and finalized-payroll safety rules.
 */
export async function applySalaryStructureMutationInTx(
  conn: SQLiteConnection,
  scope: TenantScope,
  now: string,
  params: {
    salaryStructureId: string;
    historyId: string;
    input: NormalizedSalaryStructureInput;
  }
): Promise<UpsertSalaryStructureResult> {
  const empRow = await conn.getFirstAsync<{
    id: string;
    employee_code: string;
    full_name: string;
    role_title: string | null;
    status: EmployeeStatus;
    joining_date: string;
    exit_date: string | null;
  }>(
    `SELECT id, employee_code, full_name, role_title, status, joining_date, exit_date
     FROM employees
     WHERE id = ? AND business_id = ? AND owner_id = ?;`,
    [params.input.employeeId, scope.businessId, scope.ownerId]
  );
  if (!empRow) {
    throw new DomainRuleError('Employee not found in the active business workspace.');
  }

  const existing = await conn.getFirstAsync<SalaryStructureDbRow>(
    `SELECT * FROM salary_structures
     WHERE business_id = ? AND employee_id = ?;`,
    [scope.businessId, params.input.employeeId]
  );

  const finalizedRow = await conn.getFirstAsync<{ max_end_date: string | null }>(
    `SELECT MAX(pp.period_end_date) AS max_end_date
     FROM payroll_items pi
     INNER JOIN payroll_periods pp
       ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
     WHERE pi.business_id = ?
       AND pi.employee_id = ?
       AND pp.owner_id = ?
       AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
       AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID');`,
    [scope.businessId, params.input.employeeId, scope.ownerId]
  );
  const latestFinalizedPeriodEndDate = (finalizedRow?.max_end_date ?? null) as BusinessDate | null;

  assertSalaryMutationAllowed({
    employee: { status: empRow.status, fullName: empRow.full_name },
    previousEffectiveFromDate: existing
      ? (existing.effective_from_date as BusinessDate)
      : null,
    latestFinalizedPeriodEndDate,
    newEffectiveFromDate: params.input.effectiveFromDate,
  });

  if (!existing) {
    await conn.runAsync(
      `INSERT INTO salary_structures (
        id, business_id, employee_id, salary_type, base_amount_paise,
        allowances_paise, standard_deductions_paise, half_day_ratio_bps,
        overtime_rate_type, overtime_rate_value, proration_basis, standard_work_minutes_per_day,
        effective_from_date, current_version,
        source_template_id, source_template_version, source_template_name_snapshot, applied_from_template_at_utc,
        created_at_utc, updated_at_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?);`,
      [
        params.salaryStructureId,
        scope.businessId,
        params.input.employeeId,
        params.input.salaryType,
        params.input.baseAmountPaise,
        params.input.allowancesPaise,
        params.input.standardDeductionsPaise,
        params.input.halfDayRatioBps,
        params.input.overtimeRateType,
        params.input.overtimeRateValue,
        params.input.prorationBasis,
        params.input.standardWorkMinutesPerDay,
        params.input.effectiveFromDate,
        params.input.sourceTemplateId,
        params.input.sourceTemplateVersion,
        params.input.sourceTemplateName,
        params.input.appliedAtUtc,
        now,
        now,
      ]
    );

    await conn.runAsync(
      `INSERT INTO salary_structure_history (
        id, business_id, employee_id, salary_structure_id, version_number,
        salary_type, base_amount_paise, allowances_paise, standard_deductions_paise,
        half_day_ratio_bps, overtime_rate_type, overtime_rate_value, proration_basis,
        standard_work_minutes_per_day, effective_from_date, effective_to_date,
        source_template_id, source_template_version, source_template_name_snapshot, applied_from_template_at_utc,
        recorded_at_utc
      ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?);`,
      [
        params.historyId,
        scope.businessId,
        params.input.employeeId,
        params.salaryStructureId,
        params.input.salaryType,
        params.input.baseAmountPaise,
        params.input.allowancesPaise,
        params.input.standardDeductionsPaise,
        params.input.halfDayRatioBps,
        params.input.overtimeRateType,
        params.input.overtimeRateValue,
        params.input.prorationBasis,
        params.input.standardWorkMinutesPerDay,
        params.input.effectiveFromDate,
        params.input.sourceTemplateId,
        params.input.sourceTemplateVersion,
        params.input.sourceTemplateName,
        params.input.appliedAtUtc,
        now,
      ]
    );

    const [structureRow, historyRow] = await Promise.all([
      conn.getFirstAsync<SalaryStructureDbRow>(
        `SELECT * FROM salary_structures WHERE id = ? AND business_id = ?;`,
        [params.salaryStructureId, scope.businessId]
      ),
      conn.getFirstAsync<SalaryHistoryDbRow>(
        `SELECT * FROM salary_structure_history WHERE id = ? AND business_id = ?;`,
        [params.historyId, scope.businessId]
      ),
    ]);

    if (!structureRow || !historyRow) {
      throw new ValidationError('Newly created salary structure could not be loaded.');
    }

    return {
      structure: mapSalaryStructureRow(structureRow),
      revision: mapSalaryHistoryRow(historyRow),
      isRevision: false,
    };
  }

  const previousVersion = existing.current_version;
  const nextVersion = previousVersion + 1;
  const previousEffectiveToDate = shiftBusinessDateByDays(params.input.effectiveFromDate, -1);

  await conn.runAsync(
    `UPDATE salary_structure_history
     SET effective_to_date = ?
     WHERE business_id = ? AND employee_id = ? AND version_number = ?;`,
    [previousEffectiveToDate, scope.businessId, params.input.employeeId, previousVersion]
  );

  await conn.runAsync(
    `INSERT INTO salary_structure_history (
      id, business_id, employee_id, salary_structure_id, version_number,
      salary_type, base_amount_paise, allowances_paise, standard_deductions_paise,
      half_day_ratio_bps, overtime_rate_type, overtime_rate_value, proration_basis,
      standard_work_minutes_per_day, effective_from_date, effective_to_date,
      source_template_id, source_template_version, source_template_name_snapshot, applied_from_template_at_utc,
      recorded_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?);`,
    [
      params.historyId,
      scope.businessId,
      params.input.employeeId,
      existing.id,
      nextVersion,
      params.input.salaryType,
      params.input.baseAmountPaise,
      params.input.allowancesPaise,
      params.input.standardDeductionsPaise,
      params.input.halfDayRatioBps,
      params.input.overtimeRateType,
      params.input.overtimeRateValue,
      params.input.prorationBasis,
      params.input.standardWorkMinutesPerDay,
      params.input.effectiveFromDate,
      params.input.sourceTemplateId,
      params.input.sourceTemplateVersion,
      params.input.sourceTemplateName,
      params.input.appliedAtUtc,
      now,
    ]
  );

  await conn.runAsync(
    `UPDATE salary_structures
     SET salary_type = ?,
         base_amount_paise = ?,
         allowances_paise = ?,
         standard_deductions_paise = ?,
         half_day_ratio_bps = ?,
         overtime_rate_type = ?,
         overtime_rate_value = ?,
         proration_basis = ?,
         standard_work_minutes_per_day = ?,
         effective_from_date = ?,
         current_version = ?,
         source_template_id = ?,
         source_template_version = ?,
         source_template_name_snapshot = ?,
         applied_from_template_at_utc = ?,
         updated_at_utc = ?
     WHERE id = ? AND business_id = ?;`,
    [
      params.input.salaryType,
      params.input.baseAmountPaise,
      params.input.allowancesPaise,
      params.input.standardDeductionsPaise,
      params.input.halfDayRatioBps,
      params.input.overtimeRateType,
      params.input.overtimeRateValue,
      params.input.prorationBasis,
      params.input.standardWorkMinutesPerDay,
      params.input.effectiveFromDate,
      nextVersion,
      params.input.sourceTemplateId,
      params.input.sourceTemplateVersion,
      params.input.sourceTemplateName,
      params.input.appliedAtUtc,
      now,
      existing.id,
      scope.businessId,
    ]
  );

  const [structureRow, historyRow] = await Promise.all([
    conn.getFirstAsync<SalaryStructureDbRow>(
      `SELECT * FROM salary_structures WHERE id = ? AND business_id = ?;`,
      [existing.id, scope.businessId]
    ),
    conn.getFirstAsync<SalaryHistoryDbRow>(
      `SELECT * FROM salary_structure_history WHERE id = ? AND business_id = ?;`,
      [params.historyId, scope.businessId]
    ),
  ]);

  if (!structureRow || !historyRow) {
    throw new ValidationError('Revised salary structure could not be loaded.');
  }

  return {
    structure: mapSalaryStructureRow(structureRow),
    revision: mapSalaryHistoryRow(historyRow),
    isRevision: true,
  };
}

export class SQLiteSalaryStructureRepository implements SalaryStructureRepository {
  constructor(
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly utcNow: () => string = () => new Date().toISOString()
  ) {}

  private async loadBusinessStatus(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<{ isArchived: boolean }> {
    const biz = await conn.getFirstAsync<{ status: 'ACTIVE' | 'ARCHIVED' }>(
      `SELECT status FROM businesses WHERE id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    if (!biz) {
      throw new DomainRuleError('Active business does not belong to the active owner.');
    }
    return { isArchived: biz.status === 'ARCHIVED' };
  }

  private async loadEmployeeInScope(
    conn: SQLiteConnection,
    scope: TenantScope,
    employeeId: string
  ): Promise<SalaryEmployeeSummary> {
    const row = await conn.getFirstAsync<{
      id: string;
      employee_code: string;
      full_name: string;
      role_title: string | null;
      status: EmployeeStatus;
      joining_date: string;
      exit_date: string | null;
    }>(
      `SELECT id, employee_code, full_name, role_title, status, joining_date, exit_date
       FROM employees
       WHERE id = ? AND business_id = ? AND owner_id = ?;`,
      [employeeId, scope.businessId, scope.ownerId]
    );
    if (!row) {
      throw new DomainRuleError('Employee not found in the active business workspace.');
    }
    return {
      id: row.id,
      employeeCode: row.employee_code,
      fullName: row.full_name,
      roleTitle: row.role_title,
      status: row.status,
      joiningDate: row.joining_date as BusinessDate,
      exitDate: (row.exit_date ?? null) as BusinessDate | null,
    };
  }

  private async findLatestFinalizedPeriodEndDate(
    conn: SQLiteConnection,
    scope: TenantScope,
    employeeId: string
  ): Promise<BusinessDate | null> {
    const row = await conn.getFirstAsync<{ max_end_date: string | null }>(
      `SELECT MAX(pp.period_end_date) AS max_end_date
       FROM payroll_items pi
       INNER JOIN payroll_periods pp
         ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
       WHERE pi.business_id = ?
         AND pi.employee_id = ?
         AND pp.owner_id = ?
         AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
         AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID');`,
      [scope.businessId, employeeId, scope.ownerId]
    );
    return (row?.max_end_date ?? null) as BusinessDate | null;
  }

  async getEmployeeSalaryOverview(
    rawScope: TenantScope,
    employeeId: string
  ): Promise<EmployeeSalaryOverview> {
    const scope = assertValidTenantScope(rawScope);
    const { isArchived } = await this.loadBusinessStatus(this.db, scope);
    const employee = await this.loadEmployeeInScope(this.db, scope, employeeId);

    const [currentRow, historyRows, latestFinalizedPeriodEndDate] = await Promise.all([
      this.db.getFirstAsync<SalaryStructureDbRow>(
        `SELECT * FROM salary_structures
         WHERE business_id = ? AND employee_id = ?;`,
        [scope.businessId, employeeId]
      ),
      this.db.getAllAsync<SalaryHistoryDbRow>(
        `SELECT * FROM salary_structure_history
         WHERE business_id = ? AND employee_id = ?
         ORDER BY version_number DESC;`,
        [scope.businessId, employeeId]
      ),
      this.findLatestFinalizedPeriodEndDate(this.db, scope, employeeId),
    ]);

    return {
      employee,
      isArchivedBusiness: isArchived,
      currentStructure: currentRow ? mapSalaryStructureRow(currentRow) : null,
      history: historyRows.map(mapSalaryHistoryRow),
      latestFinalizedPeriodEndDate,
    };
  }

  async listEmployeeSalaryDirectory(
    rawScope: TenantScope
  ): Promise<EmployeeSalaryDirectoryResult> {
    const scope = assertValidTenantScope(rawScope);
    const { isArchived } = await this.loadBusinessStatus(this.db, scope);

    const [empRows, structRows, revCounts] = await Promise.all([
      this.db.getAllAsync<{
        id: string;
        employee_code: string;
        full_name: string;
        role_title: string | null;
        status: EmployeeStatus;
        joining_date: string;
        exit_date: string | null;
      }>(
        `SELECT id, employee_code, full_name, role_title, status, joining_date, exit_date
         FROM employees
         WHERE business_id = ? AND owner_id = ?
         ORDER BY CASE status WHEN 'ACTIVE' THEN 0 ELSE 1 END, full_name ASC;`,
        [scope.businessId, scope.ownerId]
      ),
      this.db.getAllAsync<SalaryStructureDbRow>(
        `SELECT * FROM salary_structures WHERE business_id = ?;`,
        [scope.businessId]
      ),
      this.db.getAllAsync<{ employee_id: string; cnt: number }>(
        `SELECT employee_id, COUNT(*) AS cnt
         FROM salary_structure_history
         WHERE business_id = ?
         GROUP BY employee_id;`,
        [scope.businessId]
      ),
    ]);

    const structByEmp = new Map(structRows.map((row) => [row.employee_id, mapSalaryStructureRow(row)]));
    const countByEmp = new Map(revCounts.map((row) => [row.employee_id, Number(row.cnt)]));

    const items: EmployeeSalaryDirectoryEntry[] = empRows.map((row) => ({
      employee: {
        id: row.id,
        employeeCode: row.employee_code,
        fullName: row.full_name,
        roleTitle: row.role_title,
        status: row.status,
        joiningDate: row.joining_date as BusinessDate,
        exitDate: (row.exit_date ?? null) as BusinessDate | null,
      },
      currentStructure: structByEmp.get(row.id) ?? null,
      revisionCount: countByEmp.get(row.id) ?? 0,
    }));

    return {
      isArchivedBusiness: isArchived,
      items,
    };
  }

  async getCurrentSalaryStructure(
    rawScope: TenantScope,
    employeeId: string
  ): Promise<SalaryStructureRecord | null> {
    const scope = assertValidTenantScope(rawScope);
    await this.loadBusinessStatus(this.db, scope);
    await this.loadEmployeeInScope(this.db, scope, employeeId);

    const row = await this.db.getFirstAsync<SalaryStructureDbRow>(
      `SELECT * FROM salary_structures
       WHERE business_id = ? AND employee_id = ?;`,
      [scope.businessId, employeeId]
    );
    return row ? mapSalaryStructureRow(row) : null;
  }

  async getSalaryRevisionHistory(
    rawScope: TenantScope,
    employeeId: string
  ): Promise<SalaryStructureHistoryRecord[]> {
    const scope = assertValidTenantScope(rawScope);
    await this.loadBusinessStatus(this.db, scope);
    await this.loadEmployeeInScope(this.db, scope, employeeId);

    const rows = await this.db.getAllAsync<SalaryHistoryDbRow>(
      `SELECT * FROM salary_structure_history
       WHERE business_id = ? AND employee_id = ?
       ORDER BY version_number DESC;`,
      [scope.businessId, employeeId]
    );
    return rows.map(mapSalaryHistoryRow);
  }

  async getSalaryEffectiveOnDate(
    rawScope: TenantScope,
    employeeId: string,
    businessDate: BusinessDate
  ): Promise<SalaryStructureHistoryRecord | null> {
    const scope = assertValidTenantScope(rawScope);
    await this.loadBusinessStatus(this.db, scope);
    await this.loadEmployeeInScope(this.db, scope, employeeId);

    const row = await this.db.getFirstAsync<SalaryHistoryDbRow>(
      `SELECT * FROM salary_structure_history
       WHERE business_id = ?
         AND employee_id = ?
         AND effective_from_date <= ?
         AND (effective_to_date IS NULL OR effective_to_date >= ?)
       ORDER BY version_number DESC
       LIMIT 1;`,
      [scope.businessId, employeeId, businessDate, businessDate]
    );
    return row ? mapSalaryHistoryRow(row) : null;
  }

  async upsertSalaryStructure(
    rawScope: TenantScope,
    params: {
      salaryStructureId: string;
      historyId: string;
      input: NormalizedSalaryStructureInput;
    }
  ): Promise<UpsertSalaryStructureResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      const { isArchived } = await this.loadBusinessStatus(conn, scope);
      if (isArchived) {
        throw new DomainRuleError(
          'Archived businesses are read-only (OD-001). Salary configurations cannot be created or revised.'
        );
      }
      return applySalaryStructureMutationInTx(conn, scope, now, params);
    });
  }
}
