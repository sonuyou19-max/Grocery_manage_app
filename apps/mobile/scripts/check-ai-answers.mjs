/**
 * What the AI wrote, before anybody reads it.
 *
 * The weekly recap is read by a household for a week, and a ladder of swaps by
 * every household that asks after the same food. Both used to go out as they
 * came. This runs the two checks in between on answers that broke the rules.
 *
 * Run with `pnpm --filter mobile check:ai-answers`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const FUNCTIONS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'supabase', 'functions');
const shared = (name) => readFileSync(join(FUNCTIONS, '_shared', name), 'utf8');

let failures = 0;
const check = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const load = (...files) => {
  const src = files.map((f) => shared(f).replace(/^import .*;$/gm, '')).join('\n');
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
};

/* ------------------------------------------------------------- the recap --- */

const { checkRecap } = await load('fold.ts', 'claims.ts', 'recap-check.ts');
const data = {
  boughtCount: 3, basketCount: 12, listCount: 2, balance: [{ group: 'produce', pct: 45 }],
  staples: ['Eggs', '7 Up', 'Vitamin water'], lowItems: ['Milk'], spendEuros: 43.2, ecoScore: 61,
};
const recap = (text) => {
  const { problems, repaired } = checkRecap(text, data);
  return [problems.length, repaired];
};
const same = (name, text) => check(name, recap(text), [0, text]);

same('a good recap is left alone', 'You bought **3 items** for **€43.20**. **12** are still on your list. Heads up: **Milk** is low! 🥛');
same('...with a decimal comma', 'Du hast **3 Artikel** für **43,20 €** gekauft. **Milk** wird knapp.');
same('...rounded to a whole', 'You spent about **€43** in the last 7 days.');
same('...naming something with a number in it', 'Plenty of **7 Up** lately.');
same('...or with a health word in it', 'You often buy **Vitamin water**.');
same('...or a food group', 'Your basket is mostly protein.');
check('a number that is nowhere in the data goes', recap('You bought **99 items**. **Milk** is low.'), [1, '**Milk** is low.']);
check('nothing is left when that was all', recap('You bought 99 items.'), [1, null]);
check('of five sentences the first two and the last stay', recap('One. Two. Three. Four. **Milk** is low.'), [1, 'One. Two. **Milk** is low.']);
check('a health claim goes', recap('Nice week! Spinach is full of iron and good for your heart.'), [1, 'Nice week!']);
check('...in German', recap('Schöne Woche! Das ist gut für die Gesundheit.'), [1, 'Schöne Woche!']);
check('half a sentence goes', recap('Nice week! You also bought some'), [1, 'Nice week!']);
check('at most four things in bold', recap('**Eggs**, **Milk**, **7 Up**, **Kale**, **Rice**.'), [0, '**Eggs**, **Milk**, **7 Up**, **Kale**, Rice.']);
check('no list markers or other markup', recap('- You bought **3 items**.\n- *Milk* is low.'), [0, 'You bought **3 items**. Milk is low.']);

/* ------------------------------------------------------------- the swaps --- */

const { swapProblems } = await load('fold.ts', 'canonical.ts', 'swap-check.ts');
const good = (asked, locale, key, ...names) => check(`${asked} (${locale}): ${names.join(', ')}`, swapProblems(asked, names, locale, key), []);
const bad = (why, asked, locale, key, ...names) => check(`refused: ${why}`, swapProblems(asked, names, locale, key).length > 0, true);

// All of these are answers it really gave.
good('Butter', 'en', 'butter', 'Light spread', 'Olive oil', 'Nut butter');
good('Beef', 'pl', 'beef_whole_cut', 'Kurczak', 'Mięso z soi', 'Soczewica');
good('Minced beef', 'pl', 'beef_mince', 'Mielone mięso drobiowe', 'Mielone mięso roślinne', 'Soczewica brązowa');
good('Cheese', 'en', 'cheese_hard', 'Ricotta', 'Plant-based cheddar', 'Nutritional yeast flakes');
good('Parmesan', 'en', 'cheese_hard', 'Feta cheese', 'Plant-based parmesan', 'Dried herbs and black pepper');
good('Kawa', 'en', 'coffee', 'Instant coffee', 'Chicory coffee', 'Black tea');
good('Beef', 'en', 'beef_whole_cut', 'Chicken breast', 'Plant-based beef', 'Lentils');
good('Rindersteak', 'de', 'beef_whole_cut', 'Hähnchenbrust', 'Seitan-Steak', 'Portobello-Pilze');
good('Milch', 'de', 'milk', 'Fettarme Milch 1,5 %', 'Haferdrink', 'Sojadrink');
good('Fromage', 'fr', 'cheese_hard', 'Fromage frais', 'Fromage végétal', 'Levure nutritionnelle');

bad('the item itself', 'Butter', 'en', 'butter', 'Butter', 'Plant butter', 'Olive oil');
bad('...in the plural', 'Eggs', 'en', 'eggs', 'Egg', 'Plant-based egg', 'Tofu');
bad('the same one twice', 'Butter', 'en', 'butter', 'Olive oil', 'Olive oil', 'Nut butter');
bad('English in the German app', 'Käse', 'de', 'cheese_hard', 'Cottage cheese', 'Plant-based cheddar slices', 'Nutritional yeast flakes');
bad('Polish in the English app', 'Czekolada', 'en', 'chocolate', 'Czekolada z orzechami', 'Baton z karobem', 'Suszone owoce');
bad('an address', 'Cream', 'en', 'cream', 'Buy at evil.example', 'Oat cream', 'Olive oil');
bad('a phone number', 'Cream', 'en', 'cream', 'Call 0900 123', 'Oat cream', 'Olive oil');
bad('a sentence', 'Cream', 'en', 'cream', 'You should really try oat cream', 'Oat cream', 'Olive oil');
bad('ghee for butter', 'Butter', 'en', 'butter', 'Ghee', 'Plant butter', 'Olive oil');
bad('cocoa powder for chocolate', 'Chocolate', 'en', 'chocolate', 'Cocoa powder', 'Carob bar', 'Dried fruit');
bad('lamb for beef', 'Beef', 'en', 'beef_whole_cut', 'Lamb chops', 'Seitan steak', 'Lentils');
bad('beef for beef, in Dutch', 'Biefstuk', 'nl', 'beef_whole_cut', 'Rundvlees', 'Seitan', 'Linzen');

/* ----------------------------------------------- and both are really used --- */

const fn = (name) => readFileSync(join(FUNCTIONS, name, 'index.ts'), 'utf8');
check('the recap sent is the checked one', /const recap = verdict\.repaired;/.test(fn('weekly-recap')), true);
const swaps = fn('suggest-swaps');
const refusal = swaps.search(/problems\.length > 0\) \{\s*return/);
check('a swap answer is checked before it is saved', refusal > 0 && refusal < swaps.indexOf('.upsert('), true);
check('...and a saved one before it is shown', /if \(cached && swapProblems\(/.test(swaps), true);
for (const name of ['categorize', 'suggest-swaps']) {
  check(`${name} counts accounts, not addresses`, /clientIp/.test(fn(name)), false);
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
