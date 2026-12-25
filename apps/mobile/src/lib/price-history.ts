import { unitPriceParts, type Purchase } from './purchase-log';

/** One purchase on the price line. */
export interface PricePoint {
  id: string;
  at: number;
  /** For one kilo, one litre, one piece, or one pack: see PriceHistory.unit. */
  cents: number;
  store: string | null;
}

export interface ShopPrice {
  store: string;
  /** The middle one of what was paid there. */
  cents: number;
  count: number;
}

export interface PriceHistory {
  /** Oldest first. Every point is a price for the same amount. */
  points: PricePoint[];
  /** What `cents` buys: 'kg', 'l', 'pcs'. Null for a pack of unknown size. */
  unit: string | null;
  /** Cheapest first. Purchases with no shop on them are in the line, not here. */
  shops: ShopPrice[];
  /** Priced purchases that could not be put on the same line. */
  leftOut: number;
}

/** The middle price: one special offer or one dear jar does not move it. */
export const middle = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

/**
 * What one thing has cost, as prices that can honestly be drawn on one line.
 *
 * Half a kilo at 2,49 and a kilo at 3,99 are 4,98 and 3,99 a kilo, and a line
 * through 2,49 and 3,99 would have it getting dearer. So every price is taken for
 * the same amount, and what was measured some other way, or not at all, is left
 * off the line and counted. The measure most purchases have wins, and between two
 * equals the one used last.
 */
export function priceHistory(purchases: readonly Purchase[]): PriceHistory {
  const kinds = new Map<string, { unit: string | null; points: PricePoint[]; last: number }>();
  let priced = 0;
  for (const p of purchases) {
    if (p.priceCents == null || p.priceCents <= 0) continue;
    priced += 1;
    const each = unitPriceParts(p);
    const packs = p.packs != null && p.packs > 0 ? p.packs : 1;
    const unit = each?.unit ?? null;
    const cents = each?.cents ?? Math.round(p.priceCents / packs);
    const key = unit ?? 'pack';
    const kind = kinds.get(key) ?? { unit, points: [], last: 0 };
    kind.points.push({ id: p.id, at: p.at, cents, store: p.store });
    kind.last = Math.max(kind.last, p.at);
    kinds.set(key, kind);
  }

  const best = [...kinds.values()].sort((a, b) => b.points.length - a.points.length || b.last - a.last)[0];
  if (!best) return { points: [], unit: null, shops: [], leftOut: 0 };

  const points = best.points.sort((a, b) => a.at - b.at);
  const byShop = new Map<string, number[]>();
  for (const p of points) {
    if (!p.store) continue;
    byShop.set(p.store, [...(byShop.get(p.store) ?? []), p.cents]);
  }
  const shops = [...byShop]
    .map(([store, cents]) => ({ store, cents: middle(cents), count: cents.length }))
    .sort((a, b) => a.cents - b.cents || b.count - a.count);

  return { points, unit: best.unit, shops, leftOut: priced - points.length };
}

/** The shop to name as cheapest, or null when there is nothing to choose
 *  between: one shop, or two that ask the same. */
export function cheapestShop(shops: readonly ShopPrice[]): string | null {
  return shops.length > 1 && shops[0].cents < shops[1].cents ? shops[0].store : null;
}
