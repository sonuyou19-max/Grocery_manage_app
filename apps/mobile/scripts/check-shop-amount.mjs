#!/usr/bin/env node
/**
 * What the shop screen says to take.
 *
 * It read "Milk, 2 L" for three packs of two litres: `quantity` is the size of
 * ONE pack, and the count was left out on the one screen you hold in the aisle.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
let failures = 0;
const check = (what, actual, expected) => {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(ok ? `ok   ${what}` : `FAIL ${what}\n  expected ${expected}\n  actual   ${actual}`);
};

const fn = readFileSync(join(SRC, 'store', 'locale.tsx'), 'utf8').match(/function amountIn\([\s\S]*?\n\}/)?.[0];
if (!fn) {
  console.error('could not find amountIn in store/locale.tsx');
  process.exit(1);
}
const js = ts.transpileModule(fn, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const amountIn = new Function('decimalMarkFor', 'unitIn', `${js}; return amountIn;`)(
  (region) => (region === 'GB' ? '.' : ','),
  (unit, language) => (unit === 'pcs' ? (language === 'de' ? 'Stk.' : 'pcs') : unit),
);

check('three packs of two litres', amountIn(2, 'L', 3, 'DE', 'de'), '3 × 2 L');
check('one pack says its size', amountIn(2, 'L', 1, 'DE', 'de'), '2 L');
check('packs from before packs existed', amountIn(500, 'g', undefined, 'DE', 'de'), '500 g');
check('packs without a size', amountIn(null, null, 4, 'DE', 'de'), '×4');
check('nothing said, nothing shown', amountIn(null, null, 1, 'DE', 'de'), null);
check('the country’s comma and the language’s word stay', amountIn(1.5, 'pcs', 2, 'DE', 'de'), '2 × 1,5 Stk.');
check('a bare count', amountIn(6, null, 2, 'GB', 'en'), '2 × 6');

const shop = readFileSync(join(SRC, 'app', 'shop', '[id].tsx'), 'utf8');
check('the shop screen passes the packs on', /\.amount\(it\.quantity, it\.unit, it\.packs\)/.test(shop), true);

console.log(failures ? `\n${failures} FAILURE(S)` : '\nall good');
process.exit(failures ? 1 : 0);
