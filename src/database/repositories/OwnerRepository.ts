import { z } from 'zod';
import { ValidationError } from '@core/errors/AppError';
import { nonEmptyTrimmedSchema } from '@core/validation/commonSchemas';
import { BaseRepository } from './BaseRepository';

export interface OwnerRecord {
  readonly id: string;
  readonly displayName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly status: 'ACTIVE' | 'INACTIVE';
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface CreateOwnerInput {
  readonly id: string;
  readonly displayName: string;
  readonly phone?: string | null;
  readonly email?: string | null;
}

export interface OwnerWithBusinessCount extends OwnerRecord {
  readonly businessCount: number;
}

export interface UpdateOwnerInput {
  readonly id: string;
  readonly displayName: string;
  readonly phone?: string | null;
  readonly email?: string | null;
}

export interface OwnerRepository {
  createOwner(input: CreateOwnerInput): Promise<OwnerRecord>;
  updateOwner(input: UpdateOwnerInput): Promise<OwnerRecord>;
  findById(ownerId: string): Promise<OwnerRecord | null>;
  listActiveOwners(): Promise<OwnerRecord[]>;
  listOwnersWithBusinessCount(): Promise<OwnerWithBusinessCount[]>;
}

const createOwnerSchema = z.object({
  id: nonEmptyTrimmedSchema,
  displayName: nonEmptyTrimmedSchema.max(120),
  phone: z.string().trim().max(32).nullable().optional(),
  email: z.string().trim().email().max(160).nullable().optional(),
});

const updateOwnerSchema = createOwnerSchema;

interface OwnerDbRow {
  id: string;
  display_name: string;
  phone: string | null;
  email: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  created_at_utc: string;
  updated_at_utc: string;
}

function mapOwnerRow(row: OwnerDbRow): OwnerRecord {
  return {
    id: row.id,
    displayName: row.display_name,
    phone: row.phone,
    email: row.email,
    status: row.status,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

export class SQLiteOwnerRepository extends BaseRepository implements OwnerRepository {
  async createOwner(input: CreateOwnerInput): Promise<OwnerRecord> {
    const parsed = createOwnerSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(`Invalid owner payload: ${parsed.error.message}`);
    }
    const { id, displayName, phone = null, email = null } = parsed.data;
    const now = this.utcNow();

    await this.txManager.runInTransaction(async (conn) => {
      await conn.runAsync(
        `INSERT INTO owners (id, display_name, phone, email, pin_hash, status, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, ?, NULL, 'ACTIVE', ?, ?);`,
        [id, displayName, phone, email, now, now]
      );
    });

    const created = await this.findById(id);
    if (!created) {
      throw new ValidationError('Newly created owner record could not be loaded.');
    }
    return created;
  }

  async findById(ownerId: string): Promise<OwnerRecord | null> {
    const row = await this.db.getFirstAsync<OwnerDbRow>(
      `SELECT id, display_name, phone, email, status, created_at_utc, updated_at_utc
       FROM owners
       WHERE id = ?;`,
      [ownerId]
    );
    return row ? mapOwnerRow(row) : null;
  }

  async updateOwner(input: UpdateOwnerInput): Promise<OwnerRecord> {
    const parsed = updateOwnerSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(`Invalid owner update payload: ${parsed.error.message}`);
    }
    const { id, displayName, phone = null, email = null } = parsed.data;
    const now = this.utcNow();

    await this.txManager.runInTransaction(async (conn) => {
      const res = await conn.runAsync(
        `UPDATE owners
         SET display_name = ?, phone = ?, email = ?, updated_at_utc = ?
         WHERE id = ? AND status = 'ACTIVE';`,
        [displayName, phone, email, now, id]
      );
      if (res.changes === 0) {
        throw new ValidationError('Active owner profile not found.');
      }
    });

    const updated = await this.findById(id);
    if (!updated) {
      throw new ValidationError('Updated owner record could not be loaded.');
    }
    return updated;
  }

  async listActiveOwners(): Promise<OwnerRecord[]> {
    const rows = await this.db.getAllAsync<OwnerDbRow>(
      `SELECT id, display_name, phone, email, status, created_at_utc, updated_at_utc
       FROM owners
       WHERE status = 'ACTIVE'
       ORDER BY display_name ASC;`
    );
    return rows.map(mapOwnerRow);
  }

  async listOwnersWithBusinessCount(): Promise<OwnerWithBusinessCount[]> {
    interface Row extends OwnerDbRow {
      business_count: number;
    }
    const rows = await this.db.getAllAsync<Row>(
      `SELECT o.id, o.display_name, o.phone, o.email, o.status, o.created_at_utc, o.updated_at_utc,
              COUNT(b.id) AS business_count
       FROM owners o
       LEFT JOIN businesses b ON b.owner_id = o.id AND b.status = 'ACTIVE'
       WHERE o.status = 'ACTIVE'
       GROUP BY o.id
       ORDER BY o.display_name ASC;`
    );
    return rows.map((row) => ({
      ...mapOwnerRow(row),
      businessCount: Number(row.business_count ?? 0),
    }));
  }
}
