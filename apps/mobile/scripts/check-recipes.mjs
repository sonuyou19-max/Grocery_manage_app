/**
 * The recipes somebody keeps: what is stored, what the pages work out from it,
 * and the timers on the stove. Runs the real modules with a pretend phone,
 * server and notification. How the steps are read is check-recipe-steps.
 *
 * Run with `pnpm --filter mobile check:recipes`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const ROOT = join(HERE, '..', '..', '..');
const source = (...p) => readFileSync(join(SRC, ...p), 'utf8');

let failures = 0;
const check = (name, actual, expected = true) => {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a === e) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
};
const settle = () => new Promise((r) => setTimeout(r, 5));

/* ------------------------------------------------- a phone, and a server */

const phone = new Map();
const rung = [];
const unrung = [];
const db = { recipes: [], shopping_lists: [], fails: false };
const from = (table) => ({
  select: () => ({
    eq: async (_c, home) =>
      db.fails ? { data: null, error: {} } : { data: db[table].filter((r) => r.household_id === home), error: null },
  }),
  upsert: async (rows) => {
    if (db.fails) return { error: {} };
    db[table].push(...rows.filter((r) => !db[table].some((x) => x.id === r.id)));
    return { error: null };
  },
});
const FAKE = {
  '@react-native-async-storage/async-storage': {
    __esModule: true,
    default: {
      getItem: async (k) => phone.get(k) ?? null,
      setItem: async (k, v) => void phone.set(k, v),
      removeItem: async (k) => void phone.delete(k),
    },
  },
  '@/lib/supabase': { supabase: { from } },
  '@/lib/monitoring': { reportWriteFailure: () => {} },
  '@/lib/kitchen-timer': {
    ringAt: async (at, title, body) => rung.push({ at, title, body }) && `n${rung.length}`,
    unring: (note) => void unrung.push(note),
    buzz: () => {},
  },
  react: { useEffect() {}, useState: (v) => [v, () => {}], useSyncExternalStore: (_s, get) => get() },
};
const shared = createRequire(join(ROOT, 'packages', 'shared', 'package.json'));
const loaded = new Map();
function load(spec) {
  if (spec === 'zod') return shared('zod');
  if (FAKE[spec]) return FAKE[spec];
  const base = spec === '@korb/shared' ? join(ROOT, 'packages', 'shared', 'src', 'index') : spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec;
  const path = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find((p) => existsSync(p));
  if (!path) return new Proxy({}, { get: () => () => undefined });
  if (loaded.has(path)) return loaded.get(path).exports;
  const mod = { exports: {} };
  loaded.set(path, mod);
  const js = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (s) =>
    load(s.startsWith('.') ? join(dirname(path), s.replace(/\.(ts|js)$/, '')) : s),
  );
  return mod.exports;
}

const book = load('@/lib/recipe-book');
const pantry = load('@/lib/pantry-intel');
const NOW = Date.parse('2026-06-10T18:00:00Z');
const DAY = 864e5;

const SOUP = {
  name: 'Tomato soup',
  servings: 2,
  minutes: 30,
  sourceUrl: 'https://kitchen.example/soup',
  items: [
    { name: 'Tomatoes', quantity: 500, unit: 'g' },
    { name: 'Onion', quantity: 1, unit: 'pcs' },
    { name: 'Olive oil', quantity: 30, unit: 'ml' },
  ],
  steps: [
    { text: 'Fry the onion for 5 minutes.', uses: [1, 2], timers: [{ at: 18, len: 9, seconds: 300 }] },
    { text: 'Add the tomatoes, a little more oil and simmer.', uses: [0, 2], timers: [] },
  ],
  ownWords: false,
};
const saved = (over = {}) => ({ ...SOUP, id: 'soup', createdAt: NOW, ...over });

/* ------------------------------------------------- what the database takes */

const sql = readFileSync(join(ROOT, 'supabase', 'migrations', '0053_recipes.sql'), 'utf8');
const limit = (re) => Number(re.exec(sql)?.[1]);
const wild = book.tidyDraft({
  name: `  ${'Soup '.repeat(60)}`, servings: 400, minutes: 1.4, sourceUrl: 'javascript:alert(1)', items: [{ name: ' ' }, { name: 'Egg', quantity: -1, unit: 'cup' }],
  steps: [{ text: 'Beat the egg.', uses: [0, 7, 'x'], timers: [{ at: 9, len: 99, seconds: 60 }, { at: 0, len: 4, seconds: 1e6 }] }, { text: ' ' }], ownWords: true,
});
check('a name fits the column', wild.name.length <= limit(/char_length\(name\) between 1 and (\d+)/) && !/^\s|\s$/.test(wild.name));
check('servings and minutes nobody can mean are left out', [wild.servings, wild.minutes], [null, 1]);
check('only a web address is kept as a link', wild.sourceUrl, null);
check('an ingredient without a name goes, a strange amount too', wild.items, [{ name: 'Egg', quantity: null, unit: null }]);
check('a step keeps no place or time that is not there', wild.steps, [{ text: 'Beat the egg.', uses: [0], timers: [] }]);
check('steps that are nothing are none', [book.asSteps([], 3), book.asSteps('x', 3), book.asSteps([{ text: '' }], 3)], [null, null, null]);

const row = book.toRow(saved(), 'home');
const sorted = (o) => Object.entries(o).sort(([a], [b]) => a.localeCompare(b));
check('there and back it is the same recipe', sorted(book.fromRow({ ...row, created_at: new Date(NOW).toISOString() })), sorted(saved()));
const columns = book.RECIPE_COLUMNS.split(', ');
check('every column it asks for exists', columns.filter((c) => !new RegExp(`^  ${c} `, 'm').test(sql)), []);
check('...and everything it writes', Object.keys(row).filter((c) => !new RegExp(`^  ${c} `, 'm').test(sql)), []);
check('what the website said in full is not among them', Object.keys(row).some((c) => /method|text|body/.test(c)), false);

/* ------------------------------------------------------ the same one again */

check('a link is named by its site', ['https://www.kitchen.example/a', 'http://a.example', 'ftp://x.example', 'soup'].map(book.siteOf), ['kitchen.example', 'a.example', null, null]);
check('a link loses what a newsletter added', book.cleanLink('https://k.example/soup?utm_source=mail&id=7&fbclid=9#step2'), 'https://k.example/soup?id=7');
const old = saved({ name: 'Grandma’s soup' });
check('the same page is the same recipe', book.savedBefore([old], { ...SOUP, sourceUrl: 'http://www.kitchen.example/soup/?utm_medium=x' })?.id, 'soup');
check('another page with the same name is another recipe', book.savedBefore([old], { ...SOUP, name: old.name, sourceUrl: 'https://other.example/soup' }) === undefined);
const pasted = saved({ sourceUrl: null });
check('the same text pasted twice is one recipe', book.savedBefore([pasted], { ...SOUP, sourceUrl: null })?.id, 'soup');
check('the same name with other ingredients is two', book.savedBefore([pasted], { ...SOUP, sourceUrl: null, items: SOUP.items.slice(1) }) === undefined);
check('read again it keeps its name and its steps', (({ name, steps }) => [name, steps?.length])(book.readAgain(old, { ...SOUP, steps: null })), ['Grandma’s soup', 2]);
check('...but not steps that point at other ingredients', book.readAgain(old, { ...SOUP, steps: null, items: SOUP.items.slice(1) }).steps, null);

/* -------------------------------------------------------- what is at home */

const stat = (key, over = {}) => ({ key, name: key, category: 'fruit_veg', intervalDays: 10, sampleCount: 5, lastPurchasedAt: NOW - DAY, snoozeUntil: null, archivedAt: null, ...over });
const stats = (...list) => Object.fromEntries(list.map((s) => [s.key, s]));
const kitchen = stats(stat('tomatoes'), stat('olive oil', { lastPurchasedAt: NOW - 30 * DAY }));
const names = (rows) => rows.map((r) => r.name);
const here = book.atHome(SOUP, kitchen, NOW);
check('bought yesterday is at home', names(here.home), ['Tomatoes']);
check('never bought, or long ago, is to buy', names(here.buy), ['Onion', 'Olive oil']);
const used = pantry.applyUsedUp(kitchen, ['tomatoes', 'unknown'], NOW);
check('used up is no longer at home', names(book.atHome(SOUP, used, NOW).home), []);
check('...it is due at once', [pantry.isDue(used.tomatoes, NOW), pantry.lifeRemaining(used.tomatoes, NOW)], [true, 0]);
check('...and nothing appears that was never bought', Object.keys(used).sort(), ['olive oil', 'tomatoes']);
check('bought again it is there again', pantry.isEmpty({ ...used.tomatoes, lastPurchasedAt: NOW + 1000 }), false);
check('"still good" takes it back', pantry.isEmpty(pantry.applyStillGood(used, 'tomatoes', NOW).tomatoes), false);

/* --------------------------------------------------------- how much goes in */

const amount = (n, unit) => `${n} ${unit}`;
const cook = (quantity, unit, factor) => book.cookAmount({ quantity, unit }, factor, amount);
check('for four instead of two', [book.factorFor(SOUP, 4), book.factorFor({ servings: null }, 4), book.factorFor(SOUP, null)], [2, 1, 1]);
check('weights follow', [cook(500, 'g', 2), cook(null, null, 2)], ['1000 g', null]);
check('half an onion stays half at the stove', [cook(1, 'pcs', 0.5), cook(1, 'pcs', 1.5), cook(3, null, 1 / 3), cook(1, 'pcs', 4 / 3), cook(1, 'pcs', 0.05)], ['½', '1½', '1', '1⅓', '¼']);
const beside = (i) => book.usesOf(SOUP, i).map((u) => `${u.item.name}${u.all.length ? '' : '?'}`);
check('an ingredient used twice shows no full amount', [beside(0), beside(1), beside(9)], [['Onion', 'Olive oil?'], ['Tomatoes', 'Olive oil?'], []]);

const said = (n, word, from) => ({ n, word, ...(from ? { from } : {}) });
const line = (name, ...parts) => ({ name, quantity: null, unit: null, said: parts });
const tell = (it, factor = 1) => book.cookAmount(book.asItems([it])[0], factor, amount);
check('spoons and cloves are told as written', [line('Cumin', said(1.5, 'tsp')), line('Garlic', said(3, 'cloves', 2)), line('Sugar', said(null, 'pinch')), line('Onion', said(0.5, 'cup'), said(4, 'tbsp'))].map((it) => tell(it)), ['1½ tsp', '2–3 cloves', 'pinch', '½ cup + 4 tbsp']);
check('the spoon outranks the millilitres to buy', tell({ name: 'Oil', quantity: 30, unit: 'ml', said: [said(2, 'EL')] }), '2 EL');
check('for more and for fewer, with the word for it', [tell(line('a', said(2, 'cloves')), 0.5), tell(line('a', said(1, 'Zehe')), 2), tell(line('a', said(1, 'gousse')), 1.5), tell(line('a', said(1, 'spicchio')), 3), tell(line('a', said(1, 'łyżeczka')), 5), tell(line('a', said(1, 'łyżeczka')), 3), tell(line('a', said(2, 'cuillères à soupe')), 0.5), tell(line('a', said(3, 'blobs')), 2)], ['1 clove', '2 Zehen', '1½ gousse', '3 spicchi', '5 łyżeczek', '3 łyżeczki', '1 cuillère à soupe', '6 blobs']);
check('grams too small to buy are weighed', [tell(line('Yeast', said(7, 'g'))), tell(line('Yeast', said(7, 'g')), 0.5)], ['7 g', '3.5 g']);
check('never nothing', tell(line('Cayenne', said(0.25, 'tsp')), 0.25), '⅛ tsp');
const TWICE = {
  items: book.asItems([line('Garam masala', said(0.5, 'tsp')), { name: 'Chicken', quantity: 500, unit: 'g' }, line('garam masala', said(1.5, 'tsp', 1)), { name: 'Butter', quantity: 50, unit: 'g' }, line('Butter', said(1, 'tbsp')), { name: 'Chicken', quantity: 1, unit: 'kg' }]),
  steps: [{ text: 'a', uses: [0, 1], timers: [] }, { text: 'b', uses: [2, 3, 4], timers: [] }],
};
const all = (key) => book.cookAmounts(book.linesOf(TWICE, key), 1, amount);
check('listed twice, both together', [all('garam masala'), all('butter'), all('chicken'), all('salt')], ['1½–2 tsp', '50 g + 1 tbsp', '1.5 kg', null]);
const at = (i) => book.usesOf(TWICE, i).map((u) => `${u.item.name} ${book.cookAmounts(u.all, 1, amount)}`);
check('...and each at its own step', [at(0), at(1)], [['Garam masala ½ tsp', 'Chicken 500 g'], ['garam masala 1–1½ tsp', 'Butter 50 g + 1 tbsp']]);
check('nonsense from anywhere is dropped', book.asItems([{ name: 'x', said: [{ n: -1 }, null, { n: 'two', word: '' }, 7] }, { name: 'y', said: 'lots' }]), [{ name: 'x', quantity: null, unit: null }, { name: 'y', quantity: null, unit: null }]);
{
  // The database takes 20000 bytes of ingredients, and the reader at most 60 lines.
  const most = book.asItems(Array.from({ length: 60 }, () => ({ name: 'ó'.repeat(60), quantity: 1234.5, unit: 'pcs', shelf: 'tinned', said: [{ n: 1.333, from: 1.25, word: 'cuillères à soupe' }] })));
  const text = JSON.stringify(most).replaceAll('":', '": ').replaceAll(',"', ', "').replaceAll('},{', '}, {');
  check('the longest recipe still fits', most.length === 60 && Buffer.byteLength(text) < 20000, true);
}
check('it survives the way to the server and back', book.fromRow({ ...book.toRow({ ...SOUP, id: 'q', items: TWICE.items, createdAt: 0 }, 'h'), created_at: '' }).items, TWICE.items);
const words = (key, o) => `${o.count}${key === 'recipes.hours' ? 'h' : 'm'}`;
check('hours are hours', [35, 60, 75, 775, 1440].map((m) => book.timeWords(m, words)), ['35m', '1h', '1h 15m', '12h 55m', '24h']);
const bits = book.bitsOf(SOUP.steps[0]);
check('the time is marked where it stands', bits.filter((b) => b.mark).map((b) => b.text), ['5 minutes']);
check('...and no word is lost', bits.map((b) => b.text).join(''), SOUP.steps[0].text);
check('two times on one spot are marked once', book.bitsOf({ text: 'Bake 10 minutes', timers: [{ at: 5, len: 10, seconds: 600 }, { at: 5, len: 2, seconds: 600 }] }).length, 2);

/* ------------------------------------------------------------- finding them */

const pie = saved({ id: 'pie', name: 'Apple pie', items: [{ name: 'Apples', quantity: 4, unit: 'pcs' }] });
check('found by name and by ingredient', [book.findRecipes([saved(), pie], 'PIE'), book.findRecipes([saved(), pie], 'onion'), book.findRecipes([saved(), pie], ' ')].map((l) => l.length), [1, 1, 2]);
check('the pictures leave out what is in every dish', book.pinsOf({ items: [{ name: 'Salt' }, { name: 'Olive oil' }, { name: 'Tomatoes' }, { name: 'Onion' }, { name: 'Garlic' }] }).some((s) => /salt|oil/.test(s)), false);

/* --------------------------------------------------------- after the meal */

const bought = (key, quantity, unit, packs = 1, at = NOW - DAY) => ({ key, name: key, quantity, unit, packs, at });
const rows = load('@/lib/recipe').reviewRows(SOUP.items, kitchen, NOW);
const empty = (factor, ...log) => book.probablyEmpty(rows, factor, kitchen, log, NOW);
check('all of the pack went in', empty(1, bought('tomatoes', 0.5, 'kg')), ['tomatoes']);
check('a third of it did not', empty(1, bought('tomatoes', 1.5, 'kg')), []);
check('...but for six people it did', empty(3, bought('tomatoes', 1.5, 'kg')), ['tomatoes']);
check('two packs count as two', empty(1, bought('tomatoes', 500, 'g', 2)), []);
check('pieces are not compared with grams, and nothing is guessed', [empty(1, bought('tomatoes', 4, 'pcs')), empty(1, bought('tomatoes', null, null)), empty(1)], [[], [], []]);

/* ------------------------------------------------------------- on the stove */

phone.set('korb.cooking.v1', JSON.stringify({
  old: { recipeId: 'old', servings: 2, step: 1, touchedAt: Date.now() - 9 * 36e5, timers: [] },
  roast: { recipeId: 'roast', servings: 4, step: 2, touchedAt: Date.now() - 36e5, timers: [] },
}));
const stove = load('@/store/cooking');
await settle();
const says = { title: 'Time’s up', body: 'Soup' };
check('after a restart it goes on, and yesterday is forgotten', Object.keys(stove.useKitchen()), ['roast']);
stove.startCooking('soup', 4);
stove.goToStep('soup', 1);
stove.startCooking('soup', 4);
check('going back to it goes on at its step', stove.useCooking('soup').step, 1);
stove.startCooking('soup', 6, 0);
check('...unless a step was picked', [stove.useCooking('soup').step, stove.useCooking('soup').servings], [0, 6]);
stove.startTimer('soup', { step: 0, n: 0, seconds: 300 }, says);
await settle();
const timer = stove.useCooking('soup').timers[0];
check('a timer holds the moment it ends', Math.round((timer.endsAt - Date.now()) / 1000), 300);
check('...and rings then', [rung[0].at === timer.endsAt, timer.note], [true, 'n1']);
stove.goToStep('soup', 1);
check('it runs on at the next step', stove.useCooking('soup').timers.length, 1);
stove.startTimer('soup', { step: 0, n: 0, seconds: 60 }, says);
await settle();
check('started again there is one, and the first does not ring', [stove.useCooking('soup').timers.length, unrung], [1, ['n1']]);
check('it is written down for a restart', JSON.parse(phone.get('korb.cooking.v1')).soup.timers.length, 1);
stove.stopTimer('soup', 0, 0);
check('stopped it does not ring', [stove.useCooking('soup').timers.length, unrung.at(-1)], [0, 'n2']);
stove.startTimer('soup', { step: 0, n: 0, seconds: 60 }, says);
stove.stopTimer('soup', 0, 0);
await settle();
check('stopped while the phone still asked, it does not ring either', unrung.at(-1), 'n3');
stove.startTimer('soup', { step: 0, n: 0, seconds: 60 }, says);
await settle();
stove.endCooking('soup');
check('dinner is ready: silence, and the other pan stays', [unrung.at(-1), Object.keys(stove.useKitchen())], ['n4', ['roast']]);
stove.forgetCooking();
await settle();
check('signed out: nothing on the stove, nothing written', [Object.keys(stove.useKitchen()), phone.has('korb.cooking.v1')], [[], false]);
phone.set('korb.cooking.v1', '{}');
stove.forgetCooking();
await settle();
check('...also when nothing was cooking', phone.has('korb.cooking.v1'), false);
check('times read like a clock', [300, 3900, 0.4, -3, 59.2].map(stove.clockText), ['5:00', '1:05:00', '0:01', '0:00', '1:00']);
check('damaged notes about cooking are nothing', [stove.stillWarm(null, 0), stove.stillWarm({ a: null, b: { recipeId: 'x', timers: [] } }, 0)], [{}, {}]);

/* --------------------------------------------- taken along into a household */

const { carryRecipes } = load('@/lib/recipe-carry');
const guest = (...ids) => {
  phone.clear();
  db.recipes = [];
  db.shopping_lists = [];
  db.fails = false;
  phone.set('korb.recipes.v1', JSON.stringify(ids.map((id) => saved({ id }))));
};
guest('a', 'b');
await carryRecipes('home');
check('a guest’s recipes come along', db.recipes.map((r) => [r.id, r.household_id]), [['a', 'home'], ['b', 'home']]);
check('...and sign-out knows the cloud has them', JSON.parse(phone.get('korb.recipes.uploaded.v1')), ['a', 'b']);
await carryRecipes('home');
check('...once', db.recipes.length, 2);
guest('a');
db.shopping_lists = [{ id: 'theirs', household_id: 'home' }];
await carryRecipes('home');
check('not into a home that is somebody else’s', [db.recipes.length, phone.has('korb.recipes.uploaded.v1')], [0, false]);
guest('a');
db.shopping_lists = [{ id: 'mine', household_id: 'home' }];
phone.set('korb.lists.v2', JSON.stringify([{ id: 'mine' }]));
await carryRecipes('home');
check('the lists that came along are not somebody else’s', db.recipes.length, 1);
guest('a');
db.fails = true;
await carryRecipes('home');
check('without signal it is tried again later', phone.has('korb.recipes.migrated.v1'), false);

/* --------------------------------------------------------------- the wiring */

const page = source('app', 'recipes', '[id].tsx');
check('the note about the AI is not under somebody’s own words', /!recipe\.ownWords && \(\s*<Text[^>]*>\{t\('recipes\.aiShort'/.test(page));
check('deleting a recipe stops its timers', /endCooking\(/.test(page));
check('the kitchen page keeps the screen on', /useKeepAwake\(/.test(source('app', 'recipes', 'cook.tsx')));
const stock = source('store', 'pantry-intel.tsx');
check('"used up" is read and written for the household', (stock.match(/emptied_at/g) ?? []).length >= 3 && /emptied_at timestamptz/.test(sql));
const lists = source('store', 'groceries.tsx');
check('recipes arrive before the lists made from them', lists.indexOf('carryRecipes(') > 0);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
