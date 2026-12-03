import { parseBusinessDate, type BusinessDate } from '@core/domain/BusinessDate';
import { SessionGuard } from '@core/session/SessionGuard';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  validateSalaryStructureInput,
  type EmployeeSalaryDirectoryResult,
  type EmployeeSalaryOverview,
  type SalaryStructureHistoryRecord,
  type SalaryStructureInput,
} from '../domain/salaryPolicy';
import type {
  SalaryStructureRepository,
  UpsertSalaryStructureResult,
} from '../repositories/SalaryStructureRepository';

export class SalaryUseCases {
  constructor(
    private readonly salaryRepo: SalaryStructureRepository,
    private readonly random16?: () => Promise<Uint8Array> | Uint8Array
  ) {}

  private async nextUuid(): Promise<string> {
    if (this.random16) {
      return generateUuidV4(await this.random16());
    }
    return generateUuidV4();
  }

  async getEmployeeSalaryOverview(employeeId: string): Promise<EmployeeSalaryOverview> {
    const scope = SessionGuard.requireTenantScope();
    return this.salaryRepo.getEmployeeSalaryOverview(scope, employeeId);
  }

  async listEmployeeSalaryDirectory(): Promise<EmployeeSalaryDirectoryResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.salaryRepo.listEmployeeSalaryDirectory(scope);
  }

  async getSalaryRevisionHistory(employeeId: string): Promise<SalaryStructureHistoryRecord[]> {
    const scope = SessionGuard.requireTenantScope();
    return this.salaryRepo.getSalaryRevisionHistory(scope, employeeId);
  }

  async getEffectiveSalaryForDate(
    employeeId: string,
    businessDateRaw: string
  ): Promise<SalaryStructureHistoryRecord | null> {
    const scope = SessionGuard.requireTenantScope();
    const businessDate: BusinessDate = parseBusinessDate(businessDateRaw.trim());
    return this.salaryRepo.getSalaryEffectiveOnDate(scope, employeeId, businessDate);
  }

  async upsertSalaryStructure(
    input: SalaryStructureInput
  ): Promise<UpsertSalaryStructureResult> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateSalaryStructureInput(input);
    const [salaryStructureId, historyId] = await Promise.all([
      this.nextUuid(),
      this.nextUuid(),
    ]);
    return this.salaryRepo.upsertSalaryStructure(scope, {
      salaryStructureId,
      historyId,
      input: normalized,
    });
  }
}
