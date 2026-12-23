/**
 * Does the parse agree with the paper?
 *
 * ---------------------------------------------------------------------------
 * Why this exists at all
 * ---------------------------------------------------------------------------
 *
 * Receipt scanning writes money into the price history, and there is no way to
 * assert that a language model read a photo correctly. Prose can be checked by
 * a person; a column of numbers cannot, because nobody re-adds their shopping.
 *
 * But a receipt is a document that checks itself. It prints its own total, and
 * usually its own article count, and every line prints the two factors of its
 * own product. So the model's output can be tested against numbers the model
 * also had to read — and a misreading has to be consistent across all of them
 * to survive, which is a much higher bar than being individually plausible.
 *
 * Five real receipts from three countries — Carrefour BE, a Leuven independent,
 * Colruyt, Kaufland DE, Aldi Süd — all reconcile to the cent under these rules,
 * with no per-chain special cases. See scripts/check-receipt.
 *
 * ---------------------------------------------------------------------------
 * What is checked, and what each one catches
 * ---------------------------------------------------------------------------
 *
 *   LINE     multiplier × unitPrice = lineTotal
 *            Catches a misread digit in either factor, and — more valuably —
 *            catches the multiplier being classified as the wrong KIND. A
 *            weight read as a pack count fails its own arithmetic.
 *
 *   GOODS    Σ positive item lines = the printed goods subtotal
 *            Catches a line missed entirely, or one invented.
 *
 *   PAID     goods + deposits + discounts + rounding = the amount paid
 *            Catches an adjustment misread or missed. Separate from GOODS so a
 *            failure says WHERE it is: goods right and paid wrong means the
 *            items were read correctly and a discount was not.
 *
 *   COUNT    the printed article count, read either as units or as lines
 *            Optional — two of five receipts print it, and they disagree about
 *            what it counts, so both readings are accepted. Weaker than one
 *            rule, and still the check that catches a line double-counted
 *            across two overlapping photos when the duplicate is too cheap to
 *            move the money noticeably.
 */

/** What a line multiplier means. See classify() for how the two are told apart. */
export type Multiplier = 'count' | 'measure';

export type LineKind = 'item' | 'deposit' | 'discount' | 'rounding' | 'other';

export interface ReceiptLine {
  /** Exactly as printed, for the review sheet. Never shown alone. */
  raw: string;
  kind: LineKind;
  /**
   * How many, or how much. A count for packs, a measure for weight or volume.
   * Null where the receipt prints none, which means one — Kaufland prints no
   * quantity column at all.
   */
  multiplier: number | null;
  multiplierKind: Multiplier;
  /**
   * Decimal places the multiplier was PRINTED to, which is not the precision it
   * was computed at. An independent in Leuven prints `0,49 x` for a weight of
   * 0,488 kg — so `0.49 × 8,95` misses the printed line total by 1.5 cents, and
   * a flat tolerance would reject a perfectly good line. Null when absent.
   */
  multiplierDp: number | null;
  /** Per pack, or per kg. Null where the receipt prints only a total. */
  unitPriceCents: number | null;
  unitPriceDp: number | null;
  /** The line's own money, as printed. Negative for discounts and returns. */
  totalCents: number;
}

export interface ReceiptTotals {
  /** The printed subtotal for goods, before adjustments. Null when absent. */
  goodsCents: number | null;
  /** What was actually paid. The authority; every other figure is a check. */
  paidCents: number | null;
  /** The printed article count, where the receipt prints one. */
  articleCount: number | null;
  /**
   * What the receipt says the shopper SAVED — "Uw voordeel", "Votre avantage",
   * "Ihre Ersparnis". Null when absent, which is most receipts.
   *
   * A summary, never an adjustment. It is the reductions already taken off
   * above, added up again for the shopper's benefit, so subtracting it would
   * take every discount twice — which is the exact fault doubledDiscountsIn
   * exists to undo when the same block arrives as a LINE. Held here only so the
   * discount lines have something to be checked against.
   */
  savedCents: number | null;
}

/**
 * Which check failed, for callers that must branch on it.
 *
 * `line` — a line's own multiplier × unit price ≠ its total.
 * `goods` — the item lines do not add up to the printed goods subtotal.
 * `paid`  — everything together does not add up to what was paid.
 * `count` — the article count disagrees with both ways of counting.
 * `saved` — the discount lines do not add up to the printed savings total.
 */
export type ProblemCode = 'line' | 'goods' | 'paid' | 'count' | 'saved';

/**
 * A weighed item printed over two lines, put back together.
 *
 * ---------------------------------------------------------------------------
 * What the paper does
 * ---------------------------------------------------------------------------
 *
 * Colruyt prints a weighed line whole — name, weight, kg, price per kg, total,
 * all on one row. Carrefour does not. It prints the product and its money on
 * one row and the measurement underneath:
 *
 *     TOMATE(S)                        1,80
 *       0,602 kg x 2,99 EUR/kg
 *
 * The extractor is told to transcribe everything it sees exactly once per
 * PRINTING, and that second row is a printing. So it comes back as a line of
 * its own: a product called "0,602 KG", costing nothing.
 *
 * Three of them reached a review sheet as items to import. Nothing about that
 * is random — the same layout produces the same result every time, because the
 * instruction and the paper are each unambiguous and disagree with one another.
 *
 * ---------------------------------------------------------------------------
 * Why the fix is here and not in the prompt
 * ---------------------------------------------------------------------------
 *
 * The prompt is worth improving too, and it has been. But an instruction is a
 * hope: it makes the fault rarer without making it impossible, and this fault
 * puts invented rows in front of somebody about to press Import.
 *
 * A continuation line is mechanically recognisable and does not need reading:
 * its total is EXACTLY zero and its raw text is nothing but a quantity. A
 * product that costs nothing and is named after its own weight is not a
 * product. So it is folded rather than trusted — and folded rather than merely
 * dropped, because the measurement on it is the one the row above is missing.
 */
const QUANTITY_ONLY = /^\s*\d+(?:[.,]\d+)?\s*(kg|g|l|ml|cl)\b/i;

/**
 * The same phantom row, on tills that print it ABOVE the name and charge for it.
 *
 * ---------------------------------------------------------------------------
 * The receipt that broke the rule above
 * ---------------------------------------------------------------------------
 *
 * ALDI Leuven, 14-09-2026:
 *
 *     COCA-COLA REGULAR 1L         1,79
 *       0,762 kg x 1,15 EUR/kg
 *     BANAAN LOS                   0,88
 *
 * The measurement belongs to the line BELOW it, and both of the signals the
 * rule above depends on are absent. It is not free — the extractor read the
 * 0,88 onto it as well as onto BANAAN LOS — and there is no host above it to
 * fold into, only an unrelated bottle of Coke. So the bananas were imported
 * twice and the sheet reported being 0,88 over what was paid, which is exactly
 * the weight of the row that should not have existed.
 *
 * ---------------------------------------------------------------------------
 * Why this is a second pattern rather than a loosened one
 * ---------------------------------------------------------------------------
 *
 * Dropping the zero-total condition from QUANTITY_ONLY would catch this row and
 * eat real products with it: that pattern is anchored only at the start, so
 * "1 kg zak aardappelen" satisfies it, and the zero is what has been keeping
 * that bag of potatoes on the receipt.
 *
 * This one is anchored at BOTH ends and describes a row that is nothing but
 * arithmetic — a quantity, optionally a unit, a times sign, a price. No product
 * name can survive it, because a name is letters and there is nowhere in the
 * pattern for letters to go. That makes the total irrelevant: whatever money
 * was printed or misread onto a row like this, the row is a measurement of the
 * item beside it and never an item of its own.
 */
const MEASURED_ROW =
  /^\s*\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|cl)?\s*[x×*@]\s*[€$£]?\s*\d+(?:[.,]\d+)?\s*(?:€|eur)?\s*(?:\/\s*(?:kg|g|l|ml|cl|st|stuk))?\s*[€$£]?\s*$/i;

/**
 * Every word a till prints on a row that only measures the item beside it.
 *
 * MEASURED_ROW knows one spelling, "0,762 kg x 1,15 EUR/kg". Tills also print
 * "2 Stk x 1,19", "4 szt. x 2,49", "Menge 2 x 1,19 EUR" and, in Spain and
 * Italy, "1,082 kg 2,19 €/kg 2,37" with the money on the measuring row. Each of
 * those was offered for import as a product of its own.
 *
 * So the test is the other way round: take the numbers and these words away,
 * and if any word is left the row names something and is a product.
 */
const MEASURE_WORDS = new Set(
  (
    'kg g gr l lt ml cl x a à je per par al pro ' +
    'st stk stck stück stuck stuk stuks pz pcs pc pce pza szt op ud uds un unid ' +
    'pièce pièces piece pieces menge anzahl aantal qty qté quantité cant cantidad ilość ilosc qta quantità ' +
    'eur euro pln zł zl chf gbp ' +
    'gewicht gewogen poids peso waga netto handeingabe handwaage waage ebon e bon'
  ).split(' '),
);
const TIMES = /\d\s*(?:\p{L}+\.?)?\s*[x×*@à]\s*[€$£]?\s*\d/iu;
const PER_UNIT = /\/\s*(?:kg|g|l|lt|ml|cl|st|stk|stuk|pz|ud|szt)\b/i;

function onlyMeasures(raw: string): boolean {
  if (!/\d/.test(raw)) return false;
  const words = raw.toLowerCase().normalize('NFC').match(/\p{L}+/gu) ?? [];
  return words.every((w) => MEASURE_WORDS.has(w));
}

/** A quantity AND a price: worth folding whatever money ended up on it. */
const isMeasuredRow = (raw: string): boolean =>
  MEASURED_ROW.test(raw) || (onlyMeasures(raw) && (TIMES.test(raw) || PER_UNIT.test(raw)));

/** A quantity alone, which only counts when the row costs nothing. */
const isQuantityRow = (raw: string): boolean =>
  QUANTITY_ONLY.test(raw) || (onlyMeasures(raw) && /\p{L}/u.test(raw));

/**
 * Generic over the line, because it runs on the RICH one.
 *
 * The phantom rows have to leave the response, not just the arithmetic — the
 * review sheet is what the shopper reads, and a row removed from the checks but
 * left on the screen is the same three invented products with the totals now
 * agreeing about them. So this folds the extractor's own line shape, which
 * carries the name and the aisle as well, and the reconciler's narrower one is
 * derived from the result afterwards.
 */
interface Foldable {
  raw: string;
  multiplier: number | null;
  multiplierDp: number | null;
  unit?: string | null;
  unitPriceCents: number | null;
  unitPriceDp: number | null;
  /** Null when the price was not legible. Never guessed, and not the same as 0. */
  totalCents: number | null;
}

/** Quantity times unit price, in whole cents, when the row prints both. */
const productOf = (l: Foldable): number | null =>
  l.multiplier != null && l.unitPriceCents != null
    ? Math.round(l.multiplier * l.unitPriceCents)
    : null;

/*
 * What the measurement row was holding, moved onto the row that is the product.
 *
 * Which multiplier wins is decided by ARITHMETIC.
 *
 * The obvious rule — take the weight only if the host has none — is wrong on
 * the Carrefour receipt this was written for:
 *
 *     BULK LOOK            1   8,99    1,35
 *     0,150 Kg
 *
 * That leading 1 is the ARTICLE COUNT, not a quantity: every weighed line
 * carries it, and the price beside it is per kilo. So the host arrives with
 * multiplier 1 already set, the null test never fires, and the row is dropped
 * while its weight is thrown away — leaving a line claiming one article at 8,99
 * that cost 1,35. Tidier than the phantom row, and just as wrong.
 *
 * The receipt settles it without anyone guessing. 0,150 x 8,99 is 1,35 and
 * 1 x 8,99 is not, so the weight is the multiplier that makes the line true.
 * Adopted only when it fits BETTER, which is what stops this from damaging a
 * host that was already right.
 *
 * The price may be printed on either row — beside the name on some tills, under
 * it on others — so the comparison uses whichever row has one.
 */
function absorb<T extends Foldable>(host: T, row: T): void {
  /*
   * The name on one row and the money on the next:
   *
   *     PLATANO
   *       1,082 kg   2,19 €/kg      2,37
   *
   * The money moves with the measurement, or the bananas arrive costing nothing
   * beside a product called "1,082 kg". An unreadable amount moves too: the
   * item then has a price nobody could read, which is not a price of nothing.
   */
  if (!host.totalCents && (row.totalCents || row.totalCents == null)) {
    host.totalCents = row.totalCents;
  }

  /*
   * The row's own quantity and price make the money on the item. Taken whole,
   * because a reader that writes "1 at 2,38" on the name row has a row that
   * already multiplies out, and the 2 would lose to it below.
   */
  const product = productOf(row);
  if (
    product != null &&
    (!host.totalCents || Math.abs(product - Math.abs(host.totalCents)) <= 1) &&
    (host.multiplier ?? 1) === 1
  ) {
    host.multiplier = row.multiplier;
    host.multiplierDp = row.multiplierDp;
    if (row.unit != null) host.unit = row.unit;
    host.unitPriceCents = row.unitPriceCents;
    host.unitPriceDp = row.unitPriceDp;
    return;
  }

  const price = host.unitPriceCents ?? row.unitPriceCents;
  const fits = (m: number | null) =>
    price == null || m == null ? Infinity : Math.abs(m * price - (host.totalCents ?? 0));
  const better =
    price != null && row.multiplier != null
      ? fits(row.multiplier) < fits(host.multiplier ?? 1)
      : host.multiplier == null;

  if (better && row.multiplier != null) {
    host.multiplier = row.multiplier;
    host.multiplierDp = row.multiplierDp;
    /*
     * The unit travels with the number because it is what says the number is a
     * WEIGHT: downstream, a multiplier with no unit and no fraction reads as a
     * count of packs, so moving 0,602 across without its "kg" would turn six
     * hundred grams of tomatoes into a line judged by a tolerance built for
     * whole articles.
     */
    if (row.unit != null) host.unit = row.unit;
  }
  if (host.unitPriceCents == null && row.unitPriceCents != null) {
    host.unitPriceCents = row.unitPriceCents;
    host.unitPriceDp = row.unitPriceDp;
  }
}

/**
 * Which neighbour a measurement row belongs to.
 *
 * Asked only for MEASURED_ROW, which can be printed on either side of its name,
 * so the direction cannot be assumed the way it can for a trailing free row.
 * The paper answers it: the row multiplies out to its own item's money and to
 * nobody else's. On the ALDI receipt 0,762 x 1,15 is 0,88 — the bananas below,
 * not the 1,79 bottle of Coke above — and no reading of the layout is needed.
 *
 * When the row carries no numbers to multiply, its own printed total stands in.
 * When it has neither, there is nothing to reason with and it folds upward,
 * which is the commoner layout and the behaviour this function already had.
 */
function chooseHost<T extends Foldable>(
  row: T,
  prev: T | null,
  next: T | null,
  measured: ReadonlySet<T>,
  above: boolean,
): T | null {
  const expected = productOf(row) ?? (row.totalCents ? row.totalCents : null);
  if (!prev || !next || expected == null) return prev ?? next;

  /*
   * An item with no money of its own is waiting for this row, above all when
   * the row carries some; one that already has its measurement is not. Otherwise
   * the arithmetic says which. A neighbour that merely costs about the same is a
   * coincidence, and there is one every few thousand rows.
   */
  const miss = (host: T): number =>
    host.totalCents
      ? Math.abs(Math.abs(expected) - Math.abs(host.totalCents)) + (measured.has(host) ? 0.5 : 0)
      : measured.has(host)
        ? Infinity
        : row.totalCents
          ? 0
          : 1.5;
  if (miss(next) === miss(prev)) return above ? next : prev;
  return miss(next) < miss(prev) ? next : prev;
}

/**
 * Where this till prints a measurement: above its item when positive, below it
 * when negative, and 0 when nothing on the receipt says.
 *
 * One till has one layout, so the rows whose arithmetic settles it answer for
 * the ones it cannot: two smudged prices either side of a weight, or two items
 * that happen to cost the same.
 */
function layoutOf(lines: readonly Foldable[]): number {
  let votes = 0;
  lines.forEach((row, i) => {
    const product = isMeasuredRow(row.raw) ? productOf(row) : null;
    if (product == null) return;
    const fits = (l?: Foldable) =>
      l != null && (l.totalCents ? Math.abs(l.totalCents - product) <= 1 : !!row.totalCents);
    const [prev, next] = [lines[i - 1], lines[i + 1]];
    votes += Number(fits(next)) - Number(fits(prev));
    // A measurement with an item on one side only can belong to no other.
    const item = (l?: Foldable) => l != null && (l.totalCents ?? 0) >= 0 && !isMeasuredRow(l.raw);
    votes += Number(item(next) && !item(prev)) - Number(item(prev) && !item(next));
  });
  return votes;
}

/**
 * Prices that slid onto the wrong product, put back where the paper proves they go.
 *
 * On a tilted photograph the amount sits rows below its name, and a row such as
 * "4 x 4,54" with nothing in the money column is where the eye loses count. Every
 * figure is then real, the receipt adds up to the cent, and the milk costs what the
 * cheese did: nothing here would have asked. But that row says what its product
 * cost, so it can say when the product beside it does not.
 *
 * Two shapes, both seen from the real reader:
 *
 *   slid     the quantity row took an amount of its own, and everything after it
 *            moved up one until a product was left with none
 *   swapped  the products above and below a quantity row carry each other's price,
 *            against what this till does everywhere else on the receipt
 *
 * Moves amounts between rows and never changes one, so no total can move.
 */
export function realign<T extends Foldable & { kind: string }>(lines: readonly T[]): T[] {
  const named = (l?: T) => l != null && l.kind === 'item' && !isMeasuredRow(l.raw);
  const near = (n: number | null | undefined, product: number) => n != null && n !== 0 && Math.abs(n - product) <= 1;
  const measures = (l: T) => (isMeasuredRow(l.raw) ? productOf(l) : null);

  const dealt = (): T[] | null => {
    const out = lines.map((l) => ({ ...l }));
    const products = out.filter((l) => named(l));
    const loaded = out.filter((l) => near(l.totalCents, measures(l) ?? NaN));
    if (loaded.length === 0 || products.every((l) => l.totalCents)) return null;
    const amounts = out.filter((l) => (named(l) && l.totalCents) || loaded.includes(l)).map((l) => l.totalCents);
    if (amounts.length !== products.length) return null;
    for (const l of loaded) l.totalCents = 0;
    products.forEach((l, i) => (l.totalCents = amounts[i]!));
    // Every quantity row has to agree, or this is a guess like any other.
    const proven = out.every((l, i) => {
      const product = measures(l);
      return product == null || [out[i - 1], out[i + 1]].some((n) => named(n) && near(n!.totalCents, product));
    });
    return proven ? out : null;
  };

  const out = dealt() ?? lines.map((l) => ({ ...l }));
  for (const weighed of [true, false]) {
    // Which side of a quantity row its product is on: 1 below it, -1 above it.
    const sides = out.map((l, i) => {
      const product = measures(l);
      if (product == null || l.totalCents || (l.unit != null) !== weighed) return 0;
      const [prev, next] = [out[i - 1], out[i + 1]];
      const only = Number(named(next) && !named(prev)) - Number(named(prev) && !named(next));
      return only * 2 || Number(near(next?.totalCents, product)) - Number(near(prev?.totalCents, product));
    });
    const all = sides.reduce((n, v) => n + v, 0);
    sides.forEach((side, i) => {
      const [prev, next] = [out[i - 1], out[i + 1]];
      if (Math.abs(side) !== 1 || !named(prev) || !named(next)) return;
      if ((all - side) * side >= -1) return;
      const amount = prev!.totalCents;
      prev!.totalCents = next!.totalCents;
      next!.totalCents = amount;
    });
  }
  return out;
}

const belongsTo = (host: Foldable, row: Foldable): boolean => {
  if (!host.totalCents || !row.totalCents) return true;
  const paid = Math.abs(host.totalCents);
  const near = (n: number | null) => n != null && Math.abs(Math.abs(n) - paid) <= 2;
  return near(productOf(row)) || near(row.totalCents);
};

export function foldContinuations<T extends Foldable>(lines: readonly T[]): T[] {
  const out: T[] = [];
  const measured = new Set<T>();
  const layout = layoutOf(lines);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    /*
     * A row that is nothing but arithmetic, whichever side of the name it sits
     * on and whatever money ended up on it.
     *
     * Tried FIRST, and the order is a fix rather than a preference. Both
     * patterns match the ALDI row, because "0,762 kg x 1,15 EUR/kg" opens with a
     * quantity and a unit — and when the extractor transcribes it honestly, with
     * no money on it, the rule below matches too and folds it into whatever
     * happens to be above. On this receipt that is a bottle of Coke:
     *
     *     COCA-COLA REGULAR 1L         1,79
     *       0,762 kg x 1,15 EUR/kg
     *     BANAAN LOS                   0,88
     *
     * The absorb is then refused on its own arithmetic — 1 x 1,79 already makes
     * 1,79 and 0,762 does not — so nothing is corrupted and the receipt still
     * adds up. The weight is simply thrown away, and the bananas arrive with no
     * measurement at all. A silent loss that no total can detect, which is why
     * the narrower pattern, the one that can work out where the row BELONGS,
     * gets to answer before the one that can only guess upward.
     */
    if (isMeasuredRow(line.raw)) {
      const prev = out.length > 0 ? out[out.length - 1] : null;
      const next = lines[i + 1] && !isMeasuredRow(lines[i + 1].raw) ? lines[i + 1] : null;
      /*
       * Two unreadable prices with a weight between them, and no other row to
       * show how this till prints. Either item could be the one weighed, so
       * neither is given a price worked out from it.
       */
      const open = (l: T | null) => l != null && l.totalCents == null && !measured.has(l);
      if (layout === 0 && !line.totalCents && open(prev) && open(next)) continue;

      const host = chooseHost(line, prev, next, measured, layout > 0);
      /*
       * Money that belongs to neither neighbour stays on the receipt. The name
       * it was printed under was missed, and folding it away would make the
       * total the only trace that anything had been bought.
       */
      if (host && belongsTo(host, line)) {
        absorb(host, line);
        measured.add(host);
        continue;
      }
    }

    /*
     * A free row named after its own weight, printed under its item — a bare
     * "0,150 Kg", with no price on it for the rule above to reason from.
     *
     * Both conditions, and the zero is the load-bearing one. A real product can
     * be named oddly; a real product cannot be free. Requiring both means a
     * genuine 1kg bag of something priced at 1,25 is never touched, whatever it
     * is called.
     */
    if (!line.totalCents && isQuantityRow(line.raw) && out.length > 0) {
      absorb(out[out.length - 1], line);
      measured.add(out[out.length - 1]);
      continue;
    }

    out.push(line);
  }
  return out;
}

/** The failures that mean a NUMBER was misread, rather than a convention. */
export const MONEY_CODES: readonly ProblemCode[] = ['line', 'goods', 'paid'];

/**
 * A failed check with its numbers, for the screen to phrase itself.
 *
 * ---------------------------------------------------------------------------
 * Why the sentences do not come from here
 * ---------------------------------------------------------------------------
 *
 * They used to. This file wrote "items add up to 4827 but the receipt says
 * 5020" and the review sheet printed it verbatim — which put raw cent integers
 * in front of a shopper looking at €48.27 on a piece of paper, in English, on a
 * phone that might be running in any of seven languages.
 *
 * Neither is fixable here. A server has no business deciding how money looks:
 * the decimal separator, the currency symbol and its position all belong to the
 * reader's locale, and the app already has a `money()` that knows them. The
 * language is the same argument. So this reports WHAT failed and WITH WHICH
 * NUMBERS, in cents, and the sentence is assembled where both are known.
 */
export type Problem =
  | { code: 'line'; lines: number }
  | { code: 'goods'; got: number; printed: number }
  | { code: 'paid'; got: number; printed: number }
  | { code: 'count'; units: number; asLines: number; printed: number }
  | { code: 'saved'; got: number; printed: number };

export interface ReconcileResult {
  ok: boolean;
  /** One entry per failed check, in the order they were run. */
  problems: string[];
  /**
   * Things worth recording that are NOT failures.
   *
   * Kept apart from `problems` because `ok` is derived from that array, and the
   * first version of the implausible-count rule pushed its note there — which
   * would have made a receipt that adds up perfectly report as not reconciled,
   * and shown the shopper a warning banner about arithmetic that was correct.
   * Strictly worse than the false warning it was written to remove, and caught
   * by the invariant that every problem must carry a code.
   *
   * Nothing here reaches the screen. A note is the app saying it declined to
   * use something, which is worth being able to count and is not something
   * anybody can act on.
   */
  notes: string[];
  /**
   * The same failures, with their numbers, for the client to phrase.
   *
   * One list, not two. `codes` used to sit beside `problems` and the pair could
   * drift — a check that pushed a sentence and forgot a code would go on
   * looking fine. Callers that only want the codes read them off this.
   */
  details: Problem[];
  /** Indices of lines whose own arithmetic did not hold. */
  badLines: number[];
  /**
   * Indices of discount lines dropped as the same reduction counted twice.
   *
   * Reported rather than merely acted on, because this is a correction made to
   * a model's answer without asking it: it has to be visible in the log and it
   * has to be countable, or there is no way to know whether it fires on one
   * receipt in a thousand or on half of them.
   */
  doubledDiscounts: number[];
  /** Derived, for the receipts row. */
  goodsCents: number;
  depositCents: number;
  discountCents: number;
  paidCents: number;
}

/**
 * Half of the last printed place, in cents.
 *
 * A value shown to 2dp could be anything within half a hundredth of what is
 * shown, and that uncertainty multiplies through the product. Null decimal
 * places mean the figure was not printed at all, so it contributes no error.
 */
function halfUlp(value: number | null, dp: number | null): number {
  if (value == null || dp == null) return 0;
  return 0.5 * Math.pow(10, -dp);
}

/**
 * The same idea for a figure held in CENTS but printed in EUROS.
 *
 * `halfUlp` above is right for the multiplier, whose value and whose decimal
 * places are in the same unit: 0,523 kg reported as dp 3 really is ±0.0005 kg.
 * A unit price is not. It arrives as `unitPriceCents` — scaled by a hundred out
 * of euros — while `unitPriceDp` still counts the decimals of the EURO figure
 * the till printed. Feeding those to `halfUlp` answered half a hundredth of a
 * cent where half a cent was meant, a hundred times too small, so the term
 * contributed nothing whatever the model reported and the line tolerance was
 * always the bare half cent.
 *
 * Which made the check reject the commonest honest line on a Belgian receipt: a
 * till computing from a unit price it holds to more places than it prints. Two
 * at 0,89 comes to 1,77 because the real price is 0,885 — one cent "wrong", and
 * correct. Every such line triggered a repair that could not fix it, because
 * there was nothing to fix.
 *
 * A missing dp assumes a price printed to the cent, which is what nearly every
 * till does. The old answer for a missing dp was zero uncertainty, and being
 * certain about a figure nobody described is how this went wrong in the first
 * place.
 */
function halfUlpCents(dp: number | null): number {
  if (dp == null) return 0.5;
  return 0.5 * Math.pow(10, 2 - dp);
}

/**
 * Is this multiplier a count of packs, or a measure of one?
 *
 * The receipts disagree about where the multiplier is printed and agree about
 * nothing else, so the classification cannot be positional. What holds across
 * all five is the shape of the number and the unit attached to it: an integer
 * against a per-piece price is a count; anything fractional, or carrying kg / g
 * / l, is a measure.
 *
 * Exported because the extractor and the reviewer must agree, and because the
 * check pins it directly.
 */
export function classify(multiplier: number | null, unit: string | null): Multiplier {
  if (unit && /^(kg|g|l|ml|cl)$/i.test(unit)) return 'measure';
  if (multiplier == null) return 'count';
  return Number.isInteger(multiplier) ? 'count' : 'measure';
}

/** Cents, rounded the way a till rounds — half away from zero. */
const round = (n: number): number => Math.sign(n) * Math.round(Math.abs(n));

/**
 * The same reduction, printed twice and read twice.
 *
 * ---------------------------------------------------------------------------
 * What the receipt actually looks like
 * ---------------------------------------------------------------------------
 *
 * Belgian and German tills routinely show a reduction against the product AND
 * again in a savings block near the total:
 *
 *     COCA COLA 1,5L            2,49
 *       KORTING 3+1            -0,62
 *     ...
 *     TOTAAL KORTINGEN         -0,62
 *
 * Both are printed, both are negative, and both are honestly reported by a
 * reader asked to transcribe what it sees. Summed, the shopper is credited with
 * twice the saving they got — and because the money moves in the goods and paid
 * columns together it reads as two ordinary total mismatches rather than as the
 * specific, fixable thing it is.
 *
 * ---------------------------------------------------------------------------
 * Why this is arithmetic and not another sentence in the prompt
 * ---------------------------------------------------------------------------
 *
 * There already is a sentence in the prompt telling the model to take the
 * reduction from the item block and never from the summary. It shipped, and the
 * receipts came back doubled anyway. A second, firmer sentence is the same fix
 * again — and the model is not doing anything unreasonable: it is looking at a
 * piece of paper with two minus signs on it and reporting two minus signs.
 * Which of them is the duplicate is not a fact about the text. It is a fact
 * about the ARITHMETIC, and the arithmetic is something this side can do
 * exactly.
 *
 * ---------------------------------------------------------------------------
 * MEASURED BETWEEN THE TWO PRINTED TOTALS, not against the lines
 * ---------------------------------------------------------------------------
 *
 * This is the second version, and the first one failed on a real receipt for a
 * reason worth writing down.
 *
 * It measured the gap as `printedPaid - sum(everything read)`. That is correct
 * only while every line was read correctly — and on the receipt that broke it,
 * one item had also been missed. The missing €3,15 moved the gap to €15,14,
 * which is not the value of any discount line, so nothing was dropped and the
 * shopper was credited twice. Two independent faults, and the second one
 * disabled the fix for the first.
 *
 * A receipt prints TWO totals that bracket its adjustments: the goods subtotal
 * before them and the amount paid after. Their difference is what every
 * deposit, discount and rounding line must add up to, and it is a fact about
 * the PAPER — a model that drops an item line cannot change it. So that is the
 * comparison:
 *
 *     (paid - goods)  is what the adjustments should come to
 *     deposit + discount + rounding  is what was read
 *     the excess between them is what was counted twice
 *
 * On the receipt above: 104,96 - 116,95 = -11,99 expected, -23,98 read, so
 * 11,99 too much was taken off — which is exactly one of the two identical
 * coupon lines, whether or not the kiwi was ever read.
 *
 * The old comparison survives as the fallback for a receipt that prints only
 * one of the two totals, where it is the best available and better than
 * nothing.
 *
 * That is what keeps it safe. It never removes money on a hunch — only when
 * doing so makes the parse agree with a number the shopper can read off the
 * paper, which is a stronger claim than any heuristic about where a line sat.
 * Two genuine identical reductions are indistinguishable from one printed twice
 * BY EYE; they are not indistinguishable to the total, which either wants both
 * or does not.
 *
 * At most two lines, deliberately. One is the real case — a summary line, or a
 * line transcribed twice from overlapping photographs; two covers a till that
 * prints two separate savings blocks. Past that the risk inverts: with eight
 * discount lines some combination sums to almost any gap, and a coincidence
 * that happens to balance the books is the kind of wrong answer nobody would
 * ever catch.
 *
 * ---------------------------------------------------------------------------
 * WHICH line was the copy is not a question that has to be answered
 * ---------------------------------------------------------------------------
 *
 * This first refused to act whenever more than one line could close the gap, on
 * the reasoning that it could not tell which was the duplicate. That was wrong,
 * and it disabled the fix on the commonest receipt there is: one discounted
 * item, its reduction printed against the product and again in the savings
 * block — two lines of -0,62 that are indistinguishable to the eye.
 *
 * They are also indistinguishable to the arithmetic, and that is the point.
 * Every candidate must equal the gap exactly, so every candidate holds the same
 * amount; dropping any one of them yields the same total, the same saving on
 * the review sheet and the same purchases. There is nothing there to get wrong.
 *
 * The LAST is dropped rather than the first, which is cosmetic and only reaches
 * the log: a savings block is printed near the total, so the later of two equal
 * reductions is more often the summary, and the logged index is then the line
 * somebody would find if they went looking at the paper.
 */
function doubledDiscountsIn(
  lines: readonly ReceiptLine[],
  computedPaid: number,
  reportedAdjustments: number,
  totals: ReceiptTotals,
  subtotalUnusable: boolean,
): number[] {
  const { goodsCents: printedGoods, paidCents: printedPaid } = totals;
  if (printedPaid == null) return [];
  /*
   * Nothing is doubled on a receipt that already comes to what was paid. A till
   * that takes a reduction off an item and THEN prints its subtotal leaves the
   * two printed totals closer together than its discounts, and that looked like
   * a copy: a real 2,12 off was thrown away on a receipt that was read perfectly.
   */
  if (round(printedPaid) === round(computedPaid)) return [];

  /*
   * How much too much was taken off.
   *
   * Preferring the two printed totals, because their difference is a property
   * of the paper and survives a line the model failed to read — see the note
   * above, where exactly that combination shipped a doubled discount. Falling
   * back to the line sum only when the goods subtotal was not printed or not
   * legible.
   */
  /*
   * The two printed totals when the subtotal is usable, the line sum when it is
   * not. A subtotal the GOODS check has just refused must not be trusted here
   * either — it would move the gap by twenty euros and match nothing.
   */
  const gap =
    printedGoods != null && !subtotalUnusable
      ? round(printedPaid) - round(printedGoods) - round(reportedAdjustments)
      : round(printedPaid) - round(computedPaid);

  // A doubled reduction can only ever subtract too much, so a gap the other way
  // is a different fault entirely.
  if (gap <= 0) return [];

  const discounts: number[] = [];
  lines.forEach((l, i) => {
    if (l.kind === 'discount') discounts.push(i);
  });
  /*
   * One discount line cannot be a duplicate of anything. Dropping it would be
   * this rule deciding a receipt's only reduction never happened, on the
   * strength of a total that disagrees for some other reason entirely.
   */
  if (discounts.length < 2) return [];

  const at = (i: number) => round(lines[i]!.totalCents);

  /*
   * A copy is a copy OF something: the same amount again, or the others added
   * up. Without either, the gap has another cause and the reduction is real.
   */
  const copies = (dropped: readonly number[]): boolean => {
    const rest = discounts.filter((i) => !dropped.includes(i));
    const sum = rest.reduce((n, i) => n + at(i), 0);
    return dropped.every((i) => at(i) === sum || rest.some((r) => at(r) === at(i)));
  };

  // A single line: a summary, or a line read twice. Last match — see above.
  const singles = discounts.filter((i) => -at(i) === gap && copies([i]));
  if (singles.length > 0) return [singles[singles.length - 1]!];

  // A pair: two savings blocks, or two products each duplicated.
  for (let a = discounts.length - 1; a >= 1; a -= 1) {
    for (let b = a - 1; b >= 0; b -= 1) {
      const pair = [discounts[b]!, discounts[a]!];
      if (-(at(pair[0]!) + at(pair[1]!)) === gap && copies(pair)) {
        return pair;
      }
    }
  }

  return [];
}

export function reconcile(lines: ReceiptLine[], totals: ReceiptTotals): ReconcileResult {
  const problems: string[] = [];
  const badLines: number[] = [];
  /*
   * The same failures, in prose, for the SERVER LOG only.
   *
   * It used to go to the review sheet as well, which put raw cent integers and
   * untranslated English in front of a shopper — see Problem above. The screen
   * now phrases itself from `details`; these sentences survive because a
   * function log is read by one person, in one language, who wants the numbers
   * exactly as the reconciler saw them.
   */
  const details: Problem[] = [];
  /* Declined checks and corrections, for the log only. See ReconcileResult. */
  const notes: string[] = [];

  /* ---------------------------------------------------- LINE ------------- */

  lines.forEach((line, i) => {
    const { multiplier: m, unitPriceCents: p } = line;
    // Nothing to contradict: a line printing only a total is common on German
    // receipts and is not evidence of anything.
    if (m == null || p == null) return;

    const expected = m * p;
    /*
     * Both factors contribute their own display uncertainty, plus half a cent
     * for the till rounding the product it printed. Written out rather than
     * folded into a constant because each term is a different receipt's
     * behaviour: Everest rounds the quantity, Colruyt rounds the unit price to
     * three places, and every till rounds the product.
     *
     * A COUNT contributes nothing, and that is not an optimisation — it is the
     * difference between a tolerance of half a cent and one of eighty-four. Four
     * packs is exactly four; it is not "4 ± 0.5" the way a weight printed to
     * zero decimals would be. Treating the two alike made the tolerance scale
     * with the unit price, so a €1,67 line could be wrong by 84 cents and still
     * pass. The fixtures caught it on the first run.
     */
    const measureError =
      line.multiplierKind === 'measure' ? Math.abs(p) * halfUlp(m, line.multiplierDp) : 0;
    const tolerance = 0.5 + Math.abs(m) * halfUlpCents(line.unitPriceDp) + measureError;

    if (Math.abs(expected - line.totalCents) > tolerance) badLines.push(i);
  });

  if (badLines.length) {
    problems.push(`${badLines.length} line(s) do not multiply out`);
    details.push({ code: 'line', lines: badLines.length });
  }

  /* --------------------------------------------------- GOODS ------------- */

  const sumOf = (rows: readonly ReceiptLine[], kind: LineKind) =>
    rows.filter((l) => l.kind === kind).reduce((acc, l) => acc + l.totalCents, 0);

  /*
   * A SUBTOTAL FAR BELOW WHAT WAS PAID IS NOT THE GOODS SUBTOTAL.
   *
   * goods + adjustments = paid, and adjustments are deposits (a few euro at
   * most) and discounts (which make goods LARGER than paid, not smaller). So a
   * printed "subtotal" that sits well under the amount paid cannot be the
   * subtotal of the goods — it is one of the other totals a receipt prints: a
   * VAT band, a department, or what one card covered.
   *
   * On the Colruyt receipt that prompted this, TOTAAL GOEDEREN was €116,95 and
   * the reader took €86,93 — the food-only subtotal, which is also exactly what
   * the meal vouchers paid, so the number appeared twice and looked confirmed.
   * Every correctly-read line was then reported as wrong.
   *
   * Ignoring it costs one check on a receipt whose subtotal could not be read.
   * Believing it costs every line on the screen.
   */
  const impossibleGap = Math.max(1500, Math.round(0.15 * (totals.paidCents ?? 0)));
  const subtotalUnusable =
    totals.goodsCents != null &&
    totals.paidCents != null &&
    round(totals.paidCents) - round(totals.goodsCents) > impossibleGap;

  if (subtotalUnusable) {
    notes.push(
      `ignored an implausible goods subtotal: ${round(totals.goodsCents ?? 0)} against ${round(totals.paidCents ?? 0)} paid`,
    );
  }

  /*
   * THE SAME REDUCTION, TWICE — settled before any total below is computed.
   *
   * A doubled discount does not fail one check, it fails GOODS and PAID
   * together, which reads as "the model misread two numbers" rather than as the
   * one fixable thing it is. Correcting it here means the shopper sees the
   * right saving on the review sheet AND stops being warned about arithmetic
   * that is now correct.
   */
  const adjustments =
    sumOf(lines, 'deposit') + sumOf(lines, 'discount') + sumOf(lines, 'rounding');
  const doubled = doubledDiscountsIn(
    lines,
    sumOf(lines, 'item') + adjustments,
    adjustments,
    totals,
    subtotalUnusable,
  );
  const kept = lines.filter((_, i) => !doubled.includes(i));

  const sum = (kind: LineKind) => sumOf(kept, kind);

  const goodsCents = sum('item');
  const depositCents = sum('deposit');
  const discountCents = sum('discount');
  const roundingCents = sum('rounding');


  /*
   * WHERE THE SUBTOTAL IS PRINTED decides what is in it.
   *
   *     KAFFEE              7,99
   *       Rabatt           -2,00
   *     PFAND               0,25
   *     ZWISCHENSUMME       6,24
   *     COUPON             -1,00
   *
   * A till prints the subtotal under the rows it has added so far, item
   * discounts and deposits included. So it may equal the items alone, or the
   * items with every adjustment above some point on the paper. Anything else is
   * still a mismatch.
   */
  const subtotals = [round(goodsCents)];
  let running = goodsCents;
  for (const l of kept) {
    if (l.kind !== 'deposit' && l.kind !== 'discount' && l.kind !== 'rounding') continue;
    running += l.totalCents;
    subtotals.push(round(running));
  }

  if (!subtotalUnusable && totals.goodsCents != null && !subtotals.includes(round(totals.goodsCents))) {
    problems.push(
      `items add up to ${goodsCents} but the receipt says ${totals.goodsCents}`,
    );
    details.push({ code: 'goods', got: round(goodsCents), printed: round(totals.goodsCents) });
  }

  /* ---------------------------------------------------- PAID ------------- */

  const paidCents = goodsCents + depositCents + discountCents + roundingCents;

  if (totals.paidCents != null && round(paidCents) !== round(totals.paidCents)) {
    problems.push(`the lines total ${paidCents} but ${totals.paidCents} was paid`);
    details.push({ code: 'paid', got: round(paidCents), printed: round(totals.paidCents) });
  }

  /* --------------------------------------------------- COUNT ------------- */

  if (totals.articleCount != null) {
    /*
     * Positive lines only — a refund is not an article. Aldi prints "8 Artikel"
     * against nine lines and the excluded one is its −1,00 deposit return; the
     * same rule drops Colruyt's −10,00 discount.
     *
     * ---------------------------------------------------------------------
     * Two conventions, because the chains do not agree with each other
     * ---------------------------------------------------------------------
     *
     * Carrefour counts UNITS: sixteen lines, "23 Artikelen", and the difference
     * is exactly the multipliers — four cartons of milk are four articles, and
     * each weighed line counts as one.
     *
     * Aldi counts LINES: nine lines, one of them a refund, "8 Artikel" — and
     * its `Pfand 6 x EUR 0,25` counts once despite the six.
     *
     * Neither is wrong and nothing on the paper says which is in use, so this
     * accepts either. That is weaker than one rule would be, and still worth
     * having: a line duplicated by an overlap between two photos shifts BOTH
     * counts, which is the error this check exists to catch and the one the
     * money checks can miss when the duplicate is cheap.
     */
    /*
     * `kept`, not `lines`. It changes nothing today — a dropped duplicate is
     * negative and this counts positives — and it is the honest expression of
     * what is being counted: the lines this parse believes in. A later rule
     * that dropped a positive line would otherwise leave this silently counting
     * one that had been ruled out.
     */
    const positive = kept.filter((l) => l.totalCents > 0);
    // Units: multipliers for counts, one per weighed line — you cannot buy
    // 0.9 articles.
    const asUnits = positive.reduce(
      (acc, l) => acc + (l.multiplierKind === 'measure' ? 1 : l.multiplier ?? 1),
      0,
    );
    const asLines = positive.length;

    /*
     * A NUMBER THAT IS NOWHERE NEAR EITHER READING WAS NEVER AN ARTICLE COUNT.
     *
     * Most receipts do not print one, and a bare number in the header — a till
     * number, a ticket number, an operator code — is the thing a reader
     * mistakes for one. On the Colruyt receipt that prompted this, 64 was read
     * against 45 articles and 35 lines, and the result was a warning about
     * arithmetic that was perfectly correct.
     *
     * That is worse than no check at all. This one exists to catch a line
     * DUPLICATED across two overlapping photographs, which moves the count by
     * one or two; a figure nineteen away from the nearest reading is not that
     * fault, it is a different number entirely. So the check runs only inside a
     * band wide enough for what it is looking for and narrow enough to exclude
     * what it keeps finding instead.
     */
    const nearest = Math.min(
      Math.abs(asUnits - totals.articleCount),
      Math.abs(asLines - totals.articleCount),
    );
    const band = Math.max(3, Math.round(0.25 * Math.max(asUnits, asLines)));

    if (nearest > band) {
      // A NOTE, not a problem. `ok` is derived from `problems`, so recording
      // this there would fail a receipt that adds up perfectly.
      notes.push(
        `ignored an implausible article count: ${totals.articleCount} against ${asUnits} articles / ${asLines} lines`,
      );
    } else if (asUnits !== totals.articleCount && asLines !== totals.articleCount) {
      problems.push(
        `counted ${asUnits} articles (or ${asLines} lines), the receipt says ${totals.articleCount}`,
      );
      details.push({ code: 'count', units: asUnits, asLines, printed: totals.articleCount });
    }
  }

  /* ---------------------------------------------------- SAVED ------------- */

  /*
   * The receipt adds up its own reductions, and nothing was reading it.
   *
   * Carrefour Market Heverlee prints two of them inside the item block, each
   * with the minus AFTER the number in the European way:
   *
   *     * WIJNEN                                 7,99-
   *     * DIEPVRIES                              2,85-
   *     Uw voordeel                             10,84
   *
   * The reading turned the first into an ITEM called "wine" costing 2,99 and
   * dropped the second, so the review sheet offered a phantom product and put
   * DISCOUNTS at 0,00 — on a receipt that says, in print, that 10,84 came off.
   * Every other check saw only that the total was out; none could say the
   * reductions were what went missing.
   *
   * This is the cheapest cross-check on the paper. It needs no image and no
   * model: the shopper's own savings line, against the reductions we believe
   * in.
   *
   * ---------------------------------------------------------------------------
   * A WARNING, not a money problem
   * ---------------------------------------------------------------------------
   *
   * Deliberately kept out of MONEY_CODES, so a mismatch tells the shopper and
   * does not buy a second vision call.
   *
   * A savings total is not certain to be the sum of the printed reductions.
   * Chains put loyalty-card value, points and future vouchers under the same
   * heading, and a receipt whose lines are all correct can still disagree with
   * it. There is one receipt with one of these blocks to reason from, which is
   * not enough to start spending a retry on — the article count is kept out for
   * the same reason and was right to be. If more chains turn out to print a
   * savings block that means exactly the lines, this can be promoted then.
   */
  if (totals.savedCents != null && totals.savedCents > 0) {
    const taken = Math.abs(discountCents);

    /*
     * You cannot save more than the shop cost. A figure above the goods total
     * was never a savings total — it is some other number near the foot of the
     * receipt — and warning about it would be the article-count mistake again:
     * a confident complaint about arithmetic that is perfectly correct.
     */
    const ceiling = Math.abs(totals.goodsCents ?? goodsCents);

    /*
     * One reduction or deposit row, copied into the savings field. "10% KORTING
     * -7,26" came back as the saving on a receipt that also had 0,86 off the
     * paprika, and as long as every cent already agrees with the printed total
     * there is nothing for the shopper to look for.
     */
    const copied =
      totals.paidCents != null &&
      round(paidCents) === round(totals.paidCents) &&
      kept.some((l) => l.kind !== 'item' && round(l.totalCents) === -round(totals.savedCents!));
    if (ceiling > 0 && totals.savedCents > ceiling) {
      notes.push(
        `ignored an implausible savings total: ${totals.savedCents} against goods of ${ceiling}`,
      );
    } else if (round(taken) !== round(totals.savedCents) && copied) {
      notes.push(`ignored a savings total that repeats one row: ${totals.savedCents}`);
    } else if (round(taken) !== round(totals.savedCents)) {
      problems.push(
        `discounts come to ${taken}, the receipt says the shopper saved ${totals.savedCents}`,
      );
      details.push({ code: 'saved', got: taken, printed: totals.savedCents });
    }
  }

  return {
    ok: problems.length === 0,
    problems,
    notes,
    details,
    badLines,
    doubledDiscounts: doubled,
    goodsCents,
    depositCents,
    discountCents,
    paidCents: totals.paidCents ?? paidCents,
  };
}

/**
 * What makes a receipt THIS receipt.
 *
 * Store, printed total and printed time — three things printed ON the paper, so
 * two scans of it agree however differently the photos parsed. Deliberately not
 * derived from the lines: a blurrier second photo can split a line differently,
 * and a fingerprint that moved with the parse would let a duplicate through on
 * exactly the re-scan it exists to catch.
 */
export function fingerprint(
  store: string | null,
  paidCents: number | null,
  purchasedAt: string | null,
): string {
  const s = (store ?? '?').toLowerCase().replace(/[^a-z0-9]+/g, '');
  // To the minute. Seconds are printed by some tills and not others, and a
  // household paying the same total at the same shop within one minute is not a
  // case worth engineering around.
  const t = purchasedAt ? purchasedAt.slice(0, 16) : '?';
  return `${s}|${paidCents ?? '?'}|${t}`;
}

/**
 * How wrong an answer is, as three numbers that can be compared.
 *
 * ---------------------------------------------------------------------------
 * Why `problems.length` could not do this job
 * ---------------------------------------------------------------------------
 *
 * The retry in receipt-scan keeps its second answer only if it is better than
 * the first, and "better" was `problems.length` plus the money gap. Both are
 * blind to the improvement the retry is MOST likely to produce.
 *
 * `problems` carries one entry for every failed CHECK, not for every failed
 * row: three lines that do not multiply out push exactly one string, the same
 * as one line does. So a repair that fixes two of three bad lines leaves the
 * count at one, and the money gap is 0 on both sides because a `line` problem
 * moves neither total. Neither test can see it, so the better answer is thrown
 * away and the shopper waits for nothing. Observed: a six-item receipt with
 * badLines [3,4,8] spent twelve seconds on a repair and shipped the first
 * reading.
 *
 * `lines` was in the Problem type the whole time and nothing read it.
 *
 * ---------------------------------------------------------------------------
 * The order is the priority, and it is deliberate
 * ---------------------------------------------------------------------------
 *
 * MONEY FIRST, because it is the number the shopper is looking at and the one
 * the banner is about. Then BAD LINES, the rows that do not multiply out. Then
 * the count of failed checks, which only separates answers the first two call
 * equal.
 *
 * Compared lexicographically rather than summed into a score: a weighted sum
 * would let a big improvement in rows pay for a worse total, and a worse total
 * is not something a repair may buy.
 */
export interface Outcome {
  /** The worst gap between a printed total and the lines, in cents. */
  gapCents: number;
  /** Rows whose own arithmetic does not hold. */
  badLines: number;
  /** Failed checks, as a tie-break only. */
  problems: number;
}

export function outcomeOf(result: ReconcileResult): Outcome {
  return {
    gapCents: result.details.reduce(
      (worst, d) =>
        d.code === 'paid' || d.code === 'goods'
          ? Math.max(worst, Math.abs(d.got - d.printed))
          : worst,
      0,
    ),
    badLines: result.badLines.length,
    problems: result.problems.length,
  };
}

/**
 * How much of the gap the DISPUTED rows could not have caused.
 *
 * ---------------------------------------------------------------------------
 * The receipt that needed this
 * ---------------------------------------------------------------------------
 *
 * Carrefour Market Heverlee, 18-09-2026. The reading came back at 146,42
 * against a printed 128,11, and for seventeen consecutive rows every amount
 * belonged to the row BELOW its description:
 *
 *     LAYS OV BKD PIZZA     2,40      read as   crisps     8,99
 *     CAR EIREN X30         8,99                eggs       5,99
 *     BROCCOLI 500G         1,35                broccoli   1,99
 *     SPINAZIE 450G         1,99                spinach    6,75
 *
 * The quantity and the unit price slipped with the amount, so every one of
 * those rows MULTIPLIES OUT PERFECTLY. None is in `badLines`, none is disputed,
 * and each is completely wrong — the exact fault the retry was split in two to
 * catch, arriving in a shape neither half could name.
 *
 * ---------------------------------------------------------------------------
 * What the arithmetic can still say
 * ---------------------------------------------------------------------------
 *
 * The size of the gap alone cannot tell a slipped column from one badly misread
 * row, and the two want different retries. But the disputed rows can be ASKED
 * how much they could possibly account for: a row that fails its own
 * multiplication is off by at most the amount by which it fails. Credit every
 * disputed row with that much, and whatever is left over has to come from rows
 * that look perfect.
 *
 * On this receipt the two disputed rows could explain 4,20 of an 18,31 gap.
 * The other 14,11 sits on rows whose numbers agree with each other, which no
 * misread digit can produce: a wrong digit inside a row breaks that row's own
 * arithmetic. So the fault is in the PAIRING, or a row is missing — and a
 * re-read that is told which of those it is looking for is a different request
 * from one sent in blind.
 *
 * Deliberately generous to the disputed rows, in both directions it can be
 * wrong. Where a row's TOTAL is the misread number, its failure is exactly its
 * contribution and the credit is right. Where its UNIT PRICE is the misread one
 * the total is fine and the row contributes nothing, so the credit is too
 * large. Erring that way under-reports the slip and leaves the blind re-read in
 * place, which is the behaviour this replaces — the opposite error would send
 * the wrong brief on an ordinary misread digit.
 */
export function unexplainedCents(
  lines: readonly Pick<ReceiptLine, 'multiplier' | 'unitPriceCents' | 'totalCents'>[],
  result: ReconcileResult,
): number {
  const gap = outcomeOf(result).gapCents;
  if (gap === 0) return 0;

  let explainable = 0;
  for (const i of result.badLines) {
    const line = lines[i];
    /*
     * Always answerable in practice: the LINE check returns early on a row that
     * prints only a total, so a row with no multiplier or no unit price is
     * never disputed in the first place. Skipped rather than asserted, because
     * this is exported and a caller could hand it a result it did not build.
     */
    if (line?.multiplier == null || line.unitPriceCents == null) continue;
    explainable += Math.abs(Math.round(line.multiplier * line.unitPriceCents) - line.totalCents);
  }
  return Math.max(0, gap - explainable);
}

/**
 * Whether `candidate` is worth keeping over `incumbent`.
 *
 * Strictly better on the first thing they disagree about, so an answer that is
 * merely DIFFERENT loses. The incumbent has already been paid for; a tie means
 * the retry bought nothing and there is no reason to prefer a second guess.
 */
export function isBetter(candidate: Outcome, incumbent: Outcome): boolean {
  if (candidate.gapCents !== incumbent.gapCents) {
    return candidate.gapCents < incumbent.gapCents;
  }
  if (candidate.badLines !== incumbent.badLines) {
    return candidate.badLines < incumbent.badLines;
  }
  return candidate.problems < incumbent.problems;
}
