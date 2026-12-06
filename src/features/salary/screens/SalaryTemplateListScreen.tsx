import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { formatMinorUnits } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import { formatOvertimeSummary } from '@features/salary/components/CompensationFieldsSection';
import { getSalaryTypeLabel } from '@features/salary/domain/salaryPolicy';
import type {
  SalaryTemplateListItem,
  SalaryTemplateStatus,
} from '@features/salary/domain/salaryTemplatePolicy';
import type { RootStackParamList } from '@navigation/types';
import {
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
  StatusPill,
  ToastBanner,
} from '@shared/components';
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
  const isLocked = useSessionStore((s) => s.isLocked);

  const [isScreenFocused, setIsScreenFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true,
  );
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
    const unsubFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
      loadTemplates().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [loadTemplates, navigation]);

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
        title="Salary Templates"
        subtitle={activeBusinessName ?? 'Business'}
        includeTopSafeArea
        onBack={() => navigation.goBack()}
        backAccessibilityLabel="Go back"
        rightSlot={
          <IconButton
            icon="plus"
            variant="headerTranslucent"
            size="md"
            accessibilityLabel="Create salary template"
            disabled={isArchivedBusiness}
            onPress={() => navigation.navigate('SalaryTemplateForm', { mode: 'create' })}
            testID="new-template-btn"
          />
        }
      />

      <PageSurface scrollable={false} safeBottom>
        <View
          style={{
            paddingHorizontal: tokens.spacing.md,
            paddingTop: tokens.spacing.md,
            paddingBottom: tokens.spacing.sm,
            gap: tokens.spacing.sm,
          }}
        >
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
            leftAdornment={<AppIcon name="search" size={18} color={tokens.colors.textMuted} />}
            testID="template-search-input"
          />

          <FilterChipGroup
            testID="template-filter-group"
            value={filter}
            onChange={setFilter}
            options={FILTERS.map((item) => ({
              value: item.key,
              label: item.label,
              testID: `template-filter-${item.key}`,
            }))}
          />
        </View>

        {loading ? (
          <View style={{ paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm }}>
            <LoadingSkeleton variant="listRow" count={4} />
          </View>
        ) : items.length === 0 ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="payroll"
              title={searchQuery.trim() ? 'No Matching Templates' : 'No Salary Templates Yet'}
              description={
                searchQuery.trim()
                  ? 'Try adjusting your search query or status filter.'
                  : 'Create reusable salary packages (such as Manager, Cashier, or Helper) to configure employees faster.'
              }
              actionLabel={
                !searchQuery.trim() && !isArchivedBusiness ? 'Create Salary Template' : undefined
              }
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
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: tokens.spacing.md,
              paddingTop: tokens.spacing.xs,
              paddingBottom: tokens.spacing.xl,
              gap: tokens.spacing.sm,
            }}
            renderItem={({ item }) => {
              const tpl = item.template;
              const statusMeta = getHumanStatusMeta(tpl.status);
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open template ${tpl.templateName}`}
                  testID={`template-card-${tpl.id}`}
                  onPress={() =>
                    navigation.navigate('SalaryTemplateDetails', { templateId: tpl.id })
                  }
                  style={({ pressed }) => ({
                    minHeight: tokens.minTouchTargetDp,
                    opacity: pressed ? 0.92 : 1,
                  })}
                >
                  <ListCard padding="md">
                    <View style={{ gap: tokens.spacing.sm }}>
                      <View style={styles.rowBetween}>
                        <View style={styles.titleBlock}>
                          <View style={styles.titleRow}>
                            <CodeBadge code={`v${tpl.currentVersion}`} />
                            <Text
                              numberOfLines={2}
                              style={[
                                styles.templateName,
                                {
                                  color: tokens.colors.textPrimary,
                                  fontSize: tokens.typography.h3.fontSize,
                                },
                              ]}
                            >
                              {tpl.templateName}
                            </Text>
                          </View>
                          <Text
                            numberOfLines={2}
                            style={{
                              color: tokens.colors.textMuted,
                              fontSize: tokens.typography.captionSm.fontSize,
                            }}
                          >
                            {getSalaryTypeLabel(tpl.salaryType)}
                            {tpl.description ? ` · ${tpl.description}` : ''}
                          </Text>
                        </View>
                        <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                      </View>

                      <View
                        style={[
                          styles.metricsBand,
                          {
                            backgroundColor: tokens.colors.surfaceAlt,
                            borderColor: tokens.colors.border,
                            borderRadius: tokens.radius.sm,
                          },
                        ]}
                      >
                        <View style={styles.metricCell}>
                          <Text
                            style={[
                              styles.metricLabel,
                              {
                                color: tokens.colors.textMuted,
                                fontSize: tokens.typography.overlineXs.fontSize,
                              },
                            ]}
                          >
                            Base Pay
                          </Text>
                          <Text
                            style={[
                              styles.metricValue,
                              {
                                color: tokens.colors.textPrimary,
                                fontSize: tokens.typography.bodySmall.fontSize,
                              },
                            ]}
                          >
                            {formatMinorUnits(tpl.baseSalaryPaise, activeCurrencyCode)}
                          </Text>
                        </View>
                        <View style={styles.metricCell}>
                          <Text
                            style={[
                              styles.metricLabel,
                              {
                                color: tokens.colors.textMuted,
                                fontSize: tokens.typography.overlineXs.fontSize,
                              },
                            ]}
                          >
                            Allowances
                          </Text>
                          <Text
                            style={[
                              styles.metricValue,
                              {
                                color: tokens.colors.success,
                                fontSize: tokens.typography.bodySmall.fontSize,
                              },
                            ]}
                          >
                            +{formatMinorUnits(tpl.allowancesPaise, activeCurrencyCode)}
                          </Text>
                        </View>
                        <View style={styles.metricCell}>
                          <Text
                            style={[
                              styles.metricLabel,
                              {
                                color: tokens.colors.textMuted,
                                fontSize: tokens.typography.overlineXs.fontSize,
                              },
                            ]}
                          >
                            Deductions
                          </Text>
                          <Text
                            style={[
                              styles.metricValue,
                              {
                                color: tokens.colors.error,
                                fontSize: tokens.typography.bodySmall.fontSize,
                              },
                            ]}
                          >
                            -{formatMinorUnits(tpl.standardDeductionsPaise, activeCurrencyCode)}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.rowBetween}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: tokens.colors.textSecondary,
                            fontSize: tokens.typography.captionSm.fontSize,
                            flex: 1,
                          }}
                        >
                          OT:{' '}
                          {formatOvertimeSummary(
                            tpl.overtimeRateType,
                            tpl.overtimeRateValue,
                            activeCurrencyCode,
                          )}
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
                          <AppIcon
                            name="chevronRight"
                            size={18}
                            color={tokens.colors.textMuted}
                          />
                        </View>
                      </View>
                    </View>
                  </ListCard>
                </Pressable>
              );
            }}
          />
        )}
      </PageSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  emptyWrap: {
    flex: 1,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    gap: 4,
    paddingRight: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  templateName: {
    flex: 1,
    fontWeight: '700',
  },
  metricsBand: {
    flexDirection: 'row',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  metricCell: {
    flex: 1,
    gap: 2,
  },
  metricLabel: {
    fontWeight: '600',
  },
  metricValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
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
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
  },
});
