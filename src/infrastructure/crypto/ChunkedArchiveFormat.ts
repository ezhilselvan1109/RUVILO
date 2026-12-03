import { BackupError, RestoreError, ValidationError } from '@core/errors/AppError';
import {
  APPROVED_GCM_IV_BYTES,
  APPROVED_GCM_TAG_BYTES,
  APPROVED_KDF_ALGORITHM,
  APPROVED_KDF_ITERATIONS,
  APPROVED_KEY_BYTES,
  APPROVED_SALT_BYTES,
  APPROVED_STREAM_CHUNK_BYTES,
  assertApprovedCryptoParameters,
  type NativeCryptoProvider,
} from './CryptoService';

export const STREAM_ARCHIVE_MAGIC = 'RVBAK2';
export const NONCE_PREFIX_BYTES = 8;

export interface WrappedKeySlot {
  readonly slotType: 'PASSPHRASE' | 'RECOVERY_KEY';
  readonly kdfAlg: typeof APPROVED_KDF_ALGORITHM;
  readonly iterations: typeof APPROVED_KDF_ITERATIONS;
  readonly saltHex: string;
  readonly ivHex: string;
  readonly wrappedDekHex: string;
  readonly tagHex: string;
}

export interface StreamArchiveHeader {
  readonly magic: typeof STREAM_ARCHIVE_MAGIC;
  readonly encryptionSchemeVersion: 2;
  readonly schemaVersion: number;
  readonly createdAtUtc: string;
  readonly chunkSizeBytes: number;
  readonly totalChunks: number;
  readonly plaintextTotalBytes: number;
  readonly plaintextArchiveSha256Hex: string;
  readonly noncePrefixHex: string;
  readonly keySlots: readonly WrappedKeySlot[];
}

export interface AuthenticatedChunkFrame {
  readonly chunkIndex: number;
  readonly isFinal: boolean;
  readonly plaintextLength: number;
  readonly ciphertext: Uint8Array;
  readonly tag: Uint8Array;
}

export function serializeChunkFrameBinary(frame: AuthenticatedChunkFrame): Uint8Array {
  const headerLen = 4 + 1 + 4 + 4;
  const total = headerLen + frame.ciphertext.length + frame.tag.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, frame.chunkIndex, false);
  view.setUint8(4, frame.isFinal ? 1 : 0);
  view.setUint32(5, frame.plaintextLength, false);
  view.setUint32(9, frame.ciphertext.length, false);
  out.set(frame.ciphertext, headerLen);
  out.set(frame.tag, headerLen + frame.ciphertext.length);
  return out;
}

export function deriveChunkIv96(noncePrefix8: Uint8Array, chunkIndex: number): Uint8Array {
  if (noncePrefix8.length !== NONCE_PREFIX_BYTES) {
    throw new ValidationError(`Nonce prefix must be ${NONCE_PREFIX_BYTES} bytes.`);
  }
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex > 0xffffffff) {
    throw new ValidationError(`Chunk index out of uint32 range: ${chunkIndex}`);
  }
  const iv = new Uint8Array(APPROVED_GCM_IV_BYTES);
  iv.set(noncePrefix8, 0);
  const view = new DataView(iv.buffer, iv.byteOffset, iv.byteLength);
  view.setUint32(NONCE_PREFIX_BYTES, chunkIndex, false);
  return iv;
}

export function buildChunkAad(
  headerDigest32: Uint8Array,
  chunkIndex: number,
  isFinal: boolean,
  plaintextLength: number
): Uint8Array {
  if (headerDigest32.length !== 32) {
    throw new ValidationError('Header SHA-256 digest must be 32 bytes.');
  }
  const aad = new Uint8Array(32 + 4 + 1 + 4);
  aad.set(headerDigest32, 0);
  const view = new DataView(aad.buffer, aad.byteOffset, aad.byteLength);
  view.setUint32(32, chunkIndex, false);
  view.setUint8(36, isFinal ? 1 : 0);
  view.setUint32(37, plaintextLength, false);
  return aad;
}

export function serializeHeaderForAad(headerWithoutSlots: Omit<StreamArchiveHeader, 'keySlots'>): Uint8Array {
  const canonical = JSON.stringify({
    magic: headerWithoutSlots.magic,
    encryptionSchemeVersion: headerWithoutSlots.encryptionSchemeVersion,
    schemaVersion: headerWithoutSlots.schemaVersion,
    createdAtUtc: headerWithoutSlots.createdAtUtc,
    chunkSizeBytes: headerWithoutSlots.chunkSizeBytes,
    totalChunks: headerWithoutSlots.totalChunks,
    plaintextTotalBytes: headerWithoutSlots.plaintextTotalBytes,
    plaintextArchiveSha256Hex: headerWithoutSlots.plaintextArchiveSha256Hex,
    noncePrefixHex: headerWithoutSlots.noncePrefixHex,
  });
  return encodeUtf8(canonical);
}

export function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0xd800 || code >= 0xe000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      i++;
      code = 0x10000 + (((code & 0x3ff) << 10) | (text.charCodeAt(i) & 0x3ff));
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

export function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, '0');
  }
  return s;
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new ValidationError('Invalid hex string.');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export interface PlaintextChunkReader {
  readonly totalBytes: number;
  readNextChunk(maxBytes: number): Promise<Uint8Array | null>;
}

export interface EncryptedChunkWriter {
  writeHeader(header: StreamArchiveHeader): Promise<void>;
  writeChunkFrame(frame: AuthenticatedChunkFrame): Promise<void>;
}

export interface EncryptedChunkReader {
  readHeader(): Promise<StreamArchiveHeader>;
  readNextChunkFrame(): Promise<AuthenticatedChunkFrame | null>;
}

export interface PlaintextChunkWriter {
  writeChunk(bytes: Uint8Array): Promise<void>;
}

/**
 * Streaming AES-256-GCM archive encryptor/decryptor (`RVBAK_V2`) preventing
 * full-archive memory duplication for multi-megabyte backups (Step 7.3 mitigation).
 */
export class ChunkedBackupStreamCodec {
  constructor(private readonly crypto: NativeCryptoProvider) {}

  async encryptStream(params: {
    schemaVersion: number;
    createdAtUtc: string;
    plaintextTotalBytes: number;
    plaintextArchiveSha256Hex: string;
    reader: PlaintextChunkReader;
    writer: EncryptedChunkWriter;
    passphraseUtf8: Uint8Array;
    recoveryKeyUtf8?: Uint8Array;
    chunkSizeBytes?: number;
  }): Promise<StreamArchiveHeader> {
    const chunkSizeBytes = params.chunkSizeBytes ?? APPROVED_STREAM_CHUNK_BYTES;
    if (chunkSizeBytes < 1024 || chunkSizeBytes > 4 * 1024 * 1024) {
      throw new BackupError(`Invalid chunkSizeBytes: ${chunkSizeBytes}`);
    }
    const dek = await this.crypto.randomBytes(APPROVED_KEY_BYTES);
    const noncePrefix = await this.crypto.randomBytes(NONCE_PREFIX_BYTES);
    const totalChunks = Math.max(1, Math.ceil(params.plaintextTotalBytes / chunkSizeBytes));

    const baseHeader: Omit<StreamArchiveHeader, 'keySlots'> = {
      magic: STREAM_ARCHIVE_MAGIC,
      encryptionSchemeVersion: 2,
      schemaVersion: params.schemaVersion,
      createdAtUtc: params.createdAtUtc,
      chunkSizeBytes,
      totalChunks,
      plaintextTotalBytes: params.plaintextTotalBytes,
      plaintextArchiveSha256Hex: params.plaintextArchiveSha256Hex,
      noncePrefixHex: bytesToHex(noncePrefix),
    };
    const headerAadBytes = serializeHeaderForAad(baseHeader);
    const headerDigest = await this.crypto.sha256(headerAadBytes);

    const keySlots: WrappedKeySlot[] = [
      await this.wrapDekSlot('PASSPHRASE', params.passphraseUtf8, dek, headerDigest),
    ];
    if (params.recoveryKeyUtf8) {
      keySlots.push(
        await this.wrapDekSlot('RECOVERY_KEY', params.recoveryKeyUtf8, dek, headerDigest)
      );
    }

    const fullHeader: StreamArchiveHeader = { ...baseHeader, keySlots };
    await params.writer.writeHeader(fullHeader);

    let chunkIndex = 0;
    let totalWritten = 0;
    while (true) {
      const chunk = await params.reader.readNextChunk(chunkSizeBytes);
      if (chunk === null) {
        if (chunkIndex === 0 && params.plaintextTotalBytes === 0) {
          const empty = new Uint8Array(0);
          const iv = deriveChunkIv96(noncePrefix, 0);
          const aad = buildChunkAad(headerDigest, 0, true, 0);
          const sealed = await this.crypto.aes256GcmEncrypt({ key: dek, iv, plaintext: empty, aad });
          await params.writer.writeChunkFrame({
            chunkIndex: 0,
            isFinal: true,
            plaintextLength: 0,
            ciphertext: sealed.ciphertext,
            tag: sealed.tag,
          });
          chunkIndex = 1;
        }
        break;
      }
      totalWritten += chunk.length;
      const isFinal = totalWritten >= params.plaintextTotalBytes || chunkIndex === totalChunks - 1;
      const iv = deriveChunkIv96(noncePrefix, chunkIndex);
      const aad = buildChunkAad(headerDigest, chunkIndex, isFinal, chunk.length);
      const sealed = await this.crypto.aes256GcmEncrypt({
        key: dek,
        iv,
        plaintext: chunk,
        aad,
      });
      await params.writer.writeChunkFrame({
        chunkIndex,
        isFinal,
        plaintextLength: chunk.length,
        ciphertext: sealed.ciphertext,
        tag: sealed.tag,
      });
      chunkIndex++;
    }

    if (totalWritten !== params.plaintextTotalBytes || chunkIndex !== totalChunks) {
      throw new BackupError(
        `Streamed byte/chunk mismatch during encryption (wrote ${totalWritten}/${params.plaintextTotalBytes} bytes, ${chunkIndex}/${totalChunks} chunks).`
      );
    }
    return fullHeader;
  }

  async decryptStream(params: {
    reader: EncryptedChunkReader;
    writer: PlaintextChunkWriter;
    credentialType: 'PASSPHRASE' | 'RECOVERY_KEY';
    credentialUtf8: Uint8Array;
    maxSupportedSchemaVersion: number;
  }): Promise<StreamArchiveHeader> {
    const header = await params.reader.readHeader();
    if (header.magic !== STREAM_ARCHIVE_MAGIC || header.encryptionSchemeVersion !== 2) {
      throw new RestoreError('Unrecognized or unsupported encrypted backup archive header.');
    }
    if (header.schemaVersion > params.maxSupportedSchemaVersion) {
      throw new RestoreError(
        `Backup schema v${header.schemaVersion} is newer than app schema v${params.maxSupportedSchemaVersion}. Update RUVILO before restoring.`
      );
    }

    const headerAadBytes = serializeHeaderForAad(header);
    const headerDigest = await this.crypto.sha256(headerAadBytes);
    const slot = header.keySlots.find((s) => s.slotType === params.credentialType);
    if (!slot) {
      throw new RestoreError(`Backup archive does not contain a ${params.credentialType} key slot.`);
    }
    assertApprovedCryptoParameters({
      iterations: slot.iterations,
      saltLength: hexToBytes(slot.saltHex).length,
      ivLength: hexToBytes(slot.ivHex).length,
      tagLength: hexToBytes(slot.tagHex).length,
    });

    const kek = await this.crypto.pbkdf2HmacSha256(
      params.credentialUtf8,
      hexToBytes(slot.saltHex),
      slot.iterations,
      APPROVED_KEY_BYTES
    );
    let dek: Uint8Array;
    try {
      dek = await this.crypto.aes256GcmDecrypt({
        key: kek,
        iv: hexToBytes(slot.ivHex),
        ciphertext: hexToBytes(slot.wrappedDekHex),
        tag: hexToBytes(slot.tagHex),
        aad: headerDigest,
      });
    } catch {
      throw new RestoreError('Invalid recovery credential or corrupted archive key slot.');
    }

    const noncePrefix = hexToBytes(header.noncePrefixHex);
    let expectedIndex = 0;
    let totalPlainBytes = 0;
    let sawFinal = false;

    while (true) {
      const frame = await params.reader.readNextChunkFrame();
      if (!frame) break;
      if (sawFinal) {
        throw new RestoreError('Trailing data detected after final authenticated backup chunk.');
      }
      if (frame.chunkIndex !== expectedIndex) {
        throw new RestoreError(
          `Chunk sequence mismatch: expected ${expectedIndex}, received ${frame.chunkIndex}.`
        );
      }
      if (frame.tag.length !== APPROVED_GCM_TAG_BYTES) {
        throw new RestoreError('Invalid GCM authentication tag length in chunk.');
      }

      const iv = deriveChunkIv96(noncePrefix, frame.chunkIndex);
      const aad = buildChunkAad(headerDigest, frame.chunkIndex, frame.isFinal, frame.plaintextLength);
      const plainChunk = await this.crypto.aes256GcmDecrypt({
        key: dek,
        iv,
        ciphertext: frame.ciphertext,
        tag: frame.tag,
        aad,
      });
      if (plainChunk.length !== frame.plaintextLength) {
        throw new RestoreError('Decrypted chunk byte length mismatch.');
      }
      await params.writer.writeChunk(plainChunk);
      totalPlainBytes += plainChunk.length;
      expectedIndex++;
      if (frame.isFinal) {
        sawFinal = true;
      }
    }

    if (!sawFinal || expectedIndex !== header.totalChunks || totalPlainBytes !== header.plaintextTotalBytes) {
      throw new RestoreError(
        `Truncated backup stream (chunks=${expectedIndex}/${header.totalChunks}, bytes=${totalPlainBytes}/${header.plaintextTotalBytes}, sawFinal=${sawFinal}).`
      );
    }

    return header;
  }

  private async wrapDekSlot(
    slotType: 'PASSPHRASE' | 'RECOVERY_KEY',
    credentialUtf8: Uint8Array,
    dek: Uint8Array,
    headerDigest: Uint8Array
  ): Promise<WrappedKeySlot> {
    const salt = await this.crypto.randomBytes(APPROVED_SALT_BYTES);
    const iv = await this.crypto.randomBytes(APPROVED_GCM_IV_BYTES);
    const kek = await this.crypto.pbkdf2HmacSha256(
      credentialUtf8,
      salt,
      APPROVED_KDF_ITERATIONS,
      APPROVED_KEY_BYTES
    );
    const sealed = await this.crypto.aes256GcmEncrypt({
      key: kek,
      iv,
      plaintext: dek,
      aad: headerDigest,
    });
    return {
      slotType,
      kdfAlg: APPROVED_KDF_ALGORITHM,
      iterations: APPROVED_KDF_ITERATIONS,
      saltHex: bytesToHex(salt),
      ivHex: bytesToHex(iv),
      wrappedDekHex: bytesToHex(sealed.ciphertext),
      tagHex: bytesToHex(sealed.tag),
    };
  }
}
