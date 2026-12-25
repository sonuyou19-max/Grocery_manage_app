import { useSyncExternalStore } from 'react';

import type { Range } from '@/components/range-picker';

/**
 * The window the climate mix is read over: one value for the card on Insights
 * and the page behind it.
 *
 * Both print the same score and the same count under the same title, and each
 * has a picker. With a range of their own they disagreed as soon as either was
 * used: twelve months and 181 purchases on the card, thirty days and 35 on the
 * page it opened. Handing the range over in the link would mend the way in and
 * leave the way back, which is a swipe as often as a button.
 *
 * Kept while Insights is there and no longer, like the ranges of the other
 * cards: `startOver` runs when it goes, so another household or another person
 * begins at the default.
 */
const DEFAULT: Range = 'month';

let range: Range = DEFAULT;
const watchers = new Set<() => void>();

function choose(next: Range): void {
  if (next === range) return;
  range = next;
  watchers.forEach((fn) => fn());
}

export const startOver = (): void => choose(DEFAULT);

export function useClimateRange(): [Range, (next: Range) => void] {
  const now = useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    () => range,
  );
  return [now, choose];
}
