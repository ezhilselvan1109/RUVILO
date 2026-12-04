import type { BusinessDate, PeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';
import { assertValidTenantScope, type TenantScope } from '@core/domain/TenantScope';
import { DomainRuleError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { TransactionManager } from '@database/TransactionManager';
import type { SqlBindValue, SQLiteConnection } from '@database/types';
import {
  assertExpenseMutableForManualOperation,
  assertSelectableManualExpenseCategory,
  toExpensePeriodMonthFromDate,
  type ExpenseAttachmentRecord,
  type ExpenseDetailRecord,
  type ExpenseListItem,
  type ExpensePaymentMethod,
  type ExpenseRecord,
  type ExpenseStatus,
  type NormalizedExpenseInput,
} from '../domain/expensePolicy';

interface ExpenseDbRow {
  id: string;
  business_id: string;
  owner_id: string;
  category_id: string;
  category_name: string;
  category_system_code: string | null;
  salary_payment_id: string | null;
  transaction_date: string;
  amount_paise: number;
  payment_method: ExpensePaymentMethod;
  vendor_name: string | null;
  description: string | null;
  status: ExpenseStatus;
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
  entity_type: 'EXPENSE';
  entity_id: string;
  relative_path: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_hex: string;
  created_at_utc: string;
}

export interface ExpenseListFilter {
  searchQuery?: string;
  categoryId?: string;
  paymentMethod?: ExpensePaymentMethod;
  periodMonth?: PeriodMonth;
  startDate?: BusinessDate;
  endDate?: BusinessDate;
  includeReversed?: boolean;
  salaryLinkedOnly?: boolean;
}

export interface ExpenseListResult {
  readonly isArchivedBusiness: boolean;
  readonly items: ExpenseListItem[];
  readonly totalActiveAmountPaise: MoneyPaise;
  readonly totalActiveCount: number;
  readonly closedPeriodMonths: PeriodMonth[];
}

export interface NewExpenseAttachmentPayload {
  readonly id: string;
  readonly relativePath: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Hex: string;
}

export type ExpenseAttachmentUpdateMode =
  | { kind: 'KEEP' }
  | { kind: 'REMOVE' }
  | { kind: 'REPLACE'; attachment: NewExpenseAttachmentPayload };

export interface ExpenseRepository {
  listExpenses(scope: TenantScope, filter?: ExpenseListFilter): Promise<ExpenseListResult>;
  getExpenseDetail(scope: TenantScope, expenseId: string): Promise<ExpenseDetailRecord>;
  getExpenseAttachmentForVerification(
    scope: TenantScope,
    params: { expenseId: string; attachmentId?: string }
  ): Promise<ExpenseAttachmentRecord>;
  createExpense(
    scope: TenantScope,
    params: {
      expenseId: string;
      paymentRecordId: string;
      input: NormalizedExpenseInput;
      attachment?: NewExpenseAttachmentPayload | null;
    }
  ): Promise<ExpenseDetailRecord>;
  updateExpense(
    scope: TenantScope,
    params: {
      expenseId: string;
      input: NormalizedExpenseInput;
      attachmentUpdate: ExpenseAttachmentUpdateMode;
    }
  ): Promise<{ detail: ExpenseDetailRecord; removedRelativePaths: string[] }>;
  deleteExpense(
    scope: TenantScope,
    expenseId: string
  ): Promise<{ removedRelativePaths: string[] }>;
  reverseExpense(
    scope: TenantScope,
    params: {
      expenseId: string;
      reversalReason: string;
      replacement?: {
        expenseId: string;
        paymentRecordId: string;
        input: NormalizedExpenseInput;
        attachment?: NewExpenseAttachmentPayload | null;
      };
    }
  ): Promise<ExpenseDetailRecord>;
}

function mapAttachment(row: AttachmentDbRow): ExpenseAttachmentRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    ownerId: row.owner_id,
    entityType: 'EXPENSE',
    entityId: row.entity_id,
    relativePath: row.relative_path,
    mimeType: row.mime_type,
    fileSizeBytes: row.file_size_bytes,
    sha256Hex: row.sha256_hex,
    createdAtUtc: row.created_at_utc,
  };
}

function mapExpenseRecord(row: ExpenseDbRow): ExpenseRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    ownerId: row.owner_id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categorySystemCode: row.category_system_code,
    salaryPaymentId: row.salary_payment_id,
    isSalaryLinked: row.salary_payment_id !== null,
    transactionDate: row.transaction_date as BusinessDate,
    amountPaise: toMoneyPaise(row.amount_paise),
    paymentMethod: row.payment_method,
    vendorName: row.vendor_name,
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

export class SQLiteExpenseRepository implements ExpenseRepository {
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
        'Archived business records are read-only (OD-001). Restore or select an active business to record or modify expenses.'
      );
    }
  }

  private async assertCategoryUsable(
    conn: SQLiteConnection,
    scope: TenantScope,
    categoryId: string,
    allowInactiveExistingCategoryId?: string
  ): Promise<void> {
    const cat = await conn.getFirstAsync<{
      id: string;
      status: 'ACTIVE' | 'INACTIVE';
      system_code: string | null;
    }>(
      'SELECT id, status, system_code FROM expense_categories WHERE id = ? AND business_id = ?;',
      [categoryId, scope.businessId]
    );
    if (!cat) {
      throw new DomainRuleError(
        'Selected expense category does not exist in the active business workspace.'
      );
    }
    const unchangedExisting =
      Boolean(allowInactiveExistingCategoryId) && cat.id === allowInactiveExistingCategoryId;
    assertSelectableManualExpenseCategory({
      systemCode: cat.system_code,
      status: unchangedExisting ? 'ACTIVE' : cat.status,
    });
  }

  private async assertPeriodOpen(
    conn: SQLiteConnection,
    scope: TenantScope,
    dateIso: BusinessDate,
    actionLabel: string
  ): Promise<void> {
    const periodMonth = toExpensePeriodMonthFromDate(dateIso);
    const closed = await conn.getFirstAsync<{ status: string }>(
      `SELECT status FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND period_month = ?;`,
      [scope.businessId, scope.ownerId, periodMonth]
    );
    if (closed && closed.status === 'CLOSED') {
      throw new DomainRuleError(
        `Period ${periodMonth} is closed (OD-007). Direct ${actionLabel} is blocked; use Reversal / Reverse & Replace or perform controlled period unlock.`
      );
    }
  }

  private async loadExpenseRowInScope(
    conn: SQLiteConnection,
    scope: TenantScope,
    expenseId: string
  ): Promise<ExpenseDbRow> {
    const trimmedId = expenseId.trim();
    if (!trimmedId) {
      throw new ValidationError('Expense ID is required.');
    }

    const row = await conn.getFirstAsync<ExpenseDbRow>(
      `SELECT e.id, e.business_id, e.owner_id, e.category_id, c.name AS category_name,
              c.system_code AS category_system_code, e.salary_payment_id,
              e.transaction_date, e.amount_paise, e.payment_method,
              e.vendor_name, e.description, e.status, e.deleted_at_utc,
              e.reversed_at_utc, e.reversal_reason, e.reverses_id,
              e.created_at_utc, e.updated_at_utc
       FROM expense_transactions e
       INNER JOIN expense_categories c
         ON c.id = e.category_id AND c.business_id = e.business_id
       WHERE e.id = ? AND e.business_id = ? AND e.owner_id = ?;`,
      [trimmedId, scope.businessId, scope.ownerId]
    );
    if (!row || row.status === 'DELETED') {
      throw new DomainRuleError('Expense transaction was not found in the active business.');
    }
    return row;
  }

  private async loadClosedMonthsSet(
    conn: SQLiteConnection,
    scope: TenantScope
  ): Promise<Set<PeriodMonth>> {
    const rows = await conn.getAllAsync<{ period_month: string }>(
      `SELECT period_month FROM closed_periods
       WHERE business_id = ? AND owner_id = ? AND status = 'CLOSED'
       ORDER BY period_month DESC;`,
      [scope.businessId, scope.ownerId]
    );
    return new Set(rows.map((r) => r.period_month as PeriodMonth));
  }

  private async loadDetailInConn(
    conn: SQLiteConnection,
    scope: TenantScope,
    expenseId: string
  ): Promise<ExpenseDetailRecord> {
    const bizStatus = await this.getBusinessStatusInConn(conn, scope);
    const row = await this.loadExpenseRowInScope(conn, scope, expenseId);
    const attRow = await conn.getFirstAsync<AttachmentDbRow>(
      `SELECT id, business_id, owner_id, entity_type, entity_id,
              relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc
       FROM attachments
       WHERE business_id = ? AND owner_id = ? AND entity_type = 'EXPENSE' AND entity_id = ?
       ORDER BY created_at_utc DESC
       LIMIT 1;`,
      [scope.businessId, scope.ownerId, row.id]
    );

    const closedSet = await this.loadClosedMonthsSet(conn, scope);
    const base = mapExpenseRecord(row);

    let replacedOriginal: ExpenseRecord | null = null;
    if (row.reverses_id) {
      const origRow = await conn.getFirstAsync<ExpenseDbRow>(
        `SELECT e.id, e.business_id, e.owner_id, e.category_id, c.name AS category_name,
                c.system_code AS category_system_code, e.salary_payment_id,
                e.transaction_date, e.amount_paise, e.payment_method,
                e.vendor_name, e.description, e.status, e.deleted_at_utc,
                e.reversed_at_utc, e.reversal_reason, e.reverses_id,
                e.created_at_utc, e.updated_at_utc
         FROM expense_transactions e
         INNER JOIN expense_categories c
           ON c.id = e.category_id AND c.business_id = e.business_id
         WHERE e.id = ? AND e.business_id = ? AND e.owner_id = ?;`,
        [row.reverses_id, scope.businessId, scope.ownerId]
      );
      if (origRow) {
        replacedOriginal = mapExpenseRecord(origRow);
      }
    }

    const repRow = await conn.getFirstAsync<ExpenseDbRow>(
      `SELECT e.id, e.business_id, e.owner_id, e.category_id, c.name AS category_name,
              c.system_code AS category_system_code, e.salary_payment_id,
              e.transaction_date, e.amount_paise, e.payment_method,
              e.vendor_name, e.description, e.status, e.deleted_at_utc,
              e.reversed_at_utc, e.reversal_reason, e.reverses_id,
              e.created_at_utc, e.updated_at_utc
       FROM expense_transactions e
       INNER JOIN expense_categories c
         ON c.id = e.category_id AND c.business_id = e.business_id
       WHERE e.reverses_id = ? AND e.business_id = ? AND e.owner_id = ? AND e.status != 'DELETED'
       LIMIT 1;`,
      [row.id, scope.businessId, scope.ownerId]
    );

    return {
      ...base,
      attachment: attRow ? mapAttachment(attRow) : null,
      isClosedMonth: closedSet.has(toExpensePeriodMonthFromDate(base.transactionDate)),
      isArchivedBusiness: bizStatus === 'ARCHIVED',
      replacedOriginal,
      replacementRecord: repRow ? mapExpenseRecord(repRow) : null,
    };
  }

  async listExpenses(
    rawScope: TenantScope,
    filter: ExpenseListFilter = {}
  ): Promise<ExpenseListResult> {
    const scope = assertValidTenantScope(rawScope);
    const bizStatus = await this.getBusinessStatusInConn(this.db, scope);
    const closedSet = await this.loadClosedMonthsSet(this.db, scope);

    const conditions = ['e.business_id = ?', 'e.owner_id = ?'];
    const params: SqlBindValue[] = [scope.businessId, scope.ownerId];

    if (filter.includeReversed === false) {
      conditions.push("e.status = 'ACTIVE'");
    } else {
      conditions.push("e.status IN ('ACTIVE', 'REVERSED')");
    }

    if (filter.categoryId?.trim()) {
      conditions.push('e.category_id = ?');
      params.push(filter.categoryId.trim());
    }

    if (filter.paymentMethod) {
      conditions.push('e.payment_method = ?');
      params.push(filter.paymentMethod);
    }

    if (filter.salaryLinkedOnly) {
      conditions.push('e.salary_payment_id IS NOT NULL');
    }

    if (filter.periodMonth) {
      conditions.push('substr(e.transaction_date, 1, 7) = ?');
      params.push(filter.periodMonth);
    }

    if (filter.startDate) {
      conditions.push('e.transaction_date >= ?');
      params.push(filter.startDate);
    }

    if (filter.endDate) {
      conditions.push('e.transaction_date <= ?');
      params.push(filter.endDate);
    }

    const search = filter.searchQuery?.trim();
    if (search) {
      const likePattern = `%${search.toLowerCase()}%`;
      conditions.push(
        "(LOWER(c.name) LIKE ? OR LOWER(COALESCE(e.vendor_name, '')) LIKE ? OR LOWER(COALESCE(e.description, '')) LIKE ?)"
      );
      params.push(likePattern, likePattern, likePattern);
    }

    const rows = await this.db.getAllAsync<ExpenseDbRow>(
      `SELECT e.id, e.business_id, e.owner_id, e.category_id, c.name AS category_name,
              c.system_code AS category_system_code, e.salary_payment_id,
              e.transaction_date, e.amount_paise, e.payment_method,
              e.vendor_name, e.description, e.status, e.deleted_at_utc,
              e.reversed_at_utc, e.reversal_reason, e.reverses_id,
              e.created_at_utc, e.updated_at_utc
       FROM expense_transactions e
       INNER JOIN expense_categories c
         ON c.id = e.category_id AND c.business_id = e.business_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.transaction_date DESC, e.created_at_utc DESC, e.id DESC;`,
      params
    );

    const attMap = new Map<string, ExpenseAttachmentRecord>();
    if (rows.length > 0) {
      const attRows = await this.db.getAllAsync<AttachmentDbRow>(
        `SELECT id, business_id, owner_id, entity_type, entity_id,
                relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc
         FROM attachments
         WHERE business_id = ? AND owner_id = ? AND entity_type = 'EXPENSE'
         ORDER BY created_at_utc DESC;`,
        [scope.businessId, scope.ownerId]
      );
      for (const att of attRows) {
        if (!attMap.has(att.entity_id)) {
          attMap.set(att.entity_id, mapAttachment(att));
        }
      }
    }

    let totalActive = 0;
    let activeCount = 0;
    const items: ExpenseListItem[] = rows.map((r) => {
      const rec = mapExpenseRecord(r);
      if (rec.status === 'ACTIVE') {
        totalActive += rec.amountPaise;
        activeCount += 1;
      }
      return {
        ...rec,
        attachment: attMap.get(rec.id) ?? null,
        isClosedMonth: closedSet.has(toExpensePeriodMonthFromDate(rec.transactionDate)),
      };
    });

    return {
      isArchivedBusiness: bizStatus === 'ARCHIVED',
      items,
      totalActiveAmountPaise: toMoneyPaise(totalActive),
      totalActiveCount: activeCount,
      closedPeriodMonths: Array.from(closedSet),
    };
  }

  async getExpenseDetail(rawScope: TenantScope, expenseId: string): Promise<ExpenseDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    return this.loadDetailInConn(this.db, scope, expenseId);
  }

  async getExpenseAttachmentForVerification(
    rawScope: TenantScope,
    params: { expenseId: string; attachmentId?: string }
  ): Promise<ExpenseAttachmentRecord> {
    const scope = assertValidTenantScope(rawScope);
    await this.getBusinessStatusInConn(this.db, scope);
    const trimmedExpenseId = params.expenseId.trim();
    if (!trimmedExpenseId) {
      throw new ValidationError('Expense ID is required for attachment verification.');
    }

    const row = params.attachmentId?.trim()
      ? await this.db.getFirstAsync<AttachmentDbRow>(
          `SELECT a.id, a.business_id, a.owner_id, a.entity_type, a.entity_id,
                  a.relative_path, a.mime_type, a.file_size_bytes, a.sha256_hex, a.created_at_utc
           FROM attachments a
           INNER JOIN expense_transactions e
             ON e.id = a.entity_id
            AND e.business_id = a.business_id
            AND e.owner_id = a.owner_id
           WHERE a.id = ?
             AND a.entity_id = ?
             AND a.entity_type = 'EXPENSE'
             AND a.business_id = ?
             AND a.owner_id = ?
             AND e.status != 'DELETED';`,
          [params.attachmentId.trim(), trimmedExpenseId, scope.businessId, scope.ownerId]
        )
      : await this.db.getFirstAsync<AttachmentDbRow>(
          `SELECT a.id, a.business_id, a.owner_id, a.entity_type, a.entity_id,
                  a.relative_path, a.mime_type, a.file_size_bytes, a.sha256_hex, a.created_at_utc
           FROM attachments a
           INNER JOIN expense_transactions e
             ON e.id = a.entity_id
            AND e.business_id = a.business_id
            AND e.owner_id = a.owner_id
           WHERE a.entity_id = ?
             AND a.entity_type = 'EXPENSE'
             AND a.business_id = ?
             AND a.owner_id = ?
             AND e.status != 'DELETED'
           ORDER BY a.created_at_utc DESC
           LIMIT 1;`,
          [trimmedExpenseId, scope.businessId, scope.ownerId]
        );

    if (!row) {
      throw new TenantIsolationError(
        'Expense receipt attachment was not found within the active owner and business workspace.'
      );
    }
    return mapAttachment(row);
  }

  async createExpense(
    rawScope: TenantScope,
    params: {
      expenseId: string;
      paymentRecordId: string;
      input: NormalizedExpenseInput;
      attachment?: NewExpenseAttachmentPayload | null;
    }
  ): Promise<ExpenseDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      await this.assertCategoryUsable(conn, scope, params.input.categoryId);
      await this.assertPeriodOpen(
        conn,
        scope,
        params.input.transactionDate,
        'recording an expense'
      );

      await conn.runAsync(
        `INSERT INTO expense_transactions (
          id, business_id, owner_id, category_id, salary_payment_id,
          transaction_date, amount_paise, payment_method, vendor_name, description,
          status, deleted_at_utc, reversed_at_utc, reversal_reason, reverses_id,
          created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'ACTIVE', NULL, NULL, NULL, NULL, ?, ?);`,
        [
          params.expenseId,
          scope.businessId,
          scope.ownerId,
          params.input.categoryId,
          params.input.transactionDate,
          params.input.amountPaise,
          params.input.paymentMethod,
          params.input.vendorName,
          params.input.description,
          now,
          now,
        ]
      );

      await conn.runAsync(
        `INSERT INTO payment_records (
          id, business_id, owner_id, source_type, source_id,
          direction, payment_method, amount_paise, transaction_date,
          status, reversed_at_utc, reversal_reason, reverses_id, created_at_utc
        ) VALUES (?, ?, ?, 'EXPENSE', ?, 'OUTFLOW', ?, ?, ?, 'POSTED', NULL, NULL, NULL, ?);`,
        [
          params.paymentRecordId,
          scope.businessId,
          scope.ownerId,
          params.expenseId,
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
          ) VALUES (?, ?, ?, 'EXPENSE', ?, ?, ?, ?, ?, ?);`,
          [
            params.attachment.id,
            scope.businessId,
            scope.ownerId,
            params.expenseId,
            params.attachment.relativePath,
            params.attachment.mimeType,
            params.attachment.fileSizeBytes,
            params.attachment.sha256Hex,
            now,
          ]
        );
      }

      return this.loadDetailInConn(conn, scope, params.expenseId);
    });
  }

  async updateExpense(
    rawScope: TenantScope,
    params: {
      expenseId: string;
      input: NormalizedExpenseInput;
      attachmentUpdate: ExpenseAttachmentUpdateMode;
    }
  ): Promise<{ detail: ExpenseDetailRecord; removedRelativePaths: string[] }> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      const existing = await this.loadExpenseRowInScope(conn, scope, params.expenseId);

      // AC-EXPENSE-002: Block payroll-linked mutation before period or status branches.
      assertExpenseMutableForManualOperation({
        salaryPaymentId: existing.salary_payment_id,
        status: existing.status,
      });

      if (existing.status !== 'ACTIVE') {
        throw new DomainRuleError('Only active expense entries can be edited.');
      }

      await this.assertPeriodOpen(
        conn,
        scope,
        existing.transaction_date as BusinessDate,
        'editing'
      );
      await this.assertPeriodOpen(
        conn,
        scope,
        params.input.transactionDate,
        'moving into a closed period'
      );
      await this.assertCategoryUsable(
        conn,
        scope,
        params.input.categoryId,
        existing.category_id
      );

      await conn.runAsync(
        `UPDATE expense_transactions
         SET category_id = ?,
             transaction_date = ?,
             amount_paise = ?,
             payment_method = ?,
             vendor_name = ?,
             description = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [
          params.input.categoryId,
          params.input.transactionDate,
          params.input.amountPaise,
          params.input.paymentMethod,
          params.input.vendorName,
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
         WHERE source_type = 'EXPENSE'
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
        throw new DomainRuleError('Matching posted payment ledger record is missing for expense edit.');
      }

      const removedRelativePaths: string[] = [];
      if (params.attachmentUpdate.kind === 'REMOVE' || params.attachmentUpdate.kind === 'REPLACE') {
        const oldAtts = await conn.getAllAsync<{ id: string; relative_path: string }>(
          `SELECT id, relative_path FROM attachments
           WHERE business_id = ? AND owner_id = ? AND entity_type = 'EXPENSE' AND entity_id = ?;`,
          [scope.businessId, scope.ownerId, existing.id]
        );
        for (const old of oldAtts) {
          removedRelativePaths.push(old.relative_path);
        }
        await conn.runAsync(
          `DELETE FROM attachments
           WHERE business_id = ? AND owner_id = ? AND entity_type = 'EXPENSE' AND entity_id = ?;`,
          [scope.businessId, scope.ownerId, existing.id]
        );
      }

      if (params.attachmentUpdate.kind === 'REPLACE') {
        const nextAtt = params.attachmentUpdate.attachment;
        await conn.runAsync(
          `INSERT INTO attachments (
            id, business_id, owner_id, entity_type, entity_id,
            relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc
          ) VALUES (?, ?, ?, 'EXPENSE', ?, ?, ?, ?, ?, ?);`,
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

  async deleteExpense(
    rawScope: TenantScope,
    expenseId: string
  ): Promise<{ removedRelativePaths: string[] }> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      const existing = await this.loadExpenseRowInScope(conn, scope, expenseId);

      assertExpenseMutableForManualOperation({
        salaryPaymentId: existing.salary_payment_id,
        status: existing.status,
      });

      if (existing.status !== 'ACTIVE') {
        throw new DomainRuleError('Only active expense entries can be deleted.');
      }

      await this.assertPeriodOpen(
        conn,
        scope,
        existing.transaction_date as BusinessDate,
        'deletion'
      );

      await conn.runAsync(
        `UPDATE expense_transactions
         SET status = 'DELETED',
             deleted_at_utc = ?,
             updated_at_utc = ?
         WHERE id = ? AND business_id = ? AND owner_id = ?;`,
        [now, now, existing.id, scope.businessId, scope.ownerId]
      );

      const delPayRes = await conn.runAsync(
        `UPDATE payment_records
         SET status = 'REVERSED',
             reversed_at_utc = ?,
             reversal_reason = 'Expense entry deleted in open period'
         WHERE source_type = 'EXPENSE'
           AND source_id = ?
           AND business_id = ?
           AND owner_id = ?
           AND status = 'POSTED';`,
        [now, existing.id, scope.businessId, scope.ownerId]
      );
      if (delPayRes.changes === 0) {
        throw new DomainRuleError(
          'Matching posted payment ledger record is missing for expense delete.'
        );
      }

      const oldAtts = await conn.getAllAsync<{ relative_path: string }>(
        `SELECT relative_path FROM attachments
         WHERE business_id = ? AND owner_id = ? AND entity_type = 'EXPENSE' AND entity_id = ?;`,
        [scope.businessId, scope.ownerId, existing.id]
      );
      await conn.runAsync(
        `DELETE FROM attachments
         WHERE business_id = ? AND owner_id = ? AND entity_type = 'EXPENSE' AND entity_id = ?;`,
        [scope.businessId, scope.ownerId, existing.id]
      );

      return { removedRelativePaths: oldAtts.map((a) => a.relative_path) };
    });
  }

  async reverseExpense(
    rawScope: TenantScope,
    params: {
      expenseId: string;
      reversalReason: string;
      replacement?: {
        expenseId: string;
        paymentRecordId: string;
        input: NormalizedExpenseInput;
        attachment?: NewExpenseAttachmentPayload | null;
      };
    }
  ): Promise<ExpenseDetailRecord> {
    const scope = assertValidTenantScope(rawScope);
    const now = this.utcNow();

    return this.txManager.runInTransaction(async (conn) => {
      await this.assertEditableBusiness(conn, scope);
      const existing = await this.loadExpenseRowInScope(conn, scope, params.expenseId);

      assertExpenseMutableForManualOperation({
        salaryPaymentId: existing.salary_payment_id,
        status: existing.status,
      });

      if (existing.status !== 'ACTIVE') {
        throw new DomainRuleError('Only active expense records can be reversed.');
      }

      const originalPay = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM payment_records
         WHERE source_type = 'EXPENSE'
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
        `UPDATE expense_transactions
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
          `INSERT INTO expense_transactions (
            id, business_id, owner_id, category_id, salary_payment_id,
            transaction_date, amount_paise, payment_method, vendor_name, description,
            status, deleted_at_utc, reversed_at_utc, reversal_reason, reverses_id,
            created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'ACTIVE', NULL, NULL, NULL, ?, ?, ?);`,
          [
            rep.expenseId,
            scope.businessId,
            scope.ownerId,
            rep.input.categoryId,
            rep.input.transactionDate,
            rep.input.amountPaise,
            rep.input.paymentMethod,
            rep.input.vendorName,
            rep.input.description,
            existing.id,
            now,
            now,
          ]
        );

        await conn.runAsync(
          `INSERT INTO payment_records (
            id, business_id, owner_id, source_type, source_id,
            direction, payment_method, amount_paise, transaction_date,
            status, reversed_at_utc, reversal_reason, reverses_id, created_at_utc
          ) VALUES (?, ?, ?, 'EXPENSE', ?, 'OUTFLOW', ?, ?, ?, 'POSTED', NULL, NULL, ?, ?);`,
          [
            rep.paymentRecordId,
            scope.businessId,
            scope.ownerId,
            rep.expenseId,
            rep.input.paymentMethod,
            rep.input.amountPaise,
            rep.input.transactionDate,
            originalPay.id,
            now,
          ]
        );

        if (rep.attachment) {
          await conn.runAsync(
            `INSERT INTO attachments (
              id, business_id, owner_id, entity_type, entity_id,
              relative_path, mime_type, file_size_bytes, sha256_hex, created_at_utc
            ) VALUES (?, ?, ?, 'EXPENSE', ?, ?, ?, ?, ?, ?);`,
            [
              rep.attachment.id,
              scope.businessId,
              scope.ownerId,
              rep.expenseId,
              rep.attachment.relativePath,
              rep.attachment.mimeType,
              rep.attachment.fileSizeBytes,
              rep.attachment.sha256Hex,
              now,
            ]
          );
        }

        return this.loadDetailInConn(conn, scope, rep.expenseId);
      }

      return this.loadDetailInConn(conn, scope, existing.id);
    });
  }
}
