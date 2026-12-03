import { DomainRuleError } from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  BusinessHistoryInspection,
  BusinessRecord,
  BusinessRepository,
} from '@database/repositories/BusinessRepository';
import { generateUuidV4 } from '@shared/utils/uuid';

export class BusinessUseCases {
  constructor(
    private readonly businessRepo: BusinessRepository,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  async listBusinesses(includeArchived = false): Promise<BusinessRecord[]> {
    const ownerId = SessionGuard.requireOwnerId();
    return this.businessRepo.listByOwner(ownerId, includeArchived);
  }

  async getActiveBusiness(): Promise<BusinessRecord | null> {
    const ownerId = SessionGuard.requireOwnerId();
    const businessId = useSessionStore.getState().activeBusinessId;
    if (!businessId) return null;
    return this.businessRepo.findByIdForOwner(ownerId, businessId);
  }

  async getBusinessForActiveOwner(businessId: string): Promise<BusinessRecord> {
    const ownerId = SessionGuard.requireOwnerId();
    const record = await this.businessRepo.findByIdForOwner(ownerId, businessId);
    if (!record) {
      throw new DomainRuleError('Business does not belong to the active owner.');
    }
    return record;
  }

  async createBusiness(input: {
    name: string;
    businessType: string;
    currencyCode?: string;
    currencyMinorUnits?: number;
    address?: string | null;
    phone?: string | null;
    activateImmediately?: boolean;
  }): Promise<BusinessRecord> {
    const ownerId = SessionGuard.requireOwnerId();
    const id = generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);

    const created = await this.businessRepo.createBusiness({
      id,
      ownerId,
      name: input.name,
      businessType: input.businessType,
      currencyCode: (input.currencyCode ?? 'INR').trim().toUpperCase(),
      currencyMinorUnits: input.currencyMinorUnits ?? 2,
      address: input.address ?? null,
      phone: input.phone ?? null,
    });

    if (input.activateImmediately !== false) {
      useSessionStore
        .getState()
        .setActiveBusiness(created.id, created.name, created.currencyCode);
    }
    return created;
  }

  async updateBusiness(input: {
    businessId: string;
    name: string;
    businessType: string;
    currencyCode: string;
    address?: string | null;
    phone?: string | null;
  }): Promise<BusinessRecord> {
    const ownerId = SessionGuard.requireOwnerId();
    const updated = await this.businessRepo.updateBusiness({
      id: input.businessId,
      ownerId,
      name: input.name,
      businessType: input.businessType,
      currencyCode: input.currencyCode.trim().toUpperCase(),
      address: input.address ?? null,
      phone: input.phone ?? null,
    });

    if (useSessionStore.getState().activeBusinessId === updated.id) {
      useSessionStore.getState().updateActiveBusinessDisplay(updated.name, updated.currencyCode);
    }
    return updated;
  }

  async switchActiveBusiness(businessId: string): Promise<BusinessRecord> {
    const ownerId = SessionGuard.requireOwnerId();
    const target = await this.businessRepo.findByIdForOwner(ownerId, businessId);
    if (!target) {
      throw new DomainRuleError('Selected business does not belong to active owner.');
    }
    if (target.status === 'ARCHIVED') {
      throw new DomainRuleError(
        'Archived businesses are read-only and cannot be selected as an active operational workspace (OD-001).'
      );
    }

    useSessionStore.getState().setActiveBusiness(target.id, target.name, target.currencyCode);
    return target;
  }

  async inspectHistory(businessId: string): Promise<BusinessHistoryInspection> {
    const ownerId = SessionGuard.requireOwnerId();
    return this.businessRepo.inspectBusinessHistory(ownerId, businessId);
  }

  async archiveBusiness(businessId: string): Promise<void> {
    const ownerId = SessionGuard.requireOwnerId();
    await this.businessRepo.archiveBusiness(ownerId, businessId);

    const store = useSessionStore.getState();
    if (store.activeBusinessId === businessId) {
      const remaining = await this.businessRepo.listActiveByOwner(ownerId);
      if (remaining.length > 0) {
        store.setActiveBusiness(remaining[0].id, remaining[0].name, remaining[0].currencyCode);
      } else {
        store.setActiveBusiness(null, null, 'INR');
      }
    }
  }

  async deleteEmptyBusiness(businessId: string): Promise<void> {
    const ownerId = SessionGuard.requireOwnerId();
    await this.businessRepo.deleteBusinessIfEmpty(ownerId, businessId);

    const store = useSessionStore.getState();
    if (store.activeBusinessId === businessId) {
      const remaining = await this.businessRepo.listActiveByOwner(ownerId);
      if (remaining.length > 0) {
        store.setActiveBusiness(remaining[0].id, remaining[0].name, remaining[0].currencyCode);
      } else {
        store.setActiveBusiness(null, null, 'INR');
      }
    }
  }
}
