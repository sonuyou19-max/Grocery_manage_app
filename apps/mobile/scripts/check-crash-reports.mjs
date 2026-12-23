/**
 * Crash reports are sent, and do not contain anybody's shopping.
 *
 * Both have been wrong. The key was left to an environment variable nobody had
 * set, so ninety days of crashes went nowhere. And with it set, Sentry's own
 * notes on recent requests would have carried `?item_key=eq.milk` along.
 *
 * Run with `pnpm --filter mobile check:crash-reports`.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ts = createRequire(import.meta.url)('typescript');
const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'monitoring.ts'),
  'utf8',
);

let failures = 0;
const check = (name, actual, expected = true) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
};

const started = [];
globalThis.__DEV__ = false;
globalThis.__sentry = {
  Sentry: { init: (o) => started.push(o), captureException() {}, addBreadcrumb() {}, setTag() {} },
  isRunningInExpoGo: () => true,
};
const body = ts
  .transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  })
  .outputText.replace(/^import\s[\s\S]*?from\s*'[^']+';$/gm, '');
delete process.env.EXPO_PUBLIC_SENTRY_DSN;
const { initMonitoring } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(`const { Sentry, isRunningInExpoGo } = globalThis.__sentry;\n${body}`).toString('base64')
);
initMonitoring();
const options = started[0] ?? {};

check('reports are on without any setup', /^https:\/\/\w+@\S+\.ingest\.de\.sentry\.io\/\d+$/.test(options.dsn ?? ''));
check('...and say where they come from', options.environment, 'expo-go');
check('only crashes, not every request', Object.keys(options).some((k) => k.startsWith('traces')), false);
check('no personal details by default', options.sendDefaultPii, false);

const crumb = (c) => options.beforeBreadcrumb(c);
check('a request is noted without what it asked for',
  crumb({ category: 'fetch', data: { method: 'GET', url: 'https://x.co/rest/v1/pantry_items?item_key=eq.milk', status_code: 200 } }).data,
  { method: 'GET', url: 'https://x.co/rest/v1/pantry_items', status_code: 200 });
check('console lines are left out', crumb({ category: 'console', message: 'milk' }), null);
check('labels of what was tapped are left out', crumb({ category: 'ui.click', message: 'Milk, 2 l' }), null);
check('the screen is kept', crumb({ category: 'navigation', message: '/list/[id]' }).message, '/list/[id]');
check('the phone\'s own name is left out',
  options.beforeSend({ contexts: { device: { name: 'Alex’s iPhone', model: 'iPhone15,2' } } }).contexts.device,
  { model: 'iPhone15,2' });

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
