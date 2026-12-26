import AsyncStorage from '@react-native-async-storage/async-storage';

import { reportWriteFailure } from '@/lib/monitoring';
import { toRow, type Recipe } from '@/lib/recipe-book';
import { supabase } from '@/lib/supabase';

/** Recipes kept on this phone only: signed out, or signed in without a household. */
export const LOCAL_RECIPES_KEY = 'korb.recipes.v1';
/** Marks them as carried over. Device-wide, like the lists' flag. */
const MIGRATED_KEY = 'korb.recipes.migrated.v1';
/** Which of them the cloud has. Sign-out keeps the others: see lib/local-data. */
const UPLOADED_KEY = 'korb.recipes.uploaded.v1';

/**
 * Take the phone's recipes along into the household it just got.
 *
 * The same rule as for lists (store/groceries): once, and only into a household
 * that holds nothing of anybody else's. It has to be done before the lists go,
 * or a list would arrive ahead of the recipe it was made from and forget it.
 */
async function carry(householdId: string): Promise<void> {
  try {
    const [done, raw, rawLists] = await Promise.all([
      AsyncStorage.getItem(MIGRATED_KEY),
      AsyncStorage.getItem(LOCAL_RECIPES_KEY),
      AsyncStorage.getItem('korb.lists.v2'),
    ]);
    if (done === '1') return;
    const mine = (raw ? JSON.parse(raw) : []) as Recipe[];
    if (!Array.isArray(mine) || mine.length === 0) {
      await AsyncStorage.setItem(MIGRATED_KEY, '1');
      return;
    }

    const [recipes, lists] = await Promise.all([
      supabase.from('recipes').select('id').eq('household_id', householdId),
      supabase.from('shopping_lists').select('id').eq('household_id', householdId),
    ]);
    if (recipes.error || lists.error) return;
    const ours = new Set([...mine, ...((rawLists ? JSON.parse(rawLists) : []) as { id: string }[])].map((r) => r.id));
    if ([...(recipes.data ?? []), ...(lists.data ?? [])].some((r) => !ours.has(r.id as string))) {
      await AsyncStorage.setItem(MIGRATED_KEY, '1');
      return;
    }

    const { error } = await supabase
      .from('recipes')
      .upsert(mine.map((r) => toRow(r, householdId)), { onConflict: 'id', ignoreDuplicates: true });
    reportWriteFailure('recipes.migrate', error);
    if (error) return;
    await AsyncStorage.setItem(UPLOADED_KEY, JSON.stringify(mine.map((r) => r.id)));
    await AsyncStorage.setItem(MIGRATED_KEY, '1');
  } catch {
    // Offline, or a damaged copy. The flag stays unset; the next start tries again.
  }
}

let running: Promise<void> | null = null;

/** Both stores ask for it; it runs once. */
export function carryRecipes(householdId: string): Promise<void> {
  running ??= carry(householdId).finally(() => {
    running = null;
  });
  return running;
}
