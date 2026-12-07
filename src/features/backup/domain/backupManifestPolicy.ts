import { z } from 'zod';
import { ValidationError } from '@core/errors/AppError';

export const BACKUP_MANIFEST_FILENAME = 'manifest.json' as const;
export const BACKUP_SNAPSHOT_FILENAME = 'ruvilo_snapshot.db' as const;
export const BACKUP_MANIFEST_FORMAT_VERSION = 1 as const;
export const RECOVERY_PASSPHRASE_MIN_LENGTH = 8;

export interface BackupRecordCounts {
  readonly owners: number;
  readonly businesses: number;
  readonly employees: number;
  readonly attendance: number;
  readonly payrollPeriods: number;
  readonly incomeTransactions: number;
  readonly expenseTransactions: number;
  readonly salaryAdvances: number;
  readonly cashAdjustments: number;
  readonly attachments: number;
}

export interface BackupAttachmentManifestEntry {
  readonly id: string;
  readonly businessId: string;
  readonly ownerId: string;
  readonly relativePath: string;
  readonly zipEntryPath: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Hex: string;
}

export interface BackupManifest {
  readonly formatVersion: typeof BACKUP_MANIFEST_FORMAT_VERSION;
  readonly appVersion: string;
  readonly schemaVersion: number;
  readonly encryptionSchemeVersion: 2;
  readonly createdAtUtc: string;
  readonly lastLocalMutationUtc: string | null;
  readonly snapshotDbFileName: typeof BACKUP_SNAPSHOT_FILENAME;
  readonly snapshotDbSha256Hex: string;
  readonly snapshotDbSizeBytes: number;
  readonly snapshotDbKeyHex: string | null;
  readonly recordCounts: BackupRecordCounts;
  readonly attachments: readonly BackupAttachmentManifestEntry[];
}

const nonNegativeInt = z.number().int().min(0);
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/i, 'Invalid SHA-256 digest');

export const backupAttachmentManifestSchema = z.object({
  id: z.string().min(1),
  businessId: z.string().min(1),
  ownerId: z.string().min(1),
  relativePath: z.string().min(1),
  zipEntryPath: z.string().min(1),
  mimeType: z.string().min(1),
  fileSizeBytes: nonNegativeInt,
  sha256Hex: sha256Schema,
});

export const backupManifestSchema = z.object({
  formatVersion: z.literal(BACKUP_MANIFEST_FORMAT_VERSION),
  appVersion: z.string().min(1),
  schemaVersion: z.number().int().positive(),
  encryptionSchemeVersion: z.literal(2),
  createdAtUtc: z.string().min(1),
  lastLocalMutationUtc: z.string().nullable(),
  snapshotDbFileName: z.literal(BACKUP_SNAPSHOT_FILENAME),
  snapshotDbSha256Hex: sha256Schema,
  snapshotDbSizeBytes: nonNegativeInt,
  snapshotDbKeyHex: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .nullable(),
  recordCounts: z.object({
    owners: nonNegativeInt,
    businesses: nonNegativeInt,
    employees: nonNegativeInt,
    attendance: nonNegativeInt,
    payrollPeriods: nonNegativeInt,
    incomeTransactions: nonNegativeInt,
    expenseTransactions: nonNegativeInt,
    salaryAdvances: nonNegativeInt,
    cashAdjustments: nonNegativeInt,
    attachments: nonNegativeInt,
  }),
  attachments: z.array(backupAttachmentManifestSchema),
});

export function assertSafeArchiveEntryPath(entryPath: string): string {
  const normalized = entryPath.replace(/\\/g, '/').trim();
  if (
    !normalized ||
    normalized.startsWith('/') ||
    normalized.includes(':') ||
    normalized.includes('\0') ||
    /%(?:2e|2f|5c)/i.test(normalized)
  ) {
    throw new ValidationError(`Unsafe archive entry path rejected: ${entryPath}`);
  }
  const segments = normalized.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    throw new ValidationError(`Archive path traversal rejected: ${entryPath}`);
  }
  return segments.join('/');
}

export function formatBackupArchiveFileName(createdAtUtc: string): string {
  const safeStamp = createdAtUtc
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[^0-9TZ]/g, '')
    .slice(0, 16);
  const stamp = safeStamp.length >= 8 ? safeStamp : 'snapshot';
  return `ruvilo-backup-${stamp}.rvbak`;
}

export function buildAttachmentZipEntryPath(relativePath: string): string {
  const safeRel = assertSafeArchiveEntryPath(relativePath);
  if (safeRel.startsWith('attachments/')) {
    return safeRel;
  }
  return `attachments/${safeRel}`;
}

export function validateBackupManifest(rawObj: unknown): BackupManifest {
  const parsed = backupManifestSchema.safeParse(rawObj);
  if (!parsed.success) {
    throw new ValidationError(`Backup manifest validation failed: ${parsed.error.message}`);
  }
  for (const att of parsed.data.attachments) {
    assertSafeArchiveEntryPath(att.relativePath);
    assertSafeArchiveEntryPath(att.zipEntryPath);
  }
  return parsed.data;
}

export function validateRecoveryPassphrase(passphrase: string): string {
  const trimmed = passphrase.trim();
  if (trimmed.length < RECOVERY_PASSPHRASE_MIN_LENGTH) {
    throw new ValidationError(
      `Recovery passphrase must be at least ${RECOVERY_PASSPHRASE_MIN_LENGTH} characters.`
    );
  }
  const hasLetter = /[A-Za-z]/.test(trimmed);
  const hasDigitOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?~`]/.test(trimmed);
  if (!hasLetter || !hasDigitOrSymbol) {
    throw new ValidationError(
      'Recovery passphrase must include letters and at least one number or symbol.'
    );
  }
  return trimmed;
}

export function formatPortableRecoveryKeyGroups(rawKeyHex: string): string {
  const clean = rawKeyHex.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (clean.length !== 64) {
    throw new ValidationError('Portable recovery key must represent 256 bits (64 hex chars).');
  }
  return clean.match(/.{1,8}/g)?.join('-') ?? clean;
}

export function normalizeRecoveryKeySecret(input: string): string {
  const compact = input.trim().replace(/[-\s]/g, '').toLowerCase();
  if (/^[0-9a-f]{64}$/.test(compact)) {
    return compact;
  }
  const fallback = input.trim();
  if (fallback.length < 16) {
    throw new ValidationError('Invalid portable recovery key format.');
  }
  return fallback;
}

export function isBackupOlderThanLocal(
  backupMutationOrCreatedUtc: string,
  localLatestMutationUtc: string | null
): boolean {
  if (!localLatestMutationUtc) {
    return false;
  }
  const backupMs = Date.parse(backupMutationOrCreatedUtc);
  const localMs = Date.parse(localLatestMutationUtc);
  if (!Number.isFinite(backupMs) || !Number.isFinite(localMs)) {
    return false;
  }
  return localMs > backupMs;
}
