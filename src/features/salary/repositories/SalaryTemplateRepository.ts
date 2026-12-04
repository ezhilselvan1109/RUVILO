import type { BusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SQLiteConnection } from '@database/types';
import type { EmployeeStatus } from '@features/employees/domain/employeePolicy';
import type { OvertimeRateType, ProrationBasis, SalaryType } from '../domain/salaryPolicy';
import type {
  BatchTemplateApplyResult,
  NormalizedSalaryTemplateInput,
  SalaryTemplateDetails,
  SalaryTemplateListItem,
  SalaryTemplateRecord,
  SalaryTemplateStatus,
  TemplateAssignmentCandidate,
} from '../domain/salaryTemplatePolicy';
import {
  applySalaryStructureMutationInTx,
  mapSalaryStructureRow,
  type SalaryStructureDbRow,
} from './SalaryStructureRepository';

interface SalaryTemplateDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  template_name: string;
  description: string | null;
  current_version: number;
  salary_type: SalaryType;
  base_salary_paise: number;
  allowances_paise: number;
  standard_deductions_paise: number;
  proration_method: ProrationBasis;
  half_day_ratio_bps: number;
  overtime_rate_type: OvertimeRateType;
  overtime_rate_value: number;
  standard_work_minutes_per_day: number;
  status: SalaryTemplateStatus;
  created_at_utc: string;
  updated_at_utc: string;
  archived_at_utc: string | null;
}

export interface ListSalaryTemplatesFilter {
  includeArchived?: boolean;
  searchQuery?: string;
}

export interface BatchTemplateAssignmentItem {
  employeeId: string;
  salaryStructureId: string;
  historyId: string;
}

export interface SalaryTemplateRepository {
  listTemplates(
    scope: TenantScope,
    filter?: ListSalaryTemplatesFilter
  ): Promise<{ isArchivedBusiness: boolean; items: SalaryTemplateListItem[] }>;
  getTemplateDetails(scope: TenantScope, templateId: string): Promise<SalaryTemplateDetails>;
  createTemplate(
    scope: TenantScope,
    params: { templateId: string; input: NormalizedSalaryTemplateInput }
  ): Promise<SalaryTemplateRecord>;
  updateTemplate(
    scope: TenantScope,
    params: { templateId: string; input: NormalizedSalaryTemplateInput }
  ): Promise<SalaryTemplateRecord>;
  archiveTemplate(scope: TenantScope, templateId: string): Promise<SalaryTemplateRecord>;
  applyTemplateToEmployees(
    scope: TenantScope,
    params: {
      templateId: string;
      effectiveFromDate: BusinessDate;
      assignments: BatchTemplateAssignmentItem[];
    }
  ): Promise<BatchTemplateApplyResult>;
}

function mapTemplateRow(row: SalaryTemplateDbRow): SalaryTemplateRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    ownerId: row.owner_id,
    templateName: row.template_name,
    description: row.description,
    currentVersion: row.current_version,
    salaryType: row.salary_type,
    baseSalaryPaise: toMoneyPaise(row.base_salary_paise),
    allowancesPaise: toMoneyPaise(row.allowances_paise),
    standardDeductionsPaise: toMoneyPaise(row.standard_deductions_paise),
    prorationMethod: row.proration_method,
    halfDayRatioBps: row.half_day_ratio_bps,
    overtimeRateType: row.overtime_rate_type,
    overtimeRateValue: row.overtime_rate_value,
    standardWorkMinutesPerDay: row.standard_work_minutes_per_day ?? 480,
    status: row.status,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
    archivedAtUtc: row.archived_at_utc,
  };
}

function escapeLikePattern(query: string): string {
  return query.replace(/[\\%_]/g, '\\$&');
}

export class SQLiteSalaryTemplateRepository implements SalaryTemplateRepository {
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

  private async loadTemplateInScope(
    conn: SQLiteConnection,
    scope: TenantScope,
    templateId: string
  ): Promise<SalaryTemplateDbRow> {
    const row = await conn.getFirstAsync<SalaryTemplateDbRow>(
      `SELECT * FROM salary_templates
       WHERE id = ? AND business_id = ? AND owner_id = ?;`,
      [templateId, scope.businessId, scope.ownerId]
    );
    if (!row) {
      throw new DomainRuleError('Salary template not found in the active business workspace.');
    }
    return row;
  }

  async listTemplates(
    rawScope: TenantScope,
    filter?: ListSalaryTemplatesFilter
  ): Promise<{ isArchivedBusiness: boolean; items: SalaryTemplateListItem[] }> {
    const scope = assertValidTenantScope(rawScope);
    const { isArchived } = await this.loadBusinessStatus(this.db, scope);

    const includeArchived = filter?.includeArchived ?? true;
    const trimmedSearch = filter?.searchQuery?.trim() ?? '';

    const whereClauses = [`st.business_id = ?`, `st.owner_id = ?`];
    const params: Array<string | number> = [scope.businessId, scope.ownerId];

    if (!includeArchived) {
      whereClauses.push(`st.status = 'ACTIVE'`);
    }
    if (trimmedSearch.length > 0) {
      whereClauses.push(
        `(LOWER(st.template_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(st.description, '')) LIKE LOWER(?) ESCAPE '\\')`
      );
      const likeArg = `%${escapeLikePattern(trimmedSearch)}%`;
      params.push(likeArg, likeArg);
    }

    const rows = await this.db.getAllAsync<
      SalaryTemplateDbRow & {
        assigned_count: number;
        outdated_count: number;
        historical_customized_count: number;
      }
    >(
      `SELECT st.*,
              (
                SELECT COUNT(*)
                FROM salary_structures ss
                WHERE ss.business_id = st.business_id
                  AND ss.source_template_id = st.id
              ) AS assigned_count,
              (
                SELECT COUNT(*)
                FROM salary_structures ss
                WHERE ss.business_id = st.business_id
                  AND ss.source_template_id = st.id
                  AND COALESCE(ss.source_template_version, 0) < st.current_version
              ) AS outdated_count,
              (
                SELECT COUNT(DISTINCT ssh.employee_id)
                FROM salary_structure_history ssh
                LEFT JOIN salary_structures ss_cur
                  ON ss_cur.business_id = ssh.business_id
                 AND ss_cur.employee_id = ssh.employee_id
                WHERE ssh.business_id = st.business_id
                  AND ssh.source_template_id = st.id
                  AND (ss_cur.id IS NULL OR COALESCE(ss_cur.source_template_id, '') != st.id)
              ) AS historical_customized_count
       FROM salary_templates st
       WHERE ${whereClauses.join(' AND ')}
       ORDER BY CASE st.status WHEN 'ACTIVE' THEN 0 ELSE 1 END, LOWER(st.template_name) ASC;`,
      params
    );

    return {
      isArchivedBusiness: isArchived,
      items: rows.map((row) => ({
        template: mapTemplateRow(row),
        assignedEmployeeCount: Number(row.assigned_count ?? 0),
        outdatedAssignmentCount: Number(row.outdated_count ?? 0),
        historicalCustomizedCount: Number(row.historical_customized_count ?? 0),
      })),
    };
  }

  async getTemplateDetails(
    rawScope: TenantScope,
    templateId: string
  ): Promise<SalaryTemplateDetails> {
    const scope = assertValidTenantScope(rawScope);
    const { isArchived } = await this.loadBusinessStatus(this.db, scope);
    const tplRow = await this.loadTemplateInScope(this.db, scope, templateId);
    const template = mapTemplateRow(tplRow);

    const [empRows, structRows, finalizedRows, histUsageRows] = await Promise.all([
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
      this.db.getAllAsync<{ employee_id: string; max_end_date: string | null }>(
        `SELECT pi.employee_id, MAX(pp.period_end_date) AS max_end_date
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pi.business_id = ?
           AND pp.owner_id = ?
           AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
           AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
         GROUP BY pi.employee_id;`,
        [scope.businessId, scope.ownerId]
      ),
      this.db.getAllAsync<{ employee_id: string; last_version: number | null }>(
        `SELECT employee_id, MAX(source_template_version) AS last_version
         FROM salary_structure_history
         WHERE business_id = ? AND source_template_id = ?
         GROUP BY employee_id;`,
        [scope.businessId, template.id]
      ),
    ]);

    const structByEmp = new Map(structRows.map((row) => [row.employee_id, mapSalaryStructureRow(row)]));
    const finalizedByEmp = new Map(
      finalizedRows.map((row) => [row.employee_id, (row.max_end_date ?? null) as BusinessDate | null])
    );
    const histUsageByEmp = new Map(
      histUsageRows.map((row) => [row.employee_id, row.last_version ?? null])
    );

    let assignedEmployeeCount = 0;
    let outdatedAssignmentCount = 0;
    let historicalCustomizedCount = 0;

    const candidates: TemplateAssignmentCandidate[] = empRows.map((emp) => {
      const currentStructure = structByEmp.get(emp.id) ?? null;
      const usesThisTemplate = currentStructure?.sourceTemplateId === template.id;
      const isOutdatedTemplateVersion =
        usesThisTemplate && (currentStructure?.sourceTemplateVersion ?? 0) < template.currentVersion;
      const hasHistoricalTemplateUsage = histUsageByEmp.has(emp.id);
      const lastUsedTemplateVersion = histUsageByEmp.get(emp.id) ?? null;

      if (usesThisTemplate) {
        assignedEmployeeCount += 1;
        if (isOutdatedTemplateVersion) {
          outdatedAssignmentCount += 1;
        }
      } else if (hasHistoricalTemplateUsage) {
        historicalCustomizedCount += 1;
      }

      return {
        employee: {
          id: emp.id,
          employeeCode: emp.employee_code,
          fullName: emp.full_name,
          roleTitle: emp.role_title,
          status: emp.status,
          joiningDate: emp.joining_date as BusinessDate,
          exitDate: (emp.exit_date ?? null) as BusinessDate | null,
        },
        currentStructure,
        latestFinalizedPeriodEndDate: finalizedByEmp.get(emp.id) ?? null,
        usesThisTemplate,
        isOutdatedTemplateVersion,
        hasHistoricalTemplateUsage,
        lastUsedTemplateVersion,
      };
    });

    return {
      template,
      isArchivedBusiness: isArchived,
      assignedEmployeeCount,
      outdatedAssignmentCount,
      historicalCustomizedCount,
      candidates,
    };
  }

  async createTemplate(
    rawScope: TenantScope,
    params: { templateId: string; input: NormalizedSalaryTemplateInput }
  ): Promise<SalaryTemplateRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      const { isArchived } = await this.loadBusinessStatus(conn, scope);
      if (isArchived) {
        throw new DomainRuleError(
          'Archived businesses are read-only (OD-001). Salary templates cannot be created.'
        );
      }

      const duplicate = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM salary_templates
         WHERE business_id = ? AND LOWER(TRIM(template_name)) = LOWER(?);`,
        [scope.businessId, params.input.templateName]
      );
      if (duplicate) {
        throw new ValidationError(
          `A salary template named "${params.input.templateName}" already exists in this business.`
        );
      }

      await conn.runAsync(
        `INSERT INTO salary_templates (
          id, business_id, owner_id, template_name, description, current_version,
          salary_type, base_salary_paise, allowances_paise, standard_deductions_paise,
          proration_method, half_day_ratio_bps, overtime_rate_type, overtime_rate_value,
          standard_work_minutes_per_day, status, created_at_utc, updated_at_utc, archived_at_utc
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, NULL);`,
        [
          params.templateId,
          scope.businessId,
          scope.ownerId,
          params.input.templateName,
          params.input.description,
          params.input.salaryType,
          params.input.baseAmountPaise,
          params.input.allowancesPaise,
          params.input.standardDeductionsPaise,
          params.input.prorationBasis,
          params.input.halfDayRatioBps,
          params.input.overtimeRateType,
          params.input.overtimeRateValue,
          params.input.standardWorkMinutesPerDay,
          now,
          now,
        ]
      );

      const inserted = await conn.getFirstAsync<SalaryTemplateDbRow>(
        `SELECT * FROM salary_templates WHERE id = ? AND business_id = ?;`,
        [params.templateId, scope.businessId]
      );
      if (!inserted) {
        throw new ValidationError('Newly created salary template could not be loaded.');
      }
      return mapTemplateRow(inserted);
    });
  }

  async updateTemplate(
    rawScope: TenantScope,
    params: { templateId: string; input: NormalizedSalaryTemplateInput }
  ): Promise<SalaryTemplateRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      const { isArchived } = await this.loadBusinessStatus(conn, scope);
      if (isArchived) {
        throw new DomainRuleError(
          'Archived businesses are read-only (OD-001). Salary templates cannot be modified.'
        );
      }

      const existing = await this.loadTemplateInScope(conn, scope, params.templateId);
      if (existing.status === 'ARCHIVED') {
        throw new DomainRuleError('Archived salary templates cannot be edited.');
      }

      const duplicate = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM salary_templates
         WHERE business_id = ? AND id != ? AND LOWER(TRIM(template_name)) = LOWER(?);`,
        [scope.businessId, params.templateId, params.input.templateName]
      );
      if (duplicate) {
        throw new ValidationError(
          `Another salary template named "${params.input.templateName}" already exists in this business.`
        );
      }

      const nextVersion = existing.current_version + 1;

      // Important rule: editing a template ONLY updates salary_templates (+ increments version).
      // Assigned employees keep their independent salary_structures & salary_structure_history intact.
      await conn.runAsync(
        `UPDATE salary_templates
         SET template_name = ?,
             description = ?,
             current_version = ?,
             salary_type = ?,
             base_salary_paise = ?,
             allowances_paise = ?,
             standard_deductions_paise = ?,
             proration_method = ?,
             half_day_ratio_bps = ?,
             overtime_rate_type = ?,
             overtime_rate_value = ?,
             standard_work_minutes_per_day = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [
          params.input.templateName,
          params.input.description,
          nextVersion,
          params.input.salaryType,
          params.input.baseAmountPaise,
          params.input.allowancesPaise,
          params.input.standardDeductionsPaise,
          params.input.prorationBasis,
          params.input.halfDayRatioBps,
          params.input.overtimeRateType,
          params.input.overtimeRateValue,
          params.input.standardWorkMinutesPerDay,
          now,
          params.templateId,
          scope.businessId,
          scope.ownerId,
        ]
      );

      const updated = await conn.getFirstAsync<SalaryTemplateDbRow>(
        `SELECT * FROM salary_templates WHERE id = ? AND business_id = ?;`,
        [params.templateId, scope.businessId]
      );
      if (!updated) {
        throw new ValidationError('Updated salary template could not be loaded.');
      }
      return mapTemplateRow(updated);
    });
  }

  async archiveTemplate(
    rawScope: TenantScope,
    templateId: string
  ): Promise<SalaryTemplateRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      const { isArchived } = await this.loadBusinessStatus(conn, scope);
      if (isArchived) {
        throw new DomainRuleError(
          'Archived businesses are read-only (OD-001). Templates cannot be archived.'
        );
      }

      const existing = await this.loadTemplateInScope(conn, scope, templateId);
      if (existing.status === 'ARCHIVED') {
        throw new DomainRuleError(
          `Salary template "${existing.template_name}" is already archived.`
        );
      }

      await conn.runAsync(
        `UPDATE salary_templates
         SET status = 'ARCHIVED',
             archived_at_utc = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [now, now, templateId, scope.businessId, scope.ownerId]
      );

      const updated = await conn.getFirstAsync<SalaryTemplateDbRow>(
        `SELECT * FROM salary_templates WHERE id = ? AND business_id = ?;`,
        [templateId, scope.businessId]
      );
      if (!updated) {
        throw new ValidationError('Archived salary template could not be loaded.');
      }
      return mapTemplateRow(updated);
    });
  }

  async applyTemplateToEmployees(
    rawScope: TenantScope,
    params: {
      templateId: string;
      effectiveFromDate: BusinessDate;
      assignments: BatchTemplateAssignmentItem[];
    }
  ): Promise<BatchTemplateApplyResult> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    if (params.assignments.length === 0) {
      throw new ValidationError('Select at least one active employee to assign or apply this template.');
    }

    const seenIds = new Set<string>();
    for (const item of params.assignments) {
      if (seenIds.has(item.employeeId)) {
        throw new ValidationError('Duplicate employee selection detected in template batch.');
      }
      seenIds.add(item.employeeId);
    }

    return this.txManager.runInTransaction(async (conn) => {
      const { isArchived } = await this.loadBusinessStatus(conn, scope);
      if (isArchived) {
        throw new DomainRuleError(
          'Archived businesses are read-only (OD-001). Salary templates cannot be assigned.'
        );
      }

      const tplRow = await this.loadTemplateInScope(conn, scope, params.templateId);
      if (tplRow.status === 'ARCHIVED') {
        throw new DomainRuleError(
          `Archived template "${tplRow.template_name}" cannot be newly assigned or applied.`
        );
      }

      const template = mapTemplateRow(tplRow);
      const updatedStructures = [];

      for (const item of params.assignments) {
        const empLabelRow = await conn.getFirstAsync<{
          full_name: string;
          employee_code: string;
        }>(
          `SELECT full_name, employee_code FROM employees
           WHERE id = ? AND business_id = ? AND owner_id = ?;`,
          [item.employeeId, scope.businessId, scope.ownerId]
        );
        const empDisplay = empLabelRow
          ? `${empLabelRow.full_name} (${empLabelRow.employee_code})`
          : item.employeeId;

        try {
          const res = await applySalaryStructureMutationInTx(conn, scope, now, {
            salaryStructureId: item.salaryStructureId,
            historyId: item.historyId,
            input: {
              employeeId: item.employeeId,
              salaryType: template.salaryType,
              baseAmountPaise: template.baseSalaryPaise,
              allowancesPaise: template.allowancesPaise,
              standardDeductionsPaise: template.standardDeductionsPaise,
              halfDayRatioBps: template.halfDayRatioBps,
              overtimeRateType: template.overtimeRateType,
              overtimeRateValue: template.overtimeRateValue,
              prorationBasis: template.prorationMethod,
              standardWorkMinutesPerDay: template.standardWorkMinutesPerDay,
              effectiveFromDate: params.effectiveFromDate,
              sourceTemplateId: template.id,
              sourceTemplateVersion: template.currentVersion,
              sourceTemplateName: template.templateName,
              appliedAtUtc: now,
            },
          });
          updatedStructures.push(res.structure);
        } catch (err) {
          const detail = err instanceof Error ? err.message : 'Validation failed.';
          if (err instanceof DomainRuleError) {
            throw new DomainRuleError(`${empDisplay}: ${detail}`);
          }
          throw new ValidationError(`${empDisplay}: ${detail}`);
        }
      }

      return {
        template,
        appliedCount: updatedStructures.length,
        updatedStructures,
      };
    });
  }
}
