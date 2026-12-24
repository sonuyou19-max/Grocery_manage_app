/**
 * Stock-bar check — the gauge on every pantry row.
 *
 * Two halves, and they guard different failure modes.
 *
 * The GEOMETRY half runs stockGeometry against a table. Its job is the thing
 * the old bar got wrong: an item past its interval must keep reporting how far
 * past, and an item with no history must report nothing at all rather than
 * reporting "full". Both are silent in the UI — a wrong bar still draws — so
 * arithmetic is the only place they can be caught.
 *
 * The DRAWING half reads the component's source, because the properties that
 * make this a scale rather than a decoration are structural and cannot be
 * observed from the outside: that the gradient is sized against the track and
 * not against the fill, that the marker is drawn separately from it, and that
 * the notch's position comes from the same constant the geometry divides by.
 * Break any of those and it still renders a pretty striped bar that means
 * nothing.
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

const geo = (over) => mod.stockGeometry(stat(over), now);

/* ------------------------------------------------------------- the scale */

check('the track spans one and a half times the wait', mod.OVERDUE_ROOM, 0.5);
check('due sits two thirds along it', Math.round(mod.DUE_MARK * 1000) / 1000, 0.667);

/*
 * dairy_eggs defaults to 7 days and an item comes due at 90% of that, so the
 * marker travels 6.3 days to reach the notch — not 7. The whole point of the
 * numbers below is that they are dueAt's numbers, not the interval's.
 */
const DUE_DAYS = 6.3;

/* --------------------------------------------------------- the readings */

// Just bought: at the left end, nothing elapsed, comfortable.
check('just bought sits at the start', geo({ lastPurchasedAt: now }), {
  tone: 'ok',
  position: 0,
  progress: 0,
  overdue: false,
});

check(
  'half the wait is a third along',
  Math.round(geo({ lastPurchasedAt: now - DUE_DAYS / 2 * DAY }).position * 1000) / 1000,
  0.333,
);

/*
 * THE ONE THAT WAS WRONG, and the reason for all of this.
 *
 * The marker and the words sit on the same row six millimetres apart. If the
 * notch is not exactly where the label flips to "Due now", the row states two
 * different things about one item and the reader cannot tell which half to
 * believe. So this is asserted against statusLabel itself rather than against a
 * number copied out of it.
 */
{
  const due = stat({ lastPurchasedAt: now - DUE_DAYS * DAY });
  const g = mod.stockGeometry(due, now);
  check('the marker lands on the notch...', Math.round(g.position * 1000) / 1000, 0.667);
  check('...on the exact day the words say Due now', mod.statusLabel(due, now, (k) => k), 'status.dueNow');
  check('...and the geometry agrees it is due', g.overdue, mod.isDue(due, now));
}

// Genuinely late: past the notch, and travelling.
{
  const late = geo({ lastPurchasedAt: now - 8 * DAY });
  const later = geo({ lastPurchasedAt: now - 9 * DAY });
  check('a day and a half over is past the notch', late.position > mod.DUE_MARK, true);
  check('...and says so', late.overdue, true);
  check('...and being later still reads differently', later.position > late.position, true);
}

/*
 * THE REPORTED BUG.
 *
 * An item bought four months ago and snoozed is NOT overdue — the household
 * said so. The bar measured elapsed time against the raw interval, which knows
 * nothing about a snooze, so it pinned the marker hard against the end of the
 * track while the label beside it read "~3 days left". Long gone and not yet,
 * on the same row.
 */
{
  const snoozed = stat({
    lastPurchasedAt: now - 120 * DAY,
    snoozeUntil: now + 3 * DAY,
  });
  const g = mod.stockGeometry(snoozed, now);
  check('a snoozed item is not drawn as overdue', g.overdue, false);
  check('...its marker stops short of the notch', g.position < mod.DUE_MARK, true);
  check('...matching the words beside it', mod.statusLabel(snoozed, now, (k) => k), 'status.daysLeft');
  check('...and matching isDue, which is the app’s own answer', g.overdue, mod.isDue(snoozed, now));
  /*
   * What the old basis said about the very same item, kept as the record of
   * what was actually wrong: nothing left at all, which is what pinned the
   * marker while the label counted down.
   */
  check('the raw interval still calls it empty', mod.lifeRemaining(snoozed, now), 0);
}

// Past the end of the track it pins rather than running off.
check('far overdue pins at the end', geo({ lastPurchasedAt: now - 90 * DAY }).position, 1);

// A future timestamp — a misread receipt, a wrong phone clock — must not push
// the marker off the left.
check('a future purchase does not go negative', geo({ lastPurchasedAt: now + 5 * DAY }).position, 0);

/* ------------------------------------------------------ the learning case */

check('no history reports no reading at all', geo({ lastPurchasedAt: 0 }), {
  tone: 'learning',
  position: null,
  progress: null,
  overdue: false,
});
check(
  'and lifeRemaining still says "full", which is why position is null',
  mod.lifeRemaining(stat({ lastPurchasedAt: 0 }), now),
  1,
);

/* ------------------------------------------------------------ the tones */

/*
 * The colour deliberately stays on the SECTION's clock, not the label's — see
 * the note in stockGeometry. It answers "should I flag this", which is the
 * question the heading above the row is already answering, so these boundaries
 * are the interval's and not dueAt's.
 */
check('comfortable', geo({ lastPurchasedAt: now - 3 * DAY }).tone, 'ok');
check('past LOW_THRESHOLD is low', geo({ lastPurchasedAt: now - 5 * DAY }).tone, 'low');
check('past CRIT_THRESHOLD is critical', geo({ lastPurchasedAt: now - 6.5 * DAY }).tone, 'crit');
check('the low boundary is the one the pantry sections use', mod.LOW_THRESHOLD, 0.35);
check(
  'the tone is read through lifeRemaining, not re-derived',
  /const left = lifeRemaining\(stat, now\);/.test(codeOnly(read('src', 'lib', 'pantry-intel.ts'))),
  true,
);
check(
  'and the position through dueAt',
  /const span = dueAt\(stat\) - stat\.lastPurchasedAt;/.test(codeOnly(read('src', 'lib', 'pantry-intel.ts'))),
  true,
);

/* ----------------------------------------------------------- the drawing */

/*
 * The geometry above used to be drawn as a gauge — a track, a washed fill, a
 * marker and a notch. On the shelves of app/food it is a jar with a lid now
 * (components/stock-jar) and on a pantry row a plain tile (stock-tile). What these
 * assertions protect is the pair of complaints that shaped both drawings:
 * "the red colour is bothering me", and a full-looking bar beside "Due now".
 */
const jar = codeOnly(read('src', 'components', 'stock-jar.tsx'));
const tile = codeOnly(read('src', 'components', 'stock-tile.tsx'));
const row = codeOnly(read('src', 'app', '(tabs)', 'pantry.tsx'));

// No red anywhere a pantry row is drawn: not the jar, not the words beside it.
check('the jar is never red', /colors\.crit/.test(jar), false);
check('...and nor is the tile', /colors\.crit/.test(tile), false);
check('...or anything else on the row', /colors\.crit/.test(row), false);
check('the jar paints no gradient', /LinearGradient|linear-gradient/.test(jar), false);

// Empty has to mean the same thing "due" does, so the level is measured against
// the geometry's own mark rather than a second literal that could drift from it.
check(
  'the level is measured against DUE_MARK',
  /1 - Math\.min\(geo\.position \/ DUE_MARK, 1\)/.test(jar),
  true,
);
check(
  '...imported rather than re-typed',
  /import\s*\{[^}]*\bDUE_MARK\b[^}]*\}\s*from '@\/lib\/pantry-intel'/.test(jar),
  true,
);
check('a due item is an EMPTY jar, not a nearly empty one', /left <= 0 \? 0 : Math\.max\(left, MIN_LEVEL\)/.test(jar), true);
check('the contents are drawn to that level', /height: `\$\{level \* 100\}%`/.test(jar), true);

// Learning has no reading, so it must not be given one of the two that mean
// something: neither the green of plenty nor the yellow of running out.
check('learning wears the aisle colour, not a verdict', /learning \? aisle\.bg :/.test(jar), true);

// A picture of a number the row already says in words.
check('the jar is silent to a screen reader', /accessibilityElementsHidden/.test(jar) && /no-hide-descendants/.test(jar), true);

/*
 * Nothing on this component may animate. Forty rows of a list all easing at
 * once is not a flourish, and the value moves on the scale of days.
 */
check('the jar does not animate', /reanimated|withTiming|withRepeat|Animated\./.test(jar), false);

/* ---------------------------------------------------------------- the row */

check(
  'the row leads with the picture',
  /<StockTile tone=\{geo\.tone\} name=\{item\.display\} category=\{item\.category\} \/>/.test(row) &&
    row.indexOf('<StockTile') < row.indexOf('styles.nameRow'),
  true,
);
// Reported as "the item photos are not completely fitting in the frame". The
// colour is the tile itself, so there is nothing that could stop short of it.
check('its colour reaches every edge', /absolute|height: `|borderWidth/.test(tile), false);
check('the tile is silent to a screen reader', /accessibilityElementsHidden/.test(tile) && /no-hide-descendants/.test(tile), true);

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
