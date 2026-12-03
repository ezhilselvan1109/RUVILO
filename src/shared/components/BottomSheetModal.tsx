import { useEffect, useState, type ReactNode } from 'react';
import {
  BackHandler,
  Dimensions,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from '@theme/theme';

export interface BottomSheetModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxHeightRatio?: number;
  testID?: string;
}

export function BottomSheetModal({
  visible,
  title,
  subtitle,
  onClose,
  children,
  maxHeightRatio = 0.85,
  testID,
}: BottomSheetModalProps) {
  const { tokens } = useAppTheme();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const windowHeight = Dimensions.get('window').height;
  const maxHeight = Math.max(220, Math.round((windowHeight - keyboardHeight) * maxHeightRatio));

  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0);
      return;
    }
    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => {
      showSub.remove();
      hideSub.remove();
      sub.remove();
    };
  }, [visible, onClose]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View
        style={[
          styles.backdrop,
          { backgroundColor: tokens.colors.overlayScrim, paddingBottom: keyboardHeight },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
          style={styles.dismissArea}
          onPress={onClose}
        />

        <SafeAreaView
          edges={['bottom']}
          testID={testID}
          style={[
            styles.sheet,
            {
              maxHeight,
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
              borderTopLeftRadius: tokens.radius.xl,
              borderTopRightRadius: tokens.radius.xl,
            },
          ]}
        >
          <View style={styles.handleRow}>
            <View style={[styles.handle, { backgroundColor: tokens.colors.border }]} />
          </View>

          <View
            style={[
              styles.header,
              {
                borderBottomColor: tokens.colors.border,
                paddingHorizontal: tokens.spacing.md,
                paddingBottom: tokens.spacing.mdCompact,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: tokens.typography.headingLg.fontSize,
                  fontWeight: tokens.typography.headingLg.fontWeight,
                }}
              >
                {title}
              </Text>
              {subtitle ? (
                <Text
                  style={{
                    color: tokens.colors.textMuted,
                    fontSize: tokens.typography.captionSm.fontSize,
                  }}
                >
                  {subtitle}
                </Text>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Close ${title}`}
              onPress={onClose}
              style={({ pressed }) => [
                styles.closeButton,
                {
                  minWidth: tokens.minTouchTargetDp,
                  minHeight: tokens.minTouchTargetDp,
                  borderRadius: tokens.radius.pill,
                  backgroundColor: pressed ? tokens.colors.surfacePressed : 'transparent',
                },
              ]}
            >
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 18, fontWeight: '600' }}>
                ✕
              </Text>
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: tokens.spacing.md,
              gap: tokens.spacing.mdCompact,
            }}
          >
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 999,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    gap: 8,
  },
  closeButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
