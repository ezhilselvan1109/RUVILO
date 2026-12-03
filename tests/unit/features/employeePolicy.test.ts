import { ValidationError } from '@core/errors/AppError';
import { parseBusinessDate } from '@core/domain/BusinessDate';
import {
  formatAutoEmployeeCode,
  normalizeEmployeeCode,
  validateCreateEmployeeInput,
  validateExitDateAgainstJoining,
  validateUpdateEmployeeInput,
} from '@features/employees/domain/employeePolicy';

describe('Feature 3 — Employee Domain Policy & Validation (Unit)', () => {
  test('normalizes valid employee codes and rejects invalid/blank codes', () => {
    expect(normalizeEmployeeCode('  emp 01 ')).toBe('EMP-01');
    expect(normalizeEmployeeCode('kiran_09')).toBe('KIRAN_09');
    expect(() => normalizeEmployeeCode('   ')).toThrow(ValidationError);
    expect(() => normalizeEmployeeCode('EMP@01!')).toThrow(ValidationError);
    expect(() => normalizeEmployeeCode('A'.repeat(25))).toThrow(ValidationError);
  });

  test('formats sequential auto employee codes cleanly', () => {
    expect(formatAutoEmployeeCode(1)).toBe('EMP-001');
    expect(formatAutoEmployeeCode(12)).toBe('EMP-012');
    expect(formatAutoEmployeeCode(105)).toBe('EMP-105');
    expect(() => formatAutoEmployeeCode(0)).toThrow(ValidationError);
  });

  test('validates create/update employee inputs and calendar joining date', () => {
    const valid = validateCreateEmployeeInput({
      fullName: '  Kiran Kumar  ',
      employeeCode: ' emp-07 ',
      phone: ' +91 98765 43210 ',
      roleTitle: ' Cashier ',
      joiningDate: '2026-12-01',
      notes: '  Morning shift  ',
    });

    expect(valid.fullName).toBe('Kiran Kumar');
    expect(valid.employeeCode).toBe('EMP-07');
    expect(valid.phone).toBe('+91 98765 43210');
    expect(valid.roleTitle).toBe('Cashier');
    expect(valid.joiningDate).toBe('2026-12-01');
    expect(valid.notes).toBe('Morning shift');

    expect(() =>
      validateCreateEmployeeInput({
        fullName: '   ',
        joiningDate: '2026-12-01',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateCreateEmployeeInput({
        fullName: 'Ravi',
        joiningDate: '2026-02-30',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateUpdateEmployeeInput({
        employeeId: 'emp-id',
        fullName: 'Ravi',
        employeeCode: '   ',
        joiningDate: '2026-12-01',
      })
    ).toThrow(ValidationError);
  });

  test('validates exit date against joining date', () => {
    const join = parseBusinessDate('2026-05-10');
    expect(validateExitDateAgainstJoining(join, null)).toBeNull();
    expect(validateExitDateAgainstJoining(join, '2026-05-10')).toBe('2026-05-10');
    expect(validateExitDateAgainstJoining(join, '2026-12-03')).toBe('2026-12-03');
    expect(() => validateExitDateAgainstJoining(join, '2026-05-09')).toThrow(ValidationError);
  });
});
