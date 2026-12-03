import { z } from 'zod';
import { DomainRuleError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
import type { TenantScope } from '@core/domain/TenantScope';
import { nonEmptyTrimmedSchema } from '@core/validation/commonSchemas';
import { BaseRepository } from '@database/repositories/BaseRepository';
import { PROTECTED_EXPENSE_SYSTEM_CODES } from '../domain/defaultCategories';

export type CategoryKind = 'INCOME' | 'EXPENSE';

export interface CategoryRecord {
  readonly id: string;
  readonly businessId: string;
  readonly kind: CategoryKind;
  readonly name: string;
  readonly systemCode: string | null;
  readonly isSystemDefault: boolean;
  readonly status: 'ACTIVE' | 'INACTIVE';
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface CategoryRepository {
  listByBusiness(scope: TenantScope, kind: CategoryKind, includeInactive?: boolean): Promise<CategoryRecord[]>;
  createCategory(
    scope: TenantScope,
    kind: CategoryKind,
    input: { id: string; name: string }
  ): Promise<CategoryRecord>;
  renameCategory(
    scope: TenantScope,
    kind: CategoryKind,
    categoryId: string,
    newName: string
  ): Promise<CategoryRecord>;
  setCategoryStatus(
    scope: TenantScope,
    kind: CategoryKind,
    categoryId: string,
    status: 'ACTIVE' | 'INACTIVE'
  ): Promise<void>;
}

const categoryNameSchema = z.object({
  id: nonEmptyTrimmedSchema,
  name: nonEmptyTrimmedSchema.max(80),
});

interface IncomeCategoryRow {
  id: string;
  business_id: string;
  name: string;
  is_system_default: number;
  status: 'ACTIVE' | 'INACTIVE';
  created_at_utc: string;
  updated_at_utc: string;
}

interface ExpenseCategoryRow extends IncomeCategoryRow {
  system_code: string | null;
}

export class SQLiteCategoryRepository extends BaseRepository implements CategoryRepository {
  private async assertBusinessOwnedByOwner(
    scope: TenantScope,
    requireEditable = false
  ): Promise<void> {
    const owned = await this.db.getFirstAsync<{ id: string; status: 'ACTIVE' | 'ARCHIVED' }>(
      `SELECT id, status FROM businesses WHERE id = ? AND owner_id = ?;`,
      [scope.businessId, scope.ownerId]
    );
    if (!owned) {
      throw new TenantIsolationError(
        `Business ${scope.businessId} is not owned by active owner ${scope.ownerId}.`
      );
    }
    if (requireEditable && owned.status === 'ARCHIVED') {
      throw new DomainRuleError('Archived businesses are read-only (OD-001). Categories cannot be modified.');
    }
  }

  async listByBusiness(
    scope: TenantScope,
    kind: CategoryKind,
    includeInactive = true
  ): Promise<CategoryRecord[]> {
    await this.assertBusinessOwnedByOwner(scope);
    if (kind === 'INCOME') {
      const rows = await this.db.getAllAsync<IncomeCategoryRow>(
        includeInactive
          ? `SELECT id, business_id, name, is_system_default, status, created_at_utc, updated_at_utc
             FROM income_categories WHERE business_id = ? ORDER BY name ASC;`
          : `SELECT id, business_id, name, is_system_default, status, created_at_utc, updated_at_utc
             FROM income_categories WHERE business_id = ? AND status = 'ACTIVE' ORDER BY name ASC;`,
        [scope.businessId]
      );
      return rows.map((r) => ({
        id: r.id,
        businessId: r.business_id,
        kind: 'INCOME',
        name: r.name,
        systemCode: null,
        isSystemDefault: r.is_system_default === 1,
        status: r.status,
        createdAtUtc: r.created_at_utc,
        updatedAtUtc: r.updated_at_utc,
      }));
    }

    const rows = await this.db.getAllAsync<ExpenseCategoryRow>(
      includeInactive
        ? `SELECT id, business_id, name, system_code, is_system_default, status, created_at_utc, updated_at_utc
           FROM expense_categories WHERE business_id = ? ORDER BY name ASC;`
        : `SELECT id, business_id, name, system_code, is_system_default, status, created_at_utc, updated_at_utc
           FROM expense_categories WHERE business_id = ? AND status = 'ACTIVE' ORDER BY name ASC;`,
      [scope.businessId]
    );
    return rows.map((r) => ({
      id: r.id,
      businessId: r.business_id,
      kind: 'EXPENSE',
      name: r.name,
      systemCode: r.system_code,
      isSystemDefault: r.is_system_default === 1,
      status: r.status,
      createdAtUtc: r.created_at_utc,
      updatedAtUtc: r.updated_at_utc,
    }));
  }

  async createCategory(
    scope: TenantScope,
    kind: CategoryKind,
    input: { id: string; name: string }
  ): Promise<CategoryRecord> {
    await this.assertBusinessOwnedByOwner(scope, true);
    const parsed = categoryNameSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(`Invalid category input: ${parsed.error.message}`);
    }
    const { id, name } = parsed.data;
    const now = this.utcNow();
    const table = kind === 'INCOME' ? 'income_categories' : 'expense_categories';

    await this.txManager.runInTransaction(async (conn) => {
      const existingDup = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM ${table} WHERE business_id = ? AND LOWER(TRIM(name)) = LOWER(?);`,
        [scope.businessId, name]
      );
      if (existingDup) {
        throw new ValidationError(`A category named "${name}" already exists in this business.`);
      }
      if (kind === 'INCOME') {
        await conn.runAsync(
          `INSERT INTO income_categories (id, business_id, name, is_system_default, status, created_at_utc, updated_at_utc)
           VALUES (?, ?, ?, 0, 'ACTIVE', ?, ?);`,
          [id, scope.businessId, name, now, now]
        );
      } else {
        await conn.runAsync(
          `INSERT INTO expense_categories (id, business_id, name, system_code, is_system_default, status, created_at_utc, updated_at_utc)
           VALUES (?, ?, ?, NULL, 0, 'ACTIVE', ?, ?);`,
          [id, scope.businessId, name, now, now]
        );
      }
    });

    const items = await this.listByBusiness(scope, kind, true);
    const created = items.find((item) => item.id === id);
    if (!created) {
      throw new ValidationError(`Created ${table} category could not be reloaded.`);
    }
    return created;
  }

  async renameCategory(
    scope: TenantScope,
    kind: CategoryKind,
    categoryId: string,
    newName: string
  ): Promise<CategoryRecord> {
    await this.assertBusinessOwnedByOwner(scope, true);
    const parsed = nonEmptyTrimmedSchema.max(80).safeParse(newName);
    if (!parsed.success) {
      throw new ValidationError(`Invalid category name: ${parsed.error.message}`);
    }
    const now = this.utcNow();

    await this.txManager.runInTransaction(async (conn) => {
      if (kind === 'EXPENSE') {
        const existing = await conn.getFirstAsync<{ system_code: string | null }>(
          `SELECT system_code FROM expense_categories WHERE id = ? AND business_id = ?;`,
          [categoryId, scope.businessId]
        );
        if (!existing) {
          throw new DomainRuleError('Category not found in active business.');
        }
        if (existing.system_code && PROTECTED_EXPENSE_SYSTEM_CODES.has(existing.system_code)) {
          throw new DomainRuleError('Protected system Salary Payments category cannot be renamed.');
        }
      }
      const table = kind === 'INCOME' ? 'income_categories' : 'expense_categories';
      const dup = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM ${table} WHERE business_id = ? AND id != ? AND LOWER(TRIM(name)) = LOWER(?);`,
        [scope.businessId, categoryId, parsed.data]
      );
      if (dup) {
        throw new ValidationError(`A category named "${parsed.data}" already exists in this business.`);
      }
      const res = await conn.runAsync(
        `UPDATE ${table} SET name = ?, updated_at_utc = ? WHERE id = ? AND business_id = ?;`,
        [parsed.data, now, categoryId, scope.businessId]
      );
      if (res.changes === 0) {
        throw new DomainRuleError('Category not found in active business.');
      }
    });

    const items = await this.listByBusiness(scope, kind, true);
    const updated = items.find((c) => c.id === categoryId);
    if (!updated) {
      throw new DomainRuleError('Updated category could not be reloaded.');
    }
    return updated;
  }

  async setCategoryStatus(
    scope: TenantScope,
    kind: CategoryKind,
    categoryId: string,
    status: 'ACTIVE' | 'INACTIVE'
  ): Promise<void> {
    await this.assertBusinessOwnedByOwner(scope, true);
    const now = this.utcNow();

    await this.txManager.runInTransaction(async (conn) => {
      if (kind === 'EXPENSE' && status === 'INACTIVE') {
        const existing = await conn.getFirstAsync<{ system_code: string | null }>(
          `SELECT system_code FROM expense_categories WHERE id = ? AND business_id = ?;`,
          [categoryId, scope.businessId]
        );
        if (!existing) {
          throw new DomainRuleError('Category not found in active business.');
        }
        if (existing.system_code && PROTECTED_EXPENSE_SYSTEM_CODES.has(existing.system_code)) {
          throw new DomainRuleError(
            'Protected system Salary Payments category cannot be deactivated.'
          );
        }
      }
      const table = kind === 'INCOME' ? 'income_categories' : 'expense_categories';
      const res = await conn.runAsync(
        `UPDATE ${table} SET status = ?, updated_at_utc = ? WHERE id = ? AND business_id = ?;`,
        [status, now, categoryId, scope.businessId]
      );
      if (res.changes === 0) {
        throw new DomainRuleError('Category not found in active business.');
      }
    });
  }
}
