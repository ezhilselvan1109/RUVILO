import { z } from 'zod';
import { parseBusinessDate, type BusinessDate } from '@core/domain/BusinessDate';
import { ValidationError } from '@core/errors/AppError';

export type EmployeeStatus = 'ACTIVE' | 'INACTIVE';

export interface EmployeeRecord {
  id: string;
  businessId: string;
  ownerId: string;
  employeeCode: string;
  fullName: string;
  phone: string | null;
  roleTitle: string | null;
  joiningDate: BusinessDate;
  exitDate: BusinessDate | null;
  status: EmployeeStatus;
  notes: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface EmployeeHistorySummary {
  attendanceCount: number;
  salaryStructureCount: number;
  openAdvanceCount: number;
  openAdvanceTotalPaise: number;
  payrollItemCount: number;
  finalizedPayrollCount: number;
}

export interface EmployeeProfileDetail {
  employee: EmployeeRecord;
  history: EmployeeHistorySummary;
}

export interface EmployeeRosterCounts {
  total: number;
  active: number;
  inactive: number;
}

export interface CreateEmployeeInput {
  fullName: string;
  employeeCode?: string | null;
  phone?: string | null;
  roleTitle?: string | null;
  joiningDate: string;
  notes?: string | null;
}

export interface UpdateEmployeeInput {
  employeeId: string;
  fullName: string;
  employeeCode: string;
  phone?: string | null;
  roleTitle?: string | null;
  joiningDate: string;
  notes?: string | null;
}

const EMPLOYEE_CODE_RE = /^[A-Z0-9_-]{1,24}$/;

const optionalTrimmedText = (maxLen: number, label: string) =>
  z
    .string()
    .transform((v) => v.trim())
    .refine((v) => v.length <= maxLen, `${label} must be ${maxLen} characters or fewer.`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

const fullNameSchema = z
  .string()
  .trim()
  .min(1, 'Employee full name is required.')
  .max(120, 'Employee full name must be 120 characters or fewer.');

export function normalizeEmployeeCode(raw: string): string {
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, '-');
  if (!normalized) {
    throw new ValidationError('Employee code is required.');
  }
  if (!EMPLOYEE_CODE_RE.test(normalized)) {
    throw new ValidationError(
      'Employee code may use only letters, digits, hyphens (-), or underscores (_), up to 24 characters.'
    );
  }
  return normalized;
}

export function formatAutoEmployeeCode(sequenceNumber: number): string {
  if (!Number.isInteger(sequenceNumber) || sequenceNumber < 1) {
    throw new ValidationError('Employee code sequence number must be a positive integer.');
  }
  return `EMP-${String(sequenceNumber).padStart(3, '0')}`;
}

export function validateCreateEmployeeInput(input: CreateEmployeeInput): {
  fullName: string;
  employeeCode: string | null;
  phone: string | null;
  roleTitle: string | null;
  joiningDate: BusinessDate;
  notes: string | null;
} {
  const parsedName = fullNameSchema.safeParse(input.fullName);
  if (!parsedName.success) {
    throw new ValidationError(parsedName.error.issues[0]?.message ?? 'Invalid employee name.');
  }

  const parsedPhone = optionalTrimmedText(30, 'Phone number').safeParse(input.phone ?? null);
  if (!parsedPhone.success) {
    throw new ValidationError(parsedPhone.error.issues[0]?.message ?? 'Invalid phone number.');
  }

  const parsedRole = optionalTrimmedText(80, 'Role / Designation').safeParse(input.roleTitle ?? null);
  if (!parsedRole.success) {
    throw new ValidationError(parsedRole.error.issues[0]?.message ?? 'Invalid role.');
  }

  const parsedNotes = optionalTrimmedText(500, 'Notes').safeParse(input.notes ?? null);
  if (!parsedNotes.success) {
    throw new ValidationError(parsedNotes.error.issues[0]?.message ?? 'Invalid notes.');
  }

  const joiningDate = parseBusinessDate(input.joiningDate.trim());
  const rawCode = input.employeeCode?.trim() ?? '';
  const employeeCode = rawCode.length > 0 ? normalizeEmployeeCode(rawCode) : null;

  return {
    fullName: parsedName.data,
    employeeCode,
    phone: parsedPhone.data ?? null,
    roleTitle: parsedRole.data ?? null,
    joiningDate,
    notes: parsedNotes.data ?? null,
  };
}

export function validateUpdateEmployeeInput(input: UpdateEmployeeInput): {
  employeeId: string;
  fullName: string;
  employeeCode: string;
  phone: string | null;
  roleTitle: string | null;
  joiningDate: BusinessDate;
  notes: string | null;
} {
  if (!input.employeeId.trim()) {
    throw new ValidationError('Employee identifier is required.');
  }
  const base = validateCreateEmployeeInput({
    fullName: input.fullName,
    employeeCode: input.employeeCode,
    phone: input.phone,
    roleTitle: input.roleTitle,
    joiningDate: input.joiningDate,
    notes: input.notes,
  });

  if (!base.employeeCode) {
    throw new ValidationError('Employee code cannot be blank.');
  }

  return {
    employeeId: input.employeeId,
    fullName: base.fullName,
    employeeCode: base.employeeCode,
    phone: base.phone,
    roleTitle: base.roleTitle,
    joiningDate: base.joiningDate,
    notes: base.notes,
  };
}

export function validateExitDateAgainstJoining(
  joiningDate: BusinessDate,
  exitDateRaw?: string | null
): BusinessDate | null {
  const trimmed = exitDateRaw?.trim() ?? '';
  if (!trimmed) {
    return null;
  }
  const exitDate = parseBusinessDate(trimmed);
  if (exitDate < joiningDate) {
    throw new ValidationError(
      `Exit date (${exitDate}) cannot be earlier than joining date (${joiningDate}).`
    );
  }
  return exitDate;
}
