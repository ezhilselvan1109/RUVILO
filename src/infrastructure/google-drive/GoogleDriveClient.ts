export const GOOGLE_DRIVE_APPDATA_SCOPE =
  'https://www.googleapis.com/auth/drive.appdata' as const;

export type DriveConnectionStatus = 'DISCONNECTED' | 'CONNECTED' | 'NEEDS_REAUTH';

export interface DriveBackupSummary {
  readonly driveFileId: string;
  readonly archiveName: string;
  readonly createdAtUtc: string;
  readonly lastLocalMutationUtc?: string | null;
  readonly schemaVersion: number;
  readonly encryptionSchemeVersion?: number;
  readonly sha256Hex: string;
  readonly sizeBytes: number;
}

export interface DriveBackupListPage {
  readonly backups: DriveBackupSummary[];
  readonly nextPageToken: string | null;
}

export interface OAuthConnectionState {
  readonly status: DriveConnectionStatus;
  readonly clientIdConfigured: boolean;
  readonly scope: typeof GOOGLE_DRIVE_APPDATA_SCOPE;
  readonly expiresAtUtc: string | null;
  readonly hasRefreshToken: boolean;
  readonly needsReauthReason: string | null;
}

export interface GoogleOAuthConfig {
  readonly clientId: string | null;
  readonly redirectUri: string;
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

export interface GoogleOAuthSessionPort extends GoogleOAuthPort {
  isClientConfigured(): boolean;
  getConnectionDetails(): Promise<OAuthConnectionState>;
  connectInteractive(): Promise<OAuthConnectionState>;
  markNeedsReauth(reason?: string): Promise<void>;
  trySilentRenewOnUnauthorized?(): Promise<string | null>;
}

/**
 * Google Drive REST v3 `appDataFolder` client contract (`ADR-010`).
 * Never used for live SQLite queries or bidirectional sync.
 */
export interface GoogleDriveBackupClient {
  listBackups(pageToken?: string): Promise<DriveBackupSummary[]>;
  listBackupsPage?(pageToken?: string, pageSize?: number): Promise<DriveBackupListPage>;
  getBackupMetadata?(driveFileId: string): Promise<DriveBackupSummary>;
  uploadResumableArchive(params: {
    archiveName: string;
    localEncryptedPath: string;
    schemaVersion: number;
    encryptionSchemeVersion?: number;
    sha256Hex: string;
    createdAtUtc: string;
    lastLocalMutationUtc?: string | null;
  }): Promise<{ driveFileId: string; sizeBytes?: number }>;
  downloadArchiveToPath(driveFileId: string, destinationPath: string): Promise<void>;
}
