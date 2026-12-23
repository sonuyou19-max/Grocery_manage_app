/**
 * The login, in the phone's protected storage.
 *
 * Getting this wrong signs everybody out, so it is run here against a keychain
 * that refuses, forgets, outlives the app and stops halfway.
 *
 * Run with `pnpm --filter mobile check:session-store`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
let failures = 0;
const check = (name, actual, expected = true) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const src = readFileSync(join(SRC, 'lib', 'session-store.ts'), 'utf8');
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});

/** One start of the app on a phone with this file and this keychain. */
function start(file, keychain, { os = 'ios', missing = false } = {}) {
  const AsyncStorage = {
    getItem: async (k) => file.get(k) ?? null,
    setItem: async (k, v) => void file.set(k, v),
    removeItem: async (k) => void file.delete(k),
  };
  const step = () => {
    if (keychain.dieAfter != null && keychain.dieAfter-- <= 0) throw new Error('refused');
  };
  const secure = {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 7,
    getItemAsync: async (k) => keychain.get(k) ?? null,
    setItemAsync: async (k, v, o) => {
      step();
      if (Buffer.byteLength(v) > 2048) throw new Error('too long');
      if (!/^[\w.-]+$/.test(k)) throw new Error('bad key');
      if (o?.keychainAccessible !== 7) throw new Error('would travel in a backup');
      keychain.set(k, v);
    },
    deleteItemAsync: async (k) => void keychain.delete(k),
  };
  const module = { exports: {} };
  new Function('module', 'exports', 'require', outputText)(module, module.exports, (name) => {
    if (name === 'react-native') return { Platform: { OS: os } };
    if (name === 'expo-secure-store') {
      if (missing) throw new Error('no native module');
      return secure;
    }
    return { __esModule: true, default: AsyncStorage };
  });
  return module.exports.sessionStore;
}

const KEY = 'sb-abc-auth-token';
const login = (who) => JSON.stringify({ access_token: 'x'.repeat(3000), user: { name: `${who} 🥕 Żółć` } });
const name = (raw) => (raw ? JSON.parse(raw).user.name : null);
const phone = () => [new Map(), new Map()];

{
  const [file, keychain] = phone();
  const store = start(file, keychain);
  await store.setItem(KEY, login('Ann'));
  check('a long login with unusual letters comes back whole', name(await start(file, keychain).getItem(KEY)), 'Ann 🥕 Żółć');
  check('nothing of it is in the plain file', [...file.keys()], ['korb.sessionHere.v1']);
  await store.setItem(KEY, login('Bea'));
  check('a renewed one replaces it', name(await store.getItem(KEY)), 'Bea 🥕 Żółć');
  check('...and the old pieces are gone', keychain.size, 3);
  await store.removeItem(KEY);
  check('signing out leaves nothing', [keychain.size, await store.getItem(KEY)], [0, null]);
}
{
  const [file, keychain] = phone();
  file.set(KEY, login('Ann'));
  check('somebody already signed in stays signed in', name(await start(file, keychain).getItem(KEY)), 'Ann 🥕 Żółć');
  check('...and the plain copy is gone', [file.has(KEY), keychain.size > 0], [false, true]);
  check('...for good', name(await start(file, keychain).getItem(KEY)), 'Ann 🥕 Żółć');
}
for (let at = 0; at < 4; at++) {
  const [file, keychain] = phone();
  await start(file, keychain).setItem(KEY, login('Ann'));
  keychain.dieAfter = at;
  await start(file, keychain).setItem(KEY, login('Bea'));
  keychain.dieAfter = null;
  check(`a keychain that refuses at step ${at + 1} loses nothing`, name(await start(file, keychain).getItem(KEY)), 'Bea 🥕 Żółć');
}
{
  // Killed before the last entry is written: the pieces are there, unannounced.
  const [file, keychain] = phone();
  await start(file, keychain).setItem(KEY, login('Ann'));
  keychain.set(`${KEY}.2.0`, 'half of a newer one');
  check('killed halfway, the old login still works', name(await start(file, keychain).getItem(KEY)), 'Ann 🥕 Żółć');
}
{
  const [file, keychain] = phone();
  await start(file, keychain).setItem(KEY, login('Ann'));
  file.clear();
  check('a new installation starts signed out', await start(file, keychain).getItem(KEY), null);
  check('...and clears what the old one left', keychain.size, 0);
}
for (const [what, options] of [['in the browser', { os: 'web' }], ['on a build without it', { missing: true }]]) {
  const [file, keychain] = phone();
  await start(file, keychain, options).setItem(KEY, login('Ann'));
  check(`${what} it works as before`, [name(await start(file, keychain, options).getItem(KEY)), file.has(KEY)], ['Ann 🥕 Żółć', true]);
}
{
  const [file, keychain] = phone();
  const store = start(file, keychain);
  await Promise.all([store.setItem(KEY, login('Ann')), store.setItem(KEY, login('Bea')), store.removeItem(KEY)]);
  check('a sign-out in the same moment as a renewal wins', [await store.getItem(KEY), keychain.size], [null, 0]);
}

const client = readFileSync(join(SRC, 'lib', 'supabase.ts'), 'utf8');
check('the client uses it', /storage: sessionStore,/.test(client));
check('nothing else keeps the login in the plain file', /AsyncStorage/.test(client), false);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
