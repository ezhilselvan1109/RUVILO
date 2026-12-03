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

export interface OwnerRepository {
  createOwner(input: CreateOwnerInput): Promise<OwnerRecord>;
  findById(ownerId: string): Promise<OwnerRecord | null>;
  listActiveOwners(): Promise<OwnerRecord[]>;
}

const createOwnerSchema = z.object({
  id: nonEmptyTrimmedSchema,
  displayName: nonEmptyTrimmedSchema.max(120),
  phone: z.string().trim().max(32).nullable().optional(),
  email: z.string().trim().email().max(160).nullable().optional(),
});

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

  async listActiveOwners(): Promise<OwnerRecord[]> {
    const rows = await this.db.getAllAsync<OwnerDbRow>(
      `SELECT id, display_name, phone, email, status, created_at_utc, updated_at_utc
       FROM owners
       WHERE status = 'ACTIVE'
       ORDER BY display_name ASC;`
    );
    return rows.map(mapOwnerRow);
  }
}
