import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { todayLocalBusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  IncomeFormModal,
  type IncomeFormSubmitPayload,
} from '@features/income/components/IncomeFormModal';
import { resolveIncomeTransactionBadge } from '@features/income/components/IncomeUiHelpers';
import {
  INCOME_PAYMENT_METHODS,
  type IncomeCategoryItem,
  type IncomeListItem,
  type IncomePaymentMethod,
} from '@features/income/domain/incomePolicy';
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

type Props = NativeStackScreenProps<RootStackParamList, 'IncomeLedger'>;
type MethodFilterValue = IncomePaymentMethod | 'ALL';

const METHOD_FILTER_OPTIONS: ReadonlyArray<FilterChipOption<MethodFilterValue>> = [
  { value: 'ALL', label: 'All', testID: 'income-filter-method-ALL' },
  ...INCOME_PAYMENT_METHODS.map((m) => ({
    value: m.value,
    label: m.label,
    testID: `income-filter-method-${m.value}`,
  })),
];

export function IncomeLedgerScreen({ route, navigation }: Props) {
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
  const [items, setItems] = useState<IncomeListItem[]>([]);
  const [totalActivePaise, setTotalActivePaise] = useState(toMoneyPaise(0));
  const [totalActiveCount, setTotalActiveCount] = useState(0);
  const [closedMonths, setClosedMonths] = useState<PeriodMonth[]>([]);
  const [categories, setCategories] = useState<IncomeCategoryItem[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<MethodFilterValue>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>(route.params?.filterCategoryId ?? '');
  const [monthFilterOnly, setMonthFilterOnly] = useState(false);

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
      const uc = getAppContainer().incomeUseCases;
      const [res, cats] = await Promise.all([
        uc.listIncome({
          searchQuery,
          paymentMethod: methodFilter === 'ALL' ? undefined : methodFilter,
          categoryId: categoryFilter || undefined,
          periodMonth: monthFilterOnly ? currentMonth : undefined,
          includeReversed: true,
        }),
        uc.listIncomeCategories(false),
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
        title: 'Unable to Load Income Ledger',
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
      { value: '', label: 'All Income Categories' },
      ...categories.map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories]
  );

  const handleCreateIncome = async (payload: IncomeFormSubmitPayload) => {
    const res = await getAppContainer().incomeUseCases.recordIncome({
      categoryId: payload.categoryId,
      transactionDate: payload.transactionDate,
      amountPaise: payload.amountPaise,
      paymentMethod: payload.paymentMethod,
      referenceNo: payload.referenceNo,
      description: payload.description,
      attachmentCandidate: payload.attachmentCandidate,
    });
    await loadLedger();
    setToast({
      visible: true,
      tone: res.attachmentWarning ? 'warning' : 'success',
      title: res.attachmentWarning ? 'Saved Without Receipt' : 'Income Recorded',
      message:
        res.attachmentWarning ??
        `${formatMinorUnits(res.detail.amountPaise, activeCurrency)} recorded under ${
          res.detail.categoryName
        }.`,
    });
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() || methodFilter !== 'ALL' || categoryFilter || monthFilterOnly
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
          testID="income-ledger-toast"
        />
      ) : null}

      {isArchivedBusiness ? (
        <ToastBanner
          visible
          tone="warning"
          title="Archived Business (OD-001)"
          message="Income entries are read-only on archived businesses."
          testID="income-ledger-archived-banner"
        />
      ) : null}

      {/* Summary & Filters Card */}
      <ListCard padding="md" variant="tinted">
        <View style={{ gap: tokens.spacing.sm }}>
          <View style={styles.summaryRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={{
                  color: tokens.colors.textSecondary,
                  fontSize: tokens.typography.captionSm.fontSize,
                  fontWeight: '600',
                }}
              >
                Filtered Active Income ({totalActiveCount})
              </Text>
              <Text
                style={{
                  color: tokens.colors.success,
                  fontSize: tokens.typography.h2.fontSize,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
                testID="income-ledger-total-amount"
              >
                {formatMinorUnits(totalActivePaise, activeCurrency)}
              </Text>
            </View>

            <AppButton
              title={monthFilterOnly ? formatDisplayPeriodMonth(currentMonth) : 'All Months'}
              variant={monthFilterOnly ? 'primary' : 'outline'}
              size="md"
              fullWidth={false}
              leftIcon="calendar"
              onPress={() => setMonthFilterOnly((prev) => !prev)}
              testID="income-month-filter-toggle"
            />
          </View>

          <SelectDropdown
            label="Category Filter"
            value={categoryFilter}
            options={categoryFilterOptions}
            onSelect={setCategoryFilter}
            searchable={false}
            testID="income-filter-category-select"
          />

          <FilterChipGroup
            scrollable
            options={METHOD_FILTER_OPTIONS}
            value={methodFilter}
            onChange={setMethodFilter}
            testID="income-filter-method-group"
          />

          <AppInput
            label="Search Income"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Category, reference no, or notes"
            testID="income-search-input"
          />
        </View>
      </ListCard>

      <SectionHeader
        title="Income Transactions"
        subtitle={`${items.length} shown`}
        rightSlot={
          !isArchivedBusiness ? (
            <AppButton
              title="+ Add"
              variant="primary"
              size="md"
              fullWidth={false}
              onPress={() => setFormVisible(true)}
              testID="income-inline-add-btn"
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
        title="Income Ledger"
        subtitle={`${activeBusinessName ?? 'Business'} · All income transactions`}
        onBack={() => navigation.goBack()}
        rightSlot={
          <IconButton
            icon="plus"
            variant="headerTranslucent"
            accessibilityLabel="Record income"
            disabled={isArchivedBusiness}
            onPress={() => setFormVisible(true)}
            testID="ledger-add-income-btn"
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
                title="No Matching Income Entries"
                description={
                  hasActiveFilters
                    ? 'Try clearing your search, category, month, or payment method filters.'
                    : 'Tap "+ Income" to record your first offline sale or receipt.'
                }
                actionLabel={!isArchivedBusiness ? '+ Record Income' : undefined}
                onAction={!isArchivedBusiness ? () => setFormVisible(true) : undefined}
              />
            )
          }
          renderItem={({ item }) => (
            <TransactionRow
              title={item.description || item.referenceNo || item.categoryName}
              categoryName={item.categoryName}
              dateIso={item.transactionDate}
              amountPaise={item.amountPaise}
              currencyCode={activeCurrency}
              direction="INFLOW"
              paymentMethod={item.paymentMethod}
              statusBadge={resolveIncomeTransactionBadge(item)}
              onPress={() => navigation.navigate('IncomeDetail', { incomeId: item.id })}
              testID={`income-ledger-row-${item.id}`}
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

      <IncomeFormModal
        visible={formVisible}
        mode="create"
        currencyCode={activeCurrency}
        categories={categories}
        closedMonths={closedMonths}
        onAddQuickCategory={(name) => getAppContainer().incomeUseCases.createIncomeCategory(name)}
        onCategoryCreated={(created) =>
          setCategories((prev) =>
            [...prev.filter((c) => c.id !== created.id), created].sort((a, b) =>
              a.name.localeCompare(b.name)
            )
          )
        }
        onClose={() => setFormVisible(false)}
        onSubmit={handleCreateIncome}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
});
