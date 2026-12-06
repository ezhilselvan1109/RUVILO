import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import { ReportExportSheet } from '@features/reports/components/ReportExportSheet';
import {
  REPORT_NOTICES,
  type ConsolidatedCurrencyGroup,
  type ConsolidatedOwnerReportResult,
  type ReportPeriodPreset,
} from '@features/reports/domain/reportPolicy';
import type { ExportReportResult } from '@features/reports/use-cases/ExportReportUseCase';
import type { ReportDateRangeInput } from '@features/reports/use-cases/GenerateBusinessReportUseCase';
import {
  syncFlagSecurePreference,
  useFlagSecureScreen,
} from '@infra/security/FlagSecureService';
import {
  AppButton,
  DatePickerField,
  EmptyState,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  MetricCard,
  PageSurface,
  SectionHeader,
  SegmentedControl,
  StateBanner,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export interface ConsolidatedReportsScreenProps {
  refreshTrigger?: number;
  headerAccessory?: ReactNode;
}

interface OwnedBusinessOption {
  readonly id: string;
  readonly name: string;
  readonly currencyCode: string;
  readonly status: 'ACTIVE' | 'ARCHIVED';
}

function CurrencyPortfolioGroupCard({ group }: { group: ConsolidatedCurrencyGroup }) {
  const { tokens } = useAppTheme();
  const { currencyCode, totals, businesses } = group;

  return (
    <ListCard padding="md" testID={`consolidated-currency-group-${currencyCode}`}>
      <SectionHeader
        title={`${currencyCode} Portfolio`}
        subtitle={`${totals.activeBusinessCount} Active · ${totals.archivedBusinessCount} Archived`}
        rightSlot={
          <StatusPill
            label={`${totals.businessCount} ${totals.businessCount === 1 ? 'Business' : 'Businesses'}`}
            tone="info"
          />
        }
      />

      <View style={styles.metricGrid}>
        <View style={styles.metricCell}>
          <MetricCard
            title={`Income (${currencyCode})`}
            formattedAmount={formatMinorUnits(totals.consolidatedIncomePaise, currencyCode)}
            subtitle="Active revenue"
            tint="success"
            iconName="wallet"
            compact
            testID={`consolidated-income-${currencyCode}`}
          />
        </View>
        <View style={styles.metricCell}>
          <MetricCard
            title={`Net Profit (${currencyCode})`}
            formattedAmount={formatMinorUnits(totals.consolidatedCashBasisNetProfitPaise, currencyCode)}
            subtitle="Cash-basis (FIN-REC-001)"
            tint="primary"
            iconName="chart"
            compact
            testID={`consolidated-net-profit-${currencyCode}`}
          />
        </View>
      </View>

      <View style={{ marginTop: tokens.spacing.sm }}>
        <KeyValueRow
          label="Non-Salary OpEx"
          value={formatMinorUnits(totals.consolidatedNonSalaryOpExPaise, currencyCode)}
        />
        <KeyValueRow
          label="Paid Salaries"
          value={formatMinorUnits(totals.consolidatedPaidSalariesPaise, currencyCode)}
        />
        <KeyValueRow
          label="Operating Surplus"
          value={formatMinorUnits(totals.consolidatedOperatingSurplusPaise, currencyCode)}
        />
        <KeyValueRow
          label="Ending Cash Balance"
          value={formatMinorUnits(totals.consolidatedEndingCashBalancePaise, currencyCode)}
          boldValue
        />
        <KeyValueRow
          label="Payable Salaries (Unpaid)"
          value={formatMinorUnits(totals.consolidatedPayableSalariesPaise, currencyCode)}
        />
        <KeyValueRow
          label="Payroll Net Payable"
          value={formatMinorUnits(totals.consolidatedPayrollNetPayablePaise, currencyCode)}
        />
        <KeyValueRow
          label="Open Advance Outstanding"
          value={formatMinorUnits(totals.consolidatedOpenAdvanceOutstandingPaise, currencyCode)}
          showDivider={businesses.length > 0}
        />
      </View>

      <View style={{ gap: tokens.spacing.sm, marginTop: tokens.spacing.sm }}>
        {businesses.map((biz) => (
          <View
            key={biz.businessId}
            testID={`consolidated-biz-row-${biz.businessId}`}
            style={[
              styles.bizSubCard,
              {
                borderColor: tokens.colors.border,
                borderRadius: tokens.radius.medium,
                backgroundColor: tokens.colors.surfaceTint,
                padding: tokens.spacing.sm,
              },
            ]}
          >
            <View style={styles.rowBetween}>
              <View style={styles.flexOne}>
                <Text
                  style={{
                    color: tokens.colors.textPrimary,
                    fontSize: tokens.typography.bodyLg.fontSize,
                    fontWeight: tokens.typography.bodyLg.fontWeight,
                  }}
                >
                  {biz.businessName}
                </Text>
                <Text
                  style={{
                    color: tokens.colors.textSecondary,
                    fontSize: tokens.typography.caption.fontSize,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {`Income ${formatMinorUnits(biz.activeIncomePaise, biz.currencyCode)} · Cash ${formatMinorUnits(biz.endingCashBalancePaise, biz.currencyCode)}`}
                </Text>
              </View>
              <StatusPill
                label={biz.businessStatus === 'ARCHIVED' ? 'Archived' : 'Active'}
                tone={biz.businessStatus === 'ARCHIVED' ? 'neutral' : 'success'}
                testID={`consolidated-biz-status-${biz.businessId}`}
              />
            </View>
            <KeyValueRow
              label="OpEx / Paid Salary"
              value={`${formatMinorUnits(biz.nonSalaryExpensePaise, biz.currencyCode)} / ${formatMinorUnits(biz.paidSalaryExpensePaise, biz.currencyCode)}`}
            />
            <KeyValueRow
              label="Payable Salary / Open Adv"
              value={`${formatMinorUnits(biz.payableSalariesPaise, biz.currencyCode)} / ${formatMinorUnits(biz.openAdvanceOutstandingPaise, biz.currencyCode)}`}
              showDivider={false}
            />
          </View>
        ))}
      </View>
    </ListCard>
  );
}

export function ConsolidatedReportsScreen({
  refreshTrigger = 0,
  headerAccessory,
}: ConsolidatedReportsScreenProps) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeOwnerName = useSessionStore((s) => s.activeOwnerName);
  const isLocked = useSessionStore((s) => s.isLocked);

  const initialToday = todayLocalBusinessDate();
  const [preset, setPreset] = useState<ReportPeriodPreset>('MONTHLY');
  const [dailyDate, setDailyDate] = useState<string>(initialToday);
  const [periodMonth, setPeriodMonth] = useState<string>(initialToday.slice(0, 7));
  const [customStartDate, setCustomStartDate] = useState<string>(`${initialToday.slice(0, 7)}-01`);
  const [customEndDate, setCustomEndDate] = useState<string>(initialToday);

  const [ownedBusinesses, setOwnedBusinesses] = useState<OwnedBusinessOption[]>([]);
  const [selectionState, setSelectionState] = useState<{
    ownerId: string | null;
    ids: readonly string[];
  }>({
    ownerId: activeOwnerId,
    ids: [],
  });
  const selectedBusinessIds = useMemo(
    () => (selectionState.ownerId === activeOwnerId ? selectionState.ids : []),
    [selectionState, activeOwnerId]
  );

  const [report, setReport] = useState<ConsolidatedOwnerReportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [flagSecurePref, setFlagSecurePref] = useState(true);
  const [showExportSheet, setShowExportSheet] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Protect salary & payroll totals in SCR-23 per W4-F11-Q4
  useFlagSecureScreen('reports-consolidated-salary', !isLocked && flagSecurePref);

  const buildDateRangeInput = useCallback((): ReportDateRangeInput => {
    if (preset === 'DAILY') {
      return { preset: 'DAILY', referenceDate: dailyDate };
    }
    if (preset === 'MONTHLY') {
      return { preset: 'MONTHLY', periodMonth };
    }
    return { preset: 'CUSTOM', startDate: customStartDate, endDate: customEndDate };
  }, [preset, dailyDate, periodMonth, customStartDate, customEndDate]);

  const loadConsolidated = useCallback(async () => {
    if (isLocked || !activeOwnerId) {
      setReport(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const [prefs, bizList, consolidated] = await Promise.all([
        container.securityUseCases.loadPreferences(),
        container.businessUseCases.listBusinesses(true),
        container.generateConsolidatedOwnerReport.execute({
          dateRange: buildDateRangeInput(),
          selectedBusinessIds: selectedBusinessIds.length > 0 ? selectedBusinessIds : undefined,
        }),
      ]);

      const secureEnabled = prefs.security.flagSecureEnabled;
      setFlagSecurePref(secureEnabled);
      await syncFlagSecurePreference(secureEnabled);

      setOwnedBusinesses(
        bizList.map((b) => ({
          id: b.id,
          name: b.name,
          currencyCode: b.currencyCode,
          status: b.status,
        }))
      );
      setReport(consolidated);
    } catch (err) {
      setReport(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate consolidated report.');
    } finally {
      setLoading(false);
    }
  }, [isLocked, activeOwnerId, buildDateRangeInput, selectedBusinessIds]);

  useEffect(() => {
    void loadConsolidated();
  }, [loadConsolidated, refreshTrigger]);

  const toggleBusinessSelection = (businessId: string) => {
    setSelectionState((prev) => {
      const current = prev.ownerId === activeOwnerId ? prev.ids : [];
      const next = current.includes(businessId)
        ? current.filter((id) => id !== businessId)
        : [...current, businessId];
      return { ownerId: activeOwnerId, ids: next };
    });
  };

  const handleExportCompleted = (result: ExportReportResult) => {
    if (result.status === 'SHARED') {
      setToastMsg(`Shared ${result.fileName}`);
    } else if (result.status === 'SAVED_TO_DEVICE') {
      setToastMsg(`Saved ${result.fileName} to Downloads`);
    } else {
      setToastMsg('Export cancelled');
    }
  };

  return (
    <PageSurface
      scrollable
      overlapHeader={false}
      surfaceTone="background"
      testID="consolidated-reports-screen"
    >
      <View style={styles.container}>
        {headerAccessory}

        <SectionHeader
          title="Owner Consolidated"
          subtitle={activeOwnerName ? `Owner: ${activeOwnerName}` : 'Multi-business portfolio'}
          rightSlot={
            <AppButton
              title="Export"
              variant="secondary"
              size="md"
              disabled={isLocked || !report || loading}
              onPress={() => setShowExportSheet(true)}
              testID="consolidated-reports-export-btn"
            />
          }
        />

        {toastMsg ? (
          <ToastBanner
            visible
            tone="success"
            title="Consolidated Export"
            message={toastMsg}
            durationMs={3000}
            onDismiss={() => setToastMsg(null)}
            testID="consolidated-reports-toast"
          />
        ) : null}

        {isLocked ? (
          <EmptyState
            icon="lock"
            title="Workspace Locked"
            description="Unlock RUVILO to view owner consolidated reports."
            testID="consolidated-reports-locked-state"
          />
        ) : !activeOwnerId ? (
          <EmptyState
            icon="user"
            title="No Active Owner"
            description="Select or create an owner profile to view consolidated multi-business totals."
            testID="consolidated-reports-no-owner"
          />
        ) : (
          <View style={styles.stack}>
            <SegmentedControl<ReportPeriodPreset>
              testID="consolidated-report-preset-control"
              value={preset}
              onChange={setPreset}
              options={[
                { label: 'Daily', value: 'DAILY', testID: 'consolidated-preset-daily' },
                { label: 'Monthly', value: 'MONTHLY', testID: 'consolidated-preset-monthly' },
                { label: 'Custom', value: 'CUSTOM', testID: 'consolidated-preset-custom' },
              ]}
            />

            {preset === 'DAILY' ? (
              <DatePickerField
                label="Report Date"
                mode="date"
                valueIsoDate={dailyDate}
                onChangeIsoDate={setDailyDate}
                testID="consolidated-daily-date-picker"
              />
            ) : preset === 'MONTHLY' ? (
              <DatePickerField
                label="Report Month"
                mode="month"
                valueIsoDate={periodMonth}
                onChangeIsoDate={setPeriodMonth}
                testID="consolidated-monthly-date-picker"
              />
            ) : (
              <View style={styles.customDateRow}>
                <View style={styles.flexOne}>
                  <DatePickerField
                    label="Start Date"
                    mode="date"
                    valueIsoDate={customStartDate}
                    onChangeIsoDate={setCustomStartDate}
                    testID="consolidated-custom-start-picker"
                  />
                </View>
                <View style={styles.flexOne}>
                  <DatePickerField
                    label="End Date"
                    mode="date"
                    valueIsoDate={customEndDate}
                    onChangeIsoDate={setCustomEndDate}
                    testID="consolidated-custom-end-picker"
                  />
                </View>
              </View>
            )}

            {ownedBusinesses.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
                testID="consolidated-business-selector"
              >
                <Pressable
                  testID="consolidated-biz-chip-ALL"
                  accessibilityRole="button"
                  accessibilityLabel="All Owned Businesses"
                  accessibilityState={{ selected: selectedBusinessIds.length === 0 }}
                  onPress={() => setSelectionState({ ownerId: activeOwnerId, ids: [] })}
                  style={[
                    styles.filterChip,
                    {
                      minHeight: tokens.minTouchTargetDp,
                      borderRadius: tokens.radius.pill,
                      borderColor:
                        selectedBusinessIds.length === 0
                          ? tokens.colors.primary
                          : tokens.colors.border,
                      backgroundColor:
                        selectedBusinessIds.length === 0
                          ? tokens.colors.primary
                          : tokens.colors.surface,
                      paddingHorizontal: tokens.spacing.mdCompact,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color:
                        selectedBusinessIds.length === 0
                          ? tokens.colors.primaryText
                          : tokens.colors.textPrimary,
                      fontSize: tokens.typography.labelMd.fontSize,
                      fontWeight: tokens.typography.labelMd.fontWeight,
                    }}
                  >
                    {`All (${ownedBusinesses.length})`}
                  </Text>
                </Pressable>
                {ownedBusinesses.map((biz) => {
                  const selected = selectedBusinessIds.includes(biz.id);
                  const chipLabel =
                    biz.status === 'ARCHIVED'
                      ? `${biz.name} · ${biz.currencyCode} (Archived)`
                      : `${biz.name} · ${biz.currencyCode}`;
                  return (
                    <Pressable
                      key={biz.id}
                      testID={`consolidated-biz-chip-${biz.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={chipLabel}
                      accessibilityState={{ selected }}
                      onPress={() => toggleBusinessSelection(biz.id)}
                      style={[
                        styles.filterChip,
                        {
                          minHeight: tokens.minTouchTargetDp,
                          borderRadius: tokens.radius.pill,
                          borderColor: selected ? tokens.colors.primary : tokens.colors.border,
                          backgroundColor: selected
                            ? tokens.colors.primary
                            : tokens.colors.surface,
                          paddingHorizontal: tokens.spacing.mdCompact,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: selected
                            ? tokens.colors.primaryText
                            : tokens.colors.textPrimary,
                          fontSize: tokens.typography.labelMd.fontSize,
                          fontWeight: tokens.typography.labelMd.fontWeight,
                        }}
                      >
                        {chipLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <StateBanner
              kind={flagSecurePref ? 'info' : 'readonly'}
              title={flagSecurePref ? 'Salary Protection Active (FLAG_SECURE)' : 'Protected Portfolio Data'}
              description={REPORT_NOTICES.FLAG_SECURE_SALARY}
              testID="consolidated-flag-secure-banner"
            />

            {report?.multiCurrencyNotice ? (
              <StateBanner
                kind="info"
                title="Multi-Currency Segregation (OD-010)"
                description={report.multiCurrencyNotice}
                testID="consolidated-multi-currency-banner"
              />
            ) : null}

            {errorMsg ? (
              <View style={{ gap: tokens.spacing.xs }}>
                <StateBanner
                  kind="error"
                  title="Unable to Load Consolidated Report"
                  description={errorMsg}
                  testID="consolidated-reports-error-banner"
                />
                <AppButton
                  title="Retry"
                  variant="secondary"
                  onPress={() => {
                    void loadConsolidated();
                  }}
                  testID="consolidated-reports-retry-btn"
                />
              </View>
            ) : loading ? (
              <View testID="consolidated-reports-loading">
                <LoadingSkeleton variant="detail" count={3} />
              </View>
            ) : report ? (
              report.totalBusinessCount === 0 ? (
                <EmptyState
                  icon="building"
                  title="No Owned Businesses"
                  description="This owner does not have any businesses in the selected portfolio scope."
                  testID="consolidated-reports-empty"
                />
              ) : (
                <View style={styles.stack}>
                  <ListCard padding="md" testID="consolidated-portfolio-overview">
                    <SectionHeader
                      title="Portfolio Scope"
                      subtitle={`${report.activeBusinessCount} Active · ${report.archivedBusinessCount} Archived`}
                      rightSlot={
                        <StatusPill
                          label={`${report.currencyGroups.length} ${report.currencyGroups.length === 1 ? 'Currency' : 'Currencies'}`}
                          tone="info"
                        />
                      }
                    />
                  </ListCard>

                  {report.currencyGroups.map((group) => (
                    <CurrencyPortfolioGroupCard key={group.currencyCode} group={group} />
                  ))}
                </View>
              )
            ) : null}

            <StateBanner
              kind="info"
              title="Read-Only Accounting Guarantee (OD-007)"
              description={REPORT_NOTICES.OD_007_READ_ONLY}
              testID="consolidated-od007-banner"
            />
          </View>
        )}
      </View>

      <ReportExportSheet
        visible={showExportSheet}
        report={report}
        onClose={() => setShowExportSheet(false)}
        onExportCompleted={handleExportCompleted}
      />
    </PageSurface>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
    paddingBottom: 24,
  },
  stack: {
    gap: 12,
  },
  customDateRow: {
    flexDirection: 'row',
    gap: 10,
  },
  flexOne: {
    flex: 1,
  },
  metricGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  metricCell: {
    flex: 1,
  },
  bizSubCard: {
    borderWidth: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
