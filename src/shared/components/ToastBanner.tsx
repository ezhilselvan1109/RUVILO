import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AppIcon, type AppIconName } from './AppIcon';
import { resolveToneColors } from './StatusPill';

export type ToastTone = 'success' | 'warning' | 'error' | 'info' | 'offline';

export interface ToastBannerProps {
  visible: boolean;
  tone: ToastTone;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  durationMs?: number;
  testID?: string;
}

function mapToastTone(tone: ToastTone): UiStatusTone {
  if (tone === 'error') return 'danger';
  if (tone === 'offline') return 'neutral';
  return tone;
}

function resolveToastIcon(tone: ToastTone): AppIconName {
  switch (tone) {
    case 'success':
      return 'check';
    case 'warning':
    case 'error':
      return 'warning';
    case 'offline':
      return 'shield';
    case 'info':
    default:
      return 'info';
  }
}

/**
 * Non-blocking status toast/banner with live-region announcements and >= 48 dp
 * dismiss/action targets (`RED-003.8`).
 */
export function ToastBanner({
  visible,
  tone,
  title,
  message,
  actionLabel,
  onAction,
  onDismiss,
  durationMs,
  testID,
}: ToastBannerProps) {
  const { tokens } = useAppTheme();

  useEffect(() => {
    if (!visible || !durationMs || !onDismiss) return;
    const timer = setTimeout(onDismiss, durationMs);
    return () => clearTimeout(timer);
  }, [visible, durationMs, onDismiss]);

  if (!visible) return null;

  const palette = resolveToneColors(tokens, mapToastTone(tone));
  const iconColor = tone === 'offline' ? tokens.colors.textPrimary : palette.text;

  return (
    <View
      testID={testID}
      accessibilityLiveRegion={tone === 'error' ? 'assertive' : 'polite'}
      accessibilityRole="alert"
      style={[
        styles.banner,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: tokens.radius.medium,
          padding: tokens.spacing.mdCompact,
        },
      ]}
    >
      <View style={styles.leadingIcon}>
        <AppIcon name={resolveToastIcon(tone)} size={18} color={iconColor} />
      </View>

      <View style={styles.textCol}>
        <Text
          style={{
            color: iconColor,
            fontSize: tokens.typography.label.fontSize,
            fontWeight: '700',
          }}
        >
          {title}
        </Text>
        {message ? (
          <Text
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.caption.fontSize,
              lineHeight: 17,
              marginTop: 2,
            }}
          >
            {message}
          </Text>
        ) : null}
      </View>

      <View style={styles.actions}>
        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            onPress={onAction}
            style={[styles.actionBtn, { minHeight: tokens.minTouchTargetDp }]}
          >
            <Text style={{ color: tokens.colors.primary, fontSize: 13, fontWeight: '700' }}>
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}

        {onDismiss ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss notification"
            onPress={onDismiss}
            style={[
              styles.dismissBtn,
              { minWidth: tokens.minTouchTargetDp, minHeight: tokens.minTouchTargetDp },
            ]}
          >
            <AppIcon name="close" size={16} color={tokens.colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  leadingIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionBtn: {
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dismissBtn: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});
