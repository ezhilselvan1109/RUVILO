import type { BusinessRepository } from '@database/repositories/BusinessRepository';
import type { OwnerRepository } from '@database/repositories/OwnerRepository';
import { generateUuidV4 } from '@shared/utils/uuid';

export interface WorkspaceSummary {
  readonly ownerCount: number;
  readonly businessCount: number;
  readonly activeOwnerName: string | null;
  readonly activeBusinessName: string | null;
  readonly activeBusinessCurrency: string;
}

export class GetWorkspaceSummaryUseCase {
  constructor(
    private readonly ownerRepo: OwnerRepository,
    private readonly businessRepo: BusinessRepository,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  async execute(): Promise<WorkspaceSummary> {
    const owners = await this.ownerRepo.listActiveOwners();
    if (owners.length === 0) {
      return {
        ownerCount: 0,
        businessCount: 0,
        activeOwnerName: null,
        activeBusinessName: null,
        activeBusinessCurrency: 'INR',
      };
    }
    const primaryOwner = owners[0];
    const businesses = await this.businessRepo.listActiveByOwner(primaryOwner.id);
    const primaryBiz = businesses[0] ?? null;
    return {
      ownerCount: owners.length,
      businessCount: businesses.length,
      activeOwnerName: primaryOwner.displayName,
      activeBusinessName: primaryBiz?.name ?? null,
      activeBusinessCurrency: primaryBiz?.currencyCode ?? 'INR',
    };
  }

  async ensureDefaultWorkspace(): Promise<WorkspaceSummary> {
    const nextUuid = async () => generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
    const owners = await this.ownerRepo.listActiveOwners();
    const owner =
      owners[0] ??
      (await this.ownerRepo.createOwner({
        id: await nextUuid(),
        displayName: 'Primary Owner',
      }));

    const businesses = await this.businessRepo.listActiveByOwner(owner.id);
    if (businesses.length === 0) {
      await this.businessRepo.createBusiness({
        id: await nextUuid(),
        ownerId: owner.id,
        name: 'Primary Business',
        businessType: 'Retail',
        currencyCode: 'INR',
      });
    }
    return this.execute();
  }
}
