import { TenantIsolationError } from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import {
  resolveReportDateRange,
  type ConsolidatedOwnerReportResult,
} from '../domain/reportPolicy';
import type { ConsolidatedReportRepository } from '../repositories/ConsolidatedReportRepository';
import type { ReportDateRangeInput } from './GenerateBusinessReportUseCase';

export interface ConsolidatedReportRequest {
  readonly dateRange: ReportDateRangeInput;
  readonly selectedBusinessIds?: readonly string[];
  /**
   * Optional caller-supplied owner ID. Never trusted independently; must match the
   * active `SessionGuard` owner or execution fails closed with `TenantIsolationError`.
   */
  readonly requestedOwnerId?: string;
}

/**
 * Generates an `SCR-23` Owner Consolidated Report strictly for the active authenticated
 * `SessionGuard` owner across owned `ACTIVE` and `ARCHIVED` businesses (`OD-001`),
 * preserving `OD-010` per-currency segregation without requiring an active business selection.
 */
export class GenerateConsolidatedOwnerReportUseCase {
  constructor(private readonly consolidatedRepo: ConsolidatedReportRepository) {}

  async execute(request: ConsolidatedReportRequest): Promise<ConsolidatedOwnerReportResult> {
    const activeOwnerId = SessionGuard.requireOwnerId();

    if (
      request.requestedOwnerId !== undefined &&
      request.requestedOwnerId.trim() !== activeOwnerId
    ) {
      throw new TenantIsolationError(
        'Requested owner ID does not match the active session owner.'
      );
    }

    const dateRange = resolveReportDateRange(request.dateRange);

    return this.consolidatedRepo.getConsolidatedOwnerReport(activeOwnerId, dateRange, {
      selectedBusinessIds: request.selectedBusinessIds,
    });
  }
}
