import crypto from 'node:crypto';
import {
  CryptoProviderNotConfiguredError,
  RestoreError,
  ValidationError,
} from '@core/errors/AppError';
import {
  ChunkedBackupStreamCodec,
  bytesToHex,
  encodeUtf8,
  hexToBytes,
  serializeChunkFrameBinary,
} from '@infra/crypto/ChunkedArchiveFormat';
import { APPROVED_KDF_ITERATIONS } from '@infra/crypto/CryptoService';
import {
  QuickCryptoProvider,
  type QuickCryptoBackend,
} from '@infra/crypto/QuickCryptoProvider';

// Real OpenSSL native backend adapter for Node/Jest execution of QuickCryptoProvider logic.
// Ensures real PBKDF2 / AES-256-GCM / SHA-256 / RAND_bytes behavior without JS fallbacks.
const openSslBackend: QuickCryptoBackend = {
  randomBytes: (size) => new Uint8Array(crypto.randomBytes(size)),
  pbkdf2: (pw, salt, iter, keyLen, digest, cb) =>
    crypto.pbkdf2(pw, salt, iter, keyLen, digest, (err, dk) =>
      cb(err, dk ? new Uint8Array(dk) : undefined)
    ),
  createHash: (alg) => {
    const h = crypto.createHash(alg);
    return {
      update: (d) => h.update(d),
      digest: () => new Uint8Array(h.digest()),
    };
  },
  createCipheriv: (alg, key, iv) => {
    const c = crypto.createCipheriv(alg as crypto.CipherGCMTypes, key, iv);
    return {
      setAAD: (aad) => c.setAAD(aad),
      update: (d) => new Uint8Array(c.update(d)),
      final: () => new Uint8Array(c.final()),
      getAuthTag: () => new Uint8Array(c.getAuthTag()),
    };
  },
  createDecipheriv: (alg, key, iv) => {
    const d = crypto.createDecipheriv(alg as crypto.CipherGCMTypes, key, iv);
    return {
      setAAD: (aad) => d.setAAD(aad),
      setAuthTag: (tag) => d.setAuthTag(tag),
      update: (data) => new Uint8Array(d.update(data)),
      final: () => new Uint8Array(d.final()),
    };
  },
};

describe('QuickCryptoProvider & RVBAK2 Native Crypto Compliance (Step 7.4)', () => {
  test('1-2. CSPRNG outputs exact lengths, unique bytes, and rejects invalid/short output', async () => {
    const provider = new QuickCryptoProvider(openSslBackend);
    const k1 = await provider.randomBytes(32);
    const k2 = await provider.randomBytes(32);
    const salt = await provider.randomBytes(16);

    expect(k1).toBeInstanceOf(Uint8Array);
    expect(k1).toHaveLength(32);
    expect(salt).toHaveLength(16);
    expect(bytesToHex(k1)).not.toBe(bytesToHex(k2));

    await expect(provider.randomBytes(0)).rejects.toThrow(ValidationError);
    await expect(provider.randomBytes(-4)).rejects.toThrow(ValidationError);

    const shortRng = new QuickCryptoProvider({
      ...openSslBackend,
      randomBytes: () => new Uint8Array(4),
    });
    await expect(shortRng.randomBytes(32)).rejects.toThrow(CryptoProviderNotConfiguredError);
  });

  test('3. SHA-256 matches official NIST/OpenSSL reference vectors', async () => {
    const provider = new QuickCryptoProvider(openSslBackend);
    const emptyDigest = bytesToHex(await provider.sha256(new Uint8Array(0)));
    expect(emptyDigest).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );

    const payloadDigest = bytesToHex(
      await provider.sha256(encodeUtf8('RUVILO_SNAPSHOT_PAYLOAD_2026'))
    );
    const ref = crypto
      .createHash('sha256')
      .update('RUVILO_SNAPSHOT_PAYLOAD_2026', 'utf8')
      .digest('hex');
    expect(payloadDigest).toBe(ref);
  });

  test('4-5. PBKDF2-HMAC-SHA256 matches OpenSSL ASCII & Unicode vectors and enforces >= 600,000 iters', async () => {
    const provider = new QuickCryptoProvider(openSslBackend);

    const asciiKey = bytesToHex(
      await provider.pbkdf2HmacSha256(
        encodeUtf8('Ruvilo-Backup-Passphrase-2026!'),
        hexToBytes('00112233445566778899aabbccddeeff'),
        APPROVED_KDF_ITERATIONS,
        32
      )
    );
    expect(asciiKey).toBe('47691123d7796cc380f8cc88125e6da15d9926ba13e19b482f1740011568b2a3');

    const unicodeKey = bytesToHex(
      await provider.pbkdf2HmacSha256(
        encodeUtf8('Ruvilo@2026_₹_🔒'),
        hexToBytes('f0e1d2c3b4a5968778695a4b3c2d1e0f'),
        APPROVED_KDF_ITERATIONS,
        32
      )
    );
    expect(unicodeKey).toBe('63e3d32703ea6e5b5a871d98f016c7d1b13468da67395ec4b96da6b83922293f');

    // Enforce >= 600,000 iterations, non-empty password, >= 16-byte salt, 32-byte output
    await expect(
      provider.pbkdf2HmacSha256(encodeUtf8('pw'), new Uint8Array(16), 100_000, 32)
    ).rejects.toThrow(ValidationError);
    await expect(
      provider.pbkdf2HmacSha256(new Uint8Array(0), new Uint8Array(16), 600_000, 32)
    ).rejects.toThrow(ValidationError);
    await expect(
      provider.pbkdf2HmacSha256(encodeUtf8('pw'), new Uint8Array(8), 600_000, 32)
    ).rejects.toThrow(ValidationError);
  });

  test('6-13. AES-256-GCM vector parity, AAD, auth tag, wrong key, tamper, and length guards', async () => {
    const provider = new QuickCryptoProvider(openSslBackend);
    const key = hexToBytes('47691123d7796cc380f8cc88125e6da15d9926ba13e19b482f1740011568b2a3');
    const iv = hexToBytes('1a2b3c4d5e6f708192a3b4c5');
    const aad = hexToBytes('525642414b5f56310001');
    const plaintext = hexToBytes('525556494c4f5f534e415053484f545f5041594c4f41445f32303236');

    const sealed = await provider.aes256GcmEncrypt({ key, iv, plaintext, aad });
    expect(bytesToHex(sealed.ciphertext)).toBe(
      '4fb8b522935e70780eb0eb0549c951218965c88b17b32ef6513fdbce'
    );
    expect(bytesToHex(sealed.tag)).toBe('7a22b9f886bf293dcd6a564460bee6f0');

    const decrypted = await provider.aes256GcmDecrypt({
      key,
      iv,
      ciphertext: sealed.ciphertext,
      tag: sealed.tag,
      aad,
    });
    expect(bytesToHex(decrypted)).toBe(bytesToHex(plaintext));

    // AAD mismatch rejection
    await expect(
      provider.aes256GcmDecrypt({
        key,
        iv,
        ciphertext: sealed.ciphertext,
        tag: sealed.tag,
        aad: encodeUtf8('TAMPERED_AAD'),
      })
    ).rejects.toThrow(RestoreError);

    // Tag mismatch rejection
    const badTag = new Uint8Array(sealed.tag);
    badTag[0] ^= 0xff;
    await expect(
      provider.aes256GcmDecrypt({ key, iv, ciphertext: sealed.ciphertext, tag: badTag, aad })
    ).rejects.toThrow(RestoreError);

    // Wrong key rejection
    const wrongKey = new Uint8Array(32).fill(0x11);
    await expect(
      provider.aes256GcmDecrypt({
        key: wrongKey,
        iv,
        ciphertext: sealed.ciphertext,
        tag: sealed.tag,
        aad,
      })
    ).rejects.toThrow(RestoreError);

    // Tampered ciphertext rejection
    const badCt = new Uint8Array(sealed.ciphertext);
    badCt[0] ^= 0xff;
    await expect(
      provider.aes256GcmDecrypt({ key, iv, ciphertext: badCt, tag: sealed.tag, aad })
    ).rejects.toThrow(RestoreError);

    // Incorrect IV/key lengths
    await expect(
      provider.aes256GcmEncrypt({ key, iv: new Uint8Array(16), plaintext, aad })
    ).rejects.toThrow(ValidationError);
    await expect(
      provider.aes256GcmEncrypt({ key: new Uint8Array(16), iv, plaintext, aad })
    ).rejects.toThrow(ValidationError);
  });

  test('14-17. RVBAK2 chunked binary serialization, fail-closed native error, and zero secret logs', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const provider = new QuickCryptoProvider(openSslBackend);
      const codec = new ChunkedBackupStreamCodec(provider);
      const sample = encodeUtf8('RUVILO_CHUNK_STREAM_PAYLOAD_TEST');
      const secretPass = 'SuperSecretOwnerPassphrase_999';

      let off = 0;
      const frames: { chunkIndex: number; isFinal: boolean; plaintextLength: number; ciphertext: Uint8Array; tag: Uint8Array }[] = [];
      let hdr: unknown;

      await codec.encryptStream({
        schemaVersion: 1,
        createdAtUtc: '2026-12-03T11:30:00.000Z',
        plaintextTotalBytes: sample.length,
        plaintextArchiveSha256Hex: bytesToHex(await provider.sha256(sample)),
        reader: {
          totalBytes: sample.length,
          async readNextChunk(maxBytes) {
            if (off >= sample.length) return null;
            const s = sample.subarray(off, Math.min(sample.length, off + maxBytes));
            off += s.length;
            return s;
          },
        },
        writer: {
          async writeHeader(h) {
            hdr = h;
          },
          async writeChunkFrame(f) {
            frames.push(f);
          },
        },
        passphraseUtf8: encodeUtf8(secretPass),
        chunkSizeBytes: 1024,
      });

      expect(hdr).toBeDefined();
      expect(frames).toHaveLength(1);
      const binaryFrame = serializeChunkFrameBinary(frames[0]);
      expect(binaryFrame.length).toBe(13 + frames[0].ciphertext.length + 16);

      // Fail-closed when native module methods throw or are absent
      expect(() => new QuickCryptoProvider({} as QuickCryptoBackend)).toThrow(
        CryptoProviderNotConfiguredError
      );

      // Verify secret passphrase never appears in any console output
      const allLogs = [...infoSpy.mock.calls.flat(), ...errSpy.mock.calls.flat()].join(' ');
      expect(allLogs).not.toContain(secretPass);
    } finally {
      infoSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
