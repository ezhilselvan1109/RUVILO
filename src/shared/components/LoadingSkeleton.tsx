import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { useAppTheme } from '@theme/theme';

export interface LoadingSkeletonProps {
  variant: 'metric' | 'listRow' | 'detail';
  count?: number;
}

export function LoadingSkeleton({ variant, count = 3 }: LoadingSkeletonProps) {
  const { tokens } = useAppTheme();
  const pulse = useRef(new Animated.Value(0.6)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(enabled);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(0.65);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.4, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.85, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  const items = Array.from({ length: Math.max(1, count) }, (_, i) => i);

  return (
    <View
      accessible
      accessibilityLabel="Loading content"
      accessibilityState={{ busy: true }}
      style={{ gap: tokens.spacing.mdCompact }}
    >
      {items.map((idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.card,
            {
              opacity: pulse,
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.md,
            },
          ]}
        >
          {variant === 'metric' ? (
            <View style={{ gap: 10 }}>
              <View style={[styles.bar, { width: '42%', height: 12, backgroundColor: tokens.colors.surfaceAlt }]} />
              <View style={[styles.bar, { width: '68%', height: 28, backgroundColor: tokens.colors.surfaceElevated }]} />
              <View style={[styles.bar, { width: '52%', height: 12, backgroundColor: tokens.colors.surfaceAlt }]} />
            </View>
          ) : variant === 'detail' ? (
            <View style={{ gap: 12 }}>
              <View style={[styles.bar, { width: '60%', height: 18, backgroundColor: tokens.colors.surfaceElevated }]} />
              <View style={[styles.bar, { width: '92%', height: 14, backgroundColor: tokens.colors.surfaceAlt }]} />
              <View style={[styles.bar, { width: '78%', height: 14, backgroundColor: tokens.colors.surfaceAlt }]} />
            </View>
          ) : (
            <View style={styles.rowLayout}>
              <View style={[styles.circle, { backgroundColor: tokens.colors.surfaceElevated }]} />
              <View style={{ flex: 1, gap: 8 }}>
                <View style={[styles.bar, { width: '62%', height: 14, backgroundColor: tokens.colors.surfaceElevated }]} />
                <View style={[styles.bar, { width: '38%', height: 11, backgroundColor: tokens.colors.surfaceAlt }]} />
              </View>
              <View style={[styles.bar, { width: 68, height: 16, backgroundColor: tokens.colors.surfaceElevated }]} />
            </View>
          )}
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1 },
  bar: { borderRadius: 6 },
  rowLayout: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  circle: { width: 38, height: 38, borderRadius: 999 },
});
