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

  async readBytes(path: string): Promise<Uint8Array> {
    const f = new File(path);
    return f.bytes();
  }

  async writeBytesAtomic(path: string, bytes: Uint8Array): Promise<void> {
    const tmp = new File(`${path}.tmp`);
    if (tmp.exists) {
      tmp.delete();
    }
    tmp.create({ intermediates: true, overwrite: true });
    tmp.write(bytes);

    const dest = new File(path);
    if (dest.exists) {
      dest.delete();
    }
    tmp.move(dest);
  }

  async listFilesRecursive(dirPath: string): Promise<string[]> {
    const root = new Directory(dirPath);
    if (!root.exists) {
      return [];
    }
    const results: string[] = [];
    const walk = (dir: Directory, prefix: string) => {
      for (const entry of dir.list()) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry instanceof Directory) {
          walk(entry, rel);
        } else {
          results.push(rel);
        }
      }
    };
    walk(root, '');
    return results;
  }

  async copyDirectoryRecursive(fromDir: string, toDir: string): Promise<void> {
    const relFiles = await this.listFilesRecursive(fromDir);
    await this.ensureDirectory(toDir);
    const normFrom = fromDir.replace(/\/+$/, '');
    const normTo = toDir.replace(/\/+$/, '');
    for (const rel of relFiles) {
      const targetFilePath = `${normTo}/${rel}`;
      const lastSlash = targetFilePath.lastIndexOf('/');
      if (lastSlash > 0) {
        await this.ensureDirectory(targetFilePath.slice(0, lastSlash));
      }
      await this.copyFile(`${normFrom}/${rel}`, targetFilePath);
    }
  }
}
