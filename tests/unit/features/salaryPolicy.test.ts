import { parseBusinessDate } from '@core/domain/BusinessDate';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import {
  assertSalaryMutationAllowed,
  defaultProrationBasisForSalaryType,
  formatBpsAsMultiplierInput,
  formatBpsAsPercentInput,
  parseMultiplierInputToBps,
  parseOvertimeRateType,
  parsePercentInputToBps,
  parseSalaryType,
  resolveAndValidateProrationBasis,
  shiftBusinessDateByDays,
  validateHalfDayRatioBps,
  validateOvertimeConfig,
  validateSalaryStructureInput,
  validateStandardWorkMinutesPerDay,
} from '@features/salary/domain/salaryPolicy';

describe('Feature 5 — Salary Domain Policy (OD-003, OD-011, FR-SALARY-001/002)', () => {
  test('validates all 4 salary types and rejects unsupported types', () => {
    expect(parseSalaryType('monthly')).toBe('MONTHLY');
    expect(parseSalaryType('Daily')).toBe('DAILY');
    expect(parseSalaryType('HOURLY')).toBe('HOURLY');
    expect(parseSalaryType('Fixed')).toBe('FIXED');
    expect(() => parseSalaryType('WEEKLY')).toThrow(ValidationError);
  });

  test('validates monetary base, allowances, deductions, and effective date cleanly', () => {
    const valid = validateSalaryStructureInput({
      employeeId: 'emp-1',
      salaryType: 'MONTHLY',
      baseAmountPaise: 1500000,
      allowancesPaise: 200000,
      standardDeductionsPaise: 50000,
      halfDayRatioBps: 5000,
      overtimeRateType: 'FIXED_HOURLY',
      overtimeRateValue: 15000,
      effectiveFromDate: '2026-01-01',
    });
    expect(valid.baseAmountPaise).toBe(toMoneyPaise(1500000));
    expect(valid.allowancesPaise).toBe(toMoneyPaise(200000));
    expect(valid.standardDeductionsPaise).toBe(toMoneyPaise(50000));
    expect(valid.prorationBasis).toBe('CALENDAR_DAYS');

    // Reject missing/zero/negative base salary, negative allowances/deductions, non-integer amounts, bad date
    expect(() =>
      validateSalaryStructureInput({
        employeeId: 'emp-1',
        salaryType: 'MONTHLY',
        baseAmountPaise: 0,
        effectiveFromDate: '2026-01-01',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryStructureInput({
        employeeId: 'emp-1',
        salaryType: 'DAILY',
        baseAmountPaise: -500,
        effectiveFromDate: '2026-01-01',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryStructureInput({
        employeeId: 'emp-1',
        salaryType: 'FIXED',
        baseAmountPaise: 1000000,
        allowancesPaise: -1,
        effectiveFromDate: '2026-01-01',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryStructureInput({
        employeeId: 'emp-1',
        salaryType: 'FIXED',
        baseAmountPaise: 1000000,
        standardDeductionsPaise: -10,
        effectiveFromDate: '2026-01-01',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryStructureInput({
        employeeId: 'emp-1',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1000.5,
        effectiveFromDate: '2026-01-01',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryStructureInput({
        employeeId: 'emp-1',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1500000,
        effectiveFromDate: '2026-02-29',
      })
    ).toThrow(ValidationError);
  });

  test('enforces OD-003 Hybrid salary proration defaults and overrides', () => {
    expect(defaultProrationBasisForSalaryType('MONTHLY')).toBe('CALENDAR_DAYS');
    expect(defaultProrationBasisForSalaryType('FIXED')).toBe('NONE');
    expect(defaultProrationBasisForSalaryType('DAILY')).toBe('NONE');
    expect(defaultProrationBasisForSalaryType('HOURLY')).toBe('NONE');

    expect(resolveAndValidateProrationBasis('MONTHLY')).toBe('CALENDAR_DAYS');
    expect(() => resolveAndValidateProrationBasis('MONTHLY', 'NONE')).toThrow(ValidationError);

    // Fixed defaults to NONE and permits explicit opt-in to CALENDAR_DAYS per OD-003
    expect(resolveAndValidateProrationBasis('FIXED')).toBe('NONE');
    expect(resolveAndValidateProrationBasis('FIXED', 'CALENDAR_DAYS')).toBe('CALENDAR_DAYS');

    // Daily/Hourly do not use monthly calendar-day proration
    expect(() => resolveAndValidateProrationBasis('DAILY', 'CALENDAR_DAYS')).toThrow(ValidationError);
    expect(() => resolveAndValidateProrationBasis('HOURLY', 'CALENDAR_DAYS')).toThrow(ValidationError);
  });

  test('validates OD-011 half-day ratio basis points and overtime configurations', () => {
    expect(validateHalfDayRatioBps('MONTHLY', undefined)).toBe(5000);
    expect(validateHalfDayRatioBps('DAILY', 6000)).toBe(6000);
    expect(validateHalfDayRatioBps('FIXED', 0)).toBe(0);
    expect(() => validateHalfDayRatioBps('MONTHLY', -1)).toThrow(ValidationError);
    expect(() => validateHalfDayRatioBps('MONTHLY', 10001)).toThrow(ValidationError);
    expect(() => validateHalfDayRatioBps('MONTHLY', 50.5)).toThrow(ValidationError);

    expect(parsePercentInputToBps('50')).toEqual({ ok: true, bps: 5000 });
    expect(parsePercentInputToBps('62.5')).toEqual({ ok: true, bps: 6250 });
    expect(formatBpsAsPercentInput(5000)).toBe('50');
    expect(formatBpsAsPercentInput(6250)).toBe('62.5');
    expect(parsePercentInputToBps('101').ok).toBe(false);

    expect(parseOvertimeRateType('multiplier')).toBe('MULTIPLIER');
    expect(() => parseOvertimeRateType('DOUBLE')).toThrow(ValidationError);

    expect(validateOvertimeConfig('NONE', 999)).toEqual({
      overtimeRateType: 'NONE',
      overtimeRateValue: 0,
    });
    expect(validateOvertimeConfig('MANUAL', 500)).toEqual({
      overtimeRateType: 'MANUAL',
      overtimeRateValue: 0,
    });
    expect(validateOvertimeConfig('FIXED_HOURLY', 25000)).toEqual({
      overtimeRateType: 'FIXED_HOURLY',
      overtimeRateValue: 25000,
    });
    expect(() => validateOvertimeConfig('FIXED_HOURLY', 0)).toThrow(ValidationError);
    expect(validateOvertimeConfig('MULTIPLIER', 15000)).toEqual({
      overtimeRateType: 'MULTIPLIER',
      overtimeRateValue: 15000,
    });
    expect(() => validateOvertimeConfig('MULTIPLIER', 0)).toThrow(ValidationError);
    expect(() => validateOvertimeConfig('MULTIPLIER', 100001)).toThrow(ValidationError);

    expect(parseMultiplierInputToBps('1.5')).toEqual({ ok: true, bps: 15000 });
    expect(formatBpsAsMultiplierInput(15000)).toBe('1.5');
    expect(formatBpsAsMultiplierInput(20000)).toBe('2');

    // Standard work minutes per day (W3-Q5 / F7-T03)
    expect(validateStandardWorkMinutesPerDay(undefined)).toBe(480);
    expect(validateStandardWorkMinutesPerDay(540)).toBe(540);
    expect(validateStandardWorkMinutesPerDay(1)).toBe(1);
    expect(validateStandardWorkMinutesPerDay(1440)).toBe(1440);
    expect(() => validateStandardWorkMinutesPerDay(0)).toThrow(ValidationError);
    expect(() => validateStandardWorkMinutesPerDay(1441)).toThrow(ValidationError);
    expect(() => validateStandardWorkMinutesPerDay(480.5)).toThrow(ValidationError);
  });

  test('shifts calendar dates cleanly across month & leap boundaries and enforces revision guards', () => {
    expect(shiftBusinessDateByDays(parseBusinessDate('2026-02-01'), -1)).toBe('2026-01-31');
    expect(shiftBusinessDateByDays(parseBusinessDate('2026-03-01'), -1)).toBe('2026-02-28');
    expect(shiftBusinessDateByDays(parseBusinessDate('2024-03-01'), -1)).toBe('2024-02-29');

    // Inactive employee blocked
    expect(() =>
      assertSalaryMutationAllowed({
        employee: { status: 'INACTIVE', fullName: 'Ramesh' },
        previousEffectiveFromDate: null,
        latestFinalizedPeriodEndDate: null,
        newEffectiveFromDate: parseBusinessDate('2026-02-01'),
      })
    ).toThrow(DomainRuleError);

    // Same-day or earlier overlapping revision blocked
    expect(() =>
      assertSalaryMutationAllowed({
        employee: { status: 'ACTIVE', fullName: 'Ramesh' },
        previousEffectiveFromDate: parseBusinessDate('2026-02-01'),
        latestFinalizedPeriodEndDate: null,
        newEffectiveFromDate: parseBusinessDate('2026-02-01'),
      })
    ).toThrow(ValidationError);

    expect(() =>
      assertSalaryMutationAllowed({
        employee: { status: 'ACTIVE', fullName: 'Ramesh' },
        previousEffectiveFromDate: parseBusinessDate('2026-02-01'),
        latestFinalizedPeriodEndDate: null,
        newEffectiveFromDate: parseBusinessDate('2026-01-15'),
      })
    ).toThrow(ValidationError);

    // Backdating into finalized payroll blocked (FR-SALARY-002)
    expect(() =>
      assertSalaryMutationAllowed({
        employee: { status: 'ACTIVE', fullName: 'Ramesh' },
        previousEffectiveFromDate: parseBusinessDate('2026-01-01'),
        latestFinalizedPeriodEndDate: parseBusinessDate('2026-01-31'),
        newEffectiveFromDate: parseBusinessDate('2026-01-31'),
      })
    ).toThrow(DomainRuleError);
  });
});
