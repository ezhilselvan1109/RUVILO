import { File } from 'expo-file-system';
import {
  ExpoFileEncryptedChunkReader,
  ExpoFileEncryptedChunkWriter,
  ExpoFilePlaintextChunkReader,
} from '@infra/crypto/FileChunkedStreamAdapters';
import type { BackupPipelineIoAdapter } from '../use-cases/RunBackupPipeline';

export class ExpoBackupPipelineIoAdapter implements BackupPipelineIoAdapter {
  async readBytes(filePath: string): Promise<Uint8Array> {
    const f = new File(filePath);
    return f.bytes();
  }

  async writeBytes(filePath: string, bytes: Uint8Array): Promise<void> {
    const f = new File(filePath);
    if (f.exists) {
      f.delete();
    }
    f.create({ intermediates: true, overwrite: true });
    f.write(bytes);
  }

  async getFileSize(filePath: string): Promise<number> {
    const f = new File(filePath);
    if (!f.exists) return 0;
    return f.size ?? 0;
  }

  createPlaintextReader(filePath: string, totalBytes: number) {
    return new ExpoFilePlaintextChunkReader(filePath, totalBytes);
  }

  createEncryptedWriter(filePath: string) {
    return new ExpoFileEncryptedChunkWriter(filePath);
  }

  createEncryptedReader(filePath: string) {
    return new ExpoFileEncryptedChunkReader(filePath);
  }
}
