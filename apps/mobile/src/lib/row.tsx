import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

/**
 * What keeps a long list quick: redrawing one row when one row changes, and
 * not building all of them before showing any.
 *
 * ---------------------------------------------------------------------------
 *
 * Ticking an item on a list of thirty used to redraw all thirty: the list is a
 * new object, so every row got a new handler, and a new handler is a changed
 * prop. `memo` on its own does nothing about that — it needs handlers that keep
 * their identity and a comparison that looks inside the item.
 */

/** A handler that is always the same function and always runs the latest code. */
export function useEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}

const same = (a: object, b: object): boolean => {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};

/**
 * For `memo` on a row whose data arrives as `item`.
 *
 * The item is compared field by field, because a refresh from the server builds
 * every row again: same contents, all new objects.
 */
export function sameRow<P extends { item: object }>(prev: P, next: P): boolean {
  const { item: a, ...restA } = prev;
  const { item: b, ...restB } = next;
  return (a === b || same(a, b)) && same(restA, restB);
}

/** About a screenful, and then this many more each time. */
const FIRST = 9;
const MORE = 12;

/**
 * How many of `total` rows to build so far.
 *
 * A row here is a swipe gesture, four animated styles, a picture and a couple
 * of buttons, and opening a list of thirty built every one before the screen
 * appeared at all. This gives you the ones you can see, and then the rest as
 * work React puts down the moment you touch something. By the time a thumb has
 * scrolled past the ninth, the others are there.
 */
export function useGrowing(total: number): number {
  const [shown, setShown] = useState(FIRST);
  useEffect(() => {
    if (shown >= total) return;
    const frame = requestAnimationFrame(() => startTransition(() => setShown((n) => n + MORE)));
    return () => cancelAnimationFrame(frame);
  }, [shown, total]);
  return shown;
}

/** The first `room` items of a list that comes in groups. */
export function cutGroups<T, G extends { items: T[] }>(groups: G[], room: number): G[] {
  const out: G[] = [];
  for (const g of groups) {
    if (room <= 0) break;
    out.push(room >= g.items.length ? g : { ...g, items: g.items.slice(0, room) });
    room -= g.items.length;
  }
  return out;
}

/** The same for a plain column. Give it a `key` to start a new one from the top. */
export function Growing<T>({
  items,
  children,
}: {
  items: readonly T[];
  children: (item: T, index: number) => ReactNode;
}) {
  const shown = useGrowing(items.length);
  return <>{items.slice(0, shown).map(children)}</>;
}
