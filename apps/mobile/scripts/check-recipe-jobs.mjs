/**
 * A recipe is read to its end, whatever the phone does meanwhile.
 *
 * The real reader and the real waiting list of the app, put together: only the
 * AI, the web page and the database table are pretended. The phone is put away
 * and closed in the middle, loses its signal, and comes back.
 *
 * Run with `pnpm --filter mobile check:recipe-jobs`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { COOKED } from './recipes/steps.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const ROOT = join(HERE, '..', '..', '..');
const FUNCTIONS = join(ROOT, 'supabase', 'functions');

let failures = 0;
const check = (name, actual, expected = true) => {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a === e) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
};
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms = 2000) => {
  const end = Date.now() + ms;
  while (!test() && Date.now() < end) await tick(2);
  return Boolean(test());
};

/** `stubs` by the name a file imports, `alias` for the app's own `@/`. */
function loader(stubs) {
  const loaded = new Map();
  const load = (path) => {
    const file = [path, `${path}.ts`, join(path, 'index.ts')].find((p) => existsSync(p) && p.endsWith('.ts'));
    if (!file) return new Proxy({}, { get: () => () => undefined });
    if (loaded.has(file)) return loaded.get(file).exports;
    const mod = { exports: {} };
    loaded.set(file, mod);
    const js = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    new Function('module', 'exports', 'require', js)(mod, mod.exports, (s) => {
      if (stubs[s]) return { __esModule: true, ...stubs[s] };
      if (s === 'zod') return createRequire(join(ROOT, 'packages', 'shared', 'package.json'))('zod');
      if (s === '@korb/shared') return load(join(ROOT, 'packages', 'shared', 'src', 'index.ts'));
      if (s.startsWith('@/')) return load(join(SRC, s.slice(2)));
      return load(resolve(dirname(file), s));
    });
    return mod.exports;
  };
  return load;
}

/* ------------------------------------------------------------- the server */

const cooked = COOKED.en;
const PAGE = `<script type="application/ld+json">${JSON.stringify({
  '@type': 'Recipe',
  name: 'Soup',
  recipeYield: '4',
  totalTime: 'PT50M',
  recipeIngredient: cooked.names.map((n) => `200 g ${n}`),
  recipeInstructions: cooked.was.map((text) => ({ '@type': 'HowToStep', text })),
})}</script>`;
const LINK = 'https://kitchen.example/soup';
let page = PAGE;

/** The table, as far as the reader uses it. */
const table = new Map();
const database = {
  from: () => ({
    select: () => {
      const want = {};
      const q = { eq: (c, v) => ((want[c] = v), q), maybeSingle: async () => ({ data: table.get(`${want.caller} ${want.key}`) ?? null, error: null }) };
      return q;
    },
    upsert: async (row) => (table.set(`${row.caller} ${row.key}`, { created_at: row.updated_at, ...structuredClone(row) }), { error: null }),
    delete: () => ({ lt: async (_c, cut) => [...table].forEach(([k, r]) => r.created_at < cut && table.delete(k)) }),
  }),
};

/** What the AI was asked, and what holds its answer back. */
const asked = [];
let slow = null;
/** Only the AI is slow: the page is open already. */
let onlyAi = false;
let stepsFail = false;
class Reader {
  messages = {
    create: async (ask) => {
      const steps = /shorten the steps/.test(ask.system);
      asked.push(steps ? 'steps' : 'ingredients');
      // Without an answer about the ingredients, code reads them off the lines.
      if (!steps || stepsFail) throw Object.assign(new Error('overloaded'), { status: 529 });
      if (slow) await slow.promise;
      return { content: [{ type: 'text', text: JSON.stringify({ steps: cooked.now.map((text, i) => ({ n: i + 1, text })) }) }], usage: {} };
    },
  };
}
const holdBack = ({ ai = false } = {}) => {
  onlyAi = ai;
  slow = {};
  slow.promise = new Promise((done) => (slow.go = done));
};
const letGo = () => {
  slow?.go();
  slow = null;
};

const purse = {
  callerBucket: (req) => `user:${req.headers.get('authorization') ?? 'nobody'}`,
  reserveBudget: async () => ({ denied: null, charge: (ask) => ask() }),
};
let serve;
const background = [];
globalThis.Deno = { env: { get: () => 'x' }, serve: (fn) => (serve = fn) };
globalThis.EdgeRuntime = { waitUntil: (p) => background.push(p) };
const fn = loader({
  'npm:@anthropic-ai/sdk@0.39.0': { default: Reader },
  'npm:@supabase/supabase-js@2': { createClient: () => database },
  '../_shared/rate-limit.ts': purse,
  './rate-limit.ts': purse,
  '../_shared/safe-fetch.ts': { fetchPage: async () => (onlyAi ? undefined : await slow?.promise, page) },
});
fn(join(FUNCTIONS, 'recipe-import', 'index.ts'));
const reader = serve;
fn(join(FUNCTIONS, 'recipe-steps', 'index.ts'));
const shortener = serve;

const log = console.log;
const request = (body, who = 'me') => new Request('http://x', { method: 'POST', headers: { authorization: who }, body: JSON.stringify(body) });
const ask = async (body, who) => {
  console.log = (line) => (String(line).startsWith('{') ? undefined : log(line));
  const res = await reader(request(body, who));
  return { http: res.status, ...(await res.json()) };
};
const calm = async () => {
  while (background.length) await background.shift();
};
const reset = () => {
  table.clear();
  asked.length = 0;
  page = PAGE;
  stepsFail = false;
};
const theirs = (x) => cooked.was.some((w) => JSON.stringify(x).includes(JSON.stringify(w).slice(1, -1)));
const row = (key, who = 'me') => table.get(`user:${who} recipe:${key}`);
const K = (n) => `key-0000-${n}`;

let got = await ask({ url: LINK });
check('an app from before gets what it always got', [got.items.length, got.method, got.steps, got.more, table.size], [cooked.names.length, cooked.was, undefined, undefined, 0]);
got = await ask({ url: LINK, key: '../../x' });
check('a key that is none is ignored', [got.method.length > 0, table.size], [true, 0]);

reset();
holdBack({ ai: true });
got = await ask({ url: LINK, key: K(1) });
check('the ingredients come at once, and say that there is more', [got.name, got.servings, got.minutes, got.items.length, got.more], ['Soup', 4, 50, cooked.names.length, true]);
await tick(5);
let look = await ask({ key: K(1), look: true });
check('looked at meanwhile, it says the same', [look.items.length, look.more, look.steps], [cooked.names.length, true, undefined]);
letGo();
await calm();
look = await ask({ key: K(1), look: true });
check('at the end the steps are there', [look.steps.map((s) => s.text), look.more], [cooked.now, undefined]);
check('what the website wrote is nowhere: not sent, not filed', [theirs(got), theirs(look), theirs([...table.values()])], [false, false, false]);
const paid = asked.length;
got = await ask({ url: LINK, key: K(1) });
check('sent again, it is not read again', [got.steps.length, asked.length], [cooked.now.length, paid]);
check('somebody else finds nothing under that key', (await ask({ key: K(1), look: true }, 'you')).http, 404);
check('it says that it is a recipe: receipts lie in the same table', [...table.keys()], [`user:me recipe:${K(1)}`]);

reset();
holdBack();
background.length = 0;
const unread = reader(request({ url: LINK, key: K(2) }));
await until(() => background.length > 0);
check('handed over before anything is waited for', background.length, 1);
letGo();
await calm();
check('nobody took the answer, and it is filed all the same', [row(K(2)).status, row(K(2)).result.steps.length], ['done', cooked.now.length]);
await unread;

reset();
page = null;
check('a page that cannot be opened', [(await ask({ url: LINK, key: K(3) })).error, (await calm(), await ask({ key: K(3), look: true }))], ['unreachable', { http: 422, error: 'unreachable' }]);
page = '<p>Nothing to eat here, only a long text about the weather in spring.</p>';
check('a page without a recipe', [(await ask({ url: LINK, key: K(4) })).http, (await calm(), row(K(4)).error)], [503, 'busy']);

reset();
got = await ask({ url: LINK, key: K(5), ingredients: cooked.names });
await calm();
check('only the steps: nothing else is asked or sent', [Object.keys(got), got.steps.length, asked], [['http', 'steps'], cooked.now.length, ['steps']]);
stepsFail = true;
got = await ask({ url: LINK, key: K(6), ingredients: cooked.names });
check('...and later, when the AI is not there', [got.steps, got.busy], [null, true]);

reset();
got = await ask({ text: `Soup\nServes 4\n${cooked.names.map((n) => `200 g ${n}`).join('\n')}\n\nMethod\n1. Fry it.\n2. Eat it.`, key: K(7) });
check('a pasted text comes in one piece, in its own words', [got.more, got.steps.map((s) => s.text)], [undefined, ['Fry it.', 'Eat it.']]);

reset();
table.set(`user:me recipe:${K(8)}`, { status: 'running', result: null, error: null, updated_at: new Date(Date.now() - 60e3).toISOString() });
table.set(`user:me recipe:${K(9)}`, { status: 'running', result: null, error: null, updated_at: new Date(Date.now() - 4 * 60e3).toISOString() });
check('still at it, or lost', [(await ask({ key: K(8), look: true })).http, (await ask({ key: K(9), look: true })).http], [202, 404]);
got = await ask({ url: LINK, key: K(9) });
check('a lost one is read again', got.items.length, cooked.names.length);
await calm();

/* -------------------------------------------------------------- the phone */

const phone = new Map();
let signal = true;
/** A server from before: no keys, no looking, and the steps left to the app. */
let before = false;
/** Whatever is sent gets lost, and only looking works. */
let deaf = false;
const sent = [];
globalThis.fetch = (url, { body, signal: stop }) =>
  new Promise((done, lost) => {
    const say = JSON.parse(body);
    sent.push(url.endsWith('recipe-steps') ? 'shorten' : say.look ? 'look' : say.ingredients ? 'steps' : 'read');
    if (!signal || (deaf && !say.look)) return lost(new TypeError('Network request failed'));
    stop?.addEventListener('abort', () => lost(new Error('aborted')));
    const { key: _key, look: _look, ingredients: _names, ...old } = say;
    const to = url.endsWith('recipe-steps') ? shortener(request(say)) : reader(request(before ? old : say));
    void to.then(done, lost);
  });

const start = () =>
  loader({
    '@react-native-async-storage/async-storage': {
      default: { getItem: async (k) => phone.get(k) ?? null, setItem: async (k, v) => void phone.set(k, v), removeItem: async (k) => void phone.delete(k) },
    },
    '@/lib/supabase': { supabaseUrl: '', aiFunctionHeaders: async () => ({}) },
    react: { useSyncExternalStore: (_s, get) => get() },
  })(join(SRC, 'lib', 'recipe-jobs.ts'));

/** My recipes, and what somebody on the page is told. */
let book = [];
let steps = {};
let news = [];
const hands = {
  keep: (_job, read, watched) => {
    const recipe = { id: `r${book.length}`, name: read.recipe.name, items: read.recipe.items, steps: Array.isArray(read.steps) ? read.steps : null, watched };
    book.push(recipe);
    return recipe;
  },
  fill: (id, _names, said) => (steps[id] = said.map((s) => s.text)),
};
const note = (n) => news.push(n.is === 'steps' ? n.how : n.is === 'failed' ? n.why : `+${n.recipe.name}`);
let jobs = start();
const go = (key) => {
  const stop = new AbortController();
  return { stop: () => stop.abort(), end: jobs.follow(key, hands, stop.signal, 4) };
};
const fresh = async (link = LINK) => {
  await calm();
  jobs.forgetRecipeJobs();
  reset();
  [book, steps, news, signal, before] = [[], {}, [], true, false];
  sent.length = 0;
  return jobs.addRecipeJob({ input: link, home: 'h' }).key;
};

let key = await fresh();
jobs.watchRecipeJob(key, note);
await go(key).end;
check('on the page: first the recipe, then its steps', [news, book.length, book[0].watched, steps.r0], [['+Soup', 'ok'], 1, true, cooked.now]);
check('...and nothing is left to wait for', [jobs.recipeJobs(), await until(() => !phone.has('korb.recipes.waiting.v1'))], [[], true]);
check('the steps point at the names on the phone', asked, ['ingredients', 'steps']);

key = await fresh();
holdBack();
jobs.watchRecipeJob(key, note);
let run = go(key);
await tick(10);
run.stop();
await run.end;
check('put away in the middle: nothing came', [book.length, sent], [0, ['read']]);
letGo();
await calm();
await go(key).end;
check('back again: it is all there, and was paid for once', [news, book.length, steps.r0 ?? book[0].steps.map((s) => s.text), asked, sent], [['+Soup', 'ok'], 1, cooked.now, ['ingredients', 'steps'], ['read', 'look']]);

key = await fresh();
holdBack({ ai: true });
run = go(key);
await until(() => book.length === 1);
run.stop();
await run.end;
letGo();
await calm();
jobs = start();
await tick(5);
check('closed while the steps are read: the app remembers which recipe', jobs.recipeJobs().map((j) => [j.key === key, j.recipe.id, j.recipe.names.length]), [[true, 'r0', cooked.names.length]]);
await go(key).end;
check('...and fills it, without a second recipe', [book.length, steps.r0, asked.length], [1, cooked.now, 2]);

key = await fresh();
signal = false;
run = go(key);
await until(() => sent.length >= 3);
check('no signal and nobody there: it waits', [jobs.recipeJobs()[0].failed, sent.slice(0, 3)], [undefined, ['read', 'look', 'look']]);
signal = true;
await run.end;
check('...and sends it when there is one', [book.length, book[0].watched, jobs.recipeJobs().length], [1, false, 0]);

key = await fresh();
signal = false;
jobs.watchRecipeJob(key, note);
await go(key).end;
check('no signal and somebody is watching: told soon', [news, sent.length, jobs.recipeJobs().length], [['unreachable'], 3, 0]);

key = await fresh();
page = null;
await go(key).end;
check('not to be read, and nobody there: it stays, with the link', jobs.recipeJobs().map((j) => [j.failed, j.input]), [['unreachable', LINK]]);
page = PAGE;
const second = jobs.addRecipeJob({ input: LINK, home: 'h' }).key;
check('tried again, there is one of them', [jobs.recipeJobs().length, second === key], [1, false]);
await go(second).end;
check('...and it comes', [book.length, jobs.recipeJobs().length], [1, 0]);

key = await fresh();
const real = hands.keep;
hands.keep = (...a) => ({ ...real(...a), steps: [{ text: 'kept' }] });
await go(key).end;
hands.keep = real;
check('one that has its steps already keeps them', [steps, jobs.recipeJobs().length], [{}, 0]);

key = await fresh();
await calm();
jobs.forgetRecipeJobs();
const again = jobs.addRecipeJob({ input: LINK, home: 'h', recipe: { id: 'old', names: cooked.names } }).key;
jobs.watchRecipeJob(again, note);
await go(again).end;
check('"read the steps again" asks for the steps and nothing else', [news, Object.keys(steps), book.length, asked, sent], [['ok'], ['old'], 0, ['steps'], ['steps']]);

key = await fresh();
before = true;
jobs.watchRecipeJob(key, note);
await go(key).end;
check('with a reader from before it works as before', [news, book.length, steps.r0, sent], [['+Soup', 'ok'], 1, cooked.now, ['read', 'shorten']]);

key = await fresh();
deaf = true;
await go(key).end;
deaf = false;
check('lost on the way every time: after three it is said', [sent.filter((x) => x === 'read').length, jobs.recipeJobs()[0].failed], [3, 'failed']);

key = await fresh();
run = go(key);
jobs.forgetRecipeJobs();
await run.end;
check('signed out in the middle: nothing arrives any more', [book.length, jobs.recipeJobs().length], [0, 0]);
const week = 7 * 24 * 36e5;
check('damaged notes are nothing, and old ones are let go', jobs.stillWaiting([null, 7, { key: 'a' }, { key: 'a', input: 'b', sent: 0, at: 0 }, { key: 'a', input: 'b', sent: 1, at: week, recipe: { id: 'x' } }, { key: 'k', input: 'b', sent: 1, at: week }], week + 1).map((j) => j.key), ['k']);
check('...or no list at all', jobs.stillWaiting({}, 0), []);

/* ------------------------------------------------------------- the wiring */

const read = (...p) => readFileSync(join(SRC, ...p), 'utf8');
const store = read('store', 'recipes.tsx');
check('put away it stops, and starts again when it is back', /const mayRead = appActive && aiAnswer === 'yes'/.test(store) && /one\.abort\(\)/.test(store));
check('from before the app was closed: only once the book is open', /!\(known \|\| isWatched\(key\)\)/.test(store));
check('the page can be left while it is read', /disabled=\{busy\}[^>]*common\.back/s.test(read('app', 'recipe.tsx')), false);
check('no AI any more: nothing is waited for', /aiAnswer === 'no'[^\n]*forgetRecipeJobs\(\)/.test(store));

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
