import { useContext } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { MainTabKey } from '@navigation/types';
import { useAppTheme } from '@theme/theme';
import { AppIcon, type AppIconName } from './AppIcon';

export interface CanonicalTabDefinition {
  readonly key: MainTabKey;
  readonly label: string;
  readonly icon: AppIconName;
}

export const CANONICAL_BOTTOM_TABS: ReadonlyArray<CanonicalTabDefinition> = [
  { key: 'Home', label: 'Home', icon: 'home' },
  { key: 'Money', label: 'Money', icon: 'wallet' },
  { key: 'Team', label: 'Team', icon: 'users' },
  { key: 'Reports', label: 'Reports', icon: 'chart' },
  { key: 'More', label: 'More', icon: 'more' },
];

export interface BottomTabBarProps {
  activeTab: MainTabKey;
  onSelectTab: (tab: MainTabKey) => void;
  includeBottomSafeArea?: boolean;
  testID?: string;
}

/**
 * Reusable canonical 5-tab bottom navigation bar (`Home`, `Money`, `Team`,
 * `Reports`, `More`) styled to the RUVILO reference system (`RED-003.10`).
 * Integration into `WorkspaceShellScreen` is deferred to `RED-004`.
 */
export function BottomTabBar({
  activeTab,
  onSelectTab,
  includeBottomSafeArea = false,
  testID,
}: BottomTabBarProps) {
  const { tokens } = useAppTheme();
  const safeInsets = useContext(SafeAreaInsetsContext);
  const bottomInset = includeBottomSafeArea ? (safeInsets?.bottom ?? 0) : 0;

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.bar,
        tokens.elevation.sheet,
        {
          backgroundColor: tokens.colors.navigationBackground,
          borderTopColor: tokens.colors.divider,
          paddingBottom: tokens.spacing.xs + bottomInset,
          paddingTop: tokens.spacing.xs,
        },
      ]}
    >
      {CANONICAL_BOTTOM_TABS.map((tab) => {
        const selected = activeTab === tab.key;
        const tint = selected ? tokens.colors.primary : tokens.colors.textMuted;

        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${tab.label} tab`}
            onPress={() => onSelectTab(tab.key)}
            style={({ pressed }) => [
              styles.tabItem,
              {
                minHeight: tokens.minTouchTargetDp,
                minWidth: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.medium,
                backgroundColor: selected
                  ? tokens.colors.primarySoft
                  : pressed
                    ? tokens.colors.surfacePressed
                    : 'transparent',
              },
            ]}
          >
            <AppIcon name={tab.icon} size={20} color={tint} />
            <Text
              numberOfLines={1}
              style={{
                color: tint,
                fontSize: tokens.typography.overlineXs.fontSize,
                fontWeight: selected ? '700' : '500',
              }}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
    gap: 4,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    gap: 3,
  },
});
