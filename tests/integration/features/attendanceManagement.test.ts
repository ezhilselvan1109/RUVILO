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
      expect(elapsedMs).toBeLessThan(2500);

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
});
