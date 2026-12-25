/**
 * What somebody did by mistake can be taken back, and nothing typed is lost
 * without a word.
 *
 * All of these were found by using the app, not by reading it: one swipe too
 * low deleted the wrong row for good, a scanned receipt disappeared with the
 * back gesture, "not now" on the list question threw the card away. None of
 * them is an error anywhere; the code did what it said.
 *
 * Undo and moving between lists are run here as they are. The rest is read,
 * because it lives in screens; tester/stories/second-thoughts and receipt walk
 * through it for real.
 *
 * Run with `pnpm --filter mobile check:second-thoughts`.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const ts = createRequire(join(ROOT, 'package.json'))('typescript');
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8').replace(/\r\n/g, '\n');
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let failures = 0;
const check = (name, actual, expected = true) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) console.log(`       expected ${JSON.stringify(expected)}\n       actual   ${JSON.stringify(actual)}`);
};

/* ------------------------------------------------------- undo and moving */

const store = read('store', 'groceries.tsx');
const helpers = store.slice(store.indexOf('const spokenFor'), store.indexOf('/** Exported for store/hold-still'));
const strip = (t) => t.replace(/^import\s[^;]*?;/gm, '');
const pantry = read('lib', 'pantry-intel.ts');
const emoji = read('lib', 'item-emoji.ts');
const js = ts.transpileModule(
  [
    pantry.match(/^const PG_SPACE = .*$/m)?.[0],
    pantry.match(/^export const normalizeKey[\s\S]*?;\n/m)?.[0],
    emoji.match(/^const LIGATURES[\s\S]*?\n\};\n/m)?.[0],
    emoji.match(/^export const fold = [\s\S]*?;\n/m)?.[0],
    strip(read('lib', 'item-plural.ts')),
    strip(read('lib', 'item-dup.ts')),
    helpers,
    'export { spokenFor, withItem, without, planMove };',
  ].join('\n'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
).outputText;
const { spokenFor, withItem, without, planMove } = await import(
  'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
);

const item = (id, name, over = {}) => ({ id, name, checked: false, claimedBy: null, claimedAt: null, priceCents: 119, ...over });
const milk = item('m', 'Milk', { claimedBy: 'robin', claimedAt: 5 });
const lists = [
  { id: 'week', items: [milk, item('b', 'Bread')] },
  { id: 'brunch', items: [item('s', 'Salmon'), item('e', 'Eggs', { checked: true })] },
];

console.log('undo');
check('a deleted item can come back', spokenFor([item('b', 'Bread')], milk), false);
check('...unless it is back already', spokenFor([milk], milk));
check('...or somebody has added the same thing meanwhile', spokenFor([item('x', 'milk')], milk));
check('...in the plural, too', spokenFor([item('x', 'Carrots')], item('c', 'Carrot')));
check('last week’s ticked milk is not in the way', spokenFor([item('x', 'Milk', { checked: true })], milk), false);
check('it goes back to its own list', withItem(without(lists, ['m']), 'week', milk).map((l) => l.items.map((i) => i.id).join('')), ['bm', 'se']);

console.log('\nmoving to another list');
const plan = planMove(lists, 'week', 'm', 'brunch');
check('the item goes, with its price', [plan.kind, plan.item?.id, plan.item?.priceCents], ['move', 'm', 119]);
check('"I’ll get this" was about the other list', [plan.item?.claimedBy, plan.item?.claimedAt], [null, null]);
check('what the other list has already stays where it is', planMove([lists[0], { id: 'brunch', items: [item('x', 'milk')] }], 'week', 'm', 'brunch').kind, 'there');
check('to where it is already is no move', planMove(lists, 'week', 'm', 'week').kind, 'there');
check('a list made a second ago will do', planMove(lists, 'week', 'm', 'brand-new').kind, 'move');
check('an item somebody else has just deleted is gone', planMove(lists, 'week', 'nope', 'brunch').kind, 'gone');

const both = (re) => (code(store).match(re) ?? []).length;
check('signed in and signed out follow the same rules', [both(/= planMove\(visibleLists, fromListId, itemId, toListId\)/g), both(/\|\| spokenFor\(items, item\)\) return false/g)], [2, 2]);
check(
  'only your own "I’ll get this" is put back',
  /item\.claimedBy === user\?\.id \? item : \{ \.\.\.item, claimedBy: null, claimedAt: null \}/.test(store),
);

console.log('\nthe note that offers it');
const leaving = code(read('lib', 'use-item-leaving.ts'));
const sheet = code(read('components', 'item-sheet.tsx'));
check('both notes have an Undo', (leaving.match(/label: t\('common\.undo'\)/g) ?? []).length, 2);
check('swiping a row away goes through it', /leaving\.remove\(list\.id, it\)\(\)/.test(read('app', 'list', '[id].tsx')));
check('so does the item page, both ways', /farewell\.current = leaving\.remove\(/.test(sheet) && /farewell\.current = leaving\.move\(/.test(sheet));
check('nothing deletes behind its back', /\bdeleteItem\(/.test(sheet + code(read('app', 'list', '[id].tsx'))), false);

/* ----------------------------------------------------- leaving a receipt */

console.log('\na receipt that is not saved');
const review = code(read('app', 'receipt', 'review.tsx'));
check('leaving asks first', /usePreventRemove\(atStake,/.test(review) && /receipt\.leaveScan'/.test(review) && /receipt\.leaveEdits'/.test(review));
check('...and not once it is saved, or was before', /!kept && !committing/.test(review) && /claim\.kind === 'duplicate'\) setKept\(true\)/.test(review));
check('a price is offered the way the paper writes it', (review.match(/text: (?:noPrice \? '' : )?typed\(/g) ?? []).length, 3);

/* ------------------------------------------------------ the other ones */

console.log('\nquestions somebody does not answer');
const vibe = code(read('app', 'vibe-check.tsx'));
check('"which list?" can be left, and the card comes back', /onCancel=\{putBack\}/.test(vibe) && /filter\(\(k\) => k !== key\)/.test(vibe));
check('"don’t need this" is heard by the list page as well', /!isSnoozed\(s, now\)/.test(read('components', 'list-pantry-strip.tsx')));
check('a new name starts from the old one', /initialValue=\{household\.name\}/.test(read('app', 'household', '[id].tsx')));

console.log('\nasking to join');
const join_ = code(read('app', 'auth', 'household.tsx'));
check('who asks is shown where the code was read out', /<JoinRequests householdId=\{household\.id\} \/>/.test(read('app', 'household', '[id].tsx')));
check('"Request sent" notices the yes', /const letIn = sent\?\.id != null && households\.some\(/.test(join_));
// Changing the household rebuilds every screen. A back() in the same moment is
// left without a screen to leave: the red GO_BACK message.
check('opening the shared home does one thing, not two', /sent\.id !== household\?\.id\) setActiveHousehold\(sent\.id\);\s*else goBack\(\);/.test(join_));

console.log('\nsigning in');
const clean = read('store', 'auth.tsx').match(/function cleanError[\s\S]*?\n\}/)?.[0] ?? '';
check('the server’s English sentence is never shown', clean !== '' && !/message|\.msg/.test(clean) && /return fallback;/.test(clean));

if (failures) {
  console.log(`\n${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('\nALL PASS');
