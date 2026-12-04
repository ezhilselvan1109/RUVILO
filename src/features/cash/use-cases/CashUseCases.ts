import type { BusinessDate } from '@core/domain/BusinessDate';
import { SessionGuard } from '@core/session/SessionGuard';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  resolveCashPeriodRange,
  validateCashAdjustmentInput,
  validateCashReversalReason,
  type CashAdjustmentDetailRecord,
  type CashAndChannelSummary,
  type CashPeriodPreset,
  type RawCashAdjustmentInput,
} from '../domain/cashPolicy';
import type {
  CashAdjustmentListFilter,
  CashAdjustmentListResult,
  CashRepository,
} from '../repositories/CashRepository';

export class CashUseCases {
  constructor(
    private readonly cashRepo: CashRepository,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  private async nextUuid(): Promise<string> {
    return generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
  }

  async listCashAdjustments(filter?: CashAdjustmentListFilter): Promise<CashAdjustmentListResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.cashRepo.listCashAdjustments(scope, filter);
  }

  async getCashAdjustmentDetail(adjustmentId: string): Promise<CashAdjustmentDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    return this.cashRepo.getCashAdjustmentDetail(scope, adjustmentId);
  }

  async recordCashAdjustment(input: RawCashAdjustmentInput): Promise<CashAdjustmentDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateCashAdjustmentInput(input);
    const [adjustmentId, paymentRecordId] = await Promise.all([this.nextUuid(), this.nextUuid()]);

    return this.cashRepo.createCashAdjustment(scope, {
      adjustmentId,
      paymentRecordId,
      input: normalized,
    });
  }

  async reverseCashAdjustment(
    adjustmentId: string,
    params: {
      reason: string;
      replacement?: RawCashAdjustmentInput;
    }
  ): Promise<CashAdjustmentDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    const reversalReason = validateCashReversalReason(params.reason);

    if (params.replacement) {
      const normalizedReplacement = validateCashAdjustmentInput(params.replacement);
      const [replacementId, replacementPaymentId] = await Promise.all([
        this.nextUuid(),
        this.nextUuid(),
      ]);
      return this.cashRepo.reverseCashAdjustment(scope, {
        adjustmentId,
        reversalReason,
        replacement: {
          adjustmentId: replacementId,
          paymentRecordId: replacementPaymentId,
          input: normalizedReplacement,
        },
      });
    }

    return this.cashRepo.reverseCashAdjustment(scope, {
      adjustmentId,
      reversalReason,
    });
  }

  async getCashAndChannelSummary(options?: {
    preset?: CashPeriodPreset;
    asOfDate?: BusinessDate;
    startDate?: BusinessDate | string | null;
    endDate?: BusinessDate | string | null;
    referenceToday?: BusinessDate;
  }): Promise<CashAndChannelSummary> {
    const scope = SessionGuard.requireTenantScope();

    if (options?.preset) {
      const resolved = resolveCashPeriodRange(
        options.preset,
        {
          startDate: options.startDate ?? undefined,
          endDate: options.endDate ?? undefined,
        },
        options.referenceToday
      );
      return this.cashRepo.getCashAndChannelSummary(scope, {
        asOfDate: resolved.asOfDate,
        startDate: resolved.startDate,
        endDate: resolved.endDate,
      });
    }

    return this.cashRepo.getCashAndChannelSummary(scope, {
      asOfDate: options?.asOfDate,
      startDate: options?.startDate ? (options.startDate as BusinessDate) : null,
      endDate: options?.endDate ? (options.endDate as BusinessDate) : null,
    });
  }
}
