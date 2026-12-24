/**
 * The stock colour behind an item's picture, in the pantry and on its shelves.
 *
 * The first half runs stockTone against a table: which items are green, which
 * are yellow, and which must claim neither. The second half reads the source of
 * the drawing, for the things people reported: red all over the pantry, and a
 * colour that stopped short of its frame, twice.
 *
 * Run with `pnpm --filter mobile check:stock-bar`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const read = (...p) => readFileSync(join(here, '..', ...p), 'utf8');

const source = read('src', 'lib', 'pantry-intel.ts').replace(
  /^import\s[^;]*?from '@korb\/shared';/gm,
  '',
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const mod = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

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
 * Comments are stripped before any source assertion. Every one of these files
 * explains itself at length, and three separate guards in this repo have
 * already passed against prose describing the thing rather than the thing —
 * including one that matched a phrase inside the very doc comment warning about
 * it.
 */
const codeOnly = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 6, 22);

// Category default for dairy_eggs is 7 days, so one interval is one week.
const stat = (over = {}) => ({
  key: 'milk',
  display: 'Milk',
  category: 'dairy_eggs',
  lastPurchasedAt: now - 3 * DAY,
  intervalDays: 0,
  sampleCount: 0,
  snoozeUntil: null,
  ...over,
});

const tone = (over) => mod.stockTone(stat(over), now);

/* ------------------------------------------------------------ the colours */

check('just bought is plenty', tone({ lastPurchasedAt: now }), 'ok');
check('comfortable', tone({ lastPurchasedAt: now - 3 * DAY }), 'ok');
check('past LOW_THRESHOLD is low', tone({ lastPurchasedAt: now - 5 * DAY }), 'low');
check('past CRIT_THRESHOLD is critical', tone({ lastPurchasedAt: now - 6.5 * DAY }), 'crit');
check('long overdue is still critical', tone({ lastPurchasedAt: now - 90 * DAY }), 'crit');
check('the low boundary is the one the pantry sections use', mod.LOW_THRESHOLD, 0.35);
// A misread receipt, or a wrong phone clock.
check('a purchase dated in the future is plenty', tone({ lastPurchasedAt: now + 5 * DAY }), 'ok');

// lifeRemaining answers 1 for an item nobody has bought, which would be green.
check('no history claims no colour', tone({ lastPurchasedAt: 0 }), 'learning');
check('...although lifeRemaining says full', mod.lifeRemaining(stat({ lastPurchasedAt: 0 }), now), 1);

// Bought four months ago and marked "Still good": the household said so.
{
  const over = { lastPurchasedAt: now - 120 * DAY, snoozeUntil: now + 3 * DAY };
  check('a snoozed item is not low', tone(over), 'ok');
  check('...matching the words beside it', mod.statusLabel(stat(over), now, (k) => k), 'status.daysLeft');
  check('...and isDue', mod.isDue(stat(over), now), false);
  check('...until the snooze runs out', tone({ ...over, snoozeUntil: now - DAY }), 'crit');
}

/* ------------------------------------------------------------ the drawing */

const tile = codeOnly(read('src', 'components', 'stock-tile.tsx'));
const row = codeOnly(read('src', 'app', '(tabs)', 'pantry.tsx'));
const shelves = codeOnly(read('src', 'app', 'food.tsx'));

// "The red colour is bothering me": not the tile, not the words beside it.
check('the tile is never red', /colors\.crit/.test(tile), false);
check('...and nor is anything on the row', /colors\.crit/.test(row), false);

// "The item photos are not completely fitting in the frame", and then the same
// of the jars. The colour is the tile itself, so nothing can stop short of it.
check('the colour is the tile itself', /styles\.tile, \{ backgroundColor: fill \}/.test(tile), true);
check('...with nothing laid inside or around it', /absolute|height: `|borderWidth/.test(tile), false);

// Nothing bought yet: neither the green of plenty nor the yellow of running out.
check('learning wears the aisle colour, not a verdict', /tone === 'learning'\s*\? aisle\.bg/.test(tile), true);

// A picture of something the words already say.
check('the tile is silent to a screen reader', /accessibilityElementsHidden/.test(tile) && /no-hide-descendants/.test(tile), true);

// Forty rows of a list all easing at once is not a flourish.
check('the tile does not animate', /reanimated|withTiming|withRepeat|Animated\./.test(tile), false);

check(
  'the row leads with the picture',
  /<StockTile tone=\{tone\} name=\{item\.display\} category=\{item\.category\} \/>/.test(row) &&
    row.indexOf('<StockTile') < row.indexOf('styles.nameRow'),
  true,
);
check('the shelves draw the same one, with a lid', /<StockTile\s[^>]*tone=\{stockTone\([^>]*\slid\s*\/>/.test(shelves), true);

/*
 * Both swipes have a way in that is not a swipe. "Add to list" is a button on
 * the row; "Still good" is in the accessibility actions, beside it.
 */
check('adding to a list is a button too', /onPress=\{\(\) => onAddToList\(item\)\}/.test(row), true);
check('...and both swipes are accessibility actions', /name: 'stillGood'/.test(row) && /name: 'addToList'/.test(row), true);

// The way into an item's history, now only from its sheet. Ungated it is a paid
// feature given away from the busiest screen in the app.
{
  const handler = row.slice(row.indexOf('onOpenHistory={'), row.indexOf('onOpenHistory={') + 260);
  check('the ledger button exists', handler.length > 20, true);
  check('...and asks the plus gate first', /if \(locked\) requirePlus\(\);/.test(handler), true);
  check('...before opening anything', /else setLedgerFor\(/.test(handler), true);
}

// Once, from the sheet. It was a second small target on every row as well, and
// a pantry row now has one button on it and it is "add to list".
check('the row carries no second copy of it', (row.match(/onOpenHistory=/g) ?? []).length, 1);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
