import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UiStatusTone } from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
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
          borderRadius: tokens.radius.lg,
          padding: tokens.spacing.mdCompact,
        },
      ]}
    >
      <View style={styles.textCol}>
        <Text
          style={{
            color: tone === 'offline' ? tokens.colors.textPrimary : palette.text,
            fontSize: tokens.typography.labelMd.fontSize,
            fontWeight: '700',
          }}
        >
          {title}
        </Text>
        {message ? (
          <Text
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.captionSm.fontSize,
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
            <Text style={{ color: tokens.colors.textSecondary, fontSize: 15, fontWeight: '700' }}>
              ✕
            </Text>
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
