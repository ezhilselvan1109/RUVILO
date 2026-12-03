import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSessionStore } from '@core/session/SessionStore';
import { getHumanStatusMeta } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';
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

  const archivedCount = businesses.filter((b) => b.status === 'ARCHIVED').length;
  const visibleBusinesses = showArchived
    ? businesses
    : businesses.filter((b) => b.status === 'ACTIVE');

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
      {visibleBusinesses.length === 0 ? (
        <EmptyState
          title="No Active Businesses"
          description="Create a business under this owner profile to begin tracking attendance, payroll, and cash."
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
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text
                      style={{
                        color: tokens.colors.textPrimary,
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
                    ) : null}
                  </View>

                  <View style={styles.badges}>
                    <StatusPill label={biz.currencyCode} tone="neutral" />
                    <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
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
        leftGlyph="+"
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
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
