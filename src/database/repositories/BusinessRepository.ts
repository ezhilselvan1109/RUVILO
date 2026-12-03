import { z } from 'zod';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import { nonEmptyTrimmedSchema } from '@core/validation/commonSchemas';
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

export interface BusinessRepository {
  createBusiness(input: CreateBusinessInput): Promise<BusinessRecord>;
  findByIdForOwner(ownerId: string, businessId: string): Promise<BusinessRecord | null>;
  listActiveByOwner(ownerId: string): Promise<BusinessRecord[]>;
  archiveBusiness(ownerId: string, businessId: string): Promise<void>;
  deleteBusinessIfEmpty(ownerId: string, businessId: string): Promise<void>;
}

const createBusinessSchema = z.object({
  id: nonEmptyTrimmedSchema,
  ownerId: nonEmptyTrimmedSchema,
  name: nonEmptyTrimmedSchema.max(120),
  businessType: nonEmptyTrimmedSchema.max(60),
  currencyCode: z.string().trim().length(3).default('INR'),
  currencyMinorUnits: z.number().int().min(0).max(4).default(2),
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
  'payroll_periods',
  'income_transactions',
  'expense_transactions',
  'payment_records',
  'cash_adjustments',
  'closed_periods',
  'attachments',
] as const;

export class SQLiteBusinessRepository extends BaseRepository implements BusinessRepository {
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

    await this.txManager.runInTransaction(async (conn) => {
      await conn.runAsync(
        `INSERT INTO businesses (
          id, owner_id, name, business_type, currency_code, currency_minor_units,
          address, phone, status, archived_at_utc, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', NULL, ?, ?);`,
        [id, ownerId, name, businessType, currencyCode, currencyMinorUnits, address, phone, now, now]
      );
    });

    const created = await this.findByIdForOwner(ownerId, id);
    if (!created) {
      throw new ValidationError('Newly created business could not be loaded.');
    }
    return created;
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
    const rows = await this.db.getAllAsync<BusinessDbRow>(
      `SELECT id, owner_id, name, business_type, currency_code, currency_minor_units,
              address, phone, status, archived_at_utc, created_at_utc, updated_at_utc
       FROM businesses
       WHERE owner_id = ? AND status = 'ACTIVE'
       ORDER BY name ASC;`,
      [ownerId]
    );
    return rows.map(mapBusinessRow);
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
