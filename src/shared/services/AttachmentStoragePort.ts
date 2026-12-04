export const MAX_ATTACHMENT_SIZE_BYTES = 15 * 1024 * 1024; // 15 MiB app-private receipt limit

export const ALLOWED_ATTACHMENT_MIME_PREFIXES = ['image/', 'application/pdf', 'text/plain'] as const;

export interface CandidateAttachmentInput {
  readonly sourceUri: string;
  readonly mimeType: string;
  readonly fileName?: string | null;
}

export interface StagedAttachmentFile {
  readonly attachmentId: string;
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Hex: string;
}

export type AttachmentIntegrityResult =
  | { readonly status: 'VERIFIED'; readonly actualSha256Hex: string }
  | { readonly status: 'MISSING' }
  | { readonly status: 'CORRUPTED'; readonly reason: string; readonly actualSha256Hex?: string };

/**
 * Structural port implemented by Feature 8's LocalAttachmentStorageService so Feature 9
 * shares app-private attachment storage without modifying Feature 8 source files.
 */
export interface AttachmentStoragePort {
  stageReceiptCopy(params: {
    businessId: string;
    attachmentId: string;
    candidate: CandidateAttachmentInput;
  }): Promise<StagedAttachmentFile>;
  verifyAttachment(attachment: {
    relativePath: string;
    fileSizeBytes: number;
    sha256Hex: string;
  }): Promise<AttachmentIntegrityResult>;
  deleteAttachmentFile(relativePath: string): Promise<void>;
  resolveAbsolutePath(relativePath: string): string;
}
