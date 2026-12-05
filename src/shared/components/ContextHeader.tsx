import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSessionStore } from '@core/session/SessionStore';
import { useAppTheme } from '@theme/theme';
import { AppIcon } from './AppIcon';
import { GradientSurface } from './GradientSurface';

export interface ContextHeaderProps {
  onPressOwnerSwitcher?: () => void;
  onPressBusinessSwitcher?: () => void;
  showOfflineBadge?: boolean;
  testID?: string;
}

/**
 * Persistent owner/business context switcher header styled with the RUVILO violet
 * gradient surface while preserving active tenant isolation signals (`RED-003.1`).
 */
export function ContextHeader({
  onPressOwnerSwitcher,
  onPressBusinessSwitcher,
  showOfflineBadge = true,
  testID,
}: ContextHeaderProps = {}) {
  const { tokens } = useAppTheme();
  const ownerName = useSessionStore((s) => s.activeOwnerName);
  const businessName = useSessionStore((s) => s.activeBusinessName);
  const currency = useSessionStore((s) => s.activeCurrencyCode);
  const hasBusiness = Boolean(businessName);

  return (
    <GradientSurface
      testID={testID}
      preset="header"
      style={[
        styles.bar,
        {
          borderBottomColor: tokens.colors.headerBorder,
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
                borderColor: tokens.colors.headerBorder,
                backgroundColor: pressed ? tokens.colors.headerBorder : tokens.colors.headerSurface,
                paddingHorizontal: tokens.spacing.mdCompact,
              },
            ]}
          >
            <AppIcon name="user" size={14} color={tokens.colors.headerText} />
            <Text
              numberOfLines={1}
              style={{
                color: tokens.colors.headerText,
                fontSize: tokens.typography.captionSm.fontSize,
                fontWeight: '600',
              }}
            >
              {ownerName ?? 'No Owner'}
            </Text>
            {onPressOwnerSwitcher ? (
              <AppIcon name="chevronDown" size={14} color={tokens.colors.headerSubtext} />
            ) : null}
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
                borderColor: hasBusiness ? tokens.colors.headerBorder : tokens.colors.warning,
                backgroundColor: hasBusiness
                  ? pressed
                    ? tokens.colors.headerBorder
                    : tokens.colors.headerSurface
                  : tokens.colors.warningBg,
                paddingHorizontal: tokens.spacing.mdCompact,
              },
            ]}
          >
            <AppIcon
              name="building"
              size={14}
              color={hasBusiness ? tokens.colors.headerText : tokens.colors.warning}
            />
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: hasBusiness ? tokens.colors.headerText : tokens.colors.warning,
                fontSize: tokens.typography.captionSm.fontSize,
                fontWeight: '700',
              }}
            >
              {businessName ? `${businessName} (${currency})` : 'Select Business'}
            </Text>
            {onPressBusinessSwitcher ? (
              <AppIcon
                name="chevronDown"
                size={14}
                color={hasBusiness ? tokens.colors.headerSubtext : tokens.colors.warning}
              />
            ) : null}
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
            <AppIcon name="shield" size={12} color={tokens.colors.success} />
            <Text
              style={{
                color: tokens.colors.success,
                fontSize: 11,
                fontWeight: '700',
              }}
            >
              Offline · Encrypted
            </Text>
          </View>
        ) : null}
      </View>
    </GradientSurface>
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
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    gap: 6,
  },
  offlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
});
