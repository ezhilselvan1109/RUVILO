import { parseBusinessDate, parsePeriodMonth } from '@core/domain/BusinessDate';
import { SessionGuard } from '@core/session/SessionGuard';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  normalizeOptionalNotes,
  parseAttendanceStatus,
  resolveAttendancePaidFlag,
  summarizeDailyBoard,
  summarizeMonthlyAttendance,
  validateOvertimeMinutes,
  type AttendanceBoardItem,
  type AttendanceCorrectionRecord,
  type AttendanceHistoryEntry,
  type AttendanceRecord,
  type AttendanceStatus,
  type DailyAttendanceSummary,
  type MonthlyAttendanceSummary,
} from '../domain/attendancePolicy';
import type {
  AttendanceRepository,
  DailyBoardResult,
  PayrollAdjustmentSummaryRow,
} from '../repositories/AttendanceRepository';

export interface MarkSingleAttendanceInput {
  employeeId: string;
  attendanceDate: string;
  status: AttendanceStatus;
  isPaid?: boolean | null;
  overtimeMinutes?: number;
  notes?: string | null;
  reason?: string | null;
  allowBeforeJoiningDate?: boolean;
}

export interface CorrectAttendanceInput {
  employeeId: string;
  attendanceDate: string;
  status: AttendanceStatus;
  isPaid?: boolean | null;
  overtimeMinutes?: number;
  notes?: string | null;
  reason?: string | null;
}

export interface BulkAttendanceEntryInput {
  employeeId: string;
  status: AttendanceStatus;
  isPaid?: boolean | null;
  overtimeMinutes?: number;
  notes?: string | null;
  reason?: string | null;
  allowBeforeJoiningDate?: boolean;
}

export class AttendanceUseCases {
  constructor(
    private readonly attendanceRepo: AttendanceRepository,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  private async nextUuid(): Promise<string> {
    return generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
  }

  async getDailyBoard(params: {
    attendanceDate: string;
    searchQuery?: string;
  }): Promise<DailyBoardResult & { summary: DailyAttendanceSummary }> {
    const scope = SessionGuard.requireTenantScope();
    const attendanceDate = parseBusinessDate(params.attendanceDate.trim());
    const board = await this.attendanceRepo.getDailyBoard(scope, {
      attendanceDate,
      searchQuery: params.searchQuery,
    });
    return {
      ...board,
      summary: summarizeDailyBoard(board.items),
    };
  }

  async markSingleAttendance(input: MarkSingleAttendanceInput): Promise<AttendanceRecord> {
    const scope = SessionGuard.requireTenantScope();
    const attendanceDate = parseBusinessDate(input.attendanceDate.trim());
    const status = parseAttendanceStatus(input.status);
    const isPaid = resolveAttendancePaidFlag(status, input.isPaid);
    const overtimeMinutes = validateOvertimeMinutes(input.overtimeMinutes ?? 0);
    const notes = normalizeOptionalNotes(input.notes);
    const [id, leaveRecordId, correctionId, adjustmentId] = await Promise.all([
      this.nextUuid(),
      this.nextUuid(),
      this.nextUuid(),
      this.nextUuid(),
    ]);

    return this.attendanceRepo.markSingleAttendance(scope, {
      id,
      leaveRecordId,
      correctionId,
      adjustmentId,
      employeeId: input.employeeId,
      attendanceDate,
      status,
      isPaid,
      overtimeMinutes,
      notes,
      reason: input.reason?.trim() ?? '',
      allowBeforeJoiningDate: input.allowBeforeJoiningDate,
    });
  }

  async correctAttendanceWithAudit(input: CorrectAttendanceInput): Promise<{
    record: AttendanceRecord;
    correction: AttendanceCorrectionRecord | null;
    adjustmentPaise: number | null;
  }> {
    const scope = SessionGuard.requireTenantScope();
    const attendanceDate = parseBusinessDate(input.attendanceDate.trim());
    const status = parseAttendanceStatus(input.status);
    const isPaid = resolveAttendancePaidFlag(status, input.isPaid);
    const overtimeMinutes = validateOvertimeMinutes(input.overtimeMinutes ?? 0);
    const notes = normalizeOptionalNotes(input.notes);
    const [correctionId, adjustmentId, leaveRecordId] = await Promise.all([
      this.nextUuid(),
      this.nextUuid(),
      this.nextUuid(),
    ]);

    return this.attendanceRepo.correctAttendance(scope, {
      correctionId,
      adjustmentId,
      leaveRecordId,
      employeeId: input.employeeId,
      attendanceDate,
      status,
      isPaid,
      overtimeMinutes,
      notes,
      reason: input.reason?.trim() ?? null,
    });
  }

  async bulkMarkAttendance(input: {
    attendanceDate: string;
    entries: BulkAttendanceEntryInput[];
  }): Promise<{
    createdCount: number;
    updatedCount: number;
    unchangedCount: number;
    adjustmentsCreated: number;
  }> {
    const scope = SessionGuard.requireTenantScope();
    const attendanceDate = parseBusinessDate(input.attendanceDate.trim());

    const validatedEntries = await Promise.all(
      input.entries.map(async (entry) => {
        const status = parseAttendanceStatus(entry.status);
        const isPaid = resolveAttendancePaidFlag(status, entry.isPaid);
        const overtimeMinutes = validateOvertimeMinutes(entry.overtimeMinutes ?? 0);
        const notes = normalizeOptionalNotes(entry.notes);
        const [attendanceId, leaveRecordId, correctionId, adjustmentId] = await Promise.all([
          this.nextUuid(),
          this.nextUuid(),
          this.nextUuid(),
          this.nextUuid(),
        ]);

        return {
          attendanceId,
          leaveRecordId,
          correctionId,
          adjustmentId,
          employeeId: entry.employeeId,
          status,
          isPaid,
          overtimeMinutes,
          notes,
          reason: entry.reason?.trim() ?? null,
          allowBeforeJoiningDate: entry.allowBeforeJoiningDate,
        };
      })
    );

    return this.attendanceRepo.bulkSaveDailyAttendance(scope, {
      attendanceDate,
      entries: validatedEntries,
    });
  }

  async getMonthlyAttendanceSummary(params: {
    periodMonth: string;
    employeeId?: string;
    status?: 'ALL' | AttendanceStatus;
    expectedDaySlots?: number;
  }): Promise<{
    summary: MonthlyAttendanceSummary;
    entries: AttendanceHistoryEntry[];
  }> {
    const scope = SessionGuard.requireTenantScope();
    const periodMonth = parsePeriodMonth(params.periodMonth.trim());
    const [allMonthEntries, filteredEntries] = await Promise.all([
      this.attendanceRepo.listAttendanceHistory(scope, {
        periodMonth,
        employeeId: params.employeeId,
        status: 'ALL',
      }),
      params.status && params.status !== 'ALL'
        ? this.attendanceRepo.listAttendanceHistory(scope, {
            periodMonth,
            employeeId: params.employeeId,
            status: params.status,
          })
        : Promise.resolve(null),
    ]);

    const summary = summarizeMonthlyAttendance(
      periodMonth,
      allMonthEntries.map((e) => e.record),
      params.expectedDaySlots
    );

    return {
      summary,
      entries: filteredEntries ?? allMonthEntries,
    };
  }

  async listPendingPayrollAdjustments(
    employeeId?: string
  ): Promise<PayrollAdjustmentSummaryRow[]> {
    const scope = SessionGuard.requireTenantScope();
    return this.attendanceRepo.listPendingPayrollAdjustments(scope, employeeId);
  }
}

export type { AttendanceBoardItem };
