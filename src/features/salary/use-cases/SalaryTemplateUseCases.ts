import { parseBusinessDate } from '@core/domain/BusinessDate';
import { SessionGuard } from '@core/session/SessionGuard';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  validateSalaryTemplateInput,
  type BatchTemplateApplyResult,
  type SalaryTemplateDetails,
  type SalaryTemplateInput,
  type SalaryTemplateListItem,
  type SalaryTemplateRecord,
} from '../domain/salaryTemplatePolicy';
import type {
  ListSalaryTemplatesFilter,
  SalaryTemplateRepository,
} from '../repositories/SalaryTemplateRepository';

export class SalaryTemplateUseCases {
  constructor(
    private readonly templateRepo: SalaryTemplateRepository,
    private readonly random16?: () => Promise<Uint8Array> | Uint8Array
  ) {}

  private async nextUuid(): Promise<string> {
    if (this.random16) {
      return generateUuidV4(await this.random16());
    }
    return generateUuidV4();
  }

  async listTemplates(
    filter?: ListSalaryTemplatesFilter
  ): Promise<{ isArchivedBusiness: boolean; items: SalaryTemplateListItem[] }> {
    const scope = SessionGuard.requireTenantScope();
    return this.templateRepo.listTemplates(scope, filter);
  }

  async getTemplateDetails(templateId: string): Promise<SalaryTemplateDetails> {
    const scope = SessionGuard.requireTenantScope();
    return this.templateRepo.getTemplateDetails(scope, templateId);
  }

  async createSalaryTemplate(input: SalaryTemplateInput): Promise<SalaryTemplateRecord> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateSalaryTemplateInput(input);
    const templateId = await this.nextUuid();
    return this.templateRepo.createTemplate(scope, { templateId, input: normalized });
  }

  async updateSalaryTemplate(
    templateId: string,
    input: SalaryTemplateInput
  ): Promise<SalaryTemplateRecord> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateSalaryTemplateInput(input);
    return this.templateRepo.updateTemplate(scope, { templateId, input: normalized });
  }

  async archiveSalaryTemplate(templateId: string): Promise<SalaryTemplateRecord> {
    const scope = SessionGuard.requireTenantScope();
    return this.templateRepo.archiveTemplate(scope, templateId);
  }

  async assignSalaryTemplate(params: {
    templateId: string;
    employeeIds: string[];
    effectiveFromDate: string;
  }): Promise<BatchTemplateApplyResult> {
    const scope = SessionGuard.requireTenantScope();
    const effectiveFromDate = parseBusinessDate(params.effectiveFromDate.trim());

    const assignments = await Promise.all(
      params.employeeIds.map(async (employeeId) => ({
        employeeId: employeeId.trim(),
        salaryStructureId: await this.nextUuid(),
        historyId: await this.nextUuid(),
      }))
    );

    return this.templateRepo.applyTemplateToEmployees(scope, {
      templateId: params.templateId,
      effectiveFromDate,
      assignments,
    });
  }

  /**
   * Explicit application of an updated salary template to selected employees.
   * Reuses the same atomic revision writer so existing history & finalized payroll snapshots are protected.
   */
  async applyUpdatedSalaryTemplate(params: {
    templateId: string;
    employeeIds: string[];
    effectiveFromDate: string;
  }): Promise<BatchTemplateApplyResult> {
    return this.assignSalaryTemplate(params);
  }
}
