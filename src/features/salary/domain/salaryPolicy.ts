import { parseBusinessDate, type BusinessDate } from '@core/domain/BusinessDate';
import { roundHalfUpBigInt, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import type { EmployeeRecord, EmployeeStatus } from '@features/employees/domain/employeePolicy';

export const SALARY_TYPES = ['MONTHLY', 'DAILY', 'HOURLY', 'FIXED'] as const;
export type SalaryType = (typeof SALARY_TYPES)[number];

export const OVERTIME_RATE_TYPES = ['NONE', 'FIXED_HOURLY', 'MULTIPLIER', 'MANUAL'] as const;
export type OvertimeRateType = (typeof OVERTIME_RATE_TYPES)[number];

export const PRORATION_BASES = ['CALENDAR_DAYS', 'NONE'] as const;
export type ProrationBasis = (typeof PRORATION_BASES)[number];

export const DEFAULT_HALF_DAY_RATIO_BPS = 5000;
export const MIN_HALF_DAY_RATIO_BPS = 0;
export const MAX_HALF_DAY_RATIO_BPS = 10000;
export const MAX_MULTIPLIER_BPS = 100000; // 10.00x upper sanity cap
export const DEFAULT_STANDARD_WORK_MINUTES_PER_DAY = 480;
export const MIN_STANDARD_WORK_MINUTES_PER_DAY = 1;
export const MAX_STANDARD_WORK_MINUTES_PER_DAY = 1440;

export interface SalaryStructureRecord {
  id: string;
  businessId: string;
  employeeId: string;
  salaryType: SalaryType;
  baseAmountPaise: MoneyPaise;
  allowancesPaise: MoneyPaise;
  standardDeductionsPaise: MoneyPaise;
  halfDayRatioBps: number;
  overtimeRateType: OvertimeRateType;
  overtimeRateValue: number;
  prorationBasis: ProrationBasis;
  standardWorkMinutesPerDay: number;
  effectiveFromDate: BusinessDate;
  currentVersion: number;
  sourceTemplateId: string | null;
  sourceTemplateVersion: number | null;
  sourceTemplateName: string | null;
  appliedAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface SalaryStructureHistoryRecord {
  id: string;
  businessId: string;
  employeeId: string;
  salaryStructureId: string;
  versionNumber: number;
  salaryType: SalaryType;
  baseAmountPaise: MoneyPaise;
  allowancesPaise: MoneyPaise;
  standardDeductionsPaise: MoneyPaise;
  halfDayRatioBps: number;
  overtimeRateType: OvertimeRateType;
  overtimeRateValue: number;
  prorationBasis: ProrationBasis;
  standardWorkMinutesPerDay: number;
  effectiveFromDate: BusinessDate;
  effectiveToDate: BusinessDate | null;
  sourceTemplateId: string | null;
  sourceTemplateVersion: number | null;
  sourceTemplateName: string | null;
  appliedAtUtc: string | null;
  recordedAtUtc: string;
}

export interface SalaryEmployeeSummary {
  id: string;
  employeeCode: string;
  fullName: string;
  roleTitle: string | null;
  status: EmployeeStatus;
  joiningDate: BusinessDate;
  exitDate: BusinessDate | null;
}

export interface EmployeeSalaryOverview {
  employee: SalaryEmployeeSummary;
  isArchivedBusiness: boolean;
  currentStructure: SalaryStructureRecord | null;
  history: SalaryStructureHistoryRecord[];
  latestFinalizedPeriodEndDate: BusinessDate | null;
}

export interface EmployeeSalaryDirectoryEntry {
  employee: SalaryEmployeeSummary;
  currentStructure: SalaryStructureRecord | null;
  revisionCount: number;
}

export interface EmployeeSalaryDirectoryResult {
  isArchivedBusiness: boolean;
  items: EmployeeSalaryDirectoryEntry[];
}

export interface CompensationConfigInput {
  salaryType: SalaryType;
  baseAmountPaise: number;
  allowancesPaise?: number;
  standardDeductionsPaise?: number;
  halfDayRatioBps?: number;
  overtimeRateType?: OvertimeRateType;
  overtimeRateValue?: number;
  prorationBasis?: ProrationBasis;
  standardWorkMinutesPerDay?: number;
}

export interface NormalizedCompensationConfig {
  salaryType: SalaryType;
  baseAmountPaise: MoneyPaise;
  allowancesPaise: MoneyPaise;
  standardDeductionsPaise: MoneyPaise;
  halfDayRatioBps: number;
  overtimeRateType: OvertimeRateType;
  overtimeRateValue: number;
  prorationBasis: ProrationBasis;
  standardWorkMinutesPerDay: number;
}

export interface SalaryStructureInput extends CompensationConfigInput {
  employeeId: string;
  effectiveFromDate: string;
  sourceTemplateId?: string | null;
  sourceTemplateVersion?: number | null;
  sourceTemplateName?: string | null;
  appliedAtUtc?: string | null;
}

export interface NormalizedSalaryStructureInput extends NormalizedCompensationConfig {
  employeeId: string;
  effectiveFromDate: BusinessDate;
  sourceTemplateId: string | null;
  sourceTemplateVersion: number | null;
  sourceTemplateName: string | null;
  appliedAtUtc: string | null;
}

export function isValidSalaryType(raw: string): raw is SalaryType {
  return (SALARY_TYPES as readonly string[]).includes(raw);
}

export function parseSalaryType(raw: string): SalaryType {
  const normalized = raw.trim().toUpperCase();
  if (!isValidSalaryType(normalized)) {
    throw new ValidationError(
      `Unsupported salary type "${raw}". Allowed: MONTHLY, DAILY, HOURLY, FIXED.`
    );
  }
  return normalized;
}

export function isValidOvertimeRateType(raw: string): raw is OvertimeRateType {
  return (OVERTIME_RATE_TYPES as readonly string[]).includes(raw);
}

export function parseOvertimeRateType(raw: string): OvertimeRateType {
  const normalized = raw.trim().toUpperCase();
  if (!isValidOvertimeRateType(normalized)) {
    throw new ValidationError(
      `Unsupported overtime rate type "${raw}". Allowed: NONE, FIXED_HOURLY, MULTIPLIER, MANUAL.`
    );
  }
  return normalized;
}

export function isValidProrationBasis(raw: string): raw is ProrationBasis {
  return (PRORATION_BASES as readonly string[]).includes(raw);
}

export function defaultProrationBasisForSalaryType(salaryType: SalaryType): ProrationBasis {
  // OD-003 Hybrid: Monthly defaults to Calendar Days; Fixed/Daily/Hourly default to None.
  return salaryType === 'MONTHLY' ? 'CALENDAR_DAYS' : 'NONE';
}

export function resolveAndValidateProrationBasis(
  salaryType: SalaryType,
  requestedBasis?: string | null
): ProrationBasis {
  if (!requestedBasis) {
    return defaultProrationBasisForSalaryType(salaryType);
  }
  const normalized = requestedBasis.trim().toUpperCase();
  if (!isValidProrationBasis(normalized)) {
    throw new ValidationError(
      `Unsupported proration basis "${requestedBasis}". Allowed: CALENDAR_DAYS, NONE.`
    );
  }
  if (salaryType === 'MONTHLY' && normalized !== 'CALENDAR_DAYS') {
    throw new ValidationError(
      'Monthly salary must use Calendar Days proration per OD-003.'
    );
  }
  if ((salaryType === 'DAILY' || salaryType === 'HOURLY') && normalized !== 'NONE') {
    throw new ValidationError(
      `${getSalaryTypeLabel(salaryType)} salary uses unit-based earnings rather than monthly calendar-day proration.`
    );
  }
  return normalized;
}

export function validateStandardWorkMinutesPerDay(rawMinutes?: number | null): number {
  const value = rawMinutes ?? DEFAULT_STANDARD_WORK_MINUTES_PER_DAY;
  if (
    !Number.isInteger(value) ||
    value < MIN_STANDARD_WORK_MINUTES_PER_DAY ||
    value > MAX_STANDARD_WORK_MINUTES_PER_DAY
  ) {
    throw new ValidationError(
      `Standard working minutes per day must be an integer between ${MIN_STANDARD_WORK_MINUTES_PER_DAY} and ${MAX_STANDARD_WORK_MINUTES_PER_DAY} (default ${DEFAULT_STANDARD_WORK_MINUTES_PER_DAY}).`
    );
  }
  return value;
}

export function formatStandardWorkMinutesLabel(minutes: number): string {
  const safe =
    Number.isInteger(minutes) && minutes > 0 ? minutes : DEFAULT_STANDARD_WORK_MINUTES_PER_DAY;
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (mins === 0) {
    return `${safe} min (${hrs}h)`;
  }
  return `${safe} min (${hrs}h ${mins}m)`;
}

/**
 * Computes overtime pay in minor units (signed allowed for attendance correction deltas)
 * using exact BigInt arithmetic and W3-Q5 standard work-minutes hourly parity.
 */
export function computeOvertimePayPaise(params: {
  overtimeMinutes: number;
  salaryType: SalaryType;
  baseAmountPaise: number;
  overtimeRateType: OvertimeRateType;
  overtimeRateValue: number;
  standardWorkMinutesPerDay: number;
  daysInMonth: number;
}): number {
  const { overtimeMinutes, overtimeRateType, overtimeRateValue } = params;
  if (overtimeMinutes === 0 || overtimeRateType === 'NONE' || overtimeRateType === 'MANUAL') {
    return 0;
  }

  const stdMinutes =
    params.standardWorkMinutesPerDay > 0
      ? params.standardWorkMinutesPerDay
      : DEFAULT_STANDARD_WORK_MINUTES_PER_DAY;

  if (overtimeRateType === 'FIXED_HOURLY') {
    return roundHalfUpBigInt(BigInt(overtimeMinutes) * BigInt(overtimeRateValue), 60n);
  }

  // MULTIPLIER (overtimeRateValue in basis points, e.g. 15000 = 1.50x)
  const otNum =
    BigInt(overtimeMinutes) * BigInt(params.baseAmountPaise) * BigInt(overtimeRateValue);
  switch (params.salaryType) {
    case 'HOURLY':
      return roundHalfUpBigInt(otNum, 60n * 10000n);
    case 'DAILY':
      return roundHalfUpBigInt(otNum, BigInt(stdMinutes) * 10000n);
    case 'MONTHLY':
    case 'FIXED':
      return roundHalfUpBigInt(otNum, BigInt(params.daysInMonth) * BigInt(stdMinutes) * 10000n);
  }
}

export function validateHalfDayRatioBps(
  salaryType: SalaryType,
  rawBps?: number | null
): number {
  const value = rawBps ?? DEFAULT_HALF_DAY_RATIO_BPS;
  if (!Number.isInteger(value) || value < MIN_HALF_DAY_RATIO_BPS || value > MAX_HALF_DAY_RATIO_BPS) {
    throw new ValidationError(
      'Half-day pay ratio must be a whole basis-point value between 0 (0%) and 10000 (100%).'
    );
  }
  if (salaryType === 'HOURLY') {
    return rawBps === undefined || rawBps === null ? DEFAULT_HALF_DAY_RATIO_BPS : value;
  }
  return value;
}

export function validateOvertimeConfig(
  rateTypeRaw?: string | null,
  rateValueRaw?: number | null
): { overtimeRateType: OvertimeRateType; overtimeRateValue: number } {
  const overtimeRateType = rateTypeRaw ? parseOvertimeRateType(rateTypeRaw) : 'NONE';
  const rawVal = rateValueRaw ?? 0;

  if (!Number.isInteger(rawVal) || rawVal < 0) {
    throw new ValidationError('Overtime rate value must be a non-negative integer.');
  }

  switch (overtimeRateType) {
    case 'NONE':
    case 'MANUAL':
      return { overtimeRateType, overtimeRateValue: 0 };
    case 'FIXED_HOURLY':
      if (rawVal <= 0) {
        throw new ValidationError(
          'Fixed hourly overtime rate must be greater than zero minor units per hour.'
        );
      }
      return { overtimeRateType, overtimeRateValue: rawVal };
    case 'MULTIPLIER':
      if (rawVal <= 0 || rawVal > MAX_MULTIPLIER_BPS) {
        throw new ValidationError(
          'Overtime multiplier must be between 1 bps (0.01x) and 100000 bps (10.00x).'
        );
      }
      return { overtimeRateType, overtimeRateValue: rawVal };
  }
}

export function validateCompensationFields(
  input: CompensationConfigInput
): NormalizedCompensationConfig {
  const salaryType = parseSalaryType(input.salaryType);

  if (!Number.isInteger(input.baseAmountPaise) || input.baseAmountPaise <= 0) {
    throw new ValidationError('Base salary amount must be greater than zero.');
  }
  const baseAmountPaise = toMoneyPaise(input.baseAmountPaise);

  const rawAllowances = input.allowancesPaise ?? 0;
  if (!Number.isInteger(rawAllowances) || rawAllowances < 0) {
    throw new ValidationError('Allowances must be zero or a positive integer amount.');
  }
  const allowancesPaise = toMoneyPaise(rawAllowances);

  const rawDeductions = input.standardDeductionsPaise ?? 0;
  if (!Number.isInteger(rawDeductions) || rawDeductions < 0) {
    throw new ValidationError('Standard deductions must be zero or a positive integer amount.');
  }
  const standardDeductionsPaise = toMoneyPaise(rawDeductions);

  const halfDayRatioBps = validateHalfDayRatioBps(salaryType, input.halfDayRatioBps);
  const { overtimeRateType, overtimeRateValue } = validateOvertimeConfig(
    input.overtimeRateType,
    input.overtimeRateValue
  );
  const prorationBasis = resolveAndValidateProrationBasis(salaryType, input.prorationBasis);
  const standardWorkMinutesPerDay = validateStandardWorkMinutesPerDay(
    input.standardWorkMinutesPerDay
  );

  return {
    salaryType,
    baseAmountPaise,
    allowancesPaise,
    standardDeductionsPaise,
    halfDayRatioBps,
    overtimeRateType,
    overtimeRateValue,
    prorationBasis,
    standardWorkMinutesPerDay,
  };
}

export function validateSalaryStructureInput(
  input: SalaryStructureInput
): NormalizedSalaryStructureInput {
  const employeeId = input.employeeId.trim();
  if (!employeeId) {
    throw new ValidationError('Employee ID is required for salary configuration.');
  }

  const compensation = validateCompensationFields(input);
  const effectiveFromDate = parseBusinessDate(input.effectiveFromDate.trim());

  return {
    employeeId,
    ...compensation,
    effectiveFromDate,
    sourceTemplateId: input.sourceTemplateId ?? null,
    sourceTemplateVersion: input.sourceTemplateVersion ?? null,
    sourceTemplateName: input.sourceTemplateName ?? null,
    appliedAtUtc: input.appliedAtUtc ?? null,
  };
}

export function shiftBusinessDateByDays(date: BusinessDate, deltaDays: number): BusinessDate {
  const [y, m, d] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}` as BusinessDate;
}

/**
 * Enforces employee lifecycle & FR-SALARY-002 chronological / non-overlapping rules:
 * - Inactive employees cannot receive new or revised salary structures (read-only history remains).
 * - A revision must have effectiveFromDate strictly after the latest version's effectiveFromDate
 *   so prior history windows close cleanly without overlap or negative spans.
 * - Cannot backdate an effective date into or before an already finalized payroll period.
 */
export function assertSalaryMutationAllowed(params: {
  employee: Pick<EmployeeRecord, 'status' | 'fullName'>;
  previousEffectiveFromDate: BusinessDate | null;
  latestFinalizedPeriodEndDate: BusinessDate | null;
  newEffectiveFromDate: BusinessDate;
}): void {
  if (params.employee.status === 'INACTIVE') {
    throw new DomainRuleError(
      `Cannot configure or revise salary for inactive employee "${params.employee.fullName}". Reactivate the employee first.`
    );
  }

  if (
    params.previousEffectiveFromDate !== null &&
    params.newEffectiveFromDate <= params.previousEffectiveFromDate
  ) {
    throw new ValidationError(
      `Revision effective date (${params.newEffectiveFromDate}) must be strictly after the current active version effective date (${params.previousEffectiveFromDate}) to prevent overlapping salary periods.`
    );
  }

  if (
    params.latestFinalizedPeriodEndDate !== null &&
    params.newEffectiveFromDate <= params.latestFinalizedPeriodEndDate
  ) {
    throw new DomainRuleError(
      `Cannot set effective date (${params.newEffectiveFromDate}) on or before finalized payroll period ending ${params.latestFinalizedPeriodEndDate} (FR-SALARY-002).`
    );
  }
}

export function parsePercentInputToBps(rawPercent: string): {
  ok: true;
  bps: number;
} | {
  ok: false;
  error: string;
} {
  const trimmed = rawPercent.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a percentage between 0 and 100.' };
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, error: 'Enter a valid percentage with up to 2 decimals (e.g. 50).' };
  }
  const [wholePart, fracPart = ''] = trimmed.split('.');
  const bps = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isInteger(bps) || bps < 0 || bps > MAX_HALF_DAY_RATIO_BPS) {
    return { ok: false, error: 'Half-day percentage must be between 0% and 100%.' };
  }
  return { ok: true, bps };
}

export function formatBpsAsPercentInput(bps: number): string {
  const whole = Math.floor(bps / 100);
  const frac = bps % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(2, '0').replace(/0+$/, '')}`;
}

export function parseMultiplierInputToBps(rawMultiplier: string): {
  ok: true;
  bps: number;
} | {
  ok: false;
  error: string;
} {
  const trimmed = rawMultiplier.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a multiplier such as 1.5.' };
  }
  if (!/^\d+(?:\.\d{1,4})?$/.test(trimmed)) {
    return { ok: false, error: 'Enter a positive multiplier with up to 4 decimals (e.g. 1.5).' };
  }
  const [wholePart, fracPart = ''] = trimmed.split('.');
  const bps = Number(wholePart) * 10000 + Number(fracPart.padEnd(4, '0'));
  if (!Number.isInteger(bps) || bps <= 0 || bps > MAX_MULTIPLIER_BPS) {
    return { ok: false, error: 'Multiplier must be greater than 0 and at most 10.00x.' };
  }
  return { ok: true, bps };
}

export function formatBpsAsMultiplierInput(bps: number): string {
  const whole = Math.floor(bps / 10000);
  const frac = bps % 10000;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(4, '0').replace(/0+$/, '')}`;
}

export function getSalaryTypeLabel(salaryType: SalaryType): string {
  switch (salaryType) {
    case 'MONTHLY':
      return 'Monthly';
    case 'DAILY':
      return 'Daily';
    case 'HOURLY':
      return 'Hourly';
    case 'FIXED':
      return 'Fixed';
  }
}

export function getOvertimeRuleLabel(rateType: OvertimeRateType): string {
  switch (rateType) {
    case 'NONE':
      return 'No Overtime';
    case 'FIXED_HOURLY':
      return 'Fixed Hourly Rate';
    case 'MULTIPLIER':
      return 'Multiplier';
    case 'MANUAL':
      return 'Manual in Payroll';
  }
}

export function getProrationBasisLabel(basis: ProrationBasis): string {
  return basis === 'CALENDAR_DAYS' ? 'Calendar Days (OD-003)' : 'No Auto Absence Proration';
}
