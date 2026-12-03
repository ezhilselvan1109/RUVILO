import { assertValidTenantScope, type TenantScope } from '../domain/TenantScope';
import { TenantIsolationError } from '../errors/AppError';
import { useSessionStore } from './SessionStore';

export const SessionGuard = {
  requireOwnerId(): string {
    const ownerId = useSessionStore.getState().activeOwnerId;
    if (!ownerId || !ownerId.trim()) {
      throw new TenantIsolationError('Operation requires an active owner selection.');
    }
    return ownerId;
  },

  requireTenantScope(): TenantScope {
    const state = useSessionStore.getState();
    return assertValidTenantScope({
      ownerId: state.activeOwnerId ?? '',
      businessId: state.activeBusinessId ?? '',
    });
  },
};
