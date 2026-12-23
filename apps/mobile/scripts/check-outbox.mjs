/**
 * A change made without signal is never lost.
 *
 * Runs the REAL lib/outbox and lib/outbox-core against a small pretend server
 * and a pretend phone, because everything that matters here is about timing:
 * what happens when the answer does not come, when the app is closed in
 * between, when the login has run out, when somebody else was first.
 *
 * What went wrong before, and what each part below holds:
 *
 *  - a tick was sent once; without signal it was gone and nobody was told;
 *  - a refresh drew the server's rows over whatever had not been sent yet;
 *  - sent as a stranger, an update matches nothing and reports success.
 *
 * Run with `pnpm --filter mobile check:outbox`.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ts = createRequire(import.meta.url)('typescript');
const LIB = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib');

let failures = 0;
const check = (name, actual, expected = true) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
};

const js = (src) =>
  ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
const load = (code) => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const coreSrc = js(readFileSync(join(LIB, 'outbox-core.ts'), 'utf8'));
const core = await load(coreSrc);

// The module as a phone would start it. Imports are swapped for the world
// below; the number makes each start a fresh one, memory and all.
let boots = 0;
const boxBody = js(readFileSync(join(LIB, 'outbox.ts'), 'utf8')).replace(
  /^import\s[\s\S]*?from\s*'[^']+';$/gm,
  '',
);
const boot = async () => {
  const mod = await load(
    `/* start ${(boots += 1)} */
     const { AsyncStorage, AppState, reportWriteFailure, normalizeKey, supabase, core } = globalThis.__world;
     const { retarget, retryDelayMs, sendable, verdictOf } = core;
     const useSyncExternalStore = (_s, get) => get();
     ${boxBody}`,
  );
  await mod.outboxReady;
  return mod;
};

const ME = 'user-1';
const phone = new Map();
const reported = [];
const server = {
  mode: 'ok', // ok | offline | broken
  login: ME, // whose login the phone holds; null when it cannot be renewed
  asStranger: 0,
  log: [],
  refuse: null,
  tables: {},
  reset() {
    Object.assign(this, { mode: 'ok', login: ME, asStranger: 0, log: [], refuse: null });
    this.tables = {
      shopping_lists: [{ id: 'L', name: 'Weekly' }],
      list_items: ['a', 'b', 'c'].map((id) => ({ id, list_id: 'L', name: id, checked: false })),
      pantry_items: [],
      price_entries: [],
    };
    phone.clear();
    reported.length = 0;
  },
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class Request {
  constructor(table) {
    this.table = table;
    this.tests = [];
  }
  insert(rows) { return Object.assign(this, { verb: 'insert', rows }); }
  upsert(rows, o) { return Object.assign(this, { verb: 'upsert', rows, on: o.onConflict.split(',') }); }
  update(set) { return Object.assign(this, { verb: 'update', set }); }
  delete() { return Object.assign(this, { verb: 'delete' }); }
  select() { return Object.assign(this, { verb: 'select' }); }
  limit() { return this; }
  abortSignal() { return this; }
  setHeader(_n, v) { this.auth = v; return this; }
  eq(c, v) { this.tests.push((r) => r[c] === v); return this; }
  in(c, v) { this.tests.push((r) => v.includes(r[c])); return this; }
  is(c, v) { this.tests.push((r) => (r[c] ?? null) === v); return this; }
  then(ok, no) { return this.run().then(ok, no); }
  async run() {
    await wait(2 + Math.random() * 6);
    if (server.mode === 'offline') return { error: { message: 'Network request failed' }, status: 0 };
    if (server.mode === 'broken') return { error: { message: 'oops' }, status: 503 };
    const t = server.tables[this.table];
    const hit = (r) => this.tests.every((f) => f(r));
    if (this.verb === 'select') return { data: t.filter(hit), error: null, status: 200 };
    if (this.auth !== `Bearer token-${ME}`) { server.asStranger += 1; return { error: null, status: 204 }; }
    const no = server.refuse?.(this);
    if (no) return { error: no, status: 403 };
    if (this.verb === 'insert') {
      for (const r of this.rows) {
        if (t.some((x) => x.id === r.id)) {
          return { error: { code: '23505', message: `violates "${this.table}_pkey"` }, status: 409 };
        }
        if (this.table === 'list_items') {
          if (!server.tables.shopping_lists.some((l) => l.id === r.list_id)) {
            return { error: { code: '23503', message: 'no such list' }, status: 409 };
          }
          if (t.some((x) => !x.checked && x.list_id === r.list_id && x.name.toLowerCase() === r.name.toLowerCase())) {
            return { error: { code: '23505', message: 'violates "idx_items_unique_open"' }, status: 409 };
          }
        }
      }
      t.push(...this.rows.map((r) => ({ checked: false, ...r, item_key: r.item_key ?? r.name?.toLowerCase() })));
    } else if (this.verb === 'upsert') {
      for (const r of this.rows) {
        if (r.home_list_id && !server.tables.shopping_lists.some((l) => l.id === r.home_list_id)) {
          return { error: { code: '23503', message: 'home list' }, status: 409 };
        }
        const old = t.find((x) => this.on.every((c) => x[c] === r[c]));
        if (old) Object.assign(old, r);
        else t.push({ ...r });
      }
    } else if (this.verb === 'update') t.filter(hit).forEach((r) => Object.assign(r, this.set));
    else server.tables[this.table] = t.filter((r) => !hit(r));
    server.log.push(`${this.verb} ${this.table}`);
    return { error: null, status: 204 };
  }
}

globalThis.__world = {
  AsyncStorage: {
    getItem: async (k) => phone.get(k) ?? null,
    setItem: async (k, v) => void phone.set(k, v),
    removeItem: async (k) => void phone.delete(k),
  },
  AppState: { addEventListener: () => ({ remove() {} }) },
  reportWriteFailure: (op, e) => reported.push(`${op} ${e?.code ?? '-'}`),
  normalizeKey: (n) => n.trim().toLowerCase(),
  supabase: {
    from: (t) => new Request(t),
    auth: {
      getSession: async () => ({
        data: {
          session: server.login ? { user: { id: server.login }, access_token: `token-${server.login}` } : null,
        },
      }),
    },
  },
  core,
};

/** Until the outbox has nothing left, or for as long as it takes to see it won't. */
const settle = async (box, ms = 1500) => {
  const until = Date.now() + ms;
  while (box.outboxStatus().count > 0 && Date.now() < until) await wait(10);
  await wait(30);
};
const tick = (id, checked = true) => ({
  op: 'list_items.toggle',
  table: 'list_items',
  verb: 'update',
  set: { checked, checked_at: checked ? '2026-01-01T10:00:00Z' : null },
  match: [['id', 'eq', id]],
});
const add = (id, name, list = 'L') => ({
  op: 'list_items.insert',
  table: 'list_items',
  verb: 'insert',
  rows: [{ id, list_id: list, name }],
});
const ticked = () => server.tables.list_items.filter((r) => r.checked).map((r) => r.id).sort().join('');
const names = () => server.tables.list_items.map((r) => r.name).join(',');

console.log('\nno signal');
{
  server.reset();
  const box = await boot();
  const events = [];
  box.onOutbox((e) => events.push(e.type));
  box.setOutboxOwner(ME);
  box.queueWrite(tick('a'));
  await settle(box);
  check('with signal a change is saved at once', ticked(), 'a');
  check('...and nothing stays on the phone', phone.size, 0);

  server.mode = 'offline';
  for (const id of ['b', 'c']) box.queueWrite(tick(id));
  box.queueWrite(tick('a', false));
  await wait(120);
  check('without signal nothing arrives', ticked(), 'a');
  check('...but all three are still waiting', box.outboxStatus().count, 3);
  check('...written down on the phone', JSON.parse(phone.get('korb.outbox.v1')).length, 3);
  check('...and being offline is not reported as a crash', reported, []);

  // The app is closed and opened again, still without signal.
  box.setOutboxOwner(null);
  const later = await boot();
  check('after a restart they are still waiting', (later.setOutboxOwner(ME), later.outboxStatus().count), 3);
  await wait(60);
  server.mode = 'ok';
  const heard = [];
  later.onOutbox((e) => heard.push(e.type));
  later.kickOutbox();
  await settle(later);
  check('signal returns: every one of them is saved', ticked(), 'bc');
  check('...none is left behind', [later.outboxStatus().count, phone.size], [0, 0]);
  check('...and the screen is told to read again', heard, ['stale']);
}

console.log('\nby itself');
{
  server.reset();
  const box = await boot();
  box.setOutboxOwner(ME);
  server.mode = 'offline';
  box.queueWrite(tick('a'));
  await wait(80);
  server.mode = 'ok';
  await settle(box, 4000);
  check('nobody has to touch the phone for it to try again', ticked(), 'a');
}

console.log('\nin order');
{
  server.reset();
  const box = await boot();
  box.setOutboxOwner(ME);
  server.mode = 'offline';
  // A list made, filled and shopped from in a cellar.
  box.queueWrite({ op: 'x', table: 'shopping_lists', verb: 'insert', rows: [{ id: 'N', name: 'New' }] });
  for (let i = 0; i < 20; i += 1) box.queueWrite(add(`n${i}`, `thing ${i}`, 'N'));
  for (let i = 0; i < 20; i += 1) box.queueWrite(tick(`n${i}`));
  box.queueWrite({ op: 'x', table: 'list_items', verb: 'update', set: { name: 'renamed' }, match: [['id', 'eq', 'n3']] });
  box.queueWrite({ op: 'x', table: 'list_items', verb: 'delete', match: [['id', 'eq', 'n4']] });
  await wait(60);
  server.mode = 'ok';
  box.kickOutbox();
  await settle(box, 4000);
  const mine = server.tables.list_items.filter((r) => r.list_id === 'N');
  check('no item overtakes its list, no tick overtakes its item', [mine.length, mine.filter((r) => r.checked).length], [19, 19]);
  check('...a later rename and delete win', [mine.some((r) => r.name === 'renamed'), mine.some((r) => r.id === 'n4')], [true, false]);
  check('...and nothing was refused on the way', reported, []);
}

console.log('\nthe login ran out');
{
  server.reset();
  const box = await boot();
  box.setOutboxOwner(ME);
  server.login = null;
  box.queueWrite(tick('a'));
  await wait(80);
  check('nothing is sent as a stranger', [server.asStranger, box.outboxStatus().count], [0, 1]);
  server.login = 'user-2';
  box.kickOutbox();
  await wait(80);
  check('...nor as somebody else', [ticked(), box.outboxStatus().count], ['', 1]);
  server.login = ME;
  box.kickOutbox();
  await settle(box);
  check('with the login renewed it is saved', ticked(), 'a');

  server.mode = 'offline';
  box.queueWrite(tick('b'));
  await wait(40);
  box.setOutboxOwner('user-2');
  check("another person on this phone sees nobody else's changes", box.outboxStatus().count, 0);
  await box.clearOutbox();
  box.setOutboxOwner(ME);
  check('signing out leaves nothing', [box.outboxStatus().count, phone.size], [0, 0]);
}

console.log('\nthe server says no');
{
  server.reset();
  const box = await boot();
  const events = [];
  box.onOutbox((e) => events.push(e.type));
  box.setOutboxOwner(ME);
  server.refuse = (r) => (r.table === 'price_entries' && r.verb === 'delete' ? { code: '42501' } : null);
  const first = box.queueWrite({ op: 'cut', table: 'price_entries', verb: 'delete', match: [['receipt_id', 'eq', 'R']] });
  box.queueWrite({
    op: 'put', table: 'price_entries', verb: 'insert', after: first,
    rows: [{ id: 'p1', item_key: 'milk', receipt_id: 'R' }],
  });
  box.queueWrite(tick('a'));
  await settle(box);
  check('the user is told, and the screen reads again', events.sort(), ['refused', 'stale']);
  check('...it is reported', reported, ['cut 42501']);
  check('...what depended on it is not sent', server.tables.price_entries.length, 0);
  check('...and everything else goes through', ticked(), 'a');

  server.refuse = (r) => (r.table === 'pantry_items' ? { code: '42501' } : null);
  events.length = 0;
  box.queueWrite({ op: 'home', table: 'pantry_items', verb: 'update', set: { home_list_id: 'L' }, match: [['item_key', 'eq', 'x']], quiet: true });
  await wait(80);
  check('housekeeping is never mentioned', events, ['stale']);

  server.refuse = null;
  server.mode = 'broken';
  box.queueWrite(tick('b'));
  await wait(80);
  check('a server in trouble is not a no', box.outboxStatus().count, 1);
  server.mode = 'ok';
  box.kickOutbox();
  await settle(box);
  check('...it gets through afterwards', ticked(), 'ab');
}

console.log('\nsomebody else was first');
{
  server.reset();
  const box = await boot();
  box.setOutboxOwner(ME);
  server.mode = 'offline';
  box.queueWrite(add('mine', 'Milk'));
  box.queueWrite(tick('mine'));
  box.queueWrite(add('gone', 'Eggs'));
  box.queueWrite({ op: 'x', table: 'list_items', verb: 'delete', match: [['id', 'eq', 'gone']] });
  await wait(40);
  for (const [id, name] of [['theirs', 'milk'], ['theirEggs', 'eggs']]) {
    server.tables.list_items.push({ id, list_id: 'L', name, item_key: name, checked: false });
  }
  server.mode = 'ok';
  box.kickOutbox();
  await settle(box);
  check('there is one milk, not two', server.tables.list_items.filter((r) => /milk/i.test(r.name)).map((r) => r.id), ['theirs']);
  check('...and it is ticked, because it is in the basket', ticked(), 'theirs');
  check('removing our eggs leaves theirs', names().includes('eggs'));

  // The answer got lost on the way back, so the insert goes out twice.
  box.queueWrite(add('twice', 'Bread'));
  await settle(box);
  reported.length = 0;
  box.queueWrite(add('twice', 'Bread'));
  await settle(box);
  check('a repeat of our own insert is not a second row', server.tables.list_items.filter((r) => r.id === 'twice').length, 1);
  check('...and not worth a report', reported, []);
}

console.log('\na home list that no longer exists');
{
  server.reset();
  const box = await boot();
  box.setOutboxOwner(ME);
  box.queueWrite({
    op: 'pantry', table: 'pantry_items', verb: 'upsert', onConflict: 'household_id,item_key',
    rows: [{ household_id: 'H', item_key: 'milk', home_list_id: 'deleted' }],
  });
  await settle(box);
  check('the purchase is kept, without it', server.tables.pantry_items.map((r) => [r.item_key, r.home_list_id]), [['milk', null]]);
}

console.log('\nwhat the screen shows meanwhile');
{
  let seq = 0;
  const w = (spec) => ({ id: `w${(seq += 1)}`, owner: ME, seq, at: 0, tries: 0, ...spec });
  const rows = [{ id: 'a', name: 'a', checked: false }, { id: 'b', name: 'b', checked: false }];
  const over = (writes) => core.applyWrites(rows, writes.map(w), 'list_items', { list_id: 'L' }, () => ({ checked: false }));
  check('an unsent tick stays on the refreshed list', over([tick('a')]).map((r) => r.checked), [true, false]);
  check('an unsent item stays', over([add('n', 'New')]).map((r) => r.id), ['a', 'b', 'n']);
  check('...only on its own list', over([add('n', 'New', 'other')]).length, 2);
  check('...once, when the server has it too', over([add('a', 'a')]).length, 2);
  check('an unsent removal stays removed', over([{ op: 'x', table: 'list_items', verb: 'delete', match: [['id', 'in', ['a']]] }]).map((r) => r.id), ['b']);
  const pantry = core.applyWrites(
    [{ item_key: 'milk', sample_count: 1 }],
    [w({ op: 'x', table: 'pantry_items', verb: 'upsert', onConflict: 'household_id,item_key',
      rows: [{ household_id: 'H', item_key: 'milk', sample_count: 2 }, { household_id: 'H2', item_key: 'tea', sample_count: 9 }] })],
    'pantry_items',
    { household_id: 'H' },
  );
  check('a pantry row is updated, and another household is left out', pantry, [{ item_key: 'milk', sample_count: 2, household_id: 'H' }]);

  const answer = (error, status, write = { tries: 0, at: 0 }, now = 0) => core.verdictOf({ error, status }, write, now);
  check('verdicts', [
    answer(null, 204), answer({}, 0), answer({ code: '23505' }, 409), answer({ code: 'PGRST303' }, 401),
    answer({}, 500), answer({ code: '42501' }, 403), answer({}, 500, { tries: 20, at: 0 }, 4 * 864e5),
  ], ['done', 'offline', 'duplicate', 'retry', 'retry', 'refused', 'refused']);
}

console.log('\nand the rest of the app');
{
  const src = (f) => readFileSync(join(LIB, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const lists = src('store/groceries.tsx');
  const pantry = src('store/pantry-intel.tsx');
  check('a refresh of the lists keeps unsent changes', /withUnsent\([\s\S]{0,80}waitingSince\(waiting\)/.test(lists));
  check('...and so do both pantry reads', (pantry.match(/applyWrites\([\s\S]{0,60}waitingSince\(waiting\)/g) ?? []).length, 2);
  check('the copy on the phone follows the screen', /setItem\(cacheKey, JSON\.stringify\(lists\)\)/.test(lists));
  check('signing out clears the outbox', /await clearOutbox\(\)/.test(src('lib/local-data.ts')));
  const auth = src('store/auth.tsx');
  check('no signal is not a sign-out', /if \(!next && event !== 'SIGNED_OUT'\) return;/.test(auth) && /isAuthRetryableFetchError\(error\)\) return;/.test(auth));
  check('a signed-in person is never asked about as a stranger', /signedIn &&[\s\S]{0,160}supabaseAnonKey/.test(src('lib/supabase.ts')));
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
