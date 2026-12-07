import { File } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { BackupError, RestoreError } from '@core/errors/AppError';
import {
  DEFAULT_DATABASE_NAME,
  openEncryptedExpoSQLiteConnection,
  type ExpoSQLiteConnection,
} from '@database/ExpoSQLiteClient';
import { bytesToLowerHex, validateSqlCipherHexKey } from '@database/KeyManager';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import type { BackupSnapshotPort, ExportedPortableSnapshot } from './BackupSnapshotPort';

function stripFileScheme(uriOrPath: string): string {
  return uriOrPath.replace(/^file:\/\//, '');
}

function toFileUri(pathOrUri: string): string {
  return pathOrUri.startsWith('file://') ? pathOrUri : `file://${pathOrUri}`;
}

function splitDirectoryAndName(filePath: string): { dirPath: string; fileName: string } {
  const clean = stripFileScheme(filePath).replace(/\\/g, '/');
  const idx = clean.lastIndexOf('/');
  if (idx < 0) {
    throw new BackupError(`Invalid file path without directory segment: ${filePath}`);
  }
  return {
    dirPath: clean.slice(0, idx),
    fileName: clean.slice(idx + 1),
  };
}

/**
 * Production Android SQLCipher `VACUUM INTO` + `PRAGMA rekey` snapshot adapter (`ADR-003`, `ARCH-FIX-001` §H).
 * Ensures Device A's Keystore key is NEVER exported into Drive backups, while preventing
 * plaintext SQLite bytes from residing unencrypted on app storage.
 */
export class ExpoSqliteBackupSnapshotAdapter implements BackupSnapshotPort {
  constructor(
    private readonly getLiveConnection: () => ExpoSQLiteConnection,
    private readonly getDeviceKeyHex: () => Promise<string>,
    private readonly crypto: NativeCryptoProvider,
    private readonly fs: FileSystemPort,
    private readonly baseDocumentUri: string
  ) {}

  getLiveDbPath(): string {
    const dbDir = stripFileScheme(SQLite.defaultDatabaseDirectory).replace(/\/+$/, '');
    return toFileUri(`${dbDir}/${DEFAULT_DATABASE_NAME}`);
  }

  getAttachmentsRootDir(): string {
    return `${this.baseDocumentUri.replace(/\/+$/, '')}/attachments`;
  }

  async exportConsistentPortableSnapshot(destinationDbPath: string): Promise<ExportedPortableSnapshot> {
    const destUri = toFileUri(destinationDbPath);
    await this.fs.deleteFileIfExists(destUri);
    await this.deleteSidecarFilesIfExists(destUri);

    const conn = this.getLiveConnection();
    await conn.exportConsistentSnapshotAsync(stripFileScheme(destUri));

    const deviceKeyHex = validateSqlCipherHexKey(await this.getDeviceKeyHex());
    const portableKeyBytes = await this.crypto.randomBytes(32);
    const portableKeyHex = validateSqlCipherHexKey(bytesToLowerHex(portableKeyBytes));

    const { dirPath, fileName } = splitDirectoryAndName(destUri);
    const staged = await openEncryptedExpoSQLiteConnection(fileName, deviceKeyHex, dirPath);
    try {
      await staged.connection.execAsync(`PRAGMA rekey = "x'${portableKeyHex}'";`);
    } finally {
      await staged.connection.closeAsync();
    }

    await this.deleteSidecarFilesIfExists(destUri);

    const verify = await openEncryptedExpoSQLiteConnection(fileName, portableKeyHex, dirPath);
    await verify.connection.closeAsync();

    const file = new File(destUri);
    const bytes = await file.bytes();
    const sha256Hex = bytesToLowerHex(await this.crypto.sha256(bytes));

    return {
      snapshotFilePath: destUri,
      snapshotDbKeyHex: portableKeyHex,
      sizeBytes: bytes.length,
      sha256Hex,
    };
  }

  async prepareRestoredDatabaseFile(params: {
    extractedDbPath: string;
    snapshotDbKeyHex: string | null;
    destinationDbPath: string;
  }): Promise<void> {
    const destUri = toFileUri(params.destinationDbPath);
    const sourceUri = toFileUri(params.extractedDbPath);
    const workingUri = `${destUri}.rekey.tmp`;

    await this.fs.deleteFileIfExists(workingUri);
    await this.deleteSidecarFilesIfExists(workingUri);
    await this.fs.copyFile(sourceUri, workingUri);

    const deviceKeyHex = validateSqlCipherHexKey(await this.getDeviceKeyHex());
    const { dirPath, fileName } = splitDirectoryAndName(workingUri);

    if (params.snapshotDbKeyHex) {
      const sourceKeyHex = validateSqlCipherHexKey(params.snapshotDbKeyHex);
      const opened = await openEncryptedExpoSQLiteConnection(fileName, sourceKeyHex, dirPath);
      try {
        await opened.connection.execAsync(`PRAGMA rekey = "x'${deviceKeyHex}'";`);
      } finally {
        await opened.connection.closeAsync();
      }
      await this.deleteSidecarFilesIfExists(workingUri);
    } else {
      throw new RestoreError(
        'Extracted snapshot lacks portable SQLCipher key metadata required on encrypted Android builds.'
      );
    }

    // Verify reopened file cleanly decrypts under this device's Keystore key prior to atomic swap.
    const verified = await openEncryptedExpoSQLiteConnection(fileName, deviceKeyHex, dirPath);
    await verified.connection.closeAsync();
    await this.deleteSidecarFilesIfExists(workingUri);

    await this.fs.deleteFileIfExists(destUri);
    await this.deleteSidecarFilesIfExists(destUri);
    await this.fs.copyFile(workingUri, destUri);
    await this.fs.deleteFileIfExists(workingUri);
  }

  async deleteSidecarFilesIfExists(dbPath: string): Promise<void> {
    const uri = toFileUri(dbPath);
    await this.fs.deleteFileIfExists(`${uri}-wal`).catch(() => undefined);
    await this.fs.deleteFileIfExists(`${uri}-shm`).catch(() => undefined);
    await this.fs.deleteFileIfExists(`${uri}-journal`).catch(() => undefined);
  }
}
