import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSessionStore } from '@core/session/SessionStore';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { AppInput } from './AppInput';
import { BottomSheetModal } from './BottomSheetModal';
import { EmptyState } from './EmptyState';
import { ListCard } from './ListCard';
import { StatusPill } from './StatusPill';

export interface OwnerSwitcherItem {
  id: string;
  displayName: string;
  businessCount: number;
  isPinProtected?: boolean;
}

export interface OwnerSwitcherModalProps {
  visible: boolean;
  onClose: () => void;
  onCreateOwner: () => void;
  onRequirePinChallenge: (ownerId: string) => void;
  owners?: OwnerSwitcherItem[];
  onSelectOwner?: (owner: OwnerSwitcherItem) => void;
  testID?: string;
}

export function OwnerSwitcherModal({
  visible,
  onClose,
  onCreateOwner,
  onRequirePinChallenge,
  owners = [],
  onSelectOwner,
  testID,
}: OwnerSwitcherModalProps) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const setActiveOwner = useSessionStore((s) => s.setActiveOwner);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!visible) {
      setSearchQuery('');
    }
  }, [visible]);

  const query = searchQuery.trim().toLowerCase();
  const filteredOwners = query
    ? owners.filter((o) => o.displayName.toLowerCase().includes(query))
    : owners;

  const handleSelect = (owner: OwnerSwitcherItem) => {
    if (owner.id === activeOwnerId) {
      onClose();
      return;
    }
    if (owner.isPinProtected) {
      onClose();
      onRequirePinChallenge(owner.id);
      return;
    }
    if (onSelectOwner) {
      onSelectOwner(owner);
    } else {
      setActiveOwner(owner.id, owner.displayName);
    }
    onClose();
  };

  return (
    <BottomSheetModal
      testID={testID}
      visible={visible}
      title="Switch Local Owner"
      subtitle="Data is strictly isolated per local owner profile"
      onClose={onClose}
    >
      {owners.length > 3 ? (
        <AppInput
          label="Search Owner"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search owner by name..."
          leftAdornment={<AppIcon name="search" size={18} color={tokens.colors.textMuted} />}
        />
      ) : null}

      {owners.length === 0 ? (
        <EmptyState
          icon="users"
          title="No Local Owner Profiles"
          description="Create an owner profile to organize isolated businesses offline."
        />
      ) : filteredOwners.length === 0 ? (
        <EmptyState
          icon="search"
          title="No Matching Owners"
          description="Try another name or clear your search filter."
        />
      ) : (
        <View style={{ gap: tokens.spacing.sm }}>
          {filteredOwners.map((owner) => {
            const isSelected = owner.id === activeOwnerId;
            return (
              <ListCard
                key={owner.id}
                selected={isSelected}
                accessibilityLabel={`${owner.displayName}, ${owner.businessCount} businesses`}
                onPress={() => handleSelect(owner)}
              >
                <View style={styles.row}>
                  <View
                    style={[
                      styles.radioOuter,
                      {
                        borderColor: isSelected ? tokens.colors.primary : tokens.colors.border,
                        backgroundColor: tokens.colors.surface,
                      },
                    ]}
                  >
                    {isSelected ? (
                      <View
                        style={[styles.radioInner, { backgroundColor: tokens.colors.primary }]}
                      />
                    ) : null}
                  </View>

                  <View style={{ flex: 1, gap: 3 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: tokens.colors.textPrimary,
                        fontSize: tokens.typography.bodyLg.fontSize,
                        fontWeight: '700',
                      }}
                    >
                      {owner.displayName}
                    </Text>
                    <Text
                      style={{
                        color: tokens.colors.textMuted,
                        fontSize: tokens.typography.captionSm.fontSize,
                      }}
                    >
                      {owner.businessCount}{' '}
                      {owner.businessCount === 1 ? 'Business' : 'Businesses'}
                    </Text>
                  </View>

                  <View style={styles.badges}>
                    {owner.isPinProtected ? (
                      <StatusPill label="PIN Lock" tone="info" iconName="lock" />
                    ) : null}
                    {isSelected ? (
                      <StatusPill label="Active" tone="success" iconName="check" />
                    ) : null}
                  </View>
                </View>
              </ListCard>
            );
          })}
        </View>
      )}

      <View style={styles.footerRow}>
        <AppIcon name="shield" size={14} color={tokens.colors.textMuted} />
        <Text style={{ flex: 1, color: tokens.colors.textMuted, fontSize: 12 }}>
          Each owner profile keeps its businesses, staff, and ledgers strictly separate.
        </Text>
      </View>

      <AppButton
        title="Add New Owner Profile"
        leftIcon="plus"
        variant="primary"
        onPress={() => {
          onClose();
          onCreateOwner();
        }}
      />
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  row: {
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
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
  },
});
