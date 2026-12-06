import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  ExpenseFormModal,
  type ExpenseFormSubmitPayload,
} from '@features/expenses/components/ExpenseFormModal';
import { resolveExpenseTransactionBadge } from '@features/expenses/components/ExpenseUiHelpers';
import {
  EXPENSE_PAYMENT_METHODS,
  isProtectedSalaryCategory,
  type ExpenseCategoryItem,
  type ExpenseListItem,
  type ExpensePaymentMethod,
} from '@features/expenses/domain/expensePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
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
  TransactionRow,
  type FilterChipOption,
} from '@shared/components';
import { formatDisplayPeriodMonth } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'ExpenseLedger'>;
type MethodFilterValue = ExpensePaymentMethod | 'ALL';

const METHOD_FILTER_OPTIONS: ReadonlyArray<FilterChipOption<MethodFilterValue>> = [
  { value: 'ALL', label: 'All', testID: 'expense-filter-method-ALL' },
  ...EXPENSE_PAYMENT_METHODS.map((m) => ({
    value: m.value,
    label: m.label,
    testID: `expense-filter-method-${m.value}`,
  })),
];

export function ExpenseLedgerScreen({ route, navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);
  const isLocked = useSessionStore((s) => s.isLocked);

  const currentMonth = useMemo(() => todayLocalBusinessDate().slice(0, 7) as PeriodMonth, []);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const [loading, setLoading] = useState(
    !isLocked && Boolean(activeOwnerId && activeBusinessId)
  );
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [items, setItems] = useState<ExpenseListItem[]>([]);
  const [totalActivePaise, setTotalActivePaise] = useState(toMoneyPaise(0));
  const [totalActiveCount, setTotalActiveCount] = useState(0);
  const [closedMonths, setClosedMonths] = useState<PeriodMonth[]>([]);
  const [categories, setCategories] = useState<ExpenseCategoryItem[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<MethodFilterValue>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>(route.params?.filterCategoryId ?? '');
  const [monthFilterOnly, setMonthFilterOnly] = useState(false);
  const [salaryLinkedOnly, setSalaryLinkedOnly] = useState(false);

  const requestIdRef = useRef(0);
  const prevScopeRef = useRef({ activeOwnerId, activeBusinessId });
  const [formVisible, setFormVisible] = useState(Boolean(route.params?.initialOpenAdd));
  const [toast, setToast] = useState<{
    visible: boolean;
    tone: 'success' | 'warning' | 'error' | 'info';
    title: string;
    message?: string;
  }>({ visible: false, tone: 'info', title: '' });

  useEffect(() => {
    const prev = prevScopeRef.current;
    if (prev.activeOwnerId === activeOwnerId && prev.activeBusinessId === activeBusinessId) {
      return;
    }
    prevScopeRef.current = { activeOwnerId, activeBusinessId };
    setSearchQuery('');
    setMethodFilter('ALL');
    setCategoryFilter('');
    setMonthFilterOnly(false);
    setSalaryLinkedOnly(false);
  }, [activeOwnerId, activeBusinessId]);

  const loadLedger = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    if (isLocked || !activeOwnerId || !activeBusinessId) {
      setItems([]);
      setTotalActivePaise(toMoneyPaise(0));
      setTotalActiveCount(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const uc = getAppContainer().expenseUseCases;
      const [res, cats] = await Promise.all([
        uc.listExpenses({
          searchQuery,
          paymentMethod: methodFilter === 'ALL' ? undefined : methodFilter,
          categoryId: categoryFilter || undefined,
          periodMonth: monthFilterOnly ? currentMonth : undefined,
          salaryLinkedOnly,
          includeReversed: true,
        }),
        uc.listExpenseCategories(false),
      ]);
      if (reqId !== requestIdRef.current) return;
      setIsArchivedBusiness(res.isArchivedBusiness);
      setItems(res.items);
      setTotalActivePaise(res.totalActiveAmountPaise);
      setTotalActiveCount(res.totalActiveCount);
      setClosedMonths(res.closedPeriodMonths);
      setCategories(cats);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Expense Ledger',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [
    isLocked,
    activeOwnerId,
    activeBusinessId,
    searchQuery,
    methodFilter,
    categoryFilter,
    monthFilterOnly,
    salaryLinkedOnly,
    currentMonth,
  ]);

  useEffect(() => {
    loadLedger().catch(() => undefined);
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadLedger().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadLedger, navigation]);

  const categoryFilterOptions = useMemo(
    () => [
      { value: '', label: 'All Expense Categories' },
      ...categories.map((c) => ({
        value: c.id,
        label: isProtectedSalaryCategory(c) ? `${c.name} (Payroll Only)` : c.name,
      })),
    ],
    [categories]
  );

  const handleCreateExpense = async (payload: ExpenseFormSubmitPayload) => {
    const res = await getAppContainer().expenseUseCases.recordExpense({
      categoryId: payload.categoryId,
      transactionDate: payload.transactionDate,
      amountPaise: payload.amountPaise,
      paymentMethod: payload.paymentMethod,
      vendorName: payload.vendorName,
      description: payload.description,
      attachmentCandidate: payload.attachmentCandidate,
    });
    await loadLedger();
    setToast({
      visible: true,
      tone: res.attachmentWarning ? 'warning' : 'success',
      title: res.attachmentWarning ? 'Saved Without Receipt' : 'Expense Recorded',
      message:
        res.attachmentWarning ??
        `${formatMinorUnits(res.detail.amountPaise, activeCurrency)} recorded under ${
          res.detail.categoryName
        }.`,
    });
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      methodFilter !== 'ALL' ||
      categoryFilter ||
      monthFilterOnly ||
      salaryLinkedOnly
  );

  const listHeader = (
    <View style={{ gap: tokens.spacing.mdCompact, paddingBottom: tokens.spacing.xs }}>
      {toast.visible ? (
        <ToastBanner
          visible
          tone={toast.tone}
          title={toast.title}
          message={toast.message}
          onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
          testID="expense-ledger-toast"
        />
      ) : null}

      {isArchivedBusiness ? (
        <ToastBanner
          visible
          tone="warning"
          title="Archived Business (OD-001)"
          message="Expense entries are read-only on archived businesses."
          testID="expense-ledger-archived-banner"
        />
      ) : null}

      {/* Summary & Filters Card */}
      <ListCard padding="md" variant="tinted">
        <View style={{ gap: tokens.spacing.sm }}>
          <View style={styles.summaryHeader}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={{
                  color: tokens.colors.textSecondary,
                  fontSize: tokens.typography.captionSm.fontSize,
                  fontWeight: '600',
                }}
              >
                Filtered Active Expenses ({totalActiveCount})
              </Text>
              <Text
                style={{
                  color: tokens.colors.error,
                  fontSize: tokens.typography.h2.fontSize,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
                testID="expense-ledger-total-amount"
              >
                {formatMinorUnits(totalActivePaise, activeCurrency)}
              </Text>
            </View>
          </View>

          <View style={styles.toggleRow}>
            <View style={styles.toggleItem}>
              <AppButton
                title={salaryLinkedOnly ? 'Salary Only' : 'All Types'}
                variant={salaryLinkedOnly ? 'primary' : 'outline'}
                size="md"
                leftIcon="payroll"
                onPress={() => setSalaryLinkedOnly((prev) => !prev)}
                testID="expense-type-filter-toggle"
              />
            </View>
            <View style={styles.toggleItem}>
              <AppButton
                title={monthFilterOnly ? formatDisplayPeriodMonth(currentMonth) : 'All Months'}
                variant={monthFilterOnly ? 'primary' : 'outline'}
                size="md"
                leftIcon="calendar"
                onPress={() => setMonthFilterOnly((prev) => !prev)}
                testID="expense-month-filter-toggle"
              />
            </View>
          </View>

          <SelectDropdown
            label="Category Filter"
            value={categoryFilter}
            options={categoryFilterOptions}
            onSelect={setCategoryFilter}
            searchable={false}
            testID="expense-filter-category-select"
          />

          <FilterChipGroup
            scrollable
            options={METHOD_FILTER_OPTIONS}
            value={methodFilter}
            onChange={setMethodFilter}
            testID="expense-filter-method-group"
          />

          <AppInput
            label="Search Expenses"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Category, vendor/payee, or notes"
            testID="expense-search-input"
          />
        </View>
      </ListCard>

      <SectionHeader
        title="Expense Transactions"
        subtitle={`${items.length} shown`}
        rightSlot={
          !isArchivedBusiness ? (
            <AppButton
              title="+ Add"
              variant="primary"
              size="md"
              fullWidth={false}
              onPress={() => setFormVisible(true)}
              testID="expense-inline-add-btn"
            />
          ) : undefined
        }
      />
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: tokens.colors.background }]}>
      {isScreenFocused && !isLocked ? (
        <StatusBar
          barStyle="light-content"
          backgroundColor={tokens.colors.primaryGradient[0]}
        />
      ) : null}

      <GradientHeader
        includeTopSafeArea
        title="Expense Ledger"
        subtitle={`${activeBusinessName ?? 'Business'} · Operating & payroll outflows`}
        onBack={() => navigation.goBack()}
        rightSlot={
          <IconButton
            icon="plus"
            variant="headerTranslucent"
            accessibilityLabel="Record expense"
            disabled={isArchivedBusiness}
            onPress={() => setFormVisible(true)}
            testID="ledger-add-expense-btn"
          />
        }
      />

      <PageSurface scrollable={false} safeBottom>
        <FlatList
          data={loading ? [] : items}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={listHeader}
          contentContainerStyle={{
            gap: tokens.spacing.xs,
            paddingBottom: tokens.spacing.xl,
          }}
          ListEmptyComponent={
            loading ? (
              <LoadingSkeleton variant="listRow" count={4} />
            ) : (
              <EmptyState
                icon="wallet"
                title="No Matching Expense Entries"
                description={
                  hasActiveFilters
                    ? 'Try clearing your search, type, category, month, or payment method filters.'
                    : 'Tap "+ Add" or "+" to record your first operating bill, rent, or vendor expense.'
                }
                actionLabel={!isArchivedBusiness ? '+ Record Expense' : undefined}
                onAction={!isArchivedBusiness ? () => setFormVisible(true) : undefined}
              />
            )
          }
          renderItem={({ item }) => (
            <TransactionRow
              title={item.vendorName || item.description || item.categoryName}
              categoryName={item.categoryName}
              dateIso={item.transactionDate}
              amountPaise={item.amountPaise}
              currencyCode={activeCurrency}
              direction="OUTFLOW"
              paymentMethod={item.paymentMethod}
              statusBadge={resolveExpenseTransactionBadge(item)}
              onPress={() => navigation.navigate('ExpenseDetail', { expenseId: item.id })}
              testID={`expense-ledger-row-${item.id}`}
            />
          )}
          ListFooterComponent={
            !loading && closedMonths.length > 0 ? (
              <View style={{ paddingTop: tokens.spacing.md, alignItems: 'center' }}>
                <StatusPill
                  label={`${closedMonths.length} closed month${
                    closedMonths.length === 1 ? '' : 's'
                  } locked (OD-007)`}
                  tone="neutral"
                />
              </View>
            ) : null
          }
        />
      </PageSurface>

      <ExpenseFormModal
        visible={formVisible}
        mode="create"
        currencyCode={activeCurrency}
        categories={categories}
        closedMonths={closedMonths}
        onAddQuickCategory={(name) => getAppContainer().expenseUseCases.createExpenseCategory(name)}
        onCategoryCreated={(created) =>
          setCategories((prev) =>
            prev.some((c) => c.id === created.id) ? prev : [...prev, created]
          )
        }
        onClose={() => setFormVisible(false)}
        onSubmit={handleCreateExpense}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toggleItem: {
    flexGrow: 1,
    flexBasis: 140,
  },
});
