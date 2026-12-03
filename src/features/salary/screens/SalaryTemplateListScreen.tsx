import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import { getSalaryTypeLabel } from '@features/salary/domain/salaryPolicy';
import type {
  SalaryTemplateListItem,
  SalaryTemplateStatus,
} from '@features/salary/domain/salaryTemplatePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
  AppButton,
  AppInput,
  EmptyState,
  ListCard,
  LoadingSkeleton,
  StatusPill,
  ToastBanner,
} from '@shared/components';
import { formatOvertimeSummary } from '@features/salary/components/CompensationFieldsSection';
import { getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SalaryTemplateList'>;

type TemplateFilter = 'ACTIVE' | 'ALL' | 'ARCHIVED';

const FILTERS: ReadonlyArray<{ key: TemplateFilter; label: string }> = [
  { key: 'ACTIVE', label: 'Active' },
  { key: 'ALL', label: 'All' },
  { key: 'ARCHIVED', label: 'Archived' },
];

export function SalaryTemplateListScreen({ navigation }: Props) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const activeBusinessName = useSessionStore((s) => s.activeBusinessName);
  const activeCurrencyCode = useSessionStore((s) => s.activeCurrencyCode);

  const [filter, setFilter] = useState<TemplateFilter>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<SalaryTemplateListItem[]>([]);
  const [isArchivedBusiness, setIsArchivedBusiness] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSearchQuery('');
    setFilter('ACTIVE');
  }, [activeOwnerId, activeBusinessId]);

  const loadTemplates = useCallback(async () => {
    if (!activeOwnerId || !activeBusinessId) {
      setItems([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getAppContainer().salaryTemplateUseCases.listTemplates({
        includeArchived: filter !== 'ACTIVE',
        searchQuery,
      });
      setIsArchivedBusiness(res.isArchivedBusiness);
      const filteredByStatus =
        filter === 'ARCHIVED'
          ? res.items.filter((i) => i.template.status === ('ARCHIVED' as SalaryTemplateStatus))
          : res.items;
      setItems(filteredByStatus);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load salary templates.');
    } finally {
      setLoading(false);
    }
  }, [activeOwnerId, activeBusinessId, filter, searchQuery]);

  useEffect(() => {
    loadTemplates().catch(() => undefined);
    return navigation.addListener('focus', () => {
      loadTemplates().catch(() => undefined);
    });
  }, [loadTemplates, navigation]);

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
            Salary Templates
          </Text>
          <Text numberOfLines={1} style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
            {activeBusinessName ?? 'Business'}
          </Text>
        </View>

        <AppButton
          title="+ New"
          size="md"
          fullWidth={false}
          disabled={isArchivedBusiness}
          onPress={() => navigation.navigate('SalaryTemplateForm', { mode: 'create' })}
          testID="new-template-btn"
        />
      </View>

      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.md, gap: 10 }}>
        {isArchivedBusiness ? (
          <ToastBanner
            visible
            tone="warning"
            title="Archived Business (OD-001)"
            message="Templates in archived businesses are read-only."
          />
        ) : null}

        {errorMsg ? (
          <ToastBanner
            visible
            tone="error"
            title="Template List Error"
            message={errorMsg}
            onDismiss={() => setErrorMsg(null)}
          />
        ) : null}

        <AppInput
          label="Search Templates"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="e.g. Manager, Cashier, Helper"
          testID="template-search-input"
        />

        <View style={styles.filterRow}>
          {FILTERS.map((item) => {
            const selected = filter === item.key;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter ${item.label}`}
                onPress={() => setFilter(item.key)}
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
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
          <LoadingSkeleton variant="listRow" count={4} />
        </View>
      ) : items.length === 0 ? (
        <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
          <EmptyState
            iconGlyph="₹"
            title={searchQuery.trim() ? 'No Matching Templates' : 'No Salary Templates Yet'}
            description={
              searchQuery.trim()
                ? 'Try adjusting your search query or status filter.'
                : 'Create reusable salary packages (such as Manager, Cashier, or Helper) to configure employees faster.'
            }
            actionLabel={!searchQuery.trim() && !isArchivedBusiness ? 'Create Salary Template' : undefined}
            onAction={
              !searchQuery.trim() && !isArchivedBusiness
                ? () => navigation.navigate('SalaryTemplateForm', { mode: 'create' })
                : undefined
            }
          />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.template.id}
          contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.sm, paddingBottom: 32 }}
          renderItem={({ item }) => {
            const tpl = item.template;
            const statusMeta = getHumanStatusMeta(tpl.status);
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open template ${tpl.templateName}`}
                onPress={() =>
                  navigation.navigate('SalaryTemplateDetails', { templateId: tpl.id })
                }
              >
                <ListCard padding="md">
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={{
                            color: tokens.colors.textPrimary,
                            fontSize: 16,
                            fontWeight: '700',
                          }}
                        >
                          {tpl.templateName}
                        </Text>
                        <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                          {getSalaryTypeLabel(tpl.salaryType)} · v{tpl.currentVersion}
                          {tpl.description ? ` · ${tpl.description}` : ''}
                        </Text>
                      </View>
                      <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                    </View>

                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: 15,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      Base {formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode)} · Allow{' '}
                      {formatMinorUnits(tpl.allowancesPaise, activeCurrencyCode)} · Ded{' '}
                      {formatMinorUnits(tpl.standardDeductionsPaise, activeCurrencyCode)}
                    </Text>

                    <View style={styles.rowBetween}>
                      <Text style={{ color: tokens.colors.textSecondary, fontSize: 12 }}>
                        OT: {formatOvertimeSummary(tpl.overtimeRateType, tpl.overtimeRateValue, activeCurrencyCode)}
                      </Text>
                      <View style={styles.badgeRow}>
                        <StatusPill
                          label={`${item.assignedEmployeeCount} current`}
                          tone={item.assignedEmployeeCount > 0 ? 'info' : 'neutral'}
                        />
                        {item.outdatedAssignmentCount > 0 ? (
                          <StatusPill
                            label={`${item.outdatedAssignmentCount} older version`}
                            tone="warning"
                          />
                        ) : null}
                        {item.historicalCustomizedCount > 0 ? (
                          <StatusPill
                            label={`${item.historicalCustomizedCount} historical`}
                            tone="neutral"
                          />
                        ) : null}
                      </View>
                    </View>
                  </View>
                </ListCard>
              </Pressable>
            );
          }}
        />
      )}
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
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
