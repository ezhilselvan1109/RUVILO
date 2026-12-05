import { StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';
import { AppIcon, type AppIconName } from './AppIcon';
import { resolveToneColors } from './StatusPill';

export type StateBannerKind =
  | 'offline'
  | 'readonly'
  | 'archived'
  | 'error'
  | 'success'
  | 'info'
  | 'disabled';

export interface StateBannerProps {
  kind: StateBannerKind;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}

const STATE_META: Record<StateBannerKind, { tone: UiStatusTone; icon: AppIconName }> = {
  offline: { tone: 'success', icon: 'shield' },
  readonly: { tone: 'warning', icon: 'lock' },
  archived: { tone: 'warning', icon: 'building' },
  error: { tone: 'danger', icon: 'warning' },
  success: { tone: 'success', icon: 'check' },
  info: { tone: 'info', icon: 'info' },
  disabled: { tone: 'neutral', icon: 'lock' },
};

/**
 * Reusable presentation state card/banner covering supported product states
 * (offline ready, read-only/closed period, archived business, error, success,
 * info, disabled) without inventing unsupported states (`RED-003.9`).
 */
export function StateBanner({
  kind,
  title,
  description,
  actionLabel,
  onAction,
  testID,
}: StateBannerProps) {
  const { tokens } = useAppTheme();
  const meta = STATE_META[kind];
  const palette = resolveToneColors(tokens, meta.tone);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole={kind === 'error' ? 'alert' : 'text'}
      style={[
        styles.container,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: tokens.radius.card,
          padding: tokens.spacing.mdCompact,
          gap: tokens.spacing.sm,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: tokens.colors.surface,
              borderRadius: tokens.radius.small,
            },
          ]}
        >
          <AppIcon name={meta.icon} size={18} color={palette.text} />
        </View>

        <View style={styles.textCol}>
          <Text
            style={{
              color: palette.text,
              fontSize: tokens.typography.label.fontSize,
              fontWeight: '700',
            }}
          >
            {title}
          </Text>
          {description ? (
            <Text
              style={{
                color: tokens.colors.textSecondary,
                fontSize: tokens.typography.caption.fontSize,
                lineHeight: 17,
              }}
            >
              {description}
            </Text>
          ) : null}
        </View>
      </View>

      {actionLabel && onAction ? (
        <AppButton title={actionLabel} variant="outline" size="md" onPress={onAction} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  iconWrap: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
});
