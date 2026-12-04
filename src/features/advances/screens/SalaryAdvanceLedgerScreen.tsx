import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, type MoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  ADVANCE_PAYMENT_METHODS,
  willCashAdvanceCauseNegativeBalance,
  type AdvancePaymentMethod,
  type AdvanceStatus,
  type BusinessAdvanceSummary,
  type SalaryAdvanceDetailRecord,
  type SalaryAdvanceListItem,
} from '@features/advances/domain/advancePolicy';
import type { EmployeeRecord } from '@features/employees/domain/employeePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  CurrencyInput,
  DatePickerField,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  MetricCard,
  SelectDropdown,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatDisplayIsoDate, getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryAdvanceLedger'>;
type StatusFilterKey = 'OPEN' | 'SETTLED' | 'CANCELLED_OR_REVERSED' | 'ALL';

const STATUS_FILTERS: ReadonlyArray<{ key: StatusFilterKey; label: string }> = [
  { key: 'OPEN', label: 'Open' },
  { key: 'SETTLED', label: 'Settled' },
  { key: 'CANCELLED_OR_REVERSED', label: 'Cancelled' },
  { key: 'ALL', label: 'All' },
];

function resolveAdvanceBadge(status: AdvanceStatus): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
} {
  if (status === 'CREATED' || status === 'PARTIALLY_REPAID' || status === 'FULLY_REPAID') {
    return getHumanStatusMeta(status);
  }
  if (status === 'CANCELLED') {
    return { label: 'Cancelled', tone: 'neutral' };
  }
  return { label: 'Reversed', tone: 'danger' };
}

function getMethodLabel(method: AdvancePaymentMethod | null): string {
  if (!method) return 'Payroll';
  if (method === 'CASH') return 'Cash';
  if (method === 'UPI') return 'UPI';
  if (method === 'BANK') return 'Bank';
  return 'Card';
}

export function SalaryAdvanceLedgerScreen({ navigation, route }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(
    route.params?.employeeId ?? null
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('OPEN');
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
  const [auditAction, setAuditAction] = useState<
    | { kind: 'CANCEL_ADVANCE'; advanceId: string; amountLabel: string; employeeName: string }
    | { kind: 'REVERSE_REPAYMENT'; repaymentId: string; amountLabel: string }
    | null
  >(null);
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

  // Clear local modal state on tenant switch
  useEffect(() => {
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
    const unsub = navigation.addListener('focus', () => {
      loadData().catch(() => undefined);
    });
    return unsub;
  }, [loadData, navigation]);

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'ACTIVE'),
    [employees]
  );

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
          : `${formatMinorUnits(res.detail.advanceAmountPaise, activeCurrency)} (${getMethodLabel(res.detail.paymentMethod)}) recorded for ${res.detail.employeeName}.`,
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

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
    >
      {/* Top Bar */}
      <View
        style={[
          styles.headerBar,
          { borderBottomColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => navigation.goBack()}
            style={[
              styles.backBtn,
              {
                minWidth: tokens.minTouchTargetDp,
                minHeight: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.md,
                borderColor: tokens.colors.border,
              },
            ]}
          >
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
              ←
            </Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
              {selectedScopeEmployee ? `${selectedScopeEmployee.fullName} · Advances` : 'Salary Advances'}
            </Text>
            <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
              {activeBusinessName ?? 'Business'} · {activeCurrency} · Cash & Channel Ledger Only
            </Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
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
          <ListCard padding="sm">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 13, fontWeight: '700' }}>
                  Scoped Employee: {selectedScopeEmployee.fullName} ({selectedScopeEmployee.employeeCode})
                </Text>
                <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                  Status: {selectedScopeEmployee.status === 'ACTIVE' ? 'Active' : 'Inactive (Repayments allowed)'}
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

        {/* Summary Metrics */}
        {summary ? (
          <View style={styles.metricPair}>
            <View style={{ flex: 1 }}>
              <MetricCard
                compact
                title={selectedScopeEmployee ? 'Employee Open Balance' : 'Total Open Advances'}
                formattedAmount={formatMinorUnits(summary.totalOutstandingPaise, activeCurrency)}
                subtitle={`${summary.openAdvancesCount} Open · ${summary.settledAdvancesCount} Settled`}
                badgeText={`${summary.openAdvancesCount} Open`}
                badgeTone={summary.openAdvancesCount > 0 ? 'warning' : 'neutral'}
                accentColor={tokens.colors.primary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <MetricCard
                compact
                title="Physical Cash Drawer"
                formattedAmount={formatMinorUnits(summary.physicalCashBalancePaise, activeCurrency)}
                subtitle={`Total Repaid: ${formatMinorUnits(summary.totalRepaidPaise, activeCurrency)}`}
                badgeText={summary.physicalCashBalancePaise < 0 ? 'Negative Cash' : 'Cash Drawer'}
                badgeTone={summary.physicalCashBalancePaise < 0 ? 'warning' : 'success'}
                accentColor={tokens.colors.success}
              />
            </View>
          </View>
        ) : null}

        {/* Primary Action + Employee Selector */}
        {!summary?.isArchivedBusiness ? (
          <AppButton
            title="+ Issue Salary Advance"
            variant="primary"
            size="md"
            disabled={activeEmployees.length === 0}
            onPress={() => {
              if (selectedScopeEmployee?.status === 'ACTIVE') {
                setIssueEmpId(selectedScopeEmployee.id);
              }
              setIssueError(null);
              setIssueSheetOpen(true);
            }}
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

        {/* Status Filter Chips */}
        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.key;
            return (
              <Pressable
                key={f.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setStatusFilter(f.key)}
                style={[
                  styles.filterChip,
                  {
                    minHeight: tokens.minTouchTargetDp,
                    borderRadius: tokens.radius.md,
                    borderColor: active ? tokens.colors.borderFocus : tokens.colors.border,
                    backgroundColor: active ? tokens.colors.primarySoft : tokens.colors.surface,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? tokens.colors.primary : tokens.colors.textSecondary,
                    fontSize: 12,
                    fontWeight: active ? '700' : '600',
                  }}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Ledger List */}
        {loading ? (
          <View style={{ gap: tokens.spacing.sm }}>
            <LoadingSkeleton variant="listRow" count={3} />
          </View>
        ) : items.length === 0 ? (
          <EmptyState
            title="No Salary Advances Found"
            description={
              statusFilter === 'OPEN'
                ? 'No open salary advances match the current filter.'
                : 'No salary advances recorded for this selection yet.'
            }
            actionLabel={
              !summary?.isArchivedBusiness && activeEmployees.length > 0
                ? '+ Issue Salary Advance'
                : undefined
            }
            onAction={
              !summary?.isArchivedBusiness && activeEmployees.length > 0
                ? () => setIssueSheetOpen(true)
                : undefined
            }
          />
        ) : (
          <View style={{ gap: tokens.spacing.sm }}>
            {items.map((item) => {
              const badge = resolveAdvanceBadge(item.status);
              const isOpen = item.status === 'CREATED' || item.status === 'PARTIALLY_REPAID';
              return (
                <ListCard key={item.id} padding="md">
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={{ color: tokens.colors.textPrimary, fontSize: 15, fontWeight: '700' }}
                        >
                          {item.employeeName}{' '}
                          <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                            ({item.employeeCode})
                          </Text>
                        </Text>
                        <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                          Issued {formatDisplayIsoDate(item.issueDate)} ·{' '}
                          {getMethodLabel(item.paymentMethod)}
                          {item.employeeStatus === 'INACTIVE' ? ' · Inactive Staff' : ''}
                        </Text>
                      </View>
                      <StatusPill label={badge.label} tone={badge.tone} />
                    </View>

                    <View
                      style={[
                        styles.balanceStrip,
                        {
                          backgroundColor: tokens.colors.surfaceElevated,
                          borderColor: tokens.colors.border,
                          borderRadius: tokens.radius.sm,
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>Issued</Text>
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: 13,
                            fontWeight: '600',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatMinorUnits(item.advanceAmountPaise, activeCurrency)}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>Repaid</Text>
                        <Text
                          style={{
                            color: tokens.colors.success,
                            fontSize: 13,
                            fontWeight: '600',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatMinorUnits(item.repaidAmountPaise, activeCurrency)}
                        </Text>
                      </View>
                      <View style={{ flex: 1, alignItems: 'flex-end' }}>
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                          Outstanding
                        </Text>
                        <Text
                          style={{
                            color: isOpen ? tokens.colors.warning : tokens.colors.textPrimary,
                            fontSize: 14,
                            fontWeight: '700',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatMinorUnits(item.outstandingPaise, activeCurrency)}
                        </Text>
                      </View>
                    </View>

                    {item.notes ? (
                      <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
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
      </ScrollView>

      {/* Sheet 1: Issue Salary Advance */}
      <BottomSheetModal
        visible={issueSheetOpen}
        onClose={() => !issueBusy && setIssueSheetOpen(false)}
        title="Issue Salary Advance"
        subtitle="Creates Cash/Channel Outflow without affecting P&L (FIN-REC-001)"
      >
        <View style={{ gap: 12 }}>
          <SelectDropdown
            label="Active Employee"
            value={issueEmpId}
            options={activeEmployeeOptions}
            onSelect={(val) => setIssueEmpId(val)}
            required
            searchable={activeEmployeeOptions.length > 5}
            testID="adv-issue-employee-dropdown"
          />

          <CurrencyInput
            label="Advance Amount"
            amountPaise={issueAmountPaise}
            onChangePaise={setIssueAmountPaise}
            currencyCode={activeCurrency}
            allowZero={false}
            required
            testID="adv-issue-amount-input"
          />

          <DatePickerField
            label="Issue Date"
            valueIsoDate={issueDate}
            onChangeIsoDate={setIssueDate}
            required
            testID="adv-issue-date-input"
          />

          <View style={{ gap: 6 }}>
            <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
              Payment Method
            </Text>
            <View style={styles.filterRow}>
              {ADVANCE_PAYMENT_METHODS.map((m) => {
                const selected = issueMethod === m.value;
                return (
                  <Pressable
                    key={m.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setIssueMethod(m.value)}
                    style={[
                      styles.filterChip,
                      {
                        minHeight: tokens.minTouchTargetDp,
                        borderRadius: tokens.radius.md,
                        borderColor: selected ? tokens.colors.borderFocus : tokens.colors.border,
                        backgroundColor: selected ? tokens.colors.primarySoft : tokens.colors.surface,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: selected ? tokens.colors.primary : tokens.colors.textSecondary,
                        fontSize: 13,
                        fontWeight: selected ? '700' : '600',
                      }}
                    >
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {lowCashWarning ? (
            <ToastBanner
              visible
              tone="warning"
              title="Negative Cash Warning (W3-Q3)"
              message="Issuing this CASH advance exceeds your current Physical Cash Balance. You can still proceed if drawer cash is covered externally."
            />
          ) : null}

          <AppInput
            label="Notes (Optional)"
            value={issueNotes}
            onChangeText={setIssueNotes}
            placeholder="e.g. Festival or urgent advance"
            multiline
            testID="adv-issue-notes-input"
          />

          {issueError ? (
            <ToastBanner
              visible
              tone="error"
              title="Advance Not Saved"
              message={issueError}
              onDismiss={() => setIssueError(null)}
            />
          ) : null}

          <AppButton
            title="Save Salary Advance"
            variant="primary"
            loading={issueBusy}
            onPress={handleIssueAdvance}
            testID="adv-save-issue-btn"
          />
        </View>
      </BottomSheetModal>

      {/* Sheet 2: Record Manual Repayment */}
      <BottomSheetModal
        visible={repaySheetOpen && repayTarget !== null}
        onClose={() => !repayBusy && setRepaySheetOpen(false)}
        title="Record Manual Repayment"
        subtitle={
          repayTarget
            ? `${repayTarget.employeeName} · Outstanding ${formatMinorUnits(repayTarget.outstandingPaise, activeCurrency)}`
            : undefined
        }
      >
        {repayTarget ? (
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                Remaining Outstanding: {formatMinorUnits(repayTarget.outstandingPaise, activeCurrency)}
              </Text>
              <AppButton
                title="Full Balance"
                variant="outline"
                size="md"
                fullWidth={false}
                onPress={() => setRepayAmountPaise(repayTarget.outstandingPaise)}
                testID="adv-repay-full-btn"
              />
            </View>

            <CurrencyInput
              label="Repayment Amount"
              amountPaise={repayAmountPaise}
              onChangePaise={setRepayAmountPaise}
              currencyCode={activeCurrency}
              allowZero={false}
              required
              testID="adv-repay-amount-input"
            />

            <DatePickerField
              label="Repayment Date"
              valueIsoDate={repayDate}
              onChangeIsoDate={setRepayDate}
              required
              testID="adv-repay-date-input"
            />

            <View style={{ gap: 6 }}>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                Repayment Channel
              </Text>
              <View style={styles.filterRow}>
                {ADVANCE_PAYMENT_METHODS.map((m) => {
                  const selected = repayMethod === m.value;
                  return (
                    <Pressable
                      key={m.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setRepayMethod(m.value)}
                      style={[
                        styles.filterChip,
                        {
                          minHeight: tokens.minTouchTargetDp,
                          borderRadius: tokens.radius.md,
                          borderColor: selected ? tokens.colors.borderFocus : tokens.colors.border,
                          backgroundColor: selected ? tokens.colors.primarySoft : tokens.colors.surface,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: selected ? tokens.colors.primary : tokens.colors.textSecondary,
                          fontSize: 13,
                          fontWeight: selected ? '700' : '600',
                        }}
                      >
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <AppInput
              label="Repayment Notes (Optional)"
              value={repayNotes}
              onChangeText={setRepayNotes}
              placeholder="e.g. Partial settlement via UPI"
              testID="adv-repay-notes-input"
            />

            {repayError ? (
              <ToastBanner
                visible
                tone="error"
                title="Repayment Rejected"
                message={repayError}
                onDismiss={() => setRepayError(null)}
              />
            ) : null}

            <AppButton
              title="Save Manual Repayment"
              variant="primary"
              loading={repayBusy}
              onPress={handleRecordRepayment}
              testID="adv-save-repay-btn"
            />
          </View>
        ) : null}
      </BottomSheetModal>

      {/* Sheet 3: Advance Detail & Chronological Repayment Ledger */}
      <BottomSheetModal
        visible={selectedDetail !== null}
        onClose={() => setSelectedDetail(null)}
        title={selectedDetail ? `${selectedDetail.employeeName} · Advance Ledger` : 'Advance Details'}
        subtitle={
          selectedDetail
            ? `Issued ${formatDisplayIsoDate(selectedDetail.issueDate)} via ${getMethodLabel(selectedDetail.paymentMethod)}`
            : undefined
        }
      >
        {selectedDetail ? (
          <View style={{ gap: 14 }}>
            <View style={styles.rowBetween}>
              <StatusPill
                label={resolveAdvanceBadge(selectedDetail.status).label}
                tone={resolveAdvanceBadge(selectedDetail.status).tone}
              />
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: 16,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                Outstanding: {formatMinorUnits(selectedDetail.outstandingPaise, activeCurrency)}
              </Text>
            </View>

            <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
              Original Advance: {formatMinorUnits(selectedDetail.advanceAmountPaise, activeCurrency)} ·
              Repaid: {formatMinorUnits(selectedDetail.repaidAmountPaise, activeCurrency)}
            </Text>

            {selectedDetail.notes ? (
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                Notes: {selectedDetail.notes}
              </Text>
            ) : null}

            {selectedDetail.cancellationReason ? (
              <ToastBanner
                visible
                tone="info"
                title="Advance Cancelled"
                message={`Reason: ${selectedDetail.cancellationReason}`}
              />
            ) : null}

            <View style={styles.btnPair}>
              {(selectedDetail.status === 'CREATED' || selectedDetail.status === 'PARTIALLY_REPAID') &&
              !selectedDetail.isArchivedBusiness ? (
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Record Repayment"
                    variant="primary"
                    size="md"
                    onPress={() => openRepaySheet(selectedDetail)}
                    testID="adv-detail-repay-btn"
                  />
                </View>
              ) : null}

              {selectedDetail.canCancel ? (
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Cancel Advance"
                    variant="destructive"
                    size="md"
                    onPress={() => {
                      setAuditReason('');
                      setAuditError(null);
                      setAuditAction({
                        kind: 'CANCEL_ADVANCE',
                        advanceId: selectedDetail.id,
                        employeeName: selectedDetail.employeeName,
                        amountLabel: formatMinorUnits(
                          selectedDetail.advanceAmountPaise,
                          activeCurrency
                        ),
                      });
                    }}
                    testID="adv-cancel-btn"
                  />
                </View>
              ) : null}
            </View>

            {!selectedDetail.canCancel &&
            !selectedDetail.isArchivedBusiness &&
            selectedDetail.status === 'PARTIALLY_REPAID' ? (
              <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                Cancellation disabled once repayments exist (W3-Q2). Reverse manual repayments first if needed.
              </Text>
            ) : null}

            <View style={{ gap: 8 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '700' }}>
                Repayment History ({selectedDetail.repayments.length})
              </Text>

              {selectedDetail.repayments.length === 0 ? (
                <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                  No repayments recorded against this advance yet.
                </Text>
              ) : (
                selectedDetail.repayments.map((rep) => (
                  <ListCard key={rep.id} padding="sm">
                    <View style={{ gap: 6 }}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              color: tokens.colors.textPrimary,
                              fontSize: 14,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                              textDecorationLine:
                                rep.status === 'REVERSED' ? 'line-through' : 'none',
                            }}
                          >
                            {formatMinorUnits(rep.amountPaise, activeCurrency)} ·{' '}
                            {rep.repaymentSource === 'MANUAL'
                              ? getMethodLabel(rep.paymentMethod)
                              : 'Payroll Deduction'}
                          </Text>
                          <Text style={{ color: tokens.colors.textSecondary, fontSize: 11 }}>
                            {formatDisplayIsoDate(rep.repaymentDate)} ·{' '}
                            {rep.repaymentSource === 'MANUAL'
                              ? 'Manual Cash/Channel Inflow'
                              : 'Payroll Deduction (Wave 3 F7)'}
                          </Text>
                        </View>
                        <StatusPill
                          label={rep.status === 'REVERSED' ? 'Reversed' : 'Applied'}
                          tone={rep.status === 'REVERSED' ? 'danger' : 'success'}
                        />
                      </View>

                      {rep.notes ? (
                        <Text style={{ color: tokens.colors.textSecondary, fontSize: 11 }}>
                          Notes: {rep.notes}
                        </Text>
                      ) : null}

                      {rep.reversalReason ? (
                        <Text style={{ color: tokens.colors.error, fontSize: 11 }}>
                          Reversed: {rep.reversalReason}
                        </Text>
                      ) : null}

                      {rep.canReverse ? (
                        <AppButton
                          title="Reverse Manual Repayment"
                          variant="outline"
                          size="md"
                          onPress={() => {
                            setAuditReason('');
                            setAuditError(null);
                            setAuditAction({
                              kind: 'REVERSE_REPAYMENT',
                              repaymentId: rep.id,
                              amountLabel: formatMinorUnits(rep.amountPaise, activeCurrency),
                            });
                          }}
                          testID={`adv-reverse-rep-btn-${rep.id}`}
                        />
                      ) : null}
                    </View>
                  </ListCard>
                ))
              )}
            </View>
          </View>
        ) : null}
      </BottomSheetModal>

      {/* Sheet 4: Mandatory Reason Prompt + Confirmation for Cancel / Reverse */}
      <BottomSheetModal
        visible={auditAction !== null}
        onClose={() => !auditBusy && setAuditAction(null)}
        title={
          auditAction?.kind === 'CANCEL_ADVANCE'
            ? 'Cancel Salary Advance'
            : 'Reverse Manual Repayment'
        }
        subtitle={
          auditAction?.kind === 'CANCEL_ADVANCE'
            ? `Reverses ${auditAction.amountLabel} Cash/Channel Outflow for ${auditAction.employeeName}`
            : auditAction
              ? `Reverses ${auditAction.amountLabel} repayment and restores advance balance`
              : undefined
        }
      >
        {auditAction ? (
          <View style={{ gap: 12 }}>
            <AppInput
              label="Mandatory Audit Reason"
              value={auditReason}
              onChangeText={setAuditReason}
              placeholder="e.g. Entered wrong employee or duplicate entry"
              required
              testID="adv-audit-reason-input"
            />
            {auditError ? (
              <ToastBanner
                visible
                tone="error"
                title="Action Failed"
                message={auditError}
                onDismiss={() => setAuditError(null)}
              />
            ) : null}
            <AppButton
              title={
                auditAction.kind === 'CANCEL_ADVANCE'
                  ? 'Confirm Advance Cancellation'
                  : 'Confirm Repayment Reversal'
              }
              variant="destructive"
              loading={auditBusy}
              onPress={handleConfirmAuditAction}
              testID="adv-confirm-audit-btn"
            />
          </View>
        ) : null}
      </BottomSheetModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  headerBar: {
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  metricPair: {
    flexDirection: 'row',
    gap: 10,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    flex: 1,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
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
