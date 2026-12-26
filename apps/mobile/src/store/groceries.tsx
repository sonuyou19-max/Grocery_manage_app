import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import type { ItemCategory, ParsedItem } from '@korb/shared';

import { canonicalStore } from '@/lib/supermarkets';
import { onAiYes } from '@/lib/ai-consent';
import { categorizeSync, isKnown, learnCategory, resolveCategoryAsync } from '@/lib/categorize';
import { unitFor } from '@/lib/item-unit';
import { forgetHomeList, rememberItemList } from '@/lib/item-home-list';
import { findDuplicate, findEquivalent } from '@/lib/item-dup';
import { recallItemDetails } from '@/lib/item-memory';
import { reportWriteFailure } from '@/lib/monitoring';
import {
  kickOutbox,
  onOutbox,
  outboxReady,
  outboxSnapshot,
  queueWrite,
  waitingSince,
} from '@/lib/outbox';
import {
  applyWrites,
  retryDelayMs,
  type OutboxRow,
  type PendingWrite,
} from '@/lib/outbox-core';
import { carryRecipes } from '@/lib/recipe-carry';
import { supabase } from '@/lib/supabase';
import { useAppActive } from '@/lib/use-app-active';
import { uuidv4 } from '@/lib/uuid';
import { liveLists, settledIds } from '@/lib/list-sweep';
import { useLocalDay } from '@/lib/use-local-day';
import { useAuth } from '@/store/auth';
import { useHousehold } from '@/store/household';

/**
 * Grocery lists store with two interchangeable backends behind one identical
 * API (useGroceries / useList / useItem):
 *
 *  - Logged out (or signed in without a household): LOCAL — AsyncStorage,
 *    exactly as before. Works fully offline.
 *  - Signed in with a household: CLOUD — Supabase, scoped to the household,
 *    with optimistic UI, realtime "something changed → refetch", and a local
 *    cache for instant startup.
 *
 * Client-generated UUIDs mean an optimistic insert already carries the id the
 * server row will have, so no id reconciliation is needed. Pantry lives in its
 * own always-local provider (see store/pantry).
 */

export interface Item {
  id: string;
  name: string;
  category: ItemCategory;
  /** The size of ONE pack — the number on the label. */
  quantity: number | null;
  unit: string | null;
  /**
   * How many packs. Always at least 1: "how many did you buy" has no unknown
   * state, and a nullable count would need the same `?? 1` at every read site.
   * See migration 0036 — the total amount bought is quantity × packs.
   */
  packs: number;
  /**
   * The TOTAL paid across every pack, or null when the user chose not to log a
   * price (pricing is always optional). The sheet asks for the per-pack price
   * and multiplies, because the shelf label is per pack and doing that sum in
   * your head at the shelf is what this is meant to remove.
   */
  priceCents: number | null;
  /** Supermarket id (see lib/supermarkets) or a custom store name; optional. */
  store: string | null;
  checked: boolean;
  /**
   * When it was ticked, or null when it is not. Drives the sweep that lets a
   * finished shop leave the list — see lib/list-sweep.ts, which owns the rule.
   * Always written in the same breath as `checked`; the two disagreeing is the
   * one state that must never exist.
   */
  checkedAt: number | null;
  /**
   * The member who said "I'm getting this" — a hint to stop two people buying
   * the same thing, not a lock. Null on local lists, which have no one to
   * coordinate with.
   */
  claimedBy: string | null;
  /**
   * "This one is organic, or from a local producer" — the shopper's own claim,
   * never inferred. Korb has no way to know whether the milk you picked up was
   * organic, so it does not pretend to: the flag is off until somebody says
   * otherwise, and it feeds the eco score's own separate line rather than
   * moving the item's impact band (see lib/eco.ts).
   */
  bio: boolean;
  claimedAt: number | null;
}

/**
 * The fields `updateItem` may change — note that `name` is NOT one of them, and
 * that omission is the fix rather than an oversight.
 *
 * Renaming is the one edit that can collide with migration 0018's unique index,
 * so it cannot be a field on a bag of optional properties that any caller may
 * set and no caller is obliged to think about. The item sheet did exactly that:
 * `patch({ name })` on every keystroke, no duplicate check anywhere on the path,
 * and renaming a typo onto an existing item produced a 409 and a silent revert.
 *
 * Leaving `name` out means the compiler refuses that write. The only way to
 * change a name is `renameItem`, which cannot skip the check because the check
 * is inside it.
 */
export type ItemPatch = Partial<
  Pick<Item, 'category' | 'quantity' | 'unit' | 'packs' | 'priceCents' | 'store' | 'bio'>
>;

/**
 * What `renameItem` did.
 *
 * `conflict` is the row already holding the name — returned rather than merely
 * reported, because the message the user needs depends on whether that row is
 * ticked ("already in your cart") or not ("already on the list"), and the caller
 * should not have to re-run the search to find that out.
 */
export type RenameResult = { ok: true } | { ok: false; conflict: Item };

/**
 * What the store's own patch helpers accept — `ItemPatch` plus the name.
 *
 * Not exported, and that is the whole mechanism: the field exists exactly one
 * layer below the context, so `renameItem` can set it after checking and
 * nothing outside this file can set it at all.
 */
type InternalPatch = ItemPatch & { name?: string };

export interface List {
  id: string;
  name: string;
  store: string | null;
  items: Item[];
  /** The recipe it was made from, and for how many. Absent on lists kept from before. */
  recipeId?: string | null;
  recipeServings?: number | null;
}

/** What a new list was made from. */
export interface FromRecipe {
  recipeId: string;
  servings: number | null;
}

/**
 * What `addOrReviveItem` did:
 * - `added`   — it wasn't on the list, so a fresh row was created.
 * - `revived` — it was there but ticked off from a previous shop; un-ticked
 *               back to "to buy" rather than adding a confusing duplicate.
 * - `already` — it was already on the list unticked; nothing to do.
 */
export type AddOutcome = 'added' | 'revived' | 'already';

interface GroceriesContext {
  lists: List[];
  /** `id` only for a list whose id was chosen beforehand. See idForKorbGreen. */
  addList: (name: string, id?: string, from?: FromRecipe) => string;
  /** Rename in place. A blank or unchanged name is a no-op, so the caller
   *  can hand the prompt's raw value straight over. */
  renameList: (listId: string, name: string) => void;
  deleteList: (listId: string) => void;
  reorderLists: (orderedIds: string[]) => void;
  addItem: (listId: string, name: string) => string;
  /** Add an already-structured item (from AI quick-add) without re-categorizing. */
  addParsedItem: (listId: string, item: ParsedItem) => void;
  /**
   * Put an item on a list, accounting for one already being there.
   *
   * Checking an item off never removes it, so a bought item lingers as a ticked
   * row — and that ticked row is exactly what a plain "is it already here?"
   * guard used to match, silently skipping the add and leaving the user staring
   * at last week's ticked item. This branches on the row's state instead.
   */
  addOrReviveItem: (listId: string, item: ParsedItem) => AddOutcome;
  /**
   * Put something on the list that was ALREADY bought — a receipt line the
   * shopper never wrote down.
   *
   * Deliberately not addOrReviveItem with a flag. That one exists to get an
   * item into "to buy", so it inserts unticked and it REVIVES a ticked row back
   * to unticked; both are the opposite of what a receipt import means. Handing
   * it a boolean would give one function two purposes that disagree about its
   * central case.
   *
   * It always inserts, and never looks for an equivalent row to merge into.
   * Matching is the review screen's job and it has already been done there,
   * with a picker and the shopper watching; second-guessing that decision here
   * would silently overwrite one of two genuinely different milks with the
   * other. The database agrees this is safe — 0018's unique index covers OPEN
   * rows, so a ticked insert can never collide.
   */
  addBoughtItem: (
    listId: string,
    item: { name: string; category: ItemCategory },
    detail: ItemPatch,
  ) => void;
  toggleItem: (listId: string, itemId: string) => void;
  updateItem: (listId: string, itemId: string, patch: ItemPatch) => void;
  /**
   * Rename an item, or refuse because the new name is already on the list.
   *
   * The refusal is the point. A second open row with the same normalised name
   * is rejected by the database (0018), and because the write is optimistic the
   * user's only evidence used to be the rename undoing itself a second later.
   * Checked here, against the same swept list the screen is showing, so the
   * answer is the one the user can see — and so the alert can name the item
   * they collided with.
   */
  renameItem: (listId: string, itemId: string, name: string) => RenameResult;
  deleteItem: (listId: string, itemId: string) => void;
  /**
   * Put back what `deleteItem` took, exactly as it was. False when the same
   * thing has been added again in the meantime: then there is nothing to undo.
   */
  restoreItem: (listId: string, item: Item) => boolean;
  /**
   * Take an item to another list with everything known about it.
   *
   * 'there' means that list already has it to buy, and nothing was moved: two
   * rows of milk is not what anybody meant, and picking one of them would lose
   * an amount or a price somebody typed.
   */
  moveItem: (fromListId: string, itemId: string, toListId: string) => 'moved' | 'there' | 'gone';
  /**
   * Claim an item ("I'm getting this") or release it. A no-op on local lists.
   * Any member can release any claim — see migration 0015 for why.
   */
  setClaim: (listId: string, itemId: string, claimed: boolean) => void;
  /**
   * Other members with the app open right now, from realtime presence. Empty
   * when solo, offline, or on local lists — callers must degrade to showing
   * nothing rather than a "nobody here" state.
   */
  shoppersOnline: string[];
  /**
   * Whether the on-device read that seeds `lists` has finished.
   *
   * LOCAL only — it says the cache has been read, never that the server has
   * answered. components/boot-gate waits on it, and that distinction is the
   * point: a flag that settles over the network can fail to settle at all.
   */
  hydrated: boolean;
  /**
   * Whether an empty `lists` can be believed. False for a signed-in person on a
   * phone with no saved copy whose lists have not arrived yet: they may well
   * have some, and "No lists yet" would tell them theirs are gone.
   */
  known: boolean;
  /** The last read got no answer. Another one is already on its way. */
  unreachable: boolean;
}

/**
 * Whether a list already has this to buy.
 *
 * Only unticked rows: those are what the database keeps unique per name, and a
 * ticked one is this week's milk, already in the basket.
 */
const spokenFor = (items: readonly Item[], item: Item): boolean =>
  items.some((it) => it.id === item.id) ||
  (!item.checked && findEquivalent(items.filter((it) => !it.checked), item.name) != null);

const without = (lists: List[], ids: readonly string[]): List[] =>
  lists.map((l) =>
    l.items.some((it) => ids.includes(it.id))
      ? { ...l, items: l.items.filter((it) => !ids.includes(it.id)) }
      : l,
  );

const withItem = (lists: List[], listId: string, item: Item): List[] =>
  lists.map((l) => (l.id === listId ? { ...l, items: [...l.items, item] } : l));

/** What moving an item means, decided once for both backends. */
function planMove(
  lists: readonly List[],
  fromListId: string,
  itemId: string,
  toListId: string,
): { kind: 'gone' | 'there' } | { kind: 'move'; item: Item; leaving: string[] } {
  const item = lists.find((l) => l.id === fromListId)?.items.find((it) => it.id === itemId);
  if (!item) return { kind: 'gone' };
  // A list made a moment ago is not in `lists` yet, and has nothing on it.
  const there = lists.find((l) => l.id === toListId)?.items ?? [];
  if (fromListId === toListId || spokenFor(there, item)) return { kind: 'there' };
  return {
    kind: 'move',
    // "I'll get this" was about the other list.
    item: { ...item, claimedBy: null, claimedAt: null },
    leaving: [item.id],
  };
}

/** Exported for store/hold-still and nothing else. Read it through the hook. */
export const GroceriesCtx = createContext<GroceriesContext | null>(null);

/**
 * Stable empty array for the no-presence case. A fresh `[]` each render would
 * change identity every time and defeat memoization in every consumer.
 */
const EMPTY_SHOPPERS: string[] = [];

/**
 * The unit an item starts life with.
 *
 * Strict precedence, most-specific first:
 *
 *   1. `explicit` — what this add actually said. "2L milk" through quick-add
 *      means litres regardless of what any table thinks.
 *   2. `usual` — what YOU chose last time you bought it (item-memory.ts). If
 *      you buy milk by the bottle, no suggestion gets to overrule that.
 *   3. `unitFor` — the curated table, the shared lexicon, then the category.
 *      Returns null rather than guessing when none of them is confident, and
 *      null is the right answer there: an empty picker asks a question, a
 *      wrong prefill makes a claim the user has to notice and undo.
 *
 * Note `??` throughout, not `||` — 'pcs' is truthy but 0 and '' are not the
 * concern here; what matters is that a deliberate null from a higher tier is
 * not a value, so it falls through, while a real unit from any tier stops the
 * search.
 */
const seedUnit = (
  name: string,
  category: ItemCategory,
  explicit: string | null | undefined,
  usual: string | null | undefined,
): string | null => explicit ?? usual ?? unitFor(name, category);

/**
 * A list row for something already bought, built once for both backends.
 *
 * The two of them insert it differently — one talks to Supabase, one does not —
 * but WHAT they insert has to be identical, or a receipt imported signed-out
 * lands as a different row from the same receipt imported signed-in. The parts
 * that vary by backend are the parts left out of here.
 */
const boughtRow = (
  item: { name: string; category: ItemCategory },
  detail: ItemPatch,
  now: number = Date.now(),
): Item => ({
  ...newItem(item.name, item.category, {
    quantity: detail.quantity ?? null,
    unit: detail.unit ?? null,
    store: detail.store ?? null,
  }),
  packs: detail.packs != null && detail.packs > 0 ? detail.packs : 1,
  priceCents: detail.priceCents ?? null,
  checked: true,
  checkedAt: now,
});

const newList = (id: string, name: string, from?: FromRecipe): List => ({
  id,
  name,
  store: null,
  items: [],
  recipeId: from?.recipeId ?? null,
  recipeServings: from?.servings ?? null,
});

const newItem = (name: string, category: ItemCategory, opts: Partial<Item> = {}): Item => ({
  id: uuidv4(),
  name,
  category,
  quantity: null,
  unit: null,
  packs: 1,
  priceCents: null,
  store: null,
  checked: false,
  checkedAt: null,
  // Local lists have nobody to coordinate with, so nothing is ever claimed.
  claimedBy: null,
  claimedAt: null,
  bio: false,
  ...opts,
});

// ---------------------------------------------------------------------------
// Provider selector: pick LOCAL or CLOUD by auth + household state.
// ---------------------------------------------------------------------------

export function GroceriesProvider({ children }: PropsWithChildren) {
  const { user, wipes } = useAuth();
  const { household, activeId } = useHousehold();

  /*
   * The remembered id first, the fetched household only as a fallback.
   *
   * This used to read `household.id`, which is derived from a network fetch —
   * so every launch for a signed-in user mounted the WHOLE APP under the local
   * backend, then threw it away and mounted it again under the cloud one when
   * the fetch landed. Swapping the component type at this position unmounts
   * everything below: the navigator, every screen, every animation in flight.
   * That full remount, half a second into launch, is a large part of what read
   * as the app being "confused about what to do next".
   *
   * `activeId` is the same id read straight off the device, so on a returning
   * user the cloud backend is chosen on the first render and there is no swap
   * at all. It can be stale — the household was left, deleted, or this is a
   * different user — in which case `household` resolves to something else and
   * the key changes, costing exactly the one remount we used to pay every time.
   *
   * The cloud provider seeds itself from its own AsyncStorage cache keyed by
   * this id, so choosing it early also means real lists on the first paint
   * rather than an empty screen waiting on the network.
   */
  const householdId = activeId ?? household?.id ?? null;

  if (user && householdId) {
    return (
      <CloudGroceriesProvider householdId={householdId} key={householdId}>
        {children}
      </CloudGroceriesProvider>
    );
  }
  return <LocalGroceriesProvider key={`local-${wipes}`}>{children}</LocalGroceriesProvider>;
}

// ---------------------------------------------------------------------------
// LOCAL backend (offline, AsyncStorage) — the logged-out experience.
// ---------------------------------------------------------------------------

// v2: start empty. New users (and anyone upgrading past the demo seeds) begin
// with no lists instead of prepopulated sample data.
const LOCAL_KEY = 'korb.lists.v2';

function LocalGroceriesProvider({ children }: PropsWithChildren) {
  // Also where someone signed in waits until their household has been read.
  const { user } = useAuth();
  const { needsHousehold, unreachable } = useHousehold();
  const known = !user || needsHousehold;
  const [lists, setLists] = useState<List[]>([]);
  const hydrated = useRef(false);
  // Same fact as the ref, in state: the ref gates the debounced save (read
  // inside effects), this re-renders the boot gate that is waiting on it.
  const [hydratedState, setHydratedState] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(LOCAL_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as List[];
          if (Array.isArray(parsed)) setLists(withPacks(parsed));
        }
      })
      .catch(() => {})
      .finally(() => {
        hydrated.current = true;
        setHydratedState(true);
      });
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(lists)).catch(() => {});
    }, 300);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [lists]);

  const patchItem = useCallback((listId: string, itemId: string, patch: InternalPatch) => {
    setLists((prev) =>
      prev.map((l) =>
        l.id === listId
          ? { ...l, items: l.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)) }
          : l,
      ),
    );
  }, []);

  /**
   * Set the unit only if the item still hasn't got one.
   *
   * Written as a state updater rather than a read-then-patch because the check
   * and the write have to be atomic against the user: this lands seconds after
   * the add, while the item sheet is open, and reading `lists` from the closure
   * would test a snapshot taken before they touched the picker — overwriting a
   * choice they just made.
   */
  const fillUnitIfEmpty = useCallback((listId: string, itemId: string, unit: string | null) => {
    if (!unit) return;
    setLists((prev) =>
      prev.map((l) =>
        l.id === listId
          ? {
              ...l,
              items: l.items.map((it) =>
                it.id === itemId && it.unit == null ? { ...it, unit } : it,
              ),
            }
          : l,
      ),
    );
  }, []);

  const setChecked = useCallback((listId: string, itemId: string, checked: boolean) => {
    setLists((prev) =>
      prev.map((l) =>
        l.id === listId
          ? {
              ...l,
              items: l.items.map((it) =>
                it.id === itemId ? { ...it, checked, checkedAt: checked ? Date.now() : null } : it,
              ),
            }
          : l,
      ),
    );
  }, []);

  /**
   * The AI upgrade a plain `categorizeSync` couldn't give at add time.
   *
   * Split out of `addItem` so `insertParsed` — quick-add, pantry re-adds, and
   * now the recipe importer — can call it too. It used to be `addItem`'s
   * alone: a hand-typed "leek" got the AI's answer and taught the shared
   * lexicon what a leek looks like; an imported "Poireaux" landed in "Other"
   * forever and taught it nothing, because the exact same three lines had
   * only ever been written once.
   */
  const resolveIfUnknown = useCallback(
    (listId: string, itemId: string, name: string, category: ItemCategory) => {
      if (category !== 'other' || isKnown(name)) return;
      resolveCategoryAsync(name).then((res) => {
        if (!res || res.category === 'other') return;
        patchItem(listId, itemId, { category: res.category });
        // The real category may bring a unit with it — either the model's own
        // answer or the category default now that we know the category. Only
        // if the row still has none: the AI takes seconds to come back, and by
        // then the user may have set one in the item sheet.
        fillUnitIfEmpty(listId, itemId, seedUnit(name, res.category, res.unit, null));
        void learnCategory(name, res.category);
      });
    },
    [patchItem, fillUnitIfEmpty],
  );

  /**
   * Insert a structured item. Shared by quick-add and the pantry/vibe adds so
   * they enrich and remember identically.
   */
  const insertParsed = useCallback(
    (listId: string, p: ParsedItem) => {
      // The AI sets quantity/unit from the sentence; fall back to remembered
      // usuals for anything it left blank, and always prefill the usual store
      // (which the AI never parses).
      // The unit is remembered; the amount and the shop are not. A quantity the
      // parser actually heard ("two litres of milk") is kept — that came from
      // the user this time — but nothing is invented from last week's trip.
      const usual = recallItemDetails(p.name);
      const opts = {
        quantity: p.quantity ?? null,
        unit: seedUnit(p.name, p.category, p.unit, usual?.unit),
        store: null,
      };
      const id = uuidv4();
      setLists((prev) =>
        prev.map((l) =>
          l.id === listId
            ? { ...l, items: [...l.items, { ...newItem(p.name, p.category, opts), id }] }
            : l,
        ),
      );
      rememberItemList(p.name, listId);
      resolveIfUnknown(listId, id, p.name, p.category);
    },
    [resolveIfUnknown],
  );

  /*
   * Yesterday's shop leaves the list.
   *
   * Applied here rather than in each screen because "the list" is read in
   * something like thirty places — the dashboard's counts, the eco strip, the
   * vibe deck's exclusions, the settings tally — and a rule enforced at the
   * call sites is a rule that holds until somebody adds a thirty-first. The
   * store hands out a list that is already correct.
   *
   * Local lists ARE the storage, so the same effect does the sweeping: dropping
   * the settled rows from state is the deletion. Cloud has to reach a server
   * for it, which is why that backend does the two separately.
   */
  const day = useLocalDay();
  useEffect(() => {
    setLists((prev) => liveLists(prev, day));
  }, [day]);
  const visibleLists = useMemo(() => liveLists(lists, day), [lists, day]);

  const value = useMemo<GroceriesContext>(
    () => ({
      lists: visibleLists,
      addList: (name, id = uuidv4(), from) => {
        setLists((prev) => [...prev, newList(id, name, from)]);
        return id;
      },
      renameList: (listId, name) => {
        const clean = name.trim();
        if (!clean) return;
        setLists((prev) =>
          prev.map((l) => (l.id === listId ? { ...l, name: clean } : l)),
        );
      },
      deleteList: (listId) => {
        setLists((prev) => prev.filter((l) => l.id !== listId));
        forgetHomeList(listId);
      },
      reorderLists: (orderedIds) => {
        setLists((prev) => {
          const rank = new Map(orderedIds.map((id, i) => [id, i]));
          return [...prev].sort(
            (a, b) => (rank.get(a.id) ?? prev.length) - (rank.get(b.id) ?? prev.length),
          );
        });
      },
      addItem: (listId, name) => {
        const clean = name.trim();
        const id = uuidv4();
        if (!clean) return id;
        const category = categorizeSync(clean);
        // The unit only. Quantity, price, pack count and store are facts about
        // one trip rather than about the item — 0.9 kg of potatoes once is not a
        // standing order for 0.9 kg — and an amount nobody typed ends up in the
        // price history as though they had.
        const usual = recallItemDetails(clean);
        const unit = seedUnit(clean, category, null, usual?.unit);
        setLists((prev) =>
          prev.map((l) =>
            l.id === listId
              ? { ...l, items: [...l.items, { ...newItem(clean, category), id, unit }] }
              : l,
          ),
        );
        rememberItemList(clean, listId);
        resolveIfUnknown(listId, id, clean, category);
        return id;
      },
      addParsedItem: (listId, p) => insertParsed(listId, p),
      addOrReviveItem: (listId, p) => {
        /*
         * The SWEPT list, not the raw one. A settled row is one the sweep is
         * deleting or has already deleted, so reviving it would either update a
         * row that no longer exists — the item silently never arrives — or win
         * the race and then be deleted anyway. Treating it as absent inserts a
         * fresh row, which is what "add it back to the list" means once
         * yesterday's shop has left.
         */
        // findEquivalent, not findDuplicate: an add that finds a match declines
        // to insert, so matching a plural here costs a row that was never
        // wanted rather than one the database refuses. The rename path below
        // keeps the strict check — see lib/item-dup.
        const existing = findEquivalent(
          visibleLists.find((l) => l.id === listId)?.items ?? [],
          p.name,
        );
        if (existing) {
          // Already waiting to be bought — adding again would just duplicate it.
          if (!existing.checked) {
            rememberItemList(p.name, listId);
            return 'already';
          }
          // Ticked off from a previous shop: bring that row back to "to buy".
          setChecked(listId, existing.id, false);
          rememberItemList(p.name, listId);
          return 'revived';
        }
        insertParsed(listId, p);
        return 'added';
      },
      addBoughtItem: (listId, item, detail) => {
        // No supabase here and no `added_by`: a local list has one owner and no
        // rows anywhere else. Everything else is identical, on purpose — a
        // receipt imported signed-out must land the same way it does signed in.
        setLists((prev) =>
          prev.map((l) =>
            l.id === listId
              ? { ...l, items: [...l.items, boughtRow(item, detail)] }
              : l,
          ),
        );
        rememberItemList(item.name, listId);
      },
      toggleItem: (listId, itemId) =>
        setLists((prev) =>
          prev.map((l) =>
            l.id === listId
              ? {
                  ...l,
                  items: l.items.map((it) =>
                    it.id === itemId
                      ? { ...it, checked: !it.checked, checkedAt: it.checked ? null : Date.now() }
                      : it,
                  ),
                }
              : l,
          ),
        ),
      updateItem: (listId, itemId, patch) => {
        patchItem(listId, itemId, patch);
        if (patch.category) {
          const target = lists.find((l) => l.id === listId)?.items.find((it) => it.id === itemId);
          if (target) void learnCategory(target.name, patch.category);
        }
      },
      renameItem: (listId, itemId, name) => {
        const clean = name.trim();
        if (!clean) return { ok: true };
        const items = visibleLists.find((l) => l.id === listId)?.items ?? [];
        const conflict = findDuplicate(items, clean, itemId);
        if (conflict) return { ok: false, conflict };
        patchItem(listId, itemId, { name: clean });
        return { ok: true };
      },
      deleteItem: (listId, itemId) =>
        setLists((prev) =>
          prev.map((l) => (l.id === listId ? { ...l, items: l.items.filter((it) => it.id !== itemId) } : l)),
        ),
      restoreItem: (listId, item) => {
        const items = visibleLists.find((l) => l.id === listId)?.items;
        if (!items || spokenFor(items, item)) return false;
        setLists((prev) => withItem(prev, listId, item));
        return true;
      },
      moveItem: (fromListId, itemId, toListId) => {
        const plan = planMove(visibleLists, fromListId, itemId, toListId);
        if (plan.kind !== 'move') return plan.kind;
        setLists((prev) => withItem(without(prev, plan.leaving), toListId, plan.item));
        rememberItemList(plan.item.name, toListId);
        return 'moved';
      },
      // Claiming and presence are meaningless on a local list — there is nobody
      // else on it. No-ops rather than errors, so the UI can call them
      // unconditionally and simply render nothing.
      setClaim: () => {},
      shoppersOnline: EMPTY_SHOPPERS,
      hydrated: hydratedState,
      known,
      unreachable: !known && unreachable,
    }),
    [
      lists,
      visibleLists,
      hydratedState,
      known,
      unreachable,
      patchItem,
      setChecked,
      insertParsed,
      resolveIfUnknown,
    ],
  );

  return <GroceriesCtx.Provider value={value}>{children}</GroceriesCtx.Provider>;
}

// ---------------------------------------------------------------------------
// CLOUD backend (Supabase, household-scoped) — optimistic + realtime refetch.
// ---------------------------------------------------------------------------

/**
 * Repair lists coming out of the device cache.
 *
 * `packs` arrived with migration 0036, so a cache written by the previous build
 * holds items without it. The Item type says `number`, and an undefined there
 * would travel straight into the sheet and into a DB patch as undefined rather
 * than as 1 — so it is filled once on the way in, at both hydration points,
 * instead of being defended against at every read.
 *
 * Zero is treated as missing too: it can only come from a corrupt cache, and it
 * is the one value that would make quantity × packs zero and turn a unit price
 * into a division by nothing.
 */
function withPacks(lists: List[]): List[] {
  // A declaration rather than a const: both call sites sit above this in the
  // file, and a hoisted function cannot grow a temporal-dead-zone problem if one
  // of them ever moves out of a callback.
  return lists.map((l) => ({
    ...l,
    items: l.items.map((i) => (i.packs ? i : { ...i, packs: 1 })),
  }));
}

interface DbItem {
  id: string;
  name: string;
  category: ItemCategory;
  quantity: number | null;
  unit: string | null;
  /**
   * Optional on the row type, not on the column: the database has it NOT NULL
   * DEFAULT 1 (migration 0036), but a client running against a project where
   * that migration has not been pushed yet simply gets no field, and `?? 1`
   * below turns that into the same answer rather than an undefined.
   */
  packs?: number | null;
  price_cents: number | null;
  store: string | null;
  checked: boolean;
  checked_at: string | null;
  created_at: string;
  claimed_by: string | null;
  claimed_at: string | null;
  bio: boolean | null;
}
interface DbList {
  id: string;
  name: string;
  store: string | null;
  position: number;
  recipe_id: string | null;
  recipe_servings: number | null;
  list_items: DbItem[] | null;
}

const mapItem = (r: DbItem): Item => ({
  id: r.id,
  name: r.name,
  category: r.category,
  quantity: r.quantity,
  unit: r.unit,
  // Rows written before 0036 have no column at all on an older client; `?? 1`
  // is the same default the database applies, kept here so a stale cache cannot
  // produce a zero and divide the unit price by nothing.
  packs: r.packs ?? 1,
  priceCents: r.price_cents,
  store: canonicalStore(r.store),
  checked: r.checked,
  checkedAt: r.checked_at ? Date.parse(r.checked_at) : null,
  bio: r.bio ?? false,
  claimedBy: r.claimed_by,
  claimedAt: r.claimed_at ? Date.parse(r.claimed_at) : null,
});

const mapList = (r: DbList): List => ({
  id: r.id,
  name: r.name,
  store: canonicalStore(r.store),
  recipeId: r.recipe_id,
  recipeServings: r.recipe_servings,
  items: [...(r.list_items ?? [])]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map(mapItem),
});

/**
 * The state before anything is known. Compared by identity: an empty array from
 * the server means "this household has no lists", and this one does not.
 */
const NOTHING_YET: List[] = [];

/** The server's rows with everything not yet saved laid over them. */
function withUnsent(rows: DbList[], writes: PendingWrite[], householdId: string): DbList[] {
  if (writes.length === 0) return rows;
  return applyWrites(rows, writes, 'shopping_lists', { household_id: householdId }, () => ({
    store: null,
    recipe_id: null,
    recipe_servings: null,
  }))
    .map((l) => ({
      ...l,
      list_items: applyWrites(l.list_items ?? [], writes, 'list_items', { list_id: l.id }, (w) => ({
        price_cents: null,
        checked: false,
        checked_at: null,
        claimed_by: null,
        claimed_at: null,
        bio: false,
        created_at: new Date(w.at).toISOString(),
      })),
    }))
    .sort((a, b) => a.position - b.position);
}

/** Marks this device's local lists as re-homed. Device-wide, like the log's. */
const LISTS_MIGRATED_KEY = 'korb.lists.migrated.v1';
/** Which of them the cloud has. Sign-out keeps the others: see lib/local-data. */
const LISTS_UPLOADED_KEY = 'korb.lists.uploaded.v1';

/**
 * Carry a guest's lists into the household they just got.
 *
 * Korb works fully signed out, so someone can shop with it for months before
 * making an account — and until now those lists lived under a different storage
 * key from the cloud ones, with nothing bridging the two. Signing up switched
 * the backend and left every list behind. The purchase history was already
 * carried across (lib/purchase-migration.ts); the lists themselves were not,
 * which meant the one thing the user actually looks at every day was the one
 * thing that disappeared.
 *
 * Runs once per device, and only into a household that has no lists of its own.
 * That condition is the whole safety argument: a brand-new account's household
 * is empty, so this is a straight move; a household that already has lists is
 * one the user joined, and dumping a stranger's shopping into it would be worse
 * than losing it. Those users keep their local copy untouched and can move
 * anything across by hand.
 */
async function migrateLocalLists(householdId: string, userId: string | null): Promise<void> {
  try {
    const [done, raw] = await Promise.all([
      AsyncStorage.getItem(LISTS_MIGRATED_KEY),
      AsyncStorage.getItem(LOCAL_KEY),
    ]);
    if (done === '1') return;
    // A list made from a recipe must not get there first.
    await carryRecipes(householdId);

    const parsed = raw ? JSON.parse(raw) : [];
    const local: List[] = Array.isArray(parsed) ? parsed : [];
    if (local.length === 0) {
      // Nothing to carry. Still mark it done so a user who never shopped
      // offline doesn't pay for this check on every launch forever.
      await AsyncStorage.setItem(LISTS_MIGRATED_KEY, '1');
      return;
    }

    const { data: existing, error: readError } = await supabase
      .from('shopping_lists')
      .select('id')
      .eq('household_id', householdId);
    if (readError || !existing) return;

    // Is anything here NOT ours?
    //
    // The naive check is "does the household already have lists" — and it is
    // wrong in a way that destroys data. Lists and items are two round trips,
    // so a network drop between them leaves the lists uploaded and the items
    // not. On the retry a count-based check sees rows, concludes "established
    // household, leave it alone", marks itself done, and strands every item
    // permanently: the user's lists reappear completely empty. That is the
    // exact outcome this whole migration exists to prevent.
    //
    // Comparing IDS instead tells the two cases apart. Ours are client
    // generated, so a household containing only ids we recognise is our own
    // interrupted run — resume it. One containing anything else is somebody
    // else's household, and dumping a stranger's shopping into it would be
    // worse than leaving ours behind.
    const mine = new Set(local.map((l) => l.id));
    const foreign = (existing as Array<{ id: string }>).some((r) => !mine.has(r.id));
    if (foreign) {
      await AsyncStorage.setItem(LISTS_MIGRATED_KEY, '1');
      return;
    }

    // Lists first: items carry a foreign key to them. ignoreDuplicates makes
    // each step a no-op when it already ran, so resuming costs nothing and
    // cannot overwrite anything the user has since edited on another device.
    const { error: listError } = await supabase.from('shopping_lists').upsert(
      local.map((l, i) => ({
        id: l.id,
        household_id: householdId,
        name: l.name,
        store: l.store ?? null,
        position: i,
        recipe_id: l.recipeId ?? null,
        recipe_servings: l.recipeServings ?? null,
      })),
      { onConflict: 'id', ignoreDuplicates: true },
    );
    reportWriteFailure('shopping_lists.migrate', listError);
    if (listError) return;

    /*
     * Swept before it is uploaded, for two reasons that happen to coincide.
     *
     * The obvious one: yesterday's shop has left this device's lists already,
     * so uploading it would resurrect it in the cloud and the user would sign
     * in to a list they had watched empty itself.
     *
     * The load-bearing one: a ticked item cached by a build older than
     * migration 0029 has no `checkedAt` at all, and mapping it straight across
     * produces `checked = true` with `checked_at = null` — the one state
     * migration 0030's CHECK constraint forbids. The whole upsert would be
     * rejected, and this is the sign-in transfer, so the cost would be the
     * user's offline lists. `isSettled` already treats a stamp-less ticked row
     * as settled, so sweeping first removes exactly those rows and every
     * survivor satisfies the constraint by construction rather than by care.
     */
    const items = liveLists(local, Date.now()).flatMap((l) =>
      l.items.map((it, i) => ({
        id: it.id,
        list_id: l.id,
        name: it.name,
        category: it.category,
        quantity: it.quantity,
        unit: it.unit,
        // Carried, not left to the column default: a guest who recorded four
        // packs before signing in would otherwise have it silently reset to one
        // by the very act of joining a household — and the price, which is the
        // total for four, would then read as the price of one.
        packs: it.packs,
        price_cents: it.priceCents,
        bio: it.bio,
        store: it.store,
        checked: it.checked,
        checked_at: it.checkedAt ? new Date(it.checkedAt).toISOString() : null,
        position: i,
        added_by: userId,
      })),
    );
    if (items.length > 0) {
      const { error: itemError } = await supabase
        .from('list_items')
        .upsert(items, { onConflict: 'id', ignoreDuplicates: true });
      reportWriteFailure('list_items.migrate', itemError);
    if (itemError) return;
    }

    await AsyncStorage.setItem(LISTS_UPLOADED_KEY, JSON.stringify(local.map((l) => l.id)));
    await AsyncStorage.setItem(LISTS_MIGRATED_KEY, '1');
    // The local copy is deliberately kept, exactly as the purchase log is: it
    // is the only copy if this went somewhere the user didn't intend, and
    // signing out returns them to it intact.
  } catch {
    // Corrupt local store, or offline. The flag stays unset; try again later.
  }
}

function CloudGroceriesProvider({
  householdId,
  children,
}: PropsWithChildren<{ householdId: string }>) {
  const { user } = useAuth();
  const appActive = useAppActive();
  const [lists, setLists] = useState<List[]>(NOTHING_YET);
  // Set once the cache read below settles, however it settles. See the
  // `hydrated` note on GroceriesContext: local only, never the network.
  const [hydratedState, setHydratedState] = useState(false);
  /** Other members with the app open, from presence. Never persisted. */
  const [shoppers, setShoppers] = useState<string[]>(EMPTY_SHOPPERS);
  const cacheKey = `korb.lists.cloud.${householdId}`;
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The last read got no answer. */
  const [unreachable, setUnreachable] = useState(false);
  const misses = useRef(0);
  /** On screen and in the foreground, so asking again is worth it. */
  const watching = useRef(false);

  /*
   * What is on screen is what is kept, unsent changes included.
   *
   * The copy used to be written only when the server answered, so everything
   * ticked without signal existed in memory alone and a restart lost it. Not
   * before the copy has been read, or the empty start would overwrite it.
   */
  useEffect(() => {
    if (!hydratedState || lists === NOTHING_YET) return;
    AsyncStorage.setItem(cacheKey, JSON.stringify(lists)).catch(() => {});
  }, [lists, hydratedState, cacheKey]);

  const fetchLists = useCallback(async () => {
    await outboxReady;
    const waiting = outboxSnapshot();
    const { data, error } = await supabase
      .from('shopping_lists')
      /*
       * Every column mapItem reads has to be named here.
       *
       * This is a string, and the result is cast `as unknown as DbList[]`, so
       * nothing checks the two against each other — adding a field to DbItem
       * and to mapItem and forgetting this line typechecks perfectly and
       * returns `undefined` for that column at runtime.
       *
       * `checked_at` was missed exactly that way, and the consequence was not
       * a missing detail: mapItem turned the undefined into `checkedAt: null`,
       * and lib/list-sweep reads a ticked row with no stamp as SETTLED — the
       * rule that clears the pre-0029 backlog. So every item vanished from its
       * list a second after being ticked, on the first realtime refetch, while
       * the optimistic local row had looked correct right up until then.
       *
       * check-list-sweep now compares this string against mapItem.
       */
      .select(
        'id, name, store, position, recipe_id, recipe_servings, list_items(id, name, category, quantity, unit, packs, price_cents, store, checked, checked_at, created_at, claimed_by, claimed_at, bio)',
      )
      .eq('household_id', householdId)
      .eq('archived', false)
      .order('position');
    if (error || !data) {
      setUnreachable(true);
      // Ask again by itself: standing in the shop with one bar, nobody thinks
      // to close the app and open it.
      if (!watching.current) return;
      if (refetchTimer.current) clearTimeout(refetchTimer.current);
      refetchTimer.current = setTimeout(
        () => void fetchLists(),
        retryDelayMs(misses.current),
      );
      misses.current += 1;
      return;
    }
    misses.current = 0;
    setUnreachable(false);
    setLists(
      withUnsent(data as unknown as DbList[], waitingSince(waiting), householdId).map(mapList),
    );
    // The server answers, so whatever is waiting can go.
    if (waiting.length > 0) kickOutbox();
  }, [householdId]);

  // One-time: bring a guest's lists into their first household. Runs after the
  // first fetch so it can see whether the household already has any.
  const migrateOnce = useRef(false);

  const scheduleRefetch = useCallback(() => {
    if (refetchTimer.current) clearTimeout(refetchTimer.current);
    refetchTimer.current = setTimeout(() => void fetchLists(), 300);
  }, [fetchLists]);

  // A change was refused, or an outage has just ended: the outbox knows, and
  // the rows on screen may no longer be the server's.
  useEffect(
    () =>
      onOutbox((e) => {
        if (e.type === 'stale') void fetchLists();
      }),
    [fetchLists],
  );

  // Initial load (cache first for instant paint), then live subscription.
  // While backgrounded we drop the socket; on return we refetch to catch up and
  // re-open it (see useAppActive).
  const readCopy = useRef(false);
  useEffect(() => {
    let alive = true;
    // Once. From then on the screen is ahead of the copy, never behind it.
    if (!readCopy.current) {
      readCopy.current = true;
      AsyncStorage.getItem(cacheKey)
        .then((raw) => {
          if (!raw) return;
          const saved = withPacks(JSON.parse(raw) as List[]);
          setLists((prev) => (prev === NOTHING_YET ? saved : prev));
        })
        .catch(() => {})
        .finally(() => setHydratedState(true));
    }
    if (!appActive) return () => { alive = false; };
    watching.current = true;

    // Bring a guest's lists across on the first cloud mount, then reload so the
    // just-uploaded rows are what the screen shows. Guarded by a ref as well as
    // its own storage flag: this effect re-runs on every foreground, and the
    // flag is only written after a round trip.
    if (!migrateOnce.current) {
      migrateOnce.current = true;
      void migrateLocalLists(householdId, user?.id ?? null).then(() => {
        if (alive) void fetchLists();
      });
    }

    void fetchLists();

    // One channel carries both the row changes and presence. Presence is
    // genuinely ephemeral — "who has the app open right now" should vanish when
    // someone closes it, which is exactly what a socket-scoped membership does
    // for free. (Claims are the opposite and live on the row; see 0015.)
    let joined = false;
    const channel = supabase
      .channel(`lists-${householdId}`, { config: { presence: { key: user?.id ?? 'anon' } } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'list_items' }, scheduleRefetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_lists' }, scheduleRefetch)
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        // Everyone except me. Presence keys are user ids, and a member with two
        // devices appears twice, so this de-duplicates.
        const others = Object.keys(state).filter((id) => id && id !== user?.id);
        // Only replace the array when the set actually changed, so a presence
        // heartbeat doesn't re-render the whole list tree every few seconds.
        setShoppers((prev) =>
          prev.length === others.length && prev.every((id) => others.includes(id)) ? prev : others,
        );
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          // Joined again after losing the connection: send what is waiting, and
          // catch up on what other people changed while nobody could tell us.
          if (joined || misses.current > 0) void fetchLists();
          joined = true;
          kickOutbox();
        }
        // Announce ourselves only once the socket is actually joined; tracking
        // earlier is dropped silently.
        if (status === 'SUBSCRIBED' && user?.id) void channel.track({ at: Date.now() });
      });

    return () => {
      alive = false;
      watching.current = false;
      if (refetchTimer.current) clearTimeout(refetchTimer.current);
      // Leaving the channel drops our presence, so backgrounding the app takes
      // us out of "shopping now" rather than leaving a ghost behind.
      setShoppers(EMPTY_SHOPPERS);
      supabase.removeChannel(channel);
    };
  }, [householdId, cacheKey, fetchLists, scheduleRefetch, appActive, user?.id]);

  const patchLocalItem = useCallback((listId: string, itemId: string, patch: InternalPatch) => {
    setLists((prev) =>
      prev.map((l) =>
        l.id === listId
          ? { ...l, items: l.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)) }
          : l,
      ),
    );
  }, []);

  /** Local half of the late unit fill. See the same helper in the local store. */
  const fillUnitIfEmpty = useCallback((listId: string, itemId: string, unit: string | null) => {
    if (!unit) return;
    setLists((prev) =>
      prev.map((l) =>
        l.id === listId
          ? {
              ...l,
              items: l.items.map((it) =>
                it.id === itemId && it.unit == null ? { ...it, unit } : it,
              ),
            }
          : l,
      ),
    );
  }, []);

  /**
   * The AI upgrade a plain `categorizeSync` couldn't give at add time. See the
   * same helper in the local store for why this has to be shared rather than
   * `addItem`'s alone — an imported item bypassing it was exactly the bug.
   *
   * `addTimeUnit` is the unit already computed (and already written) when the
   * row was first inserted. Passed in rather than re-read, purely so the DB
   * update below can skip itself when we already know it would be a no-op —
   * the `unit is null` guard makes that safe either way, this just saves
   * the round trip.
   */
  const resolveIfUnknown = useCallback(
    (listId: string, itemId: string, name: string, category: ItemCategory, addTimeUnit: string | null) => {
      if (category !== 'other' || isKnown(name)) return;
      resolveCategoryAsync(name).then((res) => {
        if (!res || res.category === 'other') return;
        patchLocalItem(listId, itemId, { category: res.category });
        queueWrite({
          op: 'list_items.category',
          table: 'list_items',
          verb: 'update',
          set: { category: res.category },
          match: [['id', 'eq', itemId]],
          quiet: true,
        });
        // See the local store: only when the row still has no unit, since the
        // user may have picked one while the call was in flight. The
        // `unit is null` on the update is the same guard applied to the row
        // another member might have edited from their phone.
        const learnedUnit = seedUnit(name, res.category, res.unit, null);
        if (learnedUnit && addTimeUnit == null) {
          fillUnitIfEmpty(listId, itemId, learnedUnit);
          queueWrite({
            op: 'list_items.unit',
            table: 'list_items',
            verb: 'update',
            set: { unit: learnedUnit },
            match: [['id', 'eq', itemId], ['unit', 'is', null]],
            quiet: true,
          });
        }
        void learnCategory(name, res.category);
      });
    },
    [patchLocalItem, fillUnitIfEmpty],
  );

  // What was written down before the yes gets its aisle too, once.
  useEffect(
    () =>
      onAiYes(() => {
        const waiting = lists.flatMap((l) =>
          l.items
            .filter((it) => !it.checked && it.category === 'other')
            .map((it) => () => resolveIfUnknown(l.id, it.id, it.name, it.category, it.unit ?? null)),
        );
        waiting.slice(0, 30).forEach((sort) => sort());
      }),
    [lists, resolveIfUnknown],
  );

  const setCheckedLocal = useCallback((listId: string, itemId: string, checked: boolean) => {
    setLists((prev) =>
      prev.map((l) =>
        l.id === listId
          ? {
              ...l,
              items: l.items.map((it) =>
                it.id === itemId ? { ...it, checked, checkedAt: checked ? Date.now() : null } : it,
              ),
            }
          : l,
      ),
    );
  }, []);

  /*
   * Yesterday's shop leaves the list — the cloud half. See the local backend
   * above for why this is the store's job rather than each screen's.
   *
   * Two steps here where local needed one, because the rows live on a server:
   * `visibleLists` makes the UI correct immediately and offline, and the effect
   * removes the rows for good, whenever there is a connection to do it over.
   *
   * Deliberately not gated on "am I the one who ticked it": any member sweeping
   * is the right outcome, and the delete is idempotent, so two phones doing it
   * at the same moment is a no-op rather than a conflict.
   */
  const day = useLocalDay();
  const visibleLists = useMemo(() => liveLists(lists, day), [lists, day]);
  const swept = useRef(new Set<string>());
  useEffect(() => {
    // Each row once: they stay in `lists` until the next read, and this runs
    // on every change to it.
    const doomed = lists
      .flatMap((l) => settledIds(l.items, day))
      .filter((id) => !swept.current.has(id));
    if (doomed.length === 0) return;
    for (const id of doomed) swept.current.add(id);
    queueWrite({
      op: 'list_items.sweep',
      table: 'list_items',
      verb: 'delete',
      match: [['id', 'in', doomed]],
      quiet: true,
    });
  }, [lists, day]);

  const value = useMemo<GroceriesContext>(() => {
    const dbPatch = (patch: InternalPatch): OutboxRow => {
      const db: OutboxRow = {};
      if (patch.name !== undefined) db.name = patch.name;
      if (patch.category !== undefined) db.category = patch.category;
      if (patch.quantity !== undefined) db.quantity = patch.quantity;
      if (patch.unit !== undefined) db.unit = patch.unit;
      if (patch.packs !== undefined) db.packs = patch.packs;
      if (patch.priceCents !== undefined) db.price_cents = patch.priceCents;
      if (patch.bio !== undefined) db.bio = patch.bio;
      if (patch.store !== undefined) db.store = patch.store;
      return db;
    };

    /**
     * Insert a structured item (optimistic row + persisted insert). Shared by
     * quick-add and the pantry/vibe adds so they enrich and remember alike.
     */
    const insertParsed = (listId: string, p: ParsedItem) => {
      const id = uuidv4();
      // The AI sets quantity and unit; the remembered UNIT fills a blank one.
      // A quantity it actually heard ("two litres of milk") is kept, because
      // that came from the user this time — but nothing is carried over from
      // last week's trip, and the store is never prefilled at all.
      const usual = recallItemDetails(p.name);
      const quantity = p.quantity ?? null;
      const unit = seedUnit(p.name, p.category, p.unit, usual?.unit);
      const store = null;
      setLists((prev) =>
        prev.map((l) =>
          l.id === listId
            ? {
                ...l,
                items: [
                  ...l.items,
                  { ...newItem(p.name, p.category, { quantity, unit, store }), id },
                ],
              }
            : l,
        ),
      );
      queueWrite({
        op: 'list_items.insert.parsed',
        table: 'list_items',
        verb: 'insert',
        rows: [
          {
            id,
            list_id: listId,
            name: p.name,
            category: p.category,
            quantity,
            unit,
            store,
            added_by: user?.id ?? null,
          },
        ],
      });
      rememberItemList(p.name, listId);
      resolveIfUnknown(listId, id, p.name, p.category, unit);
    };

    /** A row that already exists here, with every column it has. */
    const wholeRow = (listId: string, item: Item): OutboxRow => ({
      id: item.id,
      list_id: listId,
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      packs: item.packs,
      price_cents: item.priceCents,
      store: item.store,
      bio: item.bio,
      checked: item.checked,
      checked_at: item.checkedAt ? new Date(item.checkedAt).toISOString() : null,
      claimed_by: item.claimedBy,
      claimed_at: item.claimedAt ? new Date(item.claimedAt).toISOString() : null,
      added_by: user?.id ?? null,
    });

    return {
      lists: visibleLists,
      addList: (name, id = uuidv4(), from) => {
        setLists((prev) => [...prev, newList(id, name, from)]);
        queueWrite({
          op: 'shopping_lists.insert',
          table: 'shopping_lists',
          verb: 'insert',
          rows: [
            {
              id,
              household_id: householdId,
              name,
              position: lists.length,
              ...(from ? { recipe_id: from.recipeId, recipe_servings: from.servings } : {}),
            },
          ],
        });
        return id;
      },
      renameList: (listId, name) => {
        const clean = name.trim();
        if (!clean) return;
        setLists((prev) =>
          prev.map((l) => (l.id === listId ? { ...l, name: clean } : l)),
        );
        queueWrite({
          op: 'shopping_lists.rename',
          table: 'shopping_lists',
          verb: 'update',
          set: { name: clean },
          match: [['id', 'eq', listId]],
        });
      },
      deleteList: (listId) => {
        setLists((prev) => prev.filter((l) => l.id !== listId));
        forgetHomeList(listId);
        queueWrite({
          op: 'shopping_lists.delete',
          table: 'shopping_lists',
          verb: 'delete',
          match: [['id', 'eq', listId]],
        });
      },
      reorderLists: (orderedIds) => {
        setLists((prev) => {
          const rank = new Map(orderedIds.map((id, i) => [id, i]));
          return [...prev].sort(
            (a, b) => (rank.get(a.id) ?? prev.length) - (rank.get(b.id) ?? prev.length),
          );
        });
        orderedIds.forEach((id, i) => {
          queueWrite({
            op: 'shopping_lists.reorder',
            table: 'shopping_lists',
            verb: 'update',
            set: { position: i },
            match: [['id', 'eq', id]],
            quiet: true,
          });
        });
      },
      addItem: (listId, name) => {
        const clean = name.trim();
        const id = uuidv4();
        if (!clean) return id;
        const category = categorizeSync(clean);
        // Prefill the quantity/unit/store last used for this item (see #3),
        // in both the optimistic row and the persisted insert.
        const usual = recallItemDetails(clean);
        const unit = seedUnit(clean, category, null, usual?.unit);
        setLists((prev) =>
          prev.map((l) =>
            l.id === listId
              ? { ...l, items: [...l.items, { ...newItem(clean, category), id, unit }] }
              : l,
          ),
        );
        queueWrite({
          op: 'list_items.insert',
          table: 'list_items',
          verb: 'insert',
          rows: [
            {
              id,
              list_id: listId,
              name: clean,
              category,
              quantity: null,
              unit,
              store: null,
              added_by: user?.id ?? null,
            },
          ],
        });
        rememberItemList(clean, listId);
        resolveIfUnknown(listId, id, clean, category, unit);
        return id;
      },
      addParsedItem: (listId, p) => insertParsed(listId, p),
      addOrReviveItem: (listId, p) => {
        /*
         * The SWEPT list, not the raw one. A settled row is one the sweep is
         * deleting or has already deleted, so reviving it would either update a
         * row that no longer exists — the item silently never arrives — or win
         * the race and then be deleted anyway. Treating it as absent inserts a
         * fresh row, which is what "add it back to the list" means once
         * yesterday's shop has left.
         */
        // findEquivalent, not findDuplicate: an add that finds a match declines
        // to insert, so matching a plural here costs a row that was never
        // wanted rather than one the database refuses. The rename path below
        // keeps the strict check — see lib/item-dup.
        const existing = findEquivalent(
          visibleLists.find((l) => l.id === listId)?.items ?? [],
          p.name,
        );
        if (existing) {
          // Already waiting to be bought — adding again would just duplicate it.
          if (!existing.checked) {
            rememberItemList(p.name, listId);
            return 'already';
          }
          // Ticked off from a previous shop: bring that row back to "to buy".
          setCheckedLocal(listId, existing.id, false);
          queueWrite({
            op: 'list_items.revive',
            table: 'list_items',
            verb: 'update',
            set: { checked: false, checked_at: null },
            match: [['id', 'eq', existing.id]],
          });
          rememberItemList(p.name, listId);
          return 'revived';
        }
        insertParsed(listId, p);
        return 'added';
      },
      addBoughtItem: (listId, item, detail) => {
        const row = boughtRow(item, detail);
        setLists((prev) =>
          prev.map((l) => (l.id === listId ? { ...l, items: [...l.items, row] } : l)),
        );
        queueWrite({
          op: 'list_items.insert.bought',
          table: 'list_items',
          verb: 'insert',
          rows: [
            {
              id: row.id,
              list_id: listId,
              name: row.name,
              category: row.category,
              quantity: row.quantity,
              unit: row.unit,
              packs: row.packs,
              price_cents: row.priceCents,
              store: row.store,
              // Both columns in one insert. A row whose `checked` and
              // `checked_at` disagree either never settles or settles while
              // still on the list. See lib/list-sweep, which owns that rule.
              checked: true,
              checked_at: new Date(row.checkedAt ?? Date.now()).toISOString(),
              added_by: user?.id ?? null,
            },
          ],
        });
        rememberItemList(item.name, listId);
      },
      toggleItem: (listId, itemId) => {
        const current = lists
          .find((l) => l.id === listId)
          ?.items.find((it) => it.id === itemId);
        const next = !(current?.checked ?? false);
        // Both columns in one UPDATE. A row whose `checked` and `checked_at`
        // disagree either never settles or settles while still on the list, so
        // they are never written apart — see lib/list-sweep.ts.
        const at = next ? new Date().toISOString() : null;
        setCheckedLocal(listId, itemId, next);
        queueWrite({
          op: 'list_items.toggle',
          table: 'list_items',
          verb: 'update',
          set: { checked: next, checked_at: at },
          match: [['id', 'eq', itemId]],
        });
      },
      updateItem: (listId, itemId, patch) => {
        patchLocalItem(listId, itemId, patch);
        queueWrite({
          op: 'list_items.update',
          table: 'list_items',
          verb: 'update',
          set: dbPatch(patch),
          match: [['id', 'eq', itemId]],
        });
        if (patch.category) {
          const target = lists.find((l) => l.id === listId)?.items.find((it) => it.id === itemId);
          if (target) void learnCategory(target.name, patch.category);
        }
      },
      renameItem: (listId, itemId, name) => {
        const clean = name.trim();
        if (!clean) return { ok: true };
        /*
         * The swept list, for the same reason addOrReviveItem uses it: a row the
         * sweep has removed is not on the list any more, so colliding with it
         * would refuse a rename the unique index would have accepted (the index
         * only covers unticked rows, and a swept row is deleted outright).
         */
        const items = visibleLists.find((l) => l.id === listId)?.items ?? [];
        const conflict = findDuplicate(items, clean, itemId);
        if (conflict) return { ok: false, conflict };
        patchLocalItem(listId, itemId, { name: clean });
        queueWrite({
          op: 'list_items.rename',
          table: 'list_items',
          verb: 'update',
          set: { name: clean },
          match: [['id', 'eq', itemId]],
        });
        return { ok: true };
      },
      deleteItem: (listId, itemId) => {
        setLists((prev) =>
          prev.map((l) => (l.id === listId ? { ...l, items: l.items.filter((it) => it.id !== itemId) } : l)),
        );
        queueWrite({
          op: 'list_items.delete',
          table: 'list_items',
          verb: 'delete',
          match: [['id', 'eq', itemId]],
        });
      },
      restoreItem: (listId, item) => {
        const items = visibleLists.find((l) => l.id === listId)?.items;
        if (!items || spokenFor(items, item)) return false;
        // Somebody else's "I'll get this" cannot be put back for them: the
        // database gives a claim to whoever writes it (migration 0051).
        const back =
          item.claimedBy === user?.id ? item : { ...item, claimedBy: null, claimedAt: null };
        setLists((prev) => withItem(prev, listId, back));
        queueWrite({
          op: 'list_items.restore',
          table: 'list_items',
          verb: 'insert',
          rows: [wholeRow(listId, back)],
        });
        return true;
      },
      moveItem: (fromListId, itemId, toListId) => {
        const plan = planMove(visibleLists, fromListId, itemId, toListId);
        if (plan.kind !== 'move') return plan.kind;
        setLists((prev) => withItem(without(prev, plan.leaving), toListId, plan.item));
        // Gone from one and in the other, rather than one update of list_id:
        // both are something the outbox already knows how to lay over the rows
        // of a single list while they wait. Same id, so they go in order.
        queueWrite({
          op: 'list_items.moveOut',
          table: 'list_items',
          verb: 'delete',
          match: [['id', 'in', plan.leaving]],
        });
        queueWrite({
          op: 'list_items.moveIn',
          table: 'list_items',
          verb: 'insert',
          rows: [wholeRow(toListId, plan.item)],
        });
        rememberItemList(plan.item.name, toListId);
        return 'moved';
      },
      setClaim: (listId, itemId, claimed) => {
        const claimedBy = claimed ? user?.id ?? null : null;
        if (claimed && !claimedBy) return; // nothing to claim it as
        const claimedAt = claimed ? Date.now() : null;
        // Optimistic: the tap has to feel instant while you're stood in an
        // aisle, and realtime will confirm it on everyone else's phone.
        setLists((prev) =>
          prev.map((l) =>
            l.id === listId
              ? {
                  ...l,
                  items: l.items.map((it) =>
                    it.id === itemId ? { ...it, claimedBy, claimedAt } : it,
                  ),
                }
              : l,
          ),
        );
        queueWrite({
          op: 'list_items.claim',
          table: 'list_items',
          verb: 'update',
          set: {
            claimed_by: claimedBy,
            claimed_at: claimedAt ? new Date(claimedAt).toISOString() : null,
          },
          match: [['id', 'eq', itemId]],
          quiet: true,
        });
      },
      shoppersOnline: shoppers,
      hydrated: hydratedState,
      known: lists !== NOTHING_YET,
      unreachable,
    };
  }, [
    lists,
    hydratedState,
    unreachable,
    shoppers,
    householdId,
    user,
    patchLocalItem,
    setCheckedLocal,
    resolveIfUnknown,
  ]);

  return <GroceriesCtx.Provider value={value}>{children}</GroceriesCtx.Provider>;
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

export function useGroceries(): GroceriesContext {
  const ctx = useContext(GroceriesCtx);
  if (!ctx) throw new Error('useGroceries must be used within GroceriesProvider');
  return ctx;
}

export function useList(listId: string | undefined): List | undefined {
  const { lists } = useGroceries();
  return lists.find((l) => l.id === listId);
}

export function useItem(listId: string | undefined, itemId: string | undefined): Item | undefined {
  const list = useList(listId);
  return list?.items.find((it) => it.id === itemId);
}
