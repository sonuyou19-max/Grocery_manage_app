import type { ItemCategory } from '@korb/shared';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { interpolate, interpolateColor, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { aisleTint } from '@/lib/aisle';
import { useTheme } from '@/theme';

/** Under this a jar is nearly out, and its contents turn from green to yellow. */
export const LOW = 0.2;

/**
 * A jar with a lid, big enough to look at, emptying as `drain` goes from 0 to 1.
 *
 * The drawing the first run's pantry scene uses, and the signed-out Pantry tab
 * after it, so the shelf somebody was shown on day one is the shelf they find
 * behind the tab. The small ones on the pantry's shelves are components/stock-tile:
 * same colours, but too small for a level to be read as one, so always full.
 */
export function GlassJar({
  category,
  w,
  h,
  lid,
  from,
  to,
  drain,
  children,
}: {
  category: ItemCategory;
  w: number;
  h: number;
  /** Height of the lid, out of `h`. */
  lid: number;
  /** How full it starts and ends, 0..1. */
  from: number;
  to: number;
  drain: SharedValue<number>;
  /** What stands in the jar. The first run flies its own in from outside. */
  children?: ReactNode;
}) {
  const { colors, scheme } = useTheme();
  const tint = aisleTint(category, scheme);
  const glassH = h - lid;
  const runsLow = to < LOW;
  const full = colors.accent + '66';

  const contents = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - (from + (to - from) * drain.value)) * glassH }],
    backgroundColor: runsLow ? interpolateColor(drain.value, [0.45, 0.85], [full, colors.yolk]) : full,
  }));
  // The one that is nearly out says so.
  const shake = useAnimatedStyle(() => ({
    transform: [
      { rotate: runsLow ? `${Math.sin(interpolate(drain.value, [0.8, 1], [0, Math.PI * 4], 'clamp')) * 3}deg` : '0deg' },
    ],
  }));

  return (
    <Animated.View style={[{ width: w, height: h }, shake]}>
      <View style={[styles.lid, { height: lid + 4, marginHorizontal: w * 0.1, backgroundColor: tint.fg }]} />
      <View
        style={[
          styles.glass,
          { height: glassH - 4, borderRadius: Math.min(22, w * 0.24), backgroundColor: colors.surface, borderColor: colors.line },
        ]}
      >
        <Animated.View style={[styles.contents, { height: glassH }, contents]} />
        {children ? <View style={styles.inside}>{children}</View> : null}
        <View style={styles.shine} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  lid: { borderRadius: 7, zIndex: 1 },
  glass: { borderWidth: 2, marginTop: -4, overflow: 'hidden' },
  contents: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  inside: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  shine: { position: 'absolute', left: 8, top: 10, bottom: 16, width: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.45)' },
});
