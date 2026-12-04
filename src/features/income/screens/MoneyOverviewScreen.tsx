import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getAppContainer } from '@app/container';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  FinRecMetricsSummary,
  IncomeCategoryItem,
  IncomeListItem,
} from '@features/income/domain/incomePolicy';
import {
  isProtectedSalaryCategory,
  type ExpenseCategoryItem,
  type ExpenseListItem,
} from '@features/expenses/domain/expensePolicy';
import {
  AppButton,
  AppInput,
  BottomSheetModal,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  MetricCard,
  StatusPill,
  ToastBanner,
  TransactionRow,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

export function MoneyOverviewScreen({
  refreshTrigger,
  onOpenIncomeLedger,
  onSelectIncome,
  onOpenExpenseLedger,
  onSelectExpense,
  onOpenClosedPeriods,
  onManageBusinesses,
}: {
  refreshTrigger: number;
  onOpenIncomeLedger: (openAddImmediately: boolean) => void;
  onSelectIncome: (incomeId: string) => void;
  onOpenExpenseLedger?: (openAddImmediately: boolean) => void;
  onSelectExpense?: (expenseId: string) => void;
  onOpenClosedPeriods?: () => void;
  onManageBusinesses: () => void;
}) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

  const [loading, setLoading] = useState(true);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [summary, setSummary] = useState<FinRecMetricsSummary | null>(null);
  const [recentItems, setRecentItems] = useState<IncomeListItem[]>([]);
  const [recentExpenses, setRecentExpenses] = useState<ExpenseListItem[]>([]);
  const [totalIncomeCount, setTotalIncomeCount] = useState(0);
  const [totalExpenseCount, setTotalExpenseCount] = useState(0);
  const [totalActiveExpensePaise, setTotalActiveExpensePaise] = useState(toMoneyPaise(0));
  const [closedMonthCount, setClosedMonthCount] = useState(0);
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
  const [editingExpenseCategory, setEditingExpenseCategory] = useState<ExpenseCategoryItem | null>(
    null
  );
  const [expenseCategoryBusy, setExpenseCategoryBusy] = useState(false);
  const [expenseCategoryNotice, setExpenseCategoryNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setSummary(null);
      setRecentItems([]);
      setRecentExpenses([]);
      setTotalIncomeCount(0);
      setTotalExpenseCount(0);
      setTotalActiveExpensePaise(toMoneyPaise(0));
      setClosedMonthCount(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const container = getAppContainer();
      const [finRec, incRes, expRes] = await Promise.all([
        container.incomeUseCases.getFinRecSummary(),
        container.incomeUseCases.listIncome(),
        container.expenseUseCases.listExpenses(),
      ]);
      setSummary(finRec);
      setIsArchivedBusiness(incRes.isArchivedBusiness);
      setTotalIncomeCount(incRes.totalActiveCount);
      setRecentItems(incRes.items.slice(0, 6));
      setTotalExpenseCount(expRes.totalActiveCount);
      setTotalActiveExpensePaise(expRes.totalActiveAmountPaise);
      setRecentExpenses(expRes.items.slice(0, 5));
      setClosedMonthCount(expRes.closedPeriodMonths.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load money overview.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId]);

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

  if (!activeBusinessId) {
    return (
      <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
        <EmptyState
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
      <ScrollView contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md, paddingBottom: 32 }}>
        {isArchivedBusiness ? (
          <ToastBanner
            visible
            tone="warning"
            title="Archived Business (OD-001)"
            message="This business is read-only. Historical income entries and categories can be viewed but not modified."
          />
        ) : null}

        {errorMsg ? (
          <ToastBanner
            visible
            tone="error"
            title="Money Overview Error"
            message={errorMsg}
            onDismiss={() => setErrorMsg(null)}
          />
        ) : null}

        {loading && !summary ? (
          <LoadingSkeleton variant="detail" count={2} />
        ) : (
          <>
            <MetricCard
              title="Physical Cash Balance"
              formattedAmount={formatMinorUnits(
                summary?.physicalCashBalancePaise ?? toMoneyPaise(0),
                activeCurrency
              )}
              subtitle={`${activeBusinessName ?? 'Business'} · Strictly CASH drawer inflows minus CASH outflows`}
              badgeText="Cash Drawer"
              badgeTone="info"
              accentColor={tokens.colors.channels.cash}
              onInfoPress={() => setShowFinRecInfo(true)}
            />

            {/* Channel Inflows Summary */}
            <ListCard padding="md">
              <View style={{ gap: 10 }}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                    Income Channels Summary
                  </Text>
                  <StatusPill label={`${totalIncomeCount} active`} tone="info" />
                </View>

                <View style={styles.channelGrid}>
                  <ChannelCell
                    label="Cash"
                    dotColor={tokens.colors.channels.cash}
                    value={formatMinorUnits(
                      summary?.channelInflowsPaise.cashPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}
                  />
                  <ChannelCell
                    label="UPI"
                    dotColor={tokens.colors.channels.upi}
                    value={formatMinorUnits(
                      summary?.channelInflowsPaise.upiPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}
                  />
                  <ChannelCell
                    label="Bank"
                    dotColor={tokens.colors.channels.bank}
                    value={formatMinorUnits(
                      summary?.channelInflowsPaise.bankPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}
                  />
                  <ChannelCell
                    label="Card"
                    dotColor={tokens.colors.channels.card}
                    value={formatMinorUnits(
                      summary?.channelInflowsPaise.cardPaise ?? toMoneyPaise(0),
                      activeCurrency
                    )}
                  />
                </View>
              </View>
            </ListCard>

            {/* FIN-REC-001 Separated Metrics */}
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <MetricCard
                  compact
                  title="Operating Surplus"
                  formattedAmount={formatMinorUnits(
                    summary?.operatingSurplusPaise ?? toMoneyPaise(0),
                    activeCurrency
                  )}
                  subtitle="Active income minus expenses"
                />
              </View>
              <View style={{ flex: 1 }}>
                <MetricCard
                  compact
                  title="Cash-Basis Net Profit"
                  formattedAmount={formatMinorUnits(
                    summary?.cashBasisNetProfitPaise ?? toMoneyPaise(0),
                    activeCurrency
                  )}
                  subtitle="Cash-basis mgmt metric"
                  onInfoPress={() => setShowFinRecInfo(true)}
                />
              </View>
            </View>

            <MetricCard
              compact
              title="Payable Salaries (Shown Separately)"
              formattedAmount={formatMinorUnits(
                summary?.payableSalariesPaise ?? toMoneyPaise(0),
                activeCurrency
              )}
              subtitle="Excluded from Cash-Basis Net Profit until paid (FIN-REC-001)"
              badgeText="Separate Metric"
              badgeTone="neutral"
              accentColor={tokens.colors.warning}
            />

            {/* Primary Income Actions */}
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="+ Record Income"
                  variant="primary"
                  disabled={isArchivedBusiness}
                  onPress={() => onOpenIncomeLedger(true)}
                  testID="money-record-income-btn"
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Income Ledger"
                  variant="secondary"
                  onPress={() => onOpenIncomeLedger(false)}
                  testID="money-open-income-ledger-btn"
                />
              </View>
            </View>

            <AppButton
              title="Manage Income Categories"
              variant="outline"
              size="md"
              onPress={() => {
                handleOpenCategories().catch(() => undefined);
              }}
              testID="money-manage-categories-btn"
            />

            {/* Expense & Month Closing Controls (Feature 9) */}
            {onOpenExpenseLedger ? (
              <View style={{ gap: 10 }}>
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="+ Record Expense"
                      variant="primary"
                      disabled={isArchivedBusiness}
                      onPress={() => onOpenExpenseLedger(true)}
                      testID="money-record-expense-btn"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppButton
                      title="Expense Ledger"
                      variant="secondary"
                      onPress={() => onOpenExpenseLedger(false)}
                      testID="money-open-expense-ledger-btn"
                    />
                  </View>
                </View>

                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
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
                    <View style={{ flex: 1 }}>
                      <AppButton
                        title={closedMonthCount > 0 ? `Month Close (${closedMonthCount})` : 'Month Close'}
                        variant="outline"
                        size="md"
                        onPress={onOpenClosedPeriods}
                        testID="money-open-closed-periods-btn"
                      />
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* Recent Income Entries */}
            <ListCard padding="md">
              <View style={{ gap: 10 }}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                    Recent Income Entries
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onOpenIncomeLedger(false)}
                    style={{
                      minHeight: tokens.minTouchTargetDp,
                      justifyContent: 'center',
                      paddingHorizontal: 8,
                    }}
                  >
                    <Text style={{ color: tokens.colors.primary, fontSize: 13, fontWeight: '700' }}>
                      View All →
                    </Text>
                  </Pressable>
                </View>

                {recentItems.length === 0 ? (
                  <EmptyState
                    iconGlyph="₹"
                    title="No Income Recorded Yet"
                    description="Record daily sales, service income, or B2B receipts offline via Cash, UPI, Bank, or Card."
                    actionLabel={!isArchivedBusiness ? '+ Record First Income' : undefined}
                    onAction={!isArchivedBusiness ? () => onOpenIncomeLedger(true) : undefined}
                  />
                ) : (
                  <View style={{ gap: 8 }}>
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
                        statusBadge={
                          item.status === 'REVERSED'
                            ? 'REVERSED'
                            : item.isClosedMonth
                              ? 'CLOSED_MONTH'
                              : item.attachment
                                ? 'HAS_RECEIPT'
                                : undefined
                        }
                        onPress={() => onSelectIncome(item.id)}
                      />
                    ))}
                  </View>
                )}
              </View>
            </ListCard>

            {/* Recent Expense Entries */}
            {onOpenExpenseLedger ? (
              <ListCard padding="md">
                <View style={{ gap: 10 }}>
                  <View style={styles.rowBetween}>
                    <View>
                      <Text style={{ color: tokens.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                        Recent Expense Entries
                      </Text>
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                        {totalExpenseCount} active ·{' '}
                        {formatMinorUnits(totalActiveExpensePaise, activeCurrency)}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => onOpenExpenseLedger(false)}
                      style={{
                        minHeight: tokens.minTouchTargetDp,
                        justifyContent: 'center',
                        paddingHorizontal: 8,
                      }}
                    >
                      <Text style={{ color: tokens.colors.primary, fontSize: 13, fontWeight: '700' }}>
                        View All →
                      </Text>
                    </Pressable>
                  </View>

                  {recentExpenses.length === 0 ? (
                    <EmptyState
                      iconGlyph="₹"
                      title="No Expenses Recorded Yet"
                      description="Record rent, electricity, supplier bills, or transport outflows offline via Cash, UPI, Bank, or Card."
                      actionLabel={!isArchivedBusiness ? '+ Record First Expense' : undefined}
                      onAction={!isArchivedBusiness ? () => onOpenExpenseLedger(true) : undefined}
                    />
                  ) : (
                    <View style={{ gap: 8 }}>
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
        <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
          • Physical Cash Balance counts strictly Cash inflows minus Cash outflows. UPI, Bank, and Card inflows never inflate drawer cash.
        </Text>
        <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
          • Cash-Basis Net Profit = Total Active Income − Non-Salary Operating Expenses − Paid Salary Expenses.
        </Text>
        <Text style={{ color: tokens.colors.warning, fontSize: 14, lineHeight: 20 }}>
          • Payable Salaries are tracked and shown separately until salary payout occurs.
        </Text>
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
            tone={categoryNotice.toLowerCase().includes('unable') || categoryNotice.toLowerCase().includes('already') || categoryNotice.toLowerCase().includes('archived') || categoryNotice.toLowerCase().includes('invalid') ? 'error' : 'success'}
            title="Category Update"
            message={categoryNotice}
            onDismiss={() => setCategoryNotice(null)}
          />
        ) : null}

        {!isArchivedBusiness ? (
          <View style={{ gap: 8 }}>
            <AppInput
              label={editingCategory ? `Rename "${editingCategory.name}"` : 'New Custom Category'}
              value={newCategoryName}
              onChangeText={setNewCategoryName}
              placeholder="e.g. Online Delivery Orders"
              testID="income-category-name-input"
            />
            <View style={styles.rowGap}>
              {editingCategory ? (
                <View style={{ flex: 1 }}>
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
              <View style={{ flex: 1 }}>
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

        <View style={{ gap: 8 }}>
          {categories.map((cat) => (
            <View
              key={cat.id}
              style={[
                styles.catRow,
                {
                  borderColor: tokens.colors.border,
                  backgroundColor: tokens.colors.surfaceElevated,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '700' }}>
                  {cat.name}
                </Text>
                <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                  {cat.isSystemDefault ? 'System Default' : 'Custom'} · {cat.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                </Text>
              </View>

              {!isArchivedBusiness ? (
                <View style={styles.catActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setEditingCategory(cat);
                      setNewCategoryName(cat.name);
                    }}
                    style={[styles.catActionBtn, { borderColor: tokens.colors.border, borderRadius: tokens.radius.sm }]}
                  >
                    <Text style={{ color: tokens.colors.primary, fontSize: 12, fontWeight: '600' }}>
                      Rename
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      handleToggleCategory(cat).catch(() => undefined);
                    }}
                    style={[styles.catActionBtn, { borderColor: tokens.colors.border, borderRadius: tokens.radius.sm }]}
                  >
                    <Text
                      style={{
                        color: cat.status === 'ACTIVE' ? tokens.colors.warning : tokens.colors.success,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {cat.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                    </Text>
                  </Pressable>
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
          <View style={{ gap: 8 }}>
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
            <View style={styles.rowGap}>
              {editingExpenseCategory ? (
                <View style={{ flex: 1 }}>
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
              <View style={{ flex: 1 }}>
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

        <View style={{ gap: 8 }}>
          {expenseCategories.map((cat) => {
            const isProtected = isProtectedSalaryCategory(cat);
            return (
              <View
                key={cat.id}
                style={[
                  styles.catRow,
                  {
                    borderColor: tokens.colors.border,
                    backgroundColor: tokens.colors.surfaceElevated,
                    borderRadius: tokens.radius.md,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.colors.textPrimary, fontSize: 14, fontWeight: '700' }}>
                    {cat.name}
                  </Text>
                  <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                    {isProtected
                      ? 'System Protected · Payroll Only'
                      : `${cat.isSystemDefault ? 'System Default' : 'Custom'} · ${cat.status === 'ACTIVE' ? 'Active' : 'Inactive'}`}
                  </Text>
                </View>

                {!isArchivedBusiness && !isProtected ? (
                  <View style={styles.catActions}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setEditingExpenseCategory(cat);
                        setNewExpenseCategoryName(cat.name);
                      }}
                      style={[
                        styles.catActionBtn,
                        { borderColor: tokens.colors.border, borderRadius: tokens.radius.sm },
                      ]}
                    >
                      <Text style={{ color: tokens.colors.primary, fontSize: 12, fontWeight: '600' }}>
                        Rename
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        handleToggleExpenseCategory(cat).catch(() => undefined);
                      }}
                      style={[
                        styles.catActionBtn,
                        { borderColor: tokens.colors.border, borderRadius: tokens.radius.sm },
                      ]}
                    >
                      <Text
                        style={{
                          color:
                            cat.status === 'ACTIVE'
                              ? tokens.colors.warning
                              : tokens.colors.success,
                          fontSize: 12,
                          fontWeight: '600',
                        }}
                      >
                        {cat.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                      </Text>
                    </Pressable>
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
  value,
  dotColor,
}: {
  label: string;
  value: string;
  dotColor: string;
}) {
  const { tokens } = useAppTheme();
  return (
    <View
      style={[
        styles.channelCell,
        {
          borderColor: tokens.colors.border,
          backgroundColor: tokens.colors.surfaceElevated,
          borderRadius: tokens.radius.md,
        },
      ]}
    >
      <View style={styles.dotRow}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text style={{ color: tokens.colors.textMuted, fontSize: 12, fontWeight: '600' }}>
          {label}
        </Text>
      </View>
      <Text
        style={{
          color: tokens.colors.textPrimary,
          fontSize: 15,
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 8,
  },
  channelGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  channelCell: {
    width: '48%',
    borderWidth: 1,
    padding: 10,
    gap: 4,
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
    alignItems: 'center',
    gap: 8,
  },
  catActions: {
    flexDirection: 'row',
    gap: 6,
  },
  catActionBtn: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 48,
    justifyContent: 'center',
  },
});
