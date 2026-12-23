/**
 * What a till prints, turned into what was bought.
 *
 * The reader copies the paper row by row, which is its whole job. Some rows are
 * not purchases even though they carry money, and some purchases have lost
 * theirs:
 *
 *     KAFFEE              2,38        an item, taken back two rows later
 *     STORNO KAFFEE      -2,38
 *     JOGURT             10,00        an item, its reduction, and what is left
 *     OPUST              -2,02
 *                         7,98
 *     BUTTER             (smudge)     a price nobody can read
 *
 * Everything here is arithmetic on numbers already read. Nothing is asked of a
 * model, and nothing is changed that the printed total contradicts.
 */

import { foldContinuations, realign } from './receipt-reconcile.ts';

type Kind = 'item' | 'deposit' | 'discount' | 'rounding' | 'other';

export interface TidyLine {
  raw: string;
  kind: Kind;
  multiplier: number | null;
  multiplierDp: number | null;
  unit?: string | null;
  unitPriceCents: number | null;
  unitPriceDp: number | null;
  totalCents: number | null;
  packSize?: number | null;
  packUnit?: string | null;
  /**
   * Where the money came from, when it was not simply read.
   *
   * `unread`: the price is not legible, and totalCents is 0 because the shape
   * needs a number. It must never be saved as a price.
   * `derived`: worked out from the quantity and unit price, or from the total.
   */
  amount?: 'unread' | 'derived';
}

export interface TidyTotals {
  goodsCents: number | null;
  paidCents: number | null;
}

const cents = (n: number): number => Math.sign(n) * Math.round(Math.abs(n));
const isWhole = (n: number): boolean => Math.abs(n - Math.round(n)) < 1e-6;
const COUNTED: readonly Kind[] = ['item', 'deposit', 'discount', 'rounding'];
const counts = (l: TidyLine): boolean => COUNTED.includes(l.kind);
const sumOf = (lines: readonly TidyLine[]): number =>
  cents(lines.reduce((n, l) => n + (counts(l) ? (l.totalCents ?? 0) : 0), 0));

/**
 * An amount as the reader may write it: 238, "238", "2,38", "1.234,56", "7,99-".
 *
 * A string with decimals is the printed figure in whole money, so it is scaled
 * to cents. Anything that is not an amount is null: a row whose price cannot be
 * read is still a row, and dropping it hid that something had been bought.
 */
export function readCents(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.replace(/[€$£\s]|eur|pln|zł/gi, '');
  const m = /^([-+]?)(\d[\d.,]*?)(-?)$/.exec(text);
  if (!m) return null;
  const sign = m[1] === '-' || m[3] === '-' ? -1 : 1;
  const digits = m[2]!;
  const tail = /[.,](\d{1,2})$/.exec(digits);
  if (!tail) return sign * Number(digits.replace(/[.,]/g, ''));
  const whole = digits.slice(0, tail.index).replace(/[.,]/g, '');
  return sign * (Number(whole) * 100 + Number(tail[1]!.padEnd(2, '0')));
}

/** A quantity, or a unit price in whole money: "1,082" is 1.082, never 1082. */
function readDecimal(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(typeof value === 'string' ? value.trim().replace(',', '.') : value);
  return Number.isFinite(n) ? n : null;
}
export const readQuantity = readDecimal;

/** A unit price in cents, keeping every decimal: 88.7, "88.7" and "0,887". */
export function readUnitCents(value: unknown): number | null {
  const n = readDecimal(value);
  // Only a comma says the text is the printed figure. "88.7" is already cents.
  return n != null && typeof value === 'string' && value.includes(',') ? Number((n * 100).toFixed(4)) : n;
}

/**
 * A whole answer written in euros instead of cents.
 *
 * Totals are whole cents by definition, so 2.38 can only be two euros
 * thirty-eight. Scaled together and only when most rows say so, because 8,00
 * arrives as a bare 8 and is indistinguishable on its own. Unit prices are left
 * out of the evidence: those really do have fractions of a cent.
 */
export function inCents<T extends TidyLine>(
  lines: readonly T[],
  totals: TidyTotals,
): { lines: T[]; scale: 1 | 100 } {
  const amounts = [...lines.map((l) => l.totalCents), totals.goodsCents, totals.paidCents].filter(
    (n): n is number => n != null && n !== 0,
  );
  const broken = amounts.filter((n) => !isWhole(n)).length;
  const scale = broken > 0 && broken * 2 >= amounts.length ? 100 : 1;
  return {
    scale,
    lines: lines.map((l) => {
      if (scale === 1) return { ...l, totalCents: oneInCents(l) };
      const unit = l.unitPriceCents == null ? null : Number((l.unitPriceCents * 100).toFixed(4));
      return { ...l, totalCents: l.totalCents == null ? null : cents(l.totalCents * 100), unitPriceCents: unit };
    }),
  };
}

/** The same slip on a single row, where the row's own arithmetic may settle it. */
function oneInCents(l: TidyLine): number | null {
  const n = l.totalCents;
  if (n == null || isWhole(n)) return n == null ? null : cents(n);
  const product = l.multiplier != null && l.unitPriceCents ? l.multiplier * l.unitPriceCents : null;
  const asRead = product != null && Math.abs(product - Math.abs(n)) < Math.abs(product - Math.abs(n * 100));
  return asRead || !isWhole(n * 100) ? cents(n) : cents(n * 100);
}

/** "X6", "10ER", "12 ST", "6P": how many are in one pack, never leading the row. */
const PACK_OF =
  /(?<=\S\s*)(?:\bx\s?(\d+)|\b(\d+)\s?(?:er|st|stk|stuks?|p|pk|pack|pz|pcs|pi[eè]ces|szt|ud|uds))\b(?!\s*[x×*])/iu;

/**
 * Six bottles in one pack, read as six packs.
 *
 * "EAU MINERALE X6  3,30" came back as a quantity of 6. The money is right, so
 * nothing adds up wrong and nobody is asked: the pantry simply gains six packs
 * where one was bought. The name's own number is a count of packs only when the
 * paper prints a price for each, and then there is a unit price to say so.
 *
 * And "pcs" beside a quantity is a count, not a weight.
 */
function countPacks<T extends TidyLine>(l: T): T {
  if (l.kind !== 'item') return l;
  const line = l.unit === 'pcs' ? { ...l, unit: null } : l;
  if (line.unit || line.multiplier == null || line.multiplier <= 1 || line.unitPriceCents) return line;
  const m = PACK_OF.exec(line.raw);
  // "HUEVOS L 12" says it without a word. Below four it could be a real quantity.
  const bare = line.multiplier >= 4 ? /\p{L}\s+(\d+)\s*$/u.exec(line.raw)?.[1] : undefined;
  if (Number(m?.[1] ?? m?.[2] ?? bare) !== line.multiplier) return line;
  const size = line.packSize && line.packSize > 1 ? null : { packSize: line.multiplier, packUnit: 'pcs' };
  return { ...line, multiplier: 1, multiplierDp: 0, ...size };
}

/**
 * "2 x 3,52" written beside the butter at 0,68 when the milk next to it cost 7,04.
 *
 * A quantity that does not come to its own row's price and does come, to the
 * cent, to exactly one neighbour's was read off that neighbour's row.
 */
function returnQuantities<T extends TidyLine>(lines: readonly T[]): T[] {
  const out = lines.map((l) => ({ ...l }));
  out.forEach((l, i) => {
    if (l.kind !== 'item' || !l.totalCents || l.multiplier == null || !l.unitPriceCents) return;
    const product = l.multiplier * l.unitPriceCents;
    const comesTo = (n: number | null) => n != null && Math.abs(product - n) <= 1;
    if (comesTo(l.totalCents)) return;
    const [host, other] = [out[i - 1], out[i + 1]].filter(
      (n) => n?.kind === 'item' && comesTo(n.totalCents) && !n.unitPriceCents && (n.multiplier ?? 1) === 1,
    );
    if (!host || other) return;
    const { multiplier, multiplierDp, unit, unitPriceCents, unitPriceDp } = l;
    Object.assign(host, { multiplier, multiplierDp, unit, unitPriceCents, unitPriceDp });
    Object.assign(l, { multiplier: null, multiplierDp: null, unit: null, unitPriceCents: null, unitPriceDp: null });
  });
  return out;
}

const VOID = /\b(storno|stornier\w*|annul\w*|void\w*|correctie|korrektur|anulad\w*|anulaci\w*|anulowan\w*)\b/i;
const DEPOSIT = /pfand|leergut|statiegeld|leeggoed|vidange|consign|kaucj|emballage|envase/i;
const PRINTED_MINUS = /-\s*\d+[.,]\d{2}(?!\d)|\d+[.,]\d{2}\s*-(?!\s*\d)/;

/** The words of a row, without its numbers or the word that cancels it. */
const nameOf = (raw: string): string =>
  (raw.replace(VOID, ' ').toLowerCase().match(/\p{L}{2,}/gu) ?? []).join(' ');

/**
 * An item taken back off the receipt takes its first printing with it.
 *
 * Both rows were saved as purchases, one of them for a negative price. Matched
 * on the name as well as the money, unless the row says in words that it is a
 * cancellation: two unrelated things can cost the same.
 */
function dropVoided<T extends TidyLine>(lines: readonly T[]): T[] {
  const out: T[] = [];
  for (const line of lines) {
    const back = line.totalCents;
    const isVoid = VOID.test(line.raw);
    const smudged = back == null && isVoid;
    if ((back == null || back >= 0 || !(isVoid || line.kind === 'item')) && !smudged) {
      out.push(line);
      continue;
    }
    if (DEPOSIT.test(line.raw)) {
      out.push(line);
      continue;
    }
    const name = nameOf(line.raw);
    const find = (test: (l: T) => boolean): number => {
      for (let i = out.length - 1; i >= 0; i -= 1) {
        const l = out[i]!;
        if (l.kind === 'item' && test(l)) return i;
      }
      return -1;
    };
    const same = (l: T) => name !== '' && nameOf(l.raw) === name;
    if (back == null) {
      // The word and the name are enough, unless only some of several came back.
      const at = find((l) => same(l) && !(isWhole(l.multiplier ?? 1) && (l.multiplier ?? 1) > 1));
      if (at >= 0) out.splice(at, 1);
      else out.push(line);
      continue;
    }
    let at = find((l) => l.totalCents === -back && same(l));
    // Its own price may be the smudged one. The cancellation says what it was.
    if (at < 0) at = find((l) => l.totalCents == null && same(l));
    if (at < 0 && isVoid) at = find((l) => l.totalCents === -back);
    if (at >= 0) {
      out.splice(at, 1);
      continue;
    }
    // One of several taken back: "2 x KAFFEE 4,76" and then "STORNO KAFFEE -2,38".
    at = find((l) => l.totalCents != null && l.totalCents > -back && same(l));
    if (at < 0) {
      out.push(line);
      continue;
    }
    const host = { ...out[at]!, totalCents: out[at]!.totalCents! + back };
    const packs = host.unitPriceCents ? host.totalCents / host.unitPriceCents : null;
    if (host.multiplier != null && packs != null && isWhole(packs) && packs >= 1) {
      host.multiplier = packs;
    } else if (host.multiplier !== 1 || host.unitPriceCents != null) {
      host.multiplier = null;
      host.unit = null;
      host.unitPriceCents = null;
    }
    out[at] = host;
  }
  return out;
}

/**
 * A minus lost, and a reduction mistaken for a product.
 *
 * "KORTING 0,50-" read without its sign ADDS fifty cents. A reduction is
 * negative whatever its row says, so the sign is put back, unless the receipt
 * already comes to its printed total the way it was read.
 */
function settleSigns<T extends TidyLine>(lines: readonly T[], totals: TidyTotals): T[] {
  const kinds = lines.map((l) =>
    l.kind === 'item' && l.totalCents != null && l.totalCents < 0
      ? { ...l, kind: (DEPOSIT.test(l.raw) ? 'deposit' : 'discount') as Kind }
      : l,
  );
  if (totals.paidCents != null && sumOf(kinds) === cents(totals.paidCents)) return kinds;
  return kinds.map((l) => {
    if (l.totalCents == null || l.totalCents <= 0) return l;
    const reduces = l.kind === 'discount' || (l.kind === 'deposit' && PRINTED_MINUS.test(l.raw));
    return reduces ? { ...l, totalCents: -l.totalCents } : l;
  });
}

/**
 * A row with money and no name, repeating what the rows above come to.
 *
 * Polish tills print the price after the reduction on a row of its own. Read as
 * an item it is the same yoghurt a second time. Dropped only when it equals the
 * item above with its reductions, or everything so far. When the item's own price
 * is the smudged one, this row is what gives it back.
 */
function dropRestated<T extends TidyLine>(lines: readonly T[]): T[] {
  const out: T[] = [];
  for (const line of lines) {
    if (line.kind === 'item' && line.totalCents !== 0 && !/\p{L}{2,}/u.test(line.raw)) {
      let net = 0;
      let cut = false;
      let host = -1;
      for (let i = out.length - 1; i >= 0 && host < 0; i -= 1) {
        const l = out[i]!;
        net += l.totalCents ?? 0;
        if (l.kind === 'discount') cut = true;
        if (l.kind === 'item') host = i;
      }
      // Smudged itself, it says nothing, and a row without a name is no product.
      if (line.totalCents == null) {
        if (!cut) out.push(line);
        continue;
      }
      if (cut && host >= 0 && out[host]!.totalCents == null) {
        out[host] = { ...out[host]!, totalCents: cents(line.totalCents - net) };
        continue;
      }
      if ((cut && cents(net) === line.totalCents) || (out.length > 1 && sumOf(out) === line.totalCents)) {
        continue;
      }
    }
    out.push(line);
  }
  return out;
}

/**
 * A price that could not be read, worked out when the paper leaves one answer.
 *
 * First from the row itself: "2 x 1,19" is 2,38 however smudged the column is.
 * Then, when a SINGLE row is missing, from the total: it is what the others do
 * not account for. Two missing rows have no single answer, and nor does one that
 * the subtotal and the total disagree about, so those stay unread. Nothing left
 * over is an answer too: products cannot cancel each other out, so they were free.
 */
export function fillPrices<T extends TidyLine>(lines: readonly T[], totals: TidyTotals): T[] {
  const paid = totals.paidCents == null ? null : cents(totals.paidCents);
  // Forgotten first, so running this again after a correction starts from what
  // was read rather than from an answer worked out against the old numbers.
  const out = lines.map((l): T => (l.amount ? { ...l, totalCents: null, amount: undefined } : { ...l }));

  const settled = paid != null && out.every((l) => l.totalCents != null) && sumOf(out) === paid;
  for (const l of out) {
    if (l.totalCents || settled || l.kind !== 'item') continue;
    if (l.multiplier == null || !l.unitPriceCents) continue;
    l.totalCents = cents(l.multiplier * l.unitPriceCents);
    l.amount = 'derived';
  }

  const missing = out.filter((l) => l.totalCents == null && counts(l));
  const [only] = missing;
  const products = missing.every((l) => l.kind === 'item' && !VOID.test(l.raw));
  if (paid != null && missing.length > 0 && products && sumOf(out) === paid) {
    for (const l of missing) l.totalCents = 0;
    return out;
  }
  if (only && missing.length === 1 && paid != null) {
    const rest = paid - sumOf(out);
    const plausible = only.kind === 'item' ? rest > 0 : only.kind === 'discount' ? rest < 0 : rest !== 0;
    if (plausible && subtotalAllows(out, only, rest, totals.goodsCents)) {
      only.totalCents = rest;
      only.amount = 'derived';
    }
  }

  return out.map((l) =>
    l.totalCents == null ? { ...l, totalCents: 0, ...(counts(l) ? { amount: 'unread' } : null) } : l,
  );
}

/** Does the printed subtotal agree with the price the total left over? */
function subtotalAllows(
  lines: readonly TidyLine[],
  only: TidyLine,
  rest: number,
  goodsCents: number | null,
): boolean {
  if (goodsCents == null) return true;
  const value = (l: TidyLine) => (l === only ? rest : (l.totalCents ?? 0));
  let running = lines.reduce((n, l) => n + (l.kind === 'item' ? value(l) : 0), 0);
  if (cents(running) === cents(goodsCents)) return true;
  for (const l of lines) {
    if (l.kind === 'item' || !counts(l)) continue;
    running += value(l);
    if (cents(running) === cents(goodsCents)) return true;
  }
  return false;
}

/** Every amount as a number, once `amount` says which of them are not prices. */
export type Priced<L> = Omit<L, 'totalCents' | 'amount'> & {
  totalCents: number;
  amount?: TidyLine['amount'];
};
export const priced = <L extends TidyLine>(lines: readonly L[]): Priced<L>[] =>
  lines.map((l) => ({ ...l, totalCents: l.totalCents ?? 0 }));

/**
 * The rows that are purchases and money, with every price that can be known.
 *
 * Every reading passes through here, the first and the second alike. The second
 * used to skip the joining, so a receipt read twice came back with its
 * measurement rows as products again, and usually lost to the first for it.
 */
export function tidyReceipt<
  L extends TidyLine,
  R extends TidyTotals & { savedCents: number | null; lines: readonly L[] },
>(read: R): Omit<R, 'lines'> & { lines: Priced<L>[] } {
  const { lines, scale } = inCents(read.lines, read);
  const whole = (n: number | null) => (n == null ? null : cents(n * scale));
  const totals = {
    goodsCents: whole(read.goodsCents),
    paidCents: whole(read.paidCents),
    savedCents: whole(read.savedCents),
  };
  const joined = returnQuantities(foldContinuations(realign(lines.map(countPacks))));
  const signed = settleSigns(dropVoided(joined), totals);
  return { ...read, ...totals, lines: priced(fillPrices(dropRestated(signed), totals)) };
}
