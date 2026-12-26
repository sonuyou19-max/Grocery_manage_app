/**
 * Pictures of the "My recipes" mockup.
 *
 *   node tester/mockups/recipes/run.mjs            all of them, light and dark
 *   node tester/mockups/recipes/run.mjs cook dark  only the ones whose name has these words
 *   node tester/mockups/recipes/run.mjs --page     a page to tap through, in tester/out/mockup-recipes/page
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { HERE, OUT, startApp } from '../../app.mjs';
import { playwright, PORT } from '../../phone.mjs';

const DIR = join(OUT, 'mockup-recipes');
const BUNDLE = `http://localhost:${PORT}/apps/mobile/tester/mockups/recipes/entry.bundle?platform=web&dev=true&hot=false&lazy=false&transform.engine=hermes&transform.routerRoot=src%2Fapp&transform.reactCompiler=true`;
export const PAGE = (src) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>My recipes</title><style>html,body{height:100%;margin:0;overflow:hidden}#root{display:flex;height:100%;flex:1}*{scrollbar-width:none;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}input[readonly]{field-sizing:content}</style></head><body><div id="root"></div><script src="${src}"></script></body></html>`;

const SHOTS = {
  '1-lists': 'screen=lists',
  '2-all': 'screen=all',
  '3-recipe': 'screen=recipe',
  '4-steps': 'screen=recipe&scrolled=1',
  '5-cook-start': 'screen=cook&step=0',
  '6-cook-timer': 'screen=cook&step=3&timer=3&left=1122',
  '7-cook-next': 'screen=cook&step=5&timer=3&left=412',
  '8-used': 'screen=used',
  '9-list': 'screen=list',
  '10-link-only': 'screen=recipe&recipe=gratin',
};
/** Pictures that the names on the screens lead to, but data.ts does not spell as a file. */
const LISTED = ' egg-noodle onion garlic chicken-broth olive-oil parsley butter bread banana milk coffee-beans ground-coffee egg apple cream gruyere-cheese potato carrot celery chicken-thighs';
const words = process.argv.slice(2).filter((w) => w !== '--page');
const SIZES = { light: [390, 844, 2, 'light'], dark: [390, 844, 2, 'dark'], small: [360, 640, 1, 'light'] };

const stop = await startApp();
if (process.argv.includes('--page')) {
  await page();
  stop();
  process.exit(0);
}
const browser = await playwright().chromium.launch();
mkdirSync(DIR, { recursive: true });
const jobs = Object.keys(SIZES).flatMap((size) => Object.keys(SHOTS).map((name) => [`${name}-${size}`, SHOTS[name], SIZES[size]]))
  .filter(([name]) => !words.length || words.every((w) => name.includes(w)));
await fetch(BUNDLE).then((r) => r.text()).then((t) => { if (t.length < 1e5) throw new Error(t.slice(0, 1500)); });
let bad = 0;
async function worker() {
  for (let job; (job = jobs.shift()); ) {
    const [name, query, [width, height, deviceScaleFactor, colorScheme]] = job;
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor, colorScheme, hasTouch: true });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => { bad += 1; console.log(name, 'crash:', e.message.slice(0, 300)); });
    await pg.route('**/mockup?*', (r) => r.fulfill({ contentType: 'text/html', body: PAGE(BUNDLE) }));
    await pg.goto(`http://localhost:${PORT}/mockup?bar=1&${query}`);
    await pg.waitForFunction(() => document.getElementById('root').innerText.length > 40, null, { timeout: 60000 });
    await pg.waitForTimeout(1600);
    await pg.screenshot({ path: join(DIR, `${name}.png`) });
    await ctx.close();
  }
}
await Promise.all([worker(), worker(), worker()]);
await browser.close();
stop();
console.log(bad ? `${bad} problems` : `done, in ${DIR}`);
process.exit(bad ? 1 : 0);

/** One folder that runs without Expo: the shipped kind of bundle, the pictures and fonts it names, and a page around it. */
async function page() {
  const to = join(DIR, 'page');
  mkdirSync(join(to, 'a'), { recursive: true });
  const [js, data] = await Promise.all([
    fetch(BUNDLE.replace('dev=true', 'dev=false&minify=true')).then((r) => r.text()),
    readFileSync(join(import.meta.dirname, 'data.ts'), 'utf8'),
  ]);
  if (js.length < 1e6) throw new Error(js.slice(0, 1500));
  const used = new Set(['Ionicons.ttf', 'SofiaSansCondensed_900Black.ttf', ...(data + LISTED).match(/[a-z]+(-[a-z]+)*/g).map((w) => `${w}.webp`)]);
  const out = js
    .replace(/\/assets\/\?unstable_path=([^"'\\]+)/g, (_, path) => {
      const from = resolve(HERE, '..', decodeURIComponent(path));
      const name = basename(from);
      if (used.has(name) && existsSync(from)) cpSync(from, join(to, 'a', name));
      return `a/${name}`;
    })
    // A drawing has no business knowing where the real lists are.
    .replace(/https:\/\/[a-z]+\.supabase\.co/g, 'https://mockup.invalid')
    .replace(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g, 'none')
    .replace(/\n\/\/# source(MappingURL|URL)=.*/g, '');
  writeFileSync(join(to, 'app.js'), out);
  writeFileSync(join(to, 'phone.html'), PAGE('app.js').replace('<div id="root">', '<script>addEventListener("hashchange",()=>location.reload())</script><div id="root">'));
  cpSync(join(import.meta.dirname, 'page.html'), join(to, 'index.html'));
  console.log(`done, in ${to}, ${Math.round(out.length / 1e5) / 10} MB`);
}
