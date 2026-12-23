/**
 * Press-feedback check — every button answers the finger on the way down, and a
 * tap redraws only what it changed.
 *
 * ---------------------------------------------------------------------------
 * Why this needs a guard
 * ---------------------------------------------------------------------------
 *
 * Both halves were reported together: "the app responsiveness to touch is slow,
 * I have to stop after clicking for say 0.3 second". react-native's Pressable
 * draws nothing when touched, and importing it is what an editor offers first,
 * so without this the next screen brings the dead buttons back one at a time.
 *
 * The other half is quieter still. A list screen whose rows are not memoised, or
 * a tab that keeps redrawing behind the one you are on, looks identical and is
 * simply slower, by a little more with every item in the household.
 *
 * Run with `pnpm --filter mobile check:press-feedback`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');

let failures = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return console.log(`ok   ${what}`);
  failures += 1;
  console.log(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};
const read = (...p) => readFileSync(join(src, ...p), 'utf8');
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx$/.test(name) ? [path] : [];
  });

/* -------------------------------------------------------- one Pressable */

// pressable.tsx wraps it. press-scale.tsx has its own answer to a touch, and
// error-boundary.tsx must not depend on anything that could be what broke.
const ALLOWED = ['components/error-boundary.tsx', 'components/press-scale.tsx', 'components/pressable.tsx'];
const stock = walk(src)
  .filter((file) => /import\s*\{[^}]*\bPressable\b[^}]*\}\s*from\s*['"]react-native['"]/.test(readFileSync(file, 'utf8')))
  .map((file) => relative(src, file).split('\\').join('/'))
  .sort();
check('only the wrapper imports react-native\'s Pressable', stock, ALLOWED);
check('the wrapper shows a touch', /state\.pressed && styles\.pressed/.test(read('components', 'pressable.tsx')), true);

/* ------------------------------------- one row changes, one row redraws */

for (const [file, row] of [
  ['app/list/[id].tsx', 'SwipeableItemRow'],
  ['app/(tabs)/pantry.tsx', 'PantrySwipeRow'],
  ['app/shop/[id].tsx', 'ShopRow'],
]) {
  const text = read(file);
  check(`${row} is memoised`, new RegExp(`const ${row} = memo\\(`).test(text) && /\bsameRow,?\s*\)/.test(text), true);
}

/* --------------------------- the screens behind this one hold still */

for (const file of [
  'app/(tabs)/index.tsx',
  'app/(tabs)/pantry.tsx',
  'app/(tabs)/insights.tsx',
  'app/(tabs)/settings.tsx',
  'app/list/[id].tsx',
]) {
  check(`${file} is held still while it is hidden`, /<HoldStill>/.test(read(file)), true);
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
