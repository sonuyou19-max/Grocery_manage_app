import { asUnit, type ItemCategory, type ParsedItem } from '@korb/shared';

import { recallItemDetails } from '@/lib/item-memory';
import { unitFor } from '@/lib/item-unit';
import { buildDeck, buildLapsed, type DeckCard, type StatMap } from '@/lib/pantry-intel';

/**
 * "Build my weekly list" suggestions: every pantry item predicted to be running
 * low (buildDeck: due, most pressing first, and already excluding anything on a
 * list), then the ones this household has stopped buying (buildLapsed). Pure
 * composition of existing intelligence — no new data.
 */

export interface WeeklySuggestion {
  key: string;
  display: string;
  category: ItemCategory;
  lastPurchasedAt: number;
  /** Due, but not bought in a while. Offered at the end, and not ticked. */
  lapsed: boolean;
  quantity: number | null;
  unit: ParsedItem['unit'];
  store: string | null;
}

export function buildWeeklySuggestions(
  stats: StatMap,
  excludeKeys: Set<string>,
  now: number,
): WeeklySuggestion[] {
  const suggest = (c: DeckCard, lapsed: boolean): WeeklySuggestion => {
    const usual = recallItemDetails(c.display);
    return {
      key: c.key,
      display: c.display,
      category: c.category,
      lastPurchasedAt: c.lastPurchasedAt,
      lapsed,
      // No quantity and no store. A suggestion is a reminder that you are due
      // something, not a claim about how much of it you buy or where — and both
      // used to arrive prefilled from the last purchase.
      quantity: null,
      // Your own choice first, then the suggestion — same precedence as the
      // add paths in the groceries store, so an item suggested here and an
      // item typed by hand arrive with the same unit.
      unit: asUnit(usual?.unit) ?? unitFor(c.display, c.category),
      store: null,
    };
  };
  return [
    ...buildDeck(stats, excludeKeys, now).map((c) => suggest(c, false)),
    ...buildLapsed(stats, excludeKeys, now).map((c) => suggest(c, true)),
  ];
}
