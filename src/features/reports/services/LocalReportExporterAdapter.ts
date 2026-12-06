import { Directory, File } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { DomainRuleError } from '@core/errors/AppError';
import { Logger } from '@core/logging/Logger';
import type {
  ReportFileExporterPort,
  ReportSaveDeviceResult,
} from './ReportFileExporterPort';

const DEFAULT_STALE_EXPORT_AGE_MS = 10 * 60 * 1000;

function normalizeDirUri(dirUri: string): string {
  return dirUri.endsWith('/') ? dirUri : `${dirUri}/`;
}

function isPickerCancellationError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  return msg.includes('cancelled') || msg.includes('canceled');
}

/**
 * Offline Android implementation of `ReportFileExporterPort` backed by Expo SDK 55
 * `File`/`Directory`, `expo-print` (WebView-to-PDF), and `expo-sharing` (`FileProvider`).
 *
 * Stages temporary artifacts solely in `cacheRootUri/ruvilo_exports/` and sweeps them
 * deterministically without touching persistent business databases or `Logger` ledger data.
 */
export class LocalReportExporterAdapter implements ReportFileExporterPort {
  private readonly exportCacheDirUri: string;

  constructor(cacheRootUri: string) {
    this.exportCacheDirUri = `${normalizeDirUri(cacheRootUri)}ruvilo_exports/`;
  }

  private ensureExportDir(): Directory {
    const dir = new Directory(this.exportCacheDirUri);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    return dir;
  }

  async writeCsvToTempFile(params: { fileName: string; csvContent: string }): Promise<string> {
    this.ensureExportDir();
    const target = new File(`${this.exportCacheDirUri}${params.fileName}`);
    if (target.exists) {
      target.delete();
    }
    target.create({ intermediates: true, overwrite: true });
    target.write(params.csvContent, { encoding: 'utf8' });
    return target.uri;
  }

  async renderHtmlToTempPdf(params: { fileName: string; htmlContent: string }): Promise<string> {
    this.ensureExportDir();
    const printed = await Print.printToFileAsync({
      html: params.htmlContent,
      base64: false,
    });
    if (!printed?.uri) {
      throw new DomainRuleError('Offline PDF renderer did not return an output file.');
    }

    const rawPdfFile = new File(printed.uri);
    const stagedPdfFile = new File(`${this.exportCacheDirUri}${params.fileName}`);
    if (stagedPdfFile.exists) {
      stagedPdfFile.delete();
    }

    try {
      rawPdfFile.copy(stagedPdfFile);
      return stagedPdfFile.uri;
    } finally {
      try {
        if (rawPdfFile.exists && rawPdfFile.uri !== stagedPdfFile.uri) {
          rawPdfFile.delete();
        }
      } catch (cleanupErr) {
        Logger.warn('ReportExport', 'Unable to delete raw print temp PDF.', {
          error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
        });
      }
    }
  }

  async shareExportFile(params: {
    fileUri: string;
    fileName: string;
    mimeType: string;
    dialogTitle: string;
  }): Promise<void> {
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      throw new DomainRuleError('Android Share Sheet is unavailable on this device.');
    }
    await Sharing.shareAsync(params.fileUri, {
      mimeType: params.mimeType,
      dialogTitle: params.dialogTitle,
    });
  }

  async saveExportFileToDevice(params: {
    sourceFileUri: string;
    fileName: string;
    mimeType: string;
  }): Promise<ReportSaveDeviceResult> {
    let pickedDirectory: Directory;
    try {
      pickedDirectory = await Directory.pickDirectoryAsync();
    } catch (err) {
      if (isPickerCancellationError(err)) {
        return { status: 'CANCELLED' };
      }
      throw err;
    }

    const sourceFile = new File(params.sourceFileUri);
    const payload = await sourceFile.bytes();
    const destinationFile = pickedDirectory.createFile(params.fileName, params.mimeType);
    destinationFile.write(payload);

    return {
      status: 'SAVED',
      destinationUri: destinationFile.uri,
    };
  }

  async cleanupTempExportFile(fileUri: string): Promise<void> {
    if (!fileUri) {
      return;
    }
    try {
      const f = new File(fileUri);
      if (f.exists) {
        f.delete();
      }
    } catch (err) {
      Logger.warn('ReportExport', 'Failed to delete staged export temp file.', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async cleanupStaleReportExports(maxAgeMs = DEFAULT_STALE_EXPORT_AGE_MS): Promise<number> {
    try {
      const dir = new Directory(this.exportCacheDirUri);
      if (!dir.exists) {
        return 0;
      }
      const cutoffMs = Date.now() - Math.max(0, maxAgeMs);
      let deletedCount = 0;

      for (const entry of dir.list()) {
        if (entry instanceof File) {
          const modified = entry.modificationTime;
          if (modified === null || modified <= cutoffMs) {
            entry.delete();
            deletedCount += 1;
          }
        }
      }
      return deletedCount;
    } catch (err) {
      Logger.warn('ReportExport', 'Unable to sweep stale report export cache.', {
        error: err instanceof Error ? err.message : String(err),
      });
      return 0;
    }
  }
}
