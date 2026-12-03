import { Logger } from '@core/logging/Logger';
import {
  ChunkedBackupStreamCodec,
  encodeUtf8,
  hexToBytes,
  bytesToHex,
  type AuthenticatedChunkFrame,
  type EncryptedChunkReader,
  type EncryptedChunkWriter,
  type PlaintextChunkReader,
  type PlaintextChunkWriter,
  type StreamArchiveHeader,
} from './ChunkedArchiveFormat';
import {
  APPROVED_GCM_IV_BYTES,
  APPROVED_KDF_ITERATIONS,
  APPROVED_KEY_BYTES,
  APPROVED_SALT_BYTES,
  type NativeCryptoProvider,
} from './CryptoService';

// Reference OpenSSL test vectors verified bit-for-bit in Step 7.3 (`node:crypto`).
const EXPECTED_PBKDF2_ASCII_HEX =
  '47691123d7796cc380f8cc88125e6da15d9926ba13e19b482f1740011568b2a3';
const EXPECTED_PBKDF2_UNICODE_HEX =
  '63e3d32703ea6e5b5a871d98f016c7d1b13468da67395ec4b96da6b83922293f';
const EXPECTED_AES_CT_HEX =
  '4fb8b522935e70780eb0eb0549c951218965c88b17b32ef6513fdbce';
const EXPECTED_AES_TAG_HEX = '7a22b9f886bf293dcd6a564460bee6f0';

export interface CryptoSelfTestSummary {
  readonly passed: boolean;
  readonly pbkdf2RunsMs: readonly number[];
  readonly pbkdf2MedianMs: number;
  readonly aes1MbMbps: string;
  readonly aes10MbMbps: string;
  readonly streamingPassed: boolean;
  readonly vectorParityPassed: boolean;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
}

export async function runProductionCryptoVerification(
  crypto: NativeCryptoProvider
): Promise<CryptoSelfTestSummary> {
  // 1. CSPRNG
  const r1 = await crypto.randomBytes(APPROVED_KEY_BYTES);
  const r2 = await crypto.randomBytes(APPROVED_KEY_BYTES);
  const s1 = await crypto.randomBytes(APPROVED_SALT_BYTES);
  if (r1.length !== 32 || s1.length !== 16 || bytesToHex(r1) === bytesToHex(r2)) {
    throw new Error('CSPRNG self-test failed.');
  }

  // 2. Cross-vector parity (OpenSSL reference vectors)
  const kAscii = bytesToHex(
    await crypto.pbkdf2HmacSha256(
      encodeUtf8('Ruvilo-Backup-Passphrase-2026!'),
      hexToBytes('00112233445566778899aabbccddeeff'),
      APPROVED_KDF_ITERATIONS,
      APPROVED_KEY_BYTES
    )
  );
  const kUnicode = bytesToHex(
    await crypto.pbkdf2HmacSha256(
      encodeUtf8('Ruvilo@2026_₹_🔒'),
      hexToBytes('f0e1d2c3b4a5968778695a4b3c2d1e0f'),
      APPROVED_KDF_ITERATIONS,
      APPROVED_KEY_BYTES
    )
  );
  if (kAscii !== EXPECTED_PBKDF2_ASCII_HEX || kUnicode !== EXPECTED_PBKDF2_UNICODE_HEX) {
    throw new Error('PBKDF2 OpenSSL cross-vector mismatch.');
  }

  const sealedVec = await crypto.aes256GcmEncrypt({
    key: hexToBytes(EXPECTED_PBKDF2_ASCII_HEX),
    iv: hexToBytes('1a2b3c4d5e6f708192a3b4c5'),
    aad: hexToBytes('525642414b5f56310001'),
    plaintext: hexToBytes('525556494c4f5f534e415053484f545f5041594c4f41445f32303236'),
  });
  if (
    bytesToHex(sealedVec.ciphertext) !== EXPECTED_AES_CT_HEX ||
    bytesToHex(sealedVec.tag) !== EXPECTED_AES_TAG_HEX
  ) {
    throw new Error('AES-256-GCM OpenSSL cross-vector mismatch.');
  }

  // 3. PBKDF2 600,000 x 5 benchmark runs
  const passBytes = encodeUtf8('Ruvilo-Prod-Verify-Passphrase');
  const pbkdf2RunsMs: number[] = [];
  for (let i = 0; i < 5; i++) {
    const salt = await crypto.randomBytes(APPROVED_SALT_BYTES);
    const t0 = Date.now();
    await crypto.pbkdf2HmacSha256(passBytes, salt, APPROVED_KDF_ITERATIONS, APPROVED_KEY_BYTES);
    pbkdf2RunsMs.push(Date.now() - t0);
  }
  const pbkdf2MedianMs = median(pbkdf2RunsMs);

  // 4. AES-256-GCM 1MB & 10MB + AAD/tamper/wrong-key checks
  const key = await crypto.randomBytes(APPROVED_KEY_BYTES);
  const wrongKey = await crypto.randomBytes(APPROVED_KEY_BYTES);
  const iv = await crypto.randomBytes(APPROVED_GCM_IV_BYTES);
  const aad = encodeUtf8('RVBAK2_SELF_TEST');

  const benchAes = async (sizeBytes: number): Promise<string> => {
    const buf = new Uint8Array(sizeBytes);
    buf[0] = 0x52;
    buf[sizeBytes - 1] = 0x56;
    const t0 = Date.now();
    const enc = await crypto.aes256GcmEncrypt({ key, iv, plaintext: buf, aad });
    const encMs = Math.max(1, Date.now() - t0);
    const t1 = Date.now();
    const dec = await crypto.aes256GcmDecrypt({
      key,
      iv,
      ciphertext: enc.ciphertext,
      tag: enc.tag,
      aad,
    });
    const decMs = Math.max(1, Date.now() - t1);
    if (dec.length !== sizeBytes || dec[0] !== 0x52 || dec[sizeBytes - 1] !== 0x56) {
      throw new Error(`AES decrypt verification mismatch for ${sizeBytes}B.`);
    }
    const mb = sizeBytes / (1024 * 1024);
    return `${(mb / (encMs / 1000)).toFixed(1)}/${(mb / (decMs / 1000)).toFixed(1)} MB/s`;
  };

  const aes1MbMbps = await benchAes(1 * 1024 * 1024);
  const aes10MbMbps = await benchAes(10 * 1024 * 1024);

  // Tamper & wrong-credential checks
  const miniPlain = encodeUtf8('RUVILO_INTEGRITY_SAMPLE');
  const miniEnc = await crypto.aes256GcmEncrypt({ key, iv, plaintext: miniPlain, aad });
  const badCt = new Uint8Array(miniEnc.ciphertext);
  badCt[0] ^= 0xff;
  let tamperRejected = false;
  try {
    await crypto.aes256GcmDecrypt({ key, iv, ciphertext: badCt, tag: miniEnc.tag, aad });
  } catch {
    tamperRejected = true;
  }
  let wrongKeyRejected = false;
  try {
    await crypto.aes256GcmDecrypt({
      key: wrongKey,
      iv,
      ciphertext: miniEnc.ciphertext,
      tag: miniEnc.tag,
      aad,
    });
  } catch {
    wrongKeyRejected = true;
  }
  let badAadRejected = false;
  try {
    await crypto.aes256GcmDecrypt({
      key,
      iv,
      ciphertext: miniEnc.ciphertext,
      tag: miniEnc.tag,
      aad: encodeUtf8('WRONG_AAD'),
    });
  } catch {
    badAadRejected = true;
  }
  if (!tamperRejected || !wrongKeyRejected || !badAadRejected) {
    throw new Error('Tamper / wrong-key / AAD negative check failed.');
  }

  // 5. RVBAK2 Chunked Streaming End-to-End Verification (3 chunks)
  const codec = new ChunkedBackupStreamCodec(crypto);
  const streamPlain = new Uint8Array(2 * 1024 * 1024 + 512); // > 2 chunks (1 MiB)
  streamPlain[0] = 0x41;
  streamPlain[streamPlain.length - 1] = 0x5a;
  const streamSha = bytesToHex(await crypto.sha256(streamPlain));

  let off = 0;
  const reader: PlaintextChunkReader = {
    totalBytes: streamPlain.length,
    async readNextChunk(maxBytes) {
      if (off >= streamPlain.length) return null;
      const slice = streamPlain.subarray(off, Math.min(streamPlain.length, off + maxBytes));
      off += slice.length;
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
    createdAtUtc: '2026-12-03T11:30:00.000Z',
    plaintextTotalBytes: streamPlain.length,
    plaintextArchiveSha256Hex: streamSha,
    reader,
    writer,
    passphraseUtf8: encodeUtf8('DeviceStreamPass2026!'),
  });

  let idx = 0;
  const encReader: EncryptedChunkReader = {
    async readHeader() {
      return savedHeader;
    },
    async readNextChunkFrame() {
      return idx < savedFrames.length ? savedFrames[idx++] : null;
    },
  };
  const outParts: Uint8Array[] = [];
  const plainWriter: PlaintextChunkWriter = {
    async writeChunk(b) {
      outParts.push(b);
    },
  };
  await codec.decryptStream({
    reader: encReader,
    writer: plainWriter,
    credentialType: 'PASSPHRASE',
    credentialUtf8: encodeUtf8('DeviceStreamPass2026!'),
    maxSupportedSchemaVersion: 1,
  });
  const totalOut = outParts.reduce((acc, p) => acc + p.length, 0);
  if (
    totalOut !== streamPlain.length ||
    savedFrames.length !== 3 ||
    outParts[0][0] !== 0x41 ||
    outParts[outParts.length - 1][outParts[outParts.length - 1].length - 1] !== 0x5a
  ) {
    throw new Error('RVBAK2 3-chunk stream verification failed.');
  }

  Logger.info(
    'CryptoVerify',
    `Step 7.4 verified: PBKDF2 median=${pbkdf2MedianMs}ms runs=[${pbkdf2RunsMs.join(',')}], 1MB=${aes1MbMbps}, 10MB=${aes10MbMbps}, RVBAK2=PASS`
  );

  return {
    passed: true,
    pbkdf2RunsMs,
    pbkdf2MedianMs,
    aes1MbMbps,
    aes10MbMbps,
    streamingPassed: true,
    vectorParityPassed: true,
  };
}

