import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, Keyboard, type KeyboardEvent, type LayoutChangeEvent } from 'react-native';

export interface KeyboardOverlapResult {
  containerHeight: number;
  keyboardOpen: boolean;
  keyboardOverlapPadding: number;
  onContainerLayout: (event: LayoutChangeEvent) => void;
}

/**
 * Tracks effective soft-keyboard overlap relative to the measured container height.
 * Avoids double-padding when Android adjustResize already shrinks the container, while
 * compensating cleanly when Android 11+ window insets keep the view height unchanged.
 */
export function useKeyboardOverlap(active: boolean): KeyboardOverlapResult {
  const windowHeight = Dimensions.get('window').height;
  const containerHeightRef = useRef<number>(windowHeight);
  const preKeyboardHeightRef = useRef<number>(windowHeight);
  const kbHeightRef = useRef<number>(0);

  const [containerHeight, setContainerHeight] = useState<number>(windowHeight);
  const [keyboardOverlapPadding, setKeyboardOverlapPadding] = useState<number>(0);
  const [keyboardOpen, setKeyboardOpen] = useState<boolean>(false);

  const syncKeyboardOverlap = useCallback(
    (nextKbHeight: number, nextContainerHeight: number) => {
      kbHeightRef.current = nextKbHeight;
      if (nextKbHeight <= 0) {
        setKeyboardOpen(false);
        setKeyboardOverlapPadding(0);
        return;
      }
      setKeyboardOpen(true);
      const baseline =
        preKeyboardHeightRef.current > 0 ? preKeyboardHeightRef.current : windowHeight;
      const shrankBy = Math.max(0, baseline - nextContainerHeight);
      const neededPadding = Math.max(0, Math.round(nextKbHeight - shrankBy));
      setKeyboardOverlapPadding(neededPadding);
    },
    [windowHeight]
  );

  const handleKeyboardShow = useCallback(
    (event: KeyboardEvent) => {
      const kbHeight = Math.max(0, Math.round(event.endCoordinates?.height ?? 0));
      syncKeyboardOverlap(kbHeight, containerHeightRef.current);
    },
    [syncKeyboardOverlap]
  );

  const onContainerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = Math.round(event.nativeEvent.layout.height);
      if (nextHeight <= 0) {
        return;
      }
      containerHeightRef.current = nextHeight;
      setContainerHeight(nextHeight);
      if (kbHeightRef.current <= 0) {
        preKeyboardHeightRef.current = nextHeight;
      } else {
        syncKeyboardOverlap(kbHeightRef.current, nextHeight);
      }
    },
    [syncKeyboardOverlap]
  );

  useEffect(() => {
    if (!active) {
      kbHeightRef.current = 0;
      setKeyboardOverlapPadding(0);
      setKeyboardOpen(false);
      return;
    }

    const initialMetrics =
      typeof Keyboard.metrics === 'function' ? Keyboard.metrics() : undefined;
    if (initialMetrics && initialMetrics.height > 0) {
      syncKeyboardOverlap(Math.round(initialMetrics.height), containerHeightRef.current);
    }

    const showSub = Keyboard.addListener('keyboardDidShow', handleKeyboardShow);
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      syncKeyboardOverlap(0, containerHeightRef.current);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [active, handleKeyboardShow, syncKeyboardOverlap]);

  return {
    containerHeight,
    keyboardOpen,
    keyboardOverlapPadding,
    onContainerLayout,
  };
}
