/**
 * The warning before an account is deleted has to name what is lost.
 *
 * Run with `pnpm --filter mobile check:delete-warning`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const src = (...p) => readFileSync(join(here, '..', 'src', ...p), 'utf8');
let failures = 0;
const check = (name, actual, expected = true) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const { outputText } = ts.transpileModule(src('lib', 'delete-warning.ts'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const module = { exports: {} };
new Function('module', 'exports', outputText)(module, module.exports);
const { householdsAfterDeletion } = module.exports;

const owner = (user_id) => ({ user_id, role: 'owner' });
const member = (user_id) => ({ user_id, role: 'member' });
const run = (rosters) => {
  const homes = Object.keys(rosters).map((id) => ({ id }));
  const { gone, kept, unsure, handover } = householdsAfterDeletion(homes, (id) => rosters[id], 'me');
  const ids = (list) => list.map((h) => h.id).join();
  return [ids(gone), ids(kept), ids(unsure), handover];
};

check('alone: it is deleted', run({ a: [owner('me')] }), ['a', '', '', false]);
check('shared and mine: it stays and is handed over', run({ a: [owner('me'), member('bea')] }), ['', 'a', '', true]);
check('shared and not mine: it just stays', run({ a: [member('me'), owner('bea')] }), ['', 'a', '', false]);
check('two owners: nobody has to take over', run({ a: [owner('me'), owner('bea')] }), ['', 'a', '', false]);
// The bug: one sentence for all of them, and it was the reassuring one.
check('one of each: both are named', run({ a: [owner('me')], b: [member('me'), owner('bea')] }), ['a', 'b', '', false]);
check('members not read: neither is promised', run({ a: [] }), ['', '', 'a', false]);
check('no household at all', run({}), ['', '', '', false]);

const settings = src('app', '(tabs)', 'settings.tsx');
for (const key of ['deleteGone', 'deleteUnsure', 'deleteKept', 'deleteHandover', 'deleteCantUndo']) {
  check(`settings says ${key}`, settings.includes(`t('settings.${key}')`));
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASS');
process.exit(failures ? 1 : 0);
