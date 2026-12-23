#!/usr/bin/env node
/**
 * Receipts that are printed, folded or photographed awkwardly.
 *
 * The reader copies the paper row by row. This checks what the server makes of
 * those rows: quantities and prices on different lines, reductions in a row of
 * their own or off the total, cancelled items, prices nobody could read. Twenty
 * six of the forty layouts below came out wrong when they were first tried, most
 * of them as an extra product costing nothing.
 *
 * Then a few thousand made-up receipts, copied perfectly and copied badly. The
 * rule for the second kind is that a wrong AMOUNT never passes in silence.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const SHARED = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'supabase', 'functions', '_shared');
const compile = (name) =>
  ts.transpileModule(readFileSync(join(SHARED, name), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
const asUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const reconcileUrl = asUrl(compile('receipt-reconcile.ts'));
const { reconcile } = await import(reconcileUrl);
const { tidyReceipt, readCents, readUnitCents, readQuantity } = await import(
  asUrl(compile('receipt-tidy.ts').replace(/(['"])\.\/receipt-reconcile\.ts\1/, () => `'${reconcileUrl}'`))
);

let failures = 0;
const ok = (what) => console.log(`ok   ${what}`);
const fail = (what, detail = []) => {
  failures += 1;
  console.log(`FAIL ${what}`);
  for (const d of detail) console.log(`  ${d}`);
};
const eq = (what, got, want) =>
  JSON.stringify(got) === JSON.stringify(want)
    ? ok(what)
    : fail(what, [`expected ${JSON.stringify(want)}`, `actual   ${JSON.stringify(got)}`]);

const blank = { multiplier: null, multiplierDp: null, unit: null, unitPriceCents: null, unitPriceDp: null };
const L = (raw, totalCents, x = {}) => ({ ...blank, raw, kind: 'item', totalCents, ...x });
const off = (raw, totalCents) => L(raw, totalCents, { kind: 'discount' });
const n = (multiplier, unitPriceCents) => ({ multiplier, multiplierDp: 0, unitPriceCents, unitPriceDp: 2 });
const kg = (multiplier, unitPriceCents) => ({ ...n(multiplier, unitPriceCents), multiplierDp: 3, unit: 'kg' });

function run(lines, totals) {
  const read = tidyReceipt({ goodsCents: null, paidCents: null, savedCents: null, ...totals, lines });
  const res = reconcile(
    read.lines.map((l) => ({ ...l, multiplierKind: l.unit ? 'measure' : 'count' })),
    { ...read, articleCount: null },
  );
  const items = read.lines.filter((l) => l.kind === 'item');
  return {
    items,
    bought: items.map((l) => `${l.raw} ${l.multiplier ?? 1}${l.unit ?? ''} ${l.totalCents}`),
    off: res.discountCents,
    sure: res.ok && read.lines.every((l) => l.amount !== 'unread'),
    amounts: items.map((l) => l.amount ?? 'read'),
  };
}
const BROT = L('BROT', 100);
const B = 'BROT 1 100';

console.log('\nquantity and price on different rows');
for (const [what, rows, want] of [
  ['2 Stk x 1,19 below', [L('MILCH', 238), L('2 Stk x 1,19', 0, n(2, 119))], 'MILCH 2 238'],
  ['3 STK à 0,99 below', [L('JOGHURT', 297), L('3 STK à 0,99', 0, n(3, 99))], 'JOGHURT 3 297'],
  ['2 @ €1.20 below', [L('MILK', 240), L('2 @ €1.20', 0, n(2, 120))], 'MILK 2 240'],
  ['4 szt. x 2,49 below', [L('JOGURT', 996), L('4 szt. x 2,49', 0, n(4, 249))], 'JOGURT 4 996'],
  ['Menge 2 x 1,19 EUR below', [L('MILCH', 238), L('Menge 2 x 1,19 EUR', 0, n(2, 119))], 'MILCH 2 238'],
  ['2 PZ x 1,19 below', [L('LATTE', 238), L('2 PZ x 1,19', 0, n(2, 119))], 'LATTE 2 238'],
  ['2 x 1,19 above', [L('2 x 1,19', 0, n(2, 119)), L('MILCH', 238)], 'MILCH 2 238'],
  ['the money on the quantity row', [L('JOGHURT', 0), L('3 x 0,99 2,97', 297, n(3, 99))], 'JOGHURT 3 297'],
  ['...with the name row left without an amount', [L('JOGHURT', null), L('3 x 0,99 2,97', 297, n(3, 99))], 'JOGHURT 3 297'],
  ['1,082 kg 2,19 €/kg 2,37', [L('PLATANO', 0), L('1,082 kg 2,19 €/kg 2,37', 237, kg(1.082, 219))], 'PLATANO 1.082kg 237'],
  ['Handeingabe E-Bon 1,234 kg', [L('KARTOFFELN', 246), L('Handeingabe E-Bon 1,234 kg', 0, kg(1.234, null))], 'KARTOFFELN 1.234kg 246'],
  ['a name row already counted as one', [L('MILCH', 238, n(1, 238)), L('2 Stk x 1,19', 0, n(2, 119))], 'MILCH 2 238'],
]) {
  const cents = Number(want.split(' ').at(-1));
  const got = run([...rows, BROT], { paidCents: cents + 100 });
  eq(what, [got.bought, got.sure], [[want, B], true]);
}
{
  // The bottle costs a cent more than the eggs' row. That is not a layout.
  const rows = [L('EIER', 0), L('3 x 1,95 5,85', 585, n(3, 195)), L('COLA', 586), L('MILCH', 0), L('2 x 1,19 2,38', 238, n(2, 119)), BROT];
  eq('a neighbour that costs about the same is a coincidence', run(rows, { paidCents: 1509 }).bought, ['EIER 3 585', 'COLA 1 586', 'MILCH 2 238', B]);
}
for (const [what, name] of [['"7UP 33CL"', '7UP 33CL'], ['"WC PAPIER 8 ST"', 'WC PAPIER 8 ST'], ['"2 x 1,25 BONI MELK"', '2 x 1,25 BONI MELK']]) {
  eq(`${what} is a product, not a quantity`, run([BROT, L(name, 250)], { paidCents: 350 }).bought, [B, `${name} 1 250`]);
}
eq('money that fits neither neighbour is kept', run([BROT, L('2 x 2,34 4,68', 468, n(2, 234)), L('MILCH', 238)], { paidCents: 806 }).bought.length, 3);

console.log('\nreductions');
const kaffee = L('KAFFEE', 238);
for (const [what, rows, totals, discount] of [
  ['under the item', [kaffee, off('Rabatt', -50), BROT], { paidCents: 288 }, -50],
  ['...with the subtotal printed after it', [kaffee, off('Rabatt', -50), BROT], { goodsCents: 288, paidCents: 288 }, -50],
  ['...and a deposit in that subtotal too', [kaffee, off('Rabatt', -50), L('Pfand', 25, { kind: 'deposit' }), BROT], { goodsCents: 313, paidCents: 313 }, -50],
  ['one before the subtotal and a coupon after it', [L('WASCHMITTEL', 2400), off('Rabatt', -212), BROT, off('Coupon', -500)], { goodsCents: 2288, paidCents: 1788 }, -712],
  ['a percentage off the whole receipt', [L('KAAS', 1300), L('WIJN', 1000), off('10% Rabatt', -230)], { goodsCents: 2300, paidCents: 2070 }, -230],
  ['the minus behind the number, lost', [kaffee, off('Rabatt 0,50-', 50), BROT], { paidCents: 288 }, -50],
  ['read as a product with a negative price', [kaffee, L('RABATT', -50), BROT], { paidCents: 288 }, -50],
  ['repeated in a savings block', [L('KAAS', 1100), off('BONUS', -300), L('WIJN', 1000), off('BONUS', -300), off('TOTAAL VOORDEEL', -600)], { goodsCents: 2100, paidCents: 1500 }, -600],
  ['the reduced price in a row of its own', [L('KAWA', 998), off('OPUST', -200), L('7,98', 798), BROT], { paidCents: 898 }, -200],
]) {
  const got = run(rows, totals);
  eq(what, [got.off, got.sure, got.bought.length], [discount, true, 2]);
}

console.log('\ncancelled items');
eq('STORNO takes the item with it', run([kaffee, L('STORNO KAFFEE', -238), BROT], { paidCents: 100 }).bought, [B]);
eq('...as does the same row with a minus', run([kaffee, L('KAFFEE', -238), BROT], { paidCents: 100 }).bought, [B]);
eq('one of two taken back leaves one', run([L('KAFFEE', 476, n(2, 238)), L('STORNO KAFFEE', -238), BROT], { paidCents: 338 }).bought, ['KAFFEE 1 238', B]);
eq('...even when neither price can be read', run([L('KAFFEE', null), L('STORNO KAFFEE', null), BROT], { paidCents: 100 }).bought, [B]);
eq('...but not when only some of several may have come back', run([L('KAFFEE', 476, n(2, 238)), L('STORNO KAFFEE', null), BROT], { paidCents: 338 }).sure, false);
eq('a returned bottle is a deposit, not a cancellation', run([L('COLA', 100), L('LEERGUT', -100), BROT], { paidCents: 100 }).bought, ['COLA 1 100', B]);

console.log('\nprices nobody could read');
{
  const one = run([kaffee, L('BUTTER', null), BROT], { paidCents: 538 });
  eq('one is what the total leaves over, and says so', [one.bought[1], one.amounts, one.sure], ['BUTTER 1 200', ['read', 'derived', 'read'], true]);
  const own = run([L('MILCH', null, n(2, 119)), BROT], {});
  eq('its own quantity and unit price are enough', [own.bought[0], own.amounts[0]], ['MILCH 2 238', 'derived']);
  const two = run([kaffee, L('BUTTER', null), L('MILCH', null)], { paidCents: 538 });
  eq('two have no single answer', [two.amounts, two.sure], [['read', 'unread', 'unread'], false]);
  const none = run([kaffee, L('BUTTER', null)], {});
  eq('nor does one without a total', [none.amounts, none.sure], [['read', 'unread'], false]);
  const torn = run([kaffee, L('BUTTER', null), BROT], { goodsCents: 700, paidCents: 538 });
  eq('nor one the subtotal and the total disagree about', torn.sure, false);
  const spare = run([kaffee, L('GROENTEN', null), BROT], { paidCents: 338 });
  eq('a row with no amount, when nothing is missing, costs nothing', [spare.bought.length, spare.sure], [3, true]);
  const net = [L('KAWA', 998), off('OPUST', -200), L('7,98', null), BROT];
  eq('a smudged reduced price is not a free product', run(net, { paidCents: 898 }).bought, ['KAWA 1 998', B]);
  const back = [L('KAWA', null), off('OPUST', -200), L('7,98', 798), BROT];
  eq('...and a readable one gives a smudged price back', run(back, { paidCents: 898 }).bought, ['KAWA 1 998', B]);
  const free = run([L('PIZZA', 299), L('PIZZA GRATIS', 0), BROT], { paidCents: 399 });
  eq('0,00 on the paper is a free item, not a gap', [free.amounts[1], free.sure], ['read', true]);
}

console.log('\namounts written another way');
eq('text, a comma and a minus behind', [readCents('2,38'), readCents('7,99-'), readCents('1.234,56'), readCents(238), readCents('?'), readCents(undefined)], [238, -799, 123456, 238, null, null]);
eq('a weight and a price per piece', [readQuantity('1,082'), readUnitCents('0,887'), readUnitCents(88.7), readUnitCents(null)], [1.082, 88.7, 88.7, null]);
eq('a whole answer in euros', run([L('KAFFEE', 2.38), L('BROT', 1)], { paidCents: 3.38 }).bought, ['KAFFEE 1 238', B]);
eq('a single row in euros', run([L('KAFFEE', 2.38), BROT, L('EIER', 299)], { paidCents: 637 }).bought[0], 'KAFFEE 1 238');

/* ---------------------------------------------------- made-up receipts ---- */

let seed = 1;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (xs) => xs[int(0, xs.length - 1)];
const eur = (c) => (c / 100).toFixed(2).replace('.', ',');
const NAMES = ['MILCH', 'BROT 750G', 'COLA ZERO 1L', 'EIER X10', 'KAAS JONG', 'TOMATEN', 'ROYAL GALA 1,5KG', 'JOGURT 4X125G', '7UP 33CL', 'WC PAPIER 8 ST'];

/** One shop, and the rows a till with one consistent layout prints for it. */
function madeUp() {
  const style = pick(['below', 'above', 'moneyBelow', 'inline']);
  const word = pick(['x', 'Stk x', 'szt. x', 'PZ x', '@', 'à', 'ud x']);
  const rows = [];
  const truth = [];
  let goods = 0;
  let adjust = 0;
  for (let i = int(2, 14); i > 0; i -= 1) {
    const name = pick(NAMES);
    const kind = rnd();
    let cents = int(19, 1999);
    let row = null;
    if (kind < 0.3) {
      const x = n(int(2, 6), int(29, 599));
      cents = x.multiplier * x.unitPriceCents;
      row = [`${x.multiplier} ${word} ${eur(x.unitPriceCents)}`, x];
    } else if (kind < 0.5) {
      const x = kg(int(100, 2500) / 1000, int(79, 1999));
      cents = Math.round(x.multiplier * x.unitPriceCents);
      const weight = x.multiplier.toFixed(3).replace('.', ',');
      row = [`${weight} kg ${pick(['x ', ''])}${eur(x.unitPriceCents)} EUR/kg`, x];
    }
    if (!row) rows.push(L(name, cents));
    else if (style === 'inline') rows.push(L(name, cents, row[1]));
    else if (style === 'below') rows.push(L(name, cents), L(row[0], 0, row[1]));
    else if (style === 'above') rows.push(L(row[0], 0, row[1]), L(name, cents));
    else rows.push(L(name, pick([0, null])), L(`${row[0]}  ${eur(cents)}`, cents, row[1]));
    truth.push([name, cents, row?.[1].multiplier ?? 1]);
    goods += cents;
    if (rnd() < 0.2 && cents > 60) {
      const cut = -int(10, Math.min(cents - 1, 400));
      rows.push(off('RABATT', cut));
      adjust += cut;
    }
    if (rnd() < 0.08) {
      rows.push(L('PFAND', 25, { kind: 'deposit' }));
      adjust += 25;
    }
  }
  const goodsCents = pick([null, goods, goods + adjust]);
  if (rnd() < 0.3) {
    const cut = -Math.round((goods + adjust) * 0.1);
    rows.push(off('COUPON 10%', cut));
    adjust += cut;
  }
  return { rows, truth, totals: { goodsCents, paidCents: goods + adjust } };
}

console.log('\nprices the reader put on the wrong row');
{
  const bought = (rows, totals = {}) => run(rows, totals).items.map((l) => `${l.raw} ${l.multiplier ?? 1} ${l.totalCents}`);
  // Both from the real reader, on tilted photos of receipts that print "5 x 0,76" above the name.
  eq('everything slid up one row', bought(
    [L('ROOMBOTER', 92), L('5 x 0,76', 380, n(5, 76)), L('RIJST', 1237), L('BROOD', 807), L('AFWASMIDDEL', null)],
    { paidCents: 2516 },
  ), ['ROOMBOTER 1 92', 'RIJST 5 380', 'BROOD 1 1237', 'AFWASMIDDEL 1 807']);
  eq('two neighbours swapped, against what this till does elsewhere', bought(
    [L('2 x 1,00', 0, n(2, 100)), L('MELK', 200), L('3 x 1,00', 0, n(3, 100)), L('KAAS', 300), L('BROOD', 600), L('4 x 1,50', 0, n(4, 150)), L('KOFFIE', 400)],
    { paidCents: 1500 },
  ), ['MELK 2 200', 'KAAS 3 300', 'BROOD 1 400', 'KOFFIE 4 600']);
  const plain = [L('MELK', 200), L('2 x 1,00', 0, n(2, 100)), L('KAAS', 300), L('BROOD', 600)];
  eq('a receipt in order is left alone', bought(plain, { paidCents: 1100 }), ['MELK 2 200', 'KAAS 1 300', 'BROOD 1 600']);
  eq('a pack size is not a number of packs', bought([L('HUEVOS L 12', 321, n(12, null))], { paidCents: 321 }), ['HUEVOS L 12 1 321']);
}

console.log('\ntwo readings of one receipt');
{
  const { differs, sameProducts } = await import(asUrl(compile('receipt-agree.ts')));
  const a = [L('VOLLE MELK 1L', 119), L('GOUDSE KAAS', 225), L('BROOD', 240), off('KORTING', -50)];
  eq('the same twice', differs(a, a), []);
  eq('a letter read differently is still the same product', differs(a, [L('V0LLE MELK 1L', 119), L('GOUDSE KAA5', 225), L('BROOD', 240)]), []);
  eq('two prices swapped, though the sum is the same', differs(a, [L('VOLLE MELK 1L', 225), L('GOUDSE KAAS', 119), L('BROOD', 240)]), [0, 1]);
  eq('the names swapped instead of the prices', differs(a, [L('GOUDSE KAAS', 119), L('VOLLE MELK 1L', 225), L('BROOD', 240)]), [0, 1]);
  eq('one pack or six', differs([L('BIER', 600, n(6, 100))], [L('BIER', 600)]), [0]);
  eq('a row only one of them saw', differs(a, [...a, L('EIEREN', 299)]), [-1]);
  eq('...is not the same shopping', sameProducts(a, [...a, L('EIEREN', 299)]), false);
  eq('...while swapped prices are', sameProducts(a, [L('VOLLE MELK 1L', 225), L('GOUDSE KAAS', 119), L('BROOD', 240)]), true);
}

console.log('\nmade-up receipts');
const priced = (rows) => rows.filter((l) => l.kind === 'item' && l.totalCents);
for (const [what, damage] of [
  ['copied perfectly', null],
  ['with no total on the paper', (r) => Object.assign(r.totals, { goodsCents: null, paidCents: null })],
  ['with one price smudged', (r) => (pick(priced(r.rows)).totalCents = null)],
  ['with two prices smudged', (r) => { for (let i = 0; i < 2; i += 1) { const l = pick(priced(r.rows)); if (l) l.totalCents = null; } }],
  ['with a digit misread', (r) => (pick(priced(r.rows)).totalCents += pick([-1, 1]) * pick([1, 6, 10, 60, 100]))],
]) {
  seed = 11;
  let wrong = null;
  let exact = 0;
  for (let i = 0; i < 1500; i += 1) {
    const r = madeUp();
    damage?.(r);
    const printed = JSON.stringify(r.rows);
    const got = run(r.rows, r.totals);
    const right = JSON.stringify(got.items.map((l) => [l.raw, l.totalCents, l.multiplier ?? 1])) === JSON.stringify(r.truth);
    if (right && got.sure) exact += 1;
    const mustBeExact = !damage || r.totals.paidCents == null;
    if (!right && (got.sure || mustBeExact)) wrong ??= [printed, JSON.stringify(got.bought), JSON.stringify(r.truth)];
  }
  if (wrong) fail(`1500 ${what}: one came out wrong and looked right`, wrong);
  else ok(`1500 ${what}: ${exact} exactly right, the rest say they are not sure`);
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
