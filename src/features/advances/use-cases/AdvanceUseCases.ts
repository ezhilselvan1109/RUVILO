import type { MoneyPaise } from '@core/domain/MoneyPaise';
import { SessionGuard } from '@core/session/SessionGuard';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  validateAdvanceReversalReason,
  validateCreateAdvanceInput,
  validateManualRepaymentInput,
  type RawCreateAdvanceInput,
  type RawManualRepaymentInput,
  type SalaryAdvanceDetailRecord,
} from '../domain/advancePolicy';
import type {
  AdvanceListFilter,
  AdvanceListResult,
  AdvanceRepository,
  IssueAdvanceResult,
} from '../repositories/AdvanceRepository';

export class AdvanceUseCases {
  constructor(
    private readonly advanceRepo: AdvanceRepository,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  private async nextUuid(): Promise<string> {
    return generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
  }

  async listAdvances(filter?: AdvanceListFilter): Promise<AdvanceListResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.advanceRepo.listAdvances(scope, filter);
  }

  async getAdvanceDetail(advanceId: string): Promise<SalaryAdvanceDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    return this.advanceRepo.getAdvanceDetail(scope, advanceId);
  }

  async getPhysicalCashBalancePaise(): Promise<MoneyPaise> {
    const scope = SessionGuard.requireTenantScope();
    return this.advanceRepo.getPhysicalCashBalancePaise(scope);
  }

  async issueAdvance(input: RawCreateAdvanceInput): Promise<IssueAdvanceResult> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateCreateAdvanceInput(input);
    const [advanceId, paymentRecordId] = await Promise.all([this.nextUuid(), this.nextUuid()]);

    return this.advanceRepo.createAdvance(scope, {
      advanceId,
      paymentRecordId,
      input: normalized,
    });
  }

  async recordManualRepayment(input: RawManualRepaymentInput): Promise<SalaryAdvanceDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateManualRepaymentInput(input);
    const [repaymentId, paymentRecordId] = await Promise.all([this.nextUuid(), this.nextUuid()]);

    return this.advanceRepo.recordManualRepayment(scope, {
      repaymentId,
      paymentRecordId,
      input: normalized,
    });
  }

  async cancelAdvance(advanceId: string, rawReason: string): Promise<SalaryAdvanceDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    const reason = validateAdvanceReversalReason(rawReason);

    return this.advanceRepo.cancelAdvance(scope, {
      advanceId,
      reason,
    });
  }

  async reverseManualRepayment(
    repaymentId: string,
    rawReason: string
  ): Promise<SalaryAdvanceDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    const reason = validateAdvanceReversalReason(rawReason);

    return this.advanceRepo.reverseManualRepayment(scope, {
      repaymentId,
      reason,
    });
  }
}
