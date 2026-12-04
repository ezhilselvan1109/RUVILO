import type { BusinessDate, PeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SQLiteConnection } from '@database/types';
import {
  computeFinRecSummary,
  toPeriodMonthFromDate,
  type FinRecMetricsSummary,
  type IncomeAttachmentRecord,
  type IncomeDetailRecord,
  type IncomeListItem,
  type IncomePaymentMethod,
  type IncomeRecord,
  type IncomeStatus,
  type NormalizedIncomeInput,
  type PostedPaymentAggregateInput,
} from '../domain/incomePolicy';

interface IncomeDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  category_id: string;
  category_name: string;
  transaction_date: string;
  amount_paise: number;
  payment_method: IncomePaymentMethod;
  reference_no: string | null;
  description: string | null;
  status: IncomeStatus;
  deleted_at_utc: string | null;
  reversed_at_utc: string | null;
  reversal_reason: string | null;
  reverses_id: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

interface AttachmentDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  entity_type: 'INCOME';
  entity_id: string;
  relative_path: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_hex: string;
  created_at_utc: string;
}

export interface IncomeListFilter {
  searchQuery?: string;
  categoryId?: string;
  paymentMethod?: IncomePaymentMethod;
  periodMonth?: PeriodMonth;
  startDate?: BusinessDate;
  endDate?: BusinessDate;
  includeReversed?: boolean;
}

export interface IncomeListResult {
  readonly isArchivedBusiness: boolean;
  readonly items: IncomeListItem[];
  readonly totalActiveAmountPaise: MoneyPaise;
  readonly totalActiveCount: number;
  readonly closedPeriodMonths: PeriodMonth[];
}

export interface NewIncomeAttachmentPayload {
  readonly id: string;
  readonly relativePath: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Hex: string;
}

export type IncomeAttachmentUpdateMode =
  | { kind: 'KEEP' }
  | { kind: 'REMOVE' }
  | { kind: 'REPLACE'; attachment: NewIncomeAttachmentPayload };

export interface IncomeRepository {
  listIncome(scope: TenantScope, filter?: IncomeListFilter): Promise<IncomeListResult>;
  getIncomeDetail(scope: TenantScope, incomeId: string): Promise<IncomeDetailRecord>;
  getIncomeAttachmentForVerification(
    scope: TenantScope,
    params: { incomeId: string; attachmentId?: string }
  ): Promise<IncomeAttachmentRecord>;
  createIncome(
    scope: TenantScope,
    params: {
      incomeId: string;
      paymentRecordId: string;
      input: NormalizedIncomeInput;
      attachment?: NewIncomeAttachmentPayload | null;
    }
  ): Promise<IncomeDetailRecord>;
  updateIncome(
    scope: TenantScope,
    params: {
      incomeId: string;
      input: NormalizedIncomeInput;
      attachmentUpdate: IncomeAttachmentUpdateMode;
    }
  ): Promise<{ detail: IncomeDetailRecord; removedRelativePaths: string[] }>;
  deleteIncome(
    scope: TenantScope,
    incomeId: string
  ): Promise<{ removedRelativePaths: string[] }>;
  reverseIncome(
    scope: TenantScope,
    params: {
      incomeId: string;
      reversalReason: string;
      replacement?: {
        incomeId: string;
        paymentRecordId: string;
        input: NormalizedIncomeInput;
        attachment?: NewIncomeAttachmentPayload | null;
      };
    }
  ): Promise<IncomeDetailRecord>;
  getFinRecMetrics(
    scope: TenantScope,
    range?: { asOfDate?: BusinessDate; startDate?: BusinessDate; endDate?: BusinessDate }
  ): Promise<FinRecMetricsSummary>;
}

function escapeLikePattern(query: string): string {
  return query.replace(/[\\%_]/g, '\\$&');
}

function mapIncomeRow(row: IncomeDbRow): IncomeRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    ownerId: row.owner_id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    transactionDate: row.transaction_date as BusinessDate,
    amountPaise: toMoneyPaise(row.amount_paise),
    paymentMethod: row.payment_method,
    referenceNo: row.reference_no,
    description: row.description,
    status: row.status,
    deletedAtUtc: row.deleted_at_utc,
    reversedAtUtc: row.reversed_at_utc,
    reversalReason: row.reversal_reason,
    reversesId: row.reverses_id,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

function mapAttachmentRow(row: AttachmentDbRow): IncomeAttachmentRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    ownerId: row.owner_id,
    entityType: 'INCOME',
    entityId: row.entity_id,
    relativePath: row.relative_path,
    mimeType: row.mime_type,
    fileSizeBytes: row.file_size_bytes,
    sha256Hex: row.sha256_hex,
    createdAtUtc: row.created_at_utc,
  };
}

export class SQLiteIncomeRepository implements IncomeRepository {
  constructor(
    private readonly db: SQLiteConnection,
    private readonly txManager: TransactionManager,
    private readonly utcNow: () => string = () => new Date().toISOString()
  ) {}

  private async loadBusinessStatus(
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

  private async assertEditableBusiness(conn: SQLiteConnection, scope: TenantScope): Promise<void> {
    const { isArchived } = await this.loadBusinessStatus(conn, scope);
    if (isArchived) {
      throw new DomainRuleError(
        'Archived businesses are read-only (OD-001). Income transactions cannot be modified.'
      );
    }
  }

  private async loadClosedMonthsSet(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<Set<PeriodMonth>> {
    const rows = await conn.getAllAsync<{ period_month: string }>(
      `SELECT period_month FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND status = 'CLOSED';`,
      [scope.businessId, scope.ownerId]
    );
    return new Set(rows.map((r) => r.period_month as PeriodMonth));
  }

  private async assertPeriodOpen(
    conn: SQLiteConnection,
    scope: TenantScope,
    date: BusinessDate,
    action: string
  ): Promise<void> {
    const periodMonth = toPeriodMonthFromDate(date);
    const closed = await conn.getFirstAsync<{ id: string }>(
      `SELECT id FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND period_month = ? AND status = 'CLOSED';`,
      [scope.businessId, scope.ownerId, periodMonth]
    );
    if (closed) {
      throw new DomainRuleError(
        `Period ${periodMonth} is closed (OD-007). Direct ${action} is blocked; use auditable reversal or unlock this period first.`
      );
    }
  }

  private async assertCategoryUsable(
    conn: SQLiteConnection,
    scope: TenantScope,
    categoryId: string,
    allowInactiveIfId?: string
  ): Promise<void> {
    const cat = await conn.getFirstAsync<{ id: string; status: 'ACTIVE' | 'INACTIVE' }>(
      `SELECT id, status FROM income_categories WHERE id = ? AND business_id = ?;`,
      [categoryId, scope.businessId]
    );
    if (!cat) {
      throw new DomainRuleError('Selected income category does not belong to the active business.');
    }
    if (cat.status !== 'ACTIVE' && categoryId !== allowInactiveIfId) {
      throw new ValidationError('Selected income category is inactive. Choose an active category.');
    }
  }

  private async loadIncomeRowInScope(
    conn: SQLiteConnection,
    scope: TenantScope,
    incomeId: string
  ): Promise<IncomeDbRow> {
    const row = await conn.getFirstAsync<IncomeDbRow>(
      `SELECT it.*, ic.name AS category_name
       FROM income_transactions it
       INNER JOIN income_categories ic
         ON ic.id = it.category_id AND ic.business_id = it.business_id
       WHERE it.id = ? AND it.business_id = ? AND it.owner_id = ? AND it.status != 'DELETED';`,
      [incomeId, scope.businessId, scope.ownerId]
    );
    if (!row) {
      throw new DomainRuleError('Income transaction not found in the active business workspace.');
    }
    return row;
  }

  private async loadDetailInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    incomeId: string
  ): Promise<IncomeDetailRecord> {
    const [{ isArchived }, row, closedMonths] = await Promise.all([
      this.loadBusinessStatus(conn, scope),
      this.loadIncomeRowInScope(conn, scope, incomeId),
      this.loadClosedMonthsSet(conn, scope),
    ]);

    const [attachmentRow, replacedOriginalRow, replacementDbRow] = await Promise.all([
      conn.getFirstAsync<AttachmentDbRow>(
        `SELECT * FROM attachments
         WHERE business_id = ? AND owner_id = ? AND entity_type = 'INCOME' AND entity_id = ?
         ORDER BY created_at_utc DESC LIMIT 1;`,
        [scope.businessId, scope.ownerId, row.id]
      ),
      row.reverses_id
        ? conn.getFirstAsync<IncomeDbRow>(
            `SELECT it.*, ic.name AS category_name
             FROM income_transactions it
             INNER JOIN income_categories ic
               ON ic.id = it.category_id AND ic.business_id = it.business_id
             WHERE it.id = ? AND it.business_id = ? AND it.owner_id = ? AND it.status != 'DELETED';`,
            [row.reverses_id, scope.businessId, scope.ownerId]
          )
        : Promise.resolve(null),
      conn.getFirstAsync<IncomeDbRow>(
        `SELECT it.*, ic.name AS category_name
         FROM income_transactions it
         INNER JOIN income_categories ic
           ON ic.id = it.category_id AND ic.business_id = it.business_id
         WHERE it.reverses_id = ? AND it.business_id = ? AND it.owner_id = ? AND it.status != 'DELETED'
         ORDER BY it.created_at_utc DESC LIMIT 1;`,
        [row.id, scope.businessId, scope.ownerId]
      ),
    ]);

    const mapped = mapIncomeRow(row);
    const month = toPeriodMonthFromDate(mapped.transactionDate);
    return {
      ...mapped,
      attachment: attachmentRow ? mapAttachmentRow(attachmentRow) : null,
      isClosedMonth: closedMonths.has(month),
      isArchivedBusiness: isArchived,
      replacedOriginal: replacedOriginalRow ? mapIncomeRow(replacedOriginalRow) : null,
      replacementRecord: replacementDbRow ? mapIncomeRow(replacementDbRow) : null,
    };
  }

  async listIncome(rawScope: TenantScope, filter?: IncomeListFilter): Promise<IncomeListResult> {
    const scope = assertValidTenantScope(rawScope);
    const [{ isArchived }, closedMonths] = await Promise.all([
      this.loadBusinessStatus(this.db, scope),
      this.loadClosedMonthsSet(this.db, scope),
    ]);

    const includeReversed = filter?.includeReversed ?? true;
    const where: string[] = [
      `it.business_id = ?`,
      `it.owner_id = ?`,
      includeReversed ? `it.status IN ('ACTIVE', 'REVERSED')` : `it.status = 'ACTIVE'`,
    ];
    const params: Array<string | number> = [scope.businessId, scope.ownerId];

    if (filter?.categoryId) {
      where.push(`it.category_id = ?`);
      params.push(filter.categoryId);
    }
    if (filter?.paymentMethod) {
      where.push(`it.payment_method = ?`);
      params.push(filter.paymentMethod);
    }
    if (filter?.periodMonth) {
      where.push(`SUBSTR(it.transaction_date, 1, 7) = ?`);
      params.push(filter.periodMonth);
    }
    if (filter?.startDate) {
      where.push(`it.transaction_date >= ?`);
      params.push(filter.startDate);
    }
    if (filter?.endDate) {
      where.push(`it.transaction_date <= ?`);
      params.push(filter.endDate);
    }
    const q = filter?.searchQuery?.trim() ?? '';
    if (q.length > 0) {
      where.push(
        `(LOWER(ic.name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(it.description, '')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(it.reference_no, '')) LIKE LOWER(?) ESCAPE '\\')`
      );
      const pattern = `%${escapeLikePattern(q)}%`;
      params.push(pattern, pattern, pattern);
    }

    const rows = await this.db.getAllAsync<IncomeDbRow>(
      `SELECT it.*, ic.name AS category_name
       FROM income_transactions it
       INNER JOIN income_categories ic
         ON ic.id = it.category_id AND ic.business_id = it.business_id
       WHERE ${where.join(' AND ')}
       ORDER BY it.transaction_date DESC, it.created_at_utc DESC;`,
      params
    );

    const attachmentRows =
      rows.length > 0
        ? await this.db.getAllAsync<AttachmentDbRow>(
            `SELECT * FROM attachments
             WHERE business_id = ? AND owner_id = ? AND entity_type = 'INCOME';`,
            [scope.businessId, scope.ownerId]
          )
        : [];
    const attachmentByEntity = new Map(attachmentRows.map((a) => [a.entity_id, mapAttachmentRow(a)]));

    let totalActiveAmountPaise = 0;
    let totalActiveCount = 0;
    const items: IncomeListItem[] = rows.map((row) => {
      const mapped = mapIncomeRow(row);
      if (mapped.status === 'ACTIVE') {
        totalActiveAmountPaise += mapped.amountPaise;
        totalActiveCount += 1;
      }
      return {
        ...mapped,
        attachment: attachmentByEntity.get(mapped.id) ?? null,
        isClosedMonth: closedMonths.has(toPeriodMonthFromDate(mapped.transactionDate)),
      };
    });

    return {
      isArchivedBusiness: isArchived,
      items,
      totalActiveAmountPaise: toMoneyPaise(totalActiveAmountPaise),
      totalActiveCount,
      closedPeriodMonths: Array.from(closedMonths).sort(),
    };
  }

  async getIncomeDetail(rawScope: TenantScope, incomeId: string): Promise<IncomeDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    return this.loadDetailInConn(this.db, scope, incomeId);
  }

  async getIncomeAttachmentForVerification(
    rawScope: TenantScope,
    params: { incomeId: string; attachmentId?: string }
  ): Promise<IncomeAttachmentRecord> {
    const scope = assertValidTenantScope(rawScope);
    await this.loadBusinessStatus(this.db, scope);

    const row = await this.db.getFirstAsync<AttachmentDbRow>(
      `SELECT a.*
       FROM attachments a
       INNER JOIN income_transactions it
         ON it.id = a.entity_id
        AND it.business_id = a.business_id
        AND it.owner_id = a.owner_id
       WHERE a.entity_type = 'INCOME'
         AND a.entity_id = ?
         AND a.business_id = ?
         AND a.owner_id = ?
         AND it.status != 'DELETED'
         AND (? IS NULL OR a.id = ?)
       ORDER BY a.created_at_utc DESC
       LIMIT 1;`,
      [
        params.incomeId,
        scope.businessId,
        scope.ownerId,
        params.attachmentId ?? null,
        params.attachmentId ?? null,
      ]
    );
    if (!row) {
      throw new TenantIsolationError(
        'Receipt attachment does not belong to an accessible income record in the active workspace.'
      );
    }
    return mapAttachmentRow(row);
  }

  async createIncome(
    rawScope: TenantScope,
    params: {
      incomeId: string;
      paymentRecordId: string;
      input: NormalizedIncomeInput;
      attachment?: NewIncomeAttachmentPayload | null;
    }
  ): Promise<IncomeDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      await this.assertCategoryUsable(conn, scope, params.input.categoryId);
      await this.assertPeriodOpen(conn, scope, params.input.transactionDate, 'creation');

      await conn.runAsync(
        `INSERT INTO income_transactions (
          id, business_id, owner_id, category_id, transaction_date, amount_paise,
          payment_method, reference_no, description, status,
          deleted_at_utc, reversed_at_utc, reversal_reason, reverses_id,
          created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', NULL, NULL, NULL, NULL, ?, ?);`,
        [
          params.incomeId,
          scope.businessId,
          scope.ownerId,
          params.input.categoryId,
          params.input.transactionDate,
          params.input.amountPaise,
          params.input.paymentMethod,
          params.input.referenceNo,
          params.input.description,
          now,
          now,
        ]
      );

      await conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id, direction,
          payment_method, amount_paise, transaction_date, status,
          reversed_at_utc, reversal_reason, reverses_id, created_at_utc
        ) VALUES (?, ?, ?, 'INCOME', ?, 'INFLOW', ?, ?, ?, 'POSTED', NULL, NULL, NULL, ?);`,
        [
          params.paymentRecordId,
          scope.businessId,
          scope.ownerId,
          params.incomeId,
          params.input.paymentMethod,
          params.input.amountPaise,
          params.input.transactionDate,
          now,
        ]
      );

      if (params.attachment) {
        await conn.runAsync(
          `INSERT INTO attachments (
            id, business_id, owner_id, entity_type, entity_id,
            relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc
          ) VALUES (?, ?, ?, 'INCOME', ?, ?, ?, ?, ?, ?);`,
          [
            params.attachment.id,
            scope.businessId,
            scope.ownerId,
            params.incomeId,
            params.attachment.relativePath,
            params.attachment.mimeType,
            params.attachment.fileSizeBytes,
            params.attachment.sha256Hex,
            now,
          ]
        );
      }

      return this.loadDetailInConn(conn, scope, params.incomeId);
    });
  }

  async updateIncome(
    rawScope: TenantScope,
    params: {
      incomeId: string;
      input: NormalizedIncomeInput;
      attachmentUpdate: IncomeAttachmentUpdateMode;
    }
  ): Promise<{ detail: IncomeDetailRecord; removedRelativePaths: string[] }> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      const existing = await this.loadIncomeRowInScope(conn, scope, params.incomeId);
      if (existing.status !== 'ACTIVE') {
        throw new DomainRuleError('Only active income records can be edited.');
      }

      await this.assertPeriodOpen(
        conn,
        scope,
        existing.transaction_date as BusinessDate,
        'editing'
      );
      await this.assertPeriodOpen(conn, scope, params.input.transactionDate, 'moving into a closed period');
      await this.assertCategoryUsable(
        conn,
        scope,
        params.input.categoryId,
        existing.category_id
      );

      await conn.runAsync(
        `UPDATE income_transactions
         SET category_id = ?,
             transaction_date = ?,
             amount_paise = ?,
             payment_method = ?,
             reference_no = ?,
             description = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [
          params.input.categoryId,
          params.input.transactionDate,
          params.input.amountPaise,
          params.input.paymentMethod,
          params.input.referenceNo,
          params.input.description,
          now,
          existing.id,
          scope.businessId,
          scope.ownerId,
        ]
      );

      const payRes = await conn.runAsync(
        `UPDATE payment_records
         SET payment_method = ?,
             amount_paise = ?,
             transaction_date = ?
         WHERE source_type = 'INCOME'
           AND source_id = ?
           AND business_id = ?
           AND owner_id = ?
           AND status = 'POSTED';`,
        [
          params.input.paymentMethod,
          params.input.amountPaise,
          params.input.transactionDate,
          existing.id,
          scope.businessId,
          scope.ownerId,
        ]
      );
      if (payRes.changes === 0) {
        throw new DomainRuleError('Matching posted payment ledger record is missing for income edit.');
      }

      const removedRelativePaths: string[] = [];
      if (params.attachmentUpdate.kind === 'REMOVE' || params.attachmentUpdate.kind === 'REPLACE') {
        const oldAtts = await conn.getAllAsync<{ id: string; relative_path: string }>(
          `SELECT id, relative_path FROM attachments
           WHERE business_id = ? AND owner_id = ? AND entity_type = 'INCOME' AND entity_id = ?;`,
          [scope.businessId, scope.ownerId, existing.id]
        );
        for (const old of oldAtts) {
          removedRelativePaths.push(old.relative_path);
        }
        await conn.runAsync(
          `DELETE FROM attachments
           WHERE business_id = ? AND owner_id = ? AND entity_type = 'INCOME' AND entity_id = ?;`,
          [scope.businessId, scope.ownerId, existing.id]
        );
      }

      if (params.attachmentUpdate.kind === 'REPLACE') {
        const nextAtt = params.attachmentUpdate.attachment;
        await conn.runAsync(
          `INSERT INTO attachments (
            id, business_id, owner_id, entity_type, entity_id,
            relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc
          ) VALUES (?, ?, ?, 'INCOME', ?, ?, ?, ?, ?, ?);`,
          [
            nextAtt.id,
            scope.businessId,
            scope.ownerId,
            existing.id,
            nextAtt.relativePath,
            nextAtt.mimeType,
            nextAtt.fileSizeBytes,
            nextAtt.sha256Hex,
            now,
          ]
        );
      }

      const detail = await this.loadDetailInConn(conn, scope, existing.id);
      return { detail, removedRelativePaths };
    });
  }

  async deleteIncome(
    rawScope: TenantScope,
    incomeId: string
  ): Promise<{ removedRelativePaths: string[] }> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      const existing = await this.loadIncomeRowInScope(conn, scope, incomeId);
      if (existing.status !== 'ACTIVE') {
        throw new DomainRuleError('Only active income entries can be deleted.');
      }

      await this.assertPeriodOpen(
        conn,
        scope,
        existing.transaction_date as BusinessDate,
        'deletion'
      );

      await conn.runAsync(
        `UPDATE income_transactions
         SET status = 'DELETED',
             deleted_at_utc = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [now, now, existing.id, scope.businessId, scope.ownerId]
      );

      await conn.runAsync(
        `UPDATE payment_records
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = 'Income entry deleted in open period'
         WHERE source_type = 'INCOME'
           AND source_id = ?
           AND business_id = ?
           AND owner_id = ?
           AND status = 'POSTED';`,
        [now, existing.id, scope.businessId, scope.ownerId]
      );

      const oldAtts = await conn.getAllAsync<{ relative_path: string }>(
        `SELECT relative_path FROM attachments
         WHERE business_id = ? AND owner_id = ? AND entity_type = 'INCOME' AND entity_id = ?;`,
        [scope.businessId, scope.ownerId, existing.id]
      );
      await conn.runAsync(
        `DELETE FROM attachments
         WHERE business_id = ? AND owner_id = ? AND entity_type = 'INCOME' AND entity_id = ?;`,
        [scope.businessId, scope.ownerId, existing.id]
      );

      return { removedRelativePaths: oldAtts.map((a) => a.relative_path) };
    });
  }

  async reverseIncome(
    rawScope: TenantScope,
    params: {
      incomeId: string;
      reversalReason: string;
      replacement?: {
        incomeId: string;
        paymentRecordId: string;
        input: NormalizedIncomeInput;
        attachment?: NewIncomeAttachmentPayload | null;
      };
    }
  ): Promise<IncomeDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      const existing = await this.loadIncomeRowInScope(conn, scope, params.incomeId);
      if (existing.status !== 'ACTIVE') {
        throw new DomainRuleError('Only active income records can be reversed.');
      }

      const originalPay = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM payment_records
         WHERE source_type = 'INCOME'
           AND source_id = ?
           AND business_id = ?
           AND owner_id = ?
           AND status = 'POSTED';`,
        [existing.id, scope.businessId, scope.ownerId]
      );
      if (!originalPay) {
        throw new DomainRuleError('Matching posted payment ledger record is missing for reversal.');
      }

      await conn.runAsync(
        `UPDATE income_transactions
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [now, params.reversalReason, now, existing.id, scope.businessId, scope.ownerId]
      );

      const payRevRes = await conn.runAsync(
        `UPDATE payment_records
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = ?
         WHERE id = ?
           AND business_id = ?
           AND owner_id = ?
           AND status = 'POSTED';`,
        [now, params.reversalReason, originalPay.id, scope.businessId, scope.ownerId]
      );
      if (payRevRes.changes === 0) {
        throw new DomainRuleError('Posted payment ledger record could not be reversed atomically.');
      }

      if (params.replacement) {
        const rep = params.replacement;
        await this.assertCategoryUsable(conn, scope, rep.input.categoryId);
        await this.assertPeriodOpen(
          conn,
          scope,
          rep.input.transactionDate,
          'recording replacement entry'
        );

        await conn.runAsync(
          `INSERT INTO income_transactions (
            id, business_id, owner_id, category_id, transaction_date, amount_paise,
            payment_method, reference_no, description, status,
            deleted_at_utc, reversed_at_utc, reversal_reason, reverses_id,
            created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', NULL, NULL, NULL, ?, ?, ?);`,
          [
            rep.incomeId,
            scope.businessId,
            scope.ownerId,
            rep.input.categoryId,
            rep.input.transactionDate,
            rep.input.amountPaise,
            rep.input.paymentMethod,
            rep.input.referenceNo,
            rep.input.description,
            existing.id,
            now,
            now,
          ]
        );

        await conn.runAsync(
          `INSERT INTO payment_records (
            id, business_id, owner_id, source_type, source_id, direction,
            payment_method, amount_paise, transaction_date, status,
            reversed_at_utc, reversal_reason, reverses_id, created_at_utc
          ) VALUES (?, ?, ?, 'INCOME', ?, 'INFLOW', ?, ?, ?, 'POSTED', NULL, NULL, ?, ?);`,
          [
            rep.paymentRecordId,
            scope.businessId,
            scope.ownerId,
            rep.incomeId,
            rep.input.paymentMethod,
            rep.input.amountPaise,
            rep.input.transactionDate,
            originalPay?.id ?? null,
            now,
          ]
        );

        if (rep.attachment) {
          await conn.runAsync(
            `INSERT INTO attachments (
              id, business_id, owner_id, entity_type, entity_id,
              relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc
            ) VALUES (?, ?, ?, 'INCOME', ?, ?, ?, ?, ?, ?);`,
            [
              rep.attachment.id,
              scope.businessId,
              scope.ownerId,
              rep.incomeId,
              rep.attachment.relativePath,
              rep.attachment.mimeType,
              rep.attachment.fileSizeBytes,
              rep.attachment.sha256Hex,
              now,
            ]
          );
        }

        return this.loadDetailInConn(conn, scope, rep.incomeId);
      }

      return this.loadDetailInConn(conn, scope, existing.id);
    });
  }

  async getFinRecMetrics(
    rawScope: TenantScope,
    range?: { asOfDate?: BusinessDate; startDate?: BusinessDate; endDate?: BusinessDate }
  ): Promise<FinRecMetricsSummary> {
    const scope = assertValidTenantScope(rawScope);
    await this.loadBusinessStatus(this.db, scope);

    const asOfDate = range?.asOfDate ?? range?.endDate ?? ('9999-12-31' as BusinessDate);
    const startDate = range?.startDate ?? null;
    const endDate = range?.endDate ?? null;
    if (startDate && endDate && startDate > endDate) {
      throw new ValidationError('Start date cannot be after end date.');
    }

    const dateFilterClauses: string[] = [];
    const dateFilterParams: string[] = [];
    if (startDate) {
      dateFilterClauses.push(`transaction_date >= ?`);
      dateFilterParams.push(startDate);
    }
    if (endDate) {
      dateFilterClauses.push(`transaction_date <= ?`);
      dateFilterParams.push(endDate);
    }
    const txRangeSql =
      dateFilterClauses.length > 0 ? `AND ${dateFilterClauses.join(' AND ')}` : '';

    const [payRows, incSumRow, expSumRow, payableRow] = await Promise.all([
      this.db.getAllAsync<{
        payment_method: IncomePaymentMethod;
        direction: 'INFLOW' | 'OUTFLOW';
        source_type: PostedPaymentAggregateInput['sourceType'];
        amount_paise: number;
        transaction_date: string;
      }>(
        `SELECT payment_method, direction, source_type, amount_paise, transaction_date
         FROM payment_records
         WHERE business_id = ? AND owner_id = ? AND status = 'POSTED';`,
        [scope.businessId, scope.ownerId]
      ),
      this.db.getFirstAsync<{ total_paise: number | null }>(
        `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
         FROM income_transactions
         WHERE business_id = ? AND owner_id = ? AND status = 'ACTIVE' ${txRangeSql};`,
        [scope.businessId, scope.ownerId, ...dateFilterParams]
      ),
      this.db.getFirstAsync<{
        non_salary_paise: number | null;
        paid_salary_paise: number | null;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN salary_payment_id IS NULL THEN amount_paise ELSE 0 END), 0) AS non_salary_paise,
           COALESCE(SUM(CASE WHEN salary_payment_id IS NOT NULL THEN amount_paise ELSE 0 END), 0) AS paid_salary_paise
         FROM expense_transactions
         WHERE business_id = ? AND owner_id = ? AND status = 'ACTIVE' ${txRangeSql};`,
        [scope.businessId, scope.ownerId, ...dateFilterParams]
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

    return computeFinRecSummary({
      asOfDate,
      startDate,
      endDate,
      postedPayments: payRows.map((row) => ({
        paymentMethod: row.payment_method,
        direction: row.direction,
        sourceType: row.source_type,
        amountPaise: row.amount_paise,
        transactionDate: row.transaction_date as BusinessDate,
      })),
      activeIncomePaise: Number(incSumRow?.total_paise ?? 0),
      nonSalaryExpensePaise: Number(expSumRow?.non_salary_paise ?? 0),
      paidSalaryExpensePaise: Number(expSumRow?.paid_salary_paise ?? 0),
      payableSalariesPaise: Number(payableRow?.payable_paise ?? 0),
    });
  }
}
