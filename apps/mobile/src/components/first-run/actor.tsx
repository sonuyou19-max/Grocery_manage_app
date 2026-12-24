import { memo, useEffect, useRef } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, {
  cancelAnimation,
  runOnUI,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { ItemPicture } from '@/components/item-picture';
import type { Good, Pose } from '@/lib/first-run';
import { emojiFor } from '@/lib/item-emoji';
import { EASE } from '@/lib/motion';

import { LEG_MS, THROW } from './timeline';

/**
 * One of the groceries, for the whole of the first run.
 *
 * The banana on the shelf is the banana that lands in the basket, on the list,
 * on the receipt and in the jar: the same view, moved. Nothing is swapped for a
 * copy of itself at a scene change, which is why there is nothing to flash.
 *
 * It is told where to be and works out the flight. A place is either on the
 * stage or in the basket; one that is in the basket is measured from the logo on
 * its front, so it rides along when the basket moves without anybody saying so.
 */
export interface Spot {
  inBasket: boolean;
  x: number;
  y: number;
  size: number;
  turn: number;
  /** Standing in the wings, out of sight. */
  off: boolean;
  /** Which of the pile is in front. */
  z: number;
}

/** Drawn once at this size and scaled from it, so moving never lays out. */
const DRAWN = 76;
/** How high a throw goes, and how long it takes. Long enough to watch. */
const FLIGHT_MS = 520;

interface Resolved {
  x: number;
  y: number;
  size: number;
  turn: number;
}

function resolve(s: Spot, pose: Pose): Resolved {
  'worklet';
  return s.inBasket
    ? { x: pose.x + s.x * pose.s, y: pose.y + s.y * pose.s, size: s.size * pose.s, turn: s.turn }
    : { x: s.x, y: s.y, size: s.size, turn: s.turn };
}

function between(from: Spot, to: Spot, k: number, thrown: boolean, pose: Pose): Resolved {
  'worklet';
  const b = resolve(to, pose);
  if (k >= 1) return b;
  const a = resolve(from, pose);
  const mix = (m: number, n: number) => m + (n - m) * k;
  if (!thrown) {
    return { x: mix(a.x, b.x), y: mix(a.y, b.y), size: mix(a.size, b.size), turn: mix(a.turn, b.turn) };
  }
  // A quadratic Bézier with its control point above both ends: tossed, not moved.
  const far = Math.hypot(b.x - a.x, b.y - a.y);
  const cx = (a.x + b.x) / 2;
  const cy = Math.min(a.y, b.y) - Math.min(40 + far * 0.3, 150);
  const inv = 1 - k;
  const spin = Math.sin(k * Math.PI) * (b.x < a.x ? -26 : 26);
  return {
    x: inv * inv * a.x + 2 * inv * k * cx + k * k * b.x,
    y: inv * inv * a.y + 2 * inv * k * cy + k * k * b.y,
    size: mix(a.size, b.size) * (1 + Math.sin(k * Math.PI) * 0.12),
    turn: mix(a.turn, b.turn) + spin,
  };
}

export const Actor = memo(function Actor({
  good,
  name,
  spot,
  delay,
  pose,
  bump,
  hint,
}: {
  good: Good;
  name: string;
  spot: Spot;
  /** ms before it sets off, so a handful leaves one after another. */
  delay: number;
  pose: SharedValue<Pose>;
  /** Pushed down each time something lands in the basket. */
  bump: SharedValue<number>;
  /** 0..1, a little jump that says "tap me". Only one of them has it. */
  hint?: SharedValue<number>;
}) {
  const from = useSharedValue(spot);
  const to = useSharedValue(spot);
  const k = useSharedValue(1);
  const thrown = useSharedValue(false);

  const last = useRef(spot);
  const key = `${spot.inBasket}|${spot.x}|${spot.y}|${spot.size}|${spot.turn}|${spot.off}`;

  useEffect(() => {
    const prev = last.current;
    if (prev === spot) return;
    last.current = spot;

    // From one wing to the other: nobody is looking.
    if (prev.off && spot.off) {
      from.value = spot;
      to.value = spot;
      k.value = 1;
      return;
    }
    // Making room in the pile, or coming and going with the shelf it stands on,
    // which moves on the stage's own clock. Neither is a throw.
    const rides = prev.off || spot.off;
    const shuffles = prev.inBasket && spot.inBasket;

    runOnUI((next: Spot, wait: number, tossed: boolean, withSet: boolean, lands: boolean) => {
      'worklet';
      // At rest it keeps the place it was given, so one waiting its turn still
      // rides in the basket. In mid-air it sets off from wherever it has got to.
      if (k.value >= 1) from.value = to.value;
      else {
        const now = between(from.value, to.value, k.value, thrown.value, pose.value);
        from.value = { ...to.value, ...now, inBasket: false, off: false };
      }
      to.value = next;
      thrown.value = tossed;
      k.value = 0;
      k.value = withDelay(
        wait,
        withTiming(
          1,
          { duration: withSet ? LEG_MS : FLIGHT_MS, easing: withSet ? EASE.move : THROW },
          (done) => {
            if (done && lands) bump.value = bump.value + 1;
          },
        ),
      );
    })(spot, rides || shuffles ? 0 : delay, !rides && !shuffles, rides, !prev.inBasket && spot.inBasket);
    // `key` is the spot, by value: it is rebuilt on every render of the stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => () => cancelAnimation(k), [k]);

  const style = useAnimatedStyle(() => {
    const q = between(from.value, to.value, k.value, thrown.value, pose.value);
    return {
      transform: [
        { translateX: q.x - DRAWN / 2 },
        { translateY: q.y - DRAWN / 2 - (hint ? hint.value * 16 : 0) },
        { rotate: `${q.turn}deg` },
        { scale: q.size / DRAWN },
      ],
    };
  });

  return (
    <Animated.View style={[styles.actor, { zIndex: spot.z }, style]} pointerEvents="none">
      <ItemPicture
        slug={good.slug}
        size={DRAWN}
        fallback={<Text style={styles.glyph}>{emojiFor(name, good.category)}</Text>}
      />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  actor: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: DRAWN,
    height: DRAWN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: DRAWN * 0.7, lineHeight: DRAWN * 0.9 },
});
