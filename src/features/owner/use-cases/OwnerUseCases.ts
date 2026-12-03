import { DomainRuleError } from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import { useSessionStore } from '@core/session/SessionStore';
import type { BusinessRepository } from '@database/repositories/BusinessRepository';
import type {
  OwnerRecord,
  OwnerRepository,
  OwnerWithBusinessCount,
} from '@database/repositories/OwnerRepository';
import { generateUuidV4 } from '@shared/utils/uuid';

export interface OwnerLockChallengePort {
  isAppLockActive(): Promise<boolean>;
}

export class OwnerUseCases {
  constructor(
    private readonly ownerRepo: OwnerRepository,
    private readonly businessRepo: BusinessRepository,
    private readonly lockChallengePort?: OwnerLockChallengePort,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  async listOwnersWithCounts(): Promise<OwnerWithBusinessCount[]> {
    return this.ownerRepo.listOwnersWithBusinessCount();
  }

  async getActiveOwner(): Promise<OwnerRecord | null> {
    const ownerId = SessionGuard.requireOwnerId();
    return this.ownerRepo.findById(ownerId);
  }

  async createOwner(input: {
    displayName: string;
    phone?: string | null;
    email?: string | null;
    activateImmediately?: boolean;
  }): Promise<OwnerRecord> {
    const id = generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
    const created = await this.ownerRepo.createOwner({
      id,
      displayName: input.displayName,
      phone: input.phone ?? null,
      email: input.email ?? null,
    });

    if (input.activateImmediately !== false) {
      // Strictly clears prior owner's active business via setActiveOwner (`FR-OWNER-003`/`004`)
      useSessionStore.getState().setActiveOwner(created.id, created.displayName);
    }
    return created;
  }

  async updateActiveOwner(input: {
    displayName: string;
    phone?: string | null;
    email?: string | null;
  }): Promise<OwnerRecord> {
    const activeOwnerId = SessionGuard.requireOwnerId();
    const updated = await this.ownerRepo.updateOwner({
      id: activeOwnerId,
      displayName: input.displayName,
      phone: input.phone ?? null,
      email: input.email ?? null,
    });
    useSessionStore.getState().updateActiveOwnerName(updated.displayName);
    return updated;
  }

  /**
   * Switches active local owner (`FR-OWNER-003`, `FR-OWNER-004`).
   * Clears previous owner's active business first and selects the target owner's
   * first ACTIVE business (or null if none exist).
   */
  async switchActiveOwner(
    targetOwnerId: string,
    options: { pinVerified?: boolean } = {}
  ): Promise<
    | { status: 'PIN_REQUIRED'; targetOwner: OwnerRecord }
    | { status: 'SWITCHED'; targetOwner: OwnerRecord; activeBusinessName: string | null }
  > {
    const targetOwner = await this.ownerRepo.findById(targetOwnerId);
    if (!targetOwner || targetOwner.status !== 'ACTIVE') {
      throw new DomainRuleError('Selected owner profile does not exist.');
    }

    const currentOwnerId = useSessionStore.getState().activeOwnerId;
    if (
      currentOwnerId !== targetOwner.id &&
      !options.pinVerified &&
      this.lockChallengePort &&
      (await this.lockChallengePort.isAppLockActive())
    ) {
      return { status: 'PIN_REQUIRED', targetOwner };
    }

    const store = useSessionStore.getState();
    store.setActiveOwner(targetOwner.id, targetOwner.displayName);

    const ownerBusinesses = await this.businessRepo.listActiveByOwner(targetOwner.id);
    if (ownerBusinesses.length > 0) {
      const first = ownerBusinesses[0];
      store.setActiveBusiness(first.id, first.name, first.currencyCode);
      return { status: 'SWITCHED', targetOwner, activeBusinessName: first.name };
    }

    return { status: 'SWITCHED', targetOwner, activeBusinessName: null };
  }
}
