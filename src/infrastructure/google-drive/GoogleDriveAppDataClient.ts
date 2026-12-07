import { z } from 'zod';
import { BackupError, RestoreError, SecurityError } from '@core/errors/AppError';
import { redactText } from '@core/logging/Logger';
import { STREAM_ARCHIVE_MAGIC } from '@infra/crypto/ChunkedArchiveFormat';
import type {
  DriveBackupListPage,
  DriveBackupSummary,
  GoogleDriveBackupClient,
  GoogleOAuthSessionPort,
} from './GoogleDriveClient';

export const DRIVE_FILES_API_BASE = 'https://www.googleapis.com/drive/v3/files';
export const DRIVE_RESUMABLE_UPLOAD_URL =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable';
export const DEFAULT_DRIVE_UPLOAD_CHUNK_BYTES = 1024 * 1024; // 1 MiB (multiple of 256 KiB required by Google Drive)

export interface DriveHttpResponse {
  readonly ok: boolean;
  readonly status: number;
  getHeader(name: string): string | null;
  text(): Promise<string>;
  bytes(): Promise<Uint8Array>;
}

export interface DriveHttpTransport {
  request(params: {
    url: string;
    method: 'GET' | 'POST' | 'PUT';
    headers?: Record<string, string>;
    body?: string | Uint8Array;
  }): Promise<DriveHttpResponse>;
}

export interface DriveFileIoPort {
  getFileSize(path: string): Promise<number>;
  readSlice(path: string, offset: number, length: number): Promise<Uint8Array>;
  writeBytesAtomic(destinationPath: string, bytes: Uint8Array): Promise<void>;
}

const driveFileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  size: z.coerce.number().int().nonnegative().optional(),
  createdTime: z.string().optional(),
  appProperties: z.record(z.string(), z.string()).optional(),
});

const driveFileListSchema = z.object({
  files: z.array(driveFileSchema).default([]),
  nextPageToken: z.string().optional(),
});

function decodeAsciiOrUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(bytes);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) {
    s += String.fromCharCode(bytes[i]);
  }
  return s;
}

function hasPlaintextSqliteMagic(prefix: Uint8Array): boolean {
  const sig = 'SQLite format 3\0';
  if (prefix.length < sig.length) return false;
  return decodeAsciiOrUtf8(prefix.subarray(0, sig.length)) === sig;
}

function assertValidRvbak2Prefix(prefix: Uint8Array): void {
  if (hasPlaintextSqliteMagic(prefix)) {
    throw new SecurityError(
      'SECURITY BLOCK: Refusing to upload unencrypted SQLite database bytes to Google Drive.'
    );
  }
  if (prefix.length < 16) {
    throw new SecurityError(
      'SECURITY BLOCK: Refusing to upload invalid or unverified backup archive.'
    );
  }
  const jsonLen = new DataView(prefix.buffer, prefix.byteOffset, 4).getUint32(0, false);
  const sampleText = decodeAsciiOrUtf8(prefix.subarray(4, Math.min(prefix.length, 256)));
  if (jsonLen <= 0 || !sampleText.includes(`"${STREAM_ARCHIVE_MAGIC}"`)) {
    throw new SecurityError(
      'SECURITY BLOCK: Upload payload is not an authenticated RVBAK2 encrypted archive.'
    );
  }
}

function mapDriveFileToSummary(item: z.infer<typeof driveFileSchema>): DriveBackupSummary {
  const props = item.appProperties ?? {};
  const parsedSchemaVersion = Number(props.schema_version ?? '1');
  const parsedEncVersion = Number(props.encryption_scheme_version ?? '2');
  return {
    driveFileId: item.id,
    archiveName: item.name,
    createdAtUtc: props.created_at_utc ?? item.createdTime ?? '',
    lastLocalMutationUtc: props.last_local_mutation_utc ?? null,
    schemaVersion: Number.isFinite(parsedSchemaVersion) && parsedSchemaVersion > 0 ? parsedSchemaVersion : 1,
    encryptionSchemeVersion:
      Number.isFinite(parsedEncVersion) && parsedEncVersion > 0 ? parsedEncVersion : 2,
    sha256Hex: props.sha256_hex ?? '',
    sizeBytes: item.size ?? 0,
  };
}

/**
 * Google Drive REST v3 client scoped strictly to `appDataFolder` (`ADR-010`).
 * Supports resumable chunked uploads, paginated listing via `appProperties`,
 * authenticated downloads, and safe error/revocation mapping without secrets.
 */
export class GoogleDriveAppDataClient implements GoogleDriveBackupClient {
  constructor(
    private readonly oauth: Pick<
      GoogleOAuthSessionPort,
      'getValidAccessToken' | 'markNeedsReauth' | 'trySilentRenewOnUnauthorized'
    >,
    private readonly http: DriveHttpTransport,
    private readonly fileIo: DriveFileIoPort,
    private readonly uploadChunkBytes: number = DEFAULT_DRIVE_UPLOAD_CHUNK_BYTES
  ) {
    if (uploadChunkBytes <= 0 || uploadChunkBytes % (256 * 1024) !== 0) {
      throw new BackupError(
        'Google Drive resumable upload chunk size must be a positive multiple of 256 KiB.'
      );
    }
  }

  async listBackupsPage(pageToken?: string, pageSize = 50): Promise<DriveBackupListPage> {
    const queryParts = [
      'spaces=appDataFolder',
      'orderBy=createdTime%20desc',
      `pageSize=${Math.max(1, Math.min(100, Math.floor(pageSize)))}`,
      `fields=${encodeURIComponent('nextPageToken,files(id,name,size,createdTime,appProperties)')}`,
    ];
    if (pageToken) {
      queryParts.push(`pageToken=${encodeURIComponent(pageToken)}`);
    }

    const res = await this.authorizedRequest({
      url: `${DRIVE_FILES_API_BASE}?${queryParts.join('&')}`,
      method: 'GET',
      context: 'list',
    });

    const rawText = await res.text();
    let jsonObj: unknown;
    try {
      jsonObj = JSON.parse(rawText);
    } catch {
      throw new BackupError('Google Drive returned invalid JSON while listing backups.');
    }

    const parsed = driveFileListSchema.safeParse(jsonObj);
    if (!parsed.success) {
      throw new BackupError('Google Drive backup list response failed validation.');
    }

    return {
      backups: parsed.data.files
        .filter((f) => f.name.endsWith('.rvbak') || Boolean(f.appProperties?.sha256_hex))
        .map(mapDriveFileToSummary),
      nextPageToken: parsed.data.nextPageToken ?? null,
    };
  }

  async listBackups(pageToken?: string): Promise<DriveBackupSummary[]> {
    if (pageToken) {
      const page = await this.listBackupsPage(pageToken);
      return page.backups;
    }

    const all: DriveBackupSummary[] = [];
    let cursor: string | undefined;
    let safetyPages = 0;
    do {
      const page = await this.listBackupsPage(cursor, 50);
      all.push(...page.backups);
      cursor = page.nextPageToken ?? undefined;
      safetyPages += 1;
    } while (cursor && safetyPages < 20);
    return all;
  }

  async getBackupMetadata(driveFileId: string): Promise<DriveBackupSummary> {
    const res = await this.authorizedRequest({
      url: `${DRIVE_FILES_API_BASE}/${encodeURIComponent(driveFileId)}?fields=${encodeURIComponent(
        'id,name,size,createdTime,appProperties'
      )}`,
      method: 'GET',
      context: 'metadata',
    });

    const rawText = await res.text();
    let jsonObj: unknown;
    try {
      jsonObj = JSON.parse(rawText);
    } catch {
      throw new RestoreError('Google Drive returned invalid JSON for backup metadata.');
    }
    const parsed = driveFileSchema.safeParse(jsonObj);
    if (!parsed.success) {
      throw new RestoreError('Google Drive backup metadata failed validation.');
    }
    return mapDriveFileToSummary(parsed.data);
  }

  async uploadResumableArchive(params: {
    archiveName: string;
    localEncryptedPath: string;
    schemaVersion: number;
    encryptionSchemeVersion?: number;
    sha256Hex: string;
    createdAtUtc: string;
    lastLocalMutationUtc?: string | null;
  }): Promise<{ driveFileId: string; sizeBytes?: number }> {
    const totalBytes = await this.fileIo.getFileSize(params.localEncryptedPath);
    if (totalBytes <= 0) {
      throw new BackupError('Encrypted backup archive is empty or missing.');
    }

    // Security check (`SEC-004`): verify archive starts with RVBAK2 framing before uploading.
    const prefix = await this.fileIo.readSlice(
      params.localEncryptedPath,
      0,
      Math.min(512, totalBytes)
    );
    assertValidRvbak2Prefix(prefix);

    const appProperties: Record<string, string> = {
      schema_version: String(params.schemaVersion),
      encryption_scheme_version: String(params.encryptionSchemeVersion ?? 2),
      created_at_utc: params.createdAtUtc,
      sha256_hex: params.sha256Hex,
    };
    if (params.lastLocalMutationUtc) {
      appProperties.last_local_mutation_utc = params.lastLocalMutationUtc;
    }

    const initRes = await this.authorizedRequest({
      url: DRIVE_RESUMABLE_UPLOAD_URL,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/octet-stream',
        'X-Upload-Content-Length': String(totalBytes),
      },
      body: JSON.stringify({
        name: params.archiveName,
        parents: ['appDataFolder'],
        mimeType: 'application/octet-stream',
        appProperties,
      }),
      context: 'upload',
    });

    const uploadSessionUri = initRes.getHeader('Location');
    if (!uploadSessionUri) {
      throw new BackupError(
        'Google Drive resumable upload did not return a session Location header.'
      );
    }

    let offset = 0;
    let finalResponseBody = '';
    while (offset < totalBytes) {
      const endExclusive = Math.min(totalBytes, offset + this.uploadChunkBytes);
      const chunkBytes = await this.fileIo.readSlice(
        params.localEncryptedPath,
        offset,
        endExclusive - offset
      );
      if (chunkBytes.length === 0) {
        throw new BackupError('Unexpected EOF while streaming encrypted backup upload.');
      }
      const rangeHeader = `bytes ${offset}-${offset + chunkBytes.length - 1}/${totalBytes}`;

      let putRes: DriveHttpResponse;
      try {
        putRes = await this.http.request({
          url: uploadSessionUri,
          method: 'PUT',
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Range': rangeHeader,
          },
          body: chunkBytes,
        });
      } catch (err) {
        throw new BackupError(
          'Network connection lost while uploading encrypted backup to Google Drive.',
          err instanceof Error ? redactText(err.message) : undefined
        );
      }

      if (putRes.status === 308) {
        offset += chunkBytes.length;
        continue;
      }

      if (!putRes.ok) {
        await this.throwMappedHttpError(putRes, 'upload');
      }

      finalResponseBody = await putRes.text();
      offset += chunkBytes.length;
    }

    let parsedObj: unknown;
    try {
      parsedObj = JSON.parse(finalResponseBody);
    } catch {
      throw new BackupError('Google Drive completed upload without valid file metadata JSON.');
    }

    const uploaded = driveFileSchema.safeParse(parsedObj);
    if (!uploaded.success) {
      throw new BackupError('Google Drive upload completion response missing file ID.');
    }

    return {
      driveFileId: uploaded.data.id,
      sizeBytes: uploaded.data.size ?? totalBytes,
    };
  }

  async downloadArchiveToPath(driveFileId: string, destinationPath: string): Promise<void> {
    const res = await this.authorizedRequest({
      url: `${DRIVE_FILES_API_BASE}/${encodeURIComponent(driveFileId)}?alt=media`,
      method: 'GET',
      context: 'download',
    });

    const bytes = await res.bytes();
    if (bytes.length === 0) {
      throw new RestoreError('Downloaded Google Drive backup archive is empty.');
    }
    await this.fileIo.writeBytesAtomic(destinationPath, bytes);
  }

  private async authorizedRequest(params: {
    url: string;
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    context: 'list' | 'metadata' | 'upload' | 'download';
  }): Promise<DriveHttpResponse> {
    const accessToken = await this.oauth.getValidAccessToken();
    let res: DriveHttpResponse;
    try {
      res = await this.http.request({
        url: params.url,
        method: params.method,
        headers: {
          ...params.headers,
          Authorization: `Bearer ${accessToken}`,
        },
        body: params.body,
      });
    } catch (err) {
      const msg = 'Unable to reach Google Drive. Check internet connection and retry.';
      const detail = err instanceof Error ? redactText(err.message) : undefined;
      if (params.context === 'download' || params.context === 'metadata') {
        throw new RestoreError(msg, detail);
      }
      throw new BackupError(msg, detail);
    }

    if (res.status === 401 && this.oauth.trySilentRenewOnUnauthorized) {
      const renewedToken = await this.oauth.trySilentRenewOnUnauthorized();
      if (renewedToken) {
        try {
          res = await this.http.request({
            url: params.url,
            method: params.method,
            headers: {
              ...params.headers,
              Authorization: `Bearer ${renewedToken}`,
            },
            body: params.body,
          });
        } catch (err) {
          const msg = 'Unable to reach Google Drive. Check internet connection and retry.';
          const detail = err instanceof Error ? redactText(err.message) : undefined;
          if (params.context === 'download' || params.context === 'metadata') {
            throw new RestoreError(msg, detail);
          }
          throw new BackupError(msg, detail);
        }
      }
    }

    if (!res.ok) {
      await this.throwMappedHttpError(res, params.context);
    }
    return res;
  }

  private async throwMappedHttpError(
    res: DriveHttpResponse,
    context: 'list' | 'metadata' | 'upload' | 'download'
  ): Promise<never> {
    const rawBody = redactText(await res.text().catch(() => ''));
    const lower = rawBody.toLowerCase();

    if (res.status === 401) {
      await this.oauth.markNeedsReauth('Google Drive authorization expired (HTTP 401).');
      const msg = 'Google Drive authorization expired or was revoked. Reconnect Google Drive.';
      throw context === 'download' || context === 'metadata'
        ? new RestoreError(msg)
        : new BackupError(msg);
    }

    if (res.status === 403) {
      if (
        lower.includes('storagequotaexceeded') ||
        lower.includes('quotaexceeded') ||
        lower.includes('insufficientstorage')
      ) {
        throw new BackupError(
          'Google Drive storage quota exceeded. Free space in Google Drive and retry.'
        );
      }
      if (
        lower.includes('insufficientpermissions') ||
        lower.includes('autherror') ||
        lower.includes('access_denied') ||
        lower.includes('revoked')
      ) {
        await this.oauth.markNeedsReauth('Google Drive permission was revoked (HTTP 403).');
        const msg = 'Google Drive permission was revoked. Reconnect Google Drive.';
        throw context === 'download' || context === 'metadata'
          ? new RestoreError(msg)
          : new BackupError(msg);
      }
      throw new BackupError('Google Drive access denied (HTTP 403).');
    }

    if (res.status === 404 && (context === 'download' || context === 'metadata')) {
      throw new RestoreError('Selected backup file was not found in Google Drive appDataFolder.');
    }

    if (res.status === 429 || res.status >= 500) {
      const msg = `Google Drive service temporarily unavailable (HTTP ${res.status}). Retry later.`;
      throw context === 'download' || context === 'metadata'
        ? new RestoreError(msg)
        : new BackupError(msg);
    }

    const msg = `Google Drive request failed (HTTP ${res.status}).`;
    throw context === 'download' || context === 'metadata'
      ? new RestoreError(msg)
      : new BackupError(msg);
  }
}
