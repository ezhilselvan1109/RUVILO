import { TenantIsolationError } from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import type {
  CategoryRecord,
  CategoryRepository,
} from '@features/business/repositories/CategoryRepository';
import type {
  AttachmentIntegrityResult,
  AttachmentStoragePort,
  CandidateAttachmentInput,
} from '@shared/services/AttachmentStoragePort';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  validateExpenseInput,
  validateExpenseReversalReason,
  type ExpenseDetailRecord,
  type RawExpenseInput,
} from '../domain/expensePolicy';
import type {
  ExpenseListFilter,
  ExpenseListResult,
  ExpenseRepository,
  NewExpenseAttachmentPayload,
} from '../repositories/ExpenseRepository';

export interface SaveExpenseOutcome {
  readonly detail: ExpenseDetailRecord;
  readonly attachmentWarning: string | null;
}

export class ExpenseUseCases {
  constructor(
    private readonly expenseRepo: ExpenseRepository,
    private readonly categoryRepo: CategoryRepository,
    private readonly attachmentStorage: AttachmentStoragePort,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  private async nextUuid(): Promise<string> {
    return generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
  }

  private async tryStageAttachment(
    businessId: string,
    candidate: CandidateAttachmentInput
  ): Promise<{ payload: NewExpenseAttachmentPayload | null; warning: string | null }> {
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
      const detail = err instanceof Error ? err.message : 'Unable to attach receipt.';
      return {
        payload: null,
        warning: `Expense saved without receipt attachment: ${detail}`,
      };
    }
  }

  async listExpenseCategories(includeInactive = false): Promise<CategoryRecord[]> {
    const scope = SessionGuard.requireTenantScope();
    return this.categoryRepo.listByBusiness(scope, 'EXPENSE', includeInactive);
  }

  async createExpenseCategory(name: string): Promise<CategoryRecord> {
    const scope = SessionGuard.requireTenantScope();
    const id = await this.nextUuid();
    return this.categoryRepo.createCategory(scope, 'EXPENSE', { id, name });
  }

  async renameExpenseCategory(categoryId: string, newName: string): Promise<CategoryRecord> {
    const scope = SessionGuard.requireTenantScope();
    return this.categoryRepo.renameCategory(scope, 'EXPENSE', categoryId, newName);
  }

  async setExpenseCategoryStatus(
    categoryId: string,
    status: 'ACTIVE' | 'INACTIVE'
  ): Promise<void> {
    const scope = SessionGuard.requireTenantScope();
    await this.categoryRepo.setCategoryStatus(scope, 'EXPENSE', categoryId, status);
  }

  async listExpenses(filter?: ExpenseListFilter): Promise<ExpenseListResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.expenseRepo.listExpenses(scope, filter);
  }

  async getExpenseDetail(expenseId: string): Promise<ExpenseDetailRecord> {
    const scope = SessionGuard.requireTenantScope();
    return this.expenseRepo.getExpenseDetail(scope, expenseId);
  }

  async recordExpense(
    input: RawExpenseInput & { attachmentCandidate?: CandidateAttachmentInput | null }
  ): Promise<SaveExpenseOutcome> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateExpenseInput(input);
    const [expenseId, paymentRecordId] = await Promise.all([this.nextUuid(), this.nextUuid()]);

    let attachmentPayload: NewExpenseAttachmentPayload | null = null;
    let attachmentWarning: string | null = null;
    if (input.attachmentCandidate) {
      const staged = await this.tryStageAttachment(scope.businessId, input.attachmentCandidate);
      attachmentPayload = staged.payload;
      attachmentWarning = staged.warning;
    }

    try {
      const detail = await this.expenseRepo.createExpense(scope, {
        expenseId,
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

  async updateExpense(
    expenseId: string,
    input: RawExpenseInput & {
      attachmentMode?: 'KEEP' | 'REMOVE' | 'REPLACE';
      attachmentCandidate?: CandidateAttachmentInput | null;
    }
  ): Promise<SaveExpenseOutcome> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validateExpenseInput(input);

    let stagedReplacement: NewExpenseAttachmentPayload | null = null;
    let attachmentWarning: string | null = null;
    let mode: 'KEEP' | 'REMOVE' | 'REPLACE' = input.attachmentMode ?? 'KEEP';

    if (mode === 'REPLACE' && input.attachmentCandidate) {
      const staged = await this.tryStageAttachment(scope.businessId, input.attachmentCandidate);
      stagedReplacement = staged.payload;
      attachmentWarning = staged.warning;
      if (!stagedReplacement) {
        // Fallback safely per FR-EXPENSE-001 without losing transaction edit.
        mode = 'KEEP';
      }
    } else if (mode === 'REPLACE' && !input.attachmentCandidate) {
      mode = 'KEEP';
    }

    try {
      const { detail, removedRelativePaths } = await this.expenseRepo.updateExpense(scope, {
        expenseId,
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

  async deleteExpense(expenseId: string): Promise<void> {
    const scope = SessionGuard.requireTenantScope();
    const { removedRelativePaths } = await this.expenseRepo.deleteExpense(scope, expenseId);
    for (const rel of removedRelativePaths) {
      await this.attachmentStorage.deleteAttachmentFile(rel);
    }
  }

  async reverseExpense(
    expenseId: string,
    rawReason: string,
    replacementInput?: RawExpenseInput & { attachmentCandidate?: CandidateAttachmentInput | null }
  ): Promise<SaveExpenseOutcome> {
    const scope = SessionGuard.requireTenantScope();
    const reversalReason = validateExpenseReversalReason(rawReason);

    let replacementPayload:
      | {
        expenseId: string;
        paymentRecordId: string;
        input: ReturnType<typeof validateExpenseInput>;
        attachment: NewExpenseAttachmentPayload | null;
      }
      | undefined;
    let attachmentWarning: string | null = null;

    if (replacementInput) {
      const normalized = validateExpenseInput(replacementInput);
      const [newExpenseId, newPayId] = await Promise.all([this.nextUuid(), this.nextUuid()]);
      let stagedAttachment: NewExpenseAttachmentPayload | null = null;
      if (replacementInput.attachmentCandidate) {
        const staged = await this.tryStageAttachment(
          scope.businessId,
          replacementInput.attachmentCandidate
        );
        stagedAttachment = staged.payload;
        attachmentWarning = staged.warning;
      }
      replacementPayload = {
        expenseId: newExpenseId,
        paymentRecordId: newPayId,
        input: normalized,
        attachment: stagedAttachment,
      };
    }

    try {
      const detail = await this.expenseRepo.reverseExpense(scope, {
        expenseId,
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

  async verifyExpenseAttachment(params: {
    expenseId: string;
    attachmentId?: string;
  }): Promise<AttachmentIntegrityResult> {
    const scope = SessionGuard.requireTenantScope();
    const record = await this.expenseRepo.getExpenseAttachmentForVerification(scope, {
      expenseId: params.expenseId,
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
