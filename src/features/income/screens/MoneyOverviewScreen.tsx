import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  CashAndChannelSummary,
  CashPeriodPreset,
  ChannelFlowBreakdown,
} from '@features/cash/domain/cashPolicy';
import {
  isProtectedSalaryCategory,
  type ExpenseCategoryItem,
  type ExpenseListItem,
} from '@features/expenses/domain/expensePolicy';
import {
  resolveChannelDotColor,
  resolveIncomeTransactionBadge,
} from '@features/income/components/IncomeUiHelpers';
import type {
  IncomeCategoryItem,
  IncomeListItem,
  IncomePaymentMethod,
} from '@features/income/domain/incomePolicy';
import {
  AppButton,
  AppIcon,
  AppInput,
  BottomSheetModal,
  DatePickerField,
  EmptyState,
  FilterChipGroup,
  KeyValueRow,
  ListCard,
  LoadingSkeleton,
  MetricCard,
  ReportChartCard,
  SectionHeader,
  StatusPill,
  ToastBanner,
  TransactionRow,
  type FilterChipOption,
} from '@shared/components';
import { formatDisplayIsoDate, formatSignedCurrency } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

const PERIOD_FILTERS: ReadonlyArray<FilterChipOption<CashPeriodPreset>> = [
  { value: 'TODAY', label: 'Today', testID: 'money-filter-today' },
  { value: 'THIS_MONTH', label: 'This Month', testID: 'money-filter-month' },
  { value: 'ALL_TIME', label: 'All Time', testID: 'money-filter-all' },
  { value: 'CUSTOM', label: 'Custom', testID: 'money-filter-custom' },
];

export function MoneyOverviewScreen({
  refreshTrigger,
  onOpenIncomeLedger,
  onSelectIncome,
  onOpenExpenseLedger,
  onSelectExpense,
  onOpenClosedPeriods,
  onOpenCashAdjustments,
  onManageBusinesses,
}: {
  refreshTrigger: number;
  onOpenIncomeLedger: (openAddImmediately: boolean) => void;
  onSelectIncome: (incomeId: string) => void;
  onOpenExpenseLedger?: (openAddImmediately: boolean) => void;
  onSelectExpense?: (expenseId: string) => void;
  onOpenClosedPeriods?: () => void;
  onOpenCashAdjustments?: () => void;
  onManageBusinesses: () => void;
}) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [periodPreset, setPeriodPreset] = useState<CashPeriodPreset>('TODAY');
  const [customStartDate, setCustomStartDate] = useState<string>(todayLocalBusinessDate());
  const [customEndDate, setCustomEndDate] = useState<string>(todayLocalBusinessDate());

  const [loading, setLoading] = useState(
    !isLocked && Boolean(activeOwnerId && activeBusinessId)
  );
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [summary, setSummary] = useState<CashAndChannelSummary | null>(null);
  const [recentItems, setRecentItems] = useState<IncomeListItem[]>([]);
  const [recentExpenses, setRecentExpenses] = useState<ExpenseListItem[]>([]);
  const [totalIncomeCount, setTotalIncomeCount] = useState(0);
  const [totalExpenseCount, setTotalExpenseCount] = useState(0);
  const [totalActiveExpensePaise, setTotalActiveExpensePaise] = useState(toMoneyPaise(0));
  const [closedMonthCount, setClosedMonthCount] = useState(0);
  const [cashAdjustmentCount, setCashAdjustmentCount] = useState(0);
  const [showFinRecInfo, setShowFinRecInfo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Income Categories modal state (FR-INCOME-003)
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [categories, setCategories] = useState<IncomeCategoryItem[]>([]);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategory, setEditingCategory] = useState<IncomeCategoryItem | null>(null);
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryNotice, setCategoryNotice] = useState<string | null>(null);

  // Expense Categories modal state (FR-EXPENSE-003)
  const [expenseCategoriesOpen, setExpenseCategoriesOpen] = useState(false);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategoryItem[]>([]);
  const [newExpenseCategoryName, setNewExpenseCategoryName] = useState('');
  const [editingExpenseCategory, setEditingExpenseCategory] =
    useState<ExpenseCategoryItem | null>(null);
  const [expenseCategoryBusy, setExpenseCategoryBusy] = useState(false);
  const [expenseCategoryNotice, setExpenseCategoryNotice] = useState<string | null>(null);

  const requestIdRef = useRef(0);
  const prevScopeRef = useRef({ activeOwnerId, activeBusinessId });

  useEffect(() => {
    const prev = prevScopeRef.current;
    if (prev.activeOwnerId === activeOwnerId && prev.activeBusinessId === activeBusinessId) {
      return;
    }
    prevScopeRef.current = { activeOwnerId, activeBusinessId };
    setSummary(null);
    setRecentItems([]);
    setRecentExpenses([]);
    setCategoriesOpen(false);
    setExpenseCategoriesOpen(false);
    setErrorMsg(null);
  }, [activeOwnerId, activeBusinessId]);

  const loadData = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    if (isLocked || !activeOwnerId || !activeBusinessId) {
      setSummary(null);
      setRecentItems([]);
      setRecentExpenses([]);
      setTotalIncomeCount(0);
      setTotalExpenseCount(0);
      setTotalActiveExpensePaise(toMoneyPaise(0));
      setClosedMonthCount(0);
      setCashAdjustmentCount(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const [cashRes, cashAdjList, incRes, expRes] = await Promise.all([
        container.cashUseCases.getCashAndChannelSummary({
          preset: periodPreset,
          startDate: periodPreset === 'CUSTOM' ? customStartDate : undefined,
          endDate: periodPreset === 'CUSTOM' ? customEndDate : undefined,
        }),
        container.cashUseCases.listCashAdjustments({ includeReversed: false }),
        container.incomeUseCases.listIncome(),
        container.expenseUseCases.listExpenses(),
      ]);
      if (reqId !== requestIdRef.current) return;
      setSummary(cashRes);
      setCashAdjustmentCount(cashAdjList.activeCount);
      setIsArchivedBusiness(incRes.isArchivedBusiness);
      setTotalIncomeCount(incRes.totalActiveCount);
      setRecentItems(incRes.items.slice(0, 6));
      setTotalExpenseCount(expRes.totalActiveCount);
      setTotalActiveExpensePaise(expRes.totalActiveAmountPaise);
      setRecentExpenses(expRes.items.slice(0, 5));
      setClosedMonthCount(expRes.closedPeriodMonths.length);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load money overview.');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [isLocked, activeOwnerId, activeBusinessId, periodPreset, customStartDate, customEndDate]);

  useEffect(() => {
    loadData().catch(() => undefined);
  }, [loadData, refreshTrigger]);

  const loadCategories = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) return;
    const rows = await getAppContainer().incomeUseCases.listIncomeCategories(true);
    setCategories(rows);
  }, [activeOwnerId, activeBusinessId]);

  const handleOpenCategories = async () => {
    setCategoryNotice(null);
    setEditingCategory(null);
    setNewCategoryName('');
    await loadCategories();
    setCategoriesOpen(true);
  };

  const loadExpenseCategories = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) return;
    const rows = await getAppContainer().expenseUseCases.listExpenseCategories(true);
    setExpenseCategories(rows);
  }, [activeOwnerId, activeBusinessId]);

  const handleOpenExpenseCategories = async () => {
    setExpenseCategoryNotice(null);
    setEditingExpenseCategory(null);
    setNewExpenseCategoryName('');
    await loadExpenseCategories();
    setExpenseCategoriesOpen(true);
  };

  const handleSaveExpenseCategory = async () => {
    if (expenseCategoryBusy) return;
    setExpenseCategoryBusy(true);
    setExpenseCategoryNotice(null);
    try {
      const uc = getAppContainer().expenseUseCases;
      if (editingExpenseCategory) {
        await uc.renameExpenseCategory(editingExpenseCategory.id, newExpenseCategoryName);
        setEditingExpenseCategory(null);
        setNewExpenseCategoryName('');
        setExpenseCategoryNotice('Expense category renamed.');
      } else {
        await uc.createExpenseCategory(newExpenseCategoryName);
        setNewExpenseCategoryName('');
        setExpenseCategoryNotice('Expense category added.');
      }
      await Promise.all([loadExpenseCategories(), loadData()]);
    } catch (err) {
      setExpenseCategoryNotice(
        err instanceof Error ? err.message : 'Unable to update expense category.'
      );
    } finally {
      setExpenseCategoryBusy(false);
    }
  };

  const handleToggleExpenseCategory = async (cat: ExpenseCategoryItem) => {
    if (expenseCategoryBusy) return;
    setExpenseCategoryBusy(true);
    setExpenseCategoryNotice(null);
    try {
      await getAppContainer().expenseUseCases.setExpenseCategoryStatus(
        cat.id,
        cat.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
      );
      await loadExpenseCategories();
    } catch (err) {
      setExpenseCategoryNotice(
        err instanceof Error ? err.message : 'Unable to change expense category status.'
      );
    } finally {
      setExpenseCategoryBusy(false);
    }
  };

  const handleSaveCategory = async () => {
    if (categoryBusy) return;
    setCategoryBusy(true);
    setCategoryNotice(null);
    try {
      const container = getAppContainer();
      if (editingCategory) {
        await container.securityUseCases.renameCustomCategory(
          'INCOME',
          editingCategory.id,
          newCategoryName
        );
        setEditingCategory(null);
        setNewCategoryName('');
        setCategoryNotice('Income category renamed.');
      } else {
        await container.incomeUseCases.createIncomeCategory(newCategoryName);
        setNewCategoryName('');
        setCategoryNotice('Income category added.');
      }
      await Promise.all([loadCategories(), loadData()]);
    } catch (err) {
      setCategoryNotice(err instanceof Error ? err.message : 'Unable to update income category.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const handleToggleCategory = async (cat: IncomeCategoryItem) => {
    if (categoryBusy) return;
    setCategoryBusy(true);
    setCategoryNotice(null);
    try {
      await getAppContainer().securityUseCases.toggleCategoryStatus(
        'INCOME',
        cat.id,
        cat.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
      );
      await loadCategories();
    } catch (err) {
      setCategoryNotice(err instanceof Error ? err.message : 'Unable to change category status.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const periodRangeLabel = useMemo(() => {
    if (!summary?.startDate || !summary?.endDate) return 'All Dates';
    if (summary.startDate === summary.endDate) return formatDisplayIsoDate(summary.startDate);
    return `${formatDisplayIsoDate(summary.startDate)} – ${formatDisplayIsoDate(summary.endDate)}`;
  }, [summary]);

  const incomeChannelChartSeries = useMemo(() => {
    const ch = summary?.incomeChannelInflowsPaise;
    if (!ch) return [];
    return [
      { label: 'Cash', valuePaise: ch.cashPaise, color: tokens.colors.channels.cash },
      { label: 'UPI', valuePaise: ch.upiPaise, color: tokens.colors.channels.upi },
      { label: 'Bank', valuePaise: ch.bankPaise, color: tokens.colors.channels.bank },
      { label: 'Card', valuePaise: ch.cardPaise, color: tokens.colors.channels.card },
    ];
  }, [summary, tokens.colors.channels]);

  const totalIncomeChannelInflow = useMemo(
    () => incomeChannelChartSeries.reduce((acc, s) => acc + s.valuePaise, 0),
    [incomeChannelChartSeries]
  );

  if (!activeBusinessId) {
    return (
      <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
        <EmptyState
          icon="building"
          title="No Active Business Selected"
          description="Select or create an active business before recording or reviewing income transactions."
          actionLabel="Open Business Switcher"
          onAction={onManageBusinesses}
        />
      </View>
    );
  }

  return (
    <>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          padding: tokens.spacing.md,
          gap: tokens.spacing.mdCompact,
          paddingBottom: tokens.spacing.xl,
        }}
      >
        {isArchivedBusiness ? (
          <ToastBanner
            visible
            tone="warning"
            title="Archived Business (OD-001)"
            message="This business is read-only. Historical income entries and categories can be viewed but not modified."
            testID="money-archived-banner"
          />
        ) : null}

        {errorMsg ? (
          <View style={{ gap: tokens.spacing.sm }}>
            <ToastBanner
              visible
              tone="error"
              title="Money Overview Error"
              message={errorMsg}
              onDismiss={() => setErrorMsg(null)}
              testID="money-error-banner"
            />
            <AppButton
              title="Retry"
              variant="secondary"
              leftIcon="refresh"
              onPress={() => {
                loadData().catch(() => undefined);
              }}
              testID="money-retry-btn"
            />
          </View>
        ) : null}

        {loading && !summary ? (
          <View style={{ gap: tokens.spacing.mdCompact }} testID="money-loading-skeleton">
            <LoadingSkeleton variant="metric" count={2} />
            <LoadingSkeleton variant="listRow" count={3} />
          </View>
        ) : (
          <>
            {/* Period Filter (FR-CASH-001, FR-CASH-002, Owner Q4: default Today) */}
            <ListCard padding="md" variant="tinted">
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="Money & Cash Period"
                  subtitle={`${activeBusinessName ?? 'Business'} · Cash-basis view`}
                  rightSlot={<StatusPill label={periodRangeLabel} tone="info" />}
                />

                <FilterChipGroup
                  scrollable
                  options={PERIOD_FILTERS}
                  value={periodPreset}
                  onChange={setPeriodPreset}
                  testID="money-period-filter-group"
                />

                {periodPreset === 'CUSTOM' ? (
                  <View style={styles.responsiveRow}>
                    <View style={styles.responsiveHalf}>
                      <DatePickerField
                        label="From Date"
                        valueIsoDate={customStartDate}
                        onChangeIsoDate={setCustomStartDate}
                        testID="money-custom-start-date"
                      />
                    </View>
                    <View style={styles.responsiveHalf}>
                      <DatePickerField
                        label="To Date"
                        valueIsoDate={customEndDate}
                        onChangeIsoDate={setCustomEndDate}
                        testID="money-custom-end-date"
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            </ListCard>

            {/* Physical Cash Balance Hero Card (FIN-REC-001) */}
            <MetricCard
              title="Cash Balance"
              iconName="wallet"
              tint={summary?.hasNegativeCashBalance ? 'warning' : 'primary'}
              formattedAmount={formatMinorUnits(
                summary?.physicalCashBalancePaise ?? toMoneyPaise(0),
                activeCurrency
              )}
              subtitle={`${activeBusinessName ?? 'Business'} · Cumulative CASH drawer${
                summary?.asOfDate && summary.asOfDate !== '9999-12-31'
                  ? ` as of ${formatDisplayIsoDate(summary.asOfDate)}`
                  : ''
              }`}
              badgeText={summary?.hasNegativeCashBalance ? 'Negative Cash' : 'Cash Drawer'}
              badgeTone={summary?.hasNegativeCashBalance ? 'warning' : 'info'}
              onInfoPress={() => setShowFinRecInfo(true)}
              testID="money-cash-balance-card"
            />

            {summary?.hasNegativeCashBalance ? (
              <ToastBanner
                visible
                tone="warning"
                title="Negative Physical Cash Balance"
                message="Cash outflows exceed recorded cash drawer inflows. Open Cash Adjustments (SCR-20) to set Opening Cash or log an Owner Deposit."
                testID="money-negative-cash-banner"
              />
            ) : null}

            {onOpenCashAdjustments ? (
              <AppButton
                title={
                  cashAdjustmentCount > 0
                    ? `Cash Drawer & Opening Cash (${cashAdjustmentCount} active)`
                    : 'Cash Drawer & Opening Cash (OD-014)'
                }
                variant="secondary"
                leftIcon="sliders"
                onPress={onOpenCashAdjustments}
                testID="money-open-cash-adjustments-btn"
              />
            ) : null}

            {/* FIN-REC-001 Separated Metrics */}
            <View style={{ gap: tokens.spacing.xs }}>
              <SectionHeader
                title="Period Financial Overview"
                subtitle="Separated per FIN-REC-001 policy"
              />
              <View style={styles.responsiveRow}>
                <View style={styles.responsiveHalf}>
                  <MetricCard
                    compact
                    tint="success"
                    iconName="chart"
                    title="Operating Surplus"
                    formattedAmount={formatMinorUnits(
                      summary?.finRec.operatingSurplusPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}
                    subtitle="Active income minus expenses"
                    testID="money-operating-surplus-card"
                  />
                </View>
                <View style={styles.responsiveHalf}>
                  <MetricCard
                    compact
                    tint="info"
                    title="Cash-Basis Net Profit"
                    formattedAmount={formatMinorUnits(
                      summary?.finRec.cashBasisNetProfitPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}
                    subtitle="Cash-basis mgmt metric"
                    onInfoPress={() => setShowFinRecInfo(true)}
                    testID="money-cash-basis-profit-card"
                  />
                </View>
              </View>

              <MetricCard
                compact
                tint="warning"
                iconName="payroll"
                title="Payable Salaries (Shown Separately)"
                formattedAmount={formatMinorUnits(
                  summary?.finRec.payableSalariesPaise ?? toMoneyPaise(0),
                  activeCurrency
                )}
                subtitle="Excluded from Cash-Basis Net Profit until paid (FIN-REC-001)"
                badgeText="Separate Metric"
                badgeTone="neutral"
                testID="money-payable-salaries-card"
              />
            </View>

            {/* Payment Channels Summary (Cash, UPI, Bank, Card — In / Out / Net) */}
            <ListCard padding="md" testID="money-channels-card">
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="Payment Channels Summary"
                  subtitle="Inflows & outflows across Cash, UPI, Bank & Card"
                  rightSlot={
                    <StatusPill label={`${totalIncomeCount} inc · ${totalExpenseCount} exp`} tone="info" />
                  }
                />

                <View style={styles.channelGrid}>
                  <ChannelCell
                    label="Cash"
                    method="CASH"
                    flow={summary?.channels.CASH}
                    currencyCode={activeCurrency}
                  />
                  <ChannelCell
                    label="UPI"
                    method="UPI"
                    flow={summary?.channels.UPI}
                    currencyCode={activeCurrency}
                  />
                  <ChannelCell
                    label="Bank"
                    method="BANK"
                    flow={summary?.channels.BANK}
                    currencyCode={activeCurrency}
                  />
                  <ChannelCell
                    label="Card"
                    method="CARD"
                    flow={summary?.channels.CARD}
                    currencyCode={activeCurrency}
                  />
                </View>

                <View
                  style={[
                    styles.cashBreakdownStrip,
                    {
                      borderColor: tokens.colors.border,
                      backgroundColor: tokens.colors.surfaceAlt,
                      borderRadius: tokens.radius.medium,
                    },
                  ]}
                >
                  <KeyValueRow
                    label="Period Cash Received"
                    value={formatMinorUnits(
                      summary?.cashBreakdown.cashReceivedPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}
                    valueTone="success"
                  />
                  <KeyValueRow
                    label="Period Cash Paid Out"
                    value={formatMinorUnits(
                      summary?.cashBreakdown.cashPaidPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}
                    valueTone="warning"
                  />
                  <KeyValueRow
                    label="Drawer Adjustments (Non-P&L)"
                    value={`+${formatMinorUnits(
                      summary?.cashBreakdown.openingAndDrawerInflowsPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )} / −${formatMinorUnits(
                      summary?.cashBreakdown.drawerOutflowsPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}`}
                    showDivider={false}
                  />
                </View>
              </View>
            </ListCard>

            {/* Income Channel Distribution Chart (Supported Data Only) */}
            {totalIncomeChannelInflow > 0 ? (
              <ReportChartCard
                title="Income by Payment Channel"
                subtitle={`Active income inflows (${periodRangeLabel})`}
                currencyCode={activeCurrency}
                series={incomeChannelChartSeries}
                chartType="horizontalBar"
                emptyMessage="Record income to compare Cash, UPI, Bank, and Card inflows."
                testID="money-income-channel-chart"
              />
            ) : null}

            {/* Primary Income & Expense Actions */}
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="Quick Actions"
                  subtitle="Record offline income, inspect ledgers & manage categories"
                />

                <View style={styles.responsiveRow}>
                  <View style={styles.responsiveHalf}>
                    <AppButton
                      title="+ Record Income"
                      variant="primary"
                      disabled={isArchivedBusiness}
                      onPress={() => onOpenIncomeLedger(true)}
                      testID="money-record-income-btn"
                    />
                  </View>
                  <View style={styles.responsiveHalf}>
                    <AppButton
                      title="Income Ledger"
                      variant="secondary"
                      leftIcon="wallet"
                      onPress={() => onOpenIncomeLedger(false)}
                      testID="money-open-income-ledger-btn"
                    />
                  </View>
                </View>

                <AppButton
                  title="Manage Income Categories"
                  variant="outline"
                  size="md"
                  leftIcon="sliders"
                  onPress={() => {
                    handleOpenCategories().catch(() => undefined);
                  }}
                  testID="money-manage-categories-btn"
                />

                {onOpenExpenseLedger ? (
                  <>
                    <View style={styles.responsiveRow}>
                      <View style={styles.responsiveHalf}>
                        <AppButton
                          title="+ Record Expense"
                          variant="primary"
                          disabled={isArchivedBusiness}
                          onPress={() => onOpenExpenseLedger(true)}
                          testID="money-record-expense-btn"
                        />
                      </View>
                      <View style={styles.responsiveHalf}>
                        <AppButton
                          title="Expense Ledger"
                          variant="secondary"
                          onPress={() => onOpenExpenseLedger(false)}
                          testID="money-open-expense-ledger-btn"
                        />
                      </View>
                    </View>

                    <View style={styles.responsiveRow}>
                      <View style={styles.responsiveHalf}>
                        <AppButton
                          title="Expense Categories"
                          variant="outline"
                          size="md"
                          onPress={() => {
                            handleOpenExpenseCategories().catch(() => undefined);
                          }}
                          testID="money-manage-expense-categories-btn"
                        />
                      </View>
                      {onOpenClosedPeriods ? (
                        <View style={styles.responsiveHalf}>
                          <AppButton
                            title={
                              closedMonthCount > 0 ? `Month Close (${closedMonthCount})` : 'Month Close'
                            }
                            variant="outline"
                            size="md"
                            leftIcon="lock"
                            onPress={onOpenClosedPeriods}
                            testID="money-open-closed-periods-btn"
                          />
                        </View>
                      ) : null}
                    </View>
                  </>
                ) : null}
              </View>
            </ListCard>

            {/* Recent Income Entries */}
            <ListCard padding="md">
              <View style={{ gap: tokens.spacing.sm }}>
                <SectionHeader
                  title="Recent Income Entries"
                  subtitle={`${totalIncomeCount} active in business`}
                  actionLabel="View All"
                  onAction={() => onOpenIncomeLedger(false)}
                />

                {recentItems.length === 0 ? (
                  <EmptyState
                    icon="wallet"
                    title="No Income Recorded Yet"
                    description="Record daily sales, service income, or receipts offline via Cash, UPI, Bank, or Card."
                    actionLabel={!isArchivedBusiness ? '+ Record First Income' : undefined}
                    onAction={!isArchivedBusiness ? () => onOpenIncomeLedger(true) : undefined}
                  />
                ) : (
                  <View style={{ gap: tokens.spacing.xs }}>
                    {recentItems.map((item) => (
                      <TransactionRow
                        key={item.id}
                        title={item.description || item.referenceNo || item.categoryName}
                        categoryName={item.categoryName}
                        dateIso={item.transactionDate}
                        amountPaise={item.amountPaise}
                        currencyCode={activeCurrency}
                        direction="INFLOW"
                        paymentMethod={item.paymentMethod}
                        statusBadge={resolveIncomeTransactionBadge(item)}
                        onPress={() => onSelectIncome(item.id)}
                        testID={`money-recent-income-${item.id}`}
                      />
                    ))}
                  </View>
                )}
              </View>
            </ListCard>

            {/* Recent Expense Entries */}
            {onOpenExpenseLedger ? (
              <ListCard padding="md">
                <View style={{ gap: tokens.spacing.sm }}>
                  <SectionHeader
                    title="Recent Expense Entries"
                    subtitle={`${totalExpenseCount} active · ${formatMinorUnits(
                      totalActiveExpensePaise,
                      activeCurrency
                    )}`}
                    actionLabel="View All"
                    onAction={() => onOpenExpenseLedger(false)}
                  />

                  {recentExpenses.length === 0 ? (
                    <EmptyState
                      icon="wallet"
                      title="No Expenses Recorded Yet"
                      description="Record rent, electricity, supplier bills, or transport outflows offline via Cash, UPI, Bank, or Card."
                      actionLabel={!isArchivedBusiness ? '+ Record First Expense' : undefined}
                      onAction={!isArchivedBusiness ? () => onOpenExpenseLedger(true) : undefined}
                    />
                  ) : (
                    <View style={{ gap: tokens.spacing.xs }}>
                      {recentExpenses.map((item) => (
                        <TransactionRow
                          key={item.id}
                          title={item.vendorName || item.description || item.categoryName}
                          categoryName={item.categoryName}
                          dateIso={item.transactionDate}
                          amountPaise={item.amountPaise}
                          currencyCode={activeCurrency}
                          direction="OUTFLOW"
                          paymentMethod={item.paymentMethod}
                          statusBadge={
                            item.status === 'REVERSED'
                              ? 'REVERSED'
                              : item.isSalaryLinked
                                ? 'SALARY_LINKED'
                                : item.isClosedMonth
                                  ? 'CLOSED_MONTH'
                                  : item.attachment
                                    ? 'HAS_RECEIPT'
                                    : undefined
                          }
                          onPress={() => onSelectExpense?.(item.id)}
                        />
                      ))}
                    </View>
                  )}
                </View>
              </ListCard>
            ) : null}
          </>
        )}
      </ScrollView>

      <BottomSheetModal
        visible={showFinRecInfo}
        title="Financial Metrics Policy (FIN-REC-001)"
        subtitle="Cash-basis management metrics, not accrual or tax accounting"
        onClose={() => setShowFinRecInfo(false)}
      >
        <View style={{ gap: tokens.spacing.sm }}>
          <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
            • Cash Balance counts strictly Cash inflows minus Cash outflows. UPI, Bank, and Card
            inflows never inflate physical drawer cash.
          </Text>
          <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
            • Cash-Basis Net Profit = Total Active Income − Non-Salary Operating Expenses − Paid
            Salary Expenses.
          </Text>
          <Text style={{ color: tokens.colors.warning, fontSize: 14, lineHeight: 20 }}>
            • Payable Salaries are tracked and shown separately until salary payout occurs.
          </Text>
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={categoriesOpen}
        title="Income Categories"
        subtitle={`${activeBusinessName ?? 'Business'} · Default & custom revenue sources`}
        onClose={() => setCategoriesOpen(false)}
      >
        {categoryNotice ? (
          <ToastBanner
            visible
            tone={
              categoryNotice.toLowerCase().includes('unable') ||
              categoryNotice.toLowerCase().includes('already') ||
              categoryNotice.toLowerCase().includes('archived') ||
              categoryNotice.toLowerCase().includes('invalid')
                ? 'error'
                : 'success'
            }
            title="Category Update"
            message={categoryNotice}
            onDismiss={() => setCategoryNotice(null)}
          />
        ) : null}

        {!isArchivedBusiness ? (
          <View style={{ gap: tokens.spacing.sm }}>
            <AppInput
              label={editingCategory ? `Rename "${editingCategory.name}"` : 'New Custom Category'}
              value={newCategoryName}
              onChangeText={setNewCategoryName}
              placeholder="e.g. Online Delivery Orders"
              testID="income-category-name-input"
            />
            <View style={styles.responsiveRow}>
              {editingCategory ? (
                <View style={styles.responsiveHalf}>
                  <AppButton
                    title="Cancel"
                    variant="outline"
                    size="md"
                    onPress={() => {
                      setEditingCategory(null);
                      setNewCategoryName('');
                    }}
                  />
                </View>
              ) : null}
              <View style={styles.responsiveHalf}>
                <AppButton
                  title={editingCategory ? 'Save Name' : '+ Add Category'}
                  variant="primary"
                  size="md"
                  loading={categoryBusy}
                  onPress={() => {
                    handleSaveCategory().catch(() => undefined);
                  }}
                  testID="save-income-category-btn"
                />
              </View>
            </View>
          </View>
        ) : null}

        <View style={{ gap: tokens.spacing.xs }}>
          {categories.map((cat) => (
            <View
              key={cat.id}
              style={[
                styles.catRow,
                {
                  borderColor: tokens.colors.border,
                  backgroundColor: tokens.colors.surfaceAlt,
                  borderRadius: tokens.radius.medium,
                },
              ]}
            >
              <View style={[styles.catIconBox, { backgroundColor: tokens.colors.surfaceTint }]}>
                <AppIcon name="wallet" size={16} color={tokens.colors.primary} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    color: tokens.colors.textPrimary,
                    fontSize: tokens.typography.body.fontSize,
                    fontWeight: '700',
                  }}
                >
                  {cat.name}
                </Text>
                <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                  {cat.isSystemDefault ? 'System Default' : 'Custom'} ·{' '}
                  {cat.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                </Text>
              </View>

              {!isArchivedBusiness ? (
                <View style={styles.catActions}>
                  <AppButton
                    title="Rename"
                    variant="outline"
                    size="md"
                    fullWidth={false}
                    onPress={() => {
                      setEditingCategory(cat);
                      setNewCategoryName(cat.name);
                    }}
                  />
                  <AppButton
                    title={cat.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                    variant={cat.status === 'ACTIVE' ? 'ghost' : 'secondary'}
                    size="md"
                    fullWidth={false}
                    onPress={() => {
                      handleToggleCategory(cat).catch(() => undefined);
                    }}
                  />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={expenseCategoriesOpen}
        title="Expense Categories"
        subtitle={`${activeBusinessName ?? 'Business'} · Salary Payments stays protected`}
        onClose={() => setExpenseCategoriesOpen(false)}
      >
        {expenseCategoryNotice ? (
          <ToastBanner
            visible
            tone={
              expenseCategoryNotice.toLowerCase().includes('unable') ||
              expenseCategoryNotice.toLowerCase().includes('already') ||
              expenseCategoryNotice.toLowerCase().includes('archived') ||
              expenseCategoryNotice.toLowerCase().includes('protected') ||
              expenseCategoryNotice.toLowerCase().includes('invalid')
                ? 'error'
                : 'success'
            }
            title="Expense Category Update"
            message={expenseCategoryNotice}
            onDismiss={() => setExpenseCategoryNotice(null)}
          />
        ) : null}

        {!isArchivedBusiness ? (
          <View style={{ gap: tokens.spacing.sm }}>
            <AppInput
              label={
                editingExpenseCategory
                  ? `Rename "${editingExpenseCategory.name}"`
                  : 'New Custom Expense Category'
              }
              value={newExpenseCategoryName}
              onChangeText={setNewExpenseCategoryName}
              placeholder="e.g. Fuel & Local Transport"
              testID="expense-category-name-input"
            />
            <View style={styles.responsiveRow}>
              {editingExpenseCategory ? (
                <View style={styles.responsiveHalf}>
                  <AppButton
                    title="Cancel"
                    variant="outline"
                    size="md"
                    onPress={() => {
                      setEditingExpenseCategory(null);
                      setNewExpenseCategoryName('');
                    }}
                  />
                </View>
              ) : null}
              <View style={styles.responsiveHalf}>
                <AppButton
                  title={editingExpenseCategory ? 'Save Name' : '+ Add Category'}
                  variant="primary"
                  size="md"
                  loading={expenseCategoryBusy}
                  onPress={() => {
                    handleSaveExpenseCategory().catch(() => undefined);
                  }}
                  testID="save-expense-category-btn"
                />
              </View>
            </View>
          </View>
        ) : null}

        <View style={{ gap: tokens.spacing.xs }}>
          {expenseCategories.map((cat) => {
            const isProtected = isProtectedSalaryCategory(cat);
            return (
              <View
                key={cat.id}
                style={[
                  styles.catRow,
                  {
                    borderColor: tokens.colors.border,
                    backgroundColor: tokens.colors.surfaceAlt,
                    borderRadius: tokens.radius.medium,
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: tokens.typography.body.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    {cat.name}
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                    {isProtected
                      ? 'System Protected · Payroll Only'
                      : `${cat.isSystemDefault ? 'System Default' : 'Custom'} · ${
                          cat.status === 'ACTIVE' ? 'Active' : 'Inactive'
                        }`}
                  </Text>
                </View>

                {!isArchivedBusiness && !isProtected ? (
                  <View style={styles.catActions}>
                    <AppButton
                      title="Rename"
                      variant="outline"
                      size="md"
                      fullWidth={false}
                      onPress={() => {
                        setEditingExpenseCategory(cat);
                        setNewExpenseCategoryName(cat.name);
                      }}
                    />
                    <AppButton
                      title={cat.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                      variant={cat.status === 'ACTIVE' ? 'ghost' : 'secondary'}
                      size="md"
                      fullWidth={false}
                      onPress={() => {
                        handleToggleExpenseCategory(cat).catch(() => undefined);
                      }}
                    />
                  </View>
                ) : isProtected ? (
                  <StatusPill label="Protected" tone="info" />
                ) : null}
              </View>
            );
          })}
        </View>
      </BottomSheetModal>
    </>
  );
}

function ChannelCell({
  label,
  method,
  flow,
  currencyCode,
}: {
  label: string;
  method: IncomePaymentMethod;
  flow?: ChannelFlowBreakdown;
  currencyCode: string;
}) {
  const { tokens } = useAppTheme();
  const net = flow?.netPaise ?? toMoneyPaise(0);
  const inflows = flow?.inflowsPaise ?? toMoneyPaise(0);
  const outflows = flow?.outflowsPaise ?? toMoneyPaise(0);
  const dotColor = resolveChannelDotColor(tokens, method);

  return (
    <View
      style={[
        styles.channelCell,
        {
          borderColor: tokens.colors.border,
          backgroundColor: tokens.colors.surfaceAlt,
          borderRadius: tokens.radius.medium,
        },
      ]}
    >
      <View style={styles.dotRow}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
          {label}
        </Text>
      </View>
      <Text
        numberOfLines={1}
        style={{
          color: tokens.colors.textPrimary,
          fontSize: tokens.typography.body.fontSize,
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
        }}
      >
        {formatSignedCurrency(net, 'NET', currencyCode)}
      </Text>
      <Text
        numberOfLines={2}
        style={{
          color: tokens.colors.textMuted,
          fontSize: 11,
          fontVariant: ['tabular-nums'],
        }}
      >
        In {formatMinorUnits(inflows, currencyCode)} · Out {formatMinorUnits(outflows, currencyCode)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  responsiveRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  responsiveHalf: {
    flexGrow: 1,
    flexBasis: 148,
  },
  channelGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  channelCell: {
    flexGrow: 1,
    flexBasis: 140,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  cashBreakdownStrip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  catRow: {
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  catIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catActions: {
    flexDirection: 'row',
    gap: 6,
  },
});
