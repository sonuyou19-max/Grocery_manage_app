#!/usr/bin/env node
/**
 * One scan, from two readings to one answer.
 *
 * The real receipt-scan function, with a pretend AI that says what it is told to.
 * A receipt is read twice because prices on the wrong products still add up; this
 * checks what happens when the readings agree, when they do not, and when one or
 * both never come. The rule: two answers nobody could choose between are shown to
 * the shopper as exactly that.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import ts from 'typescript';

const FUNCTIONS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'supabase', 'functions');
const asUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const compile = (file) =>
  ts.transpileModule(readFileSync(join(FUNCTIONS, file), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;

const queue = [];
const asked = [];
class APIError extends Error {
  constructor(status) {
    super('refused');
    this.status = status;
  }
}
class Anthropic {
  static APIError = APIError;
  messages = {
    create: async (request) => {
      asked.push(request);
      const next = queue.shift();
      if (next instanceof Error) throw next;
      // Newer models can open with their thinking, so the pretend one always does.
      const content = [{ type: 'thinking', thinking: '' }, { type: 'text', text: typeof next === 'string' ? next : JSON.stringify(next) }];
      return { model: request.model, content, usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' };
    },
  };
}
const taught = [];
globalThis.__flow = { Anthropic, taught };
let handler;
globalThis.Deno = { env: { get: () => 'x' }, serve: (h) => (handler = h) };

const reconcile = asUrl(compile('_shared/receipt-reconcile.ts'));
const parts = {
  'npm:@anthropic-ai/sdk@0.39.0': asUrl('export default globalThis.__flow.Anthropic;'),
  'npm:zod@3.24.1': pathToFileURL(createRequire(import.meta.url).resolve('zod')).href,
  '../_shared/ai-model.ts': asUrl(compile('_shared/ai-model.ts')),
  '../_shared/receipt-agree.ts': asUrl(compile('_shared/receipt-agree.ts')),
  '../_shared/receipt-reconcile.ts': reconcile,
  '../_shared/receipt-tidy.ts': asUrl(compile('_shared/receipt-tidy.ts').replace(/'\.\/receipt-reconcile\.ts'/, () => `'${reconcile}'`)),
  '../_shared/rate-limit.ts': asUrl(
    "export const clientIp = () => '1'; export const callerBucket = () => 'user:1'; export const reserveBudget = async () => ({ denied: null, charge: (call) => call() });",
  ),
  '../_shared/scan-jobs.ts': asUrl('export const readJob = async () => null; export const sweepJobs = async () => {}; export const writeJob = async () => {};'),
  '../_shared/lexicon.ts': asUrl('export const offerToLexicon = async (o) => { globalThis.__flow.taught.push(o.term); };'),
};
let code = compile('receipt-scan/index.ts');
for (const [name, url] of Object.entries(parts)) {
  if (!code.includes(`'${name}'`)) throw new Error(`receipt-scan no longer imports ${name}`);
  code = code.replace(`'${name}'`, () => `'${url}'`);
}
await import(asUrl(code));

let failures = 0;
const say = console.log;
async function scan(what, answers, want) {
  queue.length = asked.length = taught.length = 0;
  queue.push(...answers);
  console.log = () => {};
  const res = await handler(
    new Request('http://f/', { method: 'POST', body: JSON.stringify({ images: [{ media: 'image/jpeg', data: 'AAAA' }], language: 'en' }) }),
  );
  const body = await res.json();
  await new Promise((r) => setTimeout(r));
  console.log = say;
  const got = {
    status: res.status,
    calls: asked.length,
    prices: body.lines?.map((l) => l.totalCents),
    sure: body.reconciled,
    unsure: body.problems?.find((p) => p.code === 'prices')?.rows,
    taught: taught.length,
  };
  const bad = Object.keys(want).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(want[k]));
  failures += bad.length > 0;
  say(`${bad.length ? 'FAIL' : 'ok  '} ${what}`);
  for (const k of bad) say(`  ${k}: expected ${JSON.stringify(want[k])}, got ${JSON.stringify(got[k])}`);
}

const row = (raw, totalCents) => ({ raw, kind: 'item', totalCents, expanded: raw, translated: raw, emoji: '🥛', confidence: 'high' });
const paper = (...prices) => ({ store: 'X', paidCents: 600, lines: ['MELK', 'KAAS', 'BROOD'].flatMap((n, i) => (prices[i] ? [row(n, prices[i])] : [])) });
const right = paper(100, 200, 300);
const swapped = paper(200, 100, 300);
const busy = new APIError(529);
const good = { status: 200, prices: [100, 200, 300], sure: true, unsure: undefined, taught: 3 };
const doubt = { status: 200, calls: 3, prices: [200, 100, 300], sure: false, unsure: [0, 1], taught: 0 };

say('two readings');
await scan('that agree are the answer', [right, right], { ...good, calls: 2 });
await scan('one garbled: the other is the answer', ['{"lines": [', right], { ...good, calls: 2 });
await scan('one refused: the same', [right, busy], { ...good, calls: 2 });
await scan('neither comes: the shopper is told it is busy', [busy, busy], { status: 503, calls: 2 });
await scan('one misread a digit: the total says which', [paper(100, 260, 300), right], { ...good, calls: 2 });
await scan('...whichever came first', [right, paper(100, 260, 300)], { ...good, calls: 2 });

say('\ntwo readings that both add up and differ');
const look = (...cents) => ({ fixes: cents.map((totalCents, i) => ({ i, totalCents })) });
await scan('a third look at those rows settles it', [swapped, right, look(100, 200)], { ...good, calls: 3 });
const shown = JSON.parse(asked[2].messages[0].content.find((c) => c.text?.startsWith('{')).text).lines;
failures += !(shown[0].totalCents === null && shown[1].totalCents === null && shown[2].totalCents === 300);
say(`${shown[0].totalCents === null && shown[1].totalCents === null ? 'ok  ' : 'FAIL'} ...without being shown either answer`);
await scan('it fails: the shopper is asked about both', [swapped, right, busy], doubt);
await scan('it finds nothing: the same', [swapped, right, { fixes: [] }], doubt);
await scan('it makes things worse: the same', [swapped, right, look(900, 200)], doubt);
await scan('a different number of products: read again whole', [paper(100, 0, 500), right, right], { ...good, calls: 3 });

say(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
