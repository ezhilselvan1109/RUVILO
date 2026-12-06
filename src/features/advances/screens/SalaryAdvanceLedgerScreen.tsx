import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, type MoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  getAdvanceMethodLabel,
  resolveAdvanceBadge,
} from '@features/advances/components/AdvanceUiHelpers';
import {
  AdvanceAuditSheet,
  type AdvanceAuditAction,
} from '@features/advances/components/AdvanceAuditSheet';
import { AdvanceDetailSheet } from '@features/advances/components/AdvanceDetailSheet';
import { IssueAdvanceSheet } from '@features/advances/components/IssueAdvanceSheet';
import { RepaymentSheet } from '@features/advances/components/RepaymentSheet';
import {
  willCashAdvanceCauseNegativeBalance,
  type AdvancePaymentMethod,
  type BusinessAdvanceSummary,
  type SalaryAdvanceDetailRecord,
  type SalaryAdvanceListItem,
} from '@features/advances/domain/advancePolicy';
import type { EmployeeRecord } from '@features/employees/domain/employeePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppIcon,
  AppInput,
  CodeBadge,
  EmptyState,
  FilterChipGroup,
  GradientHeader,
  IconButton,
  ListCard,
  LoadingSkeleton,
  PageSurface,
  SectionHeader,
  SelectDropdown,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryAdvanceLedger'>;
type StatusFilterKey = 'OPEN' | 'SETTLED' | 'CANCELLED_OR_REVERSED' | 'ALL';

const STATUS_FILTERS: ReadonlyArray<{ key: StatusFilterKey; label: string }> = [
  { key: 'OPEN', label: 'Open' },
  { key: 'SETTLED', label: 'Settled' },
  { key: 'CANCELLED_OR_REVERSED', label: 'Cancelled' },
  { key: 'ALL', label: 'All' },
];

export function SalaryAdvanceLedgerScreen({ navigation, route }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(
    route.params?.employeeId ?? null
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('OPEN');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [summary, setSummary] = useState<BusinessAdvanceSummary | null>(null);
  const [items, setItems] = useState<SalaryAdvanceListItem[]>([]);

  // Issue Advance BottomSheet state
  const [issueSheetOpen, setIssueSheetOpen] = useState(Boolean(route.params?.initialOpenIssue));
  const [issueEmpId, setIssueEmpId] = useState<string | null>(route.params?.employeeId ?? null);
  const [issueAmountPaise, setIssueAmountPaise] = useState<MoneyPaise | null>(null);
  const [issueDate, setIssueDate] = useState<string>(todayLocalBusinessDate());
  const [issueMethod, setIssueMethod] = useState<AdvancePaymentMethod>('CASH');
  const [issueNotes, setIssueNotes] = useState('');
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issueBusy, setIssueBusy] = useState(false);

  // Detail BottomSheet & Reversal state
  const [selectedDetail, setSelectedDetail] = useState<SalaryAdvanceDetailRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Manual Repayment BottomSheet state
  const [repaySheetOpen, setRepaySheetOpen] = useState(false);
  const [repayTarget, setRepayTarget] = useState<SalaryAdvanceListItem | null>(null);
  const [repayAmountPaise, setRepayAmountPaise] = useState<MoneyPaise | null>(null);
  const [repayDate, setRepayDate] = useState<string>(todayLocalBusinessDate());
  const [repayMethod, setRepayMethod] = useState<AdvancePaymentMethod>('CASH');
  const [repayNotes, setRepayNotes] = useState('');
  const [repayError, setRepayError] = useState<string | null>(null);
  const [repayBusy, setRepayBusy] = useState(false);

  // Cancellation / Manual Repayment Reversal Confirmation state
  const [auditAction, setAuditAction] = useState<AdvanceAuditAction | null>(null);
  const [auditReason, setAuditReason] = useState('');
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditBusy, setAuditBusy] = useState(false);

  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  useEffect(() => {
    setSelectedEmployeeId(route.params?.employeeId ?? null);
    if (route.params?.employeeId) {
      setIssueEmpId(route.params.employeeId);
    }
    if (route.params?.initialOpenIssue) {
      setIssueSheetOpen(true);
    }
  }, [route.params?.employeeId, route.params?.initialOpenIssue]);

  const prevTenantRef = useRef(`${activeOwnerId ?? ''}::${activeBusinessId ?? ''}`);

  // Clear local modal & filter state only when owner or business actually changes
  useEffect(() => {
    const nextTenantKey = `${activeOwnerId ?? ''}::${activeBusinessId ?? ''}`;
    if (prevTenantRef.current === nextTenantKey) {
      return;
    }
    prevTenantRef.current = nextTenantKey;
    setSearchQuery('');
    setSelectedDetail(null);
    setIssueSheetOpen(false);
    setRepaySheetOpen(false);
    setAuditAction(null);
  }, [activeOwnerId, activeBusinessId]);

  const loadData = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setItems([]);
      setSummary(null);
      setEmployees([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const container = getAppContainer();
      const [allEmps, advRes] = await Promise.all([
        container.employeeUseCases.listEmployees({ status: 'ALL' }),
        container.advanceUseCases.listAdvances({
          employeeId: selectedEmployeeId ?? undefined,
          statusFilter,
        }),
      ]);
      setEmployees(allEmps);
      setSummary(advRes.summary);
      setItems(advRes.items);

      const firstActive = allEmps.find((e) => e.status === 'ACTIVE');
      setIssueEmpId((prev) => {
        if (prev && allEmps.some((e) => e.id === prev && e.status === 'ACTIVE')) {
          return prev;
        }
        return firstActive?.id ?? null;
      });
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Salary Advances',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, selectedEmployeeId, statusFilter]);

  useEffect(() => {
    loadData().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadData().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadData, navigation]);

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'ACTIVE'),
    [employees]
  );

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(
      (item) =>
        item.employeeName.toLowerCase().includes(needle) ||
        item.employeeCode.toLowerCase().includes(needle) ||
        getAdvanceMethodLabel(item.paymentMethod).toLowerCase().includes(needle) ||
        (item.notes ?? '').toLowerCase().includes(needle)
    );
  }, [items, searchQuery]);

  const selectedScopeEmployee = useMemo(
    () => (selectedEmployeeId ? employees.find((e) => e.id === selectedEmployeeId) ?? null : null),
    [employees, selectedEmployeeId]
  );

  const lowCashWarning = useMemo(() => {
    if (!summary || !issueAmountPaise || issueAmountPaise <= 0) return false;
    return willCashAdvanceCauseNegativeBalance(
      issueMethod,
      summary.physicalCashBalancePaise,
      issueAmountPaise
    );
  }, [summary, issueAmountPaise, issueMethod]);

  const openDetailSheet = async (advanceId: string) => {
    setDetailLoading(true);
    try {
      const detail = await getAppContainer().advanceUseCases.getAdvanceDetail(advanceId);
      setSelectedDetail(detail);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Advance Details',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const openRepaySheet = (item: SalaryAdvanceListItem) => {
    setRepayTarget(item);
    setRepayAmountPaise(item.outstandingPaise);
    setRepayDate(todayLocalBusinessDate());
    setRepayMethod(item.paymentMethod);
    setRepayNotes('');
    setRepayError(null);
    setRepaySheetOpen(true);
  };

  const handleIssueAdvance = async () => {
    if (issueBusy) return;
    setIssueError(null);
    if (!issueEmpId) {
      setIssueError('Choose an active employee to issue a salary advance.');
      return;
    }
    if (!issueAmountPaise || issueAmountPaise <= 0) {
      setIssueError('Enter an advance amount greater than zero.');
      return;
    }

    setIssueBusy(true);
    try {
      const res = await getAppContainer().advanceUseCases.issueAdvance({
        employeeId: issueEmpId,
        issueDate,
        paymentMethod: issueMethod,
        advanceAmountPaise: issueAmountPaise,
        notes: issueNotes,
      });

      setIssueSheetOpen(false);
      setIssueAmountPaise(null);
      setIssueNotes('');
      setIssueError(null);
      setIssueDate(todayLocalBusinessDate());

      setToast({
        visible: true,
        tone: res.causedNegativeCashBalance ? 'warning' : 'success',
        title: res.causedNegativeCashBalance
          ? 'Advance Saved (Negative Physical Cash Warning)'
          : 'Salary Advance Issued',
        message: res.causedNegativeCashBalance
          ? `${formatMinorUnits(res.detail.advanceAmountPaise, activeCurrency)} issued to ${res.detail.employeeName}. Physical Cash Balance is now ${formatMinorUnits(res.resultingPhysicalCashBalancePaise, activeCurrency)} (excluded from P&L).`
          : `${formatMinorUnits(res.detail.advanceAmountPaise, activeCurrency)} (${getAdvanceMethodLabel(res.detail.paymentMethod)}) recorded for ${res.detail.employeeName}.`,
      });
      await loadData();
    } catch (err) {
      setIssueError(err instanceof Error ? err.message : String(err));
    } finally {
      setIssueBusy(false);
    }
  };

  const handleRecordRepayment = async () => {
    if (repayBusy || !repayTarget) return;
    setRepayError(null);
    if (!repayAmountPaise || repayAmountPaise <= 0) {
      setRepayError('Enter a positive repayment amount.');
      return;
    }

    setRepayBusy(true);
    try {
      const updated = await getAppContainer().advanceUseCases.recordManualRepayment({
        salaryAdvanceId: repayTarget.id,
        repaymentDate: repayDate,
        paymentMethod: repayMethod,
        amountPaise: repayAmountPaise,
        notes: repayNotes,
      });

      setRepaySheetOpen(false);
      setRepayTarget(null);
      setRepayAmountPaise(null);
      setRepayNotes('');
      setRepayError(null);
      if (selectedDetail && selectedDetail.id === updated.id) {
        setSelectedDetail(updated);
      }

      setToast({
        visible: true,
        tone: 'success',
        title: 'Advance Repayment Recorded',
        message: `Remaining balance for ${updated.employeeName}: ${formatMinorUnits(updated.outstandingPaise, activeCurrency)}.`,
      });
      await loadData();
    } catch (err) {
      setRepayError(err instanceof Error ? err.message : String(err));
    } finally {
      setRepayBusy(false);
    }
  };

  const handleConfirmAuditAction = async () => {
    if (auditBusy || !auditAction) return;
    setAuditError(null);
    if (auditReason.trim().length < 3) {
      setAuditError('Enter an audit reason of at least 3 characters.');
      return;
    }

    setAuditBusy(true);
    try {
      const uc = getAppContainer().advanceUseCases;
      const updated =
        auditAction.kind === 'CANCEL_ADVANCE'
          ? await uc.cancelAdvance(auditAction.advanceId, auditReason)
          : await uc.reverseManualRepayment(auditAction.repaymentId, auditReason);

      setSelectedDetail(updated);
      setAuditAction(null);
      setAuditReason('');
      setAuditError(null);

      setToast({
        visible: true,
        tone: 'info',
        title:
          auditAction.kind === 'CANCEL_ADVANCE'
            ? 'Advance Cancelled & Cash Reversed'
            : 'Manual Repayment Reversed',
        message: `Updated balance: ${formatMinorUnits(updated.outstandingPaise, activeCurrency)}.`,
      });
      await loadData();
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuditBusy(false);
    }
  };

  const employeePickerOptions = useMemo(
    () => [
      { label: 'All Employees (Business Hub)', value: '__ALL__' },
      ...employees.map((e) => ({
        label: e.fullName,
        value: e.id,
        subtitle: `${e.employeeCode}${e.roleTitle ? ` · ${e.roleTitle}` : ''}`,
        badge: e.status === 'ACTIVE' ? 'Active' : 'Inactive',
      })),
    ],
    [employees]
  );

  const activeEmployeeOptions = useMemo(
    () =>
      activeEmployees.map((e) => ({
        label: e.fullName,
        value: e.id,
        subtitle: `${e.employeeCode}${e.roleTitle ? ` · ${e.roleTitle}` : ''}`,
      })),
    [activeEmployees]
  );

  const openIssueSheet = () => {
    if (selectedScopeEmployee?.status === 'ACTIVE') {
      setIssueEmpId(selectedScopeEmployee.id);
    }
    setIssueError(null);
    setIssueSheetOpen(true);
  };

  return (
    <View style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar
          barStyle="light-content"
          backgroundColor={tokens.colors.primaryGradient[0]}
          translucent={false}
        />
      ) : null}

      <GradientHeader
        title={selectedScopeEmployee ? `${selectedScopeEmployee.fullName} · Advances` : 'Salary Advances'}
        subtitle={`${activeBusinessName ?? 'Business'} · ${activeCurrency} · Cash & Channel Ledger Only`}
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Go back"
        rightSlot={
          !summary?.isArchivedBusiness ? (
            <IconButton
              icon="plus"
              variant="headerTranslucent"
              size="md"
              accessibilityLabel="Issue salary advance"
              disabled={activeEmployees.length === 0}
              onPress={openIssueSheet}
              testID="adv-header-issue-btn"
            />
          ) : undefined
        }
      />

      <PageSurface scrollable keyboardAware safeBottom>
        <View style={{ gap: tokens.spacing.mdCompact }}>
          <ToastBanner
            visible={toast.visible}
            tone={toast.tone}
            title={toast.title}
            message={toast.message}
            onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
          />

          {summary?.isArchivedBusiness ? (
            <ToastBanner
              visible
              tone="warning"
              title="Archived Business (Read-Only)"
              message="Salary advance issuance, repayments, cancellations, and reversals are disabled on archived businesses (OD-001)."
            />
          ) : null}

          {selectedScopeEmployee ? (
            <ListCard padding="sm" testID="adv-scoped-employee-card">
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.titleRow}>
                    <CodeBadge
                      code={selectedScopeEmployee.employeeCode}
                      inactive={selectedScopeEmployee.status === 'INACTIVE'}
                    />
                    <Text
                      numberOfLines={1}
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.body.fontSize,
                        fontWeight: '700',
                        flexShrink: 1,
                      }}
                    >
                      {selectedScopeEmployee.fullName}
                    </Text>
                  </View>
                  <Text
                    style={{
                      color: tokens.colors.textSecondary,
                      fontSize: tokens.typography.captionSm.fontSize,
                    }}
                  >
                    {selectedScopeEmployee.status === 'ACTIVE'
                      ? 'Active Staff · Advance Scope'
                      : 'Inactive Staff (Repayments allowed)'}
                  </Text>
                </View>
                <AppButton
                  title="All Staff"
                  variant="outline"
                  size="md"
                  fullWidth={false}
                  onPress={() => setSelectedEmployeeId(null)}
                  testID="adv-show-all-staff-btn"
                />
              </View>
            </ListCard>
          ) : null}

          {/* 3-Tile Advance Summary KPIs + Separate Physical Cash Context */}
          {summary ? (
            <View style={{ gap: tokens.spacing.sm }} testID="adv-kpi-strip">
              <View style={styles.kpiRow}>
                <View
                  style={[
                    styles.kpiTile,
                    {
                      backgroundColor: tokens.colors.surfaceTint,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.md,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.overlineXs.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    TOTAL ISSUED
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.kpiValue,
                      {
                        color: tokens.colors.primary,
                        fontSize: tokens.typography.bodyLg.fontSize,
                      },
                    ]}
                  >
                    {formatMinorUnits(summary.totalIssuedPaise, activeCurrency)}
                  </Text>
                </View>

                <View
                  style={[
                    styles.kpiTile,
                    {
                      backgroundColor: tokens.colors.successBg,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.md,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.overlineXs.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    REPAID
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.kpiValue,
                      {
                        color: tokens.colors.success,
                        fontSize: tokens.typography.bodyLg.fontSize,
                      },
                    ]}
                  >
                    {formatMinorUnits(summary.totalRepaidPaise, activeCurrency)}
                  </Text>
                </View>

                <View
                  style={[
                    styles.kpiTile,
                    {
                      backgroundColor:
                        summary.totalOutstandingPaise > 0
                          ? tokens.colors.warningBg
                          : tokens.colors.surfaceAlt,
                      borderColor: tokens.colors.border,
                      borderRadius: tokens.radius.md,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: tokens.colors.textMuted,
                      fontSize: tokens.typography.overlineXs.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    OUTSTANDING
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.kpiValue,
                      {
                        color:
                          summary.totalOutstandingPaise > 0
                            ? tokens.colors.warning
                            : tokens.colors.textPrimary,
                        fontSize: tokens.typography.bodyLg.fontSize,
                      },
                    ]}
                  >
                    {formatMinorUnits(summary.totalOutstandingPaise, activeCurrency)}
                  </Text>
                </View>
              </View>

              <ListCard padding="sm">
                <View style={styles.rowBetween}>
                  <Text
                    style={{
                      color: tokens.colors.textSecondary,
                      fontSize: tokens.typography.captionSm.fontSize,
                      fontWeight: '600',
                    }}
                  >
                    {summary.openAdvancesCount} Open · {summary.settledAdvancesCount} Settled ·{' '}
                    {summary.cancelledOrReversedCount} Cancelled
                  </Text>
                  <StatusPill
                    label={`Cash Drawer: ${formatMinorUnits(summary.physicalCashBalancePaise, activeCurrency)}`}
                    tone={summary.physicalCashBalancePaise < 0 ? 'warning' : 'success'}
                  />
                </View>
              </ListCard>
            </View>
          ) : null}

          {!summary?.isArchivedBusiness ? (
            <AppButton
              title="+ Issue Salary Advance"
              variant="primary"
              size="md"
              disabled={activeEmployees.length === 0}
              onPress={openIssueSheet}
              testID="adv-open-issue-btn"
            />
          ) : null}

          {!summary?.isArchivedBusiness && activeEmployees.length === 0 && !loading ? (
            <ToastBanner
              visible
              tone="info"
              title="No Active Employees Available"
              message="Register or reactivate an employee in the Team tab before issuing a new salary advance (W3-Q3)."
            />
          ) : null}

          {/* Filters */}
          <SectionHeader title="Advance Ledger Filters" />
          <ListCard padding="md">
            <View style={{ gap: tokens.spacing.sm }}>
              {employees.length > 0 ? (
                <SelectDropdown
                  label="Filter by Employee"
                  value={selectedEmployeeId ?? '__ALL__'}
                  options={employeePickerOptions}
                  onSelect={(val) => setSelectedEmployeeId(val === '__ALL__' ? null : val)}
                  searchable={employees.length > 5}
                  testID="adv-employee-filter-dropdown"
                />
              ) : null}

              <FilterChipGroup<StatusFilterKey>
                scrollable
                testID="adv-status-filter-group"
                value={statusFilter}
                onChange={setStatusFilter}
                options={STATUS_FILTERS.map((f) => ({
                  value: f.key,
                  label: f.label,
                  testID: `adv-filter-${f.key}`,
                }))}
              />

              <AppInput
                label="Search Advances"
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search employee name, code, or notes..."
                leftAdornment={<AppIcon name="search" size={18} color={tokens.colors.textMuted} />}
                testID="adv-search-input"
              />
            </View>
          </ListCard>

          <SectionHeader
            title="Advance Records"
            subtitle={`${filteredItems.length} ${filteredItems.length === 1 ? 'record' : 'records'}`}
          />

          {/* Ledger List */}
          {loading ? (
            <View style={{ gap: tokens.spacing.sm }}>
              <LoadingSkeleton variant="listRow" count={3} />
            </View>
          ) : filteredItems.length === 0 ? (
            <EmptyState
              icon="wallet"
              title={searchQuery.trim() ? 'No Matching Advances' : 'No Salary Advances Found'}
              description={
                searchQuery.trim()
                  ? 'Try adjusting your employee search or status filter.'
                  : statusFilter === 'OPEN'
                    ? 'No open salary advances match the current filter.'
                    : 'No salary advances recorded for this selection yet.'
              }
              actionLabel={
                !searchQuery.trim() && !summary?.isArchivedBusiness && activeEmployees.length > 0
                  ? 'Issue Salary Advance'
                  : undefined
              }
              onAction={
                !searchQuery.trim() && !summary?.isArchivedBusiness && activeEmployees.length > 0
                  ? openIssueSheet
                  : undefined
              }
            />
          ) : (
            <View style={{ gap: tokens.spacing.sm }}>
              {filteredItems.map((item) => {
                const badge = resolveAdvanceBadge(item.status);
                const isOpen = item.status === 'CREATED' || item.status === 'PARTIALLY_REPAID';
                return (
                  <ListCard key={item.id} padding="md" testID={`adv-card-${item.id}`}>
                    <View style={{ gap: tokens.spacing.sm }}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <View style={styles.titleRow}>
                            <CodeBadge
                              code={item.employeeCode}
                              inactive={item.employeeStatus === 'INACTIVE'}
                            />
                            <Text
                              numberOfLines={2}
                              style={{
                                color: tokens.colors.textPrimary,
                                fontSize: tokens.typography.bodyLg.fontSize,
                                fontWeight: '700',
                                flexShrink: 1,
                              }}
                            >
                              {item.employeeName}
                            </Text>
                          </View>
                          <Text
                            style={{
                              color: tokens.colors.textSecondary,
                              fontSize: tokens.typography.captionSm.fontSize,
                            }}
                          >
                            Issued {formatDisplayIsoDate(item.issueDate)} ·{' '}
                            {getAdvanceMethodLabel(item.paymentMethod)}
                            {item.employeeStatus === 'INACTIVE' ? ' · Inactive Staff' : ''}
                          </Text>
                        </View>
                        <StatusPill label={badge.label} tone={badge.tone} />
                      </View>

                      <View
                        style={[
                          styles.balanceStrip,
                          {
                            backgroundColor: tokens.colors.surfaceAlt,
                            borderColor: tokens.colors.border,
                            borderRadius: tokens.radius.sm,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              color: tokens.colors.textMuted,
                              fontSize: tokens.typography.overlineXs.fontSize,
                            }}
                          >
                            Issued
                          </Text>
                          <Text
                            style={{
                              color: tokens.colors.textPrimary,
                              fontSize: tokens.typography.bodySmall.fontSize,
                              fontWeight: '600',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatMinorUnits(item.advanceAmountPaise, activeCurrency)}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              color: tokens.colors.textMuted,
                              fontSize: tokens.typography.overlineXs.fontSize,
                            }}
                          >
                            Repaid
                          </Text>
                          <Text
                            style={{
                              color: tokens.colors.success,
                              fontSize: tokens.typography.bodySmall.fontSize,
                              fontWeight: '600',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatMinorUnits(item.repaidAmountPaise, activeCurrency)}
                          </Text>
                        </View>
                        <View style={{ flex: 1, alignItems: 'flex-end' }}>
                          <Text
                            style={{
                              color: tokens.colors.textMuted,
                              fontSize: tokens.typography.overlineXs.fontSize,
                            }}
                          >
                            Outstanding
                          </Text>
                          <Text
                            style={{
                              color: isOpen ? tokens.colors.warning : tokens.colors.textPrimary,
                              fontSize: tokens.typography.body.fontSize,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatMinorUnits(item.outstandingPaise, activeCurrency)}
                          </Text>
                        </View>
                      </View>

                      {item.notes ? (
                        <Text
                          style={{
                            color: tokens.colors.textSecondary,
                            fontSize: tokens.typography.captionSm.fontSize,
                          }}
                        >
                          Notes: {item.notes}
                        </Text>
                      ) : null}

                      {item.isClosedMonth ? (
                        <StatusPill label="Closed Month (OD-007)" tone="neutral" />
                      ) : null}

                      <View style={styles.btnPair}>
                        <View style={{ flex: 1 }}>
                          <AppButton
                            title={`Ledger (${item.repaymentCount})`}
                            variant="outline"
                            size="md"
                            loading={detailLoading}
                            onPress={() => openDetailSheet(item.id)}
                            testID={`adv-detail-btn-${item.id}`}
                          />
                        </View>
                        {isOpen && !summary?.isArchivedBusiness ? (
                          <View style={{ flex: 1 }}>
                            <AppButton
                              title="Record Repayment"
                              variant="secondary"
                              size="md"
                              onPress={() => openRepaySheet(item)}
                              testID={`adv-repay-btn-${item.id}`}
                            />
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </ListCard>
                );
              })}
            </View>
          )}
        </View>
      </PageSurface>

      {/* Sheet 1: Issue Salary Advance */}
      <IssueAdvanceSheet
        visible={issueSheetOpen}
        busy={issueBusy}
        currencyCode={activeCurrency}
        employeeOptions={activeEmployeeOptions}
        employeeId={issueEmpId}
        onChangeEmployeeId={setIssueEmpId}
        amountPaise={issueAmountPaise}
        onChangeAmountPaise={setIssueAmountPaise}
        issueDate={issueDate}
        onChangeIssueDate={setIssueDate}
        paymentMethod={issueMethod}
        onChangePaymentMethod={setIssueMethod}
        notes={issueNotes}
        onChangeNotes={setIssueNotes}
        lowCashWarning={lowCashWarning}
        error={issueError}
        onDismissError={() => setIssueError(null)}
        onCancel={() => {
          if (!issueBusy) {
            setIssueError(null);
            setIssueSheetOpen(false);
          }
        }}
        onSubmit={() => {
          handleIssueAdvance().catch(() => undefined);
        }}
      />

      {/* Sheet 2: Record Manual Repayment */}
      <RepaymentSheet
        visible={repaySheetOpen && repayTarget !== null}
        target={repayTarget}
        busy={repayBusy}
        currencyCode={activeCurrency}
        amountPaise={repayAmountPaise}
        onChangeAmountPaise={setRepayAmountPaise}
        repaymentDate={repayDate}
        onChangeRepaymentDate={setRepayDate}
        paymentMethod={repayMethod}
        onChangePaymentMethod={setRepayMethod}
        notes={repayNotes}
        onChangeNotes={setRepayNotes}
        error={repayError}
        onDismissError={() => setRepayError(null)}
        onCancel={() => {
          if (!repayBusy) {
            setRepayError(null);
            setRepaySheetOpen(false);
          }
        }}
        onSubmit={() => {
          handleRecordRepayment().catch(() => undefined);
        }}
      />

      {/* Sheet 3: Advance Detail & Chronological Repayment Ledger */}
      <AdvanceDetailSheet
        detail={selectedDetail}
        currencyCode={activeCurrency}
        onClose={() => setSelectedDetail(null)}
        onPressRepay={(detail) => openRepaySheet(detail)}
        onPressCancelAdvance={(detail) => {
          setAuditReason('');
          setAuditError(null);
          setAuditAction({
            kind: 'CANCEL_ADVANCE',
            advanceId: detail.id,
            employeeName: detail.employeeName,
            amountLabel: formatMinorUnits(detail.advanceAmountPaise, activeCurrency),
          });
        }}
        onPressReverseRepayment={(repaymentId, amountLabel) => {
          setAuditReason('');
          setAuditError(null);
          setAuditAction({
            kind: 'REVERSE_REPAYMENT',
            repaymentId,
            amountLabel,
          });
        }}
      />

      {/* Sheet 4: Mandatory Reason Prompt + Confirmation for Cancel / Reverse */}
      <AdvanceAuditSheet
        action={auditAction}
        reason={auditReason}
        onChangeReason={setAuditReason}
        busy={auditBusy}
        error={auditError}
        onDismissError={() => setAuditError(null)}
        onCancel={() => {
          if (!auditBusy) {
            setAuditError(null);
            setAuditAction(null);
          }
        }}
        onConfirm={() => {
          handleConfirmAuditAction().catch(() => undefined);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiTile: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 4,
  },
  kpiValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  balanceStrip: {
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  btnPair: {
    flexDirection: 'row',
    gap: 10,
  },
});
