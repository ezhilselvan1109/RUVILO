import { Directory, File } from 'expo-file-system';
import type { FileSystemPort } from './FileSystemPort';

export class ExpoFileSystemAdapter implements FileSystemPort {
  async exists(path: string): Promise<boolean> {
    const f = new File(path);
    return f.exists;
  }

  async readText(path: string): Promise<string> {
    const f = new File(path);
    return f.text();
  }

  async writeTextAtomic(path: string, contents: string): Promise<void> {
    const tmpPath = `${path}.tmp`;
    const tmpFile = new File(tmpPath);
    if (tmpFile.exists) {
      tmpFile.delete();
    }
    tmpFile.create({ intermediates: true, overwrite: true });
    tmpFile.write(contents, { encoding: 'utf8' });

    const destFile = new File(path);
    if (destFile.exists) {
      destFile.delete();
    }
    tmpFile.move(destFile);
  }

  async copyFile(fromPath: string, toPath: string): Promise<void> {
    const src = new File(fromPath);
    const dst = new File(toPath);
    if (dst.exists) {
      dst.delete();
    }
    src.copy(dst);
  }

  async deleteFileIfExists(path: string): Promise<void> {
    const f = new File(path);
    if (f.exists) {
      f.delete();
    }
  }

  async deleteDirectoryIfExists(dirPath: string): Promise<void> {
    const dir = new Directory(dirPath);
    if (dir.exists) {
      dir.delete();
    }
  }

  async ensureDirectory(dirPath: string): Promise<void> {
    const dir = new Directory(dirPath);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
  }
}
