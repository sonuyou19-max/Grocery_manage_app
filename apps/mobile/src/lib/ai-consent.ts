import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * Whether this person lets Korb use an AI.
 *
 * Everything the AI features send goes to another company, so it needs a yes
 * first: the App Store asks for one by name (guideline 5.1.2), and it is what
 * anybody would expect of an app that says it is private. Asked when a feature
 * first needs it, where it is plain what it is for, and changed in Settings.
 *
 * `aiFunctionHeaders` in lib/supabase refuses without it. Every request to an
 * AI passes there, so a feature that forgets to ask sends nothing.
 *
 * Belongs to the person and not to the phone: signing out forgets it.
 */
export type AiAnswer = 'yes' | 'no' | null;

const KEY = 'korb.aiConsent.v1';

let answer: AiAnswer = null;
const watchers = new Set<() => void>();

function set(next: AiAnswer): void {
  if (next === answer) return;
  answer = next;
  watchers.forEach((fn) => fn());
}

export async function hydrateAiConsent(): Promise<void> {
  const saved = await AsyncStorage.getItem(KEY).catch(() => null);
  if (saved === 'yes' || saved === 'no') set(saved);
}

const onYes = new Set<() => void>();
/** A yes just given, not one remembered from before. */
export function onAiYes(fn: () => void): () => void {
  onYes.add(fn);
  return () => void onYes.delete(fn);
}

export function answerAi(yes: boolean): void {
  const news = yes && answer !== 'yes';
  set(yes ? 'yes' : 'no');
  if (news) onYes.forEach((fn) => fn());
  AsyncStorage.setItem(KEY, yes ? 'yes' : 'no').catch(() => {});
}

export function forgetAiConsent(): void {
  set(null);
  AsyncStorage.removeItem(KEY).catch(() => {});
}

export const mayUseAi = (): boolean => answer === 'yes';

export function useAiConsent(): AiAnswer {
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    () => answer,
  );
}
