import crypto from 'node:crypto';
import {
  DomainRuleError,
  TenantIsolationError,
  ValidationError,
} from '@core/errors/AppError';
import { useSessionStore } from '@core/session/SessionStore';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS } from '@database/migrations';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import { SQLiteAttendanceRepository } from '@features/attendance/repositories/AttendanceRepository';
import { AttendanceUseCases } from '@features/attendance/use-cases/AttendanceUseCases';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

async function setupHarness() {
  const conn = new NodeSQLiteConnection(':memory:');
  await conn.execAsync('PRAGMA foreign_keys = ON;');
  const txManager = new TransactionManager(conn);
  const runner = new MigrationRunner(conn, txManager, APP_MIGRATIONS);
  await runner.runPendingMigrations();

  const random16 = async () => new Uint8Array(crypto.randomBytes(16));
  const ownerRepo = new SQLiteOwnerRepository(conn, txManager);
  const businessRepo = new SQLiteBusinessRepository(conn, txManager, random16);
  const employeeRepo = new SQLiteEmployeeRepository(conn, txManager);
  const attendanceRepo = new SQLiteAttendanceRepository(conn, txManager);

  const ownerUseCases = new OwnerUseCases(ownerRepo, businessRepo, undefined, random16);
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);
  const attendanceUseCases = new AttendanceUseCases(attendanceRepo, random16);

  useSessionStore.getState().resetSessionState();

  return {
    conn,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    attendanceUseCases,
    attendanceRepo,
  };
}

describe('Feature 4 — Attendance Management Integration (SQLite, OD-002, OD-012, Isolation)', () => {
  test('marks all 5 statuses, syncs leave_records, enforces OD-012 paid/unpaid leave & holiday defaults, and blocks duplicates (AC-ATTENDANCE-001/002)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, attendanceUseCases } =
      await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Att' });
      const biz = await businessUseCases.createBusiness({
        name: 'Retail One',
        businessType: 'Retail Shop',
      });
      const emp = await employeeUseCases.createEmployee({
        fullName: 'Kiran Rao',
        employeeCode: 'RET-01',
        joiningDate: '2026-11-01',
      });

      // Holiday defaults to paid=true (OD-012).
      const hol = await attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-12-01',
        status: 'HOLIDAY',
      });
      expect(hol.isPaid).toBe(true);

      // Leave MUST explicitly specify Paid vs Unpaid (OD-012).
      await expect(
        attendanceUseCases.markSingleAttendance({
          employeeId: emp.id,
          attendanceDate: '2026-12-02',
          status: 'LEAVE',
        })
      ).rejects.toThrow(ValidationError);

      // Explicit Paid Leave & Unpaid Leave persist cleanly and mirror to leave_records.
      const paidLeave = await attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-12-02',
        status: 'LEAVE',
        isPaid: true,
        notes: 'Approved festival leave',
      });
      expect(paidLeave.isPaid).toBe(true);

      const leaveRow = await conn.getFirstAsync<{ is_paid: number; attendance_id: string }>(
        `SELECT is_paid, attendance_id FROM leave_records WHERE business_id = ? AND employee_id = ? AND leave_date = '2026-12-02';`,
        [biz.id, emp.id]
      );
      expect(leaveRow?.is_paid).toBe(1);
      expect(leaveRow?.attendance_id).toBe(paidLeave.id);

      // Remaining statuses persist offline.
      await attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-12-03',
        status: 'PRESENT',
        overtimeMinutes: 45,
      });
      await attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-12-04',
        status: 'ABSENT',
      });
      await attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-12-05',
        status: 'HALF_DAY',
      });
      await attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-12-06',
        status: 'LEAVE',
        isPaid: false,
      });

      // Duplicate entry for the same employee and date is rejected without creating a second row.
      await expect(
        attendanceUseCases.markSingleAttendance({
          employeeId: emp.id,
          attendanceDate: '2026-12-03',
          status: 'ABSENT',
        })
      ).rejects.toThrow(DomainRuleError);

      // Correcting LEAVE -> PRESENT removes leave_records entry and stores correction history.
      const corrected = await attendanceUseCases.correctAttendanceWithAudit({
        employeeId: emp.id,
        attendanceDate: '2026-12-02',
        status: 'PRESENT',
        overtimeMinutes: 30,
        reason: 'Employee worked half-day later confirmed full shift',
      });
      expect(corrected.record.status).toBe('PRESENT');
      expect(corrected.correction?.previousStatus).toBe('LEAVE');
      expect(corrected.correction?.newOvertimeMinutes).toBe(30);

      const leaveCleared = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM leave_records WHERE business_id = ? AND employee_id = ? AND leave_date = '2026-12-02';`,
        [biz.id, emp.id]
      );
      expect(leaveCleared).toBeNull();

      const monthly = await attendanceUseCases.getMonthlyAttendanceSummary({
        periodMonth: '2026-12',
        employeeId: emp.id,
      });
      expect(monthly.summary.presentCount).toBe(2);
      expect(monthly.summary.absentCount).toBe(1);
      expect(monthly.summary.halfDayCount).toBe(1);
      expect(monthly.summary.leaveCount).toBe(1);
      expect(monthly.summary.unpaidLeaveCount).toBe(1);
      expect(monthly.summary.holidayCount).toBe(1);
      expect(monthly.summary.totalOvertimeMinutes).toBe(75);
      expect(monthly.summary.markedDays).toBe(6);
      expect(monthly.summary.unmarkedDays).toBe(25);
    } finally {
      await conn.closeAsync();
    }
  });

  test('supports atomic bulk attendance for 200 employees and rolls back whole batch on validation failure', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, attendanceUseCases } =
      await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Bulk' });
      const biz = await businessUseCases.createBusiness({
        name: 'Factory 200',
        businessType: 'Wholesale & Trading',
      });

      const staffIds: string[] = [];
      for (let i = 1; i <= 200; i++) {
        const emp = await employeeUseCases.createEmployee({
          fullName: `Worker ${String(i).padStart(3, '0')}`,
          employeeCode: `F-${String(i).padStart(3, '0')}`,
          joiningDate: '2026-11-01',
        });
        staffIds.push(emp.id);
      }

      const startMs = Date.now();
      const bulkRes = await attendanceUseCases.bulkMarkAttendance({
        attendanceDate: '2026-12-03',
        entries: staffIds.map((employeeId, idx) => ({
          employeeId,
          status: idx % 20 === 0 ? 'HALF_DAY' : 'PRESENT',
          overtimeMinutes: idx % 10 === 0 ? 30 : 0,
        })),
      });
      const elapsedMs = Date.now() - startMs;

      expect(bulkRes.createdCount).toBe(200);
      expect(bulkRes.updatedCount).toBe(0);
      // Enforce NFR-PERF-001 target (<= 600 ms for 200 employees bulk attendance)
      expect(elapsedMs).toBeLessThanOrEqual(600);

      const board = await attendanceUseCases.getDailyBoard({ attendanceDate: '2026-12-03' });
      expect(board.summary.totalEmployees).toBe(200);
      expect(board.summary.markedCount).toBe(200);
      expect(board.summary.halfDayCount).toBe(10);
      expect(board.summary.presentCount).toBe(190);

      // Atomic rollback test: mark 2nd inactive employee inside another day's batch -> whole batch must roll back.
      await employeeUseCases.deactivateEmployee(staffIds[1], '2026-12-03');
      await expect(
        attendanceUseCases.bulkMarkAttendance({
          attendanceDate: '2026-12-04',
          entries: [
            { employeeId: staffIds[0], status: 'PRESENT' },
            { employeeId: staffIds[1], status: 'PRESENT' }, // Inactive employee triggers error!
          ],
        })
      ).rejects.toThrow(ValidationError);

      const rolledBackCount = await conn.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM attendance WHERE business_id = ? AND attendance_date = '2026-12-04';`,
        [biz.id]
      );
      expect(rolledBackCount?.cnt).toBe(0);
    } finally {
      await conn.closeAsync();
    }
  });

  test('protects finalized payroll snapshots and generates OD-002 audit history & pending adjustments', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, attendanceUseCases } =
      await setupHarness();
    try {
      const owner = await ownerUseCases.createOwner({ displayName: 'Owner Payroll Lock' });
      const biz = await businessUseCases.createBusiness({
        name: 'Textiles Hub',
        businessType: 'Retail Shop',
      });
      const emp = await employeeUseCases.createEmployee({
        fullName: 'Arjun S',
        employeeCode: 'TX-01',
        joiningDate: '2026-01-01',
      });

      // Mark attendance in Jan 2026 before payroll finalization.
      await attendanceUseCases.markSingleAttendance({
        employeeId: emp.id,
        attendanceDate: '2026-01-12',
        status: 'ABSENT',
      });

      // Finalize Jan 2026 payroll (MONTHLY ₹31,000, CALENDAR_DAYS, OT FIXED_HOURLY ₹100/hr).
      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date, status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-jan26', ?, ?, 'Jan 2026', '2026-01-01', '2026-01-31', 'FINALIZED', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z');`,
        [biz.id, owner.id]
      );
      await conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days,
          overtime_minutes, basic_earned_paise, overtime_pay_paise, gross_pay_paise,
          unpaid_deduction_paise, standard_deduction_paise, controlled_adjustment_paise,
          manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise, status,
          finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES (
          'pi-jan26', ?, 'pp-jan26', ?, 'Arjun S', 'TX-01',
          'MONTHLY', 3100000, 0, 0, 5000, 'FIXED_HOURLY', 10000, 'CALENDAR_DAYS',
          25, 1, 0, 0, 0, 5, 0, 3000000, 0, 3000000, 100000, 0, 0, 0, 0, 3000000, 0, 'FINALIZED',
          '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z'
        );`,
        [biz.id, emp.id]
      );

      // Post-finalization correction WITHOUT reason fails cleanly.
      await expect(
        attendanceUseCases.correctAttendanceWithAudit({
          employeeId: emp.id,
          attendanceDate: '2026-01-12',
          status: 'PRESENT',
          overtimeMinutes: 60,
          reason: '   ',
        })
      ).rejects.toThrow(ValidationError);

      // Post-finalization correction WITH reason records audit + PENDING adjustment while payroll_items stays immutable.
      const res = await attendanceUseCases.correctAttendanceWithAudit({
        employeeId: emp.id,
        attendanceDate: '2026-01-12',
        status: 'PRESENT',
        overtimeMinutes: 60,
        reason: 'Biometric device offline; supervisor verified shift',
      });
      expect(res.record.status).toBe('PRESENT');
      expect(res.correction?.coveredByFinalizedPayrollItemId).toBe('pi-jan26');
      expect(res.adjustmentPaise).toBe(110000); // +₹1,000 day + ₹100 1h OT

      // Finalized payroll snapshot untouched!
      const frozenItem = await conn.getFirstAsync<{
        absent_days: number;
        present_days: number;
        net_payable_paise: number;
      }>(`SELECT absent_days, present_days, net_payable_paise FROM payroll_items WHERE id = 'pi-jan26';`);
      expect(frozenItem).toEqual({
        absent_days: 1,
        present_days: 25,
        net_payable_paise: 3000000,
      });

      const pendingAdjustments = await attendanceUseCases.listPendingPayrollAdjustments(emp.id);
      expect(pendingAdjustments).toHaveLength(1);
      expect(pendingAdjustments[0].adjustmentAmountPaise).toBe(110000);
      expect(pendingAdjustments[0].status).toBe('PENDING');
    } finally {
      await conn.closeAsync();
    }
  });

  test('covers all 10 finalized-payroll attendance correction scenarios using frozen snapshots without mutating finalized payroll items (OD-002, OD-011, OD-012)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, attendanceUseCases } =
      await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Payroll Matrix' });
      const biz = await businessUseCases.createBusiness({
        name: 'Apex Precision Works',
        businessType: 'Service Business',
      });
      const emp = await employeeUseCases.createEmployee({
        fullName: 'Deepak Nair',
        employeeCode: 'APX-01',
        joiningDate: '2025-12-01',
      });

      const ts = '2026-02-01T10:00:00.000Z';
      const mark = (
        attendanceDate: string,
        status: 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'LEAVE' | 'HOLIDAY',
        options?: { isPaid?: boolean; overtimeMinutes?: number }
      ) =>
        attendanceUseCases.markSingleAttendance({
          employeeId: emp.id,
          attendanceDate,
          status,
          isPaid: options?.isPaid,
          overtimeMinutes: options?.overtimeMinutes,
        });

      // Seed initial attendance before payroll finalization across Scenarios 1-10.
      await mark('2026-01-05', 'PRESENT'); // #1 PRESENT -> ABSENT
      await mark('2026-01-06', 'ABSENT'); // #2 ABSENT -> PRESENT
      await mark('2026-01-07', 'PRESENT'); // #3 PRESENT -> HALF_DAY
      await mark('2026-01-08', 'HALF_DAY'); // #4 HALF_DAY -> PRESENT
      await mark('2026-01-09', 'LEAVE', { isPaid: true }); // #5 Paid LEAVE -> Unpaid LEAVE
      await mark('2026-01-10', 'LEAVE', { isPaid: false }); // #6 Unpaid LEAVE -> Paid LEAVE
      await mark('2026-01-11', 'HOLIDAY', { isPaid: true }); // #7a Paid HOLIDAY -> PRESENT
      await mark('2026-01-12', 'HOLIDAY', { isPaid: false }); // #7b Unpaid HOLIDAY -> PRESENT
      await mark('2026-01-13', 'PRESENT'); // #8a PRESENT -> Paid HOLIDAY
      await mark('2026-01-14', 'PRESENT'); // #8b PRESENT -> Unpaid HOLIDAY
      await mark('2026-01-15', 'PRESENT', { overtimeMinutes: 30 }); // #9 OT +45m then -60m
      await mark('2026-01-16', 'PRESENT'); // #10 Repeated corrections: PRESENT -> HALF_DAY -> ABSENT

      // Insert finalized January 2026 payroll period & frozen snapshot:
      // Monthly = 3,100,000 paise over 31 days => 100,000 paise/day; Half-day = 50,000 paise (5000 bps);
      // Fixed hourly OT = 12,000 paise/hr => 200 paise/min (exact integer math).
      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, 'FINALIZED', ?, ?, ?);`,
        [
          'pp-jan26-matrix',
          biz.id,
          useSessionStore.getState().activeOwnerId!,
          'January 2026',
          '2026-01-01',
          '2026-01-31',
          ts,
          ts,
          ts,
        ]
      );

      await conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days, overtime_minutes,
          basic_earned_paise, overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
          controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, 'MONTHLY', 3100000, 0, 0, 5000, 'FIXED_HOURLY', 12000, 'CALENDAR_DAYS',
          6, 1, 1, 1, 1, 2, 30, 3100000, 6000, 3106000, 200000, 0, 0, 0, 0, 2906000, 0, 'FINALIZED', ?, ?, ?);`,
        ['pi-jan26-matrix', biz.id, 'pp-jan26-matrix', emp.id, 'Deepak Nair', 'APX-01', ts, ts, ts]
      );

      // Seed a pre-existing PENDING adjustment (#10 prerequisite) so we verify it stays preserved and untouched.
      await conn.runAsync(
        `INSERT INTO attendance_correction_history (
          id, business_id, attendance_id, employee_id, attendance_date,
          previous_status, new_status, previous_is_paid, new_is_paid,
          previous_overtime_minutes, new_overtime_minutes, reason,
          covered_by_finalized_payroll_item_id, corrected_at_utc
        ) SELECT ?, ?, id, ?, '2026-01-05', 'ABSENT', 'PRESENT', 0, 1, 0, 0, ?, 'pi-jan26-matrix', ?
          FROM attendance WHERE business_id = ? AND employee_id = ? AND attendance_date = '2026-01-05';`,
        ['ach-preexisting', biz.id, emp.id, 'Prior approved pending delta', ts, biz.id, emp.id]
      );
      await conn.runAsync(
        `INSERT INTO payroll_adjustments (
          id, business_id, employee_id, source_payroll_item_id, attendance_correction_id,
          target_payroll_item_id, adjustment_amount_paise, reason, status, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, 'pi-jan26-matrix', 'ach-preexisting', NULL, 25000, ?, 'PENDING', ?, ?);`,
        ['pa-preexisting', biz.id, emp.id, 'Prior approved pending delta', ts, ts]
      );

      const snapshotBefore = await conn.getFirstAsync<Record<string, unknown>>(
        `SELECT * FROM payroll_items WHERE id = 'pi-jan26-matrix';`
      );

      const correct = (
        attendanceDate: string,
        status: 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'LEAVE' | 'HOLIDAY',
        reason: string,
        options?: { isPaid?: boolean; overtimeMinutes?: number }
      ) =>
        attendanceUseCases.correctAttendanceWithAudit({
          employeeId: emp.id,
          attendanceDate,
          status,
          isPaid: options?.isPaid,
          overtimeMinutes: options?.overtimeMinutes,
          reason,
        });

      // 1. PRESENT -> ABSENT (-100,000 paise)
      const c1 = await correct('2026-01-05', 'ABSENT', 'Case 1: PRESENT to ABSENT');
      expect(c1.adjustmentPaise).toBe(-100000);

      // 2. ABSENT -> PRESENT (+100,000 paise)
      const c2 = await correct('2026-01-06', 'PRESENT', 'Case 2: ABSENT to PRESENT');
      expect(c2.adjustmentPaise).toBe(100000);

      // 3. PRESENT -> HALF_DAY (-50,000 paise)
      const c3 = await correct('2026-01-07', 'HALF_DAY', 'Case 3: PRESENT to HALF_DAY');
      expect(c3.adjustmentPaise).toBe(-50000);

      // 4. HALF_DAY -> PRESENT (+50,000 paise)
      const c4 = await correct('2026-01-08', 'PRESENT', 'Case 4: HALF_DAY to PRESENT');
      expect(c4.adjustmentPaise).toBe(50000);

      // 5. Paid LEAVE -> Unpaid LEAVE (-100,000 paise)
      const c5 = await correct('2026-01-09', 'LEAVE', 'Case 5: Paid LEAVE to Unpaid LEAVE', {
        isPaid: false,
      });
      expect(c5.adjustmentPaise).toBe(-100000);

      // 6. Unpaid LEAVE -> Paid LEAVE (+100,000 paise)
      const c6 = await correct('2026-01-10', 'LEAVE', 'Case 6: Unpaid LEAVE to Paid LEAVE', {
        isPaid: true,
      });
      expect(c6.adjustmentPaise).toBe(100000);

      // 7. HOLIDAY -> PRESENT (paid holiday -> 0 paise; unpaid holiday -> +100,000 paise)
      const c7Paid = await correct('2026-01-11', 'PRESENT', 'Case 7a: Paid HOLIDAY to PRESENT');
      expect(c7Paid.adjustmentPaise).toBe(0);
      const c7Unpaid = await correct('2026-01-12', 'PRESENT', 'Case 7b: Unpaid HOLIDAY to PRESENT');
      expect(c7Unpaid.adjustmentPaise).toBe(100000);

      // 8. PRESENT -> HOLIDAY (paid holiday -> 0 paise; unpaid holiday -> -100,000 paise)
      const c8Paid = await correct('2026-01-13', 'HOLIDAY', 'Case 8a: PRESENT to Paid HOLIDAY', {
        isPaid: true,
      });
      expect(c8Paid.adjustmentPaise).toBe(0);
      const c8Unpaid = await correct('2026-01-14', 'HOLIDAY', 'Case 8b: PRESENT to Unpaid HOLIDAY', {
        isPaid: false,
      });
      expect(c8Unpaid.adjustmentPaise).toBe(-100000);

      // 9. Overtime increase (30m -> 75m = +9,000 paise) and decrease (75m -> 15m = -12,000 paise)
      const c9Up = await correct('2026-01-15', 'PRESENT', 'Case 9a: Overtime increase', {
        overtimeMinutes: 75,
      });
      expect(c9Up.adjustmentPaise).toBe(9000);
      const c9Down = await correct('2026-01-15', 'PRESENT', 'Case 9b: Overtime decrease', {
        overtimeMinutes: 15,
      });
      expect(c9Down.adjustmentPaise).toBe(-12000);

      // 10. Repeated corrections on same finalized day preserve prior PENDING adjustments cumulatively.
      const c10Step1 = await correct('2026-01-16', 'HALF_DAY', 'Case 10a: PRESENT to HALF_DAY');
      expect(c10Step1.adjustmentPaise).toBe(-50000);
      const c10Step2 = await correct('2026-01-16', 'ABSENT', 'Case 10b: HALF_DAY to ABSENT');
      expect(c10Step2.adjustmentPaise).toBe(-50000);

      // Verify finalized payroll item snapshot remained 100% immutable across all 14 corrections.
      const snapshotAfter = await conn.getFirstAsync<Record<string, unknown>>(
        `SELECT * FROM payroll_items WHERE id = 'pi-jan26-matrix';`
      );
      expect(snapshotAfter).toEqual(snapshotBefore);

      // Verify pre-existing pending adjustment + all 14 new PENDING adjustments exist with integer paise only.
      const allPending = await attendanceUseCases.listPendingPayrollAdjustments(emp.id);
      expect(allPending).toHaveLength(15);
      for (const adj of allPending) {
        expect(adj.status).toBe('PENDING');
        expect(Number.isInteger(adj.adjustmentAmountPaise)).toBe(true);
      }
      const preexisting = allPending.find((a) => a.id === 'pa-preexisting');
      expect(preexisting?.adjustmentAmountPaise).toBe(25000);

      // Net pending delta across pre-existing (+25,000) + all 14 corrections (-103,000) = -78,000 paise.
      const totalPendingPaise = allPending.reduce((sum, a) => sum + a.adjustmentAmountPaise, 0);
      expect(totalPendingPaise).toBe(-78000);

      // Repeated-correction day has 2 distinct audit entries chained cleanly in correction history.
      const jan16History = await conn.getAllAsync<{
        previous_status: string;
        new_status: string;
      }>(
        `SELECT previous_status, new_status FROM attendance_correction_history
         WHERE business_id = ? AND employee_id = ? AND attendance_date = '2026-01-16'
         ORDER BY rowid ASC;`,
        [biz.id, emp.id]
      );
      expect(jan16History).toEqual([
        { previous_status: 'PRESENT', new_status: 'HALF_DAY' },
        { previous_status: 'HALF_DAY', new_status: 'ABSENT' },
      ]);
    } finally {
      await conn.closeAsync();
    }
  });

  test('enforces integer half-up rounding and DAILY / HOURLY-MULTIPLIER finalized snapshot formulas cleanly', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, attendanceUseCases } =
      await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Snapshots' });
      const biz = await businessUseCases.createBusiness({
        name: 'Workshop Delta',
        businessType: 'Service Business',
      });
      const empDaily = await employeeUseCases.createEmployee({
        fullName: 'Suresh Daily',
        employeeCode: 'D-01',
        joiningDate: '2026-01-01',
      });
      const empHourly = await employeeUseCases.createEmployee({
        fullName: 'Meena Hourly',
        employeeCode: 'H-01',
        joiningDate: '2026-01-01',
      });

      await attendanceUseCases.markSingleAttendance({
        employeeId: empDaily.id,
        attendanceDate: '2026-02-10',
        status: 'PRESENT',
      });
      await attendanceUseCases.markSingleAttendance({
        employeeId: empHourly.id,
        attendanceDate: '2026-02-10',
        status: 'PRESENT',
        overtimeMinutes: 60,
      });

      const ts = '2026-03-01T09:00:00.000Z';
      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-feb26-snap', ?, ?, 'February 2026', '2026-02-01', '2026-02-28', 'PARTIALLY_PAID', ?, ?, ?);`,
        [biz.id, useSessionStore.getState().activeOwnerId!, ts, ts, ts]
      );

      // DAILY salary = 125,000 paise/day, 3333 bps half-day, FIXED_HOURLY OT = 15,000 paise/hr.
      await conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days, overtime_minutes,
          basic_earned_paise, overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
          controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pi-feb26-daily', ?, 'pp-feb26-snap', ?, 'Suresh Daily', 'D-01', 'DAILY', 125000, 0, 0,
          3333, 'FIXED_HOURLY', 15000, 'CALENDAR_DAYS',
          1, 0, 0, 0, 0, 0, 0, 125000, 0, 125000, 0, 0, 0, 0, 0, 125000, 50000, 'PARTIALLY_PAID', ?, ?, ?);`,
        [biz.id, empDaily.id, ts, ts, ts]
      );

      // HOURLY salary = 20,000 paise/hr with 1.5x (15,000 bps) OT multiplier.
      await conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days, overtime_minutes,
          basic_earned_paise, overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
          controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pi-feb26-hourly', ?, 'pp-feb26-snap', ?, 'Meena Hourly', 'H-01', 'HOURLY', 20000, 0, 0,
          5000, 'MULTIPLIER', 15000, 'NONE',
          1, 0, 0, 0, 0, 0, 60, 160000, 30000, 190000, 0, 0, 0, 0, 0, 190000, 190000, 'FULLY_PAID', ?, ?, ?);`,
        [biz.id, empHourly.id, ts, ts, ts]
      );

      // DAILY PRESENT (125,000) -> HALF_DAY (3333 bps = roundHalfUp(125000 * 3333 / 10000) = 41,663) => delta = -83,337 paise
      const resDaily = await attendanceUseCases.correctAttendanceWithAudit({
        employeeId: empDaily.id,
        attendanceDate: '2026-02-10',
        status: 'HALF_DAY',
        reason: 'Half-day corrected against partially paid daily payroll',
      });
      expect(resDaily.adjustmentPaise).toBe(-83337);
      expect(Number.isInteger(resDaily.adjustmentPaise)).toBe(true);

      // HOURLY OT decrease 60m -> 20m (-40m) at 20,000 * 1.5x = -20,000 paise
      const resHourly = await attendanceUseCases.correctAttendanceWithAudit({
        employeeId: empHourly.id,
        attendanceDate: '2026-02-10',
        status: 'PRESENT',
        overtimeMinutes: 20,
        reason: 'Adjusted OT minutes on fully paid hourly payroll',
      });
      expect(resHourly.adjustmentPaise).toBe(-20000);
      expect(Number.isInteger(resHourly.adjustmentPaise)).toBe(true);
    } finally {
      await conn.closeAsync();
    }
  });

  test('enforces cross-owner isolation, cross-business isolation, inactive history retention, and archived business guards (OD-001)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, attendanceUseCases } =
      await setupHarness();
    try {
      await expect(
        attendanceUseCases.getDailyBoard({ attendanceDate: '2026-12-03' })
      ).rejects.toThrow(TenantIsolationError);

      const ownerA = await ownerUseCases.createOwner({ displayName: 'Owner A' });
      const bizA1 = await businessUseCases.createBusiness({
        name: 'Biz A1',
        businessType: 'Retail Shop',
      });
      const bizA2 = await businessUseCases.createBusiness({
        name: 'Biz A2',
        businessType: 'Service Business',
        activateImmediately: false,
      });
      const empA1 = await employeeUseCases.createEmployee({
        fullName: 'Ravi A1',
        employeeCode: 'A-01',
        joiningDate: '2026-10-01',
      });

      await attendanceUseCases.markSingleAttendance({
        employeeId: empA1.id,
        attendanceDate: '2026-12-01',
        status: 'PRESENT',
      });

      // Deactivate Ravi A1 after recording attendance; historical records stay inspectable.
      await employeeUseCases.deactivateEmployee(empA1.id, '2026-12-02');
      await expect(
        attendanceUseCases.markSingleAttendance({
          employeeId: empA1.id,
          attendanceDate: '2026-12-03',
          status: 'PRESENT',
        })
      ).rejects.toThrow(ValidationError);

      const histA1 = await attendanceUseCases.getMonthlyAttendanceSummary({
        periodMonth: '2026-12',
        employeeId: empA1.id,
      });
      expect(histA1.entries).toHaveLength(1);
      expect(histA1.entries[0].employeeStatus).toBe('INACTIVE');

      // Switch to Biz A2 -> zero visibility into Biz A1 employees or attendance.
      await businessUseCases.switchActiveBusiness(bizA2.id);
      const boardA2 = await attendanceUseCases.getDailyBoard({ attendanceDate: '2026-12-01' });
      expect(boardA2.items).toEqual([]);
      await expect(
        attendanceUseCases.markSingleAttendance({
          employeeId: empA1.id,
          attendanceDate: '2026-12-01',
          status: 'ABSENT',
        })
      ).rejects.toThrow(DomainRuleError);

      // Switch to Owner B -> contextless until business created; isolated after creation.
      await ownerUseCases.createOwner({ displayName: 'Owner B' });
      await businessUseCases.createBusiness({ name: 'Biz B1', businessType: 'Retail Shop' });
      await expect(
        attendanceUseCases.listPendingPayrollAdjustments(empA1.id)
      ).resolves.toEqual([]);
      await expect(
        attendanceUseCases.markSingleAttendance({
          employeeId: empA1.id,
          attendanceDate: '2026-12-02',
          status: 'PRESENT',
        })
      ).rejects.toThrow(DomainRuleError);

      // Archive Biz A1 -> Owner A can still read historical attendance, while writes are rejected (OD-001).
      await ownerUseCases.switchActiveOwner(ownerA.id);
      await businessUseCases.switchActiveBusiness(bizA1.id);
      await businessUseCases.archiveBusiness(bizA1.id);
      useSessionStore.getState().setActiveBusiness(bizA1.id, bizA1.name, bizA1.currencyCode);

      const boardArchived = await attendanceUseCases.getDailyBoard({ attendanceDate: '2026-12-01' });
      expect(boardArchived.isArchivedBusiness).toBe(true);
      expect(boardArchived.items).toHaveLength(1);
      await expect(
        attendanceUseCases.correctAttendanceWithAudit({
          employeeId: empA1.id,
          attendanceDate: '2026-12-01',
          status: 'ABSENT',
          reason: 'Should fail on archived business',
        })
      ).rejects.toThrow(DomainRuleError);
    } finally {
      await conn.closeAsync();
    }
  });

  test('reads pi.standard_work_minutes_snapshot from SQLite for W3-Q5 HOURLY & MULTIPLIER OT delta parity', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, attendanceUseCases } =
      await setupHarness();
    try {
      const owner = await ownerUseCases.createOwner({ displayName: 'Owner Shift' });
      const biz = await businessUseCases.createBusiness({
        name: 'Shift Mfg Co',
        businessType: 'Small Manufacturing',
      });
      const hourlyEmp = await employeeUseCases.createEmployee({
        fullName: 'Vikram Hourly',
        employeeCode: 'HR-09',
        joiningDate: '2026-04-01',
      });

      await attendanceUseCases.markSingleAttendance({
        employeeId: hourlyEmp.id,
        attendanceDate: '2026-04-05',
        status: 'ABSENT',
      });

      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date, status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-apr26', ?, ?, 'Apr 2026', '2026-04-01', '2026-04-30', 'FINALIZED', '2026-05-01T00:00:00Z', '2026-05-01T00:00:00Z', '2026-05-01T00:00:00Z');`,
        [biz.id, owner.id]
      );
      await conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          standard_work_minutes_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days,
          overtime_minutes, basic_earned_paise, overtime_pay_paise, gross_pay_paise,
          unpaid_deduction_paise, standard_deduction_paise, controlled_adjustment_paise,
          manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise, status,
          finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES (
          'pi-apr26', ?, 'pp-apr26', ?, 'Vikram Hourly', 'HR-09',
          'HOURLY', 20000, 0, 0, 5000, 'MULTIPLIER', 15000, 'NONE', 540,
          20, 1, 0, 0, 0, 0, 0, 3600000, 0, 3600000, 0, 0, 0, 0, 0, 3600000, 0, 'FINALIZED',
          '2026-05-01T00:00:00Z', '2026-05-01T00:00:00Z', '2026-05-01T00:00:00Z'
        );`,
        [biz.id, hourlyEmp.id]
      );

      // Flipping ABSENT -> PRESENT (9h * ₹200 = ₹1,800) + 60 OT min (1h * ₹200 * 1.5x = ₹300) = ₹2,100
      const corrected = await attendanceUseCases.correctAttendanceWithAudit({
        employeeId: hourlyEmp.id,
        attendanceDate: '2026-04-05',
        status: 'PRESENT',
        overtimeMinutes: 60,
        reason: 'Punch log sync after closing payroll',
      });
      expect(corrected.adjustmentPaise).toBe(210000);
    } finally {
      await conn.closeAsync();
    }
  });
});
