import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RestoreError } from '@core/errors/AppError';
import {
  ChunkedBackupStreamCodec,
  encodeUtf8,
  type AuthenticatedChunkFrame,
  type EncryptedChunkReader,
  type EncryptedChunkWriter,
  type PlaintextChunkReader,
  type PlaintextChunkWriter,
  type StreamArchiveHeader,
} from '@infra/crypto/ChunkedArchiveFormat';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import type { FileSystemPort } from '@infra/storage/FileSystemPort';
import { RestoreStateStore } from '@infra/storage/RestoreStateStore';
import { RestoreCoordinator } from '@features/restore/use-cases/RestoreCoordinator';

// Test-only Node OpenSSL implementation of NativeCryptoProvider to verify streaming
// chunk format & interrupted restore recovery without introducing unapproved RN deps.
const NodeTestCryptoProvider: NativeCryptoProvider = {
  providerName: 'NODE_OPENSSL_TEST_ONLY',
  async randomBytes(length) {
    return new Uint8Array(crypto.randomBytes(length));
  },
  async sha256(data) {
    return new Uint8Array(crypto.createHash('sha256').update(data).digest());
  },
  async pbkdf2HmacSha256(passwordUtf8, salt, iterations, keyLen) {
    return new Uint8Array(crypto.pbkdf2Sync(passwordUtf8, salt, iterations, keyLen, 'sha256'));
  },
  async aes256GcmEncrypt({ key, iv, plaintext, aad }) {
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(aad);
    const ct = Buffer.concat([c.update(plaintext), c.final()]);
    return {
      ciphertext: new Uint8Array(ct),
      tag: new Uint8Array(c.getAuthTag()),
    };
  },
  async aes256GcmDecrypt({ key, iv, ciphertext, tag, aad }) {
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(aad);
    d.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([d.update(ciphertext), d.final()]));
  },
};

class LocalNodeFileSystemPort implements FileSystemPort {
  async exists(p: string): Promise<boolean> {
    return fs.existsSync(p);
  }
  async readText(p: string): Promise<string> {
    return fs.readFileSync(p, 'utf8');
  }
  async writeTextAtomic(p: string, contents: string): Promise<void> {
    fs.writeFileSync(p, contents, 'utf8');
  }
  async copyFile(fromPath: string, toPath: string): Promise<void> {
    fs.copyFileSync(fromPath, toPath);
  }
  async deleteFileIfExists(p: string): Promise<void> {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  async ensureDirectory(dirPath: string): Promise<void> {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

describe('Streaming Backup Format (RVBAK_V2) & Crash-Safe Restore Recovery', () => {
  test('streams multi-chunk AES-256-GCM archive and rejects reordered, missing, duplicate, or tampered chunks', async () => {
    const codec = new ChunkedBackupStreamCodec(NodeTestCryptoProvider);
    const plain = new Uint8Array(25_000);
    for (let i = 0; i < plain.length; i++) plain[i] = (i * 17 + 3) & 0xff;
    const shaHex = Buffer.from(await NodeTestCryptoProvider.sha256(plain)).toString('hex');

    let offset = 0;
    const reader: PlaintextChunkReader = {
      totalBytes: plain.length,
      async readNextChunk(maxBytes) {
        if (offset >= plain.length) return null;
        const slice = plain.subarray(offset, Math.min(plain.length, offset + maxBytes));
        offset += slice.length;
        return slice;
      },
    };

    let savedHeader!: StreamArchiveHeader;
    const savedFrames: AuthenticatedChunkFrame[] = [];
    const writer: EncryptedChunkWriter = {
      async writeHeader(h) {
        savedHeader = h;
      },
      async writeChunkFrame(f) {
        savedFrames.push(f);
      },
    };

    await codec.encryptStream({
      schemaVersion: 1,
      createdAtUtc: '2026-12-03T10:00:00.000Z',
      plaintextTotalBytes: plain.length,
      plaintextArchiveSha256Hex: shaHex,
      reader,
      writer,
      passphraseUtf8: encodeUtf8('StrongPassphrase#2026'),
      recoveryKeyUtf8: encodeUtf8('RECOVERY-KEY-256-BIT-TOKEN'),
      chunkSizeBytes: 8192,
    });

    expect(savedHeader.totalChunks).toBe(4);
    expect(savedFrames).toHaveLength(4);

    // 1. Valid recovery-key stream decrypt
    const makeFrameReader = (frames: AuthenticatedChunkFrame[]): EncryptedChunkReader => {
      let idx = 0;
      return {
        async readHeader() {
          return savedHeader;
        },
        async readNextChunkFrame() {
          return idx < frames.length ? frames[idx++] : null;
        },
      };
    };
    const outChunks: Uint8Array[] = [];
    const plainWriter: PlaintextChunkWriter = {
      async writeChunk(bytes) {
        outChunks.push(bytes);
      },
    };
    await codec.decryptStream({
      reader: makeFrameReader(savedFrames),
      writer: plainWriter,
      credentialType: 'RECOVERY_KEY',
      credentialUtf8: encodeUtf8('RECOVERY-KEY-256-BIT-TOKEN'),
      maxSupportedSchemaVersion: 1,
    });
    expect(Buffer.concat(outChunks).equals(Buffer.from(plain))).toBe(true);

    // 2. Reject wrong passphrase
    await expect(
      codec.decryptStream({
        reader: makeFrameReader(savedFrames),
        writer: { async writeChunk() {} },
        credentialType: 'PASSPHRASE',
        credentialUtf8: encodeUtf8('WrongPassphrase'),
        maxSupportedSchemaVersion: 1,
      })
    ).rejects.toThrow(RestoreError);

    // 3. Reject reordered chunk
    const reordered = [savedFrames[0], savedFrames[2], savedFrames[1], savedFrames[3]];
    await expect(
      codec.decryptStream({
        reader: makeFrameReader(reordered),
        writer: { async writeChunk() {} },
        credentialType: 'PASSPHRASE',
        credentialUtf8: encodeUtf8('StrongPassphrase#2026'),
        maxSupportedSchemaVersion: 1,
      })
    ).rejects.toThrow(/Chunk sequence mismatch/);

    // 4. Reject duplicate chunk
    const duplicated = [savedFrames[0], savedFrames[0], savedFrames[1], savedFrames[2], savedFrames[3]];
    await expect(
      codec.decryptStream({
        reader: makeFrameReader(duplicated),
        writer: { async writeChunk() {} },
        credentialType: 'PASSPHRASE',
        credentialUtf8: encodeUtf8('StrongPassphrase#2026'),
        maxSupportedSchemaVersion: 1,
      })
    ).rejects.toThrow(/Chunk sequence mismatch/);

    // 5. Reject missing last chunk (truncation)
    await expect(
      codec.decryptStream({
        reader: makeFrameReader(savedFrames.slice(0, 3)),
        writer: { async writeChunk() {} },
        credentialType: 'PASSPHRASE',
        credentialUtf8: encodeUtf8('StrongPassphrase#2026'),
        maxSupportedSchemaVersion: 1,
      })
    ).rejects.toThrow(/Truncated backup stream/);

    // 6. Reject tampered ciphertext
    const badCt = new Uint8Array(savedFrames[1].ciphertext);
    badCt[0] ^= 0xff;
    const tampered = [
      savedFrames[0],
      { ...savedFrames[1], ciphertext: badCt },
      savedFrames[2],
      savedFrames[3],
    ];
    await expect(
      codec.decryptStream({
        reader: makeFrameReader(tampered),
        writer: { async writeChunk() {} },
        credentialType: 'PASSPHRASE',
        credentialUtf8: encodeUtf8('StrongPassphrase#2026'),
        maxSupportedSchemaVersion: 1,
      })
    ).rejects.toThrow();
  });

  test('RestoreStateStore recovers verified safety copy after interrupted restore marker', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvilo-restore-crash-'));
    const liveDb = path.join(tmpDir, 'live.db');
    const safetyDb = path.join(tmpDir, 'safety.db');
    const markerPath = path.join(tmpDir, 'restore_state.json');

    fs.writeFileSync(liveDb, 'corrupted-half-swapped-bytes', 'utf8');
    fs.writeFileSync(safetyDb, 'verified-original-db-bytes', 'utf8');

    const fsPort = new LocalNodeFileSystemPort();
    const stateStore = new RestoreStateStore(fsPort, markerPath);
    await stateStore.writeInProgress({
      safetyDbPath: safetyDb,
      liveDbPath: liveDb,
      targetArchiveName: 'backup.rvbak',
    });

    const coordinator = new RestoreCoordinator(NodeTestCryptoProvider, fsPort, stateStore);
    const outcome = await coordinator.recoverInterruptedRestoreOnStartup();
    expect(outcome).toBe('ROLLED_BACK');
    expect(fs.readFileSync(liveDb, 'utf8')).toBe('verified-original-db-bytes');
    expect(fs.existsSync(markerPath)).toBe(false);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
