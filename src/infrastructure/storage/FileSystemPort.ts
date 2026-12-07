export interface FileSystemPort {
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string>;
  writeTextAtomic(path: string, contents: string): Promise<void>;
  copyFile(fromPath: string, toPath: string): Promise<void>;
  deleteFileIfExists(path: string): Promise<void>;
  deleteDirectoryIfExists?(dirPath: string): Promise<void>;
  ensureDirectory(dirPath: string): Promise<void>;
  listFilesRecursive?(dirPath: string): Promise<string[]>;
  copyDirectoryRecursive?(fromDir: string, toDir: string): Promise<void>;
  readBytes?(path: string): Promise<Uint8Array>;
  writeBytesAtomic?(path: string, bytes: Uint8Array): Promise<void>;
}
