import { z } from 'zod';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import { nonEmptyTrimmedSchema } from '@core/validation/commonSchemas';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
} from '@features/business/domain/defaultCategories';
import { generateUuidV4 } from '@shared/utils/uuid';
import type { TransactionManager } from '../TransactionManager';
import type { SQLiteConnection } from '../types';
import { BaseRepository } from './BaseRepository';

export interface BusinessRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly businessType: string;
  readonly currencyCode: string;
  readonly currencyMinorUnits: number;
  readonly address: string | null;
  readonly phone: string | null;
  readonly status: 'ACTIVE' | 'ARCHIVED';
  readonly archivedAtUtc: string | null;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface CreateBusinessInput {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly businessType: string;
  readonly currencyCode?: string;
  readonly currencyMinorUnits?: number;
  readonly address?: string | null;
  readonly phone?: string | null;
}

export interface UpdateBusinessInput {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly businessType: string;
  readonly currencyCode: string;
  readonly address?: string | null;
  readonly phone?: string | null;
}

export interface BusinessHistoryInspection {
  readonly hasHistory: boolean;
  readonly totalChildRecords: number;
  readonly breakdown: Record<string, number>;
}

export interface BusinessRepository {
  createBusiness(input: CreateBusinessInput): Promise<BusinessRecord>;
  updateBusiness(input: UpdateBusinessInput): Promise<BusinessRecord>;
  findByIdForOwner(ownerId: string, businessId: string): Promise<BusinessRecord | null>;
  listActiveByOwner(ownerId: string): Promise<BusinessRecord[]>;
  listByOwner(ownerId: string, includeArchived?: boolean): Promise<BusinessRecord[]>;
  inspectBusinessHistory(ownerId: string, businessId: string): Promise<BusinessHistoryInspection>;
  archiveBusiness(ownerId: string, businessId: string): Promise<void>;
  deleteBusinessIfEmpty(ownerId: string, businessId: string): Promise<void>;
}

const createBusinessSchema = z.object({
  id: nonEmptyTrimmedSchema,
  ownerId: nonEmptyTrimmedSchema,
  name: nonEmptyTrimmedSchema.max(120),
  businessType: nonEmptyTrimmedSchema.max(60),
  currencyCode: z.string().trim().toUpperCase().length(3).default('INR'),
  currencyMinorUnits: z.number().int().min(0).max(4).default(2),
  address: z.string().trim().max(240).nullable().optional(),
  phone: z.string().trim().max(32).nullable().optional(),
});

const updateBusinessSchema = z.object({
  id: nonEmptyTrimmedSchema,
  ownerId: nonEmptyTrimmedSchema,
  name: nonEmptyTrimmedSchema.max(120),
  businessType: nonEmptyTrimmedSchema.max(60),
  currencyCode: z.string().trim().toUpperCase().length(3),
  address: z.string().trim().max(240).nullable().optional(),
  phone: z.string().trim().max(32).nullable().optional(),
});

interface BusinessDbRow {
  id: string;
  owner_id: string;
  name: string;
  business_type: string;
  currency_code: string;
  currency_minor_units: number;
  address: string | null;
  phone: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  archived_at_utc: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

function mapBusinessRow(row: BusinessDbRow): BusinessRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    businessType: row.business_type,
    currencyCode: row.currency_code,
    currencyMinorUnits: row.currency_minor_units,
    address: row.address,
    phone: row.phone,
    status: row.status,
    archivedAtUtc: row.archived_at_utc,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

const HISTORICAL_CHILD_TABLES = [
  'employees',
  'salary_templates',
  'payroll_periods',
  'income_transactions',
  'expense_transactions',
  'payment_records',
  'cash_adjustments',
  'closed_periods',
  'attachments',
] as const;

export class SQLiteBusinessRepository extends BaseRepository implements BusinessRepository {
  constructor(
    db: SQLiteConnection,
    txManager: TransactionManager,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {
    super(db, txManager);
  }

  private async nextCategoryUuid(): Promise<string> {
    if (this.randomBytes16) {
      return generateUuidV4(await this.randomBytes16());
    }
    return generateUuidV4();
  }

  async createBusiness(input: CreateBusinessInput): Promise<BusinessRecord> {
    const parsed = createBusinessSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(`Invalid business payload: ${parsed.error.message}`);
    }
    const {
      id,
      ownerId,
      name,
      businessType,
      currencyCode,
      currencyMinorUnits,
      address = null,
      phone = null,
    } = parsed.data;
    const now = this.utcNow();

    const incomeIds = await Promise.all(
      DEFAULT_INCOME_CATEGORIES.map(() => this.nextCategoryUuid())
    );
    const expenseIds = await Promise.all(
      DEFAULT_EXPENSE_CATEGORIES.map(() => this.nextCategoryUuid())
    );

    await this.txManager.runInTransaction(async (conn) => {
      await conn.runAsync(
        `INSERT INTO businesses (
          id, owner_id, name, business_type, currency_code, currency_minor_units,
          address, phone, status, archived_at_utc, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', NULL, ?, ?);`,
        [id, ownerId, name, businessType, currencyCode, currencyMinorUnits, address, phone, now, now]
      );

      for (let i = 0; i < DEFAULT_INCOME_CATEGORIES.length; i++) {
        const incCat = DEFAULT_INCOME_CATEGORIES[i];
        await conn.runAsync(
          `INSERT INTO income_categories (
            id, business_id, name, is_system_default, status, created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, 1, 'ACTIVE', ?, ?);`,
          [incomeIds[i], id, incCat.name, now, now]
        );
      }

      for (let i = 0; i < DEFAULT_EXPENSE_CATEGORIES.length; i++) {
        const expCat = DEFAULT_EXPENSE_CATEGORIES[i];
        await conn.runAsync(
          `INSERT INTO expense_categories (
            id, business_id, name, system_code, is_system_default, status, created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, ?, 1, 'ACTIVE', ?, ?);`,
          [expenseIds[i], id, expCat.name, expCat.systemCode, now, now]
        );
      }
    });

    const created = await this.findByIdForOwner(ownerId, id);
    if (!created) {
      throw new ValidationError('Newly created business could not be loaded.');
    }
    return created;
  }

  async updateBusiness(input: UpdateBusinessInput): Promise<BusinessRecord> {
    const parsed = updateBusinessSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(`Invalid business update payload: ${parsed.error.message}`);
    }
    const { id, ownerId, name, businessType, currencyCode, address = null, phone = null } = parsed.data;
    const now = this.utcNow();

    await this.txManager.runInTransaction(async (conn) => {
      const existing = await conn.getFirstAsync<BusinessDbRow>(
        `SELECT id, owner_id, name, business_type, currency_code, currency_minor_units,
                address, phone, status, archived_at_utc, created_at_utc, updated_at_utc
         FROM businesses WHERE id = ? AND owner_id = ?;`,
        [id, ownerId]
      );
      if (!existing) {
        throw new DomainRuleError('Business not found for active owner.');
      }
      if (existing.status === 'ARCHIVED') {
        throw new DomainRuleError('Archived businesses are read-only and cannot be edited.');
      }

      if (existing.currency_code !== currencyCode) {
        for (const table of HISTORICAL_CHILD_TABLES) {
          const row = await conn.getFirstAsync<{ cnt: number }>(
            `SELECT count(*) AS cnt FROM ${table} WHERE business_id = ?;`,
            [id]
          );
          if ((row?.cnt ?? 0) > 0) {
            throw new DomainRuleError(
              'Currency cannot be changed once financial or employee records exist (OD-010).'
            );
          }
        }
      }

      await conn.runAsync(
        `UPDATE businesses
         SET name = ?, business_type = ?, currency_code = ?, address = ?, phone = ?, updated_at_utc = ?
         WHERE id = ? AND owner_id = ?;`,
        [name, businessType, currencyCode, address, phone, now, id, ownerId]
      );
    });

    const updated = await this.findByIdForOwner(ownerId, id);
    if (!updated) {
      throw new ValidationError('Updated business record could not be loaded.');
    }
    return updated;
  }

  async findByIdForOwner(ownerId: string, businessId: string): Promise<BusinessRecord | null> {
    const row = await this.db.getFirstAsync<BusinessDbRow>(
      `SELECT id, owner_id, name, business_type, currency_code, currency_minor_units,
              address, phone, status, archived_at_utc, created_at_utc, updated_at_utc
       FROM businesses
       WHERE id = ? AND owner_id = ?;`,
      [businessId, ownerId]
    );
    return row ? mapBusinessRow(row) : null;
  }

  async listActiveByOwner(ownerId: string): Promise<BusinessRecord[]> {
    return this.listByOwner(ownerId, false);
  }

  async listByOwner(ownerId: string, includeArchived = false): Promise<BusinessRecord[]> {
    const sql = includeArchived
      ? `SELECT id, owner_id, name, business_type, currency_code, currency_minor_units,
                address, phone, status, archived_at_utc, created_at_utc, updated_at_utc
         FROM businesses
         WHERE owner_id = ?
         ORDER BY CASE status WHEN 'ACTIVE' THEN 0 ELSE 1 END, name ASC;`
      : `SELECT id, owner_id, name, business_type, currency_code, currency_minor_units,
                address, phone, status, archived_at_utc, created_at_utc, updated_at_utc
         FROM businesses
         WHERE owner_id = ? AND status = 'ACTIVE'
         ORDER BY name ASC;`;
    const rows = await this.db.getAllAsync<BusinessDbRow>(sql, [ownerId]);
    return rows.map(mapBusinessRow);
  }

  async inspectBusinessHistory(
    ownerId: string,
    businessId: string
  ): Promise<BusinessHistoryInspection> {
    const existing = await this.findByIdForOwner(ownerId, businessId);
    if (!existing) {
      throw new DomainRuleError('Business not found for active owner.');
    }
    const breakdown: Record<string, number> = {};
    let totalChildRecords = 0;
    for (const table of HISTORICAL_CHILD_TABLES) {
      const countRow = await this.db.getFirstAsync<{ cnt: number }>(
        `SELECT count(*) AS cnt FROM ${table} WHERE business_id = ?;`,
        [businessId]
      );
      const cnt = Number(countRow?.cnt ?? 0);
      breakdown[table] = cnt;
      totalChildRecords += cnt;
    }
    return {
      hasHistory: totalChildRecords > 0,
      totalChildRecords,
      breakdown,
    };
  }

  async archiveBusiness(ownerId: string, businessId: string): Promise<void> {
    const now = this.utcNow();
    await this.txManager.runInTransaction(async (conn) => {
      const res = await conn.runAsync(
        `UPDATE businesses
         SET status = 'ARCHIVED', archived_at_utc = ?, updated_at_utc = ?
         WHERE id = ? AND owner_id = ? AND status = 'ACTIVE';`,
        [now, now, businessId, ownerId]
      );
      if (res.changes === 0) {
        throw new DomainRuleError('Business does not exist for owner or is already archived.');
      }
    });
  }

  /**
   * Enforces OD-001: hard deletion is allowed ONLY when zero historical child records exist.
   * Default seeded categories are removed inside the same transaction once emptiness is proven.
   */
  async deleteBusinessIfEmpty(ownerId: string, businessId: string): Promise<void> {
    await this.txManager.runInTransaction(async (conn) => {
      for (const table of HISTORICAL_CHILD_TABLES) {
        const countRow = await conn.getFirstAsync<{ cnt: number }>(
          `SELECT count(*) AS cnt FROM ${table} WHERE business_id = ?;`,
          [businessId]
        );
        if ((countRow?.cnt ?? 0) > 0) {
          throw new DomainRuleError(
            `Cannot delete business with existing ${table} history (OD-001); archive it instead.`
          );
        }
      }
      await conn.runAsync(`DELETE FROM income_categories WHERE business_id = ?;`, [businessId]);
      await conn.runAsync(`DELETE FROM expense_categories WHERE business_id = ?;`, [businessId]);
      const res = await conn.runAsync(
        `DELETE FROM businesses WHERE id = ? AND owner_id = ?;`,
        [businessId, ownerId]
      );
      if (res.changes === 0) {
        throw new DomainRuleError('Business not found for active owner.');
      }
    });
  }
}
