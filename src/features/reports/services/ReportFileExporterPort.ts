export type ReportExportFormat = 'CSV' | 'PDF';
export type ReportExportDelivery = 'SHARE_SHEET' | 'SAVE_TO_DOWNLOADS';

export type ReportSaveDeviceResult =
  | {
      readonly status: 'SAVED';
      readonly destinationUri: string;
    }
  | {
      readonly status: 'CANCELLED';
    };

export interface ReportFileExporterPort {
  writeCsvToTempFile(params: { fileName: string; csvContent: string }): Promise<string>;
  renderHtmlToTempPdf(params: { fileName: string; htmlContent: string }): Promise<string>;
  shareExportFile(params: {
    fileUri: string;
    fileName: string;
    mimeType: string;
    dialogTitle: string;
  }): Promise<void>;
  saveExportFileToDevice(params: {
    sourceFileUri: string;
    fileName: string;
    mimeType: string;
  }): Promise<ReportSaveDeviceResult>;
  cleanupTempExportFile(fileUri: string): Promise<void>;
  cleanupStaleReportExports(maxAgeMs?: number): Promise<number>;
}
