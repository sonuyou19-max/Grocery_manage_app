/**
 * Puts one saved recipe through the real thing: the import function as it runs
 * on the server, then what the app makes of its answer. Only two things are
 * stood in for, the web page and the AI.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { AISLE, HERE, arrival } from './load.mjs';

const MOBILE = resolve(HERE, '..', '..');
const ROOT = resolve(MOBILE, '..', '..');
const ts = createRequire(join(MOBILE, 'package.json'))('typescript');

/* ---------------------------------------------- loading TypeScript in Node */

const STUBS = {
  '@react-native-async-storage/async-storage': { default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } },
  '@/lib/supabase': { supabase: null, supabaseUrl: '', isSignedIn: () => false, aiFunctionHeaders: async () => ({}) },
};
const loaded = new Map();
function load(path, stubs = STUBS) {
  const file = [path, `${path}.ts`, join(path, 'index.ts')].find((p) => existsSync(p) && p.endsWith('.ts'));
  if (!file) throw new Error(`cannot find ${path}`);
  if (loaded.has(file)) return loaded.get(file).exports;
  const mod = { exports: {} };
  loaded.set(file, mod);
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const req = (spec) => {
    if (stubs[spec]) return { __esModule: true, ...stubs[spec] };
    if (spec === '@korb/shared') return load(join(ROOT, 'packages', 'shared', 'src', 'index.ts'));
    if (spec.startsWith('@/')) return load(join(MOBILE, 'src', spec.slice(2)));
    if (spec.startsWith('.')) return load(resolve(dirname(file), spec), stubs);
    return createRequire(file)(spec);
  };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, req);
  return mod.exports;
}

/* ------------------------------------------------------------- the server */

let handler = null;
let page = null;
let answerFor = null;
/** What was sent to the AI, for the run that asks the real one. */
export let lastRequest = null;

globalThis.Deno = {
  serve: (fn) => { handler = fn; },
  env: { get: () => 'test' },
};
class Reader {
  messages = {
    create: async (body) => {
      lastRequest = body;
      const text = await answerFor(body);
      if (text == null) throw new Error('overloaded');
      return { content: [{ type: 'text', text }], usage: { input_tokens: 0, output_tokens: 0 } };
    },
  };
}
const purse = { callerBucket: () => 'user:x', reserveBudget: async () => ({ denied: null, charge: (ask) => ask() }) };
const server = load(join(ROOT, 'supabase', 'functions', 'recipe-import', 'index.ts'), {
  'npm:@anthropic-ai/sdk@0.39.0': { default: Reader },
  '../_shared/rate-limit.ts': purse,
  './rate-limit.ts': purse,
  // Only for an app that sends a key: check-recipe-jobs.
  '../_shared/scan-jobs.ts': {},
  '../_shared/safe-fetch.ts': { fetchPage: async () => page },
});

/** Changes whenever the instructions to the AI do: recorded answers are to one of these. */
export const promptMark = () => createHash('sha256').update(server.__test.SYSTEM_PROMPT).digest('hex').slice(0, 16);

/** What the real AI answered when it was asked (record.mjs). */
export const recorded = () => {
  const file = join(HERE, 'answers.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { prompt: '', answers: {} };
};

/** One recipe in, the function's answer out. `reader(payload)` stands for the AI. */
export async function importRecipe(input, reader) {
  page = input.html ?? null;
  answerFor = (body) => reader(body.messages[0].content, body);
  const body = input.url ? { url: input.url } : { text: input.text };
  const res = await handler(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
}

/* ------------------------------------------------------------ the readers */

const squash = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The lines the AI was shown, and whether it was shown them one by one. */
function shown(payload) {
  const p = JSON.parse(payload);
  return p.ingredientLines ? { lines: p.ingredientLines } : { text: squash(p.text ?? '') };
}

/**
 * An AI that does what it was asked, in one of several ways.
 *
 * `careful` copies every part to its own place. The others are the ways a real
 * one strays, one at a time: what they break is what Korb leans on the AI for.
 */
export const READERS = {
  careful: (it) => it,
  // "2 EL" in one box and nothing in the other.
  joined: (it) => ({ ...it, amount: `${it.amount} ${it.measure}`.trim(), measure: '' }),
  // Neither: only the name.
  silent: (it) => ({ ...it, amount: '', measure: '', form: '' }),
  // No answer at all: the service is down, or the day's budget is spent.
  absent: null,
  // The whole wrong word: every name in another language.
  translated: (it) => ({ ...it, name: 'zzzz', form: '' }),
};

export const standIn = (recipe, how) => (payload) => {
  if (!how) return null;
  const { lines, text } = shown(payload);
  const items = [];
  const known = recipe.rows.filter((r) => r.line != null);
  const add = (row, source) => {
    for (const it of row.read) items.push({ source, ...how({ ...it }) });
  };
  if (lines) {
    for (const line of lines) {
      const row = known.find((r) => plainish(r.line) === plainish(line));
      if (row) add(row, line);
      // Given a cooking step as if it were an ingredient, it answers for it too.
      else items.push({ source: line, name: line, amount: '', measure: '', form: 'dry' });
    }
  } else {
    for (const row of known) if (text.includes(squash(row.line))) add(row, row.line);
  }
  return JSON.stringify({ name: recipe.name, language: recipe.lang, servings: recipe.servings, items });
};
const plainish = (s) => squash(s.replace(/&\w+;|[^\p{L}\p{N}]/gu, ''));

/* ---------------------------------------------------------------- the app */

const app = load(join(MOBILE, 'src', 'lib', 'recipe'));
const book = load(join(MOBILE, 'src', 'lib', 'recipe-book'));
const { categorizeSync } = load(join(MOBILE, 'src', 'lib', 'categorize'));
const { pictureFor } = load(join(MOBILE, 'src', 'lib', 'item-picture'));
const { emojiFor } = load(join(MOBILE, 'src', 'lib', 'item-emoji'));

/** The rows of the review sheet, with the section and picture each would get. */
export function rowsInApp(result) {
  return app.reviewRows(result.items ?? [], {}, Date.now()).map((r) => {
    const aisle = app.recipeCategory(r, categorizeSync);
    return { name: r.name, quantity: r.quantity, unit: r.unit, aisle, picture: pictureFor(r.name, aisle), emoji: emojiFor(r.name, aisle) };
  });
}

/** What stands beside the pan, when the amount to buy says nothing about it. */
export const beside = (it) => (it.said ? book.cookAmount(book.asItems([it])[0], 1, (n, unit) => `${n} ${unit}`) : null);

/* ------------------------------------------------------------- the marking */

const key = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/œ/g, 'oe').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const amount = (r) => (r.quantity == null ? '-' : `${r.quantity} ${r.unit}`);

/** What a shopper would have to correct. */
export function mark(recipe, result, { loose = false } = {}) {
  // Without a reader the name is the line with things deleted, and a word too
  // many ("burro fuso") is no mistake. A number in it, or the wrong word, is.
  const same = (got, want) =>
    key(got) === key(want) ||
    (loose && !/\d/.test(got.replace(want, '')) && (` ${key(got)} `.includes(` ${key(want)} `) || ` ${key(want)} `.includes(` ${key(got)} `)));
  const faults = [];
  const fault = (what, item, got, want) => faults.push({ id: recipe.id, what, item, got, want });
  if (!result.items) {
    fault('nothing', '', String(result.error), `${recipe.rows.length} lines`);
    return { faults, rows: [], unsorted: 0 };
  }
  if ((result.servings ?? null) !== recipe.servings) fault('servings', '', result.servings, recipe.servings);
  const title = app.cleanRecipeName(result.name);
  if (!recipe.names.some((n) => same(title.replace(/\d/g, ''), n) || same(title, n))) fault('title', '', title, recipe.name);

  // Same thing twice in one recipe is one row, and the amounts belong together.
  const want = [];
  for (let w of recipe.rows.flatMap((r) => r.want ?? [])) {
    // Nobody there to turn "kapusty" into "kapusta": the line's own word stands.
    if (loose) w = { ...w, name: w.said, names: [w.said] };
    const twin = want.find((x) => key(x.name) === key(w.name) && x.unit === w.unit);
    if (twin && twin.quantity != null) twin.quantity += w.quantity;
    else if (!twin) want.push({ ...w });
  }
  if (!loose) {
    const cooks = [...result.items];
    for (const w of recipe.rows.flatMap((r) => r.want ?? [])) {
      const at = cooks.findIndex((it) => w.names.some((n) => same(it.name, n)));
      if (at < 0) continue;
      const [got] = cooks.splice(at, 1);
      // Called "garlic cloves" they are two, called "garlic" they are two cloves.
      if (beside(got) !== w.cook && !(w.orNone && w.cook == null)) fault('cook', w.name, beside(got) ?? '-', w.cook ?? '-');
    }
  }
  const rows = rowsInApp(result);
  const left = [...rows];
  let unsorted = 0;
  for (const w of want) {
    let at = left.findIndex((r) => w.names.some((n) => key(r.name) === key(n)));
    if (at < 0) at = left.findIndex((r) => ` ${key(r.name)} `.includes(` ${key(w.name)} `));
    if (at < 0) at = left.findIndex((r) => key(r.name) && ` ${key(w.name)} `.includes(` ${key(r.name)} `));
    // "Maple syrup and blueberries" in one row: nobody was there to part them.
    if (at < 0 && loose && rows.some((r) => ` ${key(r.name)} `.includes(` ${key(w.name)} `))) continue;
    if (at < 0) {
      fault('missing', w.name, '', amount(w));
      continue;
    }
    const [got] = left.splice(at, 1);
    if (!w.names.some((n) => same(got.name, n))) fault('name', w.name, got.name, w.name);
    if (amount(got) !== amount(w) && !(w.orNone && got.quantity == null)) fault('amount', w.name, amount(got), amount(w));
    if (got.aisle === 'other') unsorted += 1;
    else if (loose && / (?:and|und|et|y|e|en|i) /.test(key(got.name).replace(key(w.name), ''))) continue;
    else if (!w.aisle.includes(got.aisle)) fault('section', w.name, got.aisle, w.aisle.join(' or '));
  }
  for (const r of left) fault('extra', r.name, amount(r), '');
  return { faults, rows, unsorted, lines: want.length };
}
export { arrival };

/* ----------------------------------------------------------- the word list */

/** names.txt: common ingredients in every language, and where each belongs. */
export function nameFaults(only) {
  const faults = [];
  const total = {};
  const pictures = {};
  let lang = '';
  readFileSync(join(HERE, 'names.txt'), 'utf8').split('\n').forEach((row, i) => {
    const block = /^\[(\w\w)\]$/.exec(row);
    if (block) lang = block[1];
    if (block || !row.trim() || row.startsWith('#') || (only && only !== lang)) return;
    const [sections, names] = row.split(/:\s(.*)/s);
    const want = sections.split('|').map((s) => AISLE[s]);
    if (!names || want.includes(undefined)) throw new Error(`names.txt:${i + 1}: cannot read "${row}"`);
    for (const name of names.split(', ')) {
      // With an amount, as most lines have: "paprika" without one is the spice.
      const got = app.recipeCategory({ name, quantity: 1 }, categorizeSync);
      total[lang] = (total[lang] ?? 0) + 1;
      if (pictureFor(name, want[0])) pictures[lang] = (pictures[lang] ?? 0) + 1;
      if (!want.includes(got)) faults.push({ lang, name, got, want: want.join(' or ') });
    }
  });
  return { faults, total, pictures };
}
