import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { canonicalStore, chainsFor, getSupermarket, type Supermarket } from '@/lib/supermarkets';

/**
 * Persistent store preferences:
 * - custom stores the user typed (e.g. "Indian Store") become first-class
 *   picker options next time;
 * - every selection is timestamped so the picker orders stores from most
 *   recently used to least, with never-used chains after in catalog order.
 * Persisted in AsyncStorage, kept in memory for sync access, and exposed via
 * useSyncExternalStore so open sheets re-render on change.
 */

const PREFS_KEY = 'korb.storePrefs.v1';

export interface StorePrefs {
  custom: string[];
  lastUsed: Record<string, number>;
}

let prefs: StorePrefs = { custom: [], lastUsed: {} };
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

const persist = () => {
  AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs)).catch(() => {
    // best-effort persistence
  });
};

/** The shops typed before their chain was in the catalogue, filed under it. */
export function settled(saved: StorePrefs): StorePrefs {
  const lastUsed: Record<string, number> = {};
  for (const [store, at] of Object.entries(saved.lastUsed)) {
    const id = canonicalStore(store);
    lastUsed[id] = Math.max(lastUsed[id] ?? 0, at);
  }
  return { custom: saved.custom.filter((name) => !getSupermarket(canonicalStore(name))), lastUsed };
}

export async function hydrateStorePrefs(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StorePrefs>;
      prefs = settled({
        custom: Array.isArray(parsed.custom) ? parsed.custom : [],
        lastUsed: parsed.lastUsed && typeof parsed.lastUsed === 'object' ? parsed.lastUsed : {},
      });
      emit();
    }
  } catch {
    // ignore corrupt prefs
  }
}

/** Sign-out. Typed shop names, and which shops were used when. */
export function forgetStorePrefs(): void {
  prefs = { custom: [], lastUsed: {} };
  AsyncStorage.removeItem(PREFS_KEY).catch(() => {});
  emit();
}

/** Record a selection: remembers custom stores and bumps recency. */
export function recordStoreUse(store: string): void {
  const clean = canonicalStore(store.trim());
  if (!clean) return;

  const next: StorePrefs = {
    custom: [...prefs.custom],
    lastUsed: { ...prefs.lastUsed, [clean]: Date.now() },
  };
  if (
    !getSupermarket(clean) &&
    !next.custom.some((c) => c.toLowerCase() === clean.toLowerCase())
  ) {
    next.custom.push(clean);
  }
  prefs = next;
  persist();
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStorePrefs(): StorePrefs {
  return useSyncExternalStore(subscribe, () => prefs);
}

export type StoreOptionEntry =
  | { kind: 'chain'; id: string; chain: Supermarket }
  | { kind: 'custom'; id: string };

/**
 * What a picker offers: everything ever used, newest first, then the country's
 * own chains, most likely first. A custom store always has a timestamp, so it
 * slots in by recency. `picked` is the one already chosen, which has to be there
 * to be seen as chosen, wherever it is from.
 */
export function orderedStoreOptions(
  current: StorePrefs,
  region: string | null | undefined,
  picked?: string | null,
): StoreOptionEntry[] {
  const local = chainsFor(region).map((s) => s.id);
  const ids = new Set([...(picked ? [picked] : []), ...current.custom, ...Object.keys(current.lastUsed), ...local]);
  const rank = new Map(local.map((id, i) => [id, i]));
  return [...ids]
    .sort((a, b) => {
      const usedA = current.lastUsed[a] ?? 0;
      const usedB = current.lastUsed[b] ?? 0;
      if (usedA !== usedB) return usedB - usedA;
      return (rank.get(a) ?? -1) - (rank.get(b) ?? -1);
    })
    .map((id) => {
      const chain = getSupermarket(id);
      return chain ? { kind: 'chain' as const, id, chain } : { kind: 'custom' as const, id };
    });
}
