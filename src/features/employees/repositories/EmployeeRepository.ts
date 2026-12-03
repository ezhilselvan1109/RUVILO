import { nowUtcIso, type BusinessDate } from '@core/domain/BusinessDate';
import type { TenantScope } from '@core/domain/TenantScope';
import { assertValidTenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SQLiteConnection } from '@database/types';
import {
  formatAutoEmployeeCode,
  type EmployeeHistorySummary,
  type EmployeeProfileDetail,
  type EmployeeRecord,
  type EmployeeRosterCounts,
  type EmployeeStatus,
} from '../domain/employeePolicy';

interface EmployeeDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  employee_code: string;
  full_name: string;
  phone: string | null;
  role_title: string | null;
  joining_date: string;
  exit_date: string | null;
  status: EmployeeStatus;
  notes: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

export interface EmployeeListFilter {
  status?: 'ALL' | EmployeeStatus;
  searchQuery?: string;
}

export interface PersistNewEmployeeParams {
  id: string;
  fullName: string;
  employeeCode: string | null;
  phone: string | null;
  roleTitle: string | null;
  joiningDate: BusinessDate;
  notes: string | null;
}

export interface PersistUpdateEmployeeParams {
  employeeId: string;
  fullName: string;
  employeeCode: string;
  phone: string | null;
  roleTitle: string | null;
  joiningDate: BusinessDate;
  notes: string | null;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function mapEmployeeRow(row: EmployeeDbRow): EmployeeRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    ownerId: row.owner_id,
    employeeCode: row.employee_code,
    fullName: row.full_name,
    phone: row.phone,
    roleTitle: row.role_title,
    joiningDate: row.joining_date as BusinessDate,
    exitDate: (row.exit_date as BusinessDate | null) ?? null,
    status: row.status,
    notes: row.notes,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

export class SQLiteEmployeeRepository {
  constructor(
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly utcNow: () => string = () => nowUtcIso()
  ) {}

  private async assertBusinessWritable(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<void> {
    const biz = await conn.getFirstAsync<{ status: 'ACTIVE' | 'ARCHIVED' }>(
      `SELECT status FROM businesses WHERE id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    if (!biz) {
      throw new DomainRuleError('Active business does not belong to the active owner.');
    }
    if (biz.status === 'ARCHIVED') {
      throw new DomainRuleError('Archived businesses are read-only and cannot modify employees (OD-001).');
    }
  }

  private async resolveAutoEmployeeCode(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<string> {
    const existing = await conn.getAllAsync<{ employee_code: string }>(
      `SELECT employee_code FROM employees WHERE business_id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    const used = new Set(existing.map((r) => r.employee_code.toUpperCase()));
    let seq = existing.length + 1;
    while (used.has(formatAutoEmployeeCode(seq))) {
      seq += 1;
    }
    return formatAutoEmployeeCode(seq);
  }

  async suggestNextEmployeeCode(rawScope: TenantScope): Promise<string> {
    const scope = assertValidTenantScope(rawScope);
    return this.resolveAutoEmployeeCode(this.db, scope);
  }

  async createEmployee(
    rawScope: TenantScope,
    params: PersistNewEmployeeParams
  ): Promise<EmployeeRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessWritable(conn, scope);

      const maxAttempts = params.employeeCode ? 1 : 3;
      let lastError: unknown;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const code = params.employeeCode ?? (await this.resolveAutoEmployeeCode(conn, scope));
        const dup = await conn.getFirstAsync<{ id: string }>(
          `SELECT id FROM employees WHERE business_id = ? AND employee_code = ?;`,
          [scope.businessId, code]
        );
        if (dup) {
          if (params.employeeCode) {
            throw new DomainRuleError(
              `Employee code "${code}" is already assigned within this business.`
            );
          }
          continue;
        }

        try {
          await conn.runAsync(
            `INSERT INTO employees (
              id, business_id, owner_id, employee_code, full_name, phone, role_title,
              joining_date, exit_date, status, notes, created_at_utc, updated_at_utc
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'ACTIVE', ?, ?, ?);`,
            [
              params.id,
              scope.businessId,
              scope.ownerId,
              code,
              params.fullName,
              params.phone,
              params.roleTitle,
              params.joiningDate,
              params.notes,
              now,
              now,
            ]
          );

          const created = await conn.getFirstAsync<EmployeeDbRow>(
            `SELECT * FROM employees WHERE id = ? AND business_id = ? AND owner_id = ?;`,
            [params.id, scope.businessId, scope.ownerId]
          );
          if (!created) {
            throw new ValidationError('Newly created employee record could not be loaded.');
          }
          return mapEmployeeRow(created);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.toUpperCase().includes('UNIQUE') && params.employeeCode) {
            throw new DomainRuleError(
              `Employee code "${code}" is already assigned within this business.`
            );
          }
          lastError = err;
          if (!msg.toUpperCase().includes('UNIQUE')) {
            throw err;
          }
        }
      }

      throw lastError instanceof Error
        ? lastError
        : new DomainRuleError('Unable to allocate a unique employee code cleanly.');
    });
  }

  async updateEmployee(
    rawScope: TenantScope,
    params: PersistUpdateEmployeeParams
  ): Promise<EmployeeRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    await this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessWritable(conn, scope);

      const current = await conn.getFirstAsync<EmployeeDbRow>(
        `SELECT * FROM employees WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [params.employeeId, scope.businessId, scope.ownerId]
      );
      if (!current) {
        throw new DomainRuleError('Employee not found in the active business workspace.');
      }

      if (current.exit_date && current.exit_date < params.joiningDate) {
        throw new DomainRuleError(
          `Joining date (${params.joiningDate}) cannot be later than recorded exit date (${current.exit_date}).`
        );
      }

      if (current.joining_date !== params.joiningDate) {
        const finalizedConflict = await conn.getFirstAsync<{ period_start_date: string }>(
          `SELECT p.period_start_date
           FROM payroll_items pi
           INNER JOIN payroll_periods p
             ON p.id = pi.payroll_period_id AND p.business_id = pi.business_id
           WHERE pi.employee_id = ?
             AND pi.business_id = ?
             AND p.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
             AND p.period_end_date < ?
           LIMIT 1;`,
          [params.employeeId, scope.businessId, params.joiningDate]
        );
        if (finalizedConflict) {
          throw new DomainRuleError(
            'Joining date cannot be moved later across an already finalized historical payroll period.'
          );
        }
      }

      const dup = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM employees
         WHERE business_id = ? AND employee_code = ? AND id <> ?;`,
        [scope.businessId, params.employeeCode, params.employeeId]
      );
      if (dup) {
        throw new DomainRuleError(
          `Employee code "${params.employeeCode}" is already used by another employee in this business.`
        );
      }

      await conn.runAsync(
        `UPDATE employees
         SET employee_code = ?,
             full_name = ?,
             phone = ?,
             role_title = ?,
             joining_date = ?,
             notes = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [
          params.employeeCode,
          params.fullName,
          params.phone,
          params.roleTitle,
          params.joiningDate,
          params.notes,
          now,
          params.employeeId,
          scope.businessId,
          scope.ownerId,
        ]
      );
    });

    const updated = await this.findById(scope, params.employeeId);
    if (!updated) {
      throw new ValidationError('Updated employee record could not be loaded.');
    }
    return updated;
  }

  async setEmployeeStatus(
    rawScope: TenantScope,
    params: {
      employeeId: string;
      status: EmployeeStatus;
      exitDate: BusinessDate | null;
    }
  ): Promise<EmployeeRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessWritable(conn, scope);

      const current = await conn.getFirstAsync<EmployeeDbRow>(
        `SELECT * FROM employees WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [params.employeeId, scope.businessId, scope.ownerId]
      );
      if (!current) {
        throw new DomainRuleError('Employee not found in the active business workspace.');
      }

      if (params.status === 'INACTIVE' && current.status === 'INACTIVE') {
        throw new DomainRuleError('Employee is already inactive.');
      }
      if (params.status === 'ACTIVE' && current.status === 'ACTIVE') {
        throw new DomainRuleError('Employee is already active.');
      }

      if (params.status === 'INACTIVE' && params.exitDate && params.exitDate < current.joining_date) {
        throw new ValidationError(
          `Exit date (${params.exitDate}) cannot be earlier than joining date (${current.joining_date}).`
        );
      }

      await conn.runAsync(
        `UPDATE employees
         SET status = ?,
             exit_date = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [
          params.status,
          params.status === 'INACTIVE' ? params.exitDate : null,
          now,
          params.employeeId,
          scope.businessId,
          scope.ownerId,
        ]
      );

      const updated = await conn.getFirstAsync<EmployeeDbRow>(
        `SELECT * FROM employees WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [params.employeeId, scope.businessId, scope.ownerId]
      );
      if (!updated) {
        throw new ValidationError('Employee record could not be loaded after status update.');
      }
      return mapEmployeeRow(updated);
    });
  }

  async findById(rawScope: TenantScope, employeeId: string): Promise<EmployeeRecord | null> {
    const scope = assertValidTenantScope(rawScope);
    const row = await this.db.getFirstAsync<EmployeeDbRow>(
      `SELECT * FROM employees
       WHERE id = ? AND business_id = ? AND owner_id = ?;`,
      [employeeId, scope.businessId, scope.ownerId]
    );
    return row ? mapEmployeeRow(row) : null;
  }

  async listEmployees(
    rawScope: TenantScope,
    filter: EmployeeListFilter = {}
  ): Promise<EmployeeRecord[]> {
    const scope = assertValidTenantScope(rawScope);
    const clauses: string[] = ['business_id = ?', 'owner_id = ?'];
    const params: (string | number | null)[] = [scope.businessId, scope.ownerId];

    if (filter.status && filter.status !== 'ALL') {
      clauses.push('status = ?');
      params.push(filter.status);
    }

    const search = filter.searchQuery?.trim();
    if (search) {
      const pattern = `%${escapeLikePattern(search)}%`;
      clauses.push(
        `(full_name LIKE ? ESCAPE '\\' OR employee_code LIKE ? ESCAPE '\\' OR COALESCE(role_title, '') LIKE ? ESCAPE '\\' OR COALESCE(phone, '') LIKE ? ESCAPE '\\')`
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const rows = await this.db.getAllAsync<EmployeeDbRow>(
      `SELECT * FROM employees
       WHERE ${clauses.join(' AND ')}
       ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END,
                LOWER(full_name) ASC,
                employee_code ASC;`,
      params
    );
    return rows.map(mapEmployeeRow);
  }

  async getRosterCounts(rawScope: TenantScope): Promise<EmployeeRosterCounts> {
    const scope = assertValidTenantScope(rawScope);
    const row = await this.db.getFirstAsync<{
      total: number;
      active: number | null;
      inactive: number | null;
    }>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active,
              SUM(CASE WHEN status = 'INACTIVE' THEN 1 ELSE 0 END) AS inactive
       FROM employees
       WHERE business_id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    return {
      total: row?.total ?? 0,
      active: row?.active ?? 0,
      inactive: row?.inactive ?? 0,
    };
  }

  async getEmployeeDetail(
    rawScope: TenantScope,
    employeeId: string
  ): Promise<EmployeeProfileDetail | null> {
    const scope = assertValidTenantScope(rawScope);
    const employee = await this.findById(scope, employeeId);
    if (!employee) {
      return null;
    }

    const [attRow, salRow, advRow, payRow] = await Promise.all([
      this.db.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM attendance WHERE employee_id = ? AND business_id = ?;`,
        [employeeId, scope.businessId]
      ),
      this.db.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM salary_structure_history WHERE employee_id = ? AND business_id = ?;`,
        [employeeId, scope.businessId]
      ),
      this.db.getFirstAsync<{ cnt: number; outstanding: number | null }>(
        `SELECT COUNT(*) AS cnt,
                COALESCE(SUM(outstanding_paise), 0) AS outstanding
         FROM salary_advances
         WHERE employee_id = ?
           AND business_id = ?
           AND status IN ('CREATED', 'PARTIALLY_REPAID')
           AND outstanding_paise > 0;`,
        [employeeId, scope.businessId]
      ),
      this.db.getFirstAsync<{ total: number; finalized: number | null }>(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID') THEN 1 ELSE 0 END) AS finalized
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pi.employee_id = ? AND pi.business_id = ?;`,
        [employeeId, scope.businessId]
      ),
    ]);

    const history: EmployeeHistorySummary = {
      attendanceCount: attRow?.cnt ?? 0,
      salaryStructureCount: salRow?.cnt ?? 0,
      openAdvanceCount: advRow?.cnt ?? 0,
      openAdvanceTotalPaise: advRow?.outstanding ?? 0,
      payrollItemCount: payRow?.total ?? 0,
      finalizedPayrollCount: payRow?.finalized ?? 0,
    };

    return { employee, history };
  }
}
