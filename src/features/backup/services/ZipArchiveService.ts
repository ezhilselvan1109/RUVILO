import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { BackupError, RestoreError } from '@core/errors/AppError';
import { bytesToHex } from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import {
  assertSafeArchiveEntryPath,
  BACKUP_MANIFEST_FILENAME,
  BACKUP_SNAPSHOT_FILENAME,
  validateBackupManifest,
  type BackupManifest,
} from '../domain/backupManifestPolicy';

export interface PackagedZipBundle {
  readonly zipBytes: Uint8Array;
  readonly sha256Hex: string;
}

export interface UnpackedVerifiedBundle {
  readonly manifest: BackupManifest;
  readonly snapshotDbBytes: Uint8Array;
  readonly attachmentFiles: ReadonlyMap<string, Uint8Array>;
}

/**
 * Pure TypeScript ZIP bundler & integrity verifier (`fflate` Deflate) usable
 * deterministically on both Android Hermes and Node Jest integration suites (`ADR-011`).
 */
export class ZipArchiveService {
  constructor(private readonly crypto: NativeCryptoProvider) {}

  async createBackupZipBundle(params: {
    manifest: BackupManifest;
    snapshotDbBytes: Uint8Array;
    attachments: ReadonlyArray<{ zipEntryPath: string; bytes: Uint8Array }>;
  }): Promise<PackagedZipBundle> {
    if (params.snapshotDbBytes.length === 0) {
      throw new BackupError('Cannot package empty SQLite snapshot.');
    }

    const dbSha = bytesToHex(await this.crypto.sha256(params.snapshotDbBytes));
    if (dbSha !== params.manifest.snapshotDbSha256Hex.toLowerCase()) {
      throw new BackupError('SQLite snapshot SHA-256 checksum mismatch prior to archiving.');
    }

    const entries: Zippable = {};
    entries[BACKUP_MANIFEST_FILENAME] = [strToU8(JSON.stringify(params.manifest)), { level: 6 }];
    entries[BACKUP_SNAPSHOT_FILENAME] = [params.snapshotDbBytes, { level: 6 }];

    for (const item of params.attachments) {
      const safePath = assertSafeArchiveEntryPath(item.zipEntryPath);
      entries[safePath] = [item.bytes, { level: 1 }];
    }

    const zipBytes = zipSync(entries);
    const sha256Hex = bytesToHex(await this.crypto.sha256(zipBytes));
    return { zipBytes, sha256Hex };
  }

  async unpackAndVerifyBackupZip(
    zipBytes: Uint8Array,
    expectedZipSha256Hex?: string
  ): Promise<UnpackedVerifiedBundle> {
    if (zipBytes.length === 0) {
      throw new RestoreError('Decrypted backup bundle is empty.');
    }

    if (expectedZipSha256Hex) {
      const actualZipSha = bytesToHex(await this.crypto.sha256(zipBytes));
      if (actualZipSha !== expectedZipSha256Hex.toLowerCase()) {
        throw new RestoreError(
          'Backup bundle SHA-256 verification failed after decryption. Archive may be corrupted.'
        );
      }
    }

    let rawFiles: Record<string, Uint8Array>;
    try {
      rawFiles = unzipSync(zipBytes);
    } catch (err) {
      throw new RestoreError(
        'Backup bundle ZIP archive is corrupted or unreadable.',
        err instanceof Error ? err.message : undefined
      );
    }

    const normalizedMap = new Map<string, Uint8Array>();
    for (const [entryName, data] of Object.entries(rawFiles)) {
      if (entryName.endsWith('/')) continue;
      const safeEntry = assertSafeArchiveEntryPath(entryName);
      normalizedMap.set(safeEntry, data);
    }

    const manifestBytes = normalizedMap.get(BACKUP_MANIFEST_FILENAME);
    if (!manifestBytes) {
      throw new RestoreError('Backup bundle missing required manifest.json.');
    }

    let manifestObj: unknown;
    try {
      manifestObj = JSON.parse(new TextDecoder().decode(manifestBytes));
    } catch {
      throw new RestoreError('Backup bundle manifest.json contains invalid JSON.');
    }
    const manifest = validateBackupManifest(manifestObj);

    const snapshotDbBytes = normalizedMap.get(manifest.snapshotDbFileName);
    if (!snapshotDbBytes || snapshotDbBytes.length === 0) {
      throw new RestoreError(`Backup bundle missing SQLite snapshot (${manifest.snapshotDbFileName}).`);
    }
    if (snapshotDbBytes.length !== manifest.snapshotDbSizeBytes) {
      throw new RestoreError('SQLite snapshot byte size does not match manifest metadata.');
    }
    const actualDbSha = bytesToHex(await this.crypto.sha256(snapshotDbBytes));
    if (actualDbSha !== manifest.snapshotDbSha256Hex.toLowerCase()) {
      throw new RestoreError('SQLite snapshot SHA-256 checksum failed integrity verification.');
    }

    const attachmentFiles = new Map<string, Uint8Array>();
    for (const entry of manifest.attachments) {
      const safeZipPath = assertSafeArchiveEntryPath(entry.zipEntryPath);
      const bytes = normalizedMap.get(safeZipPath);
      if (!bytes) {
        throw new RestoreError(
          `Backup bundle is missing attachment referenced in manifest (${entry.relativePath}).`
        );
      }
      if (bytes.length !== entry.fileSizeBytes) {
        throw new RestoreError(
          `Attachment file size mismatch in backup bundle (${entry.relativePath}).`
        );
      }
      const actualSha = bytesToHex(await this.crypto.sha256(bytes));
      if (actualSha !== entry.sha256Hex.toLowerCase()) {
        throw new RestoreError(
          `Attachment SHA-256 checksum verification failed (${entry.relativePath}).`
        );
      }
      attachmentFiles.set(assertSafeArchiveEntryPath(entry.relativePath), bytes);
    }

    return {
      manifest,
      snapshotDbBytes,
      attachmentFiles,
    };
  }
}
