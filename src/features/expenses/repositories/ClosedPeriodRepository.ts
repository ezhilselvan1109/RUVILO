import { parsePeriodMonth, type PeriodMonth } from '@core/domain/BusinessDate';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, TenantIsolationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SQLiteConnection } from '@database/types';
import {
  validatePeriodCloseNotes,
  validatePeriodUnlockReason,
  type ClosedPeriodStatus,
  type ClosedPeriodWithLogs,
  type PeriodUnlockAction,
  type PeriodUnlockLogRecord,
} from '../domain/expensePolicy';

interface ClosedPeriodDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  period_month: string;
  status: ClosedPeriodStatus;
  closed_at_utc: string;
  reopened_at_utc: string | null;
  notes: string | null;
}

interface UnlockLogDbRow {
  id: string;
  business_id: string;
  closed_period_id: string;
  action: PeriodUnlockAction;
  reason: string;
  acted_at_utc: string;
}

export interface ClosedPeriodsListResult {
  readonly isArchivedBusiness: boolean;
  readonly periods: ClosedPeriodWithLogs[];
}

export interface ClosedPeriodRepository {
  listPeriodsWithAuditLogs(scope: TenantScope): Promise<ClosedPeriodsListResult>;
  listClosedMonths(scope: TenantScope): Promise<PeriodMonth[]>;
  closeMonth(
    scope: TenantScope,
    params: {
      periodId: string;
      unlockLogId: string;
      periodMonth: PeriodMonth;
      notes?: string | null;
    }
  ): Promise<ClosedPeriodWithLogs>;
  reopenMonth(
    scope: TenantScope,
    params: {
      unlockLogId: string;
      periodMonth: PeriodMonth;
      reason: string;
    }
  ): Promise<ClosedPeriodWithLogs>;
}

export class SQLiteClosedPeriodRepository implements ClosedPeriodRepository {
  constructor(
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly utcNow: () => string = () => new Date().toISOString()
  ) {}

  private async getBusinessStatusInConn(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<'ACTIVE' | 'ARCHIVED'> {
    const biz = await conn.getFirstAsync<{ id: string; status: 'ACTIVE' | 'ARCHIVED' }>(
      'SELECT id, status FROM businesses WHERE id = ? AND owner_id = ?;',
      [scope.businessId, scope.ownerId]
    );
    if (!biz) {
      throw new TenantIsolationError(
        `Business ${scope.businessId} does not belong to owner ${scope.ownerId}.`
      );
    }
    return biz.status;
  }

  private async assertEditableBusiness(conn: SQLiteConnection, scope: TenantScope): Promise<void> {
    const status = await this.getBusinessStatusInConn(conn, scope);
    if (status === 'ARCHIVED') {
      throw new DomainRuleError(
        'Archived business periods are read-only (OD-001). Select an active business to close or unlock months.'
      );
    }
  }

  private async loadPeriodWithLogsInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    periodMonth: PeriodMonth
  ): Promise<ClosedPeriodWithLogs> {
    const row = await conn.getFirstAsync<ClosedPeriodDbRow>(
      `SELECT id, business_id, owner_id, period_month, status,
              closed_at_utc, reopened_at_utc, notes
       FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND period_month = ?;`,
      [scope.businessId, scope.ownerId, periodMonth]
    );
    if (!row) {
      throw new DomainRuleError(`Closed period record not found for ${periodMonth}.`);
    }

    const logRows = await conn.getAllAsync<UnlockLogDbRow>(
      `SELECT id, business_id, closed_period_id, action, reason, acted_at_utc
       FROM period_unlock_logs
       WHERE closed_period_id = ? AND business_id = ?
       ORDER BY acted_at_utc DESC, rowid DESC;`,
      [row.id, scope.businessId]
    );

    return {
      id: row.id,
      businessId: row.business_id,
      periodMonth: row.period_month as PeriodMonth,
      status: row.status,
      closedAtUtc: row.closed_at_utc,
      reopenedAtUtc: row.reopened_at_utc,
      notes: row.notes,
      createdAtUtc: row.closed_at_utc,
      updatedAtUtc: row.reopened_at_utc ?? row.closed_at_utc,
      logs: logRows.map<PeriodUnlockLogRecord>((l) => ({
        id: l.id,
        closedPeriodId: l.closed_period_id,
        businessId: l.business_id,
        ownerId: scope.ownerId,
        action: l.action,
        reason: l.reason,
        actedAtUtc: l.acted_at_utc,
      })),
    };
  }

  async listPeriodsWithAuditLogs(rawScope: TenantScope): Promise<ClosedPeriodsListResult> {
    const scope = assertValidTenantScope(rawScope);
    const bizStatus = await this.getBusinessStatusInConn(this.db, scope);

    const periodRows = await this.db.getAllAsync<ClosedPeriodDbRow>(
      `SELECT id, business_id, owner_id, period_month, status,
              closed_at_utc, reopened_at_utc, notes
       FROM closed_periods
       WHERE business_id = ? AND owner_id = ?
       ORDER BY period_month DESC;`,
      [scope.businessId, scope.ownerId]
    );

    const logsByPeriodId = new Map<string, PeriodUnlockLogRecord[]>();
    if (periodRows.length > 0) {
      const logRows = await this.db.getAllAsync<UnlockLogDbRow>(
        `SELECT l.id, l.business_id, l.closed_period_id, l.action, l.reason, l.acted_at_utc
         FROM period_unlock_logs l
         INNER JOIN closed_periods cp
           ON cp.id = l.closed_period_id AND cp.business_id = l.business_id
         WHERE cp.business_id = ? AND cp.owner_id = ?
         ORDER BY l.acted_at_utc DESC, l.rowid DESC;`,
        [scope.businessId, scope.ownerId]
      );
      for (const l of logRows) {
        const list = logsByPeriodId.get(l.closed_period_id) ?? [];
        list.push({
          id: l.id,
          closedPeriodId: l.closed_period_id,
          businessId: l.business_id,
          ownerId: scope.ownerId,
          action: l.action,
          reason: l.reason,
          actedAtUtc: l.acted_at_utc,
        });
        logsByPeriodId.set(l.closed_period_id, list);
      }
    }

    return {
      isArchivedBusiness: bizStatus === 'ARCHIVED',
      periods: periodRows.map((row) => ({
        id: row.id,
        businessId: row.business_id,
        periodMonth: row.period_month as PeriodMonth,
        status: row.status,
        closedAtUtc: row.closed_at_utc,
        reopenedAtUtc: row.reopened_at_utc,
        notes: row.notes,
        createdAtUtc: row.closed_at_utc,
        updatedAtUtc: row.reopened_at_utc ?? row.closed_at_utc,
        logs: logsByPeriodId.get(row.id) ?? [],
      })),
    };
  }

  async listClosedMonths(rawScope: TenantScope): Promise<PeriodMonth[]> {
    const scope = assertValidTenantScope(rawScope);
    await this.getBusinessStatusInConn(this.db, scope);
    const rows = await this.db.getAllAsync<{ period_month: string }>(
      `SELECT period_month FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND status = 'CLOSED'
       ORDER BY period_month DESC;`,
      [scope.businessId, scope.ownerId]
    );
    return rows.map((r) => r.period_month as PeriodMonth);
  }

  async closeMonth(
    rawScope: TenantScope,
    params: {
      periodId: string;
      unlockLogId: string;
      periodMonth: PeriodMonth;
      notes?: string | null;
    }
  ): Promise<ClosedPeriodWithLogs> {
    const scope = assertValidTenantScope(rawScope);
    const periodMonth = parsePeriodMonth(params.periodMonth);
    const notes = validatePeriodCloseNotes(params.notes);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);

      const existing = await conn.getFirstAsync<ClosedPeriodDbRow>(
        `SELECT id, business_id, owner_id, period_month, status,
                closed_at_utc, reopened_at_utc, notes
         FROM closed_periods
         WHERE business_id = ? AND period_month = ?;`,
        [scope.businessId, periodMonth]
      );

      if (!existing) {
        // Initial close writes ONLY closed_periods (period_unlock_logs CHECK allows REOPENED | RECLOSED only).
        await conn.runAsync(
          `INSERT INTO closed_periods (
            id, business_id, owner_id, period_month, status,
            closed_at_utc, reopened_at_utc, notes
          ) VALUES (?, ?, ?, ?, 'CLOSED', ?, NULL, ?);`,
          [params.periodId, scope.businessId, scope.ownerId, periodMonth, now, notes]
        );
      } else {
        if (existing.owner_id !== scope.ownerId) {
          throw new TenantIsolationError(
            `Closed period ${periodMonth} does not belong to owner ${scope.ownerId}.`
          );
        }
        if (existing.status === 'CLOSED') {
          throw new DomainRuleError(`Month ${periodMonth} is already closed.`);
        }

        const nextNotes = notes ?? existing.notes;
        await conn.runAsync(
          `UPDATE closed_periods
           SET status = 'CLOSED',
               closed_at_utc = ?,
               reopened_at_utc = NULL,
               notes = ?
           WHERE id = ? AND business_id = ? AND owner_id = ?;`,
          [now, nextNotes, existing.id, scope.businessId, scope.ownerId]
        );

        await conn.runAsync(
          `INSERT INTO period_unlock_logs (
            id, business_id, closed_period_id, action, reason, acted_at_utc
          ) VALUES (?, ?, ?, 'RECLOSED', ?, ?);`,
          [
            params.unlockLogId,
            scope.businessId,
            existing.id,
            notes ?? 'Month re-closed after review/adjustment',
            now,
          ]
        );
      }

      return this.loadPeriodWithLogsInConn(conn, scope, periodMonth);
    });
  }

  async reopenMonth(
    rawScope: TenantScope,
    params: {
      unlockLogId: string;
      periodMonth: PeriodMonth;
      reason: string;
    }
  ): Promise<ClosedPeriodWithLogs> {
    const scope = assertValidTenantScope(rawScope);
    const periodMonth = parsePeriodMonth(params.periodMonth);
    const reason = validatePeriodUnlockReason(params.reason);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);

      const existing = await conn.getFirstAsync<ClosedPeriodDbRow>(
        `SELECT id, business_id, owner_id, period_month, status,
                closed_at_utc, reopened_at_utc, notes
         FROM closed_periods
         WHERE business_id = ? AND period_month = ?;`,
        [scope.businessId, periodMonth]
      );

      if (!existing) {
        throw new DomainRuleError(`Month ${periodMonth} is open and has not been closed yet.`);
      }
      if (existing.owner_id !== scope.ownerId) {
        throw new TenantIsolationError(
          `Closed period ${periodMonth} does not belong to owner ${scope.ownerId}.`
        );
      }
      if (existing.status !== 'CLOSED') {
        throw new DomainRuleError(`Month ${periodMonth} is already unlocked.`);
      }

      await conn.runAsync(
        `UPDATE closed_periods
         SET status = 'REOPENED',
             reopened_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [now, existing.id, scope.businessId, scope.ownerId]
      );

      await conn.runAsync(
        `INSERT INTO period_unlock_logs (
          id, business_id, closed_period_id, action, reason, acted_at_utc
        ) VALUES (?, ?, ?, 'REOPENED', ?, ?);`,
        [params.unlockLogId, scope.businessId, existing.id, reason, now]
      );

      return this.loadPeriodWithLogsInConn(conn, scope, periodMonth);
    });
  }
}
