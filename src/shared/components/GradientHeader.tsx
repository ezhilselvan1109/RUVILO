import { useContext, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useAppTheme } from '@theme/theme';
import { AppIcon } from './AppIcon';
import { GradientSurface } from './GradientSurface';

export interface GradientHeaderProps {
  title: string;
  subtitle?: string;
  showBrandMark?: boolean;
  onBack?: () => void;
  backAccessibilityLabel?: string;
  rightSlot?: ReactNode;
  children?: ReactNode;
  includeTopSafeArea?: boolean;
  overlapBottom?: boolean;
  testID?: string;
}

/**
 * Purple gradient screen header matching the RUVILO reference images (`RED-003.1`).
 * Supports stack back navigation, brand mark for workspace roots, trailing actions,
 * and optional context/filter children.
 */
export function GradientHeader({
  title,
  subtitle,
  showBrandMark = false,
  onBack,
  backAccessibilityLabel = 'Go back',
  rightSlot,
  children,
  includeTopSafeArea = false,
  overlapBottom = true,
  testID,
}: GradientHeaderProps) {
  const { tokens } = useAppTheme();
  const safeInsets = useContext(SafeAreaInsetsContext);
  const topInset = includeTopSafeArea ? (safeInsets?.top ?? 0) : 0;

  return (
    <GradientSurface
      testID={testID}
      preset="header"
      style={[
        styles.container,
        {
          paddingTop: topInset + tokens.spacing.mdCompact,
          paddingHorizontal: tokens.spacing.md,
          paddingBottom: overlapBottom ? tokens.spacing.lg : tokens.spacing.md,
        },
      ]}
    >
      {showBrandMark ? (
        <View style={[styles.brandRow, { marginBottom: tokens.spacing.xs }]}>
          <View
            style={[
              styles.brandBadge,
              {
                backgroundColor: tokens.colors.headerSurface,
                borderColor: tokens.colors.headerBorder,
                borderRadius: tokens.radius.small,
              },
            ]}
          >
            <Text style={[styles.brandGlyph, { color: tokens.colors.headerText }]}>R</Text>
          </View>
          <Text
            style={[
              styles.brandWordmark,
              {
                color: tokens.colors.headerText,
                fontSize: tokens.typography.label.fontSize,
              },
            ]}
          >
            RUVILO
          </Text>
        </View>
      ) : null}

      <View style={styles.titleRow}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={backAccessibilityLabel}
            onPress={onBack}
            style={({ pressed }) => [
              styles.backBtn,
              {
                minWidth: tokens.minTouchTargetDp,
                minHeight: tokens.minTouchTargetDp,
                borderRadius: tokens.radius.medium,
                backgroundColor: pressed ? tokens.colors.headerSurface : 'transparent',
              },
            ]}
          >
            <AppIcon name="arrowLeft" size={22} color={tokens.colors.headerText} />
          </Pressable>
        ) : null}

        <View style={styles.titleCol}>
          <Text
            numberOfLines={1}
            style={{
              color: tokens.colors.headerText,
              fontSize: tokens.typography.h1.fontSize,
              lineHeight: tokens.typography.h1.lineHeight,
              fontWeight: tokens.typography.h1.fontWeight,
              letterSpacing: tokens.typography.h1.letterSpacing,
            }}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={{
                color: tokens.colors.headerSubtext,
                fontSize: tokens.typography.caption.fontSize,
                lineHeight: tokens.typography.caption.lineHeight,
                fontWeight: tokens.typography.caption.fontWeight,
              }}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : null}
      </View>

      {children ? <View style={[styles.extraSlot, { marginTop: tokens.spacing.mdCompact }]}>{children}</View> : null}
    </GradientSurface>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandBadge: {
    width: 24,
    height: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandGlyph: {
    fontSize: 14,
    fontWeight: '800',
  },
  brandWordmark: {
    fontWeight: '800',
    letterSpacing: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -10,
  },
  titleCol: {
    flex: 1,
    gap: 2,
  },
  rightSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  extraSlot: {
    width: '100%',
  },
});
