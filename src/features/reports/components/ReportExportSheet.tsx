import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import type { AnyExportableReport } from '@features/reports/domain/reportExportFormatter';
import type {
  ReportExportDelivery,
  ReportExportFormat,
} from '@features/reports/services/ReportFileExporterPort';
import type { ExportReportResult } from '@features/reports/use-cases/ExportReportUseCase';
import {
  AppButton,
  BottomSheetModal,
  SegmentedControl,
  StateBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export interface ReportExportSheetProps {
  visible: boolean;
  report: AnyExportableReport | null;
  onClose: () => void;
  onExportCompleted: (result: ExportReportResult) => void;
}

export function ReportExportSheet({
  visible,
  report,
  onClose,
  onExportCompleted,
}: ReportExportSheetProps) {
  const { tokens } = useAppTheme();
  const [format, setFormat] = useState<ReportExportFormat>('PDF');
  const [delivery, setDelivery] = useState<ReportExportDelivery>('SHARE_SHEET');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirmExport = async () => {
    if (!report || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await getAppContainer().exportReport.execute({
        report,
        format,
        delivery,
      });
      onExportCompleted(result);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete offline report export.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheetModal
      visible={visible}
      onClose={submitting ? () => undefined : onClose}
      title="Export Offline Report"
      subtitle="Generates locally with zero network dependency; closed months stay unchanged."
      testID="report-export-sheet"
    >
      <View style={{ gap: tokens.spacing.md }}>
        {errorMsg ? (
          <StateBanner
            kind="error"
            title="Export Failed"
            description={errorMsg}
            testID="report-export-error-banner"
          />
        ) : null}

        <View style={{ gap: tokens.spacing.xs }}>
          <Text
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.caption.fontSize,
              fontWeight: tokens.typography.labelMd.fontWeight,
            }}
          >
            Export Format
          </Text>
          <SegmentedControl<ReportExportFormat>
            testID="report-export-format-control"
            value={format}
            disabled={submitting}
            onChange={setFormat}
            options={[
              { label: 'PDF Report', value: 'PDF', testID: 'report-export-format-pdf' },
              { label: 'CSV Spreadsheet', value: 'CSV', testID: 'report-export-format-csv' },
            ]}
          />
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.caption.fontSize,
              fontWeight: tokens.typography.labelMd.fontWeight,
            }}
          >
            Delivery Channel (Android Offline)
          </Text>
          <SegmentedControl<ReportExportDelivery>
            testID="report-export-delivery-control"
            value={delivery}
            disabled={submitting}
            onChange={setDelivery}
            options={[
              { label: 'Share Sheet', value: 'SHARE_SHEET', testID: 'report-export-delivery-share' },
              {
                label: 'Save to Downloads',
                value: 'SAVE_TO_DOWNLOADS',
                testID: 'report-export-delivery-save',
              },
            ]}
          />
        </View>

        <StateBanner
          kind="info"
          title={format === 'CSV' ? 'RFC 4180 CSV + Formula Guard' : 'Offline A4 PDF Summary'}
          description={
            format === 'CSV'
              ? 'Includes UTF-8 BOM for ₹/Tamil rendering and protects formula-triggering fields.'
              : 'Uses offline WebView-to-PDF rendering and clears temporary cache files automatically.'
          }
        />

        <View style={styles.footerRow}>
          <View style={styles.footerBtn}>
            <AppButton
              title="Cancel"
              variant="secondary"
              disabled={submitting}
              onPress={onClose}
              testID="report-export-cancel-btn"
            />
          </View>
          <View style={styles.footerBtn}>
            <AppButton
              title={
                submitting
                  ? 'Exporting…'
                  : delivery === 'SHARE_SHEET'
                    ? `Share ${format}`
                    : `Save ${format}`
              }
              variant="primary"
              loading={submitting}
              disabled={!report || submitting}
              onPress={() => {
                void handleConfirmExport();
              }}
              testID="report-export-confirm-btn"
            />
          </View>
        </View>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  footerRow: {
    flexDirection: 'row',
    gap: 12,
  },
  footerBtn: {
    flex: 1,
  },
});
