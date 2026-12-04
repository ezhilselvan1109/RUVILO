import type { BusinessDate } from '@core/domain/BusinessDate';
import { TenantIsolationError } from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import type {
  CategoryRecord,
  CategoryRepository,
} from '@features/business/repositories/CategoryRepository';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  validateIncomeInput,
  validateReversalReason,
  type FinRecMetricsSummary,
  type IncomeDetailRecord,
  type RawIncomeInput,
} from '../domain/incomePolicy';
import type {
  IncomeListFilter,
  IncomeListResult,
  IncomeRepository,
  NewIncomeAttachmentPayload,
} from '../repositories/IncomeRepository';
import type {
  AttachmentIntegrityResult,
  AttachmentStoragePort,
  CandidateAttachmentInput,
} from '../services/AttachmentStorageService';

export interface SaveIncomeOutcome {
  readonly detail: IncomeDetailRecord;
  readonly attachmentWarning: string | null;
}

export class IncomeUseCases {
  constructor(
    private readonly incomeRepo: IncomeRepository,
    private readonly categoryRepo: CategoryRepository,
    private readonly attachmentStorage: AttachmentStoragePort,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) { }

  private async nextUuid(): Promise<string> {
    return generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
  }

  private async tryStageAttachment(
    businessId: string,
    candidate: CandidateAttachmentInput
  ): Promise<{ payload: NewIncomeAttachmentPayload | null; warning: string | null }> {
    try {
      const attachmentId = await this.nextUuid();
      const staged = await this.attachmentStorage.stageReceiptCopy({
        businessId,
        attachmentId,
        candidate,
      });
      return {
        payload: {
          id: staged.attachmentId,
          relativePath: staged.relativePath,
          mimeType: staged.mimeType,
          fileSizeBytes: staged.fileSizeBytes,
          sha256Hex: staged.sha256Hex,
        },
        warning: null,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unable to attach file.';
      return {
        payload: null,
        warning: `Transaction saved without receipt attachment: ${detail}`,
      };
    }
  }

  async listIncomeCategories(includeInactive = false): Promise<CategoryRecord[]> {
    const scope = SessionGuard.requireTenantScope();
    return this.categoryRepo.listByBusiness(scope, 'INCOME', includeInactive);
  }

  async createIncomeCategory(name: string): Promise<CategoryRecord> {
    const scope = SessionGuard.requireTenantScope();
    const id = await this.nextUuid();
    return this.categoryRepo.createCategory(scope, 'INCOME', { id, name });
  }

  async listIncome(filter?: IncomeListFilter): Promise<IncomeListResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.incomeRepo.listIncome(scope, filter);
  }

  async getIncomeDetail(incomeId: string): Promise<IncomeDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    return this.incomeRepo.getIncomeDetail(scope, incomeId);
  }

  async getFinRecSummary(range?: {
    asOfDate?: BusinessDate;
    startDate?: BusinessDate;
    endDate?: BusinessDate;
  }): Promise<FinRecMetricsSummary> {
    const scope = SessionGuard.requireTenantScope();
    return this.incomeRepo.getFinRecMetrics(scope, range);
  }

  async recordIncome(
    input: RawIncomeInput & { attachmentCandidate?: CandidateAttachmentInput | null }
  ): Promise<SaveIncomeOutcome> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateIncomeInput(input);
    const [incomeId, paymentRecordId] = await Promise.all([this.nextUuid(), this.nextUuid()]);

    let attachmentPayload: NewIncomeAttachmentPayload | null = null;
    let attachmentWarning: string | null = null;
    if (input.attachmentCandidate) {
      const staged = await this.tryStageAttachment(scope.businessId, input.attachmentCandidate);
      attachmentPayload = staged.payload;
      attachmentWarning = staged.warning;
    }

    try {
      const detail = await this.incomeRepo.createIncome(scope, {
        incomeId,
        paymentRecordId,
        input: normalized,
        attachment: attachmentPayload,
      });
      return { detail, attachmentWarning };
    } catch (err) {
      if (attachmentPayload) {
        await this.attachmentStorage.deleteAttachmentFile(attachmentPayload.relativePath);
      }
      throw err;
    }
  }

  async updateIncome(
    incomeId: string,
    input: RawIncomeInput & {
      attachmentMode?: 'KEEP' | 'REMOVE' | 'REPLACE';
      attachmentCandidate?: CandidateAttachmentInput | null;
    }
  ): Promise<SaveIncomeOutcome> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateIncomeInput(input);

    let stagedReplacement: NewIncomeAttachmentPayload | null = null;
    let attachmentWarning: string | null = null;
    let mode: 'KEEP' | 'REMOVE' | 'REPLACE' = input.attachmentMode ?? 'KEEP';

    if (mode === 'REPLACE' && input.attachmentCandidate) {
      const staged = await this.tryStageAttachment(scope.businessId, input.attachmentCandidate);
      stagedReplacement = staged.payload;
      attachmentWarning = staged.warning;
      if (!stagedReplacement) {
        // Fallback safely per FR-INCOME-001 without losing transaction edit.
        mode = 'KEEP';
      }
    } else if (mode === 'REPLACE' && !input.attachmentCandidate) {
      mode = 'KEEP';
    }

    try {
      const { detail, removedRelativePaths } = await this.incomeRepo.updateIncome(scope, {
        incomeId,
        input: normalized,
        attachmentUpdate:
          mode === 'REPLACE' && stagedReplacement
            ? { kind: 'REPLACE', attachment: stagedReplacement }
            : mode === 'REMOVE'
              ? { kind: 'REMOVE' }
              : { kind: 'KEEP' },
      });

      for (const oldPath of removedRelativePaths) {
        await this.attachmentStorage.deleteAttachmentFile(oldPath);
      }
      return { detail, attachmentWarning };
    } catch (err) {
      if (stagedReplacement) {
        await this.attachmentStorage.deleteAttachmentFile(stagedReplacement.relativePath);
      }
      throw err;
    }
  }

  async deleteIncome(incomeId: string): Promise<void> {
    const scope = SessionGuard.requireTenantScope();
    const { removedRelativePaths } = await this.incomeRepo.deleteIncome(scope, incomeId);
    for (const rel of removedRelativePaths) {
      await this.attachmentStorage.deleteAttachmentFile(rel);
    }
  }

  async reverseIncome(
    incomeId: string,
    rawReason: string,
    replacementInput?: RawIncomeInput & { attachmentCandidate?: CandidateAttachmentInput | null }
  ): Promise<SaveIncomeOutcome> {
    const scope = SessionGuard.requireTenantScope();
    const reversalReason = validateReversalReason(rawReason);

    let replacementPayload:
      | {
        incomeId: string;
        paymentRecordId: string;
        input: ReturnType<typeof validateIncomeInput>;
        attachment: NewIncomeAttachmentPayload | null;
      }
      | undefined;
    let attachmentWarning: string | null = null;

    if (replacementInput) {
      const normalized = validateIncomeInput(replacementInput);
      const [newIncomeId, newPayId] = await Promise.all([this.nextUuid(), this.nextUuid()]);
      let stagedAttachment: NewIncomeAttachmentPayload | null = null;
      if (replacementInput.attachmentCandidate) {
        const staged = await this.tryStageAttachment(
          scope.businessId,
          replacementInput.attachmentCandidate
        );
        stagedAttachment = staged.payload;
        attachmentWarning = staged.warning;
      }
      replacementPayload = {
        incomeId: newIncomeId,
        paymentRecordId: newPayId,
        input: normalized,
        attachment: stagedAttachment,
      };
    }

    try {
      const detail = await this.incomeRepo.reverseIncome(scope, {
        incomeId,
        reversalReason,
        replacement: replacementPayload,
      });
      return { detail, attachmentWarning };
    } catch (err) {
      if (replacementPayload?.attachment) {
        await this.attachmentStorage.deleteAttachmentFile(replacementPayload.attachment.relativePath);
      }
      throw err;
    }
  }

  async verifyIncomeAttachment(params: {
    incomeId: string;
    attachmentId?: string;
  }): Promise<AttachmentIntegrityResult> {
    const scope = SessionGuard.requireTenantScope();
    const record = await this.incomeRepo.getIncomeAttachmentForVerification(scope, {
      incomeId: params.incomeId,
      attachmentId: params.attachmentId,
    });
    const normalizedPath = record.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedPath.startsWith(`attachments/${scope.businessId}/`)) {
      throw new TenantIsolationError(
        'Receipt attachment storage path does not belong to the active business workspace.'
      );
    }
    return this.attachmentStorage.verifyAttachment({
      relativePath: record.relativePath,
      fileSizeBytes: record.fileSizeBytes,
      sha256Hex: record.sha256Hex,
    });
  }

  resolveAttachmentUri(relativePath: string): string {
    const scope = SessionGuard.requireTenantScope();
    const normalizedPath = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedPath.startsWith(`attachments/${scope.businessId}/`)) {
      throw new TenantIsolationError(
        'Receipt attachment URI does not belong to the active business workspace.'
      );
    }
    return this.attachmentStorage.resolveAbsolutePath(relativePath);
  }
}

