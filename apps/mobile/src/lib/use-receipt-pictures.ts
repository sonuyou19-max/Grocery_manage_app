import { useMemo } from 'react';

import { pictureFor } from '@/lib/item-picture';
import { usePantryIntel } from '@/store/pantry-intel';

const NONE: readonly string[] = [];

/**
 * What was on each receipt, as pictures, dearest first.
 *
 * Out of the purchase log that is already on the phone, so the archive draws the
 * goods without asking for a single scan. A receipt older than the log goes back
 * has none, and says so by having none.
 */
export function useReceiptPictures(most: number): (receiptId: string) => readonly string[] {
  const { purchases } = usePantryIntel();
  const found = useMemo(() => {
    const byReceipt = new Map<string, { slug: string; cents: number }[]>();
    for (const p of purchases) {
      if (!p.receiptId) continue;
      const slug = pictureFor(p.name, p.category ?? 'other');
      if (!slug) continue;
      const seen = byReceipt.get(p.receiptId) ?? [];
      if (!seen.some((x) => x.slug === slug)) seen.push({ slug, cents: p.priceCents ?? 0 });
      byReceipt.set(p.receiptId, seen);
    }
    return new Map(
      [...byReceipt].map(([id, all]) => [
        id,
        all.sort((a, b) => b.cents - a.cents).slice(0, most).map((x) => x.slug),
      ]),
    );
  }, [purchases, most]);
  return (id) => found.get(id) ?? NONE;
}
