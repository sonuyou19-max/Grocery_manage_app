import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Whether the introduction (components/first-run) has been seen. Set on reaching
 * its last question, answered or not, and never shown again after that. Bump the
 * version suffix if everyone should ever see a new one.
 */
const KEY = 'korb.onboarded.v1';

/**
 * Cached answer, so the launch cover can decide without asking storage again.
 * components/boot-gate waits for this before it shows anything at all; `null`
 * means we haven't found out yet.
 */
let seenCache: boolean | null = null;

export async function hydrateOnboarding(): Promise<void> {
  try {
    seenCache = (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    // Fail closed — if storage is unreadable, don't nag with the tour.
    seenCache = true;
  }
}

/**
 * Whether the introduction has been seen, answered at once. `null` while the
 * hydration above is in flight; callers should do nothing until it resolves
 * rather than guessing, since guessing wrong shows it twice.
 */
export function onboardingSeen(): boolean | null {
  return seenCache;
}

export async function markOnboardingSeen(): Promise<void> {
  // Update the cache FIRST, and synchronously.
  //
  // Without this the tour showed twice: storage was written, but `seenCache`
  // stayed false for the rest of the session, so the very next component that
  // asked `onboardingSeen()` was told the tour was still owed. The await below
  // is far too late — the dashboard re-reads the answer within the same frame
  // the tour dismisses.
  seenCache = true;
  try {
    await AsyncStorage.setItem(KEY, '1');
  } catch {
    // best-effort: the in-memory answer is right for this session either way,
    // and a failed write only means the tour returns on the next cold start.
  }
}
