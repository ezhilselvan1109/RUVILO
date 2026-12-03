import { TenantIsolationError } from '../errors/AppError';

export interface TenantScope {
  readonly ownerId: string;
  readonly businessId: string;
}

export function assertValidTenantScope(scope: TenantScope | null | undefined): TenantScope {
  if (!scope || !scope.ownerId.trim() || !scope.businessId.trim()) {
    throw new TenantIsolationError('Missing active ownerId/businessId tenant scope.');
  }
  return scope;
}
