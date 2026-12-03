import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSessionStore } from '@core/session/SessionStore';
import { useAppTheme } from '@theme/theme';

export interface ContextHeaderProps {
  onPressOwnerSwitcher?: () => void;
  onPressBusinessSwitcher?: () => void;
  showOfflineBadge?: boolean;
}

export function ContextHeader({
  onPressOwnerSwitcher,
  onPressBusinessSwitcher,
  showOfflineBadge = true,
}: ContextHeaderProps = {}) {
  const { tokens } = useAppTheme();
  const ownerName = useSessionStore((s) => s.activeOwnerName);
  const businessName = useSessionStore((s) => s.activeBusinessName);
  const currency = useSessionStore((s) => s.activeCurrencyCode);
  const hasBusiness = Boolean(businessName);

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: tokens.colors.surface,
          borderBottomColor: tokens.colors.border,
          paddingHorizontal: tokens.spacing.md,
          paddingVertical: tokens.spacing.sm,
        },
      ]}
    >
      <View style={styles.topRow}>
        <View style={styles.switcherGroup}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Switch owner, current ${ownerName ?? 'None'}`}
            disabled={!onPressOwnerSwitcher}
            onPress={onPressOwnerSwitcher}
            style={({ pressed }) => [
              styles.pillBtn,
              {
                minHeight: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.pill,
                borderColor: tokens.colors.border,
                backgroundColor: pressed ? tokens.colors.surfacePressed : tokens.colors.surfaceElevated,
                paddingHorizontal: tokens.spacing.mdCompact,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={{
                color: tokens.colors.textPrimary,
                fontSize: tokens.typography.captionSm.fontSize,
                fontWeight: '600',
              }}
            >
              {ownerName ?? 'No Owner'}{onPressOwnerSwitcher ? ' ▾' : ''}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Switch business, current ${businessName ?? 'Select Business'}`}
            disabled={!onPressBusinessSwitcher}
            onPress={onPressBusinessSwitcher}
            style={({ pressed }) => [
              styles.pillBtn,
              {
                flexShrink: 1,
                minHeight: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.pill,
                borderColor: hasBusiness ? tokens.colors.border : tokens.colors.warning,
                backgroundColor: hasBusiness
                  ? pressed
                    ? tokens.colors.surfacePressed
                    : tokens.colors.surfaceElevated
                  : tokens.colors.warningBg,
                paddingHorizontal: tokens.spacing.mdCompact,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={{
                color: hasBusiness ? tokens.colors.textPrimary : tokens.colors.warning,
                fontSize: tokens.typography.captionSm.fontSize,
                fontWeight: '700',
              }}
            >
              {businessName ? `${businessName} (${currency})` : 'Select Business'}
              {onPressBusinessSwitcher ? ' ▾' : ''}
            </Text>
          </Pressable>
        </View>

        {showOfflineBadge ? (
          <View
            accessible
            accessibilityLabel="Offline Ready and Encrypted"
            style={[
              styles.offlinePill,
              {
                backgroundColor: tokens.colors.successBg,
                borderColor: tokens.colors.success,
                borderRadius: tokens.radius.pill,
              },
            ]}
          >
            <Text
              style={{
                color: tokens.colors.success,
                fontSize: 11,
                fontWeight: '700',
              }}
            >
              ● Offline · Encrypted
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderBottomWidth: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  switcherGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  pillBtn: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  offlinePill: {
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
});
