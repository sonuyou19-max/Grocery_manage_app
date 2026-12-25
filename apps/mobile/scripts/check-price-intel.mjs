/**
 * Cheaper-elsewhere check.
 *
 * This card names a shop and puts a figure next to it, which makes it the most
 * assertive thing Korb says. It is also behind the Plus gate, so it is
 * something people pay for. A wrong answer here is worse than no card at all.
 *
 * It shipped wrong. `cheaperStoreHints` compared raw prices, and quantity never
 * reached it — Insights mapped the purchase log down to name/price/store and
 * dropped the rest — so one litre at €1.20 beat two litres at €2.00 and the
 * card recommended the shop that was 20% dearer per litre.
 *
 * Nothing could have caught that except a test with two different quantities in
 * it, which is the first case below.
 *
 * Run with `pnpm --filter mobile check:price-intel`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB = join(HERE, '..', 'src', 'lib');

/** Compile a pure module and run it, resolving its `@/lib/...` imports. */
const compile = (file, req) => {
  const js = ts.transpileModule(readFileSync(join(LIB, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, req);
  return mod.exports;
};

const pantryIntel = compile('pantry-intel.ts', () => ({}));
const purchaseLog = compile('purchase-log.ts', () => ({}));
const priceHistory = compile('price-history.ts', () => purchaseLog);
const priceIntel = compile('price-intel.ts', (spec) => {
  if (spec === '@/lib/price-history') return priceHistory;
  if (spec === '@/lib/pantry-intel') return pantryIntel;
  if (spec === '@/lib/purchase-log') return purchaseLog;
  return {};
});
const { cheaperStoreHints, spendByStore } = priceIntel;

let failures = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures += 1;
    console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
  } else {
    console.log(`ok   ${name}`);
  }
};

/**
 * A priced purchase. quantity/unit default to "not given"; packs to one. Each one
 * is a day after the one written before it, so the last in a list is the last one
 * bought.
 */
let day = 0;
const buy = (name, store, priceCents, quantity = null, unit = null, packs = 1) => ({
  at: (day += 1) * 864e5,
  name,
  store,
  priceCents,
  quantity,
  unit,
  packs,
});

/* ------------------------------------------------ the bug that shipped */

// €1.20 for 1 L at Lidl, €2.00 for 2 L at Carrefour. Carrefour is cheaper per
// litre — €1.00 against €1.20 — and the old code said Lidl, confidently.
const mixedQty = cheaperStoreHints([
  buy('Milk', 'carrefour', 200, 2, 'L'),
  buy('Milk', 'lidl', 120, 1, 'L'),
]);
check('the bigger bottle wins when it is cheaper per litre', mixedQty[0]?.cheapStore, 'carrefour');
check('...and the figures shown are per unit', mixedQty[0]?.cheapCents, 100);
check('...with the one paid last also per unit', mixedQty[0]?.lastCents, 120);
check('...labelled with the unit they are per', mixedQty[0]?.perUnit, 'L');

/* --------------------------------------------------- units never cross */

// Litres against kilos is meaningless whatever the numbers say.
check(
  'litres are never compared with kilos',
  cheaperStoreHints([buy('Rice', 'aldi', 100, 1, 'L'), buy('Rice', 'lidl', 200, 1, 'kg')]).length,
  0,
);

// A bare price might have been for one litre or for six. It is only ever
// compared with other bare prices — never assumed to be a single unit.
check(
  'a quantified price is never compared with an unquantified one',
  cheaperStoreHints([buy('Oil', 'lidl', 300, 3, 'L'), buy('Oil', 'aldi', 200), buy('Oil', 'aldi', 400, 3, 'kg')]).length,
  0,
);

/* --------------------------------------------- plain prices still work */

const flat = cheaperStoreHints([buy('Bread', 'aldi', 180), buy('Bread', 'lidl', 250)]);
check('unquantified prices still compare', flat[0]?.cheapStore, 'aldi');
check('...and carry no unit label', flat[0]?.perUnit, null);
check('...at face value', flat[0]?.cheapCents, 180);

/* ------------------------------------------------------- the old rules */

check('one shop is not a comparison', cheaperStoreHints([buy('Eggs', 'lidl', 300)]).length, 0);
check(
  'the same price at two shops is not a saving',
  cheaperStoreHints([buy('Eggs', 'lidl', 300), buy('Eggs', 'aldi', 300)]).length,
  0,
);
check(
  'an item with no shop is skipped',
  cheaperStoreHints([buy('Eggs', 'aldi', 100), buy('Eggs', null, 300)]).length,
  0,
);

/* ----------------------------------------------- against what you paid last */

/*
 * The card set the cheapest shop against the dearest. A household that had moved
 * to the cheap one long ago was told about it every week, and the saving it was
 * already making was counted again under "View all".
 */
const moved = (...log) => cheaperStoreHints(log.map(([store, cents]) => buy('Coffee', store, cents)));
check('already buying it at the cheap shop is no news', moved(['rewe', 699], ['rewe', 699], ['aldi', 499]).length, 0);
const still = moved(['aldi', 499], ['rewe', 599], ['rewe', 699])[0];
check('still buying it at the dear one is', [still?.cheapStore, still?.cheapCents], ['aldi', 499]);
check('...against the price paid last, not the dearest or the middle one', [still?.lastStore, still?.lastCents], ['rewe', 699]);
check('a last price below the other shop’s says nothing', moved(['rewe', 699], ['aldi', 499], ['rewe', 449]).length, 0);
check(
  'one special offer does not make a shop cheap',
  moved(['aldi', 299], ['aldi', 749], ['aldi', 749], ['rewe', 699]).length,
  0,
);
check(
  'one dear jar does not send you elsewhere from the cheapest shop you know',
  moved(['lidl', 500], ['lidl', 500], ['aldi', 700], ['lidl', 900]).length,
  0,
);
check(
  'a third of a cent is not a saving anybody can see',
  cheaperStoreHints([buy('Oats', 'aldi', 299, 3, 'kg'), buy('Oats', 'rewe', 100, 1, 'kg')]).length,
  0,
);
// The order of the log is not the order of the days.
const shuffled = [buy('Coffee', 'aldi', 499), buy('Coffee', 'rewe', 699)];
check('"last" is read off the date, not off the list', cheaperStoreHints(shuffled.reverse())[0]?.lastCents, 699);

/* -------------------------------------- one row per item, biggest first */

// Milk logged both ways, each way with two shops. Both buckets are valid; the
// bigger saving is the one worth showing, and only one row about milk.
const twoBuckets = cheaperStoreHints([
  buy('Milk', 'aldi', 110, 1, 'L'),
  buy('Milk', 'lidl', 120, 1, 'L'),
  buy('Milk', 'delhaize', 150),
  buy('Milk', 'carrefour', 300),
]);
check('an item logged two ways yields one row', twoBuckets.length, 1);
check('...and it is the bigger saving', twoBuckets[0]?.cheapCents, 150);

const ordered = cheaperStoreHints([
  buy('Tea', 'aldi', 190),
  buy('Tea', 'lidl', 200),
  buy('Jam', 'aldi', 100),
  buy('Jam', 'lidl', 400),
]);
check('the biggest saving is listed first', ordered[0]?.name, 'Jam');

/* --------------------------------------------- spendByStore is untouched */

// Totals must NOT be normalised: what you spent at a shop is what you spent,
// whether it went on one big bottle or four small ones.
check(
  'spendByStore still sums whole prices',
  spendByStore([buy('Milk', 'lidl', 200, 2, 'L'), buy('Bread', 'lidl', 150)]),
  [{ store: 'lidl', cents: 350 }],
);

/* ------------------------------------------------------------ edge cases */

check(
  'a zero quantity does not divide by zero',
  cheaperStoreHints([buy('Milk', 'aldi', 100, 0, 'L'), buy('Milk', 'lidl', 120, 0, 'L')]).length,
  0,
);
check('an empty log gives no hints', cheaperStoreHints([]).length, 0);
check(
  'a blank name is skipped',
  cheaperStoreHints([buy('   ', 'lidl', 100), buy('   ', 'aldi', 200)]).length,
  0,
);
// Spelling and case must not split one item into two.
const drift = cheaperStoreHints([buy('Milk', 'aldi', 100), buy('milk', 'lidl', 200)]);
check('spelling drift still groups as one item', drift.length, 1);

/* ------------------------------------- the same bug, one level further up */

/*
 * THE PACK COUNT IS HALF THE SIZE.
 *
 * `quantity` is ONE pack's size, so a four-pack of litre bottles is
 * `quantity: 1, packs: 4` and the litres bought are the product. unitPrice
 * reads an absent count as 1 — right for a single bottle, silently wrong for
 * anything else.
 *
 * This is the bug at the top of this file happening a second time, one level
 * further up the pipe. The first time, quantity never reached the helper. The
 * second time it did and the pack count did not: Insights built each purchase
 * as {name, price, store, quantity, unit} and dropped `packs` on the way, so a
 * four-pack of milk at €3.56 was read as €3.56 a litre — and the card named the
 * OTHER shop as the bargain, with a precise figure beside it, when this one was
 * four times cheaper per litre.
 */
{
  // Delhaize: 4 × 1 l for €3.56, so €0.89 a litre. Colruyt: one bottle, €1.09.
  const hint = cheaperStoreHints([
    buy('Milk', 'delhaize', 356, 1, 'l', 4),
    buy('Milk', 'colruyt', 109, 1, 'l', 1),
  ])[0];
  check('a multipack is priced per litre, not per line', hint.cheapCents, 89);
  check('...so the cheaper shop is the cheaper shop', hint.cheapStore, 'delhaize');
  check('...and the other is what was paid last', [hint.lastStore, hint.lastCents], ['colruyt', 109]);

  /*
   * What the same two purchases produced with the count dropped, kept as the
   * record of what was actually wrong. Not a hypothetical: this is what the
   * card showed.
   */
  const without = cheaperStoreHints([
    { at: 1, name: 'Milk', store: 'colruyt', priceCents: 109, quantity: 1, unit: 'l' },
    { at: 2, name: 'Milk', store: 'delhaize', priceCents: 356, quantity: 1, unit: 'l' },
  ])[0];
  check('without the count it named the wrong shop', without.cheapStore, 'colruyt');
}

/*
 * And the shape has to CARRY it. The helper cannot divide by a number the
 * caller never sent, and a PricedItem that has `quantity` but not `packs` looks
 * like it carries the size while carrying half of it.
 */
{
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const lib = strip(readFileSync(join(HERE, '..', 'src', 'lib', 'price-intel.ts'), 'utf8'));
  const screen = strip(readFileSync(join(HERE, '..', 'src', 'app', '(tabs)', 'insights.tsx'), 'utf8'));
  check('PricedItem carries the pack count', /packs\?: number \| null;/.test(lib), true);
  check('...and Insights actually sends it', /packs: p\.packs,/.test(screen), true);
  check('the row says it is what you paid last', /cheaperVs", \{\s*price: perUnitPrice\(hint\.lastCents, hint\.perUnit\)/.test(screen), true);
  check('a row under "View all" opens too, once that sheet is gone', /<AfterSheet key=\{h\.name\} open=\{\(\) => openHistory\(h\.name\)\}>/.test(screen) && /dismiss\(open\)/.test(screen), true);
}

/*
 * The unit rides on the SECOND figure only.
 *
 * "€5.09 vs €6.04 / kg" says what both numbers are per without printing it
 * twice, and it leaves moveUp/moveDown untouched in all seven languages. What
 * it must never do is go back to bare cents: the reported bug rendered a real
 * 16% fall as "€0.01 vs €0.01", because a per-gram price rounds to a penny.
 */
{
  const src = readFileSync(join(HERE, '..', 'src', 'app', '(tabs)', 'insights.tsx'), 'utf8');
  const ok =
    /const usual = move\.unit\s*\?\s*`\$\{money\(move\.baselineCents\)\} \/ \$\{unitName\(move\.unit\)\}`/.test(src) &&
    /usual,\n/.test(src);
  if (!ok) {
    failures += 1;
    console.log('FAIL the price-change row quotes the unit its figures are in');
    console.log('  without it the card says "€0.01 vs €0.01" for a per-gram price');
  } else {
    console.log('ok   the price-change row quotes the unit its figures are in');
  }
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
