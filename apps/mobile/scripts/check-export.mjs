/**
 * "Download my data" has to mean all of it, and nobody else's.
 *
 * Run with `pnpm --filter mobile check:export`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(here, '..', '..', '..', 'supabase', 'migrations');
let failures = 0;
const check = (name, actual, expected = true) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const ANN = 'a0000000-0000-4000-8000-000000000001';
const BEA = 'b0000000-0000-4000-8000-000000000001';
const HOME = 'cccccccc-0000-4000-8000-000000000000';
const phone = new Map(Object.entries({
  'korb.locale.v1': '{"region":"DE"}',
  [`korb.loyaltyCards.v1.${ANN}`]: '[{"number":"123"}]',
  [`korb.loyaltyCards.v1.${BEA}`]: '[{"number":"999"}]',
  [`korb.lists.cloud.${HOME}`]: '[]',
  'korb.pushToken.v1': 'ExponentPushToken[x]',
  'sb-abc-auth-token': 'secret',
}));
const server = { price_entries: Array.from({ length: 2345 }, (_, id) => ({ id })), receipts: [{ id: 'r1' }] };
let broken = null;
let flushed = 0;

const { outputText } = ts.transpileModule(readFileSync(join(here, '..', 'src', 'lib', 'export-data.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const module = { exports: {} };
new Function('module', 'exports', 'require', outputText)(module, module.exports, (name) => {
  if (name === 'react-native') return { Platform: { OS: 'ios' } };
  if (name === '@/lib/outbox') return { flushOutbox: async () => void (flushed += 1) };
  if (name === '@/lib/supabase') {
    const from = (table) => ({
      select: () => ({
        order: () => ({
          range: async (a, b) =>
            table === broken ? { error: { message: 'offline' } } : { data: (server[table] ?? []).slice(a, b + 1) },
        }),
      }),
    });
    return { supabase: { from } };
  }
  return {
    __esModule: true,
    default: { getAllKeys: async () => [...phone.keys()], multiGet: async (ks) => ks.map((k) => [k, phone.get(k)]) },
  };
});
const { collectMyData, EXPORT_TABLES } = module.exports;

// Every table a signed-in person may read, from the rules themselves. The word
// list is the same for everybody and says nothing about anybody.
const sql = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()
  .map((f) => readFileSync(join(MIGRATIONS, f), 'utf8').replace(/--.*$/gm, '')).join('\n');
const readable = new Set(
  [...sql.matchAll(/create policy\s+"[^"]+"\s+on\s+(?:public\.)?(\w+)\s+for\s+(?:select|all)\b/gi)].map((m) => m[1]),
);
readable.delete('item_lexicon');
check('every table with a reading rule was found', readable.size >= 10);
check('all of them are in the file', [...readable].filter((t) => !(t in EXPORT_TABLES)), []);

const file = JSON.parse(await collectMyData({ id: ANN, email: 'ann@x.test' }, 'About'));
check('more rows than fit in one answer all arrive', file.onOurServer.price_entries.length, 2345);
check('...each once', new Set(file.onOurServer.price_entries.map((r) => r.id)).size, 2345);
check('the account is in it', file.account.email, 'ann@x.test');
check('changes waiting for signal are sent first', flushed, 1);
check('my cards are in it, somebody else\'s are not, nor the login or a second copy', Object.keys(file.onThisPhone), [
  'korb.locale.v1', `korb.loyaltyCards.v1.${ANN}`, 'korb.pushToken.v1',
]);
check('text that is not JSON survives', file.onThisPhone['korb.pushToken.v1'], 'ExponentPushToken[x]');

broken = 'receipts';
check('no file rather than half a file', await collectMyData({ id: ANN }, '').then(() => 'made one', () => 'refused'), 'refused');
const guest = JSON.parse(await collectMyData(null, ''));
check('a guest gets what is on the phone', [guest.account, guest.onOurServer, Object.keys(guest.onThisPhone).length], [null, {}, 2]);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
