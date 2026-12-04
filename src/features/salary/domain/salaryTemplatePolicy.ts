import type { BusinessDate } from '@core/domain/BusinessDate';
import type { MoneyPaise } from '@core/domain/MoneyPaise';
import { ValidationError } from '@core/errors/AppError';
import {
  validateCompensationFields,
  type CompensationConfigInput,
  type NormalizedCompensationConfig,
  type OvertimeRateType,
  type ProrationBasis,
  type SalaryEmployeeSummary,
  type SalaryStructureRecord,
  type SalaryType,
} from './salaryPolicy';

export type SalaryTemplateStatus = 'ACTIVE' | 'ARCHIVED';

export const MAX_TEMPLATE_NAME_LENGTH = 80;
export const MAX_TEMPLATE_DESCRIPTION_LENGTH = 300;

export interface SalaryTemplateRecord {
  id: string;
  businessId: string;
  ownerId: string;
  templateName: string;
  description: string | null;
  currentVersion: number;
  salaryType: SalaryType;
  baseSalaryPaise: MoneyPaise;
  allowancesPaise: MoneyPaise;
  standardDeductionsPaise: MoneyPaise;
  prorationMethod: ProrationBasis;
  halfDayRatioBps: number;
  overtimeRateType: OvertimeRateType;
  overtimeRateValue: number;
  standardWorkMinutesPerDay: number;
  status: SalaryTemplateStatus;
  createdAtUtc: string;
  updatedAtUtc: string;
  archivedAtUtc: string | null;
}

export interface SalaryTemplateListItem {
  template: SalaryTemplateRecord;
  /** Employees whose current active salary structure points to this template. */
  assignedEmployeeCount: number;
  /** Subset of currently assigned employees on an older sourceTemplateVersion than template.currentVersion. */
  outdatedAssignmentCount: number;
  /** Distinct employees with historical revisions from this template whose active salary is now custom or from another template. */
  historicalCustomizedCount: number;
}

export interface TemplateAssignmentCandidate {
  employee: SalaryEmployeeSummary;
  currentStructure: SalaryStructureRecord | null;
  latestFinalizedPeriodEndDate: BusinessDate | null;
  usesThisTemplate: boolean;
  isOutdatedTemplateVersion: boolean;
  hasHistoricalTemplateUsage: boolean;
  lastUsedTemplateVersion: number | null;
}

export interface SalaryTemplateDetails {
  template: SalaryTemplateRecord;
  isArchivedBusiness: boolean;
  assignedEmployeeCount: number;
  outdatedAssignmentCount: number;
  historicalCustomizedCount: number;
  candidates: TemplateAssignmentCandidate[];
}

export interface SalaryTemplateInput extends CompensationConfigInput {
  templateName: string;
  description?: string | null;
}

export interface NormalizedSalaryTemplateInput extends NormalizedCompensationConfig {
  templateName: string;
  description: string | null;
}

export interface BatchTemplateApplyResult {
  template: SalaryTemplateRecord;
  appliedCount: number;
  updatedStructures: SalaryStructureRecord[];
}

export function validateSalaryTemplateInput(
  input: SalaryTemplateInput
): NormalizedSalaryTemplateInput {
  const templateName = input.templateName.trim();
  if (!templateName) {
    throw new ValidationError('Salary template name is required.');
  }
  if (templateName.length > MAX_TEMPLATE_NAME_LENGTH) {
    throw new ValidationError(
      `Salary template name must be ${MAX_TEMPLATE_NAME_LENGTH} characters or fewer.`
    );
  }

  const rawDescription = input.description?.trim() ?? '';
  if (rawDescription.length > MAX_TEMPLATE_DESCRIPTION_LENGTH) {
    throw new ValidationError(
      `Template description must be ${MAX_TEMPLATE_DESCRIPTION_LENGTH} characters or fewer.`
    );
  }

  const compensation = validateCompensationFields(input);

  return {
    templateName,
    description: rawDescription.length === 0 ? null : rawDescription,
    ...compensation,
  };
}

/**
 * Checks whether an active employee can receive a salary revision on `effectiveFromDate`
 * and returns a clear user-facing blocking reason if not.
 */
export function getCandidateEffectiveDateBlockingReason(
  candidate: TemplateAssignmentCandidate,
  effectiveFromDate: BusinessDate
): string | null {
  if (candidate.employee.status === 'INACTIVE') {
    return `${candidate.employee.fullName} is Inactive`;
  }
  if (
    candidate.currentStructure &&
    effectiveFromDate <= candidate.currentStructure.effectiveFromDate
  ) {
    return `Effective date must be after current active effective date (${candidate.currentStructure.effectiveFromDate})`;
  }
  if (
    candidate.latestFinalizedPeriodEndDate &&
    effectiveFromDate <= candidate.latestFinalizedPeriodEndDate
  ) {
    return `Finalized payroll exists through ${candidate.latestFinalizedPeriodEndDate}`;
  }
  return null;
}
