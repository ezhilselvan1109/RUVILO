import { parseBusinessDate } from '@core/domain/BusinessDate';
import { ValidationError } from '@core/errors/AppError';
import {
  computeControlledPayrollDeltaPaise,
  parseAttendanceStatus,
  resolveAttendancePaidFlag,
  summarizeMonthlyAttendance,
  validateAttendanceDateForEmployee,
  validateAttendanceReason,
  validateOvertimeMinutes,
  type AttendanceRecord,
} from '@features/attendance/domain/attendancePolicy';

describe('Feature 4 — Attendance Domain Policy & Calculators (Unit)', () => {
  test('validates attendance statuses and rejects unknown values', () => {
    expect(parseAttendanceStatus('present')).toBe('PRESENT');
    expect(parseAttendanceStatus('ABSENT')).toBe('ABSENT');
    expect(parseAttendanceStatus('half_day')).toBe('HALF_DAY');
    expect(parseAttendanceStatus('leave')).toBe('LEAVE');
    expect(parseAttendanceStatus('holiday')).toBe('HOLIDAY');
    expect(() => parseAttendanceStatus('SICK')).toThrow(ValidationError);
  });

  test('enforces OD-012 Paid/Unpaid Leave classification and Holiday default Paid', () => {
    expect(resolveAttendancePaidFlag('PRESENT')).toBe(true);
    expect(resolveAttendancePaidFlag('HALF_DAY')).toBe(true);
    expect(resolveAttendancePaidFlag('ABSENT')).toBe(false);

    // Holiday defaults to Paid unless explicitly toggled unpaid.
    expect(resolveAttendancePaidFlag('HOLIDAY')).toBe(true);
    expect(resolveAttendancePaidFlag('HOLIDAY', false)).toBe(false);

    // Leave MUST explicitly specify Paid vs Unpaid (OD-012 Option A).
    expect(() => resolveAttendancePaidFlag('LEAVE')).toThrow(ValidationError);
    expect(() => resolveAttendancePaidFlag('LEAVE', null)).toThrow(ValidationError);
    expect(resolveAttendancePaidFlag('LEAVE', true)).toBe(true);
    expect(resolveAttendancePaidFlag('LEAVE', false)).toBe(false);
  });

  test('validates attendance date, employee lifecycle boundaries, overtime, and correction reasons', () => {
    const join = parseBusinessDate('2026-10-01');
    const exit = parseBusinessDate('2026-11-30');

    expect(
      validateAttendanceDateForEmployee({
        attendanceDateRaw: '2026-10-15',
        joiningDate: join,
        exitDate: null,
        employeeStatus: 'ACTIVE',
      })
    ).toBe('2026-10-15');

    // Invalid calendar dates rejected.
    expect(() =>
      validateAttendanceDateForEmployee({
        attendanceDateRaw: '2026-02-30',
        joiningDate: join,
        exitDate: null,
        employeeStatus: 'ACTIVE',
      })
    ).toThrow(ValidationError);

    // Pre-joining date blocked unless override requested.
    expect(() =>
      validateAttendanceDateForEmployee({
        attendanceDateRaw: '2026-09-30',
        joiningDate: join,
        exitDate: null,
        employeeStatus: 'ACTIVE',
      })
    ).toThrow(ValidationError);

    // Inactive employee blocked for new attendance entry.
    expect(() =>
      validateAttendanceDateForEmployee({
        attendanceDateRaw: '2026-11-10',
        joiningDate: join,
        exitDate: exit,
        employeeStatus: 'INACTIVE',
      })
    ).toThrow(ValidationError);

    // Overtime bounds 0..1440.
    expect(validateOvertimeMinutes(0)).toBe(0);
    expect(validateOvertimeMinutes(90)).toBe(90);
    expect(() => validateOvertimeMinutes(-1)).toThrow(ValidationError);
    expect(() => validateOvertimeMinutes(1441)).toThrow(ValidationError);
    expect(() => validateOvertimeMinutes(12.5)).toThrow(ValidationError);

    // Finalized payroll correction requires explicit non-blank reason.
    expect(() => validateAttendanceReason('   ', true)).toThrow(ValidationError);
    expect(validateAttendanceReason('Verified punch log', true)).toBe('Verified punch log');
  });

  test('computes OD-002 controlled payroll adjustment deltas without mutating finalized payroll', () => {
    // MONTHLY with CALENDAR_DAYS proration in 31-day Jan: base ₹31,000 => ₹1,000/day
    const monthlyJanDelta = computeControlledPayrollDeltaPaise({
      snapshot: {
        payrollItemId: 'pi-1',
        salaryType: 'MONTHLY',
        baseAmountPaise: 3100000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 10000, // ₹100/hr OT
        prorationBasis: 'CALENDAR_DAYS',
      },
      attendanceDate: parseBusinessDate('2026-01-15'),
      previousStatus: 'ABSENT',
      previousIsPaid: false,
      previousOvertimeMinutes: 0,
      newStatus: 'PRESENT',
      newIsPaid: true,
      newOvertimeMinutes: 60, // +1 hr OT
    });
    expect(monthlyJanDelta).toBe(100000 + 10000); // +₹1,000 base + ₹100 OT = +₹1,100

    // FIXED with NONE proration by default (`OD-003` hybrid): base delta = 0 when flipping Absent <-> Present
    const fixedDelta = computeControlledPayrollDeltaPaise({
      snapshot: {
        payrollItemId: 'pi-2',
        salaryType: 'FIXED',
        baseAmountPaise: 2500000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'NONE',
        overtimeRateValue: 0,
        prorationBasis: 'NONE',
      },
      attendanceDate: parseBusinessDate('2026-01-15'),
      previousStatus: 'PRESENT',
      previousIsPaid: true,
      previousOvertimeMinutes: 0,
      newStatus: 'ABSENT',
      newIsPaid: false,
      newOvertimeMinutes: 0,
    });
    expect(fixedDelta).toBe(0);
  });

  test('summarizes monthly attendance accurately with unmarked days separated (AC-ATTENDANCE-004)', () => {
    const mk = (day: number, status: AttendanceRecord['status'], isPaid: boolean, ot = 0): AttendanceRecord => ({
      id: `a-${day}`,
      businessId: 'biz-1',
      employeeId: 'emp-1',
      attendanceDate: parseBusinessDate(`2026-12-${String(day).padStart(2, '0')}`),
      status,
      isPaid,
      overtimeMinutes: ot,
      notes: null,
      createdAtUtc: '2026-12-03T00:00:00Z',
      updatedAtUtc: '2026-12-03T00:00:00Z',
    });

    const records: AttendanceRecord[] = [
      ...Array.from({ length: 20 }, (_, i) => mk(i + 1, 'PRESENT', true, i === 0 ? 240 : 0)),
      mk(21, 'ABSENT', false),
      mk(22, 'ABSENT', false),
      mk(23, 'HALF_DAY', true),
      mk(24, 'LEAVE', true),
      mk(25, 'HOLIDAY', true),
    ];

    const summary = summarizeMonthlyAttendance('2026-12', records);
    expect(summary.totalDaysInMonth).toBe(31);
    expect(summary.presentCount).toBe(20);
    expect(summary.absentCount).toBe(2);
    expect(summary.halfDayCount).toBe(1);
    expect(summary.leaveCount).toBe(1);
    expect(summary.paidLeaveCount).toBe(1);
    expect(summary.unpaidLeaveCount).toBe(0);
    expect(summary.holidayCount).toBe(1);
    expect(summary.totalOvertimeMinutes).toBe(240); // 4 hrs OT
    expect(summary.markedDays).toBe(25);
    expect(summary.unmarkedDays).toBe(6);
  });
});
