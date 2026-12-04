import { parseBusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { ValidationError } from '@core/errors/AppError';
import {
  getCandidateEffectiveDateBlockingReason,
  MAX_TEMPLATE_DESCRIPTION_LENGTH,
  MAX_TEMPLATE_NAME_LENGTH,
  validateSalaryTemplateInput,
  type TemplateAssignmentCandidate,
} from '@features/salary/domain/salaryTemplatePolicy';

describe('Feature 5 Extension — Salary Template Domain Policy', () => {
  test('validates valid templates across Monthly, Daily, Hourly, and Fixed types reusing OD-003/OD-011', () => {
    const manager = validateSalaryTemplateInput({
      templateName: '  Manager  ',
      description: ' Store floor lead ',
      salaryType: 'MONTHLY',
      baseAmountPaise: 2500000,
      allowancesPaise: 300000,
      standardDeductionsPaise: 100000,
      halfDayRatioBps: 5000,
      overtimeRateType: 'MULTIPLIER',
      overtimeRateValue: 15000,
    });
    expect(manager.templateName).toBe('Manager');
    expect(manager.description).toBe('Store floor lead');
    expect(manager.prorationBasis).toBe('CALENDAR_DAYS');
    expect(manager.baseAmountPaise).toBe(toMoneyPaise(2500000));

    const helper = validateSalaryTemplateInput({
      templateName: 'Helper',
      salaryType: 'DAILY',
      baseAmountPaise: 70000,
      overtimeRateType: 'FIXED_HOURLY',
      overtimeRateValue: 10000,
    });
    expect(helper.prorationBasis).toBe('NONE');
    expect(helper.description).toBeNull();

    const hourly = validateSalaryTemplateInput({
      templateName: 'Part-Time Hourly',
      salaryType: 'HOURLY',
      baseAmountPaise: 20000,
      overtimeRateType: 'NONE',
    });
    expect(hourly.prorationBasis).toBe('NONE');

    const fixed = validateSalaryTemplateInput({
      templateName: 'Supervisor Fixed',
      salaryType: 'FIXED',
      baseAmountPaise: 2200000,
    });
    expect(fixed.prorationBasis).toBe('NONE');
  });

  test('rejects invalid template names, descriptions, amounts, salary types, proration, half-day ratios, and OT rules', () => {
    expect(() =>
      validateSalaryTemplateInput({
        templateName: '   ',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'X'.repeat(MAX_TEMPLATE_NAME_LENGTH + 1),
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'Cashier',
        description: 'D'.repeat(MAX_TEMPLATE_DESCRIPTION_LENGTH + 1),
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'Cashier',
        salaryType: 'MONTHLY',
        baseAmountPaise: 0,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'Cashier',
        salaryType: 'WEEKLY' as unknown as 'MONTHLY',
        baseAmountPaise: 1800000,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'Cashier',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
        allowancesPaise: -50,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'Cashier',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
        standardDeductionsPaise: -1,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'Cashier',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
        prorationBasis: 'NONE',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'Cashier',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
        halfDayRatioBps: 15000,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryTemplateInput({
        templateName: 'Cashier',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 0,
      })
    ).toThrow(ValidationError);
  });

  test('identifies inactive, overlapping, and finalized-payroll blocking reasons cleanly', () => {
    const baseCandidate: TemplateAssignmentCandidate = {
      employee: {
        id: 'emp-1',
        employeeCode: 'EMP-001',
        fullName: 'Ravi',
        roleTitle: 'Cashier',
        status: 'ACTIVE',
        joiningDate: parseBusinessDate('2026-01-01'),
        exitDate: null,
      },
      currentStructure: {
        id: 'ss-1',
        businessId: 'biz-1',
        employeeId: 'emp-1',
        salaryType: 'MONTHLY',
        baseAmountPaise: toMoneyPaise(1800000),
        allowancesPaise: toMoneyPaise(0),
        standardDeductionsPaise: toMoneyPaise(0),
        halfDayRatioBps: 5000,
        overtimeRateType: 'NONE',
        overtimeRateValue: 0,
        prorationBasis: 'CALENDAR_DAYS',
        standardWorkMinutesPerDay: 480,
        effectiveFromDate: parseBusinessDate('2026-02-01'),
        currentVersion: 1,
        sourceTemplateId: 'tpl-1',
        sourceTemplateVersion: 1,
        sourceTemplateName: 'Cashier',
        appliedAtUtc: '2026-02-01T00:00:00.000Z',
        createdAtUtc: '2026-02-01T00:00:00.000Z',
        updatedAtUtc: '2026-02-01T00:00:00.000Z',
      },
      latestFinalizedPeriodEndDate: parseBusinessDate('2026-02-28'),
      usesThisTemplate: true,
      isOutdatedTemplateVersion: true,
      hasHistoricalTemplateUsage: true,
      lastUsedTemplateVersion: 1,
    };

    expect(
      getCandidateEffectiveDateBlockingReason(baseCandidate, parseBusinessDate('2026-02-01'))
    ).toContain('after current active effective date');
    expect(
      getCandidateEffectiveDateBlockingReason(baseCandidate, parseBusinessDate('2026-02-15'))
    ).toContain('Finalized payroll exists through 2026-02-28');
    expect(
      getCandidateEffectiveDateBlockingReason(baseCandidate, parseBusinessDate('2026-03-01'))
    ).toBeNull();
    expect(
      getCandidateEffectiveDateBlockingReason(
        {
          ...baseCandidate,
          employee: { ...baseCandidate.employee, status: 'INACTIVE' },
        },
        parseBusinessDate('2026-03-01')
      )
    ).toContain('Inactive');
  });
});
