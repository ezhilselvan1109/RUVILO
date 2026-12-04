import { ValidationError } from '@core/errors/AppError';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';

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

function bytesToHexLower(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function inferExtension(candidate: CandidateAttachmentInput): string {
  const fromName = candidate.fileName?.trim() ?? candidate.sourceUri;
  const match = /\.([a-zA-Z0-9]{1,8})(?:\?.*)?$/.exec(fromName);
  if (match) {
    return `.${match[1].toLowerCase()}`;
  }
  const mime = candidate.mimeType.toLowerCase();
  if (mime.includes('png')) return '.png';
  if (mime.includes('webp')) return '.webp';
  if (mime.includes('pdf')) return '.pdf';
  if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg';
  if (mime.includes('text')) return '.txt';
  return '.bin';
}

function isSupportedMime(mimeType: string): boolean {
  const normalized = mimeType.trim().toLowerCase();
  return ALLOWED_ATTACHMENT_MIME_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function joinUri(baseUri: string, relativePath: string): string {
  const trimmedBase = baseUri.replace(/\/+$/, '');
  const trimmedRel = relativePath.replace(/^\/+/, '');
  return `${trimmedBase}/${trimmedRel}`;
}

export class LocalAttachmentStorageService implements AttachmentStoragePort {
  constructor(
    private readonly baseDocUri: string,
    private readonly fs: FileSystemPort,
    private readonly crypto: NativeCryptoProvider,
    private readonly readSourceBytes: (uri: string) => Promise<Uint8Array>
  ) {}

  resolveAbsolutePath(relativePath: string): string {
    const trimmed = relativePath.trim();
    if (
      !trimmed ||
      trimmed.includes('\0') ||
      trimmed.includes(':') ||
      /%(?:2e|2f|5c)/i.test(trimmed)
    ) {
      throw new ValidationError('Invalid attachment relative path.');
    }
    const segments = trimmed.replace(/\\/g, '/').split('/').filter(Boolean);
    if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) {
      throw new ValidationError('Invalid attachment relative path.');
    }
    return joinUri(this.baseDocUri, segments.join('/'));
  }

  async stageReceiptCopy(params: {
    businessId: string;
    attachmentId: string;
    candidate: CandidateAttachmentInput;
  }): Promise<StagedAttachmentFile> {
    const mimeType = params.candidate.mimeType.trim() || 'application/octet-stream';
    if (!isSupportedMime(mimeType)) {
      throw new ValidationError(
        `Unsupported receipt file type (${mimeType}). Attach an image or PDF receipt.`
      );
    }

    const bytes = await this.readSourceBytes(params.candidate.sourceUri);
    if (bytes.byteLength === 0) {
      throw new ValidationError('Selected receipt file is empty.');
    }
    if (bytes.byteLength > MAX_ATTACHMENT_SIZE_BYTES) {
      throw new ValidationError('Receipt file exceeds the 15 MB limit.');
    }

    const hashBytes = await this.crypto.sha256(bytes);
    const sha256Hex = bytesToHexLower(hashBytes);
    const ext = inferExtension(params.candidate);
    const relativeDir = `attachments/${params.businessId}`;
    const relativePath = `${relativeDir}/${params.attachmentId}${ext}`;
    const targetDirUri = this.resolveAbsolutePath(relativeDir);
    const targetFileUri = this.resolveAbsolutePath(relativePath);

    await this.fs.ensureDirectory(targetDirUri);
    try {
      // Copy directly when source is a file path and write helper handles non-file URIs safely.
      if (this.writeBytes) {
        await this.writeBytes(targetFileUri, bytes);
      } else {
        await this.fs.copyFile(params.candidate.sourceUri, targetFileUri);
      }

      const persistedBytes = await this.readSourceBytes(targetFileUri);
      const persistedSha = bytesToHexLower(await this.crypto.sha256(persistedBytes));
      if (persistedBytes.byteLength !== bytes.byteLength || persistedSha !== sha256Hex) {
        throw new ValidationError('Staged receipt file failed post-write SHA-256 verification.');
      }
    } catch (err) {
      await this.fs.deleteFileIfExists(targetFileUri).catch(() => undefined);
      throw err;
    }

    return {
      attachmentId: params.attachmentId,
      relativePath,
      absolutePath: targetFileUri,
      mimeType,
      fileSizeBytes: bytes.byteLength,
      sha256Hex,
    };
  }

  async verifyAttachment(attachment: {
    relativePath: string;
    fileSizeBytes: number;
    sha256Hex: string;
  }): Promise<AttachmentIntegrityResult> {
    try {
      const targetUri = this.resolveAbsolutePath(attachment.relativePath);
      const exists = await this.fs.exists(targetUri);
      if (!exists) {
        return { status: 'MISSING' };
      }

      const bytes = await this.readSourceBytes(targetUri);
      const actualSha256Hex = bytesToHexLower(await this.crypto.sha256(bytes));
      if (bytes.byteLength !== attachment.fileSizeBytes || actualSha256Hex !== attachment.sha256Hex) {
        return {
          status: 'CORRUPTED',
          reason: 'Stored receipt checksum or file size does not match database metadata.',
          actualSha256Hex,
        };
      }
      return { status: 'VERIFIED', actualSha256Hex };
    } catch (err) {
      return {
        status: 'CORRUPTED',
        reason: err instanceof Error ? err.message : 'Unable to read stored receipt file.',
      };
    }
  }

  async deleteAttachmentFile(relativePath: string): Promise<void> {
    try {
      await this.fs.deleteFileIfExists(this.resolveAbsolutePath(relativePath));
    } catch {
      // Never block DB operations on stale/missing local attachment cleanup.
    }
  }

  /** Optional byte writer injected when copying content:// SAF URIs on Android. */
  private writeBytes?: (targetUri: string, bytes: Uint8Array) => Promise<void>;

  withByteWriter(writer: (targetUri: string, bytes: Uint8Array) => Promise<void>): this {
    this.writeBytes = writer;
    return this;
  }
}

