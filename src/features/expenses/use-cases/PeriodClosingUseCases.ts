import { parsePeriodMonth, type PeriodMonth } from '@core/domain/BusinessDate';
import { SessionGuard } from '@core/session/SessionGuard';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  validatePeriodCloseNotes,
  validatePeriodUnlockReason,
  type ClosedPeriodWithLogs,
} from '../domain/expensePolicy';
import type {
  ClosedPeriodRepository,
  ClosedPeriodsListResult,
} from '../repositories/ClosedPeriodRepository';

export class PeriodClosingUseCases {
  constructor(
    private readonly closedPeriodRepo: ClosedPeriodRepository,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  private async nextUuid(): Promise<string> {
    return generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
  }

  async listPeriodsWithAuditLogs(): Promise<ClosedPeriodsListResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.closedPeriodRepo.listPeriodsWithAuditLogs(scope);
  }

  async listClosedMonths(): Promise<PeriodMonth[]> {
    const scope = SessionGuard.requireTenantScope();
    return this.closedPeriodRepo.listClosedMonths(scope);
  }

  async closeMonth(rawPeriodMonth: string, rawNotes?: string | null): Promise<ClosedPeriodWithLogs> {
    const scope = SessionGuard.requireTenantScope();
    const periodMonth = parsePeriodMonth(rawPeriodMonth.trim());
    const notes = validatePeriodCloseNotes(rawNotes);
    const [periodId, unlockLogId] = await Promise.all([this.nextUuid(), this.nextUuid()]);

    return this.closedPeriodRepo.closeMonth(scope, {
      periodId,
      unlockLogId,
      periodMonth,
      notes,
    });
  }

  async reopenMonth(rawPeriodMonth: string, rawReason: string): Promise<ClosedPeriodWithLogs> {
    const scope = SessionGuard.requireTenantScope();
    const periodMonth = parsePeriodMonth(rawPeriodMonth.trim());
    const reason = validatePeriodUnlockReason(rawReason);
    const unlockLogId = await this.nextUuid();

    return this.closedPeriodRepo.reopenMonth(scope, {
      unlockLogId,
      periodMonth,
      reason,
    });
  }
}
