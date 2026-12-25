#!/usr/bin/env node
/**
 * When a tip may show.
 *
 * "Swipe to delete" covered a new user's very first list at the moment they
 * reached for "Add item". It now lets one start of the app go by. Run against
 * the real file, with a pretend phone whose storage survives a restart.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
let failures = 0;
const check = (what, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(ok ? `ok   ${what}` : `FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const source = readFileSync(join(SRC, 'lib', 'coach-marks.ts'), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

const phone = new Map();
const storage = {
  getItem: async (k) => phone.get(k) ?? null,
  setItem: async (k, v) => void phone.set(k, v),
};
/** One start of the app. `open` is a screen with something to point at. */
const start = async () => {
  let effect = null;
  const react = {
    useState: (v) => [v, () => {}],
    useRef: (v) => ({ current: v }),
    useEffect: (fn) => (effect = fn),
  };
  const need = (name) =>
    name === 'react' ? react : name === 'react-native' ? { View: null } : { __esModule: true, default: storage };
  const m = { exports: {} };
  new Function('require', 'exports', 'module', js)(need, m.exports, m);
  await m.exports.hydrateCoachMarks();
  const open = async (id, ready = true) => {
    const tip = m.exports.useCoachMark(id, ready, { current: null });
    const stop = effect();
    stop?.();
    await new Promise((r) => setTimeout(r, 0));
    return { shows: typeof stop === 'function', ...tip };
  };
  return { ...m.exports, open };
};

let app = await start();
check('nothing to delete yet, nothing to teach', (await app.open('listSwipeDelete', false)).shows, false);
check('the first list has no tip on it', (await app.open('listSwipeDelete')).shows, false);
check('...nor the second time that day', (await app.open('listSwipeDelete')).shows, false);
check('a tip that does not wait shows at once', (await app.open('pantrySwipe')).shows, true);
app = await start();
const tip = await app.open('listSwipeDelete');
check('the next start of the app has it', tip.shows, true);
tip.dismiss();
check('once', (await app.open('listSwipeDelete')).shows, false);
app = await start();
check('...ever', (await app.open('listSwipeDelete')).shows, false);

phone.clear();
app = await start();
await app.open('listSwipeDelete', false);
app = await start();
check('a start without a list does not count', (await app.open('listSwipeDelete')).shows, false);

await app.resetCoachMarks();
check('asking for the tips again brings it at once', (await app.open('listSwipeDelete')).shows, true);
await app.dismissAllCoachMarks();
app = await start();
check('skipping them all skips this one too', (await app.open('listSwipeDelete')).shows, false);

// And never over somebody typing or in a sheet.
const list = readFileSync(join(SRC, 'app', 'list', '[id].tsx'), 'utf8');
check('the list waits until nobody is adding',
  /const idle = focused && !adding && !quickAdd && !pickingSource && sheetItemId == null;/.test(list) &&
    /useCoachMark\("listSwipeDelete", firstOpenId != null && idle, coachRef\)/.test(list), true);

console.log(failures ? `\n${failures} FAILURE(S)` : '\nall good');
process.exit(failures ? 1 : 0);
