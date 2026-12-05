import type { BusinessDate } from '@core/domain/BusinessDate';
import type { TenantScope } from '@core/domain/TenantScope';
import { TenantIsolationError } from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import type {
  DashboardSnapshotQueryResult,
  DashboardSummaryQueryRepository,
  GetDashboardSnapshotOptions,
} from '../repositories/DashboardSummaryQueryRepository';

export type { DashboardSnapshotQueryResult, GetDashboardSnapshotOptions };

export interface GetDashboardSnapshotUseCaseOptions extends GetDashboardSnapshotOptions {
  /**
   * Optional caller-supplied tenant scope. Never trusted as the authority on its own:
   * must match the active `SessionGuard` scope or execution fails closed with `TenantIsolationError`.
   */
  readonly requestedScope?: Partial<TenantScope>;
}

/**
 * Retrieves the offline-first `W4-F2` Dashboard snapshot (`SCR-07`) strictly for the
 * active authenticated `SessionGuard` `(ownerId, businessId)` workspace.
 * Delegates all aggregation to `DashboardSummaryQueryRepository` (and `dashboardPolicy`).
 */
export class GetDashboardSnapshotUseCase {
  constructor(private readonly dashboardSummaryRepo: DashboardSummaryQueryRepository) {}

  async execute(
    options?: GetDashboardSnapshotUseCaseOptions
  ): Promise<DashboardSnapshotQueryResult> {
    const activeScope = SessionGuard.requireTenantScope();

    if (options?.requestedScope) {
      const { ownerId, businessId } = options.requestedScope;
      if (ownerId !== undefined && ownerId !== activeScope.ownerId) {
        throw new TenantIsolationError(
          'Requested owner scope does not match the active session owner.'
        );
      }
      if (businessId !== undefined && businessId !== activeScope.businessId) {
        throw new TenantIsolationError(
          'Requested business scope does not match the active session business.'
        );
      }
    }

    const queryOptions: GetDashboardSnapshotOptions | undefined =
      options?.referenceToday !== undefined || options?.recentLimit !== undefined
        ? {
            referenceToday: options.referenceToday as BusinessDate | undefined,
            recentLimit: options.recentLimit,
          }
        : undefined;

    return this.dashboardSummaryRepo.getDashboardSnapshot(activeScope, queryOptions);
  }
}
