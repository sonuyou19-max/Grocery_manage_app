import { Easing, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import type { SceneKey } from '@/lib/first-run';

/**
 * One clock for the whole stage.
 *
 * The basket, the headline, the shelves sliding out and the list sliding in all
 * read the same number, so they cannot drift apart: "in sync" is not something
 * each part has to get right, there is simply nothing else for it to follow.
 */

/** The scenes by number, for the UI thread. The first six are the walk. */
export const ORDER: readonly SceneKey[] = [
  'place', 'fill', 'share', 'receipt', 'pantry', 'account', 'sign', 'home', 'intro',
];
export const at = (scene: SceneKey): number => ORDER.indexOf(scene);

/**
 * From one scene to the next. A little longer than DURATION.travel, because it
 * is not one thing crossing the screen but a whole set changing around you.
 */
export const LEG_MS = 560;
/** The opening: the splash screen turning out to be a basket. */
export const INTRO_MS = 1100;

/** Leaves promptly and lands softly: the curve everything is thrown on. */
export const THROW = Easing.bezier(0.35, 0, 0.25, 1);

export interface Leg {
  from: number;
  to: number;
  /** 1 walking on, -1 walking back. */
  dir: number;
}

export interface Timeline {
  leg: SharedValue<Leg>;
  /** 0 at `from`, 1 at `to`. */
  p: SharedValue<number>;
}

/**
 * Something that belongs to one scene: it comes in from the side you are walking
 * towards and leaves by the other. `travel` is how far; a set crosses the whole
 * screen, words only drift.
 */
export function useLayer({ leg, p }: Timeline, scene: number, travel: number, fades = true) {
  return useAnimatedStyle(() => {
    const { from, to, dir } = leg.value;
    const k = p.value;
    if (to === scene) {
      if (from === to) return { opacity: 1, transform: [{ translateX: 0 }] };
      return {
        opacity: fades ? interpolate(k, [0.35, 1], [0, 1], 'clamp') : 1,
        transform: [{ translateX: dir * (1 - k) * travel }],
      };
    }
    if (from === scene) {
      return {
        opacity: fades ? interpolate(k, [0, 0.4], [1, 0], 'clamp') : k < 1 ? 1 : 0,
        transform: [{ translateX: -dir * k * travel }],
      };
    }
    return { opacity: 0, transform: [{ translateX: travel }] };
  });
}
