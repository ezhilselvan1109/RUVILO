import type { BusinessDate, PeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import type { PaymentMethod } from '@core/domain/PaymentMethod';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SqlBindValue, SQLiteConnection } from '@database/types';
import {
  computeCashAndChannelSummary,
  toCashPeriodMonthFromDate,
  type CashAdjustmentDetailRecord,
  type CashAdjustmentListItem,
  type CashAdjustmentRecord,
  type CashAdjustmentStatus,
  type CashAdjustmentType,
  type CashAndChannelSummary,
  type CashDirection,
  type NormalizedCashAdjustmentInput,
  type PaymentRecordSourceType,
  type PeriodPaymentAggregateRow,
} from '../domain/cashPolicy';

interface CashAdjustmentDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  adjustment_type: CashAdjustmentType;
  direction: CashDirection;
  payment_method: 'CASH';
  amount_paise: number;
  adjustment_date: string;
  notes: string | null;
  status: CashAdjustmentStatus;
  reversed_at_utc: string | null;
  reversal_reason: string | null;
  reverses_id: string | null;
  created_at_utc: string;
}

export interface CashAdjustmentListFilter {
  adjustmentType?: CashAdjustmentType;
  includeReversed?: boolean;
  startDate?: BusinessDate;
  endDate?: BusinessDate;
}

export interface CashAdjustmentListResult {
  readonly isArchivedBusiness: boolean;
  readonly items: CashAdjustmentListItem[];
  readonly activeCount: number;
  readonly hasActiveOpeningBalance: boolean;
  readonly activeOpeningBalance: CashAdjustmentListItem | null;
  readonly closedPeriodMonths: PeriodMonth[];
  readonly physicalCashBalancePaise: MoneyPaise;
}

export interface CashRepository {
  listCashAdjustments(
    scope: TenantScope,
    filter?: CashAdjustmentListFilter
  ): Promise<CashAdjustmentListResult>;
  getCashAdjustmentDetail(
    scope: TenantScope,
    adjustmentId: string
  ): Promise<CashAdjustmentDetailRecord>;
  createCashAdjustment(
    scope: TenantScope,
    params: {
      adjustmentId: string;
      paymentRecordId: string;
      input: NormalizedCashAdjustmentInput;
    }
  ): Promise<CashAdjustmentDetailRecord>;
  reverseCashAdjustment(
    scope: TenantScope,
    params: {
      adjustmentId: string;
      reversalReason: string;
      replacement?: {
        adjustmentId: string;
        paymentRecordId: string;
        input: NormalizedCashAdjustmentInput;
      };
    }
  ): Promise<CashAdjustmentDetailRecord>;
  getCashAndChannelSummary(
    scope: TenantScope,
    range?: {
      asOfDate?: BusinessDate;
      startDate?: BusinessDate | null;
      endDate?: BusinessDate | null;
    }
  ): Promise<CashAndChannelSummary>;
}

function mapCashAdjustmentRow(row: CashAdjustmentDbRow): CashAdjustmentRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    ownerId: row.owner_id,
    adjustmentType: row.adjustment_type,
    direction: row.direction,
    paymentMethod: row.payment_method,
    amountPaise: toMoneyPaise(row.amount_paise),
    adjustmentDate: row.adjustment_date as BusinessDate,
    notes: row.notes,
    status: row.status,
    reversedAtUtc: row.reversed_at_utc,
    reversalReason: row.reversal_reason,
    reversesId: row.reverses_id,
    createdAtUtc: row.created_at_utc,
  };
}

export class SQLiteCashRepository implements CashRepository {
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
        'Archived business records are read-only (OD-001). Select an active business to record or reverse cash adjustments.'
      );
    }
  }

  private async assertPeriodOpen(
    conn: SQLiteConnection,
    scope: TenantScope,
    dateIso: BusinessDate,
    actionLabel: string
  ): Promise<void> {
    const periodMonth = toCashPeriodMonthFromDate(dateIso);
    const closed = await conn.getFirstAsync<{ status: string }>(
      `SELECT status FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND period_month = ?;`,
      [scope.businessId, scope.ownerId, periodMonth]
    );
    if (closed && closed.status === 'CLOSED') {
      throw new DomainRuleError(
        `Period ${periodMonth} is closed (OD-007). Direct ${actionLabel} is blocked; use Reopen Month (SCR-21) or Reverse & Replace into an open month.`
      );
    }
  }

  private async assertSingleOpeningBalanceAvailable(
    conn: SQLiteConnection,
    scope: TenantScope,
    adjustmentType: CashAdjustmentType
  ): Promise<void> {
    if (adjustmentType !== 'OPENING_BALANCE') {
      return;
    }
    const existingOpening = await conn.getFirstAsync<{ id: string }>(
      `SELECT id FROM cash_adjustments
       WHERE business_id = ? AND owner_id = ? AND adjustment_type = 'OPENING_BALANCE' AND status = 'ACTIVE'
       LIMIT 1;`,
      [scope.businessId, scope.ownerId]
    );
    if (existingOpening) {
      throw new DomainRuleError(
        'An active Opening Cash Balance already exists for this business. Reverse & replace the existing Opening Balance entry to update it.'
      );
    }
  }

  private async loadClosedMonthsSet(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<Set<PeriodMonth>> {
    const rows = await conn.getAllAsync<{ period_month: PeriodMonth }>(
      `SELECT period_month FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND status = 'CLOSED';`,
      [scope.businessId, scope.ownerId]
    );
    return new Set(rows.map((r) => r.period_month));
  }

  private async loadCashAdjustmentRowInScope(
    conn: SQLiteConnection,
    scope: TenantScope,
    adjustmentId: string
  ): Promise<CashAdjustmentDbRow> {
    const trimmed = adjustmentId.trim();
    if (!trimmed) {
      throw new ValidationError('Cash adjustment ID is required.');
    }
    const row = await conn.getFirstAsync<CashAdjustmentDbRow>(
      `SELECT id, business_id, owner_id, adjustment_type, direction, payment_method,
              amount_paise, adjustment_date, notes, status,
              reversed_at_utc, reversal_reason, reverses_id, created_at_utc
       FROM cash_adjustments
       WHERE id = ? AND business_id = ? AND owner_id = ?;`,
      [trimmed, scope.businessId, scope.ownerId]
    );
    if (!row) {
      throw new TenantIsolationError(
        'Cash adjustment record was not found in the active business workspace.'
      );
    }
    return row;
  }

  private async loadDetailInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    adjustmentId: string
  ): Promise<CashAdjustmentDetailRecord> {
    const [status, row, closedMonths] = await Promise.all([
      this.getBusinessStatusInConn(conn, scope),
      this.loadCashAdjustmentRowInScope(conn, scope, adjustmentId),
      this.loadClosedMonthsSet(conn, scope),
    ]);

    const [replacedOriginalRow, replacementDbRow] = await Promise.all([
      row.reverses_id
        ? conn.getFirstAsync<CashAdjustmentDbRow>(
            `SELECT id, business_id, owner_id, adjustment_type, direction, payment_method,
                    amount_paise, adjustment_date, notes, status,
                    reversed_at_utc, reversal_reason, reverses_id, created_at_utc
             FROM cash_adjustments
             WHERE id = ? AND business_id = ? AND owner_id = ?;`,
            [row.reverses_id, scope.businessId, scope.ownerId]
          )
        : Promise.resolve(null),
      conn.getFirstAsync<CashAdjustmentDbRow>(
        `SELECT id, business_id, owner_id, adjustment_type, direction, payment_method,
                amount_paise, adjustment_date, notes, status,
                reversed_at_utc, reversal_reason, reverses_id, created_at_utc
         FROM cash_adjustments
         WHERE reverses_id = ? AND business_id = ? AND owner_id = ?
         ORDER BY created_at_utc DESC LIMIT 1;`,
        [row.id, scope.businessId, scope.ownerId]
      ),
    ]);

    const mapped = mapCashAdjustmentRow(row);
    const month = toCashPeriodMonthFromDate(mapped.adjustmentDate);
    return {
      ...mapped,
      isClosedMonth: closedMonths.has(month),
      isArchivedBusiness: status === 'ARCHIVED',
      replacedOriginal: replacedOriginalRow ? mapCashAdjustmentRow(replacedOriginalRow) : null,
      replacementRecord: replacementDbRow ? mapCashAdjustmentRow(replacementDbRow) : null,
    };
  }

  async listCashAdjustments(
    rawScope: TenantScope,
    filter?: CashAdjustmentListFilter
  ): Promise<CashAdjustmentListResult> {
    const scope = assertValidTenantScope(rawScope);
    const [bizStatus, closedMonths, cashBalanceRow] = await Promise.all([
      this.getBusinessStatusInConn(this.db, scope),
      this.loadClosedMonthsSet(this.db, scope),
      this.db.getFirstAsync<{ net_cash_paise: number | null }>(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount_paise ELSE -amount_paise END), 0) AS net_cash_paise
         FROM payment_records
         WHERE business_id = ? AND owner_id = ? AND payment_method = 'CASH' AND status = 'POSTED';`,
        [scope.businessId, scope.ownerId]
      ),
    ]);

    const includeReversed = filter?.includeReversed ?? true;
    const where: string[] = [
      'business_id = ?',
      'owner_id = ?',
      includeReversed ? `status IN ('ACTIVE', 'REVERSED')` : `status = 'ACTIVE'`,
    ];
    const params: SqlBindValue[] = [scope.businessId, scope.ownerId];

    if (filter?.adjustmentType) {
      where.push('adjustment_type = ?');
      params.push(filter.adjustmentType);
    }
    if (filter?.startDate) {
      where.push('adjustment_date >= ?');
      params.push(filter.startDate);
    }
    if (filter?.endDate) {
      where.push('adjustment_date <= ?');
      params.push(filter.endDate);
    }

    const [rows, activeOpeningRow] = await Promise.all([
      this.db.getAllAsync<CashAdjustmentDbRow>(
        `SELECT id, business_id, owner_id, adjustment_type, direction, payment_method,
                amount_paise, adjustment_date, notes, status,
                reversed_at_utc, reversal_reason, reverses_id, created_at_utc
         FROM cash_adjustments
         WHERE ${where.join(' AND ')}
         ORDER BY adjustment_date DESC, created_at_utc DESC, rowid DESC;`,
        params
      ),
      this.db.getFirstAsync<CashAdjustmentDbRow>(
        `SELECT id, business_id, owner_id, adjustment_type, direction, payment_method,
                amount_paise, adjustment_date, notes, status,
                reversed_at_utc, reversal_reason, reverses_id, created_at_utc
         FROM cash_adjustments
         WHERE business_id = ? AND owner_id = ?
           AND adjustment_type = 'OPENING_BALANCE' AND status = 'ACTIVE'
         LIMIT 1;`,
        [scope.businessId, scope.ownerId]
      ),
    ]);

    let activeCount = 0;
    const items: CashAdjustmentListItem[] = rows.map((row) => {
      const mapped = mapCashAdjustmentRow(row);
      if (mapped.status === 'ACTIVE') {
        activeCount += 1;
      }
      return {
        ...mapped,
        isClosedMonth: closedMonths.has(toCashPeriodMonthFromDate(mapped.adjustmentDate)),
      };
    });

    const mappedOpening = activeOpeningRow
      ? {
          ...mapCashAdjustmentRow(activeOpeningRow),
          isClosedMonth: closedMonths.has(
            toCashPeriodMonthFromDate(activeOpeningRow.adjustment_date as BusinessDate)
          ),
        }
      : null;

    return {
      isArchivedBusiness: bizStatus === 'ARCHIVED',
      items,
      activeCount,
      hasActiveOpeningBalance: mappedOpening !== null,
      activeOpeningBalance: mappedOpening,
      closedPeriodMonths: Array.from(closedMonths).sort(),
      physicalCashBalancePaise: toMoneyPaise(Number(cashBalanceRow?.net_cash_paise ?? 0)),
    };
  }

  async getCashAdjustmentDetail(
    rawScope: TenantScope,
    adjustmentId: string
  ): Promise<CashAdjustmentDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    return this.loadDetailInConn(this.db, scope, adjustmentId);
  }

  async createCashAdjustment(
    rawScope: TenantScope,
    params: {
      adjustmentId: string;
      paymentRecordId: string;
      input: NormalizedCashAdjustmentInput;
    }
  ): Promise<CashAdjustmentDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      await this.assertPeriodOpen(conn, scope, params.input.adjustmentDate, 'creation');
      await this.assertSingleOpeningBalanceAvailable(conn, scope, params.input.adjustmentType);

      await conn.runAsync(
        `INSERT INTO cash_adjustments (
          id, business_id, owner_id, adjustment_type, direction, payment_method,
          amount_paise, adjustment_date, notes, status,
          reversed_at_utc, reversal_reason, reverses_id, created_at_utc
        ) VALUES (?, ?, ?, ?, ?, 'CASH', ?, ?, ?, 'ACTIVE', NULL, NULL, NULL, ?);`,
        [
          params.adjustmentId,
          scope.businessId,
          scope.ownerId,
          params.input.adjustmentType,
          params.input.direction,
          params.input.amountPaise,
          params.input.adjustmentDate,
          params.input.notes,
          now,
        ]
      );

      await conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id, direction,
          payment_method, amount_paise, transaction_date, status,
          reversed_at_utc, reversal_reason, reverses_id, created_at_utc
        ) VALUES (?, ?, ?, 'CASH_ADJUSTMENT', ?, ?, 'CASH', ?, ?, 'POSTED', NULL, NULL, NULL, ?);`,
        [
          params.paymentRecordId,
          scope.businessId,
          scope.ownerId,
          params.adjustmentId,
          params.input.direction,
          params.input.amountPaise,
          params.input.adjustmentDate,
          now,
        ]
      );

      return this.loadDetailInConn(conn, scope, params.adjustmentId);
    });
  }

  async reverseCashAdjustment(
    rawScope: TenantScope,
    params: {
      adjustmentId: string;
      reversalReason: string;
      replacement?: {
        adjustmentId: string;
        paymentRecordId: string;
        input: NormalizedCashAdjustmentInput;
      };
    }
  ): Promise<CashAdjustmentDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      const existing = await this.loadCashAdjustmentRowInScope(conn, scope, params.adjustmentId);
      if (existing.status !== 'ACTIVE') {
        throw new DomainRuleError('Only active cash adjustment records can be reversed.');
      }

      const originalPay = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM payment_records
         WHERE source_type = 'CASH_ADJUSTMENT'
           AND source_id = ?
           AND business_id = ?
           AND owner_id = ?
           AND status = 'POSTED';`,
        [existing.id, scope.businessId, scope.ownerId]
      );
      if (!originalPay) {
        throw new DomainRuleError(
          'Matching posted payment ledger record is missing for cash adjustment reversal.'
        );
      }

      const adjRevRes = await conn.runAsync(
        `UPDATE cash_adjustments
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = ?
         WHERE id = ? AND business_id = ? AND owner_id = ? AND status = 'ACTIVE';`,
        [now, params.reversalReason, existing.id, scope.businessId, scope.ownerId]
      );
      if (adjRevRes.changes === 0) {
        throw new DomainRuleError('Cash adjustment could not be reversed atomically.');
      }

      const payRevRes = await conn.runAsync(
        `UPDATE payment_records
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = ?
         WHERE id = ? AND business_id = ? AND owner_id = ? AND status = 'POSTED';`,
        [now, params.reversalReason, originalPay.id, scope.businessId, scope.ownerId]
      );
      if (payRevRes.changes === 0) {
        throw new DomainRuleError('Posted payment ledger record could not be reversed atomically.');
      }

      if (params.replacement) {
        const rep = params.replacement;
        await this.assertPeriodOpen(
          conn,
          scope,
          rep.input.adjustmentDate,
          'recording replacement cash adjustment'
        );
        await this.assertSingleOpeningBalanceAvailable(conn, scope, rep.input.adjustmentType);

        await conn.runAsync(
          `INSERT INTO cash_adjustments (
            id, business_id, owner_id, adjustment_type, direction, payment_method,
            amount_paise, adjustment_date, notes, status,
            reversed_at_utc, reversal_reason, reverses_id, created_at_utc
          ) VALUES (?, ?, ?, ?, ?, 'CASH', ?, ?, ?, 'ACTIVE', NULL, NULL, ?, ?);`,
          [
            rep.adjustmentId,
            scope.businessId,
            scope.ownerId,
            rep.input.adjustmentType,
            rep.input.direction,
            rep.input.amountPaise,
            rep.input.adjustmentDate,
            rep.input.notes,
            existing.id,
            now,
          ]
        );

        await conn.runAsync(
          `INSERT INTO payment_records (
            id, business_id, owner_id, source_type, source_id, direction,
            payment_method, amount_paise, transaction_date, status,
            reversed_at_utc, reversal_reason, reverses_id, created_at_utc
          ) VALUES (?, ?, ?, 'CASH_ADJUSTMENT', ?, ?, 'CASH', ?, ?, 'POSTED', NULL, NULL, ?, ?);`,
          [
            rep.paymentRecordId,
            scope.businessId,
            scope.ownerId,
            rep.adjustmentId,
            rep.input.direction,
            rep.input.amountPaise,
            rep.input.adjustmentDate,
            originalPay.id,
            now,
          ]
        );

        return this.loadDetailInConn(conn, scope, rep.adjustmentId);
      }

      return this.loadDetailInConn(conn, scope, existing.id);
    });
  }

  async getCashAndChannelSummary(
    rawScope: TenantScope,
    range?: {
      asOfDate?: BusinessDate;
      startDate?: BusinessDate | null;
      endDate?: BusinessDate | null;
    }
  ): Promise<CashAndChannelSummary> {
    const scope = assertValidTenantScope(rawScope);
    await this.getBusinessStatusInConn(this.db, scope);

    const startDate = range?.startDate ?? null;
    const endDate = range?.endDate ?? null;
    const asOfDate = range?.asOfDate ?? endDate ?? ('9999-12-31' as BusinessDate);
    if (startDate && endDate && startDate > endDate) {
      throw new ValidationError('Start date cannot be after end date.');
    }

    const rangeClauses: string[] = [];
    const rangeParams: string[] = [];
    if (startDate) {
      rangeClauses.push('transaction_date >= ?');
      rangeParams.push(startDate);
    }
    if (endDate) {
      rangeClauses.push('transaction_date <= ?');
      rangeParams.push(endDate);
    }
    const rangeSql = rangeClauses.length > 0 ? `AND ${rangeClauses.join(' AND ')}` : '';

    const [cumulativeRows, periodAggRows, incSumRow, expSumRow, payableRow] = await Promise.all([
      this.db.getAllAsync<{ payment_method: PaymentMethod; net_paise: number | null }>(
        `SELECT payment_method,
                COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount_paise ELSE -amount_paise END), 0) AS net_paise
         FROM payment_records
         WHERE business_id = ? AND owner_id = ? AND status = 'POSTED' AND transaction_date <= ?
         GROUP BY payment_method;`,
        [scope.businessId, scope.ownerId, asOfDate]
      ),
      this.db.getAllAsync<{
        payment_method: PaymentMethod;
        direction: CashDirection;
        source_type: PaymentRecordSourceType;
        total_paise: number | null;
      }>(
        `SELECT payment_method, direction, source_type, COALESCE(SUM(amount_paise), 0) AS total_paise
         FROM payment_records
         WHERE business_id = ? AND owner_id = ? AND status = 'POSTED' ${rangeSql}
         GROUP BY payment_method, direction, source_type;`,
        [scope.businessId, scope.ownerId, ...rangeParams]
      ),
      this.db.getFirstAsync<{ total_paise: number | null }>(
        `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
         FROM income_transactions
         WHERE business_id = ? AND owner_id = ? AND status = 'ACTIVE' ${rangeSql};`,
        [scope.businessId, scope.ownerId, ...rangeParams]
      ),
      this.db.getFirstAsync<{
        non_salary_paise: number | null;
        paid_salary_paise: number | null;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN salary_payment_id IS NULL THEN amount_paise ELSE 0 END), 0) AS non_salary_paise,
           COALESCE(SUM(CASE WHEN salary_payment_id IS NOT NULL THEN amount_paise ELSE 0 END), 0) AS paid_salary_paise
         FROM expense_transactions
         WHERE business_id = ? AND owner_id = ? AND status = 'ACTIVE' ${rangeSql};`,
        [scope.businessId, scope.ownerId, ...rangeParams]
      ),
      this.db.getFirstAsync<{ payable_paise: number | null }>(
        `SELECT COALESCE(SUM(MAX(pi.net_payable_paise - pi.paid_paise, 0)), 0) AS payable_paise
         FROM payroll_items pi
         INNER JOIN payroll_periods pp
           ON pp.id = pi.payroll_period_id AND pp.business_id = pi.business_id
         WHERE pi.business_id = ?
           AND pp.owner_id = ?
           AND pp.status IN ('FINALIZED', 'PARTIALLY_PAID')
           AND pi.status IN ('FINALIZED', 'PARTIALLY_PAID')
           AND pp.period_end_date <= ?;`,
        [scope.businessId, scope.ownerId, asOfDate]
      ),
    ]);

    const cumulativeNetByMethod: Partial<Record<PaymentMethod, number>> = {};
    for (const row of cumulativeRows) {
      cumulativeNetByMethod[row.payment_method] = Number(row.net_paise ?? 0);
    }

    const mappedAggs: PeriodPaymentAggregateRow[] = periodAggRows.map((row) => ({
      paymentMethod: row.payment_method,
      direction: row.direction,
      sourceType: row.source_type,
      totalPaise: Number(row.total_paise ?? 0),
    }));

    return computeCashAndChannelSummary({
      asOfDate,
      startDate,
      endDate,
      cumulativeNetByMethod,
      periodPaymentAggregates: mappedAggs,
      activeIncomePaise: Number(incSumRow?.total_paise ?? 0),
      nonSalaryExpensePaise: Number(expSumRow?.non_salary_paise ?? 0),
      paidSalaryExpensePaise: Number(expSumRow?.paid_salary_paise ?? 0),
      payableSalariesPaise: Number(payableRow?.payable_paise ?? 0),
    });
  }
}
