/**
 * Do two readings of one receipt say the same thing?
 *
 * The totals catch a digit read wrong. They cannot catch a price put on the
 * wrong product: every figure is real, the sum is right to the cent, and the
 * milk costs what the cheese did. Measured on 56 test receipts, that was every
 * single mistake the shopper was not told about.
 *
 * What does catch it is reading twice. A reader that loses its row loses it
 * somewhere else the next time, so two readings that put every price on the same
 * product are very unlikely to be wrong together. Two that differ say which
 * products to look at again.
 */

export interface AgreeLine {
  raw: string;
  kind: string;
  multiplier?: number | null;
  totalCents: number | null;
}

/** The words of a printed row, without its figures: what makes it that product. */
const wordsOf = (raw: string): string =>
  raw
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/\d+[.,]?\d*\s*(?:kg|g|l|ml|cl|st|stk|szt|x)?\b/gu, ' ')
    .replace(/[^\p{L}]/gu, '');

/** One letter misread is the same product; another product is not. */
function sameProduct(a: string, b: string): boolean {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  if (x === y) return true;
  if (x.length < 3 || y.length < 3) return false;
  const pairs = (s: string) => Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2));
  const rest = pairs(y);
  let shared = 0;
  for (const p of pairs(x)) {
    const at = rest.indexOf(p);
    if (at < 0) continue;
    rest.splice(at, 1);
    shared += 1;
  }
  return (2 * shared) / (x.length + y.length - 2) >= 0.6;
}

const bought = (l: AgreeLine): boolean => l.kind === 'item' && (l.totalCents ?? 1) !== 0;

/** Whether both saw the same products, whatever price they gave each. */
export function sameProducts(a: readonly AgreeLine[], b: readonly AgreeLine[]): boolean {
  const rest = b.filter(bought);
  const mine = a.filter(bought);
  if (mine.length !== rest.length) return false;
  return mine.every((line) => {
    const at = rest.findIndex((o) => sameProduct(o.raw, line.raw));
    if (at >= 0) rest.splice(at, 1);
    return at >= 0;
  });
}

/**
 * The rows of `a` that `b` reads differently: another price, another number of
 * packs, or not there at all. Empty when they agree.
 */
export function differs(a: readonly AgreeLine[], b: readonly AgreeLine[]): number[] {
  const packs = (l: AgreeLine) => (Number.isInteger(l.multiplier ?? 1) ? (l.multiplier ?? 1) : 0);
  const rest = b.filter(bought);
  const out: number[] = [];
  a.forEach((line, i) => {
    if (!bought(line)) return;
    const at = rest.findIndex(
      (o) => o.totalCents === line.totalCents && packs(o) === packs(line) && sameProduct(o.raw, line.raw),
    );
    if (at < 0) out.push(i);
    else rest.splice(at, 1);
  });
  // Something only the other reading saw is a difference too, wherever it goes.
  if (out.length === 0 && rest.length > 0) out.push(-1);
  return out;
}
