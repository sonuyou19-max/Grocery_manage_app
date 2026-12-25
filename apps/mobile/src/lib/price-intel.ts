import { normalizeKey } from '@/lib/pantry-intel';
import { middle } from '@/lib/price-history';
import { comparisonBucket, unitPrice } from '@/lib/purchase-log';

/**
 * Price/store intelligence derived from the prices you log on list items — no
 * new data is tracked, it's pure payoff on the priceCents + store fields items
 * already carry.
 */

/** Minimal shape needed — any purchase satisfies it structurally. */
export interface PricedItem {
  name: string;
  priceCents: number | null;
  store: string | null;
  /**
   * How much was bought, when the user said. Null is common and fine — it
   * means "one of these", and such entries are only ever compared with other
   * entries that also lack a quantity. See cheaperStoreHints.
   */
  quantity: number | null;
  unit: string | null;
  /**
   * How many packs — the half of the size that kept getting dropped.
   *
   * `quantity` is ONE pack's size, so a four-pack of litre bottles is
   * `quantity: 1, packs: 4` and the litres bought are the product of the two.
   * Optional because most callers legitimately have no count, and `unitPrice`
   * reads an absent one as 1 — which is right for a single bottle and silently
   * wrong for anything else.
   *
   * It was missing from this shape while `quantity` was present, which is worse
   * than both being missing: the type looked like it carried the size, the
   * arithmetic looked like it divided by the size, and a four-pack of milk at
   * €3.56 was read as €3.56 a litre. The card then named the OTHER shop as the
   * bargain — with a precise figure beside it — when this one was four times
   * cheaper per litre.
   *
   * That is the same failure the note on cheaperStoreHints describes, one level
   * further up the pipe. The first time, quantity never reached the helper. The
   * second time it did, and the pack count did not.
   */
  packs?: number | null;
}

export interface StoreSpend {
  /** Store id, or null for items priced without a store set. */
  store: string | null;
  cents: number;
}

/** A purchase with its day: "last" means nothing without one. */
export interface DatedPrice extends PricedItem {
  at: number;
}

export interface CheaperHint {
  name: string;
  cheapStore: string;
  /** What it usually costs there: the middle price, the one the ledger shows. */
  cheapCents: number;
  /** Where it was bought last, and what it cost that time. */
  lastStore: string;
  lastCents: number;
  /**
   * The unit the two figures are PER, or null when they are whole prices.
   *
   * The card must say this. "€1.00 vs €1.20" is a different claim from
   * "€1.00/L vs €1.20/L", and a reader who logged a 2 L bottle needs to know
   * which one they are looking at before they trust it.
   */
  perUnit: string | null;
}

/**
 * Total logged spend grouped by store, biggest first.
 *
 * Quantity is deliberately ignored here, and that is NOT the same oversight as
 * the one fixed below: what you spent at Lidl is what you spent at Lidl,
 * whether it went on one big bottle or four small ones. Normalising by quantity
 * would answer a question nobody asked.
 */
export function spendByStore(items: PricedItem[]): StoreSpend[] {
  const totals = new Map<string | null, number>();
  for (const it of items) {
    if (it.priceCents == null) continue;
    const key = it.store ?? null;
    totals.set(key, (totals.get(key) ?? 0) + it.priceCents);
  }
  return [...totals.entries()]
    .map(([store, cents]) => ({ store, cents }))
    .sort((a, b) => b.cents - a.cents);
}

/**
 * "€1.00 at Aldi, you last paid €1.20" — an item you now pay more for than you
 * would somewhere else you have bought it.
 *
 * ---------------------------------------------------------------------------
 * Against what you paid last, not against the dearest shop there is
 * ---------------------------------------------------------------------------
 *
 * It set the cheapest shop against the dearest one. Somebody who had moved their
 * coffee to Aldi months ago, because it is cheaper there, was told every week
 * that it is cheaper at Aldi than at Rewe. That is not a saving, it is what they
 * are already doing, and the total under "View all" counted it.
 *
 * So a hint needs three things: the last purchase says where and for how much,
 * another shop is the cheapest of all, and its usual price is below what was
 * paid. The usual price is the middle one, as in the ledger the row opens: a
 * single special offer does not make a shop cheap, and one dear jar does not
 * make it expensive.
 *
 * ---------------------------------------------------------------------------
 * Why this compares per unit
 * ---------------------------------------------------------------------------
 *
 * It used to compare raw prices, and quantity never even reached it: the
 * Insights screen mapped the purchase log down to name/price/store and dropped
 * the rest on the way. So one litre at €1.20 beat two litres at €2.00, and the
 * card confidently recommended the shop that was 20% MORE expensive per litre —
 * with a precise-looking figure beside it, which is worse than saying nothing.
 *
 * Every price is now divided by its quantity where there is one, using the same
 * `unitPrice` the price-moves card uses, so the two cards cannot disagree about
 * what a comparison means.
 *
 * ---------------------------------------------------------------------------
 * Buckets, and why an item may be skipped rather than guessed at
 * ---------------------------------------------------------------------------
 *
 * `comparisonBucket` keeps litres away from kilos and — the case that caused
 * the bug — keeps entries WITH a quantity away from entries without one. A bare
 * €2.00 might have been for two litres or for one; there is no way to know, so
 * it is only ever set against other bare prices.
 *
 * That means an item logged both ways can end up with a single shop in each
 * bucket and produce no hint at all. That is the right outcome. The alternative
 * is inventing a quantity for the entry that lacks one, which is exactly how
 * the wrong shop got recommended in the first place.
 *
 * Where an item does have two comparable buckets, each is judged on its own and
 * the bigger saving wins — one hint per item, never two rows about milk.
 */
export function cheaperStoreHints(items: readonly DatedPrice[]): CheaperHint[] {
  interface Group {
    itemKey: string;
    display: string;
    perUnit: string | null;
    stores: Map<string, number[]>;
    last: { at: number; store: string | null; cents: number };
  }
  /**
   * One entry per (item, bucket).
   *
   * `itemKey` is carried in the value rather than parsed back out of the map
   * key. The bucket contains a `|` of its own, so splitting the composite key
   * on the last one recovered "milk|L" instead of "milk" — and an item logged
   * both with and without a quantity produced two rows about milk.
   */
  const groups = new Map<string, Group>();

  for (const it of items) {
    if (it.priceCents == null) continue;
    const display = it.name.trim();
    if (!display) continue;

    // Per-unit where a quantity was given, the whole price where it wasn't.
    // The bucket below guarantees the two kinds never meet.
    const perUnitCents = unitPrice(it);
    // A quantity that is present but unusable — zero, or negative — is
    // malformed rather than absent. Falling back to the whole price would slip
    // it into the per-unit bucket and compare "€1.20 for zero litres" against
    // real per-litre figures, so it is dropped instead.
    if (it.quantity != null && perUnitCents == null) continue;

    const cents = perUnitCents ?? it.priceCents;
    if (!(cents > 0)) continue;

    const itemKey = normalizeKey(display);
    const key = `${itemKey}|${comparisonBucket(it)}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        itemKey,
        display,
        // Label the figures with a unit only when they really are per-unit.
        perUnit: it.quantity != null ? it.unit : null,
        stores: new Map(),
        last: { at: -Infinity, store: null, cents: 0 },
      };
      groups.set(key, group);
    }
    if (it.at > group.last.at) group.last = { at: it.at, store: it.store, cents };
    if (it.store != null) group.stores.set(it.store, [...(group.stores.get(it.store) ?? []), cents]);
  }

  /** Best hint per item, keyed on the item rather than on the bucket. */
  const best = new Map<string, CheaperHint>();

  for (const { itemKey, display, perUnit, stores, last } of groups.values()) {
    // Bought last with no shop on it: "elsewhere" has nowhere to be else than.
    if (last.store == null) continue;

    let cheapStore = last.store;
    let cheapCents = Infinity;
    for (const [store, paid] of stores) {
      const usual = middle(paid);
      // On a tie the shop they already go to wins.
      if (usual < cheapCents || (usual === cheapCents && store === last.store)) {
        cheapCents = usual;
        cheapStore = store;
      }
    }
    // Rounded before they are compared: "€1.00 at Aldi, you last paid €1.00" is
    // what a third of a cent looks like on screen.
    const cheap = Math.round(cheapCents);
    const paid = Math.round(last.cents);
    if (cheapStore === last.store || cheap >= paid) continue;

    const hint: CheaperHint = {
      name: display,
      cheapStore,
      cheapCents: cheap,
      lastStore: last.store,
      lastCents: paid,
      perUnit,
    };

    const existing = best.get(itemKey);
    if (!existing || hint.lastCents - hint.cheapCents > existing.lastCents - existing.cheapCents) {
      best.set(itemKey, hint);
    }
  }

  return [...best.values()].sort(
    (a, b) => b.lastCents - b.cheapCents - (a.lastCents - a.cheapCents),
  );
}
