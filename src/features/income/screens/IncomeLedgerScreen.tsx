import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { formatDisplayPeriodMonth } from '@shared/utils/uiFormatters';
import { todayLocalBusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise } from '@core/domain/MoneyPaise';
import {
  IncomeFormModal,
  type IncomeFormSubmitPayload,
} from '@features/income/components/IncomeFormModal';
import { useSessionStore } from '@core/session/SessionStore';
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
  ListCard,
  LoadingSkeleton,
  SelectDropdown,
  StatusPill,
  ToastBanner,
  TransactionRow,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'IncomeLedger'>;

export function IncomeLedgerScreen({ route, navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrency = useSessionStore((s) => s.activeCurrencyCode);

  const currentMonth = useMemo(() => todayLocalBusinessDate().slice(0, 7) as PeriodMonth, []);

  const [loading, setLoading] = useState(true);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [items, setItems] = useState<IncomeListItem[]>([]);
  const [totalActivePaise, setTotalActivePaise] = useState(toMoneyPaise(0));
  const [totalActiveCount, setTotalActiveCount] = useState(0);
  const [closedMonths, setClosedMonths] = useState<PeriodMonth[]>([]);
  const [categories, setCategories] = useState<IncomeCategoryItem[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<IncomePaymentMethod | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>(route.params?.filterCategoryId ?? '');
  const [monthFilterOnly, setMonthFilterOnly] = useState(false);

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
    if (!activeOwnerId || !activeBusinessId) {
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
        title: 'Unable to Load Income Ledger',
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
        `${formatMinorUnits(res.detail.amountPaise, activeCurrency)} recorded under ${res.detail.categoryName}.`,
    });
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
    >
      {/* Header */}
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
            Income Ledger
          </Text>
          <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            {activeBusinessName ?? 'Business'}
          </Text>
        </View>

        <AppButton
          title="+ Income"
          size="md"
          fullWidth={false}
          disabled={isArchivedBusiness}
          onPress={() => setFormVisible(true)}
          testID="ledger-add-income-btn"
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
            message="Income entries are read-only on archived businesses."
          />
        ) : null}

        <ListCard padding="md">
          <View style={styles.rowBetween}>
            <View>
              <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                Filtered Active Income ({totalActiveCount})
              </Text>
              <Text
                style={{
                  color: tokens.colors.success,
                  fontSize: 20,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {formatMinorUnits(totalActivePaise, activeCurrency)}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setMonthFilterOnly((prev) => !prev)}
              style={[
                styles.monthToggle,
                {
                  minHeight: tokens.minTouchTargetDp,
                  borderRadius: tokens.radius.md,
                  borderColor: monthFilterOnly ? tokens.colors.borderFocus : tokens.colors.border,
                  backgroundColor: monthFilterOnly ? tokens.colors.primarySoft : tokens.colors.surfaceElevated,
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
        </ListCard>

        <AppInput
          label="Search Income"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Category, reference no, or notes"
          testID="income-search-input"
        />

        <View style={styles.filterRow}>
          {(['ALL', ...INCOME_PAYMENT_METHODS.map((m) => m.value)] as const).map((m) => {
            const selected = methodFilter === m;
            const label =
              m === 'ALL' ? 'All' : INCOME_PAYMENT_METHODS.find((x) => x.value === m)!.label;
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
          testID="income-filter-category-select"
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
            title="No Matching Income Entries"
            description={
              searchQuery || methodFilter !== 'ALL' || categoryFilter || monthFilterOnly
                ? 'Try clearing your search or payment method filters.'
                : 'Tap "+ Income" to record your first offline sale or receipt.'
            }
            actionLabel={!isArchivedBusiness ? '+ Record Income' : undefined}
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
              onPress={() => navigation.navigate('IncomeDetail', { incomeId: item.id })}
            />
          )}
          ListFooterComponent={
            closedMonths.length > 0 ? (
              <View style={{ paddingTop: 8, alignItems: 'center' }}>
                <StatusPill
                  label={`${closedMonths.length} closed month${closedMonths.length === 1 ? '' : 's'} locked (OD-007)`}
                  tone="neutral"
                />
              </View>
            ) : null
          }
        />
      )}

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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: {
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  monthToggle: {
    borderWidth: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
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
    paddingHorizontal: 4,
  },
});
