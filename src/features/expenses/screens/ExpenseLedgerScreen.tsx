import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  ExpenseFormModal,
  type ExpenseFormSubmitPayload,
} from '@features/expenses/components/ExpenseFormModal';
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
  ListCard,
  LoadingSkeleton,
  SelectDropdown,
  ToastBanner,
  TransactionRow,
} from '@shared/components';
import { formatDisplayPeriodMonth } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'ExpenseLedger'>;

export function ExpenseLedgerScreen({ route, navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

  const currentMonth = useMemo(() => todayLocalBusinessDate().slice(0, 7) as PeriodMonth, []);

  const [loading, setLoading] = useState(true);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [items, setItems] = useState<ExpenseListItem[]>([]);
  const [totalActivePaise, setTotalActivePaise] = useState(toMoneyPaise(0));
  const [totalActiveCount, setTotalActiveCount] = useState(0);
  const [closedMonths, setClosedMonths] = useState<PeriodMonth[]>([]);
  const [categories, setCategories] = useState<ExpenseCategoryItem[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<ExpensePaymentMethod | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>(route.params?.filterCategoryId ?? '');
  const [monthFilterOnly, setMonthFilterOnly] = useState(false);
  const [salaryLinkedOnly, setSalaryLinkedOnly] = useState(false);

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
    if (!activeOwnerId || !activeBusinessId) {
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
      setIsArchivedBusiness(res.isArchivedBusiness);
      setItems(res.items);
      setTotalActivePaise(res.totalActiveAmountPaise);
      setTotalActiveCount(res.totalActiveCount);
      setClosedMonths(res.closedPeriodMonths);
      setCategories(cats);
    } catch (err) {
      setToast({
        visible: true,
        tone: 'error',
        title: 'Unable to Load Expense Ledger',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [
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
    return navigation.addListener('focus', () => {
      loadLedger().catch(() => undefined);
    });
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
        `${formatMinorUnits(res.detail.amountPaise, activeCurrency)} recorded under ${res.detail.categoryName}.`,
    });
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: tokens.colors.surface, borderBottomColor: tokens.colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [
            styles.backBtn,
            {
              minHeight: tokens.minTouchTargetDp,
              backgroundColor: pressed ? tokens.colors.surfacePressed : 'transparent',
              borderRadius: tokens.radius.sm,
            },
          ]}
        >
          <Text style={{ color: tokens.colors.primary, fontSize: 15, fontWeight: '600' }}>
            ← Back
          </Text>
        </Pressable>

        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}>
            Expense Ledger
          </Text>
          <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            {activeBusinessName ?? 'Business'}
          </Text>
        </View>

        <AppButton
          title="+ Expense"
          size="md"
          fullWidth={false}
          disabled={isArchivedBusiness}
          onPress={() => setFormVisible(true)}
          testID="ledger-add-expense-btn"
        />
      </View>

      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.md, gap: 10 }}>
        {toast.visible ? (
          <ToastBanner
            visible
            tone={toast.tone}
            title={toast.title}
            message={toast.message}
            onDismiss={() => setToast((t) => ({ ...t, visible: false }))}
          />
        ) : null}

        {isArchivedBusiness ? (
          <ToastBanner
            visible
            tone="warning"
            title="Archived Business (OD-001)"
            message="Expense entries are read-only on archived businesses."
          />
        ) : null}

        <ListCard padding="md">
          <View style={styles.rowBetween}>
            <View>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                Filtered Active Expenses ({totalActiveCount})
              </Text>
              <Text
                style={{
                  color: tokens.colors.error,
                  fontSize: 20,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {formatMinorUnits(totalActivePaise, activeCurrency)}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setSalaryLinkedOnly((prev) => !prev)}
                style={[
                  styles.monthToggle,
                  {
                    minHeight: tokens.minTouchTargetDp,
                    borderRadius: tokens.radius.md,
                    borderColor: salaryLinkedOnly ? tokens.colors.borderFocus : tokens.colors.border,
                    backgroundColor: salaryLinkedOnly
                      ? tokens.colors.primarySoft
                      : tokens.colors.surfaceElevated,
                  },
                ]}
              >
                <Text
                  style={{
                    color: salaryLinkedOnly ? tokens.colors.primary : tokens.colors.textSecondary,
                    fontSize: 12,
                    fontWeight: '700',
                  }}
                >
                  {salaryLinkedOnly ? 'Salary Only' : 'All Types'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setMonthFilterOnly((prev) => !prev)}
                style={[
                  styles.monthToggle,
                  {
                    minHeight: tokens.minTouchTargetDp,
                    borderRadius: tokens.radius.md,
                    borderColor: monthFilterOnly ? tokens.colors.borderFocus : tokens.colors.border,
                    backgroundColor: monthFilterOnly
                      ? tokens.colors.primarySoft
                      : tokens.colors.surfaceElevated,
                  },
                ]}
              >
                <Text
                  style={{
                    color: monthFilterOnly ? tokens.colors.primary : tokens.colors.textSecondary,
                    fontSize: 12,
                    fontWeight: '700',
                  }}
                >
                  {monthFilterOnly ? formatDisplayPeriodMonth(currentMonth) : 'All Months'}
                </Text>
              </Pressable>
            </View>
          </View>
        </ListCard>

        <AppInput
          label="Search Expenses"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Category, vendor/payee, or notes"
          testID="expense-search-input"
        />

        <View style={styles.filterRow}>
          {(['ALL', ...EXPENSE_PAYMENT_METHODS.map((m) => m.value)] as const).map((m) => {
            const selected = methodFilter === m;
            const label =
              m === 'ALL' ? 'All' : EXPENSE_PAYMENT_METHODS.find((x) => x.value === m)!.label;
            return (
              <Pressable
                key={m}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setMethodFilter(m)}
                style={[
                  styles.methodFilterChip,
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
                    fontSize: 12,
                    fontWeight: selected ? '700' : '600',
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <SelectDropdown
          label="Category Filter"
          value={categoryFilter}
          options={categoryFilterOptions}
          onSelect={setCategoryFilter}
          searchable={false}
          testID="expense-filter-category-select"
        />
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md }}>
          <LoadingSkeleton variant="listRow" count={4} />
        </View>
      ) : items.length === 0 ? (
        <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
          <EmptyState
            iconGlyph="₹"
            title="No Matching Expense Entries"
            description={
              searchQuery ||
              methodFilter !== 'ALL' ||
              categoryFilter ||
              monthFilterOnly ||
              salaryLinkedOnly
                ? 'Try clearing your search or payment method filters.'
                : 'Tap "+ Expense" to record your first operating bill, rent, or vendor expense.'
            }
            actionLabel={!isArchivedBusiness ? '+ Record Expense' : undefined}
            onAction={!isArchivedBusiness ? () => setFormVisible(true) : undefined}
          />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: tokens.spacing.md, gap: 10, paddingBottom: 32 }}
          renderItem={({ item }) => (
            <TransactionRow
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
              onPress={() => navigation.navigate('ExpenseDetail', { expenseId: item.id })}
            />
          )}
        />
      )}

      <ExpenseFormModal
        visible={formVisible}
        mode="create"
        currencyCode={activeCurrency}
        categories={categories}
        closedMonths={closedMonths}
        onAddQuickCategory={(name) => getAppContainer().expenseUseCases.createExpenseCategory(name)}
        onCategoryCreated={(created) =>
          setCategories((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]))
        }
        onClose={() => setFormVisible(false)}
        onSubmit={handleCreateExpense}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  backBtn: {
    minWidth: 68,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  monthToggle: {
    borderWidth: 1,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 6,
  },
  methodFilterChip: {
    flex: 1,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
