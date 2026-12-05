import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';

export interface CodeBadgeProps {
  code: string;
  inactive?: boolean;
  testID?: string;
}

/**
 * Text-only employee/reference code pill (e.g. `EMP001`) matching the RUVILO
 * reference directory cards (`RED-003.7`). Never renders photos or initials.
 */
export function CodeBadge({ code, inactive = false, testID }: CodeBadgeProps) {
  const { tokens } = useAppTheme();

  return (
    <View
      testID={testID}
      style={[
        styles.badge,
        {
          backgroundColor: inactive ? tokens.colors.surfaceAlt : tokens.colors.primarySoft,
          borderColor: tokens.colors.border,
          borderRadius: tokens.radius.small,
          paddingHorizontal: tokens.spacing.sm,
          paddingVertical: 5,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        style={{
          color: inactive ? tokens.colors.textMuted : tokens.colors.secondaryText,
          fontSize: tokens.typography.captionSm.fontSize,
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
        }}
      >
        {code}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
