#!/usr/bin/env node
/**
 * The reconciler, against five real receipts.
 *
 * ---------------------------------------------------------------------------
 * Why these fixtures are the point
 * ---------------------------------------------------------------------------
 *
 * Receipt scanning writes money into the price history, and a language model
 * reading a photo cannot be asserted correct. What CAN be asserted is that the
 * arithmetic a receipt prints about itself agrees with the arithmetic we
 * derive from the lines — and that the rule doing the deriving works on real
 * paper rather than on an idealised layout nobody prints.
 *
 * So these are transcriptions of five actual receipts, from three countries and
 * five chains, each chosen for a shape the others do not have:
 *
 *   CARREFOUR  pack size in the NAME, count in a `#` column, weights on a
 *              sub-line to 3dp, and an article count to check them against.
 *   EVEREST    multiplier LEADING each line, a weight printed to 2dp when it
 *              was measured to 3 — the case that breaks a flat tolerance — and
 *              Belgian 5-cent cash rounding.
 *   COLRUYT    a `Hoev.` column carrying both kinds, unit prices to 3dp, a
 *              deposit COLUMN, and a discount as a negative line inside the
 *              item block.
 *   KAUFLAND   no quantity column at all, a weighed line with NO unit price,
 *              and a deposit as a section-headed line.
 *   ALDI       a deposit whose maths is in its name, and a deposit RETURN as a
 *              negative line.
 *
 * Between them they exercise every branch. If the rule needs a per-chain
 * special case, one of these will say so.
 *
 * ---------------------------------------------------------------------------
 * And the mutations
 * ---------------------------------------------------------------------------
 *
 * Passing on correct input proves little on its own — a reconciler that
 * returned `ok` unconditionally would pass every fixture above. So each check
 * is also run against a deliberately corrupted copy: a digit changed, a line
 * dropped, a weight reclassified as a count. Those must fail, and fail on the
 * check that owns that kind of error.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const SHARED = join(here, '..', '..', '..', 'supabase', 'functions', '_shared');

let failures = 0;
const ok = (what) => console.log(`ok   ${what}`);
const check_ = (what, cond) => (cond ? ok(what) : fail(what));
// Value form. Prints both sides, because "false" is not a useful thing to read
// back when the assertion is about a number of cents.
const is = (what, actual, expected) =>
  Object.is(actual, expected)
    ? ok(what)
    : fail(what, [`expected ${JSON.stringify(expected)}`, `actual   ${JSON.stringify(actual)}`]);
const fail = (what, detail = []) => {
  failures += 1;
  console.log(`FAIL ${what}`);
  for (const d of detail) console.log(`  ${d}`);
};

const src = readFileSync(join(SHARED, 'receipt-reconcile.ts'), 'utf8');
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { reconcile, classify, fingerprint, foldContinuations, MONEY_CODES, outcomeOf, isBetter, unexplainedCents } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
);

/* ----------------------------------------------------------- fixtures ---- */

/** A counted line: n packs at a per-pack price. */
const count = (raw, n, unitCents, totalCents, dp = { m: 0, p: 2 }) => ({
  raw, kind: 'item', multiplier: n, multiplierKind: 'count',
  multiplierDp: dp.m, unitPriceCents: unitCents, unitPriceDp: dp.p, totalCents,
});
/** A weighed line: kg at a per-kg price. */
const weigh = (raw, kg, perKgCents, totalCents, dp = 3) => ({
  raw, kind: 'item', multiplier: kg, multiplierKind: 'measure',
  multiplierDp: dp, unitPriceCents: perKgCents, unitPriceDp: 2, totalCents,
});
/** A line printing only a total — no multiplier, no unit price. */
const flat = (raw, totalCents, kind = 'item') => ({
  raw, kind, multiplier: null, multiplierKind: 'count',
  multiplierDp: null, unitPriceCents: null, unitPriceDp: null, totalCents,
});

const CARREFOUR = {
  name: 'Carrefour Market Heverlee',
  lines: [
    count('CAMPINA ENT TE 1L', 4, 167, 668),
    count('COCA ZER.OCAF 1,5L', 1, 234, 234),
    count('ALPRO KOKO ONG.1L', 2, 339, 678),
    count('ALPRO PROT DRK NAT', 2, 299, 598),
    weigh('TOMATE(S)N', 0.9, 199, 179),
    weigh('BUTTERNUT', 0.9, 199, 179),
    weigh('CLEMENTINES', 0.931, 319, 297),
    count('CAR SENS WRAP VOLK', 1, 199, 199),
    weigh('COURGETTES/N', 0.422, 199, 84),
    count('SIMPL SAL MIX 200G', 1, 70, 70),
    count('BANANEN PAPILLON', 1, 259, 259),
    count('PP/N1 MUESLI 1 KG', 2, 205, 410),
    count('CAR EIREN X30', 1, 899, 899),
    count('DANONE SKYR 450G', 2, 251, 502),
    count('PROU PROT WB', 1, 495, 495),
    count('DELIO CHICKY SAMOU', 1, 359, 359),
  ],
  totals: { goodsCents: 6110, paidCents: 6110, articleCount: 23 },
};

const EVEREST = {
  name: 'Everest BVBA, Leuven',
  lines: [
    count('1 x indiagate premium basmati rice 5kg', 1, 1595, 1595),
    count('1 x trs mustard oil 1 li', 1, 695, 695),
    // The line that breaks a flat tolerance: printed 0,49, measured 0,488.
    weigh('0,49 x paneer nvf (8,95/kg)', 0.49, 895, 437, 2),
    count('1 x trs turmeric powder 100gr', 1, 95, 95),
    count('1 x trs turmeric powder 100gr', 1, 95, 95),
    count('1 x gazi ayaran 250ml', 1, 80, 80),
    count('1 x gazi ayaran 250ml', 1, 80, 80),
    { ...flat('after rounding', -2, 'rounding') },
  ],
  totals: { goodsCents: 3077, paidCents: 3075, articleCount: null },
};

const COLRUYT = {
  name: 'Colruyt Cadi Heverlee',
  lines: [
    count('BONI Griekse yoghurt 10% 1kg', 1, 179, 179),
    count('BONI scharrelei Belgisch M 12st', 1, 449, 449),
    count('komkommer', 1, 69, 69),
    count('DUVEL Blond 6,66% blik 33cl', 1, 174, 174),
    count('TRIPEL KARMELIET Blond 8,0% blik 33cl', 1, 197, 197),
    // Unit price to three decimals — the other half of the tolerance rule.
    count('COCA-COLA Zero Sugar 15cl', 12, 52.3, 628, { m: 0, p: 3 }),
    count('FUZE TEA Green Lime-Mint 40cl', 1, 132, 132),
    count('FUZE TEA No Sugar Bl.Tea Peach-Eld. 40cl', 1, 132, 132),
    count('FUZE TEA Black Tea Peach-Hibiscus 40cl', 1, 129, 129),
    count('EVERYDAY Volle melk brik 1L', 2, 88.7, 177, { m: 0, p: 3 }),
    count('ALPRO kokosnootdrink 1L', 4, 259, 1036),
    count('FERRERO ROCHER tab.hazelno-melk cho. 90g', 1, 199, 199),
    count("CÔTE D'OR Bouchée Mini 122g", 1, 395, 395),
    count('BONI assortiment pralines 250g', 2, 449, 898),
    count('ASTRIO Pralines Dubai style 165g', 1, 649, 649),
    count('HAMLET pralines ballotin 250g', 1, 799, 799),
    count('RAFFAELLO T23 230g', 3, 419, 1257),
    count("CÔTE D'OR Mignonnette Melk 240g", 1, 399, 399),
    count('BONI Chocolade zeevruchten 250g', 3, 219, 657),
    count("BOUNTY mini's 333g", 1, 429, 429),
    count('MARS mini 333g', 1, 314, 314),
    count('BONI Cookies chocolade 225g', 3, 88, 264),
    count('DELACRE Marquisettes 175g', 1, 299, 299),
    count('LOTUS BISCOFF specu. specul.crème 15x10g', 1, 179, 179),
    count('LOTUS BISCOFF Specu.gevu.chocolad 15x10g', 1, 195, 195),
    count('JULES DESTROOPER boterwafels choco. 175g', 1, 349, 349),
    count('BONI Luikse wafels mini Cacaofant. 8x42g', 2, 214, 428),
    weigh('Rode uien', 1.208, 179, 216),
    weigh('San Marzano Romatomaat', 0.486, 389, 189),
    weigh('aubergine', 0.372, 169, 63),
    weigh('PAPILLON bananen ±1kg', 1.04, 249, 259),
    { ...count('Korting Colruyt Trakteert 1182', 1, -1000, -1000), kind: 'discount' },
  ],
  totals: { goodsCents: 11739, paidCents: 10739, articleCount: null },
};

const KAUFLAND = {
  name: 'Kaufland Bad Rappenau',
  lines: [
    flat('Baguette 250g', 49),
    flat('Bas.Rindfl.Topf', 129),
    flat('Coca-Cola', 352),
    flat('Jac.Krönung gemah.', 375),
    flat('Olmützer Quargel', 99),
    flat('Trauben 500g hell', 209),
    flat('Pfandartikel', 100, 'deposit'),
    // Weighed, and the unit price is simply not printed.
    { ...weigh('Schweineschnitzel 0,329 kg', 0.329, null, 125), unitPriceDp: null },
    flat('Hähnchenbrustfilet', 139),
    flat('Bratenkasseler', 99),
    flat('Ferr.Duplo', 139),
    flat('Kinder Bueno', 149),
    flat('K.XXL.Katzennahr.', 400),
  ],
  // Summe includes the deposit, so goods alone is 23,64 − 1,00.
  totals: { goodsCents: 2264, paidCents: 2364, articleCount: null },
};

const ALDI = {
  name: 'Aldi Süd Freiburg',
  lines: [
    flat('Pfandrückgabe Pfandbon', -100, 'deposit'),
    flat('Gold-Bier', 179),
    { ...count('Pfand 6 x EUR 0,25', 6, 25, 150), kind: 'deposit' },
    flat('Fairtrade-Bio Bananen', 169),
    flat('Kiwi grün', 35),
    flat('Kiwi grün', 35),
    flat('Avocado', 119),
    flat('Avocado', 119),
    flat('Mini-Rispentomaten 500', 149),
  ],
  // 8 Artikel against 9 lines — the deposit RETURN is not an article, and the
  // Pfand charge is. Goods = 8,55 − 1,50 + 1,00.
  totals: { goodsCents: 805, paidCents: 855, articleCount: 8 },
};

const RECEIPTS = [CARREFOUR, EVEREST, COLRUYT, KAUFLAND, ALDI];

/* ------------------------------------------- every real receipt holds ---- */

let reconciled = 0;
for (const r of RECEIPTS) {
  const res = reconcile(r.lines, r.totals);
  if (res.ok) {
    reconciled += 1;
    ok(`${r.name} reconciles`);
  } else {
    fail(`${r.name} does not reconcile`, res.problems);
  }
}
console.log(
  `\n     reconciliation rate ${reconciled}/${RECEIPTS.length} = ` +
    `${Math.round((100 * reconciled) / RECEIPTS.length)}%\n`,
);

/* ------------------------------------------------- and the mutations ----- */

/*
 * A reconciler that always returned ok would pass everything above. Each of
 * these breaks one thing and names the check that must notice.
 */
const mutate = (r, f) => {
  const copy = { lines: r.lines.map((l) => ({ ...l })), totals: { ...r.totals } };
  f(copy);
  return reconcile(copy.lines, copy.totals);
};

const mustFail = (what, res, expect) => {
  if (res.ok) return fail(`${what} — but it reconciled anyway`);
  if (!res.problems.some((p) => p.includes(expect))) {
    return fail(`${what} — failed, but not on the right check`, res.problems);
  }
  ok(what);
};

mustFail(
  'a digit changed in a line total is caught',
  mutate(CARREFOUR, (r) => { r.lines[0].totalCents = 686; }),
  'do not multiply out',
);

mustFail(
  'a line dropped entirely is caught by the goods total',
  mutate(COLRUYT, (r) => { r.lines.splice(5, 1); }),
  'items add up to',
);

mustFail(
  'a duplicated line — an overlap between two photos — is caught',
  mutate(CARREFOUR, (r) => { r.lines.push({ ...r.lines[9] }); }),
  'items add up to',
);

mustFail(
  'a missed discount is caught by the paid total, not the goods total',
  mutate(COLRUYT, (r) => { r.lines.pop(); }),
  'was paid',
);

/*
 * The realistic misclassification, and the only one the article check alone can
 * catch: the model reads the weight correctly and calls it a pack count. The
 * line still multiplies out — 0,9 × 1,99 really is 1,79 — so LINE, GOODS and
 * PAID all pass. Only the article count notices that you cannot buy nine tenths
 * of an article.
 */
mustFail(
  'a weight labelled as a pack count is caught by the article count alone',
  mutate(CARREFOUR, (r) => { r.lines[4].multiplierKind = 'count'; }),
  'articles',
);

mustFail(
  'a deposit imported as an item is caught',
  mutate(KAUFLAND, (r) => { r.lines[6].kind = 'item'; }),
  'items add up to',
);

/*
 * And the case the tolerance exists for, in both directions: the Everest weight
 * must pass, and a genuinely wrong figure at the same precision must not.
 */
{
  const res = reconcile([EVEREST.lines[2]], { goodsCents: null, paidCents: null, articleCount: null });
  if (res.badLines.length === 0) ok('a weight printed to 2dp still reconciles');
  else fail('the display-precision tolerance is too tight', res.problems);
}
mustFail(
  '...but a real misread at that precision is still caught',
  mutate(EVEREST, (r) => { r.lines[2].totalCents = 537; }),
  'do not multiply out',
);

/*
 * ---------------------------------------------------------------------------
 * The till's own rounding, which is not a misread
 * ---------------------------------------------------------------------------
 *
 * A real Colruyt line: 2 x 0,89 printed as 1,77. Two times eighty-nine is 178,
 * so this "fails" by exactly one cent — and it is not wrong. The till computes
 * from a unit price it holds to more places than it prints (0,885), and prints
 * the rounded one. Every second line of a promotion looks like this.
 *
 * The tolerance was written for precisely that case; it did not work, because
 * `unitPriceCents` is scaled x100 out of euros while `unitPriceDp` still counts
 * EURO decimals. `halfUlp` returned half a hundredth of a cent where half a
 * cent was meant, so the unit-price term was ~0 whatever the model reported and
 * the tolerance was always the bare 0.5. Found in a live scan: a 36-line PDF
 * that reconciled to the cent overall (gapCents 0) spent 12.5 extra seconds on
 * a repair it did not need, and threw the repair away.
 *
 * Asserted across the values the model can report, because the bug was that
 * NONE of them made any difference.
 */
{
  const rounded = (dp) => [count('PROMO 2 x 0,89', 2, 89, 177, { m: 0, p: dp })];
  const totals = { goodsCents: 177, paidCents: 177, articleCount: null };
  for (const dp of [2, null]) {
    const res = reconcile(rounded(dp), totals);
    if (res.badLines.length === 0) ok(`a till rounding a printed unit price passes (dp=${dp})`);
    else fail(`the line tolerance still ignores display precision (dp=${dp})`, res.problems);
  }
  /*
   * ...and a price printed to a TENTH of a cent has no such excuse: 0,890 x 2
   * is 1,780 exactly, so a 1,77 against it really is a misread. The tolerance
   * must narrow as the print gets more precise, or it is not a tolerance, it is
   * a blanket.
   */
  const precise = reconcile(rounded(3), totals);
  if (precise.badLines.length === 1) ok('...while a more precisely printed price is still checked');
  else fail('the tolerance no longer narrows with precision', precise.problems);
}

/*
 * ---------------------------------------------------------------------------
 * ...and the same line, reported the way the receipt actually prints it
 * ---------------------------------------------------------------------------
 *
 * The line above is a real one, and the text layer of the PDF it came from
 * settles what the paper says: "SCHWEPPES Ginger Beer 25cl | 2 | 0,887 | 1,77".
 * Not 0,89. The till prints a THIRD decimal, and 2 x 0,887 is 1,774, which
 * rounds to exactly the 1,77 printed.
 *
 * So the cleanest reading of that line needs no tolerance at all — it needs the
 * decimal not to be thrown away. `unitPriceCents` is z.number().finite(), not
 * an integer, and has always been able to hold 88.7; the PROMPT was asking for
 * whole cents while separately asking for the decimal count, which cannot both
 * be satisfied. A model doing exactly as it was told produced a line that could
 * not reconcile.
 *
 * Asserted here because a later tidy-up of that prompt line would put the
 * rounding back with nothing to notice.
 */
{
  const asPrinted = [count('SCHWEPPES Ginger Beer 25cl', 2, 88.7, 177, { m: 0, p: 3 })];
  const res = reconcile(asPrinted, { goodsCents: 177, paidCents: 177, articleCount: null });
  if (res.badLines.length === 0) ok('a third decimal, kept, reconciles on its own');
  else fail('a unit price printed to a tenth of a cent still does not reconcile', res.problems);
}

/* ------------------------------------------- the same reduction, twice --- */

/*
 * THE BUG: a saving credited to the shopper twice.
 *
 * Belgian and German tills print a reduction against the product AND again in
 * a savings block near the total. Both are on the paper, both are negative, and
 * a reader asked to transcribe what it sees reports both. Summed, the discount
 * column is double what the shopper actually saved — and it is invisible,
 * because the money moves in the goods and paid columns together and reads as
 * two ordinary total mismatches.
 *
 * The prompt has told the model to take the reduction from the item block and
 * never from the summary since the last attempt at this, and the receipts came
 * back doubled anyway. Which minus sign is the duplicate is not a fact about
 * the text — it is a fact about the arithmetic, so the arithmetic decides.
 *
 * Colruyt is the base for all of these because it is a real receipt that really
 * does carry a real discount, and it reconciles above.
 */
const withLines = (r, extra, totals = {}) => ({
  lines: [...r.lines.map((l) => ({ ...l })), ...extra],
  totals: { ...r.totals, ...totals },
});

const summary = (cents) => ({ ...flat('TOTAAL KORTINGEN', cents), kind: 'discount' });

// The real shape: Colruyt's own -10,00, printed again in the savings block.
const twice = reconcile(...Object.values(withLines(COLRUYT, [summary(-1000)])));
check_('a reduction printed twice still reconciles', twice.ok);
check_(
  '...crediting the saving once, not twice',
  twice.discountCents === -1000,
);
check_('...and it says which line it dropped', twice.doubledDiscounts.length === 1);
check_(
  '...naming the summary rather than the item block',
  twice.doubledDiscounts[0] === COLRUYT.lines.length,
);

/*
 * THE CASE THAT MUST NOT BE TOUCHED, and the reason the printed total is the
 * judge rather than any rule about where a line sat.
 *
 * Two identical reductions that BOTH really happened are indistinguishable from
 * one printed twice by eye. They are not indistinguishable to the total: this
 * receipt was paid 10,00 lower again, so the second -10,00 is real and dropping
 * it would invent a tenner of spending.
 */
const genuine = reconcile(
  ...Object.values(withLines(COLRUYT, [{ ...flat('Korting tweede actie', -1000), kind: 'discount' }], { paidCents: 9739 })),
);
check_('two reductions the total agrees with are both kept', genuine.doubledDiscounts.length === 0);
check_('...and both are counted', genuine.discountCents === -2000);
check_('...and the receipt still reconciles', genuine.ok);

/*
 * Nothing happens without a printed total to check against. A receipt whose
 * total could not be read has no judge, and guessing there would be this rule
 * deleting money on a hunch.
 */
const blind = reconcile(
  ...Object.values(withLines(COLRUYT, [summary(-1000)], { goodsCents: null, paidCents: null })),
);
check_('with no printed total, nothing is dropped', blind.doubledDiscounts.length === 0);
check_('...and the saving stays as read', blind.discountCents === -2000);

/*
 * ONE discount line is never a duplicate of anything. Dropping it would be this
 * rule deciding a receipt's only reduction never happened, on the strength of a
 * total that disagrees for some entirely different reason — a missed item, say.
 */
const lonely = reconcile(
  COLRUYT.lines.map((l) => ({ ...l })),
  { ...COLRUYT.totals, paidCents: 11739 },
);
check_("a receipt's only reduction is never dropped", lonely.doubledDiscounts.length === 0);
check_('...so the mismatch is still reported', !lonely.ok);

/*
 * A gap that no discount line accounts for is left alone. This is the guard
 * against the rule becoming "delete whatever makes the sums work": an item read
 * 37 cents wrong is an item read wrong, and it must still be reported.
 */
const elsewhere = reconcile(
  ...Object.values(withLines(COLRUYT, [summary(-1000)], { paidCents: 10702 })),
);
check_('a gap no reduction explains drops nothing', elsewhere.doubledDiscounts.length === 0);
check_('...and is still reported', !elsewhere.ok);

/*
 * A gap in the other direction is a different fault. A doubled reduction can
 * only ever subtract too MUCH, so a computed total that is too high is never
 * this, and treating it as such would drop a line and make it worse.
 */
const overshoot = reconcile(
  ...Object.values(withLines(COLRUYT, [summary(-1000)], { paidCents: 8739 })),
);
check_('a total that is too high is not this fault', overshoot.doubledDiscounts.length === 0);

/*
 * THE REAL RECEIPT THAT BROKE THE FIRST VERSION.
 *
 * Colruyt Heverlee, 29 August. A 50% coupon printed against the DASH — "Korting
 * bon B102440 −11,99" — and the SAME reduction printed again in the summary
 * block as "Totale korting met Xtra: € 11,99". Two lines, one saving.
 *
 * The first version of the detector handled that, and shipped a doubled
 * discount anyway, because this receipt had a SECOND fault: one item line (the
 * kiwi, €3,15) was never read. The gap was measured against the sum of the
 * lines, so the missing item moved it to €15,14, which matches no discount
 * line, and nothing was dropped.
 *
 * Two independent faults, and the second disabled the fix for the first. That
 * is why the gap now comes from the two PRINTED totals — a difference the model
 * cannot change by failing to read a line.
 */
const COLRUYT_ITEMS = [
  399, 89, 148, 899, 315, 176, 158, 395, 115, 994, 250, 233, 221, 91, 177, 492,
  91, 2398, 205, 249, 159, 189, 956, 99, 319, 576, 343, 199, 77, 214, 117, 79,
  60, 57, 156,
];
const COLRUYT_TOTALS = { goodsCents: 11695, paidCents: 10496, articleCount: null };
const coupon = () => ({ ...flat('Korting bon B102440', -1199), kind: 'discount' });
const xtraSummary = () => ({ ...flat('Totale korting met Xtra', -1199), kind: 'discount' });
const asItems = (cents) => cents.map((c, i) => flat(`item ${i}`, c));

// The fixture's own arithmetic, so a typo in the transcription is caught rather
// than quietly changing what every assertion below is about.
check_(
  'the transcribed receipt adds up to its printed subtotal',
  COLRUYT_ITEMS.reduce((a, b) => a + b, 0) === COLRUYT_TOTALS.goodsCents,
);
check_(
  '...and the coupon takes it to what was paid',
  COLRUYT_TOTALS.goodsCents - 1199 === COLRUYT_TOTALS.paidCents,
);

const colruytWhole = reconcile(
  [...asItems(COLRUYT_ITEMS), coupon(), xtraSummary()],
  COLRUYT_TOTALS,
);
check_('the duplicated coupon is dropped', colruytWhole.doubledDiscounts.length === 1);
check_('...crediting 11,99 once', colruytWhole.discountCents === -1199);
check_('...and the receipt reconciles', colruytWhole.ok);

/*
 * THE CASE THAT ACTUALLY SHIPPED: the same receipt with the kiwi missing.
 *
 * The discount must still be corrected — it is provable from the printed totals
 * either way — and the missing item must still be REPORTED. Fixing one fault
 * silently while hiding the other would be worse than fixing neither.
 */
const colruytNoKiwi = reconcile(
  [...asItems(COLRUYT_ITEMS.filter((_, i) => i !== 4)), coupon(), xtraSummary()],
  COLRUYT_TOTALS,
);
check_(
  'a missing item no longer disables the discount fix',
  colruytNoKiwi.doubledDiscounts.length === 1 && colruytNoKiwi.discountCents === -1199,
);
check_('...and the missing item is still reported', !colruytNoKiwi.ok);
check_(
  '...as a goods mismatch, naming both numbers',
  colruytNoKiwi.problems.some((p) => p.includes('11380') && p.includes('11695')),
);

/*
 * And the same missing item with only ONE coupon, which is a receipt that has
 * a misread line and no duplicate at all. Nothing may be dropped: the printed
 * totals agree with a single 11,99, and taking it away would invent money.
 */
const oneCouponNoKiwi = reconcile(
  [...asItems(COLRUYT_ITEMS.filter((_, i) => i !== 4)), coupon()],
  COLRUYT_TOTALS,
);
check_(
  'a misread item alone drops nothing',
  oneCouponNoKiwi.doubledDiscounts.length === 0 && oneCouponNoKiwi.discountCents === -1199,
);

/*
 * The fallback, for a receipt that prints only what was paid. The line sum is
 * then the only thing to measure against — worse, and better than refusing to
 * act at all.
 */
const noSubtotal = reconcile(
  [...asItems(COLRUYT_ITEMS), coupon(), xtraSummary()],
  { ...COLRUYT_TOTALS, goodsCents: null },
);
check_('with no goods subtotal the line sum is used', noSubtotal.doubledDiscounts.length === 1);

/* ---------------------- a subtotal that was never the subtotal ------------ */

/*
 * COLRUYT PRINTS TOTAAL GOEDEREN 116,95 — and also FOOD INC 86,93, which is
 * the food-only subtotal, and EMCHE EDENRED 86,93, which is what the meal
 * vouchers covered. The same number twice, which is exactly what makes a reader
 * take it for the answer. Every correctly-read line was then reported as wrong.
 *
 * goods + adjustments = paid, and adjustments are deposits (a few euro) or
 * discounts (which make goods LARGER than paid). So a subtotal sitting well
 * BELOW what was paid cannot be the subtotal of the goods.
 *
 * Ignoring it costs one check on a receipt whose subtotal could not be read.
 * Believing it costs every line on the screen.
 */
const usableGoods = (goods, paid, lines) =>
  !reconcile(lines, { goodsCents: goods, paidCents: paid, articleCount: null }).notes.some((n) =>
    n.includes('implausible goods subtotal'),
  );

const colruytLines = [...asItems(COLRUYT_ITEMS), coupon()];

check_(
  'a food-only subtotal is refused',
  !usableGoods(8693, 10496, colruytLines),
);
check_('the real subtotal is used', usableGoods(11695, 10496, colruytLines));
check_(
  '...and refusing it silences the goods check rather than blaming the lines',
  !reconcile(colruytLines, { goodsCents: 8693, paidCents: 10496, articleCount: null })
    .details.some((d) => d.code === 'goods'),
);
/*
 * A DEPOSIT-HEAVY RECEIPT IS NOT THIS. Statiegeld makes goods legitimately
 * smaller than paid, and refusing those would trade a false accusation for a
 * blind spot on every crate of beer in Belgium.
 */
check_('a five-euro deposit is fine', usableGoods(5000, 5500, [flat('x', 5000)]));
check_('...and twelve euros of them', usableGoods(10000, 11200, [flat('x', 10000)]));

/*
 * And the doubled-discount detector must not trust it either. It measures
 * between the printed totals now, so a subtotal twenty euros out would move the
 * gap by twenty euros and match nothing — falling back to the line sum is the
 * behaviour that survives.
 */
const doubledWithBadGoods = reconcile(
  [...asItems(COLRUYT_ITEMS), coupon(), xtraSummary()],
  { goodsCents: 8693, paidCents: 10496, articleCount: null },
);
check_(
  'a refused subtotal does not disable the discount fix',
  doubledWithBadGoods.doubledDiscounts.length === 1 &&
    doubledWithBadGoods.discountCents === -1199,
);

/* ------------------------------ a number that was never a count ---------- */

/*
 * THE TILL NUMBER READ AS AN ARTICLE COUNT.
 *
 * Most receipts do not print a count at all, and the header of one that does
 * not is full of bare numbers — a till, a ticket, an operator code. On the
 * Colruyt receipt above, 64 was read against 35 lines, and the shopper was
 * warned that arithmetic which was perfectly correct did not add up.
 *
 * A warning nobody can act on about a fault that is not there is worse than no
 * check. This one exists to catch a line DUPLICATED across two overlapping
 * photographs, which moves the count by one or two — so it now runs only inside
 * a band wide enough for that and narrow enough to exclude a number that was
 * never a count.
 */
const counted = (n) =>
  reconcile([...asItems(COLRUYT_ITEMS), coupon()], { ...COLRUYT_TOTALS, articleCount: n });
const warnsAboutCount = (r) => r.details.some((d) => d.code === 'count');

check_('a till number is not treated as a count', !warnsAboutCount(counted(64)));
check_(
  '...and the app records that it ignored one',
  counted(64).notes.some((p) => p.includes('implausible article count')),
);
/*
 * As a NOTE. Recorded in `problems` it would fail a receipt that adds up
 * perfectly, because `ok` is derived from that array — strictly worse than the
 * false warning it removes.
 */
check_('...as a note, so the receipt still reconciles', counted(64).ok);
check_('the real count passes quietly', !warnsAboutCount(counted(35)));
/*
 * And the fault it is FOR still fires. Losing that would be trading a false
 * warning for a blind spot, which is the wrong trade — a line duplicated across
 * two photos is cheap enough to miss in the money and is exactly what a count
 * catches.
 */
check_('one duplicated line is still caught', warnsAboutCount(counted(36)));
check_('...and three', warnsAboutCount(counted(38)));
check_('no printed count says nothing', !warnsAboutCount(counted(null)));

/*
 * A POSITIVE line labelled as a discount is not this fault, and must not be
 * deleted to make the books balance.
 *
 * It is a misclassification — a charge the model filed in the wrong column —
 * and the arithmetic here would happily "fix" it by dropping the line, which
 * would hide a real misreading behind a total that suddenly adds up. The
 * direction check is what refuses it: a doubled reduction can only ever
 * subtract too MUCH, so a computed total that comes out too HIGH is never this.
 *
 * Found by mutation. Relaxing that check changed nothing in any fixture here,
 * because two negative lines can never sum to a positive gap — the case it
 * actually protects needs a discount line that is not negative at all.
 */
const mislabelled = reconcile(
  ...Object.values(
    withLines(COLRUYT, [{ ...flat('SERVICEKOST', 500), kind: 'discount' }], { paidCents: 10739 }),
  ),
);
check_('a positive line in the discount column is not dropped', mislabelled.doubledDiscounts.length === 0);
check_('...and the receipt is reported as not adding up', !mislabelled.ok);

/*
 * Two savings blocks, or two products each duplicated: the pair case. Both are
 * dropped together, because either alone leaves the total still wrong.
 */
const pair = reconcile(
  ...Object.values(
    withLines(
      COLRUYT,
      [summary(-1000), { ...flat('KORTING 3+1', -62), kind: 'discount' }, { ...flat('KORTING 3+1', -62), kind: 'discount' }],
      { paidCents: 10677, goodsCents: 11739 },
    ),
  ),
);
check_('two duplicated reductions are both dropped', pair.doubledDiscounts.length === 2);
check_('...leaving the genuine ones', pair.discountCents === -1062);

/* ------------------------------------------------------ classify() ------- */

const cls = (m, u, want) => {
  const got = classify(m, u);
  if (got === want) ok(`classify(${m}, ${u ?? 'null'}) = ${want}`);
  else fail(`classify(${m}, ${u ?? 'null'})`, [`expected ${want}, got ${got}`]);
};
cls(4, null, 'count');
cls(1, null, 'count');
cls(0.9, null, 'measure');
cls(1.208, 'kg', 'measure');
// An integer weight is still a weight — 1 kg of onions is not one onion.
cls(1, 'kg', 'measure');
cls(null, null, 'count');
cls(12, 'pcs', 'count');

/* ---------------------------------------------------- fingerprint() ------ */

{
  const a = fingerprint('Carrefour Market Heverlee', 6110, '2026-08-18T19:27:00Z');
  const b = fingerprint('carrefour market  heverlee', 6110, '2026-08-18T19:27:31Z');
  if (a === b) ok('a re-scan of the same receipt fingerprints the same');
  else fail('the fingerprint moves between scans of one receipt', [a, b]);

  const c = fingerprint('Carrefour Market Heverlee', 6111, '2026-08-18T19:27:00Z');
  if (a !== c) ok('...and a different total is a different receipt');
  else fail('two different totals fingerprint the same');
}

/* ------------------------- the extract function's contract --------------- */

/*
 * The receipt is read by a model, and the fields it returns are the ONLY thing
 * the reconciler above can act on. A field the prompt never explains gets
 * narrated from its name — which is how a count of every list row once became
 * "you grabbed 17 items this week", and how `multiplierDp` would quietly become
 * "however many decimals seem right" rather than "however many were printed".
 *
 * Same assertion as check-recap-payload, for the same reason and against a far
 * more expensive call.
 */
const fn = readFileSync(join(here, '..', '..', '..', 'supabase', 'functions', 'receipt-scan', 'index.ts'), 'utf8');


/**
 * The example ANSWER, and only that — not the paragraph explaining it.
 *
 * The slice used to run to "WHAT EVERY FIELD MEANS", which swept in the prose
 * under the JSON. That prose names fields in order to talk about them, so a
 * field mentioned there counted as demonstrated in the example — the check
 * could be satisfied by a sentence rather than by the thing a model copies.
 */
const exampleJson = (src) => {
  const prompt = src.slice(src.indexOf('const SYSTEM_PROMPT'));
  const text = prompt.slice(0, prompt.indexOf('`;'));
  const from = text.indexOf('{"store"');
  const to = text.indexOf(']}', from);
  return from < 0 || to < 0 ? '' : text.slice(from, to + 2);
};

{
  const schema = fn.match(/const lineSchema = z\.object\(\{[\s\S]*?\n\}\);/);
  const receipt = fn.match(/const receiptSchema = z\.object\(\{[\s\S]*?\n\}\);/);
  if (!schema || !receipt) {
    fail('the receipt schemas are gone or renamed', ['This check cannot verify anything without them.']);
  } else {
    const fields = [
      ...[...schema[0].matchAll(/^  (\w+):/gm)].map((m) => m[1]),
      ...[...receipt[0].matchAll(/^  (\w+):/gm)].map((m) => m[1]),
    ].filter((f) => f !== 'lines');

    const prompt = fn.slice(fn.indexOf('const SYSTEM_PROMPT'));
    const text = prompt.slice(0, prompt.indexOf('`;'));
    const defs = text.slice(text.indexOf('WHAT EVERY FIELD MEANS'), text.indexOf('\nRULES.'));

    // Introduced under the definitions, as `- name:` or `- a / b:`. A mention
    // in a later rule is not a definition — check-recap-payload learned that
    // one the hard way, by passing a deliberately broken prompt.
    const undef = fields.filter((f) => !new RegExp(`\\b${f}\\b\\s*(?::|/)`).test(defs));
    if (undef.length) {
      fail(`${undef.length} extracted field(s) the prompt never explains`, [
        ...undef.map((f) => `  ${f}`),
        '',
        'The model answers from the field NAME when nothing defines it.',
      ]);
    } else {
      ok(`all ${fields.length} extracted fields are defined in the prompt`);
    }

    // And the example object, which is what a model actually copies. The
    // categorize function shipped for weeks answering with two of its five keys
    // because the example named two.
    const example = exampleJson(fn);
    /*
     * `expanded` and `translated` are alternatives — one description per line,
     * in the reader's language — so the example can only ever demonstrate one
     * of them. Whichever it shows, the other must be absent, which is the
     * assertion above. Requiring both here would demand exactly the answer that
     * costs the shopper a second description on every line.
     */
    const ALTERNATIVES = ['expanded', 'translated'];
    const shown = ALTERNATIVES.some((f) => example.includes(`"${f}"`));
    const missing = fields.filter(
      (f) => !example.includes(`"${f}"`) && !(shown && ALTERNATIVES.includes(f)),
    );
    if (missing.length) {
      fail(`${missing.length} field(s) missing from the prompt's example object`, [
        ...missing.map((f) => `  ${f}`),
        '',
        'A model handed an example answers with that example. See fe4d3ba.',
      ]);
    } else {
      ok('...and every one appears in the example object');
    }
  }
}

/*
 * Three structural rules the arithmetic cannot enforce, each of which would
 * silently disable a check above.
 */
check_(
  'the function reconciles server-side rather than trusting the parse',
  /reconcile\(lines, \{/.test(fn),
);
check_(
  'a failed reconciliation is repaired on a stronger model',
  /MODEL_CAREFUL/.test(fn) && /\|\| isBetter\(retryOutcome, firstOutcome\)/.test(fn),
);
/*
 * TWO TRANSCRIPTIONS AT MOST, AND THE SECOND ONE HAS TO EARN IT.
 *
 * This asserted exactly one `ask`, and it was right for the fault it was
 * written about: re-reading every line on a slower model is roughly two
 * thousand output tokens generated twice, and output is what the shopper waits
 * for. A repair — same images, numbers already read, rows in dispute — costs a
 * tenth of that.
 *
 * It is useless against the fault that actually costs money. `DASH platinum
 * 2 x 11,99 = 23,98` came back as `2 x 0,99 = 1,98`, which MULTIPLIES OUT
 * PERFECTLY: it is not in badLines, the repair brief has nothing to point at,
 * and the retry ran and reported success while the receipt was twenty-four
 * euros short. A line dropped entirely, and two adjacent lines whose money got
 * swapped, are the same shape — arithmetically flawless and completely wrong.
 *
 * Those need the pixels read again. So the SIZE of the discrepancy chooses:
 * cents mean a misread digit and get the cheap patch; tens of euros mean a
 * misread LINE and get the re-read. The speed argument is preserved exactly
 * where it applies and abandoned where it was costing correctness.
 */
check_(
  'the receipt is read twice side by side, and at most once more',
  /await Promise\.allSettled\(\[ask\(MODEL_FAST\), ask\(MODEL_FAST\)\]\)/.test(fn) &&
    (fn.match(/await ask\(/g) ?? []).length === 1,
);
check_(
  '...and the second time only when a whole line looks wrong',
  /if \(misreadLine\) \{[\s\S]{0,400}?candidate = await ask\(MODEL_CAREFUL,/.test(fn),
);

/*
 * ---------------------------------------------------------------------------
 * WHICH re-read, once it is a re-read
 * ---------------------------------------------------------------------------
 *
 * Carrefour Market Heverlee, 18-09-2026: 146,42 against a printed 128,11,
 * because for seventeen consecutive rows the amount, the quantity and the unit
 * price all came from the row BELOW the description. Every one of those rows
 * multiplies out, so not one is in badLines — and the re-read that the gap
 * correctly triggered was sent in blind, looked at the same wide gap between
 * the description column and the amount column, and slipped the same way.
 *
 * unexplainedCents is what lets the code tell that case apart from a misread
 * digit, and these assert that the answer is actually USED: a brief that is
 * computed and not sent changes nothing, and nothing else here would notice.
 */
check_(
  'how much of the gap the disputed rows cannot explain is computed',
  /const unexplained = unexplainedCents\(parsed\.lines, result\);/.test(fn),
);
check_(
  '...and a gap they cannot explain means the PAIRING is suspect',
  /const pairingSuspect = unexplained > reReadThreshold \|\| disputed\.length > 0;/.test(fn),
);
check_(
  '...and that is what decides whether the re-read is briefed',
  /candidate = await ask\(MODEL_CAREFUL, pairingSuspect \? RE_READ_PAIRING : null\);/.test(fn),
);

/*
 * The brief must not carry the first answer. A re-read is sent in blind on
 * purpose — shown the reading it is doubting, it anchors on it — so this one
 * says what SHAPE the fault is and never what was read. Asserted as an absence,
 * because the tempting way to make a re-read more accurate is to show it more.
 */
{
  const brief = fn.slice(fn.indexOf('const RE_READ_PAIRING'), fn.indexOf('const REPAIR_PROMPT'));
  check_('the brief names the fault', /multiplied\s*\n?out correctly and still did not add up/.test(brief));
  check_('...and tells the reader to work across a row, not down a column',
    /Do not read the amounts as a column/.test(brief));
  check_('...and carries no line, name or amount from the reading it doubts',
    !/\$\{/.test(brief) && !/parsed\.|result\.|lines\[/.test(brief));
}
check_(
  '...with a small gap still taking the cheap patch',
  /\} else \{[\s\S]{0,700}candidate = applyFixes\(asked, await repair\(/.test(fn),
);
/*
 * The threshold is money, not a count of failed checks. A weighed line rounding
 * against its printed unit price is worth cents; a line read wrong is worth
 * euros, and only the second is worth a second vision call.
 */
check_(
  'the choice is made on how far off the money is',
  /const misreadLine = \(unread\.length === 0 && gapCents > reReadThreshold\) \|\|/.test(fn),
);
check_(
  '...against a euro or one percent, whichever is larger',
  /Math\.max\(100, Math\.round\(0\.01 \* \(parsed\.paidCents \?\? 0\)\)\)/.test(fn),
);
/*
 * AND A RE-READ IS JUDGED ON THE GAP IT CLOSES, not only on how many checks it
 * passes. Two answers can fail the same two checks with one of them twenty
 * euros closer to the paper — `problems.length` alone would throw that away.
 */
check_(
  /*
   * The comparison lives in ONE place, and this asserts the caller no longer
   * keeps a copy. It used to hand-roll `betterGap < gapCents` here — a test
   * blind to a repair that fixes two rows of three, because a bad row moves no
   * printed total and both sides of that comparison are zero. The properties
   * are exercised against isBetter at the end of this file; what matters here
   * is that nothing reconstructs the old one alongside it.
   */
  'the keep test is not re-derived at the call site',
  !/betterGap/.test(fn) && !/better\.problems\.length/.test(fn),
);
check_(
  '...and the repair asks only for corrections',
  /const repair = async \(/.test(fn) && /max_tokens: REPAIR_TOKENS/.test(fn),
);
/*
 * THE REPAIR IS TOLD THE SIZE OF THE GAP.
 *
 * The first version sent only the rows that failed to multiply out, as an
 * either/or against the totals case. On a real Delhaize receipt that pointed at
 * one row while the damage was a different line read sixty cents light: the
 * repair looked exactly where it was told, found nothing, and cost three
 * seconds to change nothing.
 *
 * A totals mismatch names no row, but it names the AMOUNT — and an amount is
 * something you can scan a column of figures for. Both halves go now, because a
 * receipt can have one row whose arithmetic is broken AND a different row read
 * wrongly.
 */
check_(
  '...told which rows do not multiply out',
  /Rows \$\{disputed\.join\(', '\)\} do not multiply out/.test(fn),
);
check_(
  '...AND by how much the totals are out',
  /a difference of \$\{Math\.abs\(gap\)\} cents/.test(fn),
);
check_(
  '...with the direction stated, not left to be worked out',
  /gap > 0 \? 'TOO LOW' : 'TOO HIGH'/.test(fn),
);
/*
 * Not an either/or. `if` twice, never a ternary between them — the ternary is
 * exactly what shipped and exactly what failed.
 */
check_(
  '...and the two are not alternatives',
  /if \(disputed\.length > 0\)/.test(fn) && /for \(const d of details\)/.test(fn),
);
check_(
  '...the reconciler’s own numbers reaching it',
  /await repair\(asked, result\.badLines, result\.details, blank\)/.test(fn),
);
/*
 * And the prompt must not undo it. It used to read "your job is the rows in
 * dispute and nothing else" — precisely the wrong instruction when the evidence
 * is a shortfall against the printed total, because the row responsible for that
 * is usually one nobody named. A better hint and a prompt that forbids acting on
 * it is no better than the old hint.
 */
check_(
  '...and the prompt does not fence it into those rows',
  !/rows in dispute and nothing else/.test(fn) && /not where to stop/.test(fn),
);
/*
 * A CORRECTED ROW MUST STILL MULTIPLY OUT.
 *
 * The repair closed a 60-cent gap against the printed total and the scan still
 * came back with one row not multiplying out. Raising a row's total to make the
 * sums agree breaks that row's own arithmetic unless one of the other two
 * numbers moves with it — and nothing in the prompt said so, while the
 * acceptance rule (fewer problems than before) happily keeps a repair that
 * trades three failures for one.
 */
check_(
  'the repair is told a row it corrects must still multiply out',
  /A ROW YOU CORRECT MUST STILL MULTIPLY OUT/.test(fn) &&
    /Sending a total alone is right only when/.test(fn),
);

/*
 * And the log names the row. "1 line does not multiply out" is a count, and a
 * count cannot be acted on — it says a row is wrong without saying which, so
 * finding it meant reading the paper beside the screen.
 */
/*
 * Scoped to the LOG call, not searched across the file. `badLines:
 * result.badLines,` also appears in the response payload at the bottom of the
 * function, so a whole-file match passed with the log line deleted — it was
 * asserting on the response the device already had.
 */
const logCall = fn.slice(
  fn.indexOf("at: 'receipt-scan',"),
  fn.indexOf('Teach the shared dictionary'),
);
/*
 * The bound is a runaway check on the slice, not a budget for the log. It grew
 * past 3000 when the retry started recording which path it took and how far off
 * the first read was — which is the one thing that says whether the threshold
 * between a patch and a re-read is set anywhere near right.
 */
check_('the log block was found', logCall.length > 100 && logCall.length < 5500);
check_(
  '...and records which retry ran, and how wrong the first read was',
  /gapCents,/.test(logCall) && /retry: retryMs > 0 \?/.test(logCall),
);
check_('the log names which rows failed', /badLines: result\.badLines,/.test(logCall));
check_(
  '...with the three numbers that did not multiply out',
  /badRows: result\.badLines\.map/.test(logCall) &&
    /unit: l\.unitPriceCents, total: l\.totalCents/.test(logCall),
);
/*
 * But NOT what was bought. A function log is not the place for somebody's
 * shopping, and the index is enough to find the row in the response the device
 * already holds.
 */
check_('...and not what was bought', !/badRows[\s\S]{0,300}raw:/.test(logCall));

/*
 * THE REPAIR MAY CORRECT FIGURES, NOT CLASSIFICATIONS.
 *
 * A scan came back with the same 1,09 reduction counted twice. Reclassifying a
 * row moves money between the goods column and the discount column without
 * altering a digit — so it can close any gap the repair is told about, and
 * nothing can contradict it: a wrong figure still has to multiply out, a wrong
 * kind has no check but the totals it was asked to fix.
 *
 * Handing the model the size of the gap is what made that the cheapest move
 * available, so the lever comes off rather than being asked for restraint.
 */
check_('a repair cannot reclassify a row', !/kind: z\.enum\(LINE_KINDS\)[\s\S]{0,40}\n\}\);\n\nconst repairSchema/.test(fn));
check_('...and applyFixes cannot either', !/line\.kind = f\.kind/.test(fn));
check_(
  '...and the prompt says so rather than leaving it implied',
  /WHAT IS NOT YOURS TO CHANGE/.test(fn) &&
    /Do not reclassify a row to make the totals agree/.test(fn),
);

/*
 * And the read is told that the same reduction is printed twice — once beside
 * its item and once in a savings block — because that is the other way one
 * discount becomes two, and it happens before the repair ever runs.
 */
check_(
  'the read is warned about the savings block',
  /THE SAME REDUCTION IS OFTEN PRINTED TWICE/.test(fn) &&
    /Count each reduction ONCE/.test(fn),
);

/*
 * A doubled discount is invisible in the numbers already logged: goods and paid
 * both move, so it reads as two ordinary total mismatches. The tally is what
 * makes it a fact rather than a hypothesis.
 */
check_('the log tallies the columns', /kinds: parsed\.lines\.reduce/.test(logCall));
check_('...and lists every non-item amount', /nonItems: parsed\.lines/.test(logCall));
/*
 * And WHICH reductions were dropped as duplicates.
 *
 * This is a correction made to the model's answer without asking it, so it has
 * to be countable: a rule that fires on one receipt in a thousand and a rule
 * that fires on half of them are different situations, and only one of them
 * says the prompt is still wrong. Unlogged, the correction is invisible in both
 * directions — nobody can tell it is working, and nobody can tell it is
 * over-firing.
 */
check_(
  '...and which reductions it dropped as duplicates',
  /doubledDiscounts: result\.doubledDiscounts\.map/.test(logCall),
);
check_(
  '...still without naming anything bought',
  !/nonItems[\s\S]{0,200}raw:/.test(logCall) && !/nonItems[\s\S]{0,200}product:/.test(logCall),
);

/* --------------------------------------------- the matcher's own prompt -- */

/*
 * A different function, checked here because it is the same failure: the model
 * matched "RODE AZIJN 750G" — red vinegar — to a list row called "red onion",
 * on the one word they share. The device now vetoes that (see receipt.ts), but
 * a veto that has to fire is a round trip nobody needed.
 */
const matcher = readFileSync(
  join(here, '..', '..', '..', 'supabase', 'functions', 'receipt-match', 'index.ts'),
  'utf8',
);
check_(
  'the matcher is told an adjective is not the product',
  /AN ADJECTIVE IS NOT THE PRODUCT/.test(matcher),
);
check_(
  '...and to require the nouns to agree',
  /require\s+those to agree/.test(matcher) && /If the nouns do not agree, answer null/.test(matcher),
);
check_(
  '...and that a shared aisle is not a match either',
  /Two things from the same aisle are not\s+each other/.test(matcher),
);
/*
 * A repair big enough to re-transcribe is a repair that has not understood the
 * question. Capping it means such an answer fails to parse and the first
 * reading stands, rather than costing a second full read to arrive there.
 */
check_(
  '...within a budget too small to re-transcribe',
  /const REPAIR_TOKENS = (\d+)/.test(fn) && Number(fn.match(/const REPAIR_TOKENS = (\d+)/)[1]) <= 2048,
);
/*
 * The repair is handed numbers, not prose. Every name it reads back is a token
 * the shopper waits for, and the names were never in dispute.
 */
check_(
  '...and is not sent the names it does not need',
  /raw: l\.raw\.slice\(0, 40\)/.test(fn) && !/expanded: l\.expanded/.test(fn.slice(fn.indexOf('const repair'))),
);
/*
 * A fix for a row the reading does not have is the one answer that could
 * corrupt a good line, and renumbering is exactly what the prompt forbids.
 */
check_(
  'a fix for a line that does not exist is dropped',
  /const line = lines\[f\.i\];\s*if \(!line\) continue;/.test(fn),
);
/*
 * The lexicon offer has to carry an EMOJI. offerToLexicon drops any candidate
 * without one, so an offer built from the expansion alone would be a silent
 * no-op — the compounding this feature depends on, quietly doing nothing.
 */
check_(
  'lexicon offers carry the glyph the matcher actually compares',
  /emoji: l\.emoji as string/.test(fn) && /l\.emoji\)/.test(fn),
);
check_(
  '...filed under the RAW printed line, not the expansion',
  /term: l\.raw/.test(fn),
);
/* Images are the cost. An unbounded one is somebody else's budget. */
check_('image size and count are bounded', /MAX_IMAGE_CHARS/.test(fn) && /MAX_IMAGES/.test(fn));
check_(
  'the budget reservation counts the images, not just the prompt',
  /images!\.length\) \* IMAGE_CHARS/.test(fn) && /const IMAGE_CHARS = 4_784 \* 3;/.test(fn),
);
/*
 * ...and a PDF is reserved as a read, not as a prompt.
 *
 * Its pages are rendered and read as images, so a document costs roughly what
 * a two-photograph receipt costs. Reserved as text — which is what a
 * prompt-only estimate produces — it would under-reserve by about an order of
 * magnitude, on the one endpoint where that matters, and the rate cap would
 * stop meaning anything for the source people are most likely to use twice in
 * a row.
 */
check_(
  '...and a PDF is reserved as pages, not as prose',
  /document \? 2 : images!\.length/.test(fn),
);

/*
 * The model has no clock. Without today's date it cannot distinguish a receipt
 * dated in the future from one it misread — and it does misread them: a Colruyt
 * receipt printed 30/07/2026 came back as 2028, on two separate scans.
 *
 * The device catches an impossible date and substitutes now(), so nothing bad
 * lands either way. But a substituted date is a worse answer than a correct
 * one, and the fix costs one line of context.
 */
if (/Today is \$\{new Date\(\)\.toISOString\(\)/.test(fn)) {
  ok("today's date is sent with the images");
} else {
  fail("today's date is sent with the images", [
    'The prompt tells the model a receipt cannot be dated after today, which',
    'is only checkable if it is told what today is.',
  ]);
}

check_('...and the prompt says a future date is a misreading', /A receipt cannot be dated in the future/.test(fn));

/*
 * The expansion is what the app SHOWS and what an unmatched line becomes in the
 * pantry, so what the prompt asks for there is load-bearing. Two things:
 * the brand must stay out of it (it has its own field, and a brand inside a
 * product name fragments that item's history), and the model is expected to
 * correct the camera's slips rather than pass DOUNE through as a product word.
 */
{
  const promptText = fn.slice(fn.indexOf('const SYSTEM_PROMPT'));
  const defs = promptText.slice(promptText.indexOf('- expanded:'), promptText.indexOf('- translated:'));
  /*
   * The rule moved. It used to sit on `expanded`, which was being asked to be a
   * readable description AND the item's identity at once — and the model
   * resolved that tension toward description every time, so pantry entries came
   * out as "Provital toast 50 pieces" and "1 litre Delhaize full fat milk".
   *
   * Two fields now, one job each: `product` is short and is what the shopper
   * ends up with, `expanded` is complete and is what the purchase history
   * shows. Asserting both, because the pair only works if each stays in its
   * lane.
   */
  const productDef = promptText.slice(promptText.indexOf('- product:'), promptText.indexOf('- expanded:'));
  check_('the PRODUCT name is asked for without brand, size or count', /No brand, no size, no pack count/.test(productDef));
  check_('...and short enough to be a pantry entry', /Two or three words/.test(productDef));
  check_('...in the reader’s language, since it becomes their item', /READER's language/.test(productDef));
  check_('the expansion is allowed to be complete', /completeness is what matters here/.test(defs));
  check_('...and is where scanning slips get corrected', /FIX what the camera got wrong/i.test(defs));
  check_('...but never a number', /never a number/.test(defs));
}

/*
 * The weighed-item lesson, which has now been wrong in two opposite directions
 * and is the only part of this prompt with a scar worth guarding.
 *
 * It first taught one layout — Carrefour, measurement UNDER the name — and
 * keyed the split-row test to a zero total. An ALDI receipt prints the
 * measurement ABOVE the name, and the extractor put money on it, so the row
 * became a seventh product and the bananas were imported twice.
 *
 * The repair taught both layouts and asked the model to join the rows itself.
 * That was worse. It joined the ALDI measurement to the row above — an
 * unrelated bottle of Coke — and, needing a total for the line it had invented,
 * wrote 0,88 over the 1,79 printed beside the Coke. The receipt came to 9,43
 * against a printed 10,34, and the 1,79 was gone: no arithmetic downstream can
 * recover money that was never transcribed.
 *
 * So the model no longer decides. It transcribes both rows and foldContinuations
 * joins them, from the arithmetic, under the fixtures above. These assertions
 * hold that line, because the tempting edit is always to ask the model for a
 * tidier answer.
 */
{
  const promptText = fn.slice(fn.indexOf('const SYSTEM_PROMPT'));
  const weighed = promptText.slice(
    promptText.indexOf('WEIGHED ITEMS ARE PRINTED'),
    promptText.indexOf('- store:'),
  );
  check_('the weighed-item lesson is findable at all', promptText.includes('WEIGHED ITEMS ARE PRINTED'));

  /*
   * The ONE-row till, and the reason this assertion exists. The replacement
   * text opened "A WEIGHED ITEM IS PRINTED ON TWO ROWS" — a flat statement that
   * is false for Colruyt, which prints the name, the weight, the price per kilo
   * and the total on a single row. The sentence it replaced ("however many rows
   * it is printed on") covered both, and nothing in this file could have caught
   * the loss: every fixture here is hand-written lines, so no guard exercises
   * the prompt's effect on a layout it describes wrongly.
   */
  check_('...and covers the till that prints a weighing on ONE row',
    /ONE row/.test(weighed) && /Colruyt/.test(weighed));
  check_('...telling the model that row is already complete',
    /nothing to join/.test(weighed));

  check_('the prompt shows the measurement printed ABOVE its item', /0,762 kg x 1,15 EUR\/kg\s*\n\s*BANAAN LOS/.test(weighed));
  check_('...as well as below it', /TOMATE\(S\)[^\n]*\n\s*0,602 kg x 2,99 EUR\/kg/.test(weighed));

  /*
   * The two that matter. The model must be told NOT to join the rows, and told
   * the measurement row carries no money — without the second, the arithmetic
   * rule further down the prompt makes a zero total look like a mistake and the
   * model invents one, which is how the 1,79 was destroyed.
   */
  check_('...and is told to leave the joining alone', /DO NOT JOIN THEM YOURSELF/.test(weighed));
  check_('...and that a measurement row carries no money of its own', /totalCents 0/.test(weighed));
  check_('...with the exception spelled out where the arithmetic rule is stated',
    /measurement row is the one exception/.test(promptText));

  /*
   * Asserted as an ABSENCE. "A WEIGHED ITEM IS ONE LINE" is the retracted
   * instruction: it reads as a tidier, more confident rule than the one that
   * replaced it, and it is the sentence that asks the model to do the joining.
   */
  check_('...and is NOT asked for one merged line', !/A WEIGHED ITEM IS ONE LINE/.test(promptText));
}

/* --------------------------------------- the retry, and what it is worth --- */

/*
 * The retry is a whole second vision call on a slower model — the single
 * largest thing a shopper waits for. A seventeen-line Delhaize receipt took
 * over two minutes, and most of that was reading it twice.
 *
 * The COUNT check does not justify that. It already accepts two conventions
 * because the chains disagree with each other, so a receipt satisfying neither
 * is usually a third convention nobody has catalogued — and re-reading the
 * pixels cannot fix a counting rule. The money checks are the opposite: they
 * are evidence that a NUMBER was misread, which is exactly what a better look
 * fixes.
 */
{
  const codesOf = (r) => r.details.map((d) => d.code).join(',');

  // A count-only failure, built by claiming an article count nothing supports.
  /*
   * Eight lines claiming nine articles — one duplicated line's worth, which is
   * the fault this check is for.
   *
   * It was one line claiming nine, and that stopped being a count mismatch when
   * the plausibility band arrived: a receipt reading one line against nine
   * articles has not duplicated anything, it has misread a number. The fixture
   * was testing the plumbing with an input the rule now correctly refuses.
   */
  const countOnly = reconcile(
    Array.from({ length: 8 }, (_, i) => ({
      raw: `A${i}`, kind: 'item', multiplier: 1, multiplierKind: 'count', multiplierDp: 0,
      unitPriceCents: 100, unitPriceDp: 2, totalCents: 100,
    })),
    { goodsCents: 800, paidCents: 800, articleCount: 9 },
  );
  check_('a count-only mismatch is coded as such', codesOf(countOnly) === 'count');
  check_('...and nothing about money is claimed', !countOnly.details.some((d) => MONEY_CODES.includes(d.code)));

  // A line that does not multiply out.
  const badLine = reconcile(
    [
      { raw: 'A', kind: 'item', multiplier: 2, multiplierKind: 'count', multiplierDp: 0,
        unitPriceCents: 100, unitPriceDp: 2, totalCents: 500 },
    ],
    { goodsCents: 500, paidCents: 500, articleCount: 2 },
  );
  check_('a misread number IS coded as money', badLine.details.some((d) => d.code === 'line'));
  check_('...so it is worth a second look', badLine.details.some((d) => MONEY_CODES.includes(d.code)));

  check_(
    'every failed check contributes a code',
    countOnly.problems.length === countOnly.details.length &&
      badLine.problems.length === badLine.details.length,
  );
}

{
  const gate = /const worthRetrying =\s*unread\.length > 0 \|\| disputed\.length > 0 \|\| result\.details\.some\(\(d\) => MONEY_CODES\.includes\(d\.code\)\);/;
  check_('the function gates its retry on money, or on a price nobody could read', gate.test(fn));
  check_(
    '...and only retries when the first read actually failed',
    /if \(worthRetrying\) \{/.test(fn) && fn.match(/await repair\(/g)?.length === 1,
  );
}

{
  check_(
    'the prompt asks for null fields to be omitted',
    /OMIT any field you would answer null/.test(fn),
  );
  /*
   * ONE DESCRIPTION PER LINE, and this is the rule that costs real time.
   *
   * `expanded` and `translated` are the same sentence in two languages, and the
   * app shows one of them — displayName prefers `translated` and falls back.
   * Asking for both on a Dutch receipt read in English is a whole second
   * description typed per line, on the one field that is a sentence rather than
   * a number, and output is what the shopper waits for: a 93-second read that
   * the phone gave up on before it finished.
   *
   * The rule used to be half-stated — drop `translated` when it would repeat
   * `expanded` — which covers a Dutch reader and says nothing about the case
   * that actually costs anything.
   */
  check_(
    '...and for exactly one description per line, never the pair',
    /WRITE THE DESCRIPTION ONCE/.test(fn) && /Never both\./.test(fn),
  );
  /*
   * And the EXAMPLE has to obey it. A model handed an example answers with that
   * example whatever the prose says — the example here demonstrated writing
   * both, on the very line the prose was about to forbid.
   */
  {
    check_(
      '...which the example object demonstrates rather than contradicts',
      !(exampleJson(fn).includes('"expanded"') && exampleJson(fn).includes('"translated"')),
    );
  }
  check_(
    'no `name` field is asked for, because `raw` is the printing',
    !/^\s*name: z\./m.test(fn),
  );
}

{
  check_('the read is timed', /readMs = Date\.now\(\) - started;/.test(fn));
  check_('...and so is the retry', /retryMs = Date\.now\(\) - retryAt;/.test(fn));
  check_(
    '...and both are logged, so "it took two minutes" is answerable',
    /at: 'receipt-scan'/.test(fn) && /readMs,/.test(fn) && /retryMs,/.test(fn),
  );
}

/* ----------------------------- the prompt rules this receipt forced ------- */

/*
 * A Delhaize receipt came back with every price from the seventh line down
 * shifted onto the product above it. The model had read the names down one
 * column and the amounts down the other, and a single missed row put every
 * remaining amount against the wrong thing — with each amount genuinely
 * present on the paper, so nothing looked invented.
 *
 * Two rules answer it, and the second is the one that matters most: the printed
 * totals are the only thing on the receipt that can CONTRADICT the model. A
 * subtotal derived from its own lines agrees with its own lines however wrong
 * they are, which turns the whole reconciliation into a tautology.
 */
check_('the prompt says to read across rows, not down columns', /READ ACROSS EACH ROW, NEVER DOWN THE COLUMNS/.test(fn));
check_('...and names the failure it prevents', /shifts every\s+remaining price onto the wrong product/.test(fn));
check_('the model is told to check its own sum first', /ADD UP THE LINES YOU HAVE WRITTEN AND COMPARE THE SUM WITH\s+THE PRINTED TOTAL/.test(fn));
check_('...and never to move the printed total to fit', /Do not adjust the\s+printed total to fit your lines/.test(fn));
check_('goodsCents is READ, never derived', /READ IT OFF THE PAPER\. Never add up your own lines/.test(fn));
check_('...and so is paidCents', /paidCents: the amount actually paid, also READ OFF THE PAPER and never\s+computed/.test(fn));
check_('the date rule names the middle number', /The middle number is the month/.test(fn));

/* ------------------ the numbers travel; the sentence is the client's ------ */

/*
 * The reconciler used to write the sentence and the review sheet printed it
 * verbatim, so a shopper holding a receipt that says €48,02 was shown
 *
 *     ITEMS ADD UP TO 4827 BUT THE RECEIPT SAYS 5020
 *
 * — cents as bare integers, in English, on a phone that might be running in any
 * of seven languages. Neither is fixable on a server: the separator, the symbol
 * and its position come from the reader's locale, and so does the language.
 */
{
  const r = reconcile(
    [
      { raw: 'A', kind: 'item', multiplier: 1, multiplierKind: 'count', multiplierDp: 0,
        unitPriceCents: 100, unitPriceDp: 2, totalCents: 100 },
    ],
    /*
     * The count is 4 rather than 9. One line against nine articles is outside
     * the plausibility band now and is correctly ignored, so it produced no
     * count detail at all — and this block is about the SHAPE of a detail, not
     * about whether the rule fires.
     */
    { goodsCents: 4827, paidCents: 4718, articleCount: 4 },
  );

  const goods = r.details.find((d) => d.code === 'goods');
  check_('a goods failure carries both numbers, in cents', goods.got === 100 && goods.printed === 4827);

  const paid = r.details.find((d) => d.code === 'paid');
  check_('...and so does a paid failure', paid.got === 100 && paid.printed === 4718);

  const count = r.details.find((d) => d.code === 'count');
  check_(
    'a count failure carries BOTH readings it accepts',
    count.units === 1 && count.asLines === 1 && count.printed === 4,
  );

  check_(
    'no detail carries a formatted string',
    r.details.every((d) => Object.values(d).every((v) => typeof v === 'number' || typeof v === 'string' && d.code === v)),
  );
}

check_(
  'the wire sends the details, not the prose',
  /problems: details,/.test(fn) && /const details: ScanProblem\[\] =[^;]*\.\.\.result\.details, \{ code: 'prices', rows: unsure \}/.test(fn),
);
check_(
  '...and the prose survives only in the log',
  /problems: result\.problems,/.test(fn) && /at: 'receipt-scan'/.test(fn),
);

/* ============================================================================
 * KEEPING THE BETTER OF TWO ANSWERS
 * ==========================================================================*/

/*
 * The retry's verdict, which for two whole scans in the production log was
 * "throw it away".
 *
 * A six-item receipt came back with badLines [3,4,8], spent twelve seconds on
 * a repair, and shipped the FIRST reading. A Colruyt receipt spent eighty
 * seconds — seventy-one percent of the entire wait — on a full re-read and
 * shipped the first reading too. Both were discarded by a test that could not
 * see the improvement it was written to look for:
 *
 *   `problems.length` counts failed CHECKS, not failed rows. Three bad lines
 *   push one string, exactly as one bad line does. Fix two of the three and
 *   the count is unchanged.
 *
 *   the money gap is 0 whenever the only complaint is `line`, because a row
 *   that does not multiply out moves neither printed total. So the other half
 *   of the test compared 0 against 0.
 *
 * `lines` was in the Problem type the whole time and nothing read it.
 */
const outcome = (gapCents, badLines, problems) => ({ gapCents, badLines, problems });

is(
  'a repair that fixes two rows of three is kept',
  isBetter(outcome(0, 1, 1), outcome(0, 3, 1)),
  true,
);
is(
  '...which the old test could not see',
  // Both halves of it, spelled out: neither fires on that case.
  outcome(0, 1, 1).problems < outcome(0, 3, 1).problems ||
    outcome(0, 1, 1).gapCents < outcome(0, 3, 1).gapCents,
  false,
);
is(
  'a re-read twenty euros closer is kept',
  isBetter(outcome(230, 2, 1), outcome(2230, 2, 1)),
  true,
);
/*
 * MONEY FIRST, and this is the case that says why the three are compared in
 * order rather than added up. A repair that tidies every row while moving the
 * total further from the paper has not helped: the banner is about the total.
 */
is(
  'rows fixed do not buy a worse total',
  isBetter(outcome(500, 0, 1), outcome(100, 4, 1)),
  false,
);
is(
  '...nor does a smaller problem count',
  isBetter(outcome(500, 3, 0), outcome(100, 3, 2)),
  false,
);
// An answer that is merely DIFFERENT loses. The first read is already paid
// for, and a tie means the retry bought nothing.
is('an identical outcome is not better', isBetter(outcome(770, 0, 1), outcome(770, 0, 1)), false);
is('a worse one is not better', isBetter(outcome(900, 0, 1), outcome(770, 0, 1)), false);
is(
  'problems only break a tie the first two cannot',
  isBetter(outcome(0, 0, 1), outcome(0, 0, 2)),
  true,
);

/*
 * And the score is read off a real ReconcileResult, not just compared as a
 * struct — `outcomeOf` reaching into the wrong field would leave every
 * assertion above passing while the retry went on discarding good answers.
 */
const threeBad = reconcile(
  [count('A', 1, 100, 100), count('B', 2, 100, 500), count('C', 2, 100, 500)],
  { goodsCents: null, paidCents: null, articleCount: null },
);
is('outcomeOf counts the bad rows', outcomeOf(threeBad).badLines, 2);
is('...and reports no gap when no total is printed', outcomeOf(threeBad).gapCents, 0);
const paidOff = reconcile([count('A', 1, 1000, 1000)], {
  goodsCents: null,
  paidCents: 1770,
  articleCount: null,
});
is('outcomeOf measures the gap in cents', outcomeOf(paidOff).gapCents, 770);

/* ------------------- the caller has to actually use the verdict ----------- */

check_(
  'the retry keeps its answer through isBetter',
  /if \(settles \|\| \(better\.ok && stillUnread <= unread\.length\) \|\| isBetter\(retryOutcome, firstOutcome\) \|\| fewerHoles\)/.test(fn),
);
/*
 * The log has to say what the retry DID. It recorded which branch was chosen
 * and the first read's gap, and nothing about the second answer — so "ran and
 * was discarded", "ran and helped" and "threw" printed the same line, and the
 * one question the escalation exists to answer was the one its own
 * instrumentation could not.
 */
check_('the log says whether the retry was kept', /retryKept,/.test(fn));
check_('...with the outcome it was judged on', /retryGapCents: retryOutcome\?\.gapCents/.test(fn));
check_('...and names a retry that threw', /retryError/.test(fn) && /err instanceof Error/.test(fn));
/*
 * `result.ok || retryMs > 0 ? ... : 'none'` reads as one condition and is two.
 * A first pass that reconciles cleanly never enters the retry block, and
 * `result.ok` made it log 'patch' — every clean scan claiming a repair that
 * never happened.
 */
check_(
  'the retry label follows the clock, not the verdict',
  /retry: retryMs > 0 \?/.test(fn) && !/retry: result\.ok \|\|/.test(fn),
);

/* ------------------------------------------------------------------------- */
/* A weighed item printed over two rows is one line                          */
/* ------------------------------------------------------------------------- */

/*
 * From a real review sheet: three rows offered for import called "0.253 KG",
 * "0.334 KG" and "0.150 KG", each costing nothing. They are not products. They
 * are the second row of a weighed item — Carrefour prints the money on one row
 * and the measurement under it — and the extractor, told to transcribe every
 * printing exactly once, transcribed both.
 *
 * Nothing about that is random: the same layout gives the same result every
 * time, because the instruction and the paper are each unambiguous and disagree.
 * The reconciliation caught the damage (the sheet said "2,18 off what the
 * receipt says was paid") but a warning is not a fix — those rows were still
 * on screen, ticked, above an Import button.
 */
{
  const split = [
    { raw: 'TOMATE(S)', kind: 'item', multiplier: null, multiplierKind: 'count',
      multiplierDp: null, unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 180 },
    { raw: '0,602 kg x 2,99 EUR/kg', kind: 'item', multiplier: 0.602, multiplierKind: 'measure',
      multiplierDp: 3, unit: 'kg', unitPriceCents: 299, unitPriceDp: 2, totalCents: 0 },
  ];
  const folded = foldContinuations(split);

  if (folded.length === 1) ok('a weight row is folded into the item above it');
  else fail('the continuation row survived as a product', [`${folded.length} lines out of 2`]);

  const host = folded[0];
  if (host && host.multiplier === 0.602 && host.unit === 'kg' && host.unitPriceCents === 299) {
    ok('...carrying its weight and unit price up with it');
  } else {
    fail('the fold dropped what the second row was holding', [JSON.stringify(host)]);
  }

  /*
   * And the folded line has to RECONCILE, which is the whole point of moving
   * the unit rather than only the number: 0.602 with no unit reads as a count
   * of packs, and 0.602 x 299 would then be judged against a tolerance built
   * for whole articles.
   */
  const res = reconcile(folded, { goodsCents: 180, paidCents: 180, articleCount: null });
  if (res.badLines.length === 0) ok('...and the item it rebuilt multiplies out');
  else fail('the rebuilt line does not reconcile', res.problems);
}

/*
 * ---------------------------------------------------------------------------
 * The receipt this was written for, as the paper actually prints it
 * ---------------------------------------------------------------------------
 *
 * Carrefour Market Heverlee, 08-09-2026. Every weighed line is two rows:
 *
 *     BULK LOOK            1   8,99    1,35
 *     0,150 Kg
 *
 * The leading 1 is the ARTICLE COUNT — every weighed line carries it — and the
 * price beside it is per kilo. So the host arrives with a multiplier already
 * set, which is what defeated the first version of the fold: it took the weight
 * only when the host had none, dropped the row, and left a line claiming one
 * article at 8,99 that cost 1,35. Tidier than the phantom row and just as wrong.
 *
 * All seven of them, because the fix has to hold for the receipt and not for
 * the one line that was easiest to reason about.
 */
{
  const weighed = [
    ['AARDAPPELEN/PDT', 149, 94, 0.631],
    ['TOMATE(S)N', 299, 180, 0.602],
    ['BONEN/HARICOTS PR', 399, 101, 0.253],
    ['PAPRIK/POIVR.GR/VE', 349, 60, 0.172],
    ['WORTELEN/CAROTTES', 125, 85, 0.68],
    ['AUBERGINE', 249, 83, 0.333],
    ['BULK LOOK', 899, 135, 0.15],
  ];
  const rows = [];
  for (const [name, perKg, total, kg] of weighed) {
    rows.push({ raw: name, kind: 'item', multiplier: 1, multiplierKind: 'count', multiplierDp: 0,
      unit: null, unitPriceCents: perKg, unitPriceDp: 2, totalCents: total });
    rows.push({ raw: `${String(kg).replace('.', ',')} Kg`, kind: 'item', multiplier: kg,
      multiplierKind: 'measure', multiplierDp: 3, unit: 'kg',
      unitPriceCents: null, unitPriceDp: null, totalCents: 0 });
  }

  const folded = foldContinuations(rows);
  if (folded.length === weighed.length) ok(`all ${weighed.length} weight rows fold away`);
  else fail('a weight row survived as a product', [`${folded.length} lines out of ${weighed.length}`]);

  const kept = folded.filter((l, i) => l.multiplier === weighed[i]?.[3] && l.unit === 'kg');
  if (kept.length === weighed.length) ok('...each leaving its weight on the item above');
  else fail('the article count won over the weight', [`${kept.length} of ${weighed.length} adopted`]);

  /*
   * And the whole section reconciles, which is the claim that matters: the
   * fold is only right if the receipt agrees with it afterwards.
   */
  const goods = weighed.reduce((n, w) => n + w[2], 0);
  const res = reconcile(folded, { goodsCents: goods, paidCents: goods, articleCount: null });
  if (res.badLines.length === 0) ok('...and every rebuilt line multiplies out');
  else fail('rebuilt lines do not reconcile', [JSON.stringify(res.badLines), ...res.problems]);
}

/*
 * The price may be printed on EITHER row, and the comparison has to find it.
 *
 * This till puts the name and the money on the first row and the whole
 * measurement — weight and price per kilo — underneath. So the host has a
 * multiplier (the article count) and NO price, and judging the fit against the
 * host's own row alone finds nothing to judge with: the weight is refused and
 * the line is left claiming one article for 1,80.
 */
{
  const priceBelow = [
    { raw: 'TOMATE(S)N', kind: 'item', multiplier: 1, multiplierKind: 'count', multiplierDp: 0,
      unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 180 },
    { raw: '0,602 kg x 2,99 EUR/kg', kind: 'item', multiplier: 0.602, multiplierKind: 'measure',
      multiplierDp: 3, unit: 'kg', unitPriceCents: 299, unitPriceDp: 2, totalCents: 0 },
  ];
  const [host] = foldContinuations(priceBelow);
  if (host && host.multiplier === 0.602 && host.unitPriceCents === 299) {
    ok('a price printed on the weight row is still found');
  } else {
    fail('the fit was judged with no price to judge it by', [JSON.stringify(host)]);
  }
}

/*
 * ...and a host that was ALREADY right is not overwritten.
 *
 * `better` is what makes this safe to run on every receipt. A stray row whose
 * weight is worse than the one the item already carries must lose — adopting
 * whatever the second row says would let one bad reading undo a good one.
 */
{
  const hostIsRight = [
    { raw: 'TOMATE(S)N', kind: 'item', multiplier: 0.602, multiplierKind: 'measure', multiplierDp: 3,
      unit: 'kg', unitPriceCents: 299, unitPriceDp: 2, totalCents: 180 },
    { raw: '0,999 kg', kind: 'item', multiplier: 0.999, multiplierKind: 'measure', multiplierDp: 3,
      unit: 'kg', unitPriceCents: null, unitPriceDp: null, totalCents: 0 },
  ];
  const [host] = foldContinuations(hostIsRight);
  if (host && host.multiplier === 0.602) ok('...and a worse weight never displaces a good one');
  else fail('the fold overwrote a line that already reconciled', [JSON.stringify(host)]);
}

/*
 * A real product is never touched, and BOTH conditions are why. A line can be
 * named like a quantity — "1KG BANANEN" is a product — and a line can be free.
 * Only a line that is both is a row split by mistake.
 */
{
  const priced = [
    { raw: 'BONI bananen', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 125, unitPriceDp: 2, totalCents: 125 },
    { raw: '1 kg zak aardappelen', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 199, unitPriceDp: 2, totalCents: 199 },
  ];
  if (foldContinuations(priced).length === 2) ok('a quantity-shaped line that COSTS something is left alone');
  else fail('the fold ate a real product', []);

  const freeButNamed = [
    { raw: 'BONI bananen', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 125, unitPriceDp: 2, totalCents: 125 },
    { raw: 'GRATIS PROEFSTAAL', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 0, unitPriceDp: 2, totalCents: 0 },
  ];
  if (foldContinuations(freeButNamed).length === 2) ok('...and so is a free line with a real name');
  else fail('the fold ate a free sample', []);
}

/*
 * Nothing to fold onto. A continuation row cannot be the first line — there is
 * no row above it — and folding into `out[-1]` would throw.
 */
{
  const orphan = [
    { raw: '0,602 kg', kind: 'item', multiplier: 0.602, multiplierKind: 'measure',
      multiplierDp: 3, unit: 'kg', unitPriceCents: null, unitPriceDp: null, totalCents: 0 },
  ];
  /*
   * Wrapped, because without the guard this THROWS rather than returning the
   * wrong answer — `out[out.length - 1]` on an empty array is undefined, and
   * the fold then reads a property off it. In the function that lands in the
   * catch around the read and becomes a 422: the whole receipt lost, after
   * being paid for. A mutation should fail an assertion by name, not take the
   * suite down with a stack trace that reads like a broken harness.
   */
  let kept = null;
  try {
    kept = foldContinuations(orphan);
  } catch (err) {
    fail('a leading weight row must not throw', [String(err)]);
  }
  if (kept && kept.length === 1) ok('a leading weight row has nothing to fold into and is kept');
  else if (kept) fail('the fold dropped a row it could not attach', []);
}


/*
 * ---------------------------------------------------------------------------
 * ALDI Leuven, 14-09-2026 — the measurement printed ABOVE its item
 * ---------------------------------------------------------------------------
 *
 *     COCA COLA ZERO 1L          1,79
 *     COCA-COLA REGULAR 1L       1,79
 *       0,762 kg x 1,15 EUR/kg
 *     BANAAN LOS                 0,88
 *     ROYAL GALA 1,5KG           2,39
 *     GEMENGD BOEKET             3,49
 *     TE BETALEN                10,34
 *
 * The printed rows come to 10,34 exactly. The scan returned SIX lines coming to
 * 11,22 — the bananas twice, once as themselves and once as their own weight —
 * and the review sheet offered all six for import under a warning that it was
 * 0,88 over. 0,88 is the bananas.
 *
 * Both signals the older rule relies on are missing here. The measurement is
 * printed above its item rather than below, so the row above it is an unrelated
 * bottle of Coke; and it is not free, because the extractor read the 0,88 onto
 * it as well. Every fixture below is transcribed from the paper.
 */
{
  const aldi = [
    { raw: 'COCA COLA ZERO 1L', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 179, unitPriceDp: 2, totalCents: 179 },
    { raw: 'COCA-COLA REGULAR 1L', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 179, unitPriceDp: 2, totalCents: 179 },
    { raw: '0,762 kg x 1,15 €/kg', kind: 'item', multiplier: 0.762, multiplierKind: 'measure',
      multiplierDp: 3, unit: 'kg', unitPriceCents: 115, unitPriceDp: 2, totalCents: 88 },
    { raw: 'BANAAN LOS', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 88 },
    { raw: 'ROYAL GALA 1,5KG', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 239, unitPriceDp: 2, totalCents: 239 },
    { raw: 'GEMENGD BOEKET', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 349, unitPriceDp: 2, totalCents: 349 },
  ];
  const folded = foldContinuations(aldi);

  if (folded.length === 5) ok('a weight row printed ABOVE its item is folded downward');
  else fail('the ALDI measurement row survived as a product', [`${folded.length} lines out of 6`]);

  /*
   * Into the bananas, not into the Coke above it. Asserted by NAME, because a
   * fold that removes the row and attaches it to the wrong neighbour restores
   * the total while quietly turning a 1,79 bottle into 0,762 kg of something —
   * the count would pass and the line would be nonsense.
   */
  const host = folded.find((l) => l.raw === 'BANAAN LOS');
  if (host && host.multiplier === 0.762 && host.unit === 'kg' && host.unitPriceCents === 115) {
    ok('...into the item below it, carrying its weight and unit price');
  } else {
    fail('the weight landed on the wrong neighbour', [JSON.stringify(host ?? null)]);
  }

  const coke = folded.find((l) => l.raw === 'COCA-COLA REGULAR 1L');
  if (coke && coke.multiplier === 1 && coke.unit == null) ok('...leaving the row above untouched');
  else fail('the fold rewrote the line above the measurement', [JSON.stringify(coke ?? null)]);

  /*
   * And the receipt adds up again. This is the number the shopper was shown:
   * 11,22 against a printed 10,34, with an Import button under it.
   */
  const sum = folded.reduce((acc, l) => acc + l.totalCents, 0);
  if (sum === 1034) ok('...and the six lines that came to 11,22 now come to 10,34');
  else fail('the folded receipt still does not match what was paid', [`${sum} vs 1034`]);

  const res = reconcile(folded, { goodsCents: null, paidCents: 1034, articleCount: null });
  if (res.badLines.length === 0 && res.problems.length === 0) ok('...with every line multiplying out');
  else fail('the rebuilt ALDI receipt does not reconcile', res.problems);
}

/*
 * The named-weight product on that same receipt, which must NOT fold.
 *
 * "ROYAL GALA 1,5KG" is a bag of apples whose name happens to contain a weight,
 * sitting directly under the item the measurement row was folded into. It is
 * the line most at risk from a pattern that reaches for anything with a "kg" in
 * it, and the app read it correctly — so this is a regression fixture, not a
 * hypothetical.
 */
{
  const named = [
    { raw: 'BANAAN LOS', kind: 'item', multiplier: 0.762, multiplierKind: 'measure',
      multiplierDp: 3, unit: 'kg', unitPriceCents: 115, unitPriceDp: 2, totalCents: 88 },
    { raw: 'ROYAL GALA 1,5KG', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 239, unitPriceDp: 2, totalCents: 239 },
  ];
  if (foldContinuations(named).length === 2) ok('a product whose NAME carries a weight is left alone');
  else fail('the fold ate a bag of apples', []);
}

/*
 * The same arithmetic row, printed BELOW its item and charged for.
 *
 * Carrefour's layout with ALDI's misread: the measurement is under the name,
 * where it has always been, but the extractor put the line's money on it too,
 * so the zero-total rule does not fire and it arrives at the new pattern. The
 * direction now has to be worked out rather than assumed, and this is the
 * fixture that says it can still be worked out UPWARD — without it, a fold
 * hard-coded downward passes everything.
 *
 * 0,602 x 2,99 is 1,80, which is the tomatoes above and not the bananas below.
 */
{
  const below = [
    { raw: 'TOMATE(S)', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 180 },
    { raw: '0,602 kg x 2,99 EUR/kg', kind: 'item', multiplier: 0.602, multiplierKind: 'measure',
      multiplierDp: 3, unit: 'kg', unitPriceCents: 299, unitPriceDp: 2, totalCents: 180 },
    { raw: 'BANANEN', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 250, unitPriceDp: 2, totalCents: 250 },
  ];
  const folded = foldContinuations(below);

  if (folded.length === 2) ok('a charged weight row printed BELOW its item is folded upward');
  else fail('the charged measurement row survived', [`${folded.length} lines out of 3`]);

  const host = folded.find((l) => l.raw === 'TOMATE(S)');
  if (host && host.multiplier === 0.602 && host.unit === 'kg') ok('...onto the item above it');
  else fail('the weight skipped past its own item', [JSON.stringify(host ?? null)]);

  const past = folded.find((l) => l.raw === 'BANANEN');
  if (past && past.multiplier === 1 && past.unit == null) ok('...and not onto the one below');
  else fail('the fold reached down to the wrong line', [JSON.stringify(past ?? null)]);
}

/*
 * A multi-buy line that BEGINS with its own arithmetic and then names itself.
 *
 * Plenty of tills print "2 x 1,25" as a row of its own above the product, and
 * that row is a measurement to be folded. Plenty of others print the same
 * arithmetic as the head of the product's own line:
 *
 *     2 x 1,25 BONI MELK           2,50
 *
 * The only thing separating them is where the row ENDS, which is why the
 * pattern is anchored at both ends. Unanchored, this is a real product that
 * disappears into its neighbour and takes 2,50 off the receipt with it.
 */
{
  const inline = [
    { raw: 'APPELSIENEN', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 199, unitPriceDp: 2, totalCents: 199 },
    { raw: '2 x 1,25 BONI MELK', kind: 'item', multiplier: 2, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 125, unitPriceDp: 2, totalCents: 250 },
  ];
  const folded = foldContinuations(inline);
  if (folded.length === 2) ok('a line that begins with arithmetic but names itself is a product');
  else fail('the fold ate a multi-buy product line', [`${folded.length} lines out of 2`]);

  /* And the bare row, with nothing after the numbers, still folds. */
  const bare = [
    { raw: 'APPELSIENEN', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 199, unitPriceDp: 2, totalCents: 199 },
    { raw: '2 x 1,25', kind: 'item', multiplier: 2, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 125, unitPriceDp: 2, totalCents: 250 },
    { raw: 'BONI MELK', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 250 },
  ];
  if (foldContinuations(bare).length === 2) ok('...while the same arithmetic alone on a row is not');
  else fail('a bare multi-buy row was left as a product', []);
}

/*
 * An arithmetic row carrying a quantity but no price, and no money of its own.
 *
 * With nothing to multiply there is no way to work out which neighbour it
 * describes, so the direction falls back to the row above — the commoner
 * layout, and the behaviour this function had before it could fold either way.
 *
 * The quantity has to be REAL for this to prove anything. A row with no numbers
 * at all folds into whichever host you like and carries nothing across, so both
 * directions leave identical output and the fixture asserts nothing; the first
 * version of this one did exactly that and passed with the default reversed.
 * Here the 2 lands on one neighbour or the other, visibly.
 *
 * "2 x 1,25" and not "0,602 kg x 2,99", because a row that opens with a unit is
 * caught by the zero-total rule above and never reaches this decision.
 */
{
  const priceless = [
    { raw: 'APPELSIENEN', kind: 'item', multiplier: null, multiplierKind: 'count',
      multiplierDp: null, unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 199 },
    { raw: '2 x 1,25', kind: 'item', multiplier: 2, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 0 },
    { raw: 'BONI MELK', kind: 'item', multiplier: null, multiplierKind: 'count',
      multiplierDp: null, unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 250 },
  ];
  const folded = foldContinuations(priceless);
  const above = folded.find((l) => l.raw === 'APPELSIENEN');
  const below = folded.find((l) => l.raw === 'BONI MELK');

  if (folded.length === 2 && above?.multiplier === 2 && below?.multiplier == null) {
    ok('a measurement row with nothing to multiply folds upward by default');
  } else {
    fail('the undecidable measurement row changed direction', [
      JSON.stringify({ above: above?.multiplier ?? null, below: below?.multiplier ?? null }),
    ]);
  }
}


/*
 * The ALDI row again, transcribed HONESTLY — no money on it.
 *
 * The fixture above gave the measurement row the duplicated 0,88, because that
 * is what the extractor returned the first time. This is the same receipt when
 * it does the right thing and leaves the row free, and it is the case that
 * nearly escaped: both patterns match a free "0,762 kg x 1,15 EUR/kg", so
 * whichever is tried first decides the answer.
 *
 * Tried the other way round it looks harmless. The row folds into the Coke
 * above, absorb refuses the weight on its own arithmetic (1 x 1,79 is already
 * 1,79 and 0,762 is not), nothing is corrupted, and the receipt still adds up
 * to 10,34 — so every total in this file agrees and the bananas quietly arrive
 * with no weight on them. That is why this asserts the MEASUREMENT and not the
 * sum: the sum cannot see this failure.
 */
{
  const honest = [
    { raw: 'COCA COLA ZERO 1L', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 179, unitPriceDp: 2, totalCents: 179 },
    { raw: 'COCA-COLA REGULAR 1L', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: 179, unitPriceDp: 2, totalCents: 179 },
    { raw: '0,762 kg x 1,15 €/kg', kind: 'item', multiplier: 0.762, multiplierKind: 'measure',
      multiplierDp: 3, unit: 'kg', unitPriceCents: 115, unitPriceDp: 2, totalCents: 0 },
    { raw: 'BANAAN LOS', kind: 'item', multiplier: 1, multiplierKind: 'count',
      multiplierDp: 0, unit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 88 },
  ];
  const folded = foldContinuations(honest);

  const banana = folded.find((l) => l.raw === 'BANAAN LOS');
  if (banana && banana.multiplier === 0.762 && banana.unit === 'kg' && banana.unitPriceCents === 115) {
    ok('a FREE weight row above its item still reaches the item, not the row above');
  } else {
    fail('the free ALDI weight row was folded upward and its measurement lost', [
      JSON.stringify(banana ?? null),
    ]);
  }

  const coke = folded.find((l) => l.raw === 'COCA-COLA REGULAR 1L');
  if (coke && coke.multiplier === 1 && coke.unit == null && coke.totalCents === 179) {
    ok('...and the bottle above keeps its own weightless 1,79');
  } else {
    fail('the row above was altered', [JSON.stringify(coke ?? null)]);
  }
}

/* ------------------------------- a gap the disputed rows cannot account for -- */

/*
 * Carrefour Market Heverlee, 18-09-2026, transcribed from the paper and from
 * the reading the app produced from it.
 *
 * For seventeen consecutive rows the amount, the quantity AND the unit price
 * came from the row below the description, so every one of those rows
 * multiplies out and not one is disputed. Two rows are disputed, for an
 * unrelated reason (their weight was dropped), and between them they could
 * account for 4,20 of an 18,31 gap. The other 14,11 is sitting on rows that
 * look perfect — which is the fact that tells a slipped column apart from a
 * misread digit, and the only one available.
 */
const L = (raw, m, up, total) => ({
  raw, kind: 'item', multiplier: m, multiplierKind: Number.isInteger(m) ? 'count' : 'measure',
  multiplierDp: 0, unit: null, unitPriceCents: up, unitPriceDp: 2, totalCents: total,
});

{
  // As the app read it: each row internally consistent, except the two weighed
  // rows whose measurement was lost.
  const read = [
    L('NU3 VEGAN PROT500G', 1, 1879, 1879), L('LAYS DU BKD PIZZA', 1, 899, 899),
    L('CAR EIREN X30', 1, 599, 599), L('SAU ICE CREAM', 2, 799, 1598),
    L('WIJNEN', 1, 299, 299), L('ALPRO BARISTA COCO', 1, 135, 135),
    L('BROCCOLI 500G', 1, 199, 199), L('SPINAZIE 450G', 1, 675, 675),
    L('CAR MELK 0.5L', 2, 225, 450), L('COCA ZER.NANO CAF 1L', 2, 99, 198),
    L('STMPL BANANES 750G', 1, 329, 329), L('EGG AIL/KA LOOK', 1, 245, 245),
    L('ELUER 4X70G', 1, 199, 199), L('HUTTI TON CONCENTR', 3, 299, 897),
    L('ALPRO PROT DRK OAT', 3, 69, 207), L('KIWI SUMOLIU', 2, 105, 210),
    L('KONKUMMER/CONCHMBR', 2, 179, 358), L('URAC RODE ROIJN 20', 1, 363, 363),
    L('RIJSTAFELS', 1, 194, 194),
    // The two the reconciler does dispute: the weight never arrived, so a
    // multiplier of 1 against the printed price per kilo misses the total.
    L('COURGETTES/N', 1, 249, 97), L('PAPRIK/POIJOR.GR/UE', 1, 349, 81),
    L('CLEMENTIINEN 750G', 1, 349, 349), L('CAR VODKA VIK 70CL', 1, 1249, 1249),
    L('LINDT CHOCO EXCELL', 1, 449, 449), L('ALPRO KOKO 1L', 3, 272, 816),
    L('CAR AMAZONIA NOTEN', 1, 500, 500), L('TOMATE(S) 0,496 KG', 1, 149, 149),
    L('CAR KERSMOZZA 125G', 1, 119, 119), L('CAR PARMIG REG 80P', 1, 265, 265),
    L('CAR VALNOOTPITTEN', 1, 350, 350), L('CAR BIG CHOC X4', 1, 285, 285),
  ];
  const totals = { goodsCents: 12811, paidCents: 12811, articleCount: 39 };
  const res = reconcile(read, totals);

  check_('the reading is 18,31 over what the paper says', outcomeOf(res).gapCents === 1831);
  check_('...with only the two weighed rows disputed', res.badLines.length === 2);

  /*
   * 1831 - (249-97) - (349-81) = 1831 - 152 - 268 = 1411.
   * Asserted exactly, because the whole value of the number is that it is
   * arithmetic rather than a heuristic about how bad a receipt looks.
   */
  check_('...leaving 14,11 that those two rows could not have caused', unexplainedCents(read, res) === 1411);

  /*
   * And it is far past the threshold the function uses to choose a re-read —
   * a euro, or one percent of the shop. On this receipt that is 128 cents.
   */
  check_('...which is past the threshold that briefs the re-read', unexplainedCents(read, res) > Math.max(100, Math.round(0.01 * 12811)) === true);
}

/*
 * The opposite case, and the one that must NOT be briefed: a single row whose
 * total was misread. The gap is entirely explained by the row that fails, so
 * the fault is a digit and the cheap patch is the right answer.
 */
{
  const digit = [L('MELK', 1, 199, 199), L('BROOD', 1, 249, 149), L('KAAS', 1, 350, 350)];
  const res = reconcile(digit, { goodsCents: 798, paidCents: 798, articleCount: 3 });
  check_('a single misread total is a gap of exactly that row', outcomeOf(res).gapCents === 100);
  check_('...and nothing is left unexplained by it', unexplainedCents(digit, res) === 0);
}

/*
 * A receipt that reconciles has nothing to explain, briefed or otherwise.
 */
{
  const fine = [L('MELK', 1, 199, 199), L('BROOD', 1, 249, 249)];
  const res = reconcile(fine, { goodsCents: 448, paidCents: 448, articleCount: 2 });
  check_('a receipt that adds up leaves nothing unexplained', unexplainedCents(fine, res) === 0);
}

/*
 * A row that prints only a total — common on German tills — is never disputed,
 * because there is no product to test it against. So a gap it causes counts as
 * unexplained, and that is right: a total nothing can check is exactly the kind
 * of number a patch cannot fix and a second look at the pixels can.
 */
{
  const totalOnly = [
    { ...L('MELK', 1, 199, 199), multiplier: null, unitPriceCents: null, totalCents: 199 },
    L('BROOD', 1, 249, 249),
  ];
  const res = reconcile(totalOnly, { goodsCents: 900, paidCents: 900, articleCount: 2 });
  check_('an unbounded total-only row disputes nothing', res.badLines.length === 0);
  check_('...so the gap it leaves counts as unexplained',
    unexplainedCents(totalOnly, res) === 452);
}


/* ------------------------- what a bad reading is allowed to teach everyone -- */

/*
 * The shared lexicon is the only thing a single scan can damage permanently,
 * and the damage is invisible from the receipt that caused it.
 *
 * Migration 0019 put four gates on it — the term must look like a grocery term,
 * the model must certify it generic, the emoji must be allowed, and three
 * unrelated households must have seen it. All four are about ODDITY or MALICE.
 * None asks whether the line was read correctly.
 *
 * On the Carrefour scan that is 18,31 out, "MUTTI TOM CONCENTR" came back as
 * "HUTTI TON CONCENTR" and became tuna — `ton` really is tuna in French and
 * Dutch, so it is a good reading of a bad transcription, which is precisely
 * when the model reports HIGH confidence. The generic gate IS that confidence,
 * so it passes too, and a tuna is filed under a string no till ever printed.
 *
 * Asserted at the filter, because there is no other way to see it: the write is
 * fire-and-forget inside waitUntil, so a scan that teaches the wrong word looks
 * exactly like one that teaches nothing.
 */
check_('a reading the money contradicts teaches the shared lexicon nothing',
  /const misreadSomething = unsure\.length > 0 \|\| result\.details\.some\(\(d\) => MONEY_CODES\.includes\(d\.code\)\);/.test(fn));
check_('...applied to the lines before they are offered',
  /\(misreadSomething \? \[\] : parsed\.lines\)\s*\n\s*\.filter\(\(l\) => l\.kind === 'item' && l\.confidence === 'high' && l\.emoji\)/.test(fn));

/*
 * MONEY problems only, and the same predicate the retry uses. A COUNT or SAVED
 * disagreement means a line was duplicated or a discount missed — neither
 * implicates a product NAME — and the count check has a history in this file of
 * firing on receipts that were read perfectly. Gating on result.ok instead would
 * pay a silent cost on the word of the weakest check here.
 */
check_('...on the money checks, not on every warning',
  !/const misreadSomething = !result\.ok/.test(fn));

/* ------------------------------------- the savings line, end to end ------- */

/*
 * The check above is worth nothing if the number never arrives. A field the
 * prompt asks for, the schema accepts and the call site forgets is invisible:
 * reconcile sees undefined, skips the check, and every fixture still passes.
 * Asserted at the seam, because that is the only place it can be seen.
 */
check_('the savings total reaches the reconciler',
  /savedCents: parsed\.savedCents,/.test(fn));

{
  const promptText = fn.slice(fn.indexOf('const SYSTEM_PROMPT'));

  check_('the prompt asks for the savings total', /- savedCents: what the receipt says/.test(promptText));

  /*
   * And says what it is NOT. A savings block is the reductions already taken
   * off, summed again — subtracting it takes every discount twice, which is the
   * fault doubledDiscountsIn exists to undo when the same block arrives as a
   * line. This field is the reason it need not arrive as one.
   */
  check_('...and that it is never subtracted', /never subtracted from anything/.test(promptText));

  /*
   * The convention that lost 10,84 on a real receipt. European tills print a
   * reduction as "7,99-", and a sign at the end of a line is the easiest mark
   * on the paper to miss — the reading turned "* WIJNEN  7,99-" into a product
   * called WIJNEN costing 2,99.
   */
  check_('the prompt teaches the trailing minus', /THE MINUS COMES AFTER THE NUMBER/.test(promptText));
  check_('...with the department-promotion row that showed it up',
    /\* WIJNEN/.test(promptText) && /totalCents -799/.test(promptText));
}

/* --------------------------------- the savings the receipt adds up itself -- */

/*
 * Carrefour Market Heverlee, 18-09-2026, prints its promotions against a
 * DEPARTMENT rather than a product, with the minus after the number:
 *
 *     SALICE SALENT.75       2    7,99    15,98
 *     * WIJNEN                             7,99-
 *     ...
 *     CAR BIG CHOC X4        1    2,85     2,85
 *     * DIEPVRIES                          2,85-
 *     Uw voordeel                         10,84
 *
 * The reading turned "* WIJNEN" into an ITEM called wine costing 2,99 and lost
 * "* DIEPVRIES" entirely, so the review sheet showed DISCOUNTS 0,00 on a
 * receipt that says in print that 10,84 came off. Nothing checked the one
 * number that could have said so.
 */
const shop = (lines, totals) => reconcile(lines, { articleCount: null, savedCents: null, ...totals });
const wine = { ...flat('* WIJNEN', -799), kind: 'discount' };
const frozen = { ...flat('* DIEPVRIES', -285), kind: 'discount' };
const basket = [count('SALICE SALENT.75', 2, 799, 1598), count('CAR BIG CHOC X4', 1, 285, 285)];
// Goods is the subtotal BEFORE the reductions; paid is what is left after them.
const goods = 1598 + 285;
const paid = goods - 799 - 285;

{
  const res = shop([...basket, wine, frozen], { goodsCents: goods, paidCents: paid, savedCents: 1084 });
  check_('the two reductions add up to the printed saving', res.ok);
  check_('...and are credited once', res.discountCents === -1084);
}

/*
 * The failure as it happened. Both reductions gone, and — because the wine
 * discount was read as a product — the money still lands somewhere, so this is
 * asserted on the SAVED check alone rather than on the totals.
 */
{
  const res = shop([...basket, count('WIJNEN', 1, 299, 299)],
    { goodsCents: null, paidCents: goods + 299, savedCents: 1084 });
  const saved = res.details.find((d) => d.code === 'saved');
  check_('discounts read as nothing is caught by the savings line', saved != null);
  check_('...saying what we read and what the paper says',
    saved?.got === 0 && saved?.printed === 1084);
}

/* One of two missed — the half-failure a total can hide. */
{
  const res = shop([...basket, wine], { goodsCents: null, paidCents: goods - 799, savedCents: 1084 });
  const saved = res.details.find((d) => d.code === 'saved');
  check_('one reduction of two missed is caught', saved?.got === 799 && saved?.printed === 1084);
}

/*
 * A WARNING, not a money problem. It must not buy a second vision call: a
 * savings block can hold loyalty value and points that were never lines, and
 * there is one receipt in this file that prints one.
 */
check_('a savings mismatch is not a money problem',
  !MONEY_CODES.includes('saved'));

/*
 * You cannot save more than the shop cost. A bigger figure was never a savings
 * total, and complaining about it would repeat the article-count mistake: a
 * confident warning about arithmetic that is perfectly correct.
 */
{
  const res = shop([...basket, wine, frozen], { goodsCents: goods, paidCents: paid, savedCents: 500000 });
  check_('an impossible savings total is ignored', res.ok);
  check_('...and noted rather than silently dropped',
    res.notes.some((n) => /implausible savings total/.test(n)));
}

/* Absent on most receipts, and absence checks nothing. */
{
  const res = shop([...basket, wine, frozen], { goodsCents: goods, paidCents: paid, savedCents: null });
  check_('a receipt with no savings line is not checked against one', res.ok);
}

/*
 * And it cooperates with the reduction printed TWICE. Colruyt's savings block
 * arrives as a discount LINE as well; doubledDiscountsIn drops the copy, and
 * this must be measured against what survived — counting the dropped line
 * would report exactly double and blame a reading that is now right.
 */
{
  const res = shop([...basket, wine, frozen, { ...flat('TOTAAL VOORDEEL', -1084), kind: 'discount' }],
    { goodsCents: goods, paidCents: paid, savedCents: 1084 });
  check_('a savings block transcribed as a line is still one saving', res.discountCents === -1084);
  check_('...and the savings check agrees with what survived',
    res.details.every((d) => d.code !== 'saved'));
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
