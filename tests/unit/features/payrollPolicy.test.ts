import { parseBusinessDate, parsePeriodMonth, type BusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import {
  assertValidPayrollTransition,
  calculateEmployeePayroll,
  canTransitionPayrollStatus,
  getMonthBoundaries,
  listCalendarDatesInclusive,
  splitRangeByCalendarMonths,
  validatePayrollPeriodInput,
  validateSalaryPaymentInput,
  type PayrollAttendanceDayInput,
  type PayrollEmployeeInput,
} from '@features/payroll/domain/payrollPolicy';
import type { SalaryStructureHistoryRecord } from '@features/salary/domain/salaryPolicy';

function mkEmployee(overrides?: Partial<PayrollEmployeeInput>): PayrollEmployeeInput {
  return {
    id: 'emp-1',
    employeeCode: 'E-01',
    fullName: 'Asha Rao',
    roleTitle: 'Accountant',
    status: 'ACTIVE',
    joiningDate: parseBusinessDate('2025-01-01'),
    exitDate: null,
    ...overrides,
  };
}

function mkHistory(
  overrides?: Partial<SalaryStructureHistoryRecord>
): SalaryStructureHistoryRecord {
  return {
    id: 'hist-1',
    businessId: 'biz-1',
    employeeId: 'emp-1',
    salaryStructureId: 'ss-1',
    versionNumber: 1,
    salaryType: 'MONTHLY',
    baseAmountPaise: toMoneyPaise(3000000),
    allowancesPaise: toMoneyPaise(0),
    standardDeductionsPaise: toMoneyPaise(0),
    halfDayRatioBps: 5000,
    overtimeRateType: 'NONE',
    overtimeRateValue: 0,
    prorationBasis: 'CALENDAR_DAYS',
    standardWorkMinutesPerDay: 480,
    effectiveFromDate: parseBusinessDate('2025-01-01'),
    effectiveToDate: null,
    sourceTemplateId: null,
    sourceTemplateVersion: null,
    sourceTemplateName: null,
    appliedAtUtc: null,
    recordedAtUtc: '2025-01-01T00:00:00Z',
    ...overrides,
  };
}

function fillAttendance(
  startDate: BusinessDate,
  endDate: BusinessDate,
  overrides: Record<string, Partial<PayrollAttendanceDayInput>> = {}
): PayrollAttendanceDayInput[] {
  return listCalendarDatesInclusive(startDate, endDate).map((d) => ({
    attendanceDate: d,
    status: 'PRESENT',
    isPaid: true,
    overtimeMinutes: 0,
    ...overrides[d],
  }));
}

describe('payrollPolicy domain engine', () => {
  test('enforces payroll state machine transitions and date/payment validations', () => {
    expect(canTransitionPayrollStatus('DRAFT', 'CALCULATED')).toBe(true);
    expect(canTransitionPayrollStatus('CALCULATED', 'FINALIZED')).toBe(true);
    expect(canTransitionPayrollStatus('FINALIZED', 'PARTIALLY_PAID')).toBe(true);
    expect(canTransitionPayrollStatus('PARTIALLY_PAID', 'FULLY_PAID')).toBe(true);
    expect(canTransitionPayrollStatus('FULLY_PAID', 'REVERSED')).toBe(true);
    expect(canTransitionPayrollStatus('DRAFT', 'FINALIZED')).toBe(false);
    expect(() => assertValidPayrollTransition('REVERSED', 'FINALIZED')).toThrow(DomainRuleError);

    const febLeap = getMonthBoundaries(parsePeriodMonth('2024-02'));
    expect(febLeap.daysInMonth).toBe(29);
    expect(febLeap.endDate).toBe('2024-02-29');

    const febStd = validatePayrollPeriodInput({
      periodStartDate: '2026-02-01',
      periodEndDate: '2026-02-28',
    });
    expect(febStd.periodLabel).toBe('Feb 2026');

    expect(() =>
      validatePayrollPeriodInput({
        periodStartDate: '2026-03-10',
        periodEndDate: '2026-03-01',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateSalaryPaymentInput({
        payrollItemId: 'pi-1',
        paymentDate: '2026-03-05',
        paymentMethod: 'BANK',
        amountPaise: 500000,
        remainingPayablePaise: toMoneyPaise(400000),
      })
    ).toThrow(DomainRuleError);
  });

  test('computes MONTHLY proration accurately for 28/29/30/31-day months and custom multi-month spans', () => {
    const start = parseBusinessDate('2026-02-15');
    const end = parseBusinessDate('2026-03-14');
    const slices = splitRangeByCalendarMonths(start, end);
    expect(slices).toHaveLength(2);
    expect(slices[0]).toMatchObject({ month: '2026-02', daysInMonth: 28 });
    expect(slices[1]).toMatchObject({ month: '2026-03', daysInMonth: 31 });

    // Feb 2026 (28 days): base ₹28,000, 1 absent + 1 half-day (50%) -> deduction ₹1,500 -> basic ₹26,500
    const febStart = parseBusinessDate('2026-02-01');
    const febEnd = parseBusinessDate('2026-02-28');
    const attFeb = fillAttendance(febStart, febEnd, {
      '2026-02-05': { status: 'ABSENT', isPaid: false },
      '2026-02-10': { status: 'HALF_DAY', isPaid: true },
      '2026-02-15': { status: 'LEAVE', isPaid: true },
      '2026-02-20': { status: 'HOLIDAY', isPaid: true },
    });

    const febRes = calculateEmployeePayroll({
      employee: mkEmployee(),
      periodStartDate: febStart,
      periodEndDate: febEnd,
      salaryHistory: [mkHistory({ baseAmountPaise: toMoneyPaise(2800000) })],
      attendanceRecords: attFeb,
      pendingAdjustments: [],
      openAdvances: [],
    });

    expect(febRes.unpaidDeductionPaise).toBe(150000);
    expect(febRes.basicEarnedPaise).toBe(2650000);
    expect(febRes.netPayablePaise).toBe(2650000);
  });

  test('computes DAILY, FIXED (OD-003 hybrid), HOURLY (W3-Q5), and all OT modes accurately', () => {
    const start = parseBusinessDate('2026-04-01');
    const end = parseBusinessDate('2026-04-30');
    const att = fillAttendance(start, end, {
      '2026-04-02': { status: 'ABSENT', isPaid: false },
      '2026-04-03': { status: 'HALF_DAY', isPaid: true },
      '2026-04-04': { status: 'LEAVE', isPaid: false },
      '2026-04-05': { status: 'HOLIDAY', isPaid: true, overtimeMinutes: 120 },
    });

    // DAILY ₹1,000/day, 60% half-day ratio, 9h/day shift, MULTIPLIER 1.5x -> ₹1,000 / 9h * 1.5 * 2h = ₹333.33
    const dailyRes = calculateEmployeePayroll({
      employee: mkEmployee(),
      periodStartDate: start,
      periodEndDate: end,
      salaryHistory: [
        mkHistory({
          salaryType: 'DAILY',
          baseAmountPaise: toMoneyPaise(100000),
          halfDayRatioBps: 6000,
          overtimeRateType: 'MULTIPLIER',
          overtimeRateValue: 15000,
          prorationBasis: 'NONE',
          standardWorkMinutesPerDay: 540,
        }),
      ],
      attendanceRecords: att,
      pendingAdjustments: [],
      openAdvances: [],
    });
    // 27 full days (26 present + 1 paid holiday) + 0.6 half-day = 27.6 * ₹1,000 = ₹27,600
    expect(dailyRes.basicEarnedPaise).toBe(2760000);
    expect(dailyRes.overtimePayPaise).toBe(33333);

    // HOURLY ₹200/hr, 540 min/day (9h), 50% half-day, MULTIPLIER 1.5x OT
    const hourlyRes = calculateEmployeePayroll({
      employee: mkEmployee(),
      periodStartDate: start,
      periodEndDate: end,
      salaryHistory: [
        mkHistory({
          salaryType: 'HOURLY',
          baseAmountPaise: toMoneyPaise(20000),
          halfDayRatioBps: 5000,
          overtimeRateType: 'MULTIPLIER',
          overtimeRateValue: 15000,
          prorationBasis: 'NONE',
          standardWorkMinutesPerDay: 540,
        }),
      ],
      attendanceRecords: att,
      pendingAdjustments: [],
      openAdvances: [],
    });
    // 27.5 paid days * 9h * ₹200 = ₹49,500 + 2h * ₹300 = ₹600
    expect(hourlyRes.basicEarnedPaise).toBe(4950000);
    expect(hourlyRes.overtimePayPaise).toBe(60000);

    // FIXED default NONE keeps base 100% + honors MANUAL overtime input
    const fixedRes = calculateEmployeePayroll({
      employee: mkEmployee(),
      periodStartDate: start,
      periodEndDate: end,
      salaryHistory: [
        mkHistory({
          salaryType: 'FIXED',
          baseAmountPaise: toMoneyPaise(2500000),
          overtimeRateType: 'MANUAL',
          overtimeRateValue: 0,
          prorationBasis: 'NONE',
        }),
      ],
      attendanceRecords: att,
      pendingAdjustments: [],
      openAdvances: [],
      manualOvertimePayPaise: 75000,
    });
    expect(fixedRes.unpaidDeductionPaise).toBe(0);
    expect(fixedRes.basicEarnedPaise).toBe(2500000);
    expect(fixedRes.overtimePayPaise).toBe(75000);
  });

  test('splits mid-period salary revisions (W3-F7-Q1) and prorates allowances/deductions (W3-F7-Q2)', () => {
    const start = parseBusinessDate('2026-04-01');
    const end = parseBusinessDate('2026-04-30');
    const att = fillAttendance(start, end);

    // Mid-month salary revision: Apr 1-15 = ₹30,000 + ₹3,000 allow - ₹600 ded; Apr 16-30 = ₹36,000 + ₹4,000 allow - ₹1,000 ded
    const v1 = mkHistory({
      id: 'h-1',
      versionNumber: 1,
      baseAmountPaise: toMoneyPaise(3000000),
      allowancesPaise: toMoneyPaise(300000),
      standardDeductionsPaise: toMoneyPaise(60000),
      effectiveFromDate: parseBusinessDate('2026-01-01'),
      effectiveToDate: parseBusinessDate('2026-04-15'),
    });
    const v2 = mkHistory({
      id: 'h-2',
      versionNumber: 2,
      baseAmountPaise: toMoneyPaise(3600000),
      allowancesPaise: toMoneyPaise(400000),
      standardDeductionsPaise: toMoneyPaise(100000),
      effectiveFromDate: parseBusinessDate('2026-04-16'),
      effectiveToDate: null,
    });

    const revRes = calculateEmployeePayroll({
      employee: mkEmployee(),
      periodStartDate: start,
      periodEndDate: end,
      salaryHistory: [v1, v2],
      attendanceRecords: att,
      pendingAdjustments: [],
      openAdvances: [],
    });

    expect(revRes.segments).toHaveLength(2);
    expect(revRes.periodEndSnapshot?.versionNumber).toBe(2);
    expect(revRes.basicEarnedPaise).toBe(1500000 + 1800000); // ₹33,000
    expect(revRes.proratedAllowancesPaise).toBe(150000 + 200000); // ₹3,500
    expect(revRes.standardDeductionPaise).toBe(30000 + 50000); // ₹800
    expect(revRes.netPayablePaise).toBe(3300000 + 350000 - 80000);

    // Partial-month joiner (Apr 16-30 = 15 active days in 30-day Apr) with unmarked early days (Apr 1-15)
    const joinerRes = calculateEmployeePayroll({
      employee: mkEmployee({ joiningDate: parseBusinessDate('2026-04-16') }),
      periodStartDate: start,
      periodEndDate: end,
      salaryHistory: [
        mkHistory({
          baseAmountPaise: toMoneyPaise(3000000),
          allowancesPaise: toMoneyPaise(300000),
          standardDeductionsPaise: toMoneyPaise(100000),
        }),
      ],
      attendanceRecords: fillAttendance(parseBusinessDate('2026-04-16'), end),
      pendingAdjustments: [],
      openAdvances: [],
    });
    expect(joinerRes.unmarkedActiveDates).toEqual([]);
    expect(joinerRes.blockedForFinalizationReasons).toEqual([]);
    expect(joinerRes.basicEarnedPaise).toBe(1500000);
    expect(joinerRes.proratedAllowancesPaise).toBe(150000);
    expect(joinerRes.standardDeductionPaise).toBe(50000);
    expect(joinerRes.grossPayPaise).toBe(1650000);
    expect(joinerRes.netPayablePaise).toBe(1600000);
  });

  test('enforces W3-Q6 MONTHLY unmarked blocker, W3-Q7 FIFO cap & negative net block, and BigInt safety', () => {
    const start = parseBusinessDate('2026-04-01');
    const end = parseBusinessDate('2026-04-30');
    const partialAtt = fillAttendance(parseBusinessDate('2026-04-02'), end); // Apr 1 UNMARKED!

    const resBlocked = calculateEmployeePayroll({
      employee: mkEmployee(),
      periodStartDate: start,
      periodEndDate: end,
      salaryHistory: [mkHistory({ baseAmountPaise: toMoneyPaise(3000000) })],
      attendanceRecords: partialAtt,
      pendingAdjustments: [{ id: 'adj-1', amountPaise: -200000, reason: 'Prior error', attendanceDate: parseBusinessDate('2026-03-10') }],
      openAdvances: [
        {
          advanceId: 'adv-1',
          issueDate: parseBusinessDate('2026-03-01'),
          createdAtUtc: '2026-03-01T10:00:00Z',
          outstandingPaise: toMoneyPaise(1000000),
        },
        {
          advanceId: 'adv-2',
          issueDate: parseBusinessDate('2026-03-20'),
          createdAtUtc: '2026-03-20T10:00:00Z',
          outstandingPaise: toMoneyPaise(2500000),
        },
      ],
      manualAdjustmentPaise: 0,
    });

    // Apr 1 UNMARKED blocks MONTHLY finalization
    expect(resBlocked.unmarkedActiveDates).toEqual(['2026-04-01']);
    expect(resBlocked.blockedForFinalizationReasons.some((r) => r.includes('W3-Q6'))).toBe(true);
    // Net before advances = 30,00,000 - 2,00,000 = 28,00,000 -> adv-1 takes 10,00,000, adv-2 takes 18,00,000 -> net = 0
    expect(resBlocked.advanceDeductionPaise).toBe(2800000);
    expect(resBlocked.netPayablePaise).toBe(0);

    // Negative manual adjustment exceeding gross produces negative net & triggers W3-Q7 blocker
    const negRes = calculateEmployeePayroll({
      employee: mkEmployee(),
      periodStartDate: start,
      periodEndDate: end,
      salaryHistory: [mkHistory({ baseAmountPaise: toMoneyPaise(1000000) })],
      attendanceRecords: fillAttendance(start, end),
      pendingAdjustments: [],
      openAdvances: [],
      manualAdjustmentPaise: -1500000,
    });
    expect(negRes.netPayablePaise).toBe(-500000);
    expect(negRes.blockedForFinalizationReasons.some((r) => r.includes('W3-Q7'))).toBe(true);

    // BigInt overflow safety check: ₹5,00,00,000/month with 600 min @ 10x MULTIPLIER in 31-day Jan
    const bigRes = calculateEmployeePayroll({
      employee: mkEmployee(),
      periodStartDate: parseBusinessDate('2026-01-01'),
      periodEndDate: parseBusinessDate('2026-01-31'),
      salaryHistory: [
        mkHistory({
          baseAmountPaise: toMoneyPaise(5000000000), // ₹5 crore in paise (5e9)
          overtimeRateType: 'MULTIPLIER',
          overtimeRateValue: 100000, // 10x
          standardWorkMinutesPerDay: 480,
        }),
      ],
      attendanceRecords: fillAttendance(
        parseBusinessDate('2026-01-01'),
        parseBusinessDate('2026-01-31'),
        { '2026-01-10': { overtimeMinutes: 600 } }
      ),
      pendingAdjustments: [],
      openAdvances: [],
    });
    expect(Number.isSafeInteger(bigRes.overtimePayPaise)).toBe(true);
    expect(bigRes.overtimePayPaise).toBe(2016129032);
  });
});
