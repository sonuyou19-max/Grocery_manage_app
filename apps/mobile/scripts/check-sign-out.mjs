/**
 * Signing out clears what the cloud has, and keeps what only this phone has.
 *
 * Runs the REAL lib/local-data against a pretend phone. Both halves were wrong
 * at once: the only copy of somebody's lists was deleted while the dialog
 * promised it would stay, and the names of what a household buys stayed while
 * the comment said nothing about shopping did.
 *
 * Run with `pnpm --filter mobile check:sign-out`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ts = createRequire(import.meta.url)('typescript');
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8');

let failures = 0;
const check = (name, actual, expected = true) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
};

const phone = new Map();
const forgot = [];
const note = (name) => () => void forgot.push(name);
globalThis.__world = {
  AsyncStorage: {
    getItem: async (k) => phone.get(k) ?? null,
    setItem: async (k, v) => void phone.set(k, v),
    removeItem: async (k) => void phone.delete(k),
    multiRemove: async (ks) => ks.forEach((k) => phone.delete(k)),
    getAllKeys: async () => [...phone.keys()],
  },
  forgetCategories: note('categories'),
  forgetAllHomeLists: note('home lists'),
  forgetLexicon: note('words'),
  forgetItemDetails: note('units'),
  clearOutbox: note('unsent'),
  forgetStorePrefs: note('shops'),
  forgetAiConsent: note('ai'),
  forgetSwaps: note('swaps'),
  forgetCooking: note('timers'),
  forgetRecipeJobs: note('recipes to come'),
};
const body = ts
  .transpileModule(read('lib', 'local-data.ts'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  })
  .outputText.replace(/^import\s[\s\S]*?from\s*'[^']+';$/gm, '');
const { clearAccountDataFromDevice, hasHousehold } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(`const { ${Object.keys(globalThis.__world).join(', ')} } = globalThis.__world;\n${body}`).toString('base64')
);

const lists = (...ids) => JSON.stringify(ids.map((id) => ({ id, name: id, items: [] })));
const kept = () => JSON.parse(phone.get('korb.lists.v2') ?? '[]').map((l) => l.id);
const start = (contents) => {
  phone.clear();
  forgot.length = 0;
  for (const [k, v] of Object.entries(contents)) phone.set(k, v);
};
const HOUSE = {
  'korb.activeHousehold.v1': 'H',
  'korb.roster.v1': JSON.stringify({ userId: 'u', households: [{ id: 'H' }], members: {} }),
  'korb.lists.cloud.H': lists('weekly'),
  'korb.pantryIntel.cloud.H': '{}',
  'korb.purchaseLog.cloud.H': '[]',
  'korb.weeklyRecap.v2': '{}',
  'korb.askedHouseholds.v1': JSON.stringify({ userId: 'u', homes: ['H2'] }),
  'korb.cooking.v1': '{}',
  'korb.recipes.waiting.v1': '[]',
  'korb.recipes.cloud.H': lists('soup'),
  'korb.locale.v1': '{}',
  'korb.loyaltyCards.v1.u': '[]',
  'korb.profileName.v1.u': 'Alex',
};
const TYPED = ['categories', 'units', 'swaps', 'shops', 'words'];

/* ---------------------------------------------------------- a household */

start({ ...HOUSE, 'korb.lists.v2': lists('weekly', 'old'), 'korb.lists.uploaded.v1': '["weekly","old"]',
  'korb.lists.migrated.v1': '1', 'korb.purchaseLog.migrated.v1': '1', 'korb.purchaseLog.v1': '[1]' });
check('a household is recognised', await hasHousehold());
await clearAccountDataFromDevice();
check('with a household, only settings and cards stay', [...phone.keys()].sort(), ['korb.locale.v1', 'korb.loyaltyCards.v1.u']);
check('...and typed names go, in memory too', TYPED.every((t) => forgot.includes(t)));
check('...and unsent changes go', forgot.includes('unsent'));
check('...and no kitchen timer rings any more', forgot.includes('timers'));
check('...and no recipe arrives any more', forgot.includes('recipes to come'));
check('...and the yes to AI, which was this person\'s', forgot.includes('ai'));

start({ ...HOUSE, 'korb.lists.v2': lists('weekly', 'camping'), 'korb.lists.migrated.v1': '1' });
await clearAccountDataFromDevice();
check('a guest list that never reached the cloud stays', kept(), ['camping']);
check('...and can still be carried over later', phone.has('korb.lists.migrated.v1'), false);

start({ ...HOUSE, 'korb.recipes.v1': lists('soup', 'cake', 'pie'), 'korb.recipes.uploaded.v1': '["pie"]' });
await clearAccountDataFromDevice();
check('a recipe the cloud never got stays, the others go',
  JSON.parse(phone.get('korb.recipes.v1') ?? '[]').map((r) => r.id), ['cake']);

start({ ...HOUSE, 'korb.lists.v2': lists('camping'), 'korb.purchaseLog.v1': '[1]' });
await clearAccountDataFromDevice();
check('purchases not carried over yet stay', phone.get('korb.purchaseLog.v1'), '[1]');

/* ------------------------------------------------- signed in, no household */

const ALONE = { 'korb.roster.v1': JSON.stringify({ userId: 'u', households: [], members: {} }),
  'korb.lists.v2': lists('mine'), 'korb.recipes.v1': lists('soup'), 'korb.purchaseLog.v1': '[1]', 'korb.purchaseLog.migrated.v1': '1' };
start({ ...ALONE, 'korb.profileName.v1.u': 'Alex' });
check('no household is recognised', await hasHousehold(), false);
await clearAccountDataFromDevice();
check('without a household the lists stay', kept(), ['mine']);
check('...and the purchases', phone.get('korb.purchaseLog.v1'), '[1]');
check('...and the recipes', phone.get('korb.recipes.v1'), lists('soup'));
check('...and what was learned from them', TYPED.some((t) => forgot.includes(t)), false);
check('...and the name, which nothing else has', phone.get('korb.profileName.v1.u'), 'Alex');
check('...but not who the account knows', phone.has('korb.roster.v1'), false);

/* ------------------------------------------------------- a deleted account */

for (const [name, world] of [['with', { ...HOUSE, 'korb.lists.v2': lists('camping') }], ['without', ALONE]]) {
  start(world);
  await clearAccountDataFromDevice({ everything: true });
  check(`a deleted account ${name} a household leaves no list`, kept(), []);
  check('...no purchase', phone.has('korb.purchaseLog.v1'), false);
  check('...no recipe', phone.has('korb.recipes.v1'), false);
  check('...and no typed name', TYPED.every((t) => forgot.includes(t)));
}

/* ------------------------------------------------------------- the wiring */

const auth = read('store', 'auth.tsx');
const out = auth.slice(auth.indexOf('signOut: async'), auth.indexOf('deleteAccount: async'));
const order = ['flushOutbox(', 'forgetPushToken(', 'clearAccountDataFromDevice()', 'endLogin()', 'apply(null)'].map((s) => out.indexOf(s));
check('sign-out: send, stop notifying, clear, then end the login',
  order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])));
const gone = auth.slice(auth.indexOf('deleteAccount: async'));
check('deleting the account clears everything', /clearAccountDataFromDevice\(\{ everything: true \}\)/.test(gone));
check('...and restarts the stores that hold it in memory',
  /setWipes\(/.test(gone) &&
    ['groceries.tsx', 'pantry-intel.tsx', 'recipes.tsx'].every((f) => /key=\{(householdId \?\? )?`local-\$\{wipes\}`\}/.test(read('store', f))));
check('uploaded lists are recorded as uploaded', read('store', 'groceries.tsx').includes("'korb.lists.uploaded.v1'"));
const settings = read('app', '(tabs)', 'settings.tsx');
check('the dialog says which of the two happens',
  /households\.length > 0 \? 'settings\.signOutMessage' : 'settings\.signOutMessagePhoneOnly'/.test(settings));

// Every key that holds something somebody typed has to be dealt with here.
const KNOWN = {
  settings: ['locale', 'onboarded', 'getStarted', 'coachMarks', 'trialNudgeDismissed', 'sessionHere'],
  elsewhere: ['loyaltyCards', 'profileName', 'pushToken', 'outbox', 'itemHomeList', 'categoryCache', 'itemMemory', 'swaps', 'storePrefs', 'itemLexicon', 'aiConsent'],
};
const localData = read('lib', 'local-data.ts');
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
const keys = new Set(walk(SRC).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/['`](korb\.([A-Za-z]+)[A-Za-z.]*v?\d*)/g)].map((m) => m[2] + '|' + m[1])));
const stray = [...keys].filter((k) => {
  const [name, full] = k.split('|');
  return !KNOWN.settings.includes(name) && !KNOWN.elsewhere.includes(name) && !localData.includes(full.replace(/\.$/, '')) && !/backfilled|pantryIntel\.v1/.test(full);
});
check('no key on the phone was forgotten', stray, []);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
