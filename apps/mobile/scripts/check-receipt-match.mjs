#!/usr/bin/env node
/**
 * Printed lines → purchases → list rows.
 *
 * ---------------------------------------------------------------------------
 * The two failures this exists to prevent
 * ---------------------------------------------------------------------------
 *
 * GROUPING decides how many of a thing was bought. Get it wrong and the pantry
 * learns a false burn rate — two avocados recorded as one means the app thinks
 * you use them half as fast, and it under-predicts forever after. The trap is
 * that tills disagree about how to print the same shopping: Aldi lists two
 * avocados as two rows, Carrefour prints one row saying ×2, and both must reach
 * the pantry identically.
 *
 * MATCHING decides which purchase is which row of the shopper's list. Wrong
 * here and a price lands on the wrong item — €8,99 of eggs recorded against
 * milk — which then poisons every "cheaper elsewhere" comparison for both.
 *
 * Neither can be checked by arithmetic the way the totals can, so both are
 * pinned by cases taken from the real receipts: the duplicate kiwis and
 * avocados from Aldi Süd, the two turmeric lines from a Leuven independent, the
 * ×4 milk from Carrefour.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const LIB = join(here, '..', 'src', 'lib');

let failures = 0;
const ok = (what) => console.log(`ok   ${what}`);
const fail = (what, detail = []) => {
  failures += 1;
  console.log(`FAIL ${what}`);
  for (const d of detail) console.log(`  ${d}`);
};
const eq = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) ok(what);
  else fail(what, [`expected ${JSON.stringify(expected)}`, `actual   ${JSON.stringify(actual)}`]);
};

/*
 * lib/receipt pulls in supabase and the emoji tables. The network half is
 * stripped — this checks the pure half, and importing a client would need a
 * running project to prove nothing.
 */
const strip = (file, ...drop) => {
  let src = readFileSync(join(LIB, file), 'utf8')
    .replace(/^import\s[^;]*?from '@korb\/shared';/gm, '')
    .replace(/^import\s+type\s[^;]*?;/gm, '');
  for (const spec of drop) {
    src = src.split('\n').filter((l) => !l.includes(`from '${spec}'`)).join('\n');
  }
  return src;
};

// normalizeKey is all that is wanted from pantry-intel, which otherwise drags
// in the whole prediction engine. Lifted, as check-swap does.
const pantry = readFileSync(join(LIB, 'pantry-intel.ts'), 'utf8');
const pgSpace = pantry.match(/^const PG_SPACE = .*$/m);
const normalize = pantry.match(/^export const normalizeKey = [\s\S]*?;$/m);
if (!pgSpace || !normalize) {
  console.error('could not lift normalizeKey out of pantry-intel — has it moved?');
  process.exit(1);
}

// The fetch at the bottom of lib/receipt is the only impure part; without
// @/lib/supabase it would not resolve, so it goes.
const receiptSrc = strip('receipt.ts', '@/lib/item-emoji', '@/lib/item-plural', '@/lib/pantry-intel', '@/lib/supabase')
  .replace(/export async function scanReceipt[\s\S]*?\n\}/, '')
  .replace(/export async function matchResidue[\s\S]*?\n\}/, '');

const source = [
  strip('item-emoji.ts'),
  strip('item-plural.ts', '@/lib/item-emoji'),
  pgSpace[0],
  normalize[0].replace('export const', 'const'),
  receiptSrc,
].join('\n');

const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const mod = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
const { groupLines, matchPurchases, residue, applyAiMatches, claimedIds, displayName, productName } = mod;

/* ------------------------------------------------------------ productName -- */

/*
 * Two questions, two answers. displayName is "what did I buy" and wants to be
 * complete; productName is "what IS it" and wants to be short. The app learned
 * the difference the hard way, by putting the first answer where the second
 * belonged: unmatched receipt lines became pantry entries called "Provital
 * toast 50 pieces" and "1 litre Delhaize full fat milk", neither of which can
 * ever match the same shopping bought in a different size next month.
 */
{
  const p = (over) => ({
    name: 'PROVITAL TOAST 500', product: null, expanded: null, translated: null, ...over,
  });

  eq(
    'the product name is what a pantry gets',
    productName(p({ product: 'toast', expanded: 'Provital toast 500 grams' })),
    'toast',
  );
  eq(
    '...even though the full description is right there',
    displayName(p({ product: 'toast', expanded: 'Provital toast 500 grams' })),
    'Provital toast 500 grams',
  );
  eq(
    'an empty product falls through rather than blanking the row',
    productName(p({ product: '  ', expanded: 'Provital toast 500 grams' })),
    'Provital toast 500 grams',
  );
  eq(
    'and with neither, the printing is still better than nothing',
    productName(p()),
    'PROVITAL TOAST 500',
  );
}

/* ------------------------------------------------------------ displayName -- */

/*
 * Which of the three renderings a person sees.
 *
 * The sheet showed `name` — the product "as printed, with the till's
 * abbreviations left alone" — directly above the raw printed line, so a real
 * Colruyt receipt rendered as
 *
 *     DOUNE EGBERTS opiosk, dessert glas 200g
 *     DOUNE EGBERTS OPIOSK, DESSERT GLAS 200G
 *
 * the same garbled string twice. The expansion was requested from the model,
 * paid for on every scan, and read by nothing but the AI matcher.
 *
 * The order matters as much as the fallback: an empty string is not an answer,
 * and `??` would have accepted one.
 */
{
  const p = (over) => ({ name: 'DOUNE EGBERTS opiosk', product: null, expanded: null, translated: null, ...over });

  eq('the reader’s language wins', displayName(p({ expanded: 'oploskoffie', translated: 'instant coffee' })), 'instant coffee');
  eq('...then the receipt’s own', displayName(p({ expanded: 'oploskoffie' })), 'oploskoffie');
  eq('...and the printing is the last resort', displayName(p()), 'DOUNE EGBERTS opiosk');
  eq(
    'an EMPTY expansion falls through rather than blanking the row',
    displayName(p({ expanded: '   ', translated: '' })),
    'DOUNE EGBERTS opiosk',
  );
}

/* --------------------------------------------------------------- helpers -- */

const line = (raw, over = {}) => ({
  raw, kind: 'item', product: null, expanded: null, translated: null, brand: null,
  section: null, multiplier: 1, multiplierDp: 0, unit: null, packSize: null,
  packUnit: null, unitPriceCents: null, unitPriceDp: null, totalCents: 0,
  emoji: null, category: null, confidence: 'high', ...over,
});

/* -------------------------------------------------------------- grouping -- */

/*
 * Aldi prints two kiwis and two avocados as four separate rows. The pantry must
 * see two purchases of two, or it learns that this household buys an avocado
 * half as often as it does.
 */
{
  const got = groupLines([
    line('32868 Fairtrade-Bio Bananen', { totalCents: 169 }),
    line('32087 Kiwi grün', { totalCents: 35 }),
    line('32087 Kiwi grün', { totalCents: 35 }),
    line('32261 Avocado', { totalCents: 119 }),
    line('32261 Avocado', { totalCents: 119 }),
  ]);
  eq('Aldi: four rows become two purchases plus one', got.length, 3);
  eq('...the kiwis are one purchase of 2', [got[1].packs, got[1].priceCents], [2, 70]);
  eq('...the avocados likewise', [got[2].packs, got[2].priceCents], [2, 238]);
  eq('...and both printed lines are kept for the review', got[1].raw.length, 2);
}

/*
 * The same shopping at Carrefour, printed the other way. Different rows, same
 * pantry — this is the property that makes the price history comparable across
 * shops at all.
 */
{
  const aldi = groupLines([
    line('Avocado', { totalCents: 119 }),
    line('Avocado', { totalCents: 119 }),
  ]);
  const carrefour = groupLines([
    line('Avocado', { multiplier: 2, unitPriceCents: 119, totalCents: 238 }),
  ]);
  eq(
    'two rows of one and one row of two reach the pantry identically',
    [aldi[0].packs, aldi[0].priceCents],
    [carrefour[0].packs, carrefour[0].priceCents],
  );
}

{
  const got = groupLines([
    line('1 x trs turmeric powder 100gr', { totalCents: 95 }),
    line('1 x trs turmeric powder 100gr', { totalCents: 95 }),
    line('1 x gazi ayaran 250ml', { totalCents: 80 }),
    line('1 x gazi ayaran 250ml', { totalCents: 80 }),
  ]);
  eq('Everest: two products, not four', got.length, 2);
  eq('...each a pack of two', [got[0].packs, got[1].packs], [2, 2]);
}

/*
 * Weighed rows sum their WEIGHT, not their count. Two bags of onions is 2,1 kg
 * of onions, not two packs — and a pack count of 2 with no weight would lose
 * the only figure the unit price can be derived from.
 */
{
  const got = groupLines([
    line('Rode uien', { multiplier: 1.208, unit: 'kg', unitPriceCents: 179, totalCents: 216 }),
    line('Rode uien', { multiplier: 0.9, unit: 'kg', unitPriceCents: 179, totalCents: 161 }),
  ]);
  eq('two weighed rows sum to one heavier purchase', [got[0].packs, got[0].quantity], [1, 2.108]);
}

/*
 * The keys used for MATCHING must not be used here. canonicalize strips
 * store-tier words on purpose — for matching a receipt line against a shopping
 * list they are noise — but between two lines of one receipt they are the whole
 * difference, and merging these would invent a unit price neither was sold at.
 */
{
  const got = groupLines([
    line('EVERYDAY Volle melk basic 1L', { unitPriceCents: 79, totalCents: 79 }),
    line('EVERYDAY Volle melk extra 1L', { unitPriceCents: 129, totalCents: 129 }),
  ]);
  eq('two store tiers of one product stay two purchases', got.length, 2);
  eq('...at their own prices', got.map((g) => g.priceCents), [79, 129]);
}

/* A weighed row and a counted row of the same name never merge. */
{
  const got = groupLines([
    line('Bananen', { multiplier: 1.04, unit: 'kg', totalCents: 259 }),
    line('Bananen', { multiplier: 1, totalCents: 199 }),
  ]);
  eq('a weight and a count stay two purchases', got.length, 2);
}

/*
 * Deposits, discounts and rounding are money. They belong to the receipt row
 * and never to the pantry — imported as items, PFAND becomes a tracked staple
 * that comes due every fortnight.
 */
{
  const got = groupLines([
    line('Gold-Bier', { totalCents: 179 }),
    line('Pfand 6 x EUR 0,25', { kind: 'deposit', multiplier: 6, unitPriceCents: 25, totalCents: 150 }),
    line('Korting Colruyt Trakteert', { kind: 'discount', totalCents: -1000 }),
    line('after rounding', { kind: 'rounding', totalCents: -2 }),
  ]);
  eq('only items become purchases', got.map((g) => g.name), ['Gold-Bier']);
}

/*
 * A discount printed for one item is part of what that item cost. One for the
 * whole shop is not, and a guess would sit in the price history unnoticed, so
 * most of these are about when to leave a price alone.
 */
{
  const off = (raw, totalCents) => line(raw, { kind: 'discount', totalCents });
  const note = (raw, totalCents = 0) => line(raw, { kind: 'other', totalCents });
  const it = (raw, totalCents, over) => line(raw, { totalCents, ...over });
  const paid = (lines, paper) => groupLines(lines, paper).map((p) => [p.name, p.priceCents, p.savedCents ?? 0]);

  console.log('\ndiscounts: off the item');
  eq('printed under it', paid([it('KAAS', 238), off('KORTING', -50), it('MELK', 119)]), [['KAAS', 188, 50], ['MELK', 119, 0]]);
  eq('two of them', paid([it('KAAS', 500), off('KORTING', -50), off('Xtra', -30), it('MELK', 119)])[0], ['KAAS', 420, 80]);
  eq('with the weight or a deposit in between', [
    paid([it('BANANEN', 241), note('1,211 Kg'), off('KORTING', -24), it('MELK', 119)])[0],
    paid([it('COLA', 119), line('PFAND', { kind: 'deposit', totalCents: 25 }), off('Rabatt', -30), it('MELK', 119)])[0],
  ], [['BANANEN', 217, 24], ['COLA', 89, 30]]);
  eq('1+1 free is two packs for the money of one', groupLines([it('YOGHURT', 199), it('YOGHURT', 199), off('1+1 GRATIS', -199), it('MELK', 119)]).map((p) => [p.packs, p.priceCents])[0], [2, 199]);
  eq('last on the receipt, with a percentage that fits', paid([it('MELK', 119), it('KAAS', 378), off('KORTING BON 50%', -189)])[1], ['KAAS', 189, 189]);
  eq('last on the receipt, worded like the one before', paid([it('KAWA', 2499), off('OPUST', -500), it('CHLEB', 300), it('BANANY', 860), off('OPUST', -123)])[2], ['BANANY', 737, 123]);
  eq('in a block at the end, by name', paid([it('KAAS JONG BELEGEN', 998), it('WIJN ROOD', 700), it('MELK 1L', 135), off('BONUS KAAS', -300), off('BONUS WIJN', -200)]),
    [['KAAS JONG BELEGEN', 698, 300], ['WIJN ROOD', 500, 200], ['MELK 1L', 135, 0]]);

  console.log('\ndiscounts: left on the receipt');
  const untouched = (what, lines, paper) => eq(what, paid(lines, paper).map((p) => p[2]).filter(Boolean), []);
  untouched('10% off the whole shop', [it('MELK', 119), it('KAAS', 881), off('10% KORTING', -100)]);
  untouched('...with a carrier bag after it', [it('MELK', 119), it('KAAS', 881), off('10% KORTING', -100), it('TAS', 30)]);
  untouched('a coupon after the last item, saying nothing', [it('MELK', 119), it('KAAS', 881), off('KORTING', -100)]);
  untouched('a bonus after the subtotal, in the name of the shop', [it('CARREFOUR MELK', 519), it('KAAS', 881), note('S/Totaal FOOD', 1400), off('CARREFOUR BONUS', -281)], { discountCents: -281, store: 'Carrefour Market' });
  untouched('a name two products share', [it('KAAS JONG', 500), it('KAAS OUD', 700), it('MELK', 119), off('BONUS KAAS', -100)]);
  untouched('more than the item cost, or all of it', [it('MELK', 119), off('KORTING', -119), it('KAAS', 881), off('KORTING', -900), it('BROOD', 200)]);
  untouched('an item whose price nobody could read', [it('MELK', 0, { amount: 'unread' }), off('KORTING', -50), it('KAAS', 881)]);
  untouched('rows that do not come to the discount of the receipt', [it('MELK', 119), off('KORTING', -50), it('KAAS', 881)], { discountCents: -75, store: null });

  // A Belgian till: at the item, as already in the price, and again in a block below.
  eq('the same discount printed twice comes off once', paid([
    it('KIWI', 315), off('Voordeel € 0,12 (in prijs verrekend)', -12), it('WASMIDDEL', 2398), off('Korting bon', -1199), it('BANANEN', 156),
    off('Uw totale voordeel: € 0,12 (al verrekend)', -12), off('Totale korting: € 11,99', -1199),
  ], { discountCents: -1199, store: 'Colruyt' }), [['KIWI', 315, 0], ['WASMIDDEL', 1199, 1199], ['BANANEN', 156, 0]]);

  // Without the receipt beside them, twice-printed rows and shop names cannot be told apart.
  eq('the scan hands the receipt over with its lines',
    readFileSync(join(LIB, 'receipt-run.ts'), 'utf8').includes('groupLines(receipt.lines, receipt)'), true);

  // Whatever is printed, no money appears or goes missing.
  let seed = 7;
  const dice = (k) => (seed = (seed * 48271) % 2147483647) % k;
  let broken = null;
  for (let n = 0; n < 3000 && !broken; n += 1) {
    const lines = Array.from({ length: 2 + dice(9) }, () =>
      dice(3) ? it(`P${dice(6)} ${['KAAS', 'MELK', 'WIJN'][dice(3)]}`, 1 + dice(900)) : off(['KORTING', 'BONUS KAAS', '10% KORTING', '50%'][dice(4)], -1 - dice(500)));
    const got = groupLines(lines);
    const goods = lines.reduce((s, l) => s + (l.kind === 'item' ? l.totalCents : 0), 0);
    if (got.reduce((s, p) => s + p.priceCents + (p.savedCents ?? 0), 0) !== goods || got.some((p) => p.priceCents <= 0)) broken = lines.map((l) => `${l.raw} ${l.totalCents}`);
  }
  eq('3000 made-up receipts: price and discount always come to what was printed', broken, null);
}

/* The pack size from the name rides along, so the unit price can be derived. */
{
  const got = groupLines([
    line('CAMPINA ENT TE 1L', { multiplier: 4, packSize: 1, packUnit: 'l', unitPriceCents: 167, totalCents: 668 }),
  ]);
  eq('pack size and unit survive grouping', [got[0].packs, got[0].quantity, got[0].unit], [4, 1, 'l']);
}

/* Confidence is the worst of the rows, not the first. */
{
  const got = groupLines([
    line('PROU PROT WB', { totalCents: 495 }),
    line('PROU PROT WB', { totalCents: 495, confidence: 'low' }),
  ]);
  eq('a doubtful row makes the whole purchase doubtful', got[0].confidence, 'low');
}

/* -------------------------------------------------------------- matching -- */

const LIST = [
  { id: 'eggs', name: 'Eggs', category: 'dairy_eggs' },
  { id: 'milk', name: 'Milk', category: 'dairy_eggs' },
  { id: 'bananas', name: 'Bananas', category: 'fruit_veg' },
  { id: 'cucumber', name: 'Cucumber', category: 'fruit_veg' },
  { id: 'avocado', name: 'Avocado', category: 'fruit_veg' },
  { id: 'paneer', name: 'Paneer', category: 'dairy_eggs' },
  { id: 'cheese', name: 'Cheese', category: 'dairy_eggs' },
];

const matchOne = (over) => {
  const [p] = groupLines([line(over.raw ?? 'x', over)]);
  return matchPurchases([p], LIST).get(p.key);
};

eq('an exact name matches', matchOne({ raw: 'Avocado' }).itemId, 'avocado');
eq(
  'a plural matches its singular',
  matchOne({ raw: 'Bananas' }).itemId,
  'bananas',
);
eq(
  'a Dutch line matches through the curated glyph',
  matchOne({ raw: 'komkommer' }).itemId,
  'cucumber',
);
eq(
  'a brand-heavy line matches through its expansion',
  matchOne({ raw: 'CAR EIREN X30', expanded: 'Carrefour eieren 30 stuks', emoji: '🥚' }).itemId,
  'eggs',
);
eq(
  '...and through the extractor\'s glyph even with no expansion',
  matchOne({ raw: 'CAR EIREN X30', emoji: '🥚' }).itemId,
  'eggs',
);

/*
 * The ambiguity that must NOT be guessed. Paneer and Cheese are both 🧀; a
 * matcher that picked whichever sorted first would put a block of paneer's
 * price onto cheese roughly half the time, silently.
 */
{
  const got = matchOne({ raw: 'paneer nvf', emoji: '🧀' });
  eq('two list rows sharing a glyph is a question, not an answer', got.kind, 'ambiguous');
  eq('...and both candidates are offered', (got.itemIds ?? []).sort(), ['cheese', 'paneer']);
}

/* ------------------------------------- ambiguity on every rung, not one --- */

/*
 * THE BUTTER BUG.
 *
 * canonicalize strips `salted` and `unsalted` alike — both reduce to "butter".
 * A list carrying both variants gives a bare `BOTER` two equally good canonical
 * matches, and the rung used to take whichever came FIRST in list order. Nothing
 * downstream could catch it: 🧈 and dairy_eggs are identical on both, so the
 * veto has nothing to object to, and a price on the wrong butter looks exactly
 * like a price on the right one.
 *
 * Only the glyph rung ever said "I don't know". Now every rung can.
 */
{
  const BUTTERS = [
    { id: 'salted', name: 'Salted butter', category: 'dairy_eggs' },
    { id: 'unsalted', name: 'Unsalted butter', category: 'dairy_eggs' },
  ];
  const one = (raw, over = {}) => {
    const [p] = groupLines([line(raw, over)]);
    return matchPurchases([p], BUTTERS).get(p.key);
  };

  const bare = one('BOTER', { translated: 'butter' });
  eq('a canonical tie is a question, not list order', bare.kind, 'ambiguous');
  eq('...with both variants offered', (bare.itemIds ?? []).sort(), ['salted', 'unsalted']);

  /*
   * And the stronger rung still settles it when it genuinely can. This is the
   * half that matters: refusing everything would be safe and useless.
   */
  const exact = one('GEZOUTEN BOTER', { translated: 'salted butter' });
  eq('an exact reading still wins outright', exact.itemId, 'salted');
  eq('...on the exact rung', exact.how, 'exact');
}

/*
 * AMBIGUITY CLAIMS NOTHING.
 *
 * "I don't know which of these two" must leave BOTH rows free — for the model,
 * and for the shopper in the picker. An ambiguous line that quietly took one of
 * its candidates would be a guess wearing a question's clothes, and it would
 * starve the next line of the row it actually needed.
 */
{
  const AMB = [
    { id: 'cheese', name: 'Cheese', category: 'dairy_eggs' },
    { id: 'paneer', name: 'Paneer', category: 'dairy_eggs' },
  ];
  const ps = groupLines([
    line('PANEER NVF', { emoji: '🧀', totalCents: 437 }),
    line('GEITENKAAS', { emoji: '🧀', totalCents: 389 }),
  ]);
  const got = matchPurchases(ps, AMB);
  eq('the first ambiguous line settles nothing', got.get(ps[0].key).kind, 'ambiguous');
  eq('...so the second still sees both rows', got.get(ps[1].key).kind, 'ambiguous');
  eq(
    '...and is offered both, not the leftover one',
    (got.get(ps[1].key).itemIds ?? []).sort(),
    ['cheese', 'paneer'],
  );
}

/* ----------------------------------------- a rung at a time, not a line --- */

/*
 * PRINT ORDER IS NOT EVIDENCE.
 *
 * The ladder used to run all four rungs for one line before looking at the
 * next, so whoever was printed first got the row. With `Milk` on the list,
 * `CHOCOLATE MILK DRINK` printed first has no exact, plural or canonical match
 * — but its glyph is 🥛 and only one row shares it, so it claimed Milk. `MILK`,
 * printed fifth, then found the row gone.
 *
 * Now every exact match is settled before any glyph is considered.
 */
{
  /*
   * `Cheese`, not `Milk`: 🥛 IS the dairy_eggs fallback, so a list row called
   * Milk has no confident glyph and the glyph rung can never claim it. The
   * first version of this test used Milk and therefore proved nothing — it
   * passed against a line-major ladder because the race it describes could not
   * happen. 🧀 is a real glyph on a dairy row, so this one can.
   */
  const CHEESE_ONLY = [{ id: 'cheese', name: 'Cheese', category: 'dairy_eggs' }];
  const ps = groupLines([
    line('PANEER NVF', { emoji: '🧀', totalCents: 437 }),
    line('Cheese', { totalCents: 299 }),
  ]);
  const got = matchPurchases(ps, CHEESE_ONLY);

  eq('the exact match takes the row, though printed second', got.get(ps[1].key).itemId, 'cheese');
  eq('...on the exact rung', got.get(ps[1].key).how, 'exact');
  eq('...and the glyph-only line printed first does not', got.get(ps[0].key).kind, 'unmatched');
  if (got.get(ps[1].key).itemId === 'cheese') {
    console.log('       (a receipt prints in the order things came off the belt —');
    console.log('        that is not evidence about which line is which item)');
  }
}

/*
 * Within ONE rung the two lines are equally good evidence, so first-come still
 * decides — a genuine tie — and the loser drops to the NEXT rung rather than
 * out of the ladder entirely.
 */
{
  const ONE_ROW = [{ id: 'milk', name: 'Milk', category: 'dairy_eggs' }];
  /*
   * Two DIFFERENT printings that both read as milk. Identical raws would be
   * folded into one purchase of two by groupLines — which is correct, and would
   * have made this assert nothing.
   */
  const ps = groupLines([
    line('DLZ VOLLE MELK', { translated: 'Milk', totalCents: 129 }),
    line('BONI HALFVOLLE', { translated: 'Milk', totalCents: 131 }),
  ]);
  const got = matchPurchases(ps, ONE_ROW);
  eq('a tie within a rung goes to the first line', got.get(ps[0].key).itemId, 'milk');
  eq('...and the second is not silently given the same row', got.get(ps[1].key).kind, 'unmatched');
}

/*
 * Name priority survives the rewrite. The till's own wording is tried against
 * every row before the expansion is tried against any — unioning the three
 * readings would let a translation compete with a raw-line match as if they
 * were equal evidence, when keeping three readings apart is the whole point.
 */
{
  const TWO = [
    { id: 'raw-row', name: 'Melk', category: 'dairy_eggs' },
    { id: 'translated-row', name: 'Milk', category: 'dairy_eggs' },
  ];
  const [p] = groupLines([line('Melk', { translated: 'Milk', totalCents: 129 })]);
  const got = matchPurchases([p], TWO).get(p.key);
  eq('the till’s own wording is tried first', got.itemId, 'raw-row');
  eq('...rather than reading as an ambiguity', got.kind, 'matched');
}

eq(
  'something not on the list at all is unmatched',
  matchOne({ raw: 'DELIO CHICKY SAMOU' }).kind,
  'unmatched',
);

/*
 * One list row, one claim. Two receipt lines that both look like eggs are two
 * purchases — letting the second overwrite the first would drop a real one.
 */
{
  const ps = groupLines([
    line('Eggs', { totalCents: 449 }),
    line('CAR EIREN X30', { emoji: '🥚', totalCents: 899 }),
  ]);
  const m = matchPurchases(ps, LIST);
  const outcomes = ps.map((p) => m.get(p.key));
  eq('the first claim wins', outcomes[0].itemId, 'eggs');
  eq('...and the second does not overwrite it', outcomes[1].kind !== 'matched', true);
}

/* The residue is exactly what the model still has to decide. */
{
  const ps = groupLines([
    line('Avocado', { totalCents: 119 }),
    line('DELIO CHICKY SAMOU', { totalCents: 359 }),
    line('paneer nvf', { emoji: '🧀', totalCents: 437 }),
  ]);
  const m = matchPurchases(ps, LIST);
  eq(
    'matched rows are not sent to the model',
    residue(ps, m).map((p) => p.name),
    ['DELIO CHICKY SAMOU', 'paneer nvf'],
  );
}

/*
 * And the property that makes the free rungs safe to widen later: nothing here
 * may match a row that is not on the list.
 */
{
  const ps = groupLines([line('Schweineschnitzel', { totalCents: 125 })]);
  const m = matchPurchases(ps, LIST);
  const got = m.get(ps[0].key);
  eq('an unrelated meat does not land on a dairy row', got.kind, 'unmatched');
}

/* -------------------------------------------- the model's answers, folded -- */

/*
 * Every rule below refuses something, and the asymmetry is the reason.
 *
 * An UNMATCHED line is a row in the review sheet that somebody fixes in a
 * second. A MISMATCHED one is invisible: a price on the wrong row of a list
 * looks exactly like a price on the right one, and it goes on poisoning that
 * item's comparisons for as long as the history is kept. So refusing a good
 * match costs one tap; accepting a bad one costs a number nobody questions.
 */
const aiCase = () => {
  const ps = groupLines([
    line('DELIO CHICKY SAMOU', { totalCents: 359 }),
    line('PROU PROT WB', { totalCents: 495 }),
  ]);
  return { ps, base: matchPurchases(ps, LIST) };
};

{
  const { ps, base } = aiCase();
  const got = applyAiMatches(base, [{ key: ps[0].key, itemId: 'cheese', confidence: 'high' }], LIST, ps);
  eq('a sound answer is taken', got.get(ps[0].key).itemId, 'cheese');
  eq("...and labelled as the model's, not an offline rung", got.get(ps[0].key).how, 'ai high');
}

{
  const { ps, base } = aiCase();
  const got = applyAiMatches(base, [{ key: ps[0].key, itemId: 'not-a-real-id', confidence: 'high' }], LIST, ps);
  eq('an invented id is dropped, not corrected', got.get(ps[0].key).kind, 'unmatched');
}

{
  const { ps, base } = aiCase();
  const got = applyAiMatches(
    base,
    [
      { key: ps[0].key, itemId: 'cheese', confidence: 'high' },
      { key: ps[1].key, itemId: 'cheese', confidence: 'high' },
    ],
    LIST,
    ps,
  );
  eq('one list row, one claim — the first answer wins', got.get(ps[0].key).itemId, 'cheese');
  eq('...and the second is left unmatched', got.get(ps[1].key).kind, 'unmatched');
}

/*
 * The offline rungs win outright. An exact-name match is not a judgement call,
 * and a model disagreeing with normalizeKey equality is a model that is wrong.
 */
{
  const ps = groupLines([
    line('Avocado', { totalCents: 119 }),
    line('DELIO CHICKY SAMOU', { totalCents: 359 }),
  ]);
  const base = matchPurchases(ps, LIST);
  const got = applyAiMatches(base, [{ key: ps[0].key, itemId: 'milk', confidence: 'high' }], LIST, ps);
  eq('the model cannot overturn an exact match', got.get(ps[0].key).itemId, 'avocado');
}

/*
 * And it cannot take a row an offline rung already took, even one it was never
 * offered — the claimed set is seeded from the existing matches, not rebuilt.
 */
{
  const ps = groupLines([
    line('Avocado', { totalCents: 119 }),
    line('DELIO CHICKY SAMOU', { totalCents: 359 }),
  ]);
  const base = matchPurchases(ps, LIST);
  const got = applyAiMatches(base, [{ key: ps[1].key, itemId: 'avocado', confidence: 'high' }], LIST, ps);
  eq('a row already claimed offline stays claimed', got.get(ps[1].key).kind, 'unmatched');
}

{
  const { ps, base } = aiCase();
  const got = applyAiMatches(base, [{ key: 'a-key-never-sent', itemId: 'cheese', confidence: 'high' }], LIST, ps);
  /*
   * Asserted on the map's SHAPE, not on some other line still being unmatched.
   * The first version checked the latter and passed a mutation that happily
   * invented a row for a key nobody sent — which would put a purchase in the
   * review sheet that no receipt line produced.
   */
  eq('an answer about an unknown line adds no row', got.has('a-key-never-sent'), false);
  eq('...and leaves the map exactly as it was', got.size, base.size);
}

{
  const { ps, base } = aiCase();
  const got = applyAiMatches(base, [{ key: ps[0].key, itemId: null, confidence: 'low' }], LIST, ps);
  eq('a null answer is a real answer, and leaves the line alone', got.get(ps[0].key).kind, 'unmatched');
}

/*
 * An ambiguity the glyph rung refused to settle IS the model's to settle — that
 * is the whole reason it returns `ambiguous` rather than picking.
 */
{
  const ps = groupLines([line('paneer nvf', { emoji: '🧀', totalCents: 437 })]);
  const base = matchPurchases(ps, LIST);
  eq('the glyph rung leaves it open', base.get(ps[0].key).kind, 'ambiguous');
  const got = applyAiMatches(base, [{ key: ps[0].key, itemId: 'paneer', confidence: 'high' }], LIST, ps);
  eq('...and the model resolves it', got.get(ps[0].key).itemId, 'paneer');
}

/* ------------------------------------------------------------- the veto -- */

/*
 * WHAT THIS IS FOR. A real Delhaize scan matched "RODE AZIJN 750G" — red
 * vinegar — to a list row called "Red onion". Both are red; nothing else about
 * them agrees, and the model matched on the adjective. €1.89 would have landed
 * on the onions, the vinegar would never have been recorded, and both items'
 * price history would have been wrong from then on with nothing on screen to
 * say so.
 *
 * The veto is two independent signals, either of which may refuse, and NEITHER
 * of which may propose. The tests below are in two halves, and the second half
 * is the important one: a veto that refuses too much is not a safety net, it is
 * a broken matcher.
 */
const VETO_LIST = [
  { id: 'onion', name: 'Red onion', category: 'fruit_veg' },
  { id: 'apples', name: 'Apples', category: 'fruit_veg' },
  { id: 'bread', name: 'Bread', category: 'bakery' },
  { id: 'chicken', name: 'Chicken', category: 'meat_fish' },
];

/** One purchase, one answer from the model, against VETO_LIST. */
const vetoed = (over, itemId) => {
  const ps = groupLines([line(over.raw ?? 'x', { totalCents: 189, ...over })]);
  const base = matchPurchases(ps, VETO_LIST);
  // Only meaningful if the offline rungs left it alone — otherwise this would
  // be testing the rungs, and passing for the wrong reason.
  if (base.get(ps[0].key).kind === 'matched') return 'MATCHED OFFLINE';
  const got = applyAiMatches(
    base,
    [{ key: ps[0].key, itemId, confidence: 'high' }],
    VETO_LIST,
    ps,
  );
  return got.get(ps[0].key).kind;
};

// THE REPORTED CASE. 🧴 against 🧅 — the table saying these are not one thing.
eq(
  'red vinegar is refused the red onion',
  vetoed({ raw: 'RODE AZIJN 750G', translated: 'red vinegar', category: 'pantry' }, 'onion'),
  'unmatched',
);
// ...and with no category at all, on the glyphs alone.
eq(
  '...on the glyphs alone, with no category to help',
  vetoed({ raw: 'RODE AZIJN 750G', translated: 'red vinegar' }, 'onion'),
  'unmatched',
);
/*
 * The other signal, where the first is silent: `toilet paper` resolves to the
 * household FALLBACK, so it has no glyph of its own and only the aisle can
 * refuse this.
 */
eq(
  'the aisle refuses what the glyph cannot see',
  vetoed({ raw: 'DLZ TOILETPAPIER', translated: 'toilet paper', category: 'household' }, 'apples'),
  'unmatched',
);

/*
 * AND NOW THE HALF THAT MATTERS. Every one of these is a match the feature
 * exists to make, and a veto that refuses any of them has cost more than it
 * saved. They pass because `glyph` returns null when a name only reaches its
 * category's own fallback: 🍞 IS the bakery fallback, so the list row "Bread"
 * offers no glyph to contradict 🥖 with.
 */
eq('a baguette may still be bread', vetoed({ raw: 'BAGUETTE', translated: 'baguette', category: 'bakery' }, 'bread'), 'matched');
eq(
  '...and a chicken breast still chicken',
  vetoed({ raw: 'KIPFILET', translated: 'chicken breast', category: 'meat_fish' }, 'chicken'),
  'matched',
);
/*
 * Nothing known about either side is not evidence of a mismatch. A till line
 * nobody can read is exactly what the model is for.
 */
eq(
  'an unreadable line is not refused for being unreadable',
  vetoed({ raw: 'PROU PROT WB' }, 'bread'),
  'matched',
);
/*
 * 'other' is the absence of a category, not a category. Treating it as a
 * disagreement would refuse most matches on most lists — every item carries it
 * until something has classified it.
 */
eq(
  'the default category refuses nothing',
  vetoed({ raw: 'ONBEKEND', category: 'other' }, 'bread'),
  'matched',
);
/*
 * The veto is a refusal, never a proposal. Handed a line it cannot check at
 * all, it must not invent a match — and a purchase missing from the list it was
 * given is a wiring fault, where waving matches through is how a safety net
 * goes quiet.
 */
{
  const ps = groupLines([line('RODE AZIJN 750G', { totalCents: 189 })]);
  const base = matchPurchases(ps, VETO_LIST);
  const got = applyAiMatches(base, [{ key: ps[0].key, itemId: 'onion', confidence: 'high' }], VETO_LIST, []);
  eq('a purchase the call never got is refused, not assumed', got.get(ps[0].key).kind, 'unmatched');
}

/* claimedIds is what decides which rows the model is even offered. */
{
  const ps = groupLines([line('Avocado', { totalCents: 119 })]);
  eq('claimed rows are not offered to the model', [...claimedIds(matchPurchases(ps, LIST))], ['avocado']);
}

/* Folding must not mutate the map it was handed. */
{
  const { ps, base } = aiCase();
  applyAiMatches(base, [{ key: ps[0].key, itemId: 'cheese', confidence: 'high' }], LIST, ps);
  eq('the offline result is left untouched', base.get(ps[0].key).kind, 'unmatched');
}

/* ------------------------------------------ the name the shopper is shown -- */

/*
 * ALDI Leuven, 14-09-2026. `GEMENGD BOEKET` came back with product "flowers",
 * the list held `Flowers`, and the review sheet printed
 *
 *     flowers
 *     GEMENGD BOEKET
 *     NOT ON YOUR LIST
 *
 * with `Flowers` listed underneath as a row the receipt had missed. Two
 * spellings of one word on one screen, reported as strangers.
 *
 * The sheet shows productName, which prefers `product`; the ladder compared the
 * raw line, the expansion and the translation and never `product`. All three of
 * those answer "what did I buy" and come back long — "mixed bouquet" — where a
 * list row is somebody's short name for a thing. The one string on screen was
 * the one string never compared.
 */
{
  const flowers = {
    key: 'k1', raw: ['GEMENGD BOEKET'], name: 'GEMENGD BOEKET',
    product: 'flowers', expanded: 'mixed bouquet', translated: 'mixed bouquet',
    brand: null, section: null, packs: 1, quantity: null, unit: null,
    priceCents: 349, emoji: '\u{1F338}', category: 'other', confidence: 'high',
  };
  const list = [{ id: 'i1', name: 'Flowers', category: 'other' }];

  eq('the name on screen is the name that gets matched',
    matchPurchases([flowers], list).get('k1'),
    { kind: 'matched', itemId: 'i1', how: 'exact' });

  /*
   * Stated as a relationship rather than a constant: the guarantee is that
   * whatever the sheet PRINTS is among the strings the ladder tries, and a
   * fixture asserting the literal "flowers" would still pass if productName
   * started preferring something else.
   */
  const shown = productName(flowers);
  const reached = matchPurchases([flowers], [{ id: 'i2', name: shown, category: 'other' }]).get('k1');
  eq('...whatever productName decides that name is', reached?.kind, 'matched');
}

/*
 * And why `product` is consulted LAST, which is the half that is easy to undo.
 *
 * `product` drops the brand, the size and the variant, so both bottles on that
 * same ALDI receipt come back as plain "cola". The list held `Cola` and `Cola
 * Zero`, and the sheet matched each bottle to the right row — through the
 * expansion, which still knows which is which.
 *
 * Consult "cola" first and the ZERO bottle reaches `Cola` on the exact rung and
 * claims it, before the expansion is ever asked. The wrong row, settled early,
 * by the most lossy reading available.
 */
{
  const bottles = [
    { key: 'z', raw: ['COCA COLA ZERO 1L'], name: 'COCA COLA ZERO 1L', product: 'cola',
      expanded: 'Coca-Cola Zero 1L', translated: 'Cola Zero', brand: 'Coca-Cola', section: null,
      packs: 1, quantity: null, unit: 'l', priceCents: 179, emoji: '\u{1F964}',
      category: 'drinks', confidence: 'high' },
    { key: 'r', raw: ['COCA-COLA REGULAR 1L'], name: 'COCA-COLA REGULAR 1L', product: 'cola',
      expanded: 'Coca-Cola Regular 1L', translated: 'Cola', brand: 'Coca-Cola', section: null,
      packs: 1, quantity: null, unit: 'l', priceCents: 179, emoji: '\u{1F964}',
      category: 'drinks', confidence: 'high' },
  ];
  const list = [
    { id: 'cola', name: 'Cola', category: 'drinks' },
    { id: 'zero', name: 'Cola Zero', category: 'drinks' },
  ];
  const m = matchPurchases(bottles, list);
  eq('the zero bottle still reaches the zero row', m.get('z')?.itemId, 'zero');
  eq('...and the regular one the plain row', m.get('r')?.itemId, 'cola');
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
