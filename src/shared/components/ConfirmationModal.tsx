import { useEffect, useState } from 'react';
import { BackHandler, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@theme/theme';
import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { resolveToneColors } from './StatusPill';

export interface ConfirmationModalProps {
  visible: boolean;
  tone: 'warning' | 'danger' | 'info';
  title: string;
  description: string;
  bulletWarnings?: string[];
  requireCheckboxText?: string;
  confirmLabel: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}

export function ConfirmationModal({
  visible,
  tone,
  title,
  description,
  bulletWarnings,
  requireCheckboxText,
  confirmLabel,
  cancelLabel = 'Cancel',
  loading = false,
  onConfirm,
  onCancel,
  testID,
}: ConfirmationModalProps) {
  const { tokens } = useAppTheme();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!visible) {
      setChecked(false);
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!loading) onCancel();
      return true;
    });
    return () => sub.remove();
  }, [visible, loading, onCancel]);

  const tonePalette = resolveToneColors(tokens, tone);
  const confirmDisabled = Boolean(requireCheckboxText && !checked);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!loading) onCancel();
      }}
      statusBarTranslucent
    >
      <View style={[styles.backdrop, { backgroundColor: tokens.colors.overlayScrim }]}>
        <View
          testID={testID}
          accessibilityRole="alert"
          style={[
            styles.dialog,
            {
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
              borderRadius: tokens.radius.modal,
              padding: tokens.spacing.lg,
              gap: tokens.spacing.mdCompact,
              ...tokens.elevation.sheet,
            },
          ]}
        >
          <View
            style={[
              styles.toneBadge,
              {
                backgroundColor: tonePalette.bg,
                borderColor: tonePalette.border,
                borderRadius: tokens.radius.pill,
              },
            ]}
          >
            <Text style={{ color: tonePalette.text, fontSize: 12, fontWeight: '700' }}>
              {tone === 'danger' ? 'High-Impact Action' : tone === 'warning' ? 'Confirm Carefully' : 'Please Confirm'}
            </Text>
          </View>

          <Text
            style={{
              color: tokens.colors.textPrimary,
              fontSize: tokens.typography.headingLg.fontSize,
              fontWeight: tokens.typography.headingLg.fontWeight,
            }}
          >
            {title}
          </Text>

          <Text
            style={{
              color: tokens.colors.textSecondary,
              fontSize: tokens.typography.bodyMd.fontSize,
              lineHeight: tokens.typography.bodyMd.lineHeight,
            }}
          >
            {description}
          </Text>

          {bulletWarnings && bulletWarnings.length > 0 ? (
            <View
              style={[
                styles.warningBox,
                {
                  backgroundColor: tonePalette.bg,
                  borderColor: tonePalette.border,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.mdCompact,
                  gap: 6,
                },
              ]}
            >
              {bulletWarnings.map((item, idx) => (
                <Text
                  key={idx}
                  style={{
                    color: tokens.colors.textPrimary,
                    fontSize: tokens.typography.captionSm.fontSize,
                    lineHeight: 18,
                  }}
                >
                  • {item}
                </Text>
              ))}
            </View>
          ) : null}

          {requireCheckboxText ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              onPress={() => setChecked((prev) => !prev)}
              style={[
                styles.checkRow,
                {
                  minHeight: tokens.minTouchTargetDp,
                  borderColor: checked ? tokens.colors.borderFocus : tokens.colors.border,
                  backgroundColor: tokens.colors.surfaceElevated,
                  borderRadius: tokens.radius.md,
                  paddingHorizontal: tokens.spacing.mdCompact,
                  paddingVertical: tokens.spacing.sm,
                },
              ]}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    borderColor: checked ? tokens.colors.primary : tokens.colors.border,
                    backgroundColor: checked ? tokens.colors.primary : 'transparent',
                  },
                ]}
              >
                {checked ? <AppIcon name="check" size={14} color={tokens.colors.primaryText} /> : null}
              </View>
              <Text
                style={{
                  flex: 1,
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.captionSm.fontSize,
                  lineHeight: 17,
                }}
              >
                {requireCheckboxText}
              </Text>
            </Pressable>
          ) : null}

          <View style={[styles.actions, { gap: tokens.spacing.sm, marginTop: tokens.spacing.xs }]}>
            <View style={{ flex: 1 }}>
              <AppButton
                title={cancelLabel}
                variant="outline"
                disabled={loading}
                onPress={onCancel}
              />
            </View>
            <View style={{ flex: 1 }}>
              <AppButton
                title={confirmLabel}
                variant={tone === 'danger' ? 'destructive' : 'primary'}
                loading={loading}
                disabled={confirmDisabled}
                onPress={onConfirm}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dialog: {
    width: '100%',
    maxWidth: 440,
    borderWidth: 1,
  },
  toneBadge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  warningBox: {
    borderWidth: 1,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
