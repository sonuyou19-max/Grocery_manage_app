/**
 * What a payment event does to somebody's Plus.
 *
 * None of this can be tried before there is a store listing, and every mistake
 * in it costs somebody money: a refund that keeps Plus, a retried card that
 * loses it, an old message that undoes a renewal.
 *
 * Run with `pnpm --filter mobile check:billing-webhook`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const SUPABASE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'supabase');
const read = (...p) => readFileSync(join(SUPABASE, ...p), 'utf8');

let failures = 0;
const check = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const { outputText } = ts.transpileModule(read('functions', '_shared', 'billing-event.ts'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { decide } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 0, 15);
const ANN = 'a0000000-0000-4000-8000-000000000001';
const BEA = 'b0000000-0000-4000-8000-000000000001';
const run = (type, more = {}) =>
  decide(
    { type, app_user_id: ANN, event_timestamp_ms: NOW, expiration_at_ms: NOW + 20 * DAY, environment: 'PRODUCTION', store: 'APP_STORE', ...more },
    NOW,
  );
/** Days of Plus left after it, or why nothing happened. */
const left = (type, more) => {
  const d = run(type, more);
  return d.kind === 'set' ? (d.until - NOW) / DAY : d.kind;
};

for (const type of ['INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION', 'SUBSCRIPTION_EXTENDED', 'REFUND_REVERSED']) {
  check(`${type} gives Plus until the period ends`, left(type), 20);
}
check('cancelling keeps what was paid for', left('CANCELLATION', { cancel_reason: 'UNSUBSCRIBE' }), 20);
check('a refund ends it now', left('CANCELLATION', { cancel_reason: 'CUSTOMER_SUPPORT' }), 0);
check('expired means expired', left('EXPIRATION', { expiration_at_ms: NOW - DAY }), -1);

const retry = { expiration_at_ms: NOW, grace_period_expiration_at_ms: NOW + 16 * DAY };
check('a failed payment keeps Plus through the grace period', left('BILLING_ISSUE', retry), 16);
check('...and never shortens anything', run('BILLING_ISSUE', retry).extendOnly, true);
check('an event without an expiry changes nothing', left('RENEWAL', { expiration_at_ms: null }), 'skip');
for (const type of ['TEST', 'SUBSCRIPTION_PAUSED', 'SOMETHING_NEW', undefined]) check(`${type} changes nothing`, left(type), 'skip');

check('a test purchase is worth a day at most', left('INITIAL_PURCHASE', { environment: 'SANDBOX', expiration_at_ms: NOW + 365 * DAY }), 1);
check('...and cannot shorten a real one', run('RENEWAL', { environment: 'SANDBOX' }).extendOnly, true);
check('...nor end it', left('EXPIRATION', { environment: 'SANDBOX' }), 'skip');
check('...nor move it', run('TRANSFER', { environment: 'SANDBOX', transferred_from: [ANN], transferred_to: [BEA] }).kind, 'skip');

check('bought before signing in: the real account is found', run('INITIAL_PURCHASE', { app_user_id: '$RCAnonymousID:1', aliases: ['$RCAnonymousID:1', BEA] }).user, BEA);
check('nobody to credit', left('INITIAL_PURCHASE', { app_user_id: '$RCAnonymousID:1' }), 'skip');
check(
  'a transfer moves it',
  run('TRANSFER', { app_user_id: undefined, transferred_from: ['$RCAnonymousID:1', ANN], transferred_to: [BEA] }),
  { kind: 'move', from: [ANN], to: BEA, at: NOW },
);
check('a transfer to nobody is ignored', run('TRANSFER', { transferred_from: [ANN], transferred_to: ['$RCAnonymousID:1'] }).kind, 'skip');
check('the time is when it happened', run('RENEWAL', { event_timestamp_ms: NOW - DAY }).at, NOW - DAY);
check('...but never in the future', run('RENEWAL', { event_timestamp_ms: NOW + DAY }).at, NOW);
check('stores', [run('RENEWAL').store, run('RENEWAL', { store: 'PLAY_STORE' }).store], ['app_store', 'play']);

// The order is kept by the database, in the same statement that writes.
const sql = read('migrations', '0050_billing_events.sql');
check('an older event does not overwrite a newer one', sql.includes('where s.event_at is null or s.event_at <= excluded.event_at'), true);
for (const f of ['apply_subscription_event', 'move_subscription']) {
  check(`no phone may call ${f}`, new RegExp(`revoke execute on function ${f}\\([^;]*from public, anon, authenticated;`).test(sql), true);
}
const fn = read('functions', 'billing-webhook', 'index.ts');
check('the function writes only through them', /\.from\('subscriptions'\)/.test(fn), false);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
