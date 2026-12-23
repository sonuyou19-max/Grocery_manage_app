/**
 * AI spend-cap arithmetic check.
 *
 * This is the code that decides whether a bill can run away, and every one of
 * its failure modes is silent — a cap that is too high, an off-by-one that
 * refuses the last legitimate call of the day, or a NaN from a typo'd
 * environment variable all look exactly like normal operation until someone
 * reads an invoice. None of it has a UI, so this is the only place it gets
 * exercised.
 *
 * Seven things it pins:
 *
 *  1. **Integer money.** Everything is micro-USD in whole numbers. A single
 *     float in this path drifts, silently, in whichever direction the error
 *     accumulates.
 *
 *  2. **The reservation is never smaller than the real cost.** The whole
 *     concurrency argument rests on that: reserve the worst case, refund the
 *     difference. Under-reserving would let a burst through the check before
 *     any of it settled.
 *
 *  3. **Global before caller.** When the platform ceiling trips, a caller who
 *     has barely used the app must be told that, not sent chasing a personal
 *     limit they never hit.
 *
 *  4. **A bad env var falls back rather than becoming NaN.** `NaN > cap` is
 *     false, so a typo'd override would wave every request through — the exact
 *     opposite of what the variable was set to do.
 *
 *  5. **Every model at its own price.** One price for all of them booked the
 *     dearest calls in the app at half of what they cost.
 *
 *  6. **The hold is given back once.** The real rate-limit module, against a
 *     pretend ledger: a second call adds to the day, and a failed one costs
 *     nothing. Four days of receipts were once booked as free.
 *
 *  7. **A made-up address buys nothing.** All guests share one budget.
 *
 * Run with `pnpm --filter mobile check:ai-cost`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, '..', '..', '..', 'supabase', 'functions', '_shared', 'ai-cost.ts');

const { outputText } = ts.transpileModule(readFileSync(SRC, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const mod = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

let failures = 0;
const check = (name, actual, expected) => {
  const ok = Object.is(actual, expected);
  if (!ok) {
    failures += 1;
    console.log(`FAIL ${name}\n  expected ${String(expected)}\n  actual   ${String(actual)}`);
  } else {
    console.log(`ok   ${name}`);
  }
  return ok;
};
const checkTrue = (name, actual) => check(name, actual, true);

/* ------------------------------------------------------------ integer money */

const HAIKU45 = 'claude-haiku-4-5-20251001';
check('1000 input tokens costs 100 micros', mod.costMicros(1000, 0), 100);
check('1000 output tokens costs 500 micros', mod.costMicros(0, 1000), 500);
check('mixed adds up', mod.costMicros(1500, 300), 150 + 150);
check('a price of a tenth adds no stray micro', mod.costMicros(30, 0), 3);
check('...and a part of one is rounded up, never away', mod.costMicros(1, 0), 1);
check('zero is zero', mod.costMicros(0, 0), 0);
// Every path must yield a whole number — one float here and the ledger drifts.
for (const [i, o] of [[1, 1], [7, 3], [1234, 567], [999999, 1]]) {
  checkTrue(`cost(${i},${o}) is an integer`, Number.isInteger(mod.costMicros(i, o)));
}
// Garbage from a malformed API response must not poison the ledger.
check('negative input is treated as zero', mod.costMicros(-500, 0), 0);
check('NaN is treated as zero', mod.costMicros(NaN, NaN), 0);
check('undefined is treated as zero', mod.costMicros(undefined, undefined), 0);
check('fractional tokens round', mod.costMicros(10.4, 0, HAIKU45), 10);
check('a dated model id finds its price', mod.costMicros(1000, 1000, 'claude-haiku-4-5-20251001'), 6000);
check('the careful model costs what it costs', mod.costMicros(1000, 1000, 'claude-sonnet-5'), 12000);
check('an unknown model is charged as the dearest', mod.costMicros(1000, 1000, 'claude-whatever-9'), 12000);

/* -------------------------------------------- the reservation bounds reality */

// The core safety property. If this ever fails, the concurrency argument in
// migration 0022 stops holding and a burst can outrun the cap.
const PROMPTS = ['', 'milk', 'x'.repeat(1000), 'x'.repeat(8192), 'ü'.repeat(400)];
for (const p of PROMPTS) {
  for (const maxTokens of [140, 220, 1024]) {
    const reserved = mod.worstCaseMicros(p, maxTokens);
    // Real usage can never exceed the estimate's input assumption by much, but
    // output is hard-capped by the API at maxTokens — so the reservation must
    // cover at least the full output ceiling.
    const outputCeiling = mod.costMicros(0, maxTokens);
    checkTrue(
      `reservation(${p.length} chars, ${maxTokens}) covers the output ceiling`,
      reserved >= outputCeiling,
    );
  }
}
checkTrue('an empty prompt still reserves something', mod.worstCaseMicros('', 140) > 0);
checkTrue(
  'a longer prompt reserves more',
  mod.worstCaseMicros('x'.repeat(4000), 140) > mod.worstCaseMicros('x'.repeat(40), 140),
);

// Concretely: quick-add-parse is by far the most expensive reservation, which
// is the fact that made "120 quick-adds ≈ 400 categorizes" wrong.
const quickAdd = mod.worstCaseMicros('x'.repeat(1000), 1024);
const categorize = mod.worstCaseMicros('milk', 140);
checkTrue('quick-add reserves far more than categorize', quickAdd > categorize * 5);

/* ------------------------------------------------------------- the verdict */

const caps = { callerMicros: 250_000, globalMicros: 25_000_000, guestMicros: 2_000_000, fnCalls: 400 };
const under = { callerMicros: 100, globalMicros: 100, fnCalls: 1 };

check('a fresh caller is allowed', mod.verdict(under, caps).allowed, true);

// Boundary. The totals already include this call's reservation, so landing
// EXACTLY on the cap means the allowance was spent, not exceeded. Getting this
// backwards refuses the last legitimate call of every single day.
check(
  'exactly at the caller cap is still allowed',
  mod.verdict({ ...under, callerMicros: caps.callerMicros }, caps).allowed,
  true,
);
check(
  'one micro over the caller cap is refused',
  mod.verdict({ ...under, callerMicros: caps.callerMicros + 1 }, caps).reason,
  'caller_budget',
);
check(
  'exactly at the global cap is still allowed',
  mod.verdict({ ...under, globalMicros: caps.globalMicros }, caps).allowed,
  true,
);
check(
  'one micro over the global cap is refused',
  mod.verdict({ ...under, globalMicros: caps.globalMicros + 1 }, caps).reason,
  'global_budget',
);
check(
  'over the call cap is refused',
  mod.verdict({ ...under, fnCalls: caps.fnCalls + 1 }, caps).reason,
  'caller_calls',
);

// Precedence: when the platform is over budget, that is the true reason, even
// for a caller who is also over their own. Reporting the personal limit would
// send someone chasing the wrong problem.
check(
  'global trips before caller',
  mod.verdict(
    { callerMicros: caps.callerMicros + 1, globalMicros: caps.globalMicros + 1, fnCalls: 1 },
    caps,
  ).reason,
  'global_budget',
);
check(
  'global trips before the call cap',
  mod.verdict(
    { callerMicros: 0, globalMicros: caps.globalMicros + 1, fnCalls: caps.fnCalls + 1 },
    caps,
  ).reason,
  'global_budget',
);

/* --------------------------------------------------------- env var handling */

const env = (map) => (key) => map[key];

const defaults = mod.capsFromEnv('categorize', env({}));
check('default caller cap', defaults.callerMicros, 1_000_000);
check('default cap per guest address', mod.capsFromEnv('categorize', env({}), true).callerMicros, 250_000);
check('default cap for all guests', defaults.guestMicros, 2_000_000);
check('default global cap', defaults.globalMicros, 25_000_000);
check('default call cap comes from the per-function table', defaults.fnCalls, 400);
check(
  'an unknown function still gets a call cap',
  mod.capsFromEnv('not-a-function', env({})).fnCalls,
  100,
);

const overridden = mod.capsFromEnv(
  'categorize',
  env({ AI_DAILY_CAP_MICROS_CALLER: '500', AI_DAILY_CAP_MICROS_GLOBAL: '9000' }),
);
check('caller override applies', overridden.callerMicros, 500);
check('global override applies', overridden.globalMicros, 9000);

// The dangerous cases. `NaN > cap` is false, so a cap that became NaN would
// wave through every request — the precise opposite of setting the variable.
for (const bad of ['', 'lots', 'NaN', '-1', '0', 'null', '1e', 'abc123']) {
  const got = mod.capsFromEnv('categorize', env({ AI_DAILY_CAP_MICROS_GLOBAL: bad }));
  checkTrue(
    `a global cap of "${bad}" falls back to the default`,
    got.globalMicros === 25_000_000,
  );
}
check(
  'a fractional override is floored, not left fractional',
  mod.capsFromEnv('categorize', env({ AI_DAILY_CAP_MICROS_CALLER: '10.9' })).callerMicros,
  10,
);

/* ------------------------------------------ the guard, against a real ledger */

const FUNCTIONS = join(here, '..', '..', '..', 'supabase', 'functions');
const ledger = { rows: {} };
globalThis.__ledger = {
  createClient: () => ({
    // The same arithmetic as adjust_ai_budget in migration 0049.
    rpc: async (_fn, a) => {
      const row = (ledger.rows[`${a.p_bucket}|${a.p_fn}`] ??= { bucket: a.p_bucket, cost: 0, calls: 0 });
      row.cost = Math.max(0, row.cost + a.p_delta_micros);
      row.calls = Math.max(0, row.calls + a.p_delta_calls);
      const sum = (f) => Object.values(ledger.rows).filter(f).reduce((n, r) => n + r.cost, 0);
      return {
        error: null,
        data: [{
          caller_micros: sum((r) => r.bucket === a.p_bucket),
          global_micros: sum(() => true),
          guest_micros: sum((r) => r.bucket.startsWith('ip:')),
          fn_calls: row.calls,
        }],
      };
    },
  }),
};
globalThis.Deno = { env: { get: () => undefined } };
const strip = (file) =>
  ts
    .transpileModule(readFileSync(join(FUNCTIONS, '_shared', file), 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    })
    .outputText.replace(/^import\s[\s\S]*?from\s*'[^']+';$/gm, '');
const { reserveBudget } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(
      `const { createClient } = globalThis.__ledger;\n${strip('ai-cost.ts')}\n${strip('rate-limit.ts')}`,
    ).toString('base64')
);

const token = `h.${Buffer.from(JSON.stringify({ sub: 'me', role: 'authenticated' })).toString('base64url')}.s`;
const member = () => new Request('http://f/', { headers: { authorization: `Bearer ${token}` } });
const guest = (ip) => new Request('http://f/', { headers: { 'x-forwarded-for': ip } });
const answer = (model, input_tokens, output_tokens) => async () => ({ model, usage: { input_tokens, output_tokens } });
const spent = () => Object.values(ledger.rows).reduce((n, r) => n + r.cost, 0);
const calls = () => Object.values(ledger.rows).reduce((n, r) => n + r.calls, 0);
const fresh = () => (ledger.rows = {});

fresh();
let g = await reserveBudget(member(), 'receipt-scan', 'x'.repeat(8000), 8192);
checkTrue('the worst case is held before the call', spent() >= 8192 * 0.5);
await g.charge(answer('claude-haiku-4-5-20251001', 10_000, 4_000));
check('one read is booked at its price', spent(), 30_000);
await g.charge(answer('claude-sonnet-5', 10_000, 4_000));
check('a second look ADDS its own', spent(), 30_000 + 60_000);
check('...and is still one scan', calls(), 1);

fresh();
for (let i = 0; i < 200; i += 1) {
  g = await reserveBudget(member(), 'quick-add-parse', 'milk', 1152);
  if (g.denied) break;
  await g.charge(async () => { throw Object.assign(new Error('overloaded'), { status: 529 }); }).catch(() => {});
}
checkTrue('an outage does not use up the day', !g.denied && spent() === 0 && calls() === 0);

fresh();
g = await reserveBudget(member(), 'quick-add-parse', 'milk', 1152);
await g.charge(async () => { throw Object.assign(new Error('bad request'), { status: 400 }); }).catch(() => {});
check('a rejected request costs nothing', spent(), 0);
check('...but counts, or it could be repeated for ever', calls(), 1);

fresh();
g = await reserveBudget(member(), 'receipt-scan', 'x', 8192);
await g.charge(answer('claude-haiku-4-5-20251001', 10_000, 4_000));
await g.charge(async () => { throw Object.assign(new Error('overloaded'), { status: 529 }); }).catch(() => {});
check('a second look that fails takes nothing back', spent() === 30_000 && calls() === 1, true);

fresh();
let served = 0;
for (let i = 0; i < 6000; i += 1) {
  g = await reserveBudget(guest(`10.0.${i >> 8}.${i & 255}`), 'quick-add-parse', 'milk', 1152);
  if (g.denied) break;
  served += 1;
  await g.charge(answer('claude-haiku-5-5', 600, 800));
}
checkTrue(`a new address per request stops at the guest budget (after ${served})`, g.denied?.status === 429 && spent() <= 2_000_000);
checkTrue('...while somebody signed in carries on', !(await reserveBudget(member(), 'quick-add-parse', 'milk', 1152)).denied);

fresh();
served = 0;
for (let i = 0; i < 30; i += 1) {
  // As receipt-scan holds it: the careful model, a photo, and the two reads beside it.
  g = await reserveBudget(member(), 'receipt-scan', 'x'.repeat(26_000 + 14_352), 17_600, 'claude-sonnet-5-6');
  if (g.denied) break;
  served += 1;
  // Two reads each, and a careful one for every third: dearer than the average
  // measured on the most awkward receipts we could make.
  await g.charge(answer('claude-haiku-5-5', 11_000, 7_000));
  await g.charge(answer('claude-haiku-5-5', 11_000, 7_000));
  if (i % 3 === 0) await g.charge(answer('claude-sonnet-5-6', 11_000, 2_000));
}
check('twenty ordinary receipts a day fit', served, 20);

/* ---------------------------------------------------------- and its callers */

for (const f of readdirSync(FUNCTIONS).filter((d) => !d.startsWith('_') && !d.includes('.'))) {
  const src = readFileSync(join(FUNCTIONS, f, 'index.ts'), 'utf8');
  const made = (src.match(/\.messages\.create\(/g) ?? []).length;
  if (made === 0) continue;
  // Named in one place, so a new model is priced once and for all of them.
  checkTrue(`${f}: asks for the shared model`, /from '\.\.\/_shared\/ai-model\.ts'/.test(src) && !/'claude-/.test(src));
  checkTrue(`${f}: reads the answer by its type, not its place`, !/content\[0\]/.test(src));
  const booked = (src.match(/guard\.charge\(\(\) =>\s*anthropic\.messages\.create\(/g) ?? []).length;
  check(`${f}: every model call is booked`, booked, made);
}
const models = readFileSync(join(FUNCTIONS, '_shared', 'ai-model.ts'), 'utf8');
for (const [, id] of models.matchAll(/'(claude-[a-z0-9.-]+)'/g)) {
  checkTrue(`${id} has a price`, Object.keys(mod.PRICES).some((m) => id === m || id.startsWith(`${m}-`)));
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
