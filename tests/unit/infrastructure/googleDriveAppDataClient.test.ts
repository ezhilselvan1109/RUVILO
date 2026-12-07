import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BackupError, RestoreError, SecurityError } from '@core/errors/AppError';
import {
  DRIVE_RESUMABLE_UPLOAD_URL,
  GoogleDriveAppDataClient,
  type DriveFileIoPort,
  type DriveHttpResponse,
  type DriveHttpTransport,
} from '@infra/google-drive/GoogleDriveAppDataClient';

function createNodeFileIo(): DriveFileIoPort {
  return {
    async getFileSize(filePath) {
      return fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
    },
    async readSlice(filePath, offset, length) {
      const fd = fs.openSync(filePath, 'r');
      try {
        const buf = Buffer.alloc(length);
        const bytesRead = fs.readSync(fd, buf, 0, length, offset);
        return new Uint8Array(buf.subarray(0, bytesRead));
      } finally {
        fs.closeSync(fd);
      }
    },
    async writeBytesAtomic(destPath, bytes) {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      const tmp = `${destPath}.tmp`;
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, destPath);
    },
  };
}

function buildValidRvbak2File(filePath: string, payloadBytes: Uint8Array): void {
  const headerJson = JSON.stringify({
    magic: 'RVBAK2',
    encryptionSchemeVersion: 2,
    schemaVersion: 3,
    createdAtUtc: '2026-12-07T04:00:00.000Z',
    chunkSizeBytes: 1048576,
    totalChunks: 1,
    plaintextTotalBytes: payloadBytes.length,
    plaintextArchiveSha256Hex: crypto.createHash('sha256').update(payloadBytes).digest('hex'),
    noncePrefixHex: '0011223344556677',
    keySlots: [],
  });
  const headerBuf = Buffer.from(headerJson, 'utf8');
  const lenPrefix = Buffer.alloc(4);
  lenPrefix.writeUInt32BE(headerBuf.length, 0);
  fs.writeFileSync(filePath, Buffer.concat([lenPrefix, headerBuf, Buffer.from(payloadBytes)]));
}

describe('F12-T04 GoogleDriveAppDataClient (appDataFolder REST v3)', () => {
  test('lists paginated backups from appDataFolder with appProperties, performs chunked resumable upload, and downloads archive atomically', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_drive_test_'));
    try {
      const archivePath = path.join(tmpDir, 'backup.rvbak');
      const totalChunkPayload = new Uint8Array(300 * 1024); // > 256 KiB chunk
      totalChunkPayload.fill(0x5a);
      buildValidRvbak2File(archivePath, totalChunkPayload);
      const uploadedParts: Uint8Array[] = [];

      const requests: Array<{ url: string; method: string; auth?: string | null; range?: string }> = [];
      const http: DriveHttpTransport = {
        async request({ url, method, headers, body }): Promise<DriveHttpResponse> {
          requests.push({
            url,
            method,
            auth: headers?.Authorization ?? null,
            range: headers?.['Content-Range'],
          });

          if (url === DRIVE_RESUMABLE_UPLOAD_URL && method === 'POST') {
            const parsedBody = JSON.parse(String(body)) as {
              parents: string[];
              appProperties: Record<string, string>;
            };
            expect(parsedBody.parents).toEqual(['appDataFolder']);
            expect(parsedBody.appProperties.schema_version).toBe('3');
            expect(parsedBody.appProperties.last_local_mutation_utc).toBe('2026-12-07T03:55:00.000Z');
            return {
              ok: true,
              status: 200,
              getHeader: (n) => (n.toLowerCase() === 'location' ? 'https://upload.example.test/session-1' : null),
              text: async () => '',
              bytes: async () => new Uint8Array(),
            };
          }

          if (url === 'https://upload.example.test/session-1' && method === 'PUT') {
            uploadedParts.push(new Uint8Array(body as Uint8Array));
            const totalSize = fs.statSync(archivePath).size;
            const range = headers?.['Content-Range'] ?? '';
            const isLast = range.endsWith(`/${totalSize}`) && uploadedParts.reduce((s, p) => s + p.length, 0) >= totalSize;
            return {
              ok: isLast,
              status: isLast ? 200 : 308,
              getHeader: () => null,
              text: async () => (isLast ? JSON.stringify({ id: 'drv-file-99', name: 'ruvilo-v3.rvbak', size: String(totalSize) }) : ''),
              bytes: async () => new Uint8Array(),
            };
          }

          if (url.includes('spaces=appDataFolder') && !url.includes('pageToken=')) {
            return {
              ok: true,
              status: 200,
              getHeader: () => null,
              bytes: async () => new Uint8Array(),
              text: async () =>
                JSON.stringify({
                  nextPageToken: 'page-2',
                  files: [
                    {
                      id: 'drv-1',
                      name: 'ruvilo-2026-12-07.rvbak',
                      size: '4096',
                      appProperties: {
                        schema_version: '3',
                        created_at_utc: '2026-12-07T04:00:00.000Z',
                        sha256_hex: 'a'.repeat(64),
                      },
                    },
                  ],
                }),
            };
          }

          if (url.includes('pageToken=page-2')) {
            return {
              ok: true,
              status: 200,
              getHeader: () => null,
              bytes: async () => new Uint8Array(),
              text: async () =>
                JSON.stringify({
                  files: [
                    {
                      id: 'drv-2',
                      name: 'ruvilo-2026-12-06.rvbak',
                      size: '2048',
                      appProperties: {
                        schema_version: '2',
                        created_at_utc: '2026-12-06T04:00:00.000Z',
                        sha256_hex: 'b'.repeat(64),
                      },
                    },
                  ],
                }),
            };
          }

          if (url.includes('/drv-1?alt=media')) {
            return {
              ok: true,
              status: 200,
              getHeader: () => null,
              text: async () => '',
              bytes: async () => new Uint8Array(fs.readFileSync(archivePath)),
            };
          }

          throw new Error(`Unexpected HTTP call: ${method} ${url}`);
        },
      };

      const markNeedsReauth = jest.fn().mockResolvedValue(undefined);
      const client = new GoogleDriveAppDataClient(
        { getValidAccessToken: async () => 'valid_tok', markNeedsReauth },
        http,
        createNodeFileIo(),
        256 * 1024 // 256 KiB chunks -> forces multi-chunk 308 + 200 resume upload
      );

      const uploadRes = await client.uploadResumableArchive({
        archiveName: 'ruvilo-v3.rvbak',
        localEncryptedPath: archivePath,
        schemaVersion: 3,
        sha256Hex: 'c'.repeat(64),
        createdAtUtc: '2026-12-07T04:00:00.000Z',
        lastLocalMutationUtc: '2026-12-07T03:55:00.000Z',
      });
      expect(uploadRes.driveFileId).toBe('drv-file-99');
      expect(uploadedParts.length).toBeGreaterThanOrEqual(2);
      expect(Buffer.concat(uploadedParts).equals(fs.readFileSync(archivePath))).toBe(true);

      const listed = await client.listBackups();
      expect(listed.map((b) => b.driveFileId)).toEqual(['drv-1', 'drv-2']);
      expect(listed[1].schemaVersion).toBe(2);

      const dlTarget = path.join(tmpDir, 'downloaded.rvbak');
      await client.downloadArchiveToPath('drv-1', dlTarget);
      expect(fs.readFileSync(dlTarget).equals(fs.readFileSync(archivePath))).toBe(true);
      expect(markNeedsReauth).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('blocks plaintext SQLite upload, handles 401/403 reauth vs quota exceeded, and handles network drops safely', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo_drive_err_'));
    try {
      const plaintextSqlite = path.join(tmpDir, 'plain.db');
      fs.writeFileSync(plaintextSqlite, Buffer.from('SQLite format 3\0extra_bytes'));
      const validArchive = path.join(tmpDir, 'enc.rvbak');
      buildValidRvbak2File(validArchive, new Uint8Array([1, 2, 3, 4]));

      const markNeedsReauth = jest.fn().mockResolvedValue(undefined);
      let nextStatus = 401;
      let nextBody = JSON.stringify({ error: { message: 'Invalid Credentials Bearer tok_secret' } });
      let throwOffline = false;

      const client = new GoogleDriveAppDataClient(
        { getValidAccessToken: async () => 'tok_secret', markNeedsReauth },
        {
          async request() {
            if (throwOffline) throw new TypeError('Network failed');
            return {
              ok: false,
              status: nextStatus,
              getHeader: () => null,
              text: async () => nextBody,
              bytes: async () => new Uint8Array(),
            };
          },
        },
        createNodeFileIo()
      );

      // Plaintext SQLite file strictly blocked locally before any HTTP call
      await expect(
        client.uploadResumableArchive({
          archiveName: 'plain.rvbak',
          localEncryptedPath: plaintextSqlite,
          schemaVersion: 3,
          sha256Hex: 'd'.repeat(64),
          createdAtUtc: '2026-12-07T04:00:00.000Z',
        })
      ).rejects.toThrow(SecurityError);

      // 401 triggers NEEDS_REAUTH without leaking Bearer secret
      await expect(client.listBackups()).rejects.toThrow(BackupError);
      expect(markNeedsReauth).toHaveBeenCalledTimes(1);

      // 403 storageQuotaExceeded throws quota error WITHOUT marking NEEDS_REAUTH
      markNeedsReauth.mockClear();
      nextStatus = 403;
      nextBody = JSON.stringify({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } });
      await expect(
        client.uploadResumableArchive({
          archiveName: 'enc.rvbak',
          localEncryptedPath: validArchive,
          schemaVersion: 3,
          sha256Hex: 'd'.repeat(64),
          createdAtUtc: '2026-12-07T04:00:00.000Z',
        })
      ).rejects.toThrow(/quota exceeded/i);
      expect(markNeedsReauth).not.toHaveBeenCalled();

      // Network offline throws clean RestoreError on download without NEEDS_REAUTH
      throwOffline = true;
      await expect(client.downloadArchiveToPath('drv-1', path.join(tmpDir, 'out.rvbak'))).rejects.toThrow(
        RestoreError
      );
      expect(markNeedsReauth).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
