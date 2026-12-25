/**
 * The pictures for the app stores, taken in the real app with invented data.
 *
 *   node tester/store.mjs            all seven languages
 *   node tester/store.mjs de pl      only these
 *   node tester/store.mjs --site     only the crops for korb.app, from the last run
 *
 * They end up in tester/out/store/<language>/<size>/. The sizes are what the
 * stores ask for: Apple's large iPhone, Apple's medium iPhone (the one it
 * insists on), and Google, which takes nothing longer than twice its width.
 *
 * The same screens, cropped, go to /site/pictures for the web page.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { appWords } from '../scripts/app-words.mjs';
import { line, receipt } from './ai.mjs';
import { HERE, OUT, startApp } from './app.mjs';
import { alex, item, list, signedIn } from './homes.mjs';
import { Phone, playwright } from './phone.mjs';
import { Server } from './server.mjs';
import { CAPTIONS, THINGS } from './store-words.mjs';

const APP = resolve(HERE, '..');
const STORE = join(OUT, 'store');
const SIZES = { 'iphone-large': [1320, 2868], 'iphone-medium': [1179, 2556], 'google-phone': [1080, 1920] };
/** Front, rim and slots of the app's own baskets (lib/list-tint). */
const GREEN = ['#1F6B3A', '#2F8650', '#174F2B'];
const BLUE = ['#2456A6', '#3B6FC2', '#1A407D'];
const PURPLE = ['#5A3A93', '#7452B0', '#432B6E'];
const TEAL = ['#0E6A67', '#1E8783', '#0A4E4C'];
/** In the order the stores show them. */
const PICTURES = { home: GREEN, list: BLUE, quick: PURPLE, receipt: TEAL, pantry: GREEN, recipe: BLUE, insights: PURPLE };
const REGION = { en: 'GB', de: 'DE', fr: 'FR', it: 'IT', es: 'ES', nl: 'NL', pl: 'PL' };
const MONEY = { en: ['GBP', 0.85], pl: ['PLN', 3.6] };

const words = process.argv.slice(2).filter((w) => w !== '--site');
const siteOnly = process.argv.includes('--site');
const languages = words.length ? words : Object.keys(CAPTIONS);
for (const l of languages) if (!CAPTIONS[l]) throw new Error(`no language called ${l}`);

/** Gives a list an id that the app draws in the n-th of its six basket colours. */
function paint(server, l, n) {
  const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193), 0x811c9dc5) >>> 0;
  let i = 0;
  let id;
  do id = `cccccccc-0000-4000-8000-${String(++i).padStart(12, '0')}`;
  while (hash(id) % 6 !== n);
  for (const r of [...server.t.list_items, ...server.t.pantry_items]) {
    if (r.list_id === l.id) r.list_id = id;
    if (r.home_list_id === l.id) r.home_list_id = id;
  }
  l.id = id;
}

const stopApp = siteOnly ? () => {} : await startApp();
const browser = await playwright().chromium.launch();
if (!siteOnly) rmSync(join(STORE, 'shots'), { recursive: true, force: true });

async function photograph(language) {
  const say = (name) => THINGS[language][name] ?? name;
  const t = appWords(language); // so a button is found by its name in every language
  const [currency, rate] = MONEY[language] ?? ['EUR', 1];
  const price = (cents) => (rate === 1 ? cents : Math.max(49, Math.round((cents * rate) / 10) * 10 - 1));
  const shops = [1, 2, 3, 4, 1].map((n) => say(`shop ${n}`));

  const server = new Server();
  server.selling = false; // as it is for everyone at the start
  const home = alex(server, { say, shops });
  const barbecue = list(server, home.home, say('Barbecue'), 2);
  item(server, barbecue, say('Chicken breast'), 'meat_fish', { price_cents: 749 });
  item(server, barbecue, say('Tomatoes'), 'fruit_veg', { price_cents: 229 });
  item(server, barbecue, say('Bread'), 'bakery', { price_cents: 349 });
  // A list's colour comes from its id.
  paint(server, home.weekly, 0);
  paint(server, home.brunch, 1);
  paint(server, barbecue, 4);
  const sam = server.person('sam@example.com');
  server.t.household_members.push({ household_id: home.home.id, user_id: sam.id, role: 'member', display_name: 'Sam', joined_at: new Date(Date.now() - 1e10).toISOString() });
  for (const table of ['price_entries', 'list_items']) {
    for (const r of server.t[table]) Object.assign(r, { currency, price_cents: r.price_cents && price(r.price_cents) });
  }
  const on = (name) => server.t.list_items.find((i) => i.name === say(name));
  Object.assign(on('Bread'), { checked: true, checked_at: new Date().toISOString() });
  Object.assign(on('Coffee'), { claimed_by: sam.id, claimed_at: new Date().toISOString() });

  const known = { Butter: ['dairy_eggs', '🧈'], Avocados: ['fruit_veg', '🥑'], Rice: ['pantry', '🍚'], Milk: ['dairy_eggs', '🥛'], Eggs: ['dairy_eggs', '🥚'], Bananas: ['fruit_veg', '🍌'], Coffee: ['drinks', '☕'], Bread: ['bakery', '🍞'], Tomatoes: ['fruit_veg', '🍅'], Spaghetti: ['pantry', '🍝'], Garlic: ['fruit_veg', '🧄'], 'Olive oil': ['pantry', '🫒'], Parmesan: ['dairy_eggs', '🧀'] };
  const thing = (name, quantity, unit) => ({ name: say(name), category: known[name][0], emoji: known[name][1], group: null, quantity, unit });
  const bought = (name, cents, x) => line(`${say(name).toUpperCase()} ${x}`, say(name), price(cents), { category: known[name][0], emoji: known[name][1] });
  server.answer = async (helper) => {
    const body = {
      'quick-add-parse': { items: [thing('Butter', null, null), thing('Avocados', 2, 'pcs'), thing('Rice', 500, 'g')], language },
      'recipe-import': { name: say('Tomato pasta'), servings: 2, source: 'structured', items: [thing('Spaghetti', 250, 'g'), thing('Tomatoes', 400, 'g'), thing('Garlic', 2, 'pcs'), thing('Olive oil', 30, 'ml'), thing('Parmesan', 50, 'g')] },
      'receipt-scan': {
        ...receipt({ store: say('shop 1'), lines: [bought('Milk', 119, '3,5% 1L'), bought('Bananas', 169, '1KG'), bought('Eggs', 299, 'BIO 10'), bought('Coffee', 599, '500G'), bought('Bread', 349, '750G'), bought('Tomatoes', 229, '500G')] }),
        currency, language, decimalComma: language !== 'en',
      },
      'receipt-match': { matches: [] },
      'weekly-recap': { recap: say('recap') },
    }[helper];
    return body ? { status: 200, body } : { status: 404, body: { error: 'not in the pictures' } };
  };

  const shots = join(STORE, 'shots', language);
  mkdirSync(shots, { recursive: true });
  const p = await Phone.open(browser, server, {
    name: language, out: shots, language, region: REGION[language], scale: 3, film: false,
    holds: signedIn(server, home.me, { language, region: REGION[language] }),
  });
  // Room for the clock and the battery, which a browser does not have.
  const devtools = await p.ctx.newCDPSession(p.pg);
  await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 30, topMax: 30 } });
  const take = async (name) => {
    await p.settle();
    await p.pg.evaluate(() => document.activeElement?.blur?.());
    await p.pg.waitForTimeout(700); // things still landing in the basket
    await p.pg.evaluate(shrink);
    await p.pg.screenshot({ path: join(shots, `${name}.png`) });
  };
  const open = () => p.tap(new RegExp(`^${say('Weekly shop')}`));
  await p.start();
  await p.pg.waitForTimeout(1500);
  await take('home');

  await open();
  await take('list');

  await p.tap(t('listDetail.quickAdd'));
  await p.type(null, say('sentence'));
  await p.tap(t('quickAdd.addWithAi'));
  await p.pg.waitForTimeout(1200);
  await take('quick');
  await p.start();

  await open();
  await p.tap(t('listDetail.scanReceipt'));
  await p.photo(t('receiptSource.photosTitle'), join(OUT, 'receipt.jpg'));
  await p.tap(new RegExp(`^${t('receipt.scan')}$`));
  await p.expect(new RegExp(say('Bananas')), 'the receipt should be read', { wait: 15000 });
  await p.pg.waitForTimeout(1500);
  await take('receipt');
  await p.start();

  await p.tap(t('tabs.pantry'), { kind: 'tab' });
  await take('pantry');

  await p.tap(t('tabs.lists'), { kind: 'tab' });
  await p.tap(t('create.title'));
  await p.tap(t('create.recipeTitle'));
  await p.type(t('recipe.placeholder'), 'https://food.example/tomato-pasta');
  await p.tap(t('recipe.go'));
  await p.expect(say('Tomato pasta'), undefined, { wait: 12000 });
  await p.pg.waitForTimeout(1500);
  await take('recipe');
  await p.start();

  await p.tap(t('tabs.insights'), { kind: 'tab' });
  await p.pg.waitForTimeout(1500);
  await take('insights');
  for (const f of p.findings) console.log(`  ${language}: ${f.kind}: ${f.text}`);
  await p.close();
}

/** Runs in the page. A phone makes a tab's name smaller until it fits (to 0.7, floating-tab-bar); a browser cuts it off. */
function shrink() {
  for (const e of document.querySelectorAll('[role=tab] *')) {
    if (e.children.length || !e.textContent.trim()) continue;
    const text = document.createRange();
    text.selectNodeContents(e);
    const full = parseFloat(getComputedStyle(e).fontSize);
    e.style.textOverflow = 'clip';
    for (let px = full; text.getBoundingClientRect().width > e.getBoundingClientRect().width - 3 && px > full * 0.7; px -= 0.25) e.style.fontSize = `${px}px`;
  }
}

/** A basket front with the caption where a list has its name, and the screen on it. */
function picture(language, name, [w, h], shot) {
  const [front, rim, slot] = PICTURES[name];
  const u = w / 100;
  const tall = h / w > 2;
  const top = h * (tall ? 0.205 : 0.19);
  const high = h - top - 5 * u;
  const wide = (high * 390) / 844;
  return `<style>
    @font-face { font-family: Korb; src: url(data:font/ttf;base64,${FONT}) }
    * { margin: 0; box-sizing: border-box }
    body { width: ${w}px; height: ${h}px; background: ${front}; color: #fff; position: relative; overflow: hidden }
    .rim { height: ${2.6 * u}px; background: ${rim} }
    .slots { display: flex; justify-content: space-between; padding: ${2.4 * u}px ${6 * u}px 0 }
    .slots i { width: ${3 * u}px; height: ${3 * u}px; border-radius: ${0.9 * u}px; background: ${slot} }
    .words { position: absolute; left: ${6 * u}px; right: ${6 * u}px; top: ${8 * u}px; height: ${top - 8 * u}px; display: flex; flex-direction: column; justify-content: center; text-align: center }
    h1 { font: 900 ${(tall ? 11.4 : 9.6) * u}px/0.98 Korb; text-wrap: balance }
    p { font: 500 ${(tall ? 3.9 : 3.3) * u}px/1.3 Inter, system-ui, sans-serif; margin-top: ${1.6 * u}px; text-wrap: balance }
    img { position: absolute; left: ${(w - wide) / 2}px; top: ${top}px; width: ${wide}px; height: ${high}px; border-radius: ${5.5 * u}px; box-shadow: 0 ${u}px ${5 * u}px ${slot} }
  </style><div class="rim"></div><div class="slots">${'<i></i>'.repeat(14)}</div>
  <div class="words"><h1>${CAPTIONS[language][name]}</h1>${name === 'quick' ? `<p>${THINGS[language].sentence}</p>` : ''}</div>
  <img src="data:image/png;base64,${shot}">`;
}

const FONT = readFileSync(join(APP, 'assets', 'fonts', 'SofiaSansCondensed_900Black.ttf')).toString('base64');
async function frame(language) {
  const pg = await browser.newPage();
  for (const [size, [width, height]] of Object.entries(SIZES)) {
    const folder = join(STORE, language, size);
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    await pg.setViewportSize({ width, height });
    for (const [i, name] of Object.keys(PICTURES).entries()) {
      await pg.setContent(picture(language, name, [width, height], readFileSync(join(STORE, 'shots', language, `${name}.png`)).toString('base64')));
      await pg.evaluate(() => Promise.all([document.fonts.ready, document.images[0].decode()]));
      await pg.screenshot({ path: join(folder, `${i + 1}-${name}.jpg`), type: 'jpeg', quality: 92 });
    }
  }
  await pg.close();
}

/** Where the interesting part of a screen starts, in the phone's own pixels. The page shows it standing in a basket. */
const CROPS = { list: 0, quick: 288, receipt: 24, pantry: 24, recipe: 170, insights: 24 };
async function forSite(language) {
  const folder = join(APP, '..', '..', 'site', 'pictures', language);
  mkdirSync(folder, { recursive: true });
  const pg = await browser.newPage();
  for (const [name, top] of Object.entries(CROPS)) {
    const webp = await pg.evaluate(async ([data, y]) => {
      const img = new Image();
      img.src = data;
      await img.decode();
      const k = img.width / 390;
      const c = Object.assign(document.createElement('canvas'), { width: 640, height: 820 });
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, 0, y * k, img.width, (img.width * 820) / 640, 0, 0, 640, 820);
      return c.toDataURL('image/webp', 0.82).split(',')[1];
    }, [`data:image/png;base64,${readFileSync(join(STORE, 'shots', language, `${name}.png`)).toString('base64')}`, top]);
    writeFileSync(join(folder, `${name}.webp`), Buffer.from(webp, 'base64'));
  }
  await pg.close();
}

const from = Date.now();
const queue = [...languages];
const failed = [];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let l; (l = queue.shift()); ) await (siteOnly ? forSite(l) : photograph(l).then(() => frame(l)).then(() => forSite(l))).catch((e) => failed.push(`${l}: ${String(e.message ?? e).split('\n')[0]}`));
}));
await browser.close();
stopApp();
for (const f of failed) console.log(`FAIL ${f}`);
console.log(`${languages.length - failed.length} of ${languages.length} languages, ${((Date.now() - from) / 1000).toFixed(0)} s`);
process.exitCode = failed.length ? 1 : 0;
