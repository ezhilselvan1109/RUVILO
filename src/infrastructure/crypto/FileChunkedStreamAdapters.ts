import { File, type FileHandle } from 'expo-file-system';
import { BackupError, RestoreError } from '@core/errors/AppError';
import {
  APPROVED_GCM_TAG_BYTES,
  APPROVED_STREAM_CHUNK_BYTES,
} from './CryptoService';
import {
  encodeUtf8,
  serializeChunkFrameBinary,
  type AuthenticatedChunkFrame,
  type EncryptedChunkReader,
  type EncryptedChunkWriter,
  type PlaintextChunkReader,
  type PlaintextChunkWriter,
  type StreamArchiveHeader,
} from './ChunkedArchiveFormat';

export function decodeUtf8Bytes(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(bytes);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i]);
  }
  return s;
}

export class ExpoFilePlaintextChunkReader implements PlaintextChunkReader {
  private handle: FileHandle | null = null;
  private readSoFar = 0;

  constructor(
    private readonly fileUri: string,
    readonly totalBytes: number
  ) {}

  async readNextChunk(maxBytes = APPROVED_STREAM_CHUNK_BYTES): Promise<Uint8Array | null> {
    if (this.readSoFar >= this.totalBytes) {
      this.close();
      return null;
    }
    if (!this.handle) {
      const f = new File(this.fileUri);
      this.handle = f.open();
    }
    const remaining = this.totalBytes - this.readSoFar;
    const toRead = Math.min(maxBytes, remaining);
    const bytes = this.handle.readBytes(toRead);
    this.readSoFar += bytes.length;
    if (bytes.length === 0) {
      this.close();
      return null;
    }
    if (this.readSoFar >= this.totalBytes) {
      this.close();
    }
    return bytes;
  }

  close(): void {
    if (this.handle) {
      this.handle.close();
      this.handle = null;
    }
  }
}

export class ExpoFileEncryptedChunkWriter implements EncryptedChunkWriter {
  private handle: FileHandle | null = null;

  constructor(private readonly destUri: string) {}

  private ensureOpen(): FileHandle {
    if (!this.handle) {
      const f = new File(this.destUri);
      if (f.exists) f.delete();
      f.create({ intermediates: true, overwrite: true });
      this.handle = f.open();
    }
    return this.handle;
  }

  async writeHeader(header: StreamArchiveHeader): Promise<void> {
    const h = this.ensureOpen();
    const headerJsonBytes = encodeUtf8(JSON.stringify(header));
    if (headerJsonBytes.length > 1024 * 1024) {
      throw new BackupError('Encrypted archive header exceeds 1 MiB limit.');
    }
    const lenPrefix = new Uint8Array(4);
    new DataView(lenPrefix.buffer).setUint32(0, headerJsonBytes.length, false);
    h.writeBytes(lenPrefix);
    h.writeBytes(headerJsonBytes);
  }

  async writeChunkFrame(frame: AuthenticatedChunkFrame): Promise<void> {
    const h = this.ensureOpen();
    h.writeBytes(serializeChunkFrameBinary(frame));
  }

  close(): void {
    if (this.handle) {
      this.handle.close();
      this.handle = null;
    }
  }
}

export class ExpoFileEncryptedChunkReader implements EncryptedChunkReader {
  private handle: FileHandle | null = null;
  private cachedSize = 0;

  constructor(private readonly fileUri: string) {}

  private ensureOpen(): FileHandle {
    if (!this.handle) {
      const f = new File(this.fileUri);
      if (!f.exists) {
        throw new RestoreError(`Encrypted backup file not found: ${this.fileUri}`);
      }
      this.cachedSize = f.size ?? 0;
      this.handle = f.open();
    }
    return this.handle;
  }

  async readHeader(): Promise<StreamArchiveHeader> {
    const h = this.ensureOpen();
    const lenBytes = h.readBytes(4);
    if (lenBytes.length !== 4) {
      throw new RestoreError('Truncated RVBAK2 header length prefix.');
    }
    const headerLen = new DataView(lenBytes.buffer, lenBytes.byteOffset, 4).getUint32(0, false);
    if (headerLen <= 0 || headerLen > 1024 * 1024) {
      throw new RestoreError(`Invalid RVBAK2 header length: ${headerLen}`);
    }
    const jsonBytes = h.readBytes(headerLen);
    if (jsonBytes.length !== headerLen) {
      throw new RestoreError('Truncated RVBAK2 header JSON.');
    }
    return JSON.parse(decodeUtf8Bytes(jsonBytes)) as StreamArchiveHeader;
  }

  async readNextChunkFrame(): Promise<AuthenticatedChunkFrame | null> {
    const h = this.ensureOpen();
    const offset = h.offset ?? 0;
    if (offset >= this.cachedSize) {
      this.close();
      return null;
    }
    const meta = h.readBytes(13);
    if (meta.length === 0) {
      this.close();
      return null;
    }
    if (meta.length !== 13) {
      throw new RestoreError('Truncated RVBAK2 chunk header.');
    }
    const view = new DataView(meta.buffer, meta.byteOffset, 13);
    const chunkIndex = view.getUint32(0, false);
    const isFinal = view.getUint8(4) === 1;
    const plaintextLength = view.getUint32(5, false);
    const ciphertextLength = view.getUint32(9, false);
    if (ciphertextLength > 8 * 1024 * 1024) {
      throw new RestoreError(`Suspicious RVBAK2 chunk length: ${ciphertextLength}`);
    }
    const ciphertext = h.readBytes(ciphertextLength);
    if (ciphertext.length !== ciphertextLength) {
      throw new RestoreError('Truncated RVBAK2 chunk ciphertext.');
    }
    const tag = h.readBytes(APPROVED_GCM_TAG_BYTES);
    if (tag.length !== APPROVED_GCM_TAG_BYTES) {
      throw new RestoreError('Truncated RVBAK2 chunk authentication tag.');
    }
    return {
      chunkIndex,
      isFinal,
      plaintextLength,
      ciphertext,
      tag,
    };
  }

  close(): void {
    if (this.handle) {
      this.handle.close();
      this.handle = null;
    }
  }
}

export class ExpoFilePlaintextChunkWriter implements PlaintextChunkWriter {
  private handle: FileHandle | null = null;

  constructor(private readonly destUri: string) {}

  async writeChunk(bytes: Uint8Array): Promise<void> {
    if (!this.handle) {
      const f = new File(this.destUri);
      if (f.exists) f.delete();
      f.create({ intermediates: true, overwrite: true });
      this.handle = f.open();
    }
    this.handle.writeBytes(bytes);
  }

  close(): void {
    if (this.handle) {
      this.handle.close();
      this.handle = null;
    }
  }
}
