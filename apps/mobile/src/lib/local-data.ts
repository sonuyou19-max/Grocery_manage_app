import AsyncStorage from '@react-native-async-storage/async-storage';

import { forgetCategories } from '@/lib/categorize';
import { forgetAllHomeLists } from '@/lib/item-home-list';
import { forgetLexicon } from '@/lib/item-lexicon';
import { forgetItemDetails } from '@/lib/item-memory';
import { clearOutbox } from '@/lib/outbox';
import { forgetAiConsent } from '@/lib/ai-consent';
import { forgetRecipeJobs } from '@/lib/recipe-jobs';
import { forgetStorePrefs } from '@/lib/store-prefs';
import { forgetSwaps } from '@/lib/swaps';
import { forgetCooking } from '@/store/cooking';

/**
 * Clearing the account's data off the device.
 *
 * Signing out means this phone no longer holds your account's shopping. That is
 * a stronger statement than it sounds, and it is a deliberate choice between
 * three options that were all on the table:
 *
 *  1. **Leave the pre-signup local copy.** What the app did before. Sign out and
 *     you are looking at a snapshot from whenever you created your account —
 *     stale, silently wrong, and indistinguishable from live data.
 *
 *  2. **Copy the cloud down first, so nothing appears to vanish.** Tempting, and
 *     wrong twice. It puts other people's shopping on your phone — sign out of a
 *     shared household and their lists stay behind, which matters most in the
 *     case sign-out usually means, "someone else is about to use this device".
 *     And it creates a divergence nothing can resolve: edit locally while signed
 *     out, sign back in, and those edits are silently lost, because the
 *     migration has already run and will not run again. Making that safe needs
 *     real two-way sync with conflict resolution.
 *
 *  3. **Clear it.** Nothing stale, nothing leaked, nothing to diverge. The data
 *     is safe in the cloud and comes back on sign-in.
 *
 * ---------------------------------------------------------------------------
 * What is NOT cleared, and why
 * ---------------------------------------------------------------------------
 *
 * All of the above rests on "the data is safe in the cloud", and there it is
 * not always true. Somebody signed in without a household has lists that exist
 * on this phone and nowhere else, and so has somebody who made lists as a guest
 * and then joined a household that already had its own. Clearing those is not
 * tidying up, it is deleting the only copy, and the dialog said they would
 * stay. So a list goes when the cloud has it, and stays when it does not.
 *
 * Names somebody typed go with the lists: remembered units, corrected
 * categories, their own shops, alternatives they looked up. They used to stay,
 * as "how the app should behave", but the file is a list of what a household
 * buys. Locale, onboarding flags and the public word list say nothing about
 * anybody.
 *
 * Loyalty cards stay too, out of sight until the same account signs in again:
 * they are on this phone only (lib/loyalty-cards.ts).
 */

/** The phone's own lists and purchases. Whether they go: see `onlyHere`. */
const LISTS_KEY = 'korb.lists.v2';
const PURCHASES_KEY = 'korb.purchaseLog.v1';
/** Ids of the lists that were carried into a household. */
const LISTS_UPLOADED_KEY = 'korb.lists.uploaded.v1';
/** The same three for recipes: see lib/recipe-carry. */
const RECIPES_KEY = 'korb.recipes.v1';
const RECIPES_UPLOADED_KEY = 'korb.recipes.uploaded.v1';
const RECIPE_CACHE_PREFIX = 'korb.recipes.cloud.';
const PURCHASES_MIGRATED_KEY = 'korb.purchaseLog.migrated.v1';
const ACTIVE_HOUSEHOLD_KEY = 'korb.activeHousehold.v1';
const ROSTER_KEY = 'korb.roster.v1';

/**
 * Household-scoped, and meaningless — or worse, misleading — the moment the
 * account they belong to is gone.
 */
const LOCAL_DATA_KEYS = [
  // Which household was selected. Left behind, it points at a household the
  // next person to sign in on this device has no business being switched into.
  ACTIVE_HOUSEHOLD_KEY,
  // The households themselves, with the names of everyone in them.
  ROSTER_KEY,
  // Which households they asked to join.
  'korb.askedHouseholds.v1',
  // A cached paragraph of prose ABOUT the household's shopping week.
  // Both versions: sign-out must not leave the previous account's recap behind,
  // and a device that has not yet been through a v2 write still holds the v1
  // key. Listing only the current one would strip the wipe of everything it was
  // for on exactly the devices most likely to have it.
  'korb.weeklyRecap.v1',
  'korb.weeklyRecap.v2',
  // Which recipe is on the stove, at which step.
  'korb.cooking.v1',
  // Which recipes are being read, with the link or the text that was pasted.
  'korb.recipes.waiting.v1',
];

/**
 * The "already carried into the cloud" flags.
 *
 * These have to be reset, not just left. Someone who signs out and then uses
 * the app as a guest for a month builds a fresh local list and log; if the
 * flags still said "migrated", signing up again would strand that month
 * permanently — the migrations check the flag before they check anything else.
 */
const MIGRATION_FLAG_KEYS = [
  'korb.lists.migrated.v1',
  LISTS_UPLOADED_KEY,
  'korb.recipes.migrated.v1',
  RECIPES_UPLOADED_KEY,
  PURCHASES_MIGRATED_KEY,
];

/**
 * Cached copies of cloud data, keyed by household id.
 *
 * The ids are not knowable in advance, so these are matched by prefix. They are
 * the most important thing in this file: they hold the actual contents of every
 * household the account belonged to, including ones shared with other people.
 */
const CLOUD_CACHE_PREFIXES = [
  'korb.lists.cloud.',
  RECIPE_CACHE_PREFIX,
  'korb.pantryIntel.cloud.',
  'korb.purchaseLog.cloud.',
];

const LIST_CACHE_PREFIX = 'korb.lists.cloud.';

const readJson = async <T>(key: string, fallback: T): Promise<T> => {
  try {
    return (JSON.parse((await AsyncStorage.getItem(key)) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Does this account keep its lists in a household, or only on this phone? */
export async function hasHousehold(): Promise<boolean> {
  if (await AsyncStorage.getItem(ACTIVE_HOUSEHOLD_KEY)) return true;
  const roster = await readJson<{ households?: unknown[] }>(ROSTER_KEY, {});
  return (roster.households?.length ?? 0) > 0;
}

/**
 * The lists, or the recipes, that would be gone for good.
 *
 * Known to be in the cloud: the ones recorded when they were uploaded, and the
 * ones the saved copy of a household contains. An uploaded list keeps its id,
 * which is what makes the second half work on phones that uploaded theirs
 * before the first was recorded.
 */
async function onlyHere(key: string, uploadedKey: string, caches: readonly string[]): Promise<{ id: string }[]> {
  const inCloud = new Set(await readJson<string[]>(uploadedKey, []));
  for (const cache of caches) {
    for (const l of await readJson<{ id: string }[]>(cache, [])) inCloud.add(l.id);
  }
  const mine = await readJson<{ id: string }[]>(key, []);
  return mine.filter((l) => !inCloud.has(l.id));
}

/**
 * Remove the signed-out account's shopping from this device.
 *
 * `everything` is for a deleted account, where nothing may stay, wherever else
 * it does or does not exist.
 *
 * Best-effort and never throws: sign-out must complete even if storage is
 * misbehaving, because a user who cannot sign out is worse off than one whose
 * cache lingered. The session is dropped either way, so nothing is reachable
 * through the app in the meantime.
 */
export async function clearAccountDataFromDevice({ everything = false } = {}): Promise<void> {
  try {
    const all = await AsyncStorage.getAllKeys();
    const synced = await hasHousehold();
    const cloudCaches = all.filter((k) => CLOUD_CACHE_PREFIXES.some((p) => k.startsWith(p)));

    // Without a household the phone is where everything lives, so all of it is
    // the only copy: lists, purchases, and what was learned from typing them.
    if (synced && !everything) {
      for (const [key, uploaded, prefix] of [
        [LISTS_KEY, LISTS_UPLOADED_KEY, LIST_CACHE_PREFIX],
        [RECIPES_KEY, RECIPES_UPLOADED_KEY, RECIPE_CACHE_PREFIX],
      ]) {
        const keep = await onlyHere(key, uploaded, cloudCaches.filter((k) => k.startsWith(prefix)));
        if (keep.length > 0) await AsyncStorage.setItem(key, JSON.stringify(keep));
        else await AsyncStorage.removeItem(key);
      }
      if ((await AsyncStorage.getItem(PURCHASES_MIGRATED_KEY)) === '1') {
        await AsyncStorage.removeItem(PURCHASES_KEY);
      }
    } else if (everything) {
      await AsyncStorage.multiRemove([LISTS_KEY, RECIPES_KEY, PURCHASES_KEY]);
    }

    await AsyncStorage.multiRemove([
      ...LOCAL_DATA_KEYS,
      ...MIGRATION_FLAG_KEYS,
      ...cloudCaches,
    ]);
    // Unsent changes name what somebody bought. Held in memory too, like the
    // ones after it, so each module clears itself: with only the file gone, the
    // next write would put everything back.
    await clearOutbox();
    forgetAllHomeLists();
    // And its timers: nothing should ring for a kitchen that is no longer here.
    forgetCooking();
    forgetRecipeJobs();
    // Whoever uses this phone next answers for themselves.
    forgetAiConsent();
    if (synced || everything) {
      // The household's member list has the name too, and brings it back.
      await AsyncStorage.multiRemove(all.filter((k) => k.startsWith('korb.profileName.')));
      forgetCategories();
      forgetItemDetails();
      forgetSwaps();
      forgetStorePrefs();
      await forgetLexicon();
    }
  } catch {
    // See above.
  }
}
