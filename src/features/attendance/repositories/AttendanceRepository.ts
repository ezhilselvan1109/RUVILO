import { nowUtcIso, type BusinessDate } from '@core/domain/BusinessDate';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SQLiteConnection } from '@database/types';
import type { EmployeeStatus } from '@features/employees/domain/employeePolicy';
import {
  computeControlledPayrollDeltaPaise,
  type AttendanceBoardItem,
  type AttendanceCorrectionRecord,
  type AttendanceHistoryEntry,
  type AttendanceRecord,
  type AttendanceStatus,
  type FinalizedPayrollSnapshotForDelta,
  validateAttendanceDateForEmployee,
} from '../domain/attendancePolicy';

interface AttendanceDbRow {
  id: string;
  business_id: string;
  employee_id: string;
  attendance_date: string;
  status: AttendanceStatus;
  is_paid: number;
  overtime_minutes: number;
  notes: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

interface EmployeeLiteRow {
  id: string;
  employee_code: string;
  full_name: string;
  role_title: string | null;
  status: EmployeeStatus;
  joining_date: string;
  exit_date: string | null;
}

interface FinalizedSnapshotRow {
  employee_id: string;
  payroll_item_id: string;
  salary_type_snapshot: 'MONTHLY' | 'DAILY' | 'HOURLY' | 'FIXED';
  base_amount_snapshot_paise: number;
  half_day_ratio_bps_snapshot: number;
  overtime_rate_type_snapshot: 'NONE' | 'FIXED_HOURLY' | 'MULTIPLIER' | 'MANUAL';
  overtime_rate_value_snapshot: number;
  proration_basis_snapshot: 'CALENDAR_DAYS' | 'NONE';
  standard_work_minutes_snapshot: number;
}

interface CorrectionDbRow {
  id: string;
  business_id: string;
  attendance_id: string;
  employee_id: string;
  attendance_date: string;
  previous_status: string;
  new_status: AttendanceStatus;
  previous_is_paid: number;
  new_is_paid: number;
  previous_overtime_minutes: number;
  new_overtime_minutes: number;
  reason: string;
  covered_by_finalized_payroll_item_id: string | null;
  corrected_at_utc: string;
  adjustment_amount_paise: number | null;
}

export interface PersistSingleAttendanceParams {
  id: string;
  leaveRecordId: string;
  correctionId: string;
  adjustmentId: string;
  employeeId: string;
  attendanceDate: BusinessDate;
  status: AttendanceStatus;
  isPaid: boolean;
  overtimeMinutes: number;
  notes: string | null;
  reason: string;
  allowBeforeJoiningDate?: boolean;
}

export interface PersistCorrectAttendanceParams {
  correctionId: string;
  adjustmentId: string;
  leaveRecordId: string;
  employeeId: string;
  attendanceDate: BusinessDate;
  status: AttendanceStatus;
  isPaid: boolean;
  overtimeMinutes: number;
  notes: string | null;
  reason: string | null;
}

export interface BulkAttendanceEntryParams {
  attendanceId: string;
  leaveRecordId: string;
  correctionId: string;
  adjustmentId: string;
  employeeId: string;
  status: AttendanceStatus;
  isPaid: boolean;
  overtimeMinutes: number;
  notes: string | null;
  reason: string | null;
  allowBeforeJoiningDate?: boolean;
}

export interface DailyBoardQuery {
  attendanceDate: BusinessDate;
  searchQuery?: string;
}

export interface DailyBoardResult {
  items: AttendanceBoardItem[];
  finalizedPeriodLabels: string[];
  isArchivedBusiness: boolean;
}

export interface AttendanceHistoryFilter {
  periodMonth?: string;
  employeeId?: string;
  status?: 'ALL' | AttendanceStatus;
}

export interface PayrollAdjustmentSummaryRow {
  id: string;
  employeeId: string;
  sourcePayrollItemId: string;
  attendanceCorrectionId: string;
  adjustmentAmountPaise: number;
  reason: string;
  status: 'PENDING' | 'APPLIED' | 'CANCELLED';
}

export interface AttendanceRepository {
  getDailyBoard(scope: TenantScope, query: DailyBoardQuery): Promise<DailyBoardResult>;
  findByEmployeeAndDate(
    scope: TenantScope,
    employeeId: string,
    attendanceDate: BusinessDate
  ): Promise<AttendanceRecord | null>;
  markSingleAttendance(
    scope: TenantScope,
    params: PersistSingleAttendanceParams
  ): Promise<AttendanceRecord>;
  correctAttendance(
    scope: TenantScope,
    params: PersistCorrectAttendanceParams
  ): Promise<{ record: AttendanceRecord; correction: AttendanceCorrectionRecord | null; adjustmentPaise: number | null }>;
  bulkSaveDailyAttendance(
    scope: TenantScope,
    params: {
      attendanceDate: BusinessDate;
      entries: BulkAttendanceEntryParams[];
    }
  ): Promise<{ createdCount: number; updatedCount: number; unchangedCount: number; adjustmentsCreated: number }>;
  listAttendanceHistory(
    scope: TenantScope,
    filter?: AttendanceHistoryFilter
  ): Promise<AttendanceHistoryEntry[]>;
  listCorrectionHistoryForAttendance(
    scope: TenantScope,
    attendanceId: string
  ): Promise<AttendanceCorrectionRecord[]>;
  listPendingPayrollAdjustments(
    scope: TenantScope,
    employeeId?: string
  ): Promise<PayrollAdjustmentSummaryRow[]>;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function mapAttendanceRow(row: AttendanceDbRow): AttendanceRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    employeeId: row.employee_id,
    attendanceDate: row.attendance_date as BusinessDate,
    status: row.status,
    isPaid: row.is_paid === 1,
    overtimeMinutes: row.overtime_minutes,
    notes: row.notes,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

function mapCorrectionRow(row: CorrectionDbRow): AttendanceCorrectionRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    attendanceId: row.attendance_id,
    employeeId: row.employee_id,
    attendanceDate: row.attendance_date as BusinessDate,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    previousIsPaid: row.previous_is_paid === 1,
    newIsPaid: row.new_is_paid === 1,
    previousOvertimeMinutes: row.previous_overtime_minutes,
    newOvertimeMinutes: row.new_overtime_minutes,
    reason: row.reason,
    coveredByFinalizedPayrollItemId: row.covered_by_finalized_payroll_item_id,
    correctedAtUtc: row.corrected_at_utc,
    adjustmentAmountPaise: row.adjustment_amount_paise,
  };
}

function mapFinalizedSnapshot(row: FinalizedSnapshotRow): FinalizedPayrollSnapshotForDelta {
  return {
    payrollItemId: row.payroll_item_id,
    salaryType: row.salary_type_snapshot,
    baseAmountPaise: row.base_amount_snapshot_paise,
    halfDayRatioBps: row.half_day_ratio_bps_snapshot,
    overtimeRateType: row.overtime_rate_type_snapshot,
    overtimeRateValue: row.overtime_rate_value_snapshot,
    prorationBasis: row.proration_basis_snapshot,
    standardWorkMinutesPerDay: row.standard_work_minutes_snapshot ?? 480,
  };
}

export class SQLiteAttendanceRepository implements AttendanceRepository {
  constructor(
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly utcNow: () => string = () => nowUtcIso()
  ) {}

  private async assertBusinessWritable(conn: SQLiteConnection, scope: TenantScope): Promise<void> {
    const biz = await conn.getFirstAsync<{ status: 'ACTIVE' | 'ARCHIVED' }>(
      `SELECT status FROM businesses WHERE id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    if (!biz) {
      throw new DomainRuleError('Active business does not belong to the active owner.');
    }
    if (biz.status === 'ARCHIVED') {
      throw new DomainRuleError('Archived businesses are read-only and cannot modify attendance (OD-001).');
    }
  }

  private async verifyBusinessReadScope(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<{ isArchived: boolean }> {
    const biz = await conn.getFirstAsync<{ status: 'ACTIVE' | 'ARCHIVED' }>(
      `SELECT status FROM businesses WHERE id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    if (!biz) {
      throw new DomainRuleError('Active business does not belong to the active owner.');
    }
    return { isArchived: biz.status === 'ARCHIVED' };
  }

  private async loadEmployeeInScope(
    conn: SQLiteConnection,
    scope: TenantScope,
    employeeId: string
  ): Promise<EmployeeLiteRow> {
    const emp = await conn.getFirstAsync<EmployeeLiteRow>(
      `SELECT id, employee_code, full_name, role_title, status, joining_date, exit_date
       FROM employees
       WHERE id = ? AND business_id = ? AND owner_id = ?;`,
      [employeeId, scope.businessId, scope.ownerId]
    );
    if (!emp) {
      throw new DomainRuleError('Employee not found in the active business workspace.');
    }
    return emp;
  }

  private async findCoveringFinalizedSnapshot(
    conn: SQLiteConnection,
    scope: TenantScope,
    employeeId: string,
    attendanceDate: BusinessDate
  ): Promise<FinalizedPayrollSnapshotForDelta | null> {
    const row = await conn.getFirstAsync<FinalizedSnapshotRow>(
      `SELECT pi.employee_id,
              pi.id AS payroll_item_id,
              pi.salary_type_snapshot,
              pi.base_amount_snapshot_paise,
              pi.half_day_ratio_bps_snapshot,
              pi.overtime_rate_type_snapshot,
              pi.overtime_rate_value_snapshot,
              pi.proration_basis_snapshot,
              pi.standard_work_minutes_snapshot
       FROM payroll_items pi
       INNER JOIN payroll_periods pp
         ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
       WHERE pi.business_id = ?
         AND pi.employee_id = ?
         AND pp.owner_id = ?
         AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
         AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
         AND pp.period_start_date <= ?
         AND pp.period_end_date >= ?
       ORDER BY pp.finalized_at_utc DESC, pp.created_at_utc DESC
       LIMIT 1;`,
      [scope.businessId, employeeId, scope.ownerId, attendanceDate, attendanceDate]
    );
    return row ? mapFinalizedSnapshot(row) : null;
  }

  private async syncLeaveRecord(
    conn: SQLiteConnection,
    params: {
      businessId: string;
      employeeId: string;
      attendanceId: string;
      leaveRecordId: string;
      attendanceDate: BusinessDate;
      status: AttendanceStatus;
      isPaid: boolean;
      notes: string | null;
      now: string;
    }
  ): Promise<void> {
    if (params.status === 'LEAVE') {
      const existingLeave = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM leave_records
         WHERE business_id = ? AND employee_id = ? AND leave_date = ?;`,
        [params.businessId, params.employeeId, params.attendanceDate]
      );
      if (existingLeave) {
        await conn.runAsync(
          `UPDATE leave_records
           SET attendance_id = ?, is_paid = ?, reason = ?, updated_at_utc = ?
           WHERE id = ? AND business_id = ?;`,
          [
            params.attendanceId,
            params.isPaid ? 1 : 0,
            params.notes,
            params.now,
            existingLeave.id,
            params.businessId,
          ]
        );
      } else {
        await conn.runAsync(
          `INSERT INTO leave_records (
            id, business_id, employee_id, attendance_id, leave_date, is_paid, reason, created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            params.leaveRecordId,
            params.businessId,
            params.employeeId,
            params.attendanceId,
            params.attendanceDate,
            params.isPaid ? 1 : 0,
            params.notes,
            params.now,
            params.now,
          ]
        );
      }
    } else {
      await conn.runAsync(
        `DELETE FROM leave_records
         WHERE business_id = ? AND employee_id = ? AND leave_date = ?;`,
        [params.businessId, params.employeeId, params.attendanceDate]
      );
    }
  }

  async findByEmployeeAndDate(
    rawScope: TenantScope,
    employeeId: string,
    attendanceDate: BusinessDate
  ): Promise<AttendanceRecord | null> {
    const scope = assertValidTenantScope(rawScope);
    const row = await this.db.getFirstAsync<AttendanceDbRow>(
      `SELECT a.*
       FROM attendance a
       INNER JOIN employees e
         ON e.id = a.employee_id AND e.business_id = a.business_id
       WHERE a.business_id = ?
         AND e.owner_id = ?
         AND a.employee_id = ?
         AND a.attendance_date = ?;`,
      [scope.businessId, scope.ownerId, employeeId, attendanceDate]
    );
    return row ? mapAttendanceRow(row) : null;
  }

  async getDailyBoard(rawScope: TenantScope, query: DailyBoardQuery): Promise<DailyBoardResult> {
    const scope = assertValidTenantScope(rawScope);
    const { isArchived } = await this.verifyBusinessReadScope(this.db, scope);

    const empClauses = [
      'e.business_id = ?',
      'e.owner_id = ?',
      `(e.status = 'ACTIVE' OR EXISTS (
        SELECT 1 FROM attendance ax
        WHERE ax.business_id = e.business_id
          AND ax.employee_id = e.id
          AND ax.attendance_date = ?
      ))`,
    ];
    const empParams: (string | number | null)[] = [
      scope.businessId,
      scope.ownerId,
      query.attendanceDate,
    ];

    const search = query.searchQuery?.trim();
    if (search) {
      const pattern = `%${escapeLikePattern(search)}%`;
      empClauses.push(
        `(e.full_name LIKE ? ESCAPE '\\' OR e.employee_code LIKE ? ESCAPE '\\')`
      );
      empParams.push(pattern, pattern);
    }

    const [employees, attendanceRows, correctionCounts, finalizedPeriods, finalizedItems] =
      await Promise.all([
        this.db.getAllAsync<EmployeeLiteRow>(
          `SELECT e.id, e.employee_code, e.full_name, e.role_title, e.status, e.joining_date, e.exit_date
           FROM employees e
           WHERE ${empClauses.join(' AND ')}
           ORDER BY CASE WHEN e.status = 'ACTIVE' THEN 0 ELSE 1 END,
                    LOWER(e.full_name) ASC,
                    e.employee_code ASC;`,
          empParams
        ),
        this.db.getAllAsync<AttendanceDbRow>(
          `SELECT * FROM attendance
           WHERE business_id = ? AND attendance_date = ?;`,
          [scope.businessId, query.attendanceDate]
        ),
        this.db.getAllAsync<{ employee_id: string; cnt: number }>(
          `SELECT employee_id, COUNT(*) AS cnt
           FROM attendance_correction_history
           WHERE business_id = ? AND attendance_date = ?
           GROUP BY employee_id;`,
          [scope.businessId, query.attendanceDate]
        ),
        this.db.getAllAsync<{ period_label: string }>(
          `SELECT period_label
           FROM payroll_periods
           WHERE business_id = ?
             AND owner_id = ?
             AND status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
             AND period_start_date <= ?
             AND period_end_date >= ?
           ORDER BY period_start_date DESC;`,
          [scope.businessId, scope.ownerId, query.attendanceDate, query.attendanceDate]
        ),
        this.db.getAllAsync<{ employee_id: string; payroll_item_id: string }>(
          `SELECT pi.employee_id, pi.id AS payroll_item_id
           FROM payroll_items pi
           INNER JOIN payroll_periods pp
             ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
           WHERE pi.business_id = ?
             AND pp.owner_id = ?
             AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
             AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
             AND pp.period_start_date <= ?
             AND pp.period_end_date >= ?;`,
          [scope.businessId, scope.ownerId, query.attendanceDate, query.attendanceDate]
        ),
      ]);

    const attByEmp = new Map(attendanceRows.map((a) => [a.employee_id, mapAttendanceRow(a)]));
    const corrCountByEmp = new Map(correctionCounts.map((c) => [c.employee_id, c.cnt]));
    const finItemByEmp = new Map(finalizedItems.map((f) => [f.employee_id, f.payroll_item_id]));

    const items: AttendanceBoardItem[] = employees.map((emp) => ({
      employeeId: emp.id,
      employeeCode: emp.employee_code,
      employeeName: emp.full_name,
      roleTitle: emp.role_title,
      employeeStatus: emp.status,
      joiningDate: emp.joining_date as BusinessDate,
      exitDate: (emp.exit_date as BusinessDate | null) ?? null,
      record: attByEmp.get(emp.id) ?? null,
      finalizedPayrollItemId: finItemByEmp.get(emp.id) ?? null,
      correctionCount: corrCountByEmp.get(emp.id) ?? 0,
    }));

    return {
      items,
      finalizedPeriodLabels: finalizedPeriods.map((p) => p.period_label),
      isArchivedBusiness: isArchived,
    };
  }

  async markSingleAttendance(
    rawScope: TenantScope,
    params: PersistSingleAttendanceParams
  ): Promise<AttendanceRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessWritable(conn, scope);
      const emp = await this.loadEmployeeInScope(conn, scope, params.employeeId);

      validateAttendanceDateForEmployee({
        attendanceDateRaw: params.attendanceDate,
        joiningDate: emp.joining_date as BusinessDate,
        exitDate: (emp.exit_date as BusinessDate | null) ?? null,
        employeeStatus: emp.status,
        allowBeforeJoiningDate: params.allowBeforeJoiningDate,
        isUpdatingExistingHistoricalRecord: false,
      });

      const existing = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM attendance
         WHERE business_id = ? AND employee_id = ? AND attendance_date = ?;`,
        [scope.businessId, params.employeeId, params.attendanceDate]
      );
      if (existing) {
        throw new DomainRuleError(
          `Attendance is already recorded for ${emp.full_name} on ${params.attendanceDate}. Use attendance correction instead.`
        );
      }

      const finalizedSnapshot = await this.findCoveringFinalizedSnapshot(
        conn,
        scope,
        params.employeeId,
        params.attendanceDate
      );
      if (finalizedSnapshot && !params.reason.trim()) {
        throw new ValidationError(
          'Correction reason is required when adding attendance covered by finalized payroll (OD-002).'
        );
      }

      try {
        await conn.runAsync(
          `INSERT INTO attendance (
            id, business_id, employee_id, attendance_date, status, is_paid, overtime_minutes, notes, created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            params.id,
            scope.businessId,
            params.employeeId,
            params.attendanceDate,
            params.status,
            params.isPaid ? 1 : 0,
            params.overtimeMinutes,
            params.notes,
            now,
            now,
          ]
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toUpperCase().includes('UNIQUE')) {
          throw new DomainRuleError(
            `Attendance is already recorded for ${emp.full_name} on ${params.attendanceDate}. Use attendance correction instead.`
          );
        }
        throw err;
      }

      await this.syncLeaveRecord(conn, {
        businessId: scope.businessId,
        employeeId: params.employeeId,
        attendanceId: params.id,
        leaveRecordId: params.leaveRecordId,
        attendanceDate: params.attendanceDate,
        status: params.status,
        isPaid: params.isPaid,
        notes: params.notes,
        now,
      });

      if (finalizedSnapshot) {
        await conn.runAsync(
          `INSERT INTO attendance_correction_history (
            id, business_id, attendance_id, employee_id, attendance_date,
            previous_status, new_status, previous_is_paid, new_is_paid,
            previous_overtime_minutes, new_overtime_minutes, reason,
            covered_by_finalized_payroll_item_id, corrected_at_utc
          ) VALUES (?, ?, ?, ?, ?, 'UNMARKED', ?, 0, ?, 0, ?, ?, ?, ?);`,
          [
            params.correctionId,
            scope.businessId,
            params.id,
            params.employeeId,
            params.attendanceDate,
            params.status,
            params.isPaid ? 1 : 0,
            params.overtimeMinutes,
            params.reason,
            finalizedSnapshot.payrollItemId,
            now,
          ]
        );

        const deltaPaise = computeControlledPayrollDeltaPaise({
          snapshot: finalizedSnapshot,
          attendanceDate: params.attendanceDate,
          previousStatus: 'UNMARKED',
          previousIsPaid: false,
          previousOvertimeMinutes: 0,
          newStatus: params.status,
          newIsPaid: params.isPaid,
          newOvertimeMinutes: params.overtimeMinutes,
        });

        await conn.runAsync(
          `INSERT INTO payroll_adjustments (
            id, business_id, employee_id, source_payroll_item_id, attendance_correction_id,
            target_payroll_item_id, adjustment_amount_paise, reason, status, created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'PENDING', ?, ?);`,
          [
            params.adjustmentId,
            scope.businessId,
            params.employeeId,
            finalizedSnapshot.payrollItemId,
            params.correctionId,
            deltaPaise,
            params.reason,
            now,
            now,
          ]
        );
      }

      const inserted = await conn.getFirstAsync<AttendanceDbRow>(
        `SELECT * FROM attendance WHERE id = ? AND business_id = ?;`,
        [params.id, scope.businessId]
      );
      if (!inserted) {
        throw new ValidationError('Newly created attendance record could not be loaded.');
      }
      return mapAttendanceRow(inserted);
    });
  }

  async correctAttendance(
    rawScope: TenantScope,
    params: PersistCorrectAttendanceParams
  ): Promise<{
    record: AttendanceRecord;
    correction: AttendanceCorrectionRecord | null;
    adjustmentPaise: number | null;
  }> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessWritable(conn, scope);
      await this.loadEmployeeInScope(conn, scope, params.employeeId);

      const current = await conn.getFirstAsync<AttendanceDbRow>(
        `SELECT * FROM attendance
         WHERE business_id = ? AND employee_id = ? AND attendance_date = ?;`,
        [scope.businessId, params.employeeId, params.attendanceDate]
      );
      if (!current) {
        throw new DomainRuleError(
          `No existing attendance record found on ${params.attendanceDate} to correct.`
        );
      }

      const prevIsPaid = current.is_paid === 1;
      const unchanged =
        current.status === params.status &&
        prevIsPaid === params.isPaid &&
        current.overtime_minutes === params.overtimeMinutes &&
        (current.notes ?? null) === (params.notes ?? null);

      if (unchanged) {
        return {
          record: mapAttendanceRow(current),
          correction: null,
          adjustmentPaise: null,
        };
      }

      const finalizedSnapshot = await this.findCoveringFinalizedSnapshot(
        conn,
        scope,
        params.employeeId,
        params.attendanceDate
      );
      const trimmedReason = params.reason?.trim() ?? '';
      if (finalizedSnapshot && trimmedReason.length === 0) {
        throw new ValidationError(
          'Correction reason is required when modifying attendance covered by finalized payroll (OD-002).'
        );
      }
      const auditReason = trimmedReason || 'Owner attendance correction';

      await conn.runAsync(
        `UPDATE attendance
         SET status = ?, is_paid = ?, overtime_minutes = ?, notes = ?, updated_at_utc = ?
         WHERE id = ? AND business_id = ?;`,
        [
          params.status,
          params.isPaid ? 1 : 0,
          params.overtimeMinutes,
          params.notes,
          now,
          current.id,
          scope.businessId,
        ]
      );

      await this.syncLeaveRecord(conn, {
        businessId: scope.businessId,
        employeeId: params.employeeId,
        attendanceId: current.id,
        leaveRecordId: params.leaveRecordId,
        attendanceDate: params.attendanceDate,
        status: params.status,
        isPaid: params.isPaid,
        notes: params.notes,
        now,
      });

      await conn.runAsync(
        `INSERT INTO attendance_correction_history (
          id, business_id, attendance_id, employee_id, attendance_date,
          previous_status, new_status, previous_is_paid, new_is_paid,
          previous_overtime_minutes, new_overtime_minutes, reason,
          covered_by_finalized_payroll_item_id, corrected_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          params.correctionId,
          scope.businessId,
          current.id,
          params.employeeId,
          params.attendanceDate,
          current.status,
          params.status,
          current.is_paid,
          params.isPaid ? 1 : 0,
          current.overtime_minutes,
          params.overtimeMinutes,
          auditReason,
          finalizedSnapshot?.payrollItemId ?? null,
          now,
        ]
      );

      let adjustmentPaise: number | null = null;
      if (finalizedSnapshot) {
        adjustmentPaise = computeControlledPayrollDeltaPaise({
          snapshot: finalizedSnapshot,
          attendanceDate: params.attendanceDate,
          previousStatus: current.status,
          previousIsPaid: prevIsPaid,
          previousOvertimeMinutes: current.overtime_minutes,
          newStatus: params.status,
          newIsPaid: params.isPaid,
          newOvertimeMinutes: params.overtimeMinutes,
        });

        await conn.runAsync(
          `INSERT INTO payroll_adjustments (
            id, business_id, employee_id, source_payroll_item_id, attendance_correction_id,
            target_payroll_item_id, adjustment_amount_paise, reason, status, created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'PENDING', ?, ?);`,
          [
            params.adjustmentId,
            scope.businessId,
            params.employeeId,
            finalizedSnapshot.payrollItemId,
            params.correctionId,
            adjustmentPaise,
            auditReason,
            now,
            now,
          ]
        );
      }

      const [updatedRow, corrRow] = await Promise.all([
        conn.getFirstAsync<AttendanceDbRow>(
          `SELECT * FROM attendance WHERE id = ? AND business_id = ?;`,
          [current.id, scope.businessId]
        ),
        conn.getFirstAsync<CorrectionDbRow>(
          `SELECT ach.*, pa.adjustment_amount_paise
           FROM attendance_correction_history ach
           LEFT JOIN payroll_adjustments pa
             ON pa.attendance_correction_id = ach.id AND pa.business_id = ach.business_id
           WHERE ach.id = ? AND ach.business_id = ?;`,
          [params.correctionId, scope.businessId]
        ),
      ]);

      if (!updatedRow) {
        throw new ValidationError('Updated attendance record could not be loaded.');
      }

      return {
        record: mapAttendanceRow(updatedRow),
        correction: corrRow ? mapCorrectionRow(corrRow) : null,
        adjustmentPaise,
      };
    });
  }

  async bulkSaveDailyAttendance(
    rawScope: TenantScope,
    params: {
      attendanceDate: BusinessDate;
      entries: BulkAttendanceEntryParams[];
    }
  ): Promise<{
    createdCount: number;
    updatedCount: number;
    unchangedCount: number;
    adjustmentsCreated: number;
  }> {
    const scope = assertValidTenantScope(rawScope);
    if (params.entries.length === 0) {
      return { createdCount: 0, updatedCount: 0, unchangedCount: 0, adjustmentsCreated: 0 };
    }

    const seenIds = new Set<string>();
    for (const entry of params.entries) {
      if (seenIds.has(entry.employeeId)) {
        throw new ValidationError(
          `Duplicate employee entry in bulk attendance submission (${entry.employeeId}).`
        );
      }
      seenIds.add(entry.employeeId);
    }

    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertBusinessWritable(conn, scope);

      const [employees, existingRows, finalizedRows] = await Promise.all([
        conn.getAllAsync<EmployeeLiteRow>(
          `SELECT id, employee_code, full_name, role_title, status, joining_date, exit_date
           FROM employees
           WHERE business_id = ? AND owner_id = ?;`,
          [scope.businessId, scope.ownerId]
        ),
        conn.getAllAsync<AttendanceDbRow>(
          `SELECT * FROM attendance
           WHERE business_id = ? AND attendance_date = ?;`,
          [scope.businessId, params.attendanceDate]
        ),
        conn.getAllAsync<FinalizedSnapshotRow>(
          `SELECT pi.employee_id,
                  pi.id AS payroll_item_id,
                  pi.salary_type_snapshot,
                  pi.base_amount_snapshot_paise,
                  pi.half_day_ratio_bps_snapshot,
                  pi.overtime_rate_type_snapshot,
                  pi.overtime_rate_value_snapshot,
                  pi.proration_basis_snapshot
           FROM payroll_items pi
           INNER JOIN payroll_periods pp
             ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
           WHERE pi.business_id = ?
             AND pp.owner_id = ?
             AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
             AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')
             AND pp.period_start_date <= ?
             AND pp.period_end_date >= ?;`,
          [scope.businessId, scope.ownerId, params.attendanceDate, params.attendanceDate]
        ),
      ]);

      const empById = new Map(employees.map((e) => [e.id, e]));
      const existingByEmp = new Map(existingRows.map((a) => [a.employee_id, a]));
      const finByEmp = new Map(finalizedRows.map((f) => [f.employee_id, mapFinalizedSnapshot(f)]));

      let createdCount = 0;
      let updatedCount = 0;
      let unchangedCount = 0;
      let adjustmentsCreated = 0;

      for (const entry of params.entries) {
        const emp = empById.get(entry.employeeId);
        if (!emp) {
          throw new DomainRuleError('Employee not found in the active business workspace.');
        }

        const existing = existingByEmp.get(entry.employeeId);
        const finSnapshot = finByEmp.get(entry.employeeId) ?? null;

        if (!existing) {
          validateAttendanceDateForEmployee({
            attendanceDateRaw: params.attendanceDate,
            joiningDate: emp.joining_date as BusinessDate,
            exitDate: (emp.exit_date as BusinessDate | null) ?? null,
            employeeStatus: emp.status,
            allowBeforeJoiningDate: entry.allowBeforeJoiningDate,
            isUpdatingExistingHistoricalRecord: false,
          });

          const trimmedReason = entry.reason?.trim() ?? '';
          if (finSnapshot && trimmedReason.length === 0) {
            throw new ValidationError(
              `Correction reason required for ${emp.full_name} because ${params.attendanceDate} falls inside a finalized payroll period (OD-002).`
            );
          }

          await conn.runAsync(
            `INSERT INTO attendance (
              id, business_id, employee_id, attendance_date, status, is_paid, overtime_minutes, notes, created_at_utc, updated_at_utc
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
            [
              entry.attendanceId,
              scope.businessId,
              entry.employeeId,
              params.attendanceDate,
              entry.status,
              entry.isPaid ? 1 : 0,
              entry.overtimeMinutes,
              entry.notes,
              now,
              now,
            ]
          );

          await this.syncLeaveRecord(conn, {
            businessId: scope.businessId,
            employeeId: entry.employeeId,
            attendanceId: entry.attendanceId,
            leaveRecordId: entry.leaveRecordId,
            attendanceDate: params.attendanceDate,
            status: entry.status,
            isPaid: entry.isPaid,
            notes: entry.notes,
            now,
          });

          if (finSnapshot) {
            await conn.runAsync(
              `INSERT INTO attendance_correction_history (
                id, business_id, attendance_id, employee_id, attendance_date,
                previous_status, new_status, previous_is_paid, new_is_paid,
                previous_overtime_minutes, new_overtime_minutes, reason,
                covered_by_finalized_payroll_item_id, corrected_at_utc
              ) VALUES (?, ?, ?, ?, ?, 'UNMARKED', ?, 0, ?, 0, ?, ?, ?, ?);`,
              [
                entry.correctionId,
                scope.businessId,
                entry.attendanceId,
                entry.employeeId,
                params.attendanceDate,
                entry.status,
                entry.isPaid ? 1 : 0,
                entry.overtimeMinutes,
                trimmedReason,
                finSnapshot.payrollItemId,
                now,
              ]
            );

            const deltaPaise = computeControlledPayrollDeltaPaise({
              snapshot: finSnapshot,
              attendanceDate: params.attendanceDate,
              previousStatus: 'UNMARKED',
              previousIsPaid: false,
              previousOvertimeMinutes: 0,
              newStatus: entry.status,
              newIsPaid: entry.isPaid,
              newOvertimeMinutes: entry.overtimeMinutes,
            });

            await conn.runAsync(
              `INSERT INTO payroll_adjustments (
                id, business_id, employee_id, source_payroll_item_id, attendance_correction_id,
                target_payroll_item_id, adjustment_amount_paise, reason, status, created_at_utc, updated_at_utc
              ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'PENDING', ?, ?);`,
              [
                entry.adjustmentId,
                scope.businessId,
                entry.employeeId,
                finSnapshot.payrollItemId,
                entry.correctionId,
                deltaPaise,
                trimmedReason,
                now,
                now,
              ]
            );
            adjustmentsCreated += 1;
          }

          createdCount += 1;
        } else {
          const prevIsPaid = existing.is_paid === 1;
          const isUnchanged =
            existing.status === entry.status &&
            prevIsPaid === entry.isPaid &&
            existing.overtime_minutes === entry.overtimeMinutes &&
            (existing.notes ?? null) === (entry.notes ?? null);

          if (isUnchanged) {
            unchangedCount += 1;
            continue;
          }

          const trimmedReason = entry.reason?.trim() ?? '';
          if (finSnapshot && trimmedReason.length === 0) {
            throw new ValidationError(
              `Correction reason required for ${emp.full_name} because ${params.attendanceDate} falls inside a finalized payroll period (OD-002).`
            );
          }
          const auditReason = trimmedReason || 'Bulk attendance update';

          await conn.runAsync(
            `UPDATE attendance
             SET status = ?, is_paid = ?, overtime_minutes = ?, notes = ?, updated_at_utc = ?
             WHERE id = ? AND business_id = ?;`,
            [
              entry.status,
              entry.isPaid ? 1 : 0,
              entry.overtimeMinutes,
              entry.notes,
              now,
              existing.id,
              scope.businessId,
            ]
          );

          await this.syncLeaveRecord(conn, {
            businessId: scope.businessId,
            employeeId: entry.employeeId,
            attendanceId: existing.id,
            leaveRecordId: entry.leaveRecordId,
            attendanceDate: params.attendanceDate,
            status: entry.status,
            isPaid: entry.isPaid,
            notes: entry.notes,
            now,
          });

          await conn.runAsync(
            `INSERT INTO attendance_correction_history (
              id, business_id, attendance_id, employee_id, attendance_date,
              previous_status, new_status, previous_is_paid, new_is_paid,
              previous_overtime_minutes, new_overtime_minutes, reason,
              covered_by_finalized_payroll_item_id, corrected_at_utc
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
            [
              entry.correctionId,
              scope.businessId,
              existing.id,
              entry.employeeId,
              params.attendanceDate,
              existing.status,
              entry.status,
              existing.is_paid,
              entry.isPaid ? 1 : 0,
              existing.overtime_minutes,
              entry.overtimeMinutes,
              auditReason,
              finSnapshot?.payrollItemId ?? null,
              now,
            ]
          );

          if (finSnapshot) {
            const deltaPaise = computeControlledPayrollDeltaPaise({
              snapshot: finSnapshot,
              attendanceDate: params.attendanceDate,
              previousStatus: existing.status,
              previousIsPaid: prevIsPaid,
              previousOvertimeMinutes: existing.overtime_minutes,
              newStatus: entry.status,
              newIsPaid: entry.isPaid,
              newOvertimeMinutes: entry.overtimeMinutes,
            });

            await conn.runAsync(
              `INSERT INTO payroll_adjustments (
                id, business_id, employee_id, source_payroll_item_id, attendance_correction_id,
                target_payroll_item_id, adjustment_amount_paise, reason, status, created_at_utc, updated_at_utc
              ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'PENDING', ?, ?);`,
              [
                entry.adjustmentId,
                scope.businessId,
                entry.employeeId,
                finSnapshot.payrollItemId,
                entry.correctionId,
                deltaPaise,
                auditReason,
                now,
                now,
              ]
            );
            adjustmentsCreated += 1;
          }

          updatedCount += 1;
        }
      }

      return { createdCount, updatedCount, unchangedCount, adjustmentsCreated };
    });
  }

  async listAttendanceHistory(
    rawScope: TenantScope,
    filter: AttendanceHistoryFilter = {}
  ): Promise<AttendanceHistoryEntry[]> {
    const scope = assertValidTenantScope(rawScope);
    await this.verifyBusinessReadScope(this.db, scope);

    const clauses = ['a.business_id = ?', 'e.owner_id = ?'];
    const params: (string | number | null)[] = [scope.businessId, scope.ownerId];

    if (filter.periodMonth) {
      clauses.push('a.attendance_date LIKE ?');
      params.push(`${filter.periodMonth}%`);
    }
    if (filter.employeeId) {
      clauses.push('a.employee_id = ?');
      params.push(filter.employeeId);
    }
    if (filter.status && filter.status !== 'ALL') {
      clauses.push('a.status = ?');
      params.push(filter.status);
    }

    const rows = await this.db.getAllAsync<
      AttendanceDbRow & {
        full_name: string;
        employee_code: string;
        employee_status: EmployeeStatus;
      }
    >(
      `SELECT a.*, e.full_name, e.employee_code, e.status AS employee_status
       FROM attendance a
       INNER JOIN employees e
         ON e.id = a.employee_id AND e.business_id = a.business_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY a.attendance_date DESC, LOWER(e.full_name) ASC;`,
      params
    );

    if (rows.length === 0) {
      return [];
    }

    const corrClauses = ['ach.business_id = ?'];
    const corrParams: (string | number | null)[] = [scope.businessId];
    if (filter.periodMonth) {
      corrClauses.push('ach.attendance_date LIKE ?');
      corrParams.push(`${filter.periodMonth}%`);
    }
    if (filter.employeeId) {
      corrClauses.push('ach.employee_id = ?');
      corrParams.push(filter.employeeId);
    }

    const corrRows = await this.db.getAllAsync<CorrectionDbRow>(
      `SELECT ach.*, pa.adjustment_amount_paise
       FROM attendance_correction_history ach
       LEFT JOIN payroll_adjustments pa
         ON pa.attendance_correction_id = ach.id AND pa.business_id = ach.business_id
       WHERE ${corrClauses.join(' AND ')}
       ORDER BY ach.corrected_at_utc DESC;`,
      corrParams
    );

    const corrByAttId = new Map<string, AttendanceCorrectionRecord[]>();
    for (const c of corrRows) {
      const mapped = mapCorrectionRow(c);
      const list = corrByAttId.get(mapped.attendanceId) ?? [];
      list.push(mapped);
      corrByAttId.set(mapped.attendanceId, list);
    }

    return rows.map((row) => ({
      record: mapAttendanceRow(row),
      employeeName: row.full_name,
      employeeCode: row.employee_code,
      employeeStatus: row.employee_status,
      corrections: corrByAttId.get(row.id) ?? [],
    }));
  }

  async listCorrectionHistoryForAttendance(
    rawScope: TenantScope,
    attendanceId: string
  ): Promise<AttendanceCorrectionRecord[]> {
    const scope = assertValidTenantScope(rawScope);
    await this.verifyBusinessReadScope(this.db, scope);

    const rows = await this.db.getAllAsync<CorrectionDbRow>(
      `SELECT ach.*, pa.adjustment_amount_paise
       FROM attendance_correction_history ach
       LEFT JOIN payroll_adjustments pa
         ON pa.attendance_correction_id = ach.id AND pa.business_id = ach.business_id
       INNER JOIN employees e
         ON e.id = ach.employee_id AND e.business_id = ach.business_id
       WHERE ach.business_id = ?
         AND e.owner_id = ?
         AND ach.attendance_id = ?
       ORDER BY ach.corrected_at_utc DESC;`,
      [scope.businessId, scope.ownerId, attendanceId]
    );
    return rows.map(mapCorrectionRow);
  }

  async listPendingPayrollAdjustments(
    rawScope: TenantScope,
    employeeId?: string
  ): Promise<PayrollAdjustmentSummaryRow[]> {
    const scope = assertValidTenantScope(rawScope);
    await this.verifyBusinessReadScope(this.db, scope);

    const clauses = ['pa.business_id = ?', 'e.owner_id = ?'];
    const params: (string | number | null)[] = [scope.businessId, scope.ownerId];
    if (employeeId) {
      clauses.push('pa.employee_id = ?');
      params.push(employeeId);
    }

    const rows = await this.db.getAllAsync<{
      id: string;
      employee_id: string;
      source_payroll_item_id: string;
      attendance_correction_id: string;
      adjustment_amount_paise: number;
      reason: string;
      status: 'PENDING' | 'APPLIED' | 'CANCELLED';
    }>(
      `SELECT pa.id, pa.employee_id, pa.source_payroll_item_id, pa.attendance_correction_id,
              pa.adjustment_amount_paise, pa.reason, pa.status
       FROM payroll_adjustments pa
       INNER JOIN employees e
         ON e.id = pa.employee_id AND e.business_id = pa.business_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY pa.created_at_utc DESC;`,
      params
    );

    return rows.map((r) => ({
      id: r.id,
      employeeId: r.employee_id,
      sourcePayrollItemId: r.source_payroll_item_id,
      attendanceCorrectionId: r.attendance_correction_id,
      adjustmentAmountPaise: r.adjustment_amount_paise,
      reason: r.reason,
      status: r.status,
    }));
  }
}
