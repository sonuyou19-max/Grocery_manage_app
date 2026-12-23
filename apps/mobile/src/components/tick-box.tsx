import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { DURATION, SPRING } from '@/lib/motion';
import { useTheme } from '@/theme';

/**
 * The tick, with some give in it.
 *
 * It squashes wide and flat as it lands and springs back round — the one control
 * you press forty times in a shop, often without looking straight at it, so the
 * change of SHAPE is what tells the corner of your eye that it took.
 *
 * Only on a change. A box that arrives already ticked is a fact, not an event,
 * and a list of thirty of them all squashing at once on mount is a fault.
 *
 * Purely a picture: the row it sits in is the checkbox as far as touch and
 * screen readers are concerned, which is what makes the whole row the target.
 */
export function TickBox({ on, size = 34 }: { on: boolean; size?: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const fill = useSharedValue(on ? 1 : 0);
  const squash = useSharedValue(0);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    fill.value = withTiming(on ? 1 : 0, { duration: DURATION.settle });
    if (!reduced) {
      squash.value = withSequence(
        withTiming(1, { duration: DURATION.exit / 2 }),
        withSpring(0, SPRING.punch),
      );
    }
    return () => {
      cancelAnimation(fill);
      cancelAnimation(squash);
    };
  }, [on, fill, squash, reduced]);

  const box = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(fill.value, [0, 1], [colors.surface, colors.accent]),
    borderColor: interpolateColor(fill.value, [0, 1], [colors.muted, colors.accent]),
    transform: [{ scaleX: 1 + squash.value * 0.24 }, { scaleY: 1 - squash.value * 0.2 }],
  }));
  const mark = useAnimatedStyle(() => ({
    opacity: fill.value,
    transform: [{ scale: 0.4 + fill.value * 0.6 }],
  }));

  return (
    <Animated.View
      style={[styles.box, { width: size, height: size, borderRadius: size / 2 }, box]}
    >
      <Animated.View style={mark}>
        <Ionicons name="checkmark-sharp" size={size * 0.68} color={colors.accentInk} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
