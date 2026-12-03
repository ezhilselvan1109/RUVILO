import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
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
  type KeyboardEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useAppTheme } from '@theme/theme';

interface PortalEntry {
  id: string;
  node: ReactNode;
}

class BottomSheetPortalStore {
  private entries: PortalEntry[] = [];
  private listeners = new Set<() => void>();

  upsert(id: string, node: ReactNode): void {
    const idx = this.entries.findIndex((entry) => entry.id === id);
    if (idx === -1) {
      this.entries = [...this.entries, { id, node }];
    } else {
      const next = [...this.entries];
      next[idx] = { id, node };
      this.entries = next;
    }
    this.notify();
  }

  remove(id: string): void {
    if (!this.entries.some((entry) => entry.id === id)) {
      return;
    }
    this.entries = this.entries.filter((entry) => entry.id !== id);
    this.notify();
  }

  getSnapshot(): PortalEntry[] {
    return this.entries;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

interface BottomSheetPortalContextValue {
  store: BottomSheetPortalStore;
  disabled: boolean;
}

const BottomSheetPortalContext = createContext<BottomSheetPortalContextValue | null>(null);

function BottomSheetPortalOutlet({
  store,
  disabled,
}: {
  store: BottomSheetPortalStore;
  disabled: boolean;
}) {
  const [entries, setEntries] = useState<PortalEntry[]>(() => store.getSnapshot());

  useEffect(() => {
    setEntries(store.getSnapshot());
    return store.subscribe(() => {
      setEntries(store.getSnapshot());
    });
  }, [store]);

  if (disabled || entries.length === 0) {
    return null;
  }

  return (
    <View pointerEvents="box-none" style={styles.portalRoot}>
      {entries.map((entry) => (
        <View key={entry.id} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          {entry.node}
        </View>
      ))}
    </View>
  );
}

/**
 * Renders BottomSheetModal overlays inside the main Activity root view so
 * Android `windowSoftInputMode="adjustResize"` and RN `Keyboard` events work
 * reliably across all Android OEMs without secondary Dialog window IME bugs.
 */
export function BottomSheetPortalProvider({
  children,
  disabled = false,
}: {
  children: ReactNode;
  disabled?: boolean;
}) {
  const storeRef = useRef<BottomSheetPortalStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new BottomSheetPortalStore();
  }
  const store = storeRef.current;

  const contextValue = useMemo<BottomSheetPortalContextValue>(
    () => ({ store, disabled }),
    [store, disabled]
  );

  return (
    <BottomSheetPortalContext.Provider value={contextValue}>
      {children}
      <BottomSheetPortalOutlet store={store} disabled={disabled} />
    </BottomSheetPortalContext.Provider>
  );
}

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
  const safeInsets = useContext(SafeAreaInsetsContext);
  const portal = useContext(BottomSheetPortalContext);
  const portalId = useId();
  const windowHeight = Dimensions.get('window').height;

  const backdropHeightRef = useRef<number>(windowHeight);
  const preKeyboardHeightRef = useRef<number>(windowHeight);
  const kbHeightRef = useRef<number>(0);
  const [backdropHeight, setBackdropHeight] = useState<number>(windowHeight);
  const [keyboardOverlapPadding, setKeyboardOverlapPadding] = useState<number>(0);
  const [keyboardOpen, setKeyboardOpen] = useState<boolean>(false);

  const syncKeyboardOverlap = useCallback((nextKbHeight: number, nextBackdropHeight: number) => {
    kbHeightRef.current = nextKbHeight;
    if (nextKbHeight <= 0) {
      setKeyboardOpen(false);
      setKeyboardOverlapPadding(0);
      return;
    }
    setKeyboardOpen(true);
    const baseline =
      preKeyboardHeightRef.current > 0 ? preKeyboardHeightRef.current : windowHeight;
    const shrankBy = Math.max(0, baseline - nextBackdropHeight);
    const neededPadding = Math.max(0, Math.round(nextKbHeight - shrankBy));
    setKeyboardOverlapPadding(neededPadding);
  }, [windowHeight]);

  const computeOverlapFromKeyboardEvent = useCallback(
    (event: KeyboardEvent) => {
      const kbHeight = Math.max(0, Math.round(event.endCoordinates?.height ?? 0));
      syncKeyboardOverlap(kbHeight, backdropHeightRef.current);
    },
    [syncKeyboardOverlap]
  );

  const handleBackdropLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = Math.round(event.nativeEvent.layout.height);
      if (nextHeight <= 0) {
        return;
      }
      backdropHeightRef.current = nextHeight;
      setBackdropHeight(nextHeight);
      if (kbHeightRef.current <= 0) {
        preKeyboardHeightRef.current = nextHeight;
      } else {
        syncKeyboardOverlap(kbHeightRef.current, nextHeight);
      }
    },
    [syncKeyboardOverlap]
  );

  const isDisabledInPortal = Boolean(portal?.disabled);

  useEffect(() => {
    if (!visible || isDisabledInPortal) {
      kbHeightRef.current = 0;
      setKeyboardOverlapPadding(0);
      setKeyboardOpen(false);
      return;
    }
    const initialMetrics =
      typeof Keyboard.metrics === 'function' ? Keyboard.metrics() : undefined;
    if (initialMetrics && initialMetrics.height > 0) {
      syncKeyboardOverlap(Math.round(initialMetrics.height), backdropHeightRef.current);
    }
    const showSub = Keyboard.addListener('keyboardDidShow', computeOverlapFromKeyboardEvent);
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      syncKeyboardOverlap(0, backdropHeightRef.current);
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
  }, [visible, isDisabledInPortal, onClose, computeOverlapFromKeyboardEvent, syncKeyboardOverlap]);

  const effectiveHeight = Math.max(240, backdropHeight - keyboardOverlapPadding);
  const effectiveRatio = keyboardOpen ? Math.max(maxHeightRatio, 0.94) : maxHeightRatio;
  const maxHeight = Math.max(200, Math.round(effectiveHeight * effectiveRatio));
  const bottomInset = keyboardOpen ? 0 : (safeInsets?.bottom ?? 0);

  const sheetContent = (
    <View
      onLayout={handleBackdropLayout}
      style={[
        styles.backdrop,
        {
          backgroundColor: tokens.colors.overlayScrim,
          paddingBottom: keyboardOverlapPadding,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Close ${title}`}
        style={styles.dismissArea}
        onPress={onClose}
      />

      <View
        testID={testID}
        style={[
          styles.sheet,
          {
            maxHeight,
            paddingBottom: bottomInset,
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
          style={styles.bodyScroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.mdCompact,
          }}
        >
          {children}
        </ScrollView>
      </View>
    </View>
  );

  const portalStore = portal?.store ?? null;

  useEffect(() => {
    if (!portalStore) {
      return;
    }
    if (visible && !isDisabledInPortal) {
      portalStore.upsert(portalId, sheetContent);
    } else {
      portalStore.remove(portalId);
    }
  });

  useEffect(() => {
    if (!portalStore) {
      return;
    }
    return () => {
      portalStore.remove(portalId);
    };
  }, [portalStore, portalId]);

  if (portalStore) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent={false}
    >
      {sheetContent}
    </Modal>
  );
}

const styles = StyleSheet.create({
  portalRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 24,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
    minHeight: 16,
  },
  sheet: {
    flexShrink: 1,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  bodyScroll: {
    flexShrink: 1,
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
