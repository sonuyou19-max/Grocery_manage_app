import { useEffect, useState, type PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { DURATION, EASE } from '@/lib/motion';
import { PAPER } from '@/lib/receipt-paper';
import { palette, spacing } from '@/theme';

/** The marker's height: a line of writing and a bit. */
const MARK = 30;
const HOLES = 9;

/**
 * The pad by the fridge, to write a shopping sentence on.
 *
 * `reading` runs a yellow marker down the page while the words are being read.
 * With Reduce Motion the marker stays away and the button's own spinner says it.
 */
export function NotePad({ reading, children }: PropsWithChildren<{ reading: boolean }>) {
  const still = useReducedMotion();
  const [height, setHeight] = useState(0);
  const at = useSharedValue(0);
  const run = reading && !still;
  useEffect(() => {
    if (run) at.value = withRepeat(withTiming(1, { duration: DURATION.sweep, easing: EASE.move }), -1, true);
    return () => {
      cancelAnimation(at);
      at.value = 0;
    };
  }, [run, at]);
  const marker = useAnimatedStyle(() => ({ transform: [{ translateY: at.value * Math.max(0, height - MARK) }] }));

  return (
    <View style={styles.pad}>
      <View style={styles.binding} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: HOLES }, (_, i) => (
          <View key={i} style={styles.hole} />
        ))}
      </View>
      <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        {run && <Animated.View pointerEvents="none" style={[styles.marker, marker]} />}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { borderRadius: 12, overflow: 'hidden', backgroundColor: PAPER, borderWidth: 1, borderColor: palette.light.line },
  binding: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: palette.light.yolk,
    paddingHorizontal: spacing.lg,
    paddingVertical: 6,
  },
  hole: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.32)' },
  marker: { position: 'absolute', left: 0, right: 0, top: 0, height: MARK, backgroundColor: palette.light.yolk, opacity: 0.55 },
});
