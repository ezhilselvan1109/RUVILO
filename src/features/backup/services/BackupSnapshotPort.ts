export interface ExportedPortableSnapshot {
  readonly snapshotFilePath: string;
  readonly snapshotDbKeyHex: string | null;
  readonly sizeBytes: number;
  readonly sha256Hex: string;
}

export interface BackupSnapshotPort {
  getLiveDbPath(): string;
  getAttachmentsRootDir(): string;
  exportConsistentPortableSnapshot(destinationDbPath: string): Promise<ExportedPortableSnapshot>;
  prepareRestoredDatabaseFile(params: {
    extractedDbPath: string;
    snapshotDbKeyHex: string | null;
    destinationDbPath: string;
  }): Promise<void>;
  deleteSidecarFilesIfExists(dbPath: string): Promise<void>;
}
