import type { ReceiptSummary } from './receipt-archive';

/** One month of the archive, and what the receipts in it come to. */
export interface ReceiptMonth {
  /** `2026-12`, or `undated` for paper whose date nobody could read. */
  key: string;
  /** Any moment inside the month, for its name. Null when undated. */
  at: number | null;
  receipts: ReceiptSummary[];
  /** One sum per money, the household's own first. Never added across. */
  totals: { currency: string; cents: number }[];
}

/**
 * The archive by the month the shopping was done in, in the order it came.
 *
 * `full` says the list was cut off at its limit: the oldest month may then have
 * receipts that were not read, so it is given no total rather than one that is
 * too low. A receipt with no total counts in its month and adds nothing.
 */
export function byMonth(receipts: readonly ReceiptSummary[], own: string, full = false): ReceiptMonth[] {
  const months = new Map<string, ReceiptMonth>();
  for (const r of receipts) {
    const d = r.purchasedAt == null ? null : new Date(r.purchasedAt);
    const key = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : 'undated';
    let month = months.get(key);
    if (!month) months.set(key, (month = { key, at: r.purchasedAt, receipts: [], totals: [] }));
    month.receipts.push(r);
    if (r.totalCents == null) continue;
    const sum = month.totals.find((x) => x.currency === r.currency);
    if (sum) sum.cents += r.totalCents;
    else month.totals.push({ currency: r.currency, cents: r.totalCents });
  }
  const all = [...months.values()];
  for (const m of all) {
    m.totals.sort((a, b) => Number(b.currency === own) - Number(a.currency === own) || b.cents - a.cents);
  }
  if (full && all.length) all[all.length - 1].totals = [];
  return all;
}
