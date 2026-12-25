/**
 * Every saved recipe through the real import, and every difference listed.
 *
 *   pnpm --filter mobile check:recipe-set              all of them
 *   pnpm --filter mobile check:recipe-set -- pl        one language, or one recipe
 *   pnpm --filter mobile check:recipe-set -- pl --show what the app would show
 */
import { SHAPES, loadRecipes } from './recipes/load.mjs';
import { READERS, arrival, importRecipe, mark, nameFaults, promptMark, recorded, standIn } from './recipes/run.mjs';

const args = process.argv.slice(2).filter((a) => a !== '--');
const show = args.includes('--show');
const quiet = args.includes('--brief');
const unknown = new Set();
const only = args.find((a) => !a.startsWith('--'));
const recipes = loadRecipes(only);

let bad = 0;
const answered = recorded();
for (const [reader, how] of [...Object.entries(READERS), ['recorded', null]]) {
  const all = [];
  const per = {};
  for (const [i, r] of recipes.entries()) {
    if (reader === 'recorded' && !answered.answers[r.id]) continue;
    const result = await importRecipe(arrival(r, i), reader === 'recorded' ? () => answered.answers[r.id] : standIn(r, how));
    const m = mark(r, result, { loose: reader === 'absent' || reader === 'translated' });
    all.push(...m.faults);
    if (args.includes('--unknown') && reader === 'careful') for (const x of m.rows) if (x.aisle === 'other' || !x.picture) unknown.add(`${r.lang} ${x.aisle === 'other' ? 'no section' : 'no photo  '} ${x.name}`);
    const p = (per[r.lang] ??= { lines: 0, faults: 0, unsorted: 0, pictures: 0, rows: 0 });
    p.lines += m.lines ?? 0;
    p.faults += m.faults.length;
    p.unsorted += m.unsorted;
    p.rows += m.rows.length;
    p.pictures += m.rows.filter((x) => x.picture).length;
    if (show && reader === 'careful') {
      console.log(`\n${r.id}: ${result.name} (${result.servings ?? '?'})`);
      for (const x of m.rows) console.log(`  ${x.name.padEnd(34)} ${String(x.quantity ?? '-').padStart(5)} ${(x.unit ?? '').padEnd(4)} ${x.aisle.padEnd(11)} ${x.emoji} ${x.picture ?? '-'}`);
    }
  }
  const kinds = {};
  for (const f of all) kinds[f.what] = (kinds[f.what] ?? 0) + 1;
  console.log(`\n== ${reader}: ${all.length} differences ${JSON.stringify(kinds)}`);
  console.log(Object.entries(per).map(([l, p]) => `   ${l} ${p.lines} things, ${p.faults} wrong, ${p.unsorted} without a section, ${p.pictures}/${p.rows} with a photo`).join('\n'));
  if (!quiet) for (const f of all) console.log(`   ${f.what.padEnd(8)} ${f.id.padEnd(24)} ${String(f.item).padEnd(30)} got ${JSON.stringify(f.got)} want ${JSON.stringify(f.want)}`);
  bad += all.length;
}
const silent = recipes.filter((r) => !answered.answers[r.id]);
if (silent.length) console.log(`\nNOTE  the real AI was never asked about ${silent.map((r) => r.id).join(', ')}`);
if (answered.prompt !== promptMark()) console.log('\nNOTE  the instructions to the AI have changed since it was asked. What it says to the new ones is not known (recipes/README.md).');

// The same recipes, in every shape a site may serve them.
for (const [shape, html] of Object.entries(SHAPES)) {
  const all = [];
  const pages = recipes.filter((r) => r.kind === 'page' || r.kind === 'web');
  for (const r of pages) all.push(...mark(r, await importRecipe({ url: 'https://example.com/recipe', html: html(r) }, standIn(r, READERS.careful))).faults);
  console.log(`${all.length ? 'FAIL' : 'ok  '} ${pages.length} pages, ${shape}${all.length ? `: ${all.length} differences` : ''}`);
  if (!quiet) for (const f of all.slice(0, 12)) console.log(`   ${f.what.padEnd(8)} ${f.id.padEnd(24)} ${String(f.item).padEnd(30)} got ${JSON.stringify(f.got)} want ${JSON.stringify(f.want)}`);
  bad += all.length;
}

// Common ingredients on their own: is each one filed where it belongs?
if (!only || only.length === 2) {
  const { faults, total, pictures } = nameFaults(only);
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  console.log(`${faults.length ? 'FAIL' : 'ok  '} ${sum(total)} ingredient names, ${sum(pictures)} with a photo`);
  for (const f of faults) console.log(`   section  ${f.lang} ${f.name.padEnd(30)} got ${f.got} want ${f.want}`);
  bad += faults.length;
}
if (unknown.size) console.log(`\n${[...unknown].sort().join('\n')}`);
console.log(bad === 0 ? `\nALL PASS (${recipes.length} recipes)` : `\n${bad} DIFFERENCE(S)`);
process.exit(bad === 0 ? 0 : 1);
