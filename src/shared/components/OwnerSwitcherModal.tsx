import { StyleSheet, Text, View } from 'react-native';
import { useSessionStore } from '@core/session/SessionStore';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';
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
      {owners.length === 0 ? (
        <EmptyState
          title="No Local Owner Profiles"
          description="Create an owner profile to organize isolated businesses offline."
        />
      ) : (
        <View style={{ gap: tokens.spacing.sm }}>
          {owners.map((owner) => {
            const isSelected = owner.id === activeOwnerId;
            return (
              <ListCard
                key={owner.id}
                selected={isSelected}
                accessibilityLabel={`${owner.displayName}, ${owner.businessCount} businesses`}
                onPress={() => handleSelect(owner)}
              >
                <View style={styles.row}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text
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
                      {owner.businessCount} {owner.businessCount === 1 ? 'Business' : 'Businesses'}
                    </Text>
                  </View>

                  <View style={styles.badges}>
                    {owner.isPinProtected ? <StatusPill label="PIN Lock" tone="info" /> : null}
                    {isSelected ? <StatusPill label="Active" tone="success" /> : null}
                  </View>
                </View>
              </ListCard>
            );
          })}
        </View>
      )}

      <AppButton
        title="Add New Owner Profile"
        leftGlyph="+"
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
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
