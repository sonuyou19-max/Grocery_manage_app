import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { buzz, ringAt, unring } from '@/lib/kitchen-timer';

/**
 * What is on the stove: which step somebody is at, and the timers that run.
 *
 * Outside of React and written down at once, because people put the phone away,
 * answer a call or look something up while the soup simmers. The timers hold
 * the moment they end rather than a count, so nothing has to run for them to
 * be right. One entry per recipe: soup and rice are often cooked together.
 */
export interface Timer {
  step: number;
  /** Which of the step's times, when it has more than one. */
  n: number;
  seconds: number;
  endsAt: number;
  /** The notification that will ring for it. */
  note: string | null;
}

export interface Cooking {
  recipeId: string;
  /** For how many. Null when the recipe never said. */
  servings: number | null;
  step: number;
  touchedAt: number;
  timers: Timer[];
}

const KEY = 'korb.cooking.v1';
/** Nobody comes back to a dinner after this. */
const FORGET_MS = 6 * 60 * 60 * 1000;

let kitchen: Readonly<Record<string, Cooking>> = {};
const listeners = new Set<() => void>();

function change(next: Record<string, Cooking>): void {
  kitchen = next;
  for (const fn of listeners) fn();
  const text = JSON.stringify(next);
  (text === '{}' ? AsyncStorage.removeItem(KEY) : AsyncStorage.setItem(KEY, text)).catch(() => {});
  arm();
}

/** What is still worth coming back to. */
export function stillWarm(saved: unknown, now: number): Record<string, Cooking> {
  if (saved == null || typeof saved !== 'object') return {};
  return Object.fromEntries(
    Object.entries(saved as Record<string, Cooking>).filter(
      ([id, c]) =>
        c?.recipeId === id &&
        Array.isArray(c.timers) &&
        (now - c.touchedAt < FORGET_MS || c.timers.some((t) => t.endsAt > now)),
    ),
  );
}

void AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (!raw) return;
    kitchen = { ...stillWarm(JSON.parse(raw), Date.now()), ...kitchen };
    for (const fn of listeners) fn();
    arm();
  })
  .catch(() => {});

/* ------------------------------------------------------------- the buzzing */

let alarm: ReturnType<typeof setTimeout> | null = null;

/** Wait for the next one to end. The notification rings; this is for a phone in use. */
function arm(): void {
  if (alarm) clearTimeout(alarm);
  alarm = null;
  const now = Date.now();
  const next = Math.min(...Object.values(kitchen).flatMap((c) => c.timers.map((t) => t.endsAt).filter((at) => at > now)));
  if (!Number.isFinite(next)) return;
  alarm = setTimeout(() => {
    // Woken late, after the phone slept through it: the notification has rung.
    if (Date.now() - next < 5000) buzz();
    for (const fn of listeners) fn();
    arm();
  }, next - now + 20);
}

/* ------------------------------------------------------------ what happens */

const edit = (id: string, fn: (c: Cooking) => Cooking): void => {
  const c = kitchen[id];
  if (c) change({ ...kitchen, [id]: { ...fn(c), touchedAt: Date.now() } });
};

/** Begin, or go on where it was left. A step picked by hand wins. */
export function startCooking(recipeId: string, servings: number | null, step?: number): void {
  const was = kitchen[recipeId];
  change({
    ...kitchen,
    [recipeId]: {
      recipeId,
      servings,
      step: step ?? was?.step ?? 0,
      touchedAt: Date.now(),
      timers: was?.timers ?? [],
    },
  });
}

export const goToStep = (recipeId: string, step: number): void => edit(recipeId, (c) => ({ ...c, step }));

const isIt = (t: Timer, step: number, n: number) => t.step === step && t.n === n;

export function startTimer(
  recipeId: string,
  at: { step: number; n: number; seconds: number },
  says: { title: string; body: string },
): void {
  stopTimer(recipeId, at.step, at.n);
  const endsAt = Date.now() + at.seconds * 1000;
  edit(recipeId, (c) => ({ ...c, timers: [...c.timers, { ...at, endsAt, note: null }] }));
  void ringAt(endsAt, says.title, says.body).then((note) => {
    if (!note) return;
    // Stopped while the phone was asking for permission.
    if (!kitchen[recipeId]?.timers.some((t) => isIt(t, at.step, at.n) && t.endsAt === endsAt)) return unring(note);
    edit(recipeId, (c) => ({
      ...c,
      timers: c.timers.map((t) => (isIt(t, at.step, at.n) ? { ...t, note } : t)),
    }));
  });
}

/** Also for one that has rung: tapping it says "I heard you". */
export function stopTimer(recipeId: string, step: number, n: number): void {
  const timer = kitchen[recipeId]?.timers.find((t) => isIt(t, step, n));
  if (!timer) return;
  if (timer.endsAt > Date.now()) unring(timer.note);
  edit(recipeId, (c) => ({ ...c, timers: c.timers.filter((t) => t !== timer) }));
}

/** Dinner is ready, or the recipe has been deleted. */
export function endCooking(recipeId: string): void {
  if (!kitchen[recipeId]) return;
  for (const t of kitchen[recipeId].timers) if (t.endsAt > Date.now()) unring(t.note);
  const { [recipeId]: _done, ...rest } = kitchen;
  change(rest);
}

/** Signing out: nothing rings any more, and nothing is left to write back. */
export function forgetCooking(): void {
  for (const id of Object.keys(kitchen)) endCooking(id);
  change({});
}

/* ---------------------------------------------------------------- the hooks */

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export const useKitchen = (): Readonly<Record<string, Cooking>> => useSyncExternalStore(subscribe, () => kitchen, () => kitchen);

export const useCooking = (recipeId: string | null | undefined): Cooking | undefined => {
  const all = useKitchen();
  return recipeId ? all[recipeId] : undefined;
};

/** The time, moving once a second while something is counted down with it. */
export function useClock(ticking: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const every = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(every);
  }, [ticking]);
  return now;
}

/** "5:00", and "1:05:00" for the oven. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
