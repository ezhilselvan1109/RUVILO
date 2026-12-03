import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { DomainRuleError } from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  validateCreateEmployeeInput,
  validateExitDateAgainstJoining,
  validateUpdateEmployeeInput,
  type CreateEmployeeInput,
  type EmployeeProfileDetail,
  type EmployeeRecord,
  type EmployeeRosterCounts,
  type UpdateEmployeeInput,
} from '../domain/employeePolicy';
import type {
  EmployeeListFilter,
  SQLiteEmployeeRepository,
} from '../repositories/EmployeeRepository';

export class EmployeeUseCases {
  constructor(
    private readonly employeeRepo: SQLiteEmployeeRepository,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  async listEmployees(filter: EmployeeListFilter = {}): Promise<EmployeeRecord[]> {
    const scope = SessionGuard.requireTenantScope();
    return this.employeeRepo.listEmployees(scope, filter);
  }

  async getRosterCounts(): Promise<EmployeeRosterCounts> {
    const scope = SessionGuard.requireTenantScope();
    return this.employeeRepo.getRosterCounts(scope);
  }

  async suggestNextEmployeeCode(): Promise<string> {
    const scope = SessionGuard.requireTenantScope();
    return this.employeeRepo.suggestNextEmployeeCode(scope);
  }

  async getEmployeeDetail(employeeId: string): Promise<EmployeeProfileDetail> {
    const scope = SessionGuard.requireTenantScope();
    const detail = await this.employeeRepo.getEmployeeDetail(scope, employeeId);
    if (!detail) {
      throw new DomainRuleError('Employee not found in the active business workspace.');
    }
    return detail;
  }

  async createEmployee(input: CreateEmployeeInput): Promise<EmployeeRecord> {
    const scope = SessionGuard.requireTenantScope();
    const validated = validateCreateEmployeeInput(input);
    const id = generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);

    return this.employeeRepo.createEmployee(scope, {
      id,
      fullName: validated.fullName,
      employeeCode: validated.employeeCode,
      phone: validated.phone,
      roleTitle: validated.roleTitle,
      joiningDate: validated.joiningDate,
      notes: validated.notes,
    });
  }

  async updateEmployee(input: UpdateEmployeeInput): Promise<EmployeeRecord> {
    const scope = SessionGuard.requireTenantScope();
    const validated = validateUpdateEmployeeInput(input);

    return this.employeeRepo.updateEmployee(scope, {
      employeeId: validated.employeeId,
      fullName: validated.fullName,
      employeeCode: validated.employeeCode,
      phone: validated.phone,
      roleTitle: validated.roleTitle,
      joiningDate: validated.joiningDate,
      notes: validated.notes,
    });
  }

  async deactivateEmployee(
    employeeId: string,
    exitDateRaw?: string | null
  ): Promise<EmployeeRecord> {
    const scope = SessionGuard.requireTenantScope();
    const current = await this.employeeRepo.findById(scope, employeeId);
    if (!current) {
      throw new DomainRuleError('Employee not found in the active business workspace.');
    }

    const effectiveExitInput =
      exitDateRaw !== undefined
        ? exitDateRaw
        : todayLocalBusinessDate() >= current.joiningDate
          ? todayLocalBusinessDate()
          : current.joiningDate;
    const validatedExit = validateExitDateAgainstJoining(current.joiningDate, effectiveExitInput);

    return this.employeeRepo.setEmployeeStatus(scope, {
      employeeId,
      status: 'INACTIVE',
      exitDate: validatedExit,
    });
  }

  async reactivateEmployee(employeeId: string): Promise<EmployeeRecord> {
    const scope = SessionGuard.requireTenantScope();
    return this.employeeRepo.setEmployeeStatus(scope, {
      employeeId,
      status: 'ACTIVE',
      exitDate: null,
    });
  }
}
