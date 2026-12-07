import { useCallback, useEffect, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { inspectRecoveryBootDiagnostics } from '@app/container';
import { redactText } from '@core/logging/Logger';
import {
  AppButton,
  GradientHeader,
  KeyValueRow,
  ListCard,
  PageSurface,
  SectionHeader,
  StateBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export interface RestoreRecoveryDiagnosticScreenProps {
  errorMessage: string | null;
  onRetryInitialization: () => void;
  onOpenDriveRestore?: () => void;
  onDismiss?: () => void;
}

interface RecoveryBootDiagnostics {
  hasPendingRestoreMarker: boolean;
  safetyCopyExists: boolean;
  safetyDirPath: string | null;
  startedAtUtc: string | null;
  targetArchiveName: string | null;
}

export function RestoreRecoveryDiagnosticScreen({
  errorMessage,
  onRetryInitialization,
  onOpenDriveRestore,
  onDismiss,
}: RestoreRecoveryDiagnosticScreenProps) {
  const { tokens } = useAppTheme();
  const [diag, setDiag] = useState<RecoveryBootDiagnostics | null>(null);

  const loadDiagnostics = useCallback(async () => {
    const next = await inspectRecoveryBootDiagnostics();
    setDiag(next);
  }, []);

  useEffect(() => {
    loadDiagnostics().catch(() => undefined);
  }, [loadDiagnostics]);

  const sanitizedError = errorMessage
    ? redactText(errorMessage)
    : 'No startup initialization error reported.';

  const handleExportRedactedDiagnostics = async () => {
    const lines = [
      'RUVILO Safe Startup & Recovery Diagnostics (Redacted)',
      `Pending Restore Marker: ${diag?.hasPendingRestoreMarker ? 'YES' : 'NO'}`,
      `Verified Safety Copy Available: ${diag?.safetyCopyExists ? 'YES' : 'NO'}`,
      `Target Archive: ${diag?.targetArchiveName ? redactText(diag.targetArchiveName) : 'None'}`,
      `Started At UTC: ${diag?.startedAtUtc ?? 'None'}`,
      `Startup Diagnostic: ${sanitizedError}`,
    ];
    await Share.share({
      title: 'RUVILO Redacted Recovery Diagnostics',
      message: lines.join('\n'),
    }).catch(() => undefined);
  };

  return (
    <View
      style={[styles.root, { backgroundColor: tokens.colors.background }]}
      testID="recovery-diagnostic-screen"
    >
      <GradientHeader
        title="Recovery & Diagnostics"
        subtitle="Protected storage startup check"
        onBack={onDismiss}
      />

      <PageSurface scrollable overlapHeader surfaceTone="background" safeBottom>
        <View style={{ gap: tokens.spacing.lg }}>
          <StateBanner
            kind={errorMessage ? 'error' : 'info'}
            title={errorMessage ? 'Database Startup Recovery Mode' : 'Storage Recovery Status'}
            description={sanitizedError}
            testID="recovery-diagnostic-banner"
          />

          <ListCard testID="recovery-diagnostics-card">
            <View style={{ gap: tokens.spacing.xs }}>
              <SectionHeader
                title="Local Safety Copy & Marker Status"
                subtitle="Evaluated without opening active ledger records"
              />
              <KeyValueRow
                label="Pending Restore Marker"
                value={diag?.hasPendingRestoreMarker ? 'Detected' : 'None'}
              />
              <KeyValueRow
                label="Verified Safety Copy Present"
                value={diag?.safetyCopyExists ? 'Yes' : 'No'}
              />
              <KeyValueRow
                label="Target Archive"
                value={diag?.targetArchiveName ? redactText(diag.targetArchiveName) : '—'}
              />
              <KeyValueRow
                label="Restore Attempted At"
                value={diag?.startedAtUtc ?? '—'}
                showDivider={false}
              />
            </View>
          </ListCard>

          <View style={{ gap: tokens.spacing.sm }}>
            <AppButton
              title="Retry Safety Rollback & Initialization"
              variant="primary"
              onPress={onRetryInitialization}
              testID="recovery-retry-init-btn"
            />
            {onOpenDriveRestore ? (
              <AppButton
                title="Restore from Google Drive"
                variant="secondary"
                onPress={onOpenDriveRestore}
                testID="recovery-open-drive-restore-btn"
              />
            ) : null}
            <AppButton
              title="Export Redacted Diagnostics"
              variant="secondary"
              onPress={handleExportRedactedDiagnostics}
              testID="recovery-export-diagnostics-btn"
            />
          </View>
        </View>
      </PageSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
