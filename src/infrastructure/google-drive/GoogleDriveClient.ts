export const GOOGLE_DRIVE_APPDATA_SCOPE =
  'https://www.googleapis.com/auth/drive.appdata' as const;

export type DriveConnectionStatus = 'DISCONNECTED' | 'CONNECTED' | 'NEEDS_REAUTH';

export interface DriveBackupSummary {
  readonly driveFileId: string;
  readonly archiveName: string;
  readonly createdAtUtc: string;
  readonly schemaVersion: number;
  readonly sha256Hex: string;
  readonly sizeBytes: number;
}

/**
 * PKCE OAuth contract strictly for backup/restore (`ADR-010`, `SEC-005`).
 * Zero embedded `client_secret`; never used for local business authentication.
 */
export interface GoogleOAuthPort {
  getConnectionStatus(): Promise<DriveConnectionStatus>;
  getValidAccessToken(): Promise<string>;
  disconnect(): Promise<void>;
}

/**
 * Google Drive REST v3 `appDataFolder` client contract (`ADR-010`).
 * Never used for live SQLite queries or bidirectional sync.
 */
export interface GoogleDriveBackupClient {
  listBackups(): Promise<DriveBackupSummary[]>;
  uploadResumableArchive(params: {
    archiveName: string;
    localEncryptedPath: string;
    schemaVersion: number;
    sha256Hex: string;
    createdAtUtc: string;
  }): Promise<{ driveFileId: string }>;
  downloadArchiveToPath(driveFileId: string, destinationPath: string): Promise<void>;
}
