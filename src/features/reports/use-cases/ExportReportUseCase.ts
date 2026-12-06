import { TenantIsolationError } from '@core/errors/AppError';
import { Logger } from '@core/logging/Logger';
import { SessionGuard } from '@core/session/SessionGuard';
import {
  buildReportExportFilename,
  buildReportHtmlDocument,
  formatReportToCsv,
  type AnyExportableReport,
} from '../domain/reportExportFormatter';
import type {
  ReportExportDelivery,
  ReportExportFormat,
  ReportFileExporterPort,
} from '../services/ReportFileExporterPort';

export interface ExportReportRequest {
  readonly report: AnyExportableReport;
  readonly format: ReportExportFormat;
  readonly delivery: ReportExportDelivery;
  readonly generatedAtIso?: string;
}

export type ExportReportResult =
  | {
      readonly status: 'SHARED';
      readonly format: ReportExportFormat;
      readonly delivery: 'SHARE_SHEET';
      readonly fileName: string;
      readonly staleCleanedCount: number;
    }
  | {
      readonly status: 'SAVED_TO_DEVICE';
      readonly format: ReportExportFormat;
      readonly delivery: 'SAVE_TO_DOWNLOADS';
      readonly fileName: string;
      readonly destinationUri: string;
      readonly staleCleanedCount: number;
    }
  | {
      readonly status: 'CANCELLED';
      readonly format: ReportExportFormat;
      readonly delivery: 'SAVE_TO_DOWNLOADS';
      readonly fileName: string;
      readonly staleCleanedCount: number;
    };

function buildTimestampTag(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return 'EXPORT';
  }
  const yyyy = String(d.getUTCFullYear());
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}_${hh}${mi}${ss}`;
}

function assertAuthorizedReportForExport(report: AnyExportableReport): void {
  const activeOwnerId = SessionGuard.requireOwnerId();
  if (report.reportType === 'OWNER_CONSOLIDATED') {
    if (report.ownerId !== activeOwnerId) {
      throw new TenantIsolationError(
        'Cannot export consolidated report belonging to another owner.'
      );
    }
    return;
  }

  const activeScope = SessionGuard.requireTenantScope();
  if (
    report.scope.ownerId !== activeScope.ownerId ||
    report.scope.businessId !== activeScope.businessId
  ) {
    throw new TenantIsolationError(
      'Cannot export business report outside the active authenticated workspace.'
    );
  }
}

/**
 * Generates offline CSV or HTML/PDF exports from typed report results (`SCR-22` / `SCR-23`),
 * delivers via Share Sheet (`W4-F11-Q2`) or Android SAF Save-to-Downloads, guarantees temp-file
 * cleanup in `finally`, and logs strictly non-sensitive operational metadata (`OD-007`/`OD-009`).
 */
export class ExportReportUseCase {
  constructor(private readonly exporter: ReportFileExporterPort) {}

  async cleanupStaleExports(maxAgeMs?: number): Promise<number> {
    SessionGuard.requireOwnerId();
    return this.exporter.cleanupStaleReportExports(maxAgeMs);
  }

  async execute(request: ExportReportRequest): Promise<ExportReportResult> {
    assertAuthorizedReportForExport(request.report);

    const generatedAtIso = request.generatedAtIso ?? new Date().toISOString();
    const isConsolidated = request.report.reportType === 'OWNER_CONSOLIDATED';
    const scopeLabel = isConsolidated
      ? request.report.ownerName
      : request.report.scope.businessName;
    const dateRange = isConsolidated ? request.report.dateRange : request.report.scope.dateRange;
    const extension = request.format === 'CSV' ? 'csv' : 'pdf';
    const mimeType = request.format === 'CSV' ? 'text/csv' : 'application/pdf';

    const fileName = buildReportExportFilename({
      scopeLabel,
      reportType: request.report.reportType,
      startDate: dateRange.startDate,
      endDate: dateRange.endDate,
      extension,
      timestampTag: buildTimestampTag(generatedAtIso),
    });

    const staleCleanedCount = await this.exporter.cleanupStaleReportExports();
    let stagedUri: string | null = null;

    try {
      if (request.format === 'CSV') {
        const csvContent = formatReportToCsv(request.report, {
          includeBom: true,
          generatedAtIso,
        });
        stagedUri = await this.exporter.writeCsvToTempFile({ fileName, csvContent });
      } else {
        const htmlContent = buildReportHtmlDocument(request.report, { generatedAtIso });
        stagedUri = await this.exporter.renderHtmlToTempPdf({ fileName, htmlContent });
      }

      if (request.delivery === 'SHARE_SHEET') {
        await this.exporter.shareExportFile({
          fileUri: stagedUri,
          fileName,
          mimeType,
          dialogTitle: `Share RUVILO ${request.report.reportType.replace(/_/g, ' ')} Report`,
        });
        Logger.info('ReportExport', 'Shared offline report export.', {
          reportType: request.report.reportType,
          format: request.format,
          delivery: request.delivery,
        });
        return {
          status: 'SHARED',
          format: request.format,
          delivery: 'SHARE_SHEET',
          fileName,
          staleCleanedCount,
        };
      }

      const saveOutcome = await this.exporter.saveExportFileToDevice({
        sourceFileUri: stagedUri,
        fileName,
        mimeType,
      });

      if (saveOutcome.status === 'CANCELLED') {
        Logger.info('ReportExport', 'User cancelled report Save-to-Device picker.', {
          reportType: request.report.reportType,
          format: request.format,
        });
        return {
          status: 'CANCELLED',
          format: request.format,
          delivery: 'SAVE_TO_DOWNLOADS',
          fileName,
          staleCleanedCount,
        };
      }

      Logger.info('ReportExport', 'Saved offline report export to user-selected folder.', {
        reportType: request.report.reportType,
        format: request.format,
        delivery: request.delivery,
      });
      return {
        status: 'SAVED_TO_DEVICE',
        format: request.format,
        delivery: 'SAVE_TO_DOWNLOADS',
        fileName,
        destinationUri: saveOutcome.destinationUri,
        staleCleanedCount,
      };
    } finally {
      if (stagedUri) {
        await this.exporter.cleanupTempExportFile(stagedUri);
      }
    }
  }
}
