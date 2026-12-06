import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSessionStore } from '@core/session/SessionStore';
import { getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { AppInput } from './AppInput';
import { AppSwitch } from './AppSwitch';
import { BottomSheetModal } from './BottomSheetModal';
import { EmptyState } from './EmptyState';
import { ListCard } from './ListCard';
import { StatusPill } from './StatusPill';

export interface BusinessSwitcherItem {
  id: string;
  name: string;
  currencyCode: string;
  status: 'ACTIVE' | 'ARCHIVED';
  cashBalanceFormatted?: string;
}

export interface BusinessSwitcherModalProps {
  visible: boolean;
  onClose: () => void;
  onCreateBusiness: () => void;
  businesses?: BusinessSwitcherItem[];
  onSelectBusiness?: (business: BusinessSwitcherItem) => void;
  testID?: string;
}

export function BusinessSwitcherModal({
  visible,
  onClose,
  onCreateBusiness,
  businesses = [],
  onSelectBusiness,
  testID,
}: BusinessSwitcherModalProps) {
  const { tokens } = useAppTheme();
  const ownerName = useSessionStore((s) => s.activeOwnerName);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const setActiveBusiness = useSessionStore((s) => s.setActiveBusiness);
  const [showArchived, setShowArchived] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!visible) {
      setSearchQuery('');
    }
  }, [visible]);

  const archivedCount = businesses.filter((b) => b.status === 'ARCHIVED').length;
  const scopedBusinesses = showArchived
    ? businesses
    : businesses.filter((b) => b.status === 'ACTIVE');
  const query = searchQuery.trim().toLowerCase();
  const visibleBusinesses = query
    ? scopedBusinesses.filter(
        (b) =>
          b.name.toLowerCase().includes(query) || b.currencyCode.toLowerCase().includes(query)
      )
    : scopedBusinesses;

  const handleSelect = (item: BusinessSwitcherItem) => {
    if (item.status === 'ARCHIVED') {
      return;
    }
    if (onSelectBusiness) {
      onSelectBusiness(item);
    } else {
      setActiveBusiness(item.id, item.name, item.currencyCode);
    }
    onClose();
  };

  return (
    <BottomSheetModal
      testID={testID}
      visible={visible}
      title={ownerName ? `Switch Business · ${ownerName}` : 'Switch Business'}
      subtitle="Strict owner & business data isolation"
      onClose={onClose}
    >
      {scopedBusinesses.length > 4 ? (
        <AppInput
          label="Search Business"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search business or currency..."
          leftAdornment={<AppIcon name="search" size={18} color={tokens.colors.textMuted} />}
        />
      ) : null}

      {scopedBusinesses.length === 0 ? (
        <EmptyState
          icon="building"
          title="No Active Businesses"
          description="Create a business under this owner profile to begin tracking attendance, payroll, and cash."
        />
      ) : visibleBusinesses.length === 0 ? (
        <EmptyState
          icon="search"
          title="No Matching Businesses"
          description="Try another business name or currency filter."
        />
      ) : (
        <View style={{ gap: tokens.spacing.sm }}>
          {visibleBusinesses.map((biz) => {
            const isSelected = biz.id === activeBusinessId;
            const statusMeta = getHumanStatusMeta(biz.status);
            const isArchived = biz.status === 'ARCHIVED';
            return (
              <ListCard
                key={biz.id}
                selected={isSelected}
                disabled={isArchived}
                padding="md"
                accessibilityLabel={`${biz.name}, ${biz.currencyCode}, ${statusMeta.label}`}
                onPress={isArchived ? undefined : () => handleSelect(biz)}
              >
                <View style={styles.rowBetween}>
                  <View
                    style={[
                      styles.radioOuter,
                      {
                        borderColor: isSelected ? tokens.colors.primary : tokens.colors.border,
                        backgroundColor: tokens.colors.surface,
                        opacity: isArchived ? 0.5 : 1,
                      },
                    ]}
                  >
                    {isSelected ? (
                      <View
                        style={[styles.radioInner, { backgroundColor: tokens.colors.primary }]}
                      />
                    ) : null}
                  </View>

                  <View style={{ flex: 1, gap: 4 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: isArchived ? tokens.colors.textMuted : tokens.colors.textPrimary,
                        fontSize: tokens.typography.bodyLg.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      {biz.name}
                    </Text>
                    {biz.cashBalanceFormatted ? (
                      <Text
                        style={{
                          color: tokens.colors.textSecondary,
                          fontSize: tokens.typography.captionSm.fontSize,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        Cash Balance: {biz.cashBalanceFormatted}
                      </Text>
                    ) : isArchived ? (
                      <Text style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                        Read-only archived workspace
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.badges}>
                    <StatusPill label={biz.currencyCode} tone="neutral" />
                    <StatusPill
                      label={statusMeta.label}
                      tone={statusMeta.tone}
                      iconName={isSelected ? 'check' : undefined}
                    />
                  </View>
                </View>
              </ListCard>
            );
          })}
        </View>
      )}

      {archivedCount > 0 ? (
        <AppSwitch
          label={`Show Archived Businesses (${archivedCount})`}
          description="Archived businesses remain read-only for consolidated reports."
          value={showArchived}
          onValueChange={setShowArchived}
        />
      ) : null}

      <AppButton
        title="Create New Business"
        leftIcon="plus"
        variant="primary"
        onPress={() => {
          onClose();
          onCreateBusiness();
        }}
      />
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 999,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
});
