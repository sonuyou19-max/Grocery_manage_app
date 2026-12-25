/**
 * Asks the real AI about every saved recipe, once, and keeps the answers.
 *
 *   RECIPE_AI_URL=… RECIPE_AI_KEY=… RECIPE_AI_JWT=… node scripts/recipes/record.mjs [lang|id]
 *
 * This is the one script here that COSTS MONEY, about six cents for all of them,
 * so nothing runs it by itself. Everything else replays answers.json for free.
 * Needed again only when SYSTEM_PROMPT or the model changes.
 *
 * The address is a function that passes `system` and `content` on to the same
 * model with the same settings as recipe-import. It is put up for the run and
 * taken down after it: the AI key lives on the server and stays there.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { HERE, arrival, loadRecipes } from './load.mjs';
import { importRecipe, lastRequest, promptMark } from './run.mjs';

const { RECIPE_AI_URL: url, RECIPE_AI_KEY: key, RECIPE_AI_JWT: jwt } = process.env;
if (!url || !key) throw new Error('RECIPE_AI_URL and RECIPE_AI_KEY are needed');
const STOP_AT = Number(process.env.RECIPE_AI_MAX_CENTS ?? 15);
const FILE = join(HERE, 'answers.json');

const recipes = loadRecipes(process.argv[2]);
// What the import sends is taken from the import itself, one at a time.
const jobs = [];
for (const [i, r] of recipes.entries()) {
  await importRecipe(arrival(r, i), () => null);
  jobs.push({ id: r.id, system: lastRequest.system, content: lastRequest.messages[0].content });
}

const old = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { answers: {} };
const answers = old.prompt === promptMark() ? { ...old.answers } : {};
// Answered already, to these same instructions: not paid for twice.
for (let i = jobs.length - 1; i >= 0; i -= 1) if (answers[jobs[i].id]) jobs.splice(i, 1);
let cents = 0;
const failed = [];
const times = [];
async function worker() {
  for (let job; (job = jobs.shift()); ) {
    if (cents >= STOP_AT) {
      failed.push(`${job.id}: not asked, ${STOP_AT} cents are spent`);
      continue;
    }
    const start = Date.now();
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-key': key, ...(jwt ? { authorization: `Bearer ${jwt}` } : {}) },
      body: JSON.stringify({ system: job.system, content: job.content }),
    }).catch((e) => ({ ok: false, status: e.message, text: async () => '' }));
    if (!res.ok) {
      failed.push(`${job.id}: ${res.status} ${(await res.text()).slice(0, 200)}`);
      continue;
    }
    const got = await res.json();
    cents += got.cents;
    times.push(Date.now() - start);
    if (got.stop !== 'end_turn') failed.push(`${job.id}: stopped by ${got.stop}`);
    answers[job.id] = got.text;
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

const sorted = Object.fromEntries(Object.keys(answers).sort().map((id) => [id, answers[id]]));
writeFileSync(FILE, `${JSON.stringify({ prompt: promptMark(), answers: sorted }, null, 1)}\n`);
times.sort((a, b) => a - b);
console.log(`${times.length} answers, ${cents.toFixed(2)} cents, half within ${times[times.length >> 1]} ms, slowest ${times.at(-1)} ms`);
if (failed.length) console.log(failed.join('\n'));
