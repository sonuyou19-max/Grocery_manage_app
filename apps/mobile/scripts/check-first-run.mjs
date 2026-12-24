/**
 * The first run: one stage, one basket, and nothing that can go missing on it.
 *
 * ---------------------------------------------------------------------------
 * What it guards
 * ---------------------------------------------------------------------------
 *
 * It was eight full screens replacing each other, and it was reported as
 * "laggy, screens flashes then new screen loads". The fix is a single overlay
 * with a persistent basket (components/first-run), so the first half of this
 * file holds the shape: no route for it, no push to it from Home, nothing
 * swapped into the tree in place of the app.
 *
 * The second half holds what cannot be seen on one phone:
 *
 *   1. Every scene fits every screen it can be opened on, from a 2016 SE to a
 *      tablet, with nothing overlapping what has to be read or pressed.
 *   2. Every product on every country's shelf has a name in all seven languages,
 *      and that name shows the same picture once it is on the list. A shelf with
 *      a pretzel on it that lands on the list as an emoji breaks the one promise
 *      the scene makes.
 *   3. The country guess never invents a country the app does not have.
 *
 * Run with `pnpm --filter mobile check:first-run`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8').replace(/\r\n/g, '\n');
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let failures = 0;
const check = (name, ok, detail = '') => {
  if (ok) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}`);
  for (const line of [].concat(detail).filter(Boolean).slice(0, 60)) console.log(`  ${line}`);
};

/** Load a pure module and whatever pure modules it reads. */
const loaded = new Map();
function load(spec) {
  const base = join(SRC, spec.replace(/^@\//, ''));
  const file = [`${base}.ts`, join(base, 'index.ts')].find((f) => existsSync(f));
  if (!file) throw new Error(`cannot find ${spec}`);
  if (loaded.has(file)) return loaded.get(file).exports;
  const mod = { exports: {} };
  loaded.set(file, mod);
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (s) =>
    s.startsWith('@/') ? load(s) : {},
  );
  return mod.exports;
}

const F = load('@/lib/first-run');
const { pictureFor } = load('@/lib/item-picture');
const { REGIONS } = load('@/i18n/regions');
const { LANGUAGES } = load('@/i18n/languages');
const LOCALES = Object.fromEntries(
  LANGUAGES.map((l) => [l.code, load(`@/i18n/locales/${l.code}`).default]),
);

/* ------------------------------------------------ the names and pictures */

{
  const wrong = [];
  for (const [lang, words] of Object.entries(LOCALES)) {
    for (const good of F.ALL_GOODS) {
      const name = words.firstRun.goods[good.slug];
      const got = name ? pictureFor(name, good.category) : 'no name';
      if (got !== good.slug) wrong.push(`${lang}: ${good.slug} is "${name}" and shows ${got}`);
    }
  }
  check('every product keeps its picture when it lands on the list, in every language', !wrong.length, wrong);

  const spare = Object.keys(LOCALES.en.firstRun.goods).filter(
    (slug) => !F.ALL_GOODS.some((g) => g.slug === slug),
  );
  check('no name is translated for a product no shelf holds', !spare.length, spare);

  const missing = F.ALL_GOODS.filter(
    (g) => !existsSync(join(SRC, '..', 'assets', 'pictures', `${g.slug}.webp`)),
  ).map((g) => g.slug);
  check('every product has its picture file', !missing.length, missing);

  const doubled = REGIONS.filter((r) => {
    const slugs = F.shelfFor(r.code).map((g) => g.slug);
    return new Set(slugs).size !== F.SHELF_SIZE;
  }).map((r) => r.code);
  check('no shelf holds the same thing twice', !doubled.length, doubled);
}

/* ------------------------------------------------------------ the prices */

{
  const odd = [];
  for (const r of REGIONS) {
    for (const g of F.shelfFor(r.code)) {
      const cents = F.samplePrice(g.slug, r.currency);
      if (!Number.isInteger(cents) || cents <= 0) odd.push(`${r.code} ${g.slug} ${cents}`);
    }
  }
  check('every example price is a price', !odd.length, odd);
}

/* ---------------------------------------------------------- the guessing */

{
  const langs = LANGUAGES.map((l) => l.code);
  const guess = (locale, zone) => {
    const g = F.guessPlace(locale, zone, REGIONS, langs);
    return `${g.region}/${g.language}`;
  };
  const cases = [
    ['en-US', 'Europe/Berlin', 'DE/en'],
    ['de-DE', 'Europe/Berlin', 'DE/de'],
    ['pl_PL', 'Europe/Warsaw', 'PL/pl'],
    ['sv-SE', 'Europe/Stockholm', 'SE/en'],
    ['fr-BE', 'Europe/Brussels', 'BE/fr'],
    ['de-Latn-AT', 'America/New_York', 'AT/de'],
    ['en-US', 'America/New_York', 'null/en'],
    ['ja-JP', 'Asia/Tokyo', 'null/null'],
    ['', '', 'null/null'],
  ];
  const wrong = cases
    .filter(([l, z, want]) => guess(l, z) !== want)
    .map(([l, z, want]) => `${l} in ${z}: ${guess(l, z)}, expected ${want}`);
  check('the country is guessed from where the phone is, never invented', !wrong.length, wrong);
}

/* ------------------------------------------------------------- the shape */

{
  const gone = ['app/onboarding.tsx', 'app/get-started.tsx'].filter((f) => existsSync(join(SRC, f)));
  check('the first run is not made of routes', !gone.length, gone);

  const home = code(read('app', '(tabs)', 'index.tsx'));
  check('Home does not send anybody anywhere on arrival',
    !/onboarding|firstRun|FirstRun/.test(home) && !/router\.(push|replace|navigate)\(['"`]\/(onboarding|get-started|auth)/.test(home));

  // A provider that returns something other than its children while it thinks is
  // a screen that flashes, and it throws away whatever was mounted below it.
  const locale = code(read('store', 'locale.tsx'));
  const provider = locale.slice(locale.indexOf('export function LocaleProvider'));
  const body = provider.slice(0, provider.indexOf('\n}\n'));
  check('the language provider always shows its children',
    body.length > 0 && !/return null|<LocaleSetup|<View/.test(body) && (body.match(/\{children\}/g) ?? []).length === 1);

  const gate = code(read('components', 'boot-gate.tsx'));
  const bootGate = gate.slice(gate.indexOf('export function BootGate'), gate.indexOf('export function AppGate'));
  check('the stage and the launch cover lie over the app, not in place of it',
    (bootGate.match(/\{children\}/g) ?? []).length === 1 && !/\? \(?\s*<FirstRunStage|return <FirstRunStage/.test(bootGate));
  check('waiting for Home to be ready is on a clock', /Date\.now\(\) < until/.test(bootGate) && /LANDING_CAP_MS/.test(bootGate));
  check('somebody whose saved choice could not be read is not treated as new',
    /const owed = localeReady && flagsRead/.test(bootGate));

  // Keys, not scenes: a key that changes with the scene remounts the basket, and
  // a remount is the flash this replaced.
  const stage = code(read('components', 'first-run', 'stage.tsx'));
  check('nothing on the stage is remounted by a change of scene', !/key=\{(scene|settled|step)\b/.test(stage));
  check('one form signs you in, wherever it is shown',
    /<SignInForm/.test(stage) && /<SignInForm/.test(code(read('app', 'auth', 'sign-in.tsx'))));
}

/* ------------------------------------------------------------ the layout */

{
  const SCREENS = {
    'SE 2016': [320, 568, 20, 0],
    'small Android': [360, 640, 24, 0],
    'SE 2022': [375, 667, 20, 0],
    'iPhone 13 mini': [375, 812, 50, 34],
    'iPhone 14': [390, 844, 47, 34],
    'iPhone 16 Pro': [402, 874, 62, 34],
    'iPhone 16 Pro Max': [440, 956, 62, 34],
    'Pixel 8': [412, 915, 24, 24],
    'three-button Android': [360, 780, 30, 48],
    'iPad mini': [744, 1133, 24, 20],
  };
  const bad = [];
  const topOf = (p) => p.y - F.ABOVE_MARK * p.s;
  const endOf = (p) => p.y + F.BELOW_MARK * p.s;
  for (const [name, [w, h, top, bottom]] of Object.entries(SCREENS)) {
    const l = F.layoutFor({ w, h, top, bottom });
    const say = (ok, what) => ok || bad.push(`${name}: ${what}`);
    const { poses } = l;

    say(l.button.y + l.button.h <= h - bottom, 'the button is under the home bar');
    say(l.head.y + l.head.h <= topOf(poses.fill) + 1, 'the basket covers the question');
    say(endOf(poses.fill) <= l.button.y, 'the basket stands on the button');
    say(endOf(poses.place) <= l.flags.y + 1, 'the flags are under the basket');
    say(l.flags.y + l.flags.h <= l.languages.y, 'flags run into the languages');
    say(l.languages.y + l.languages.h <= l.link.y + 1, 'languages run into the link');
    say(l.link.y + l.link.h <= l.button.y, 'the link runs into the button');
    say(l.flagH >= 30, `flags are ${l.flagH} high`);
    say(l.goodSize >= 34, `goods are ${Math.round(l.goodSize)} wide`);
    // The handle may stand in front of the lowest shelf edge; the rim may not.
    say(l.shelf.y + l.shelf.h <= poses.fill.y - (F.RIM_TO_MARK + 40) * poses.fill.s, 'the shelf stands in the basket');
    say(topOf(poses.account) >= l.head.y + l.head.h - 1, 'the account basket covers its headline');
    say(endOf(poses.account) <= l.second.y, 'the account basket covers its button');
    say(l.form.y + 196 <= h - 253, `the form starts at ${Math.round(l.form.y)}, under a keyboard`);

    for (const region of REGIONS) {
      const shelf = F.shelfFor(region.code);
      for (const picks of [[], shelf.map((g) => g.slug), [shelf[0], shelf[4], shelf[6], shelf[8], shelf[10]].map((g) => g.slug)]) {
        const cast = F.castOf(picks, shelf, F.castMax(l));
        if (cast.length < 3) bad.push(`${name} ${region.code}: a scene with ${cast.length} goods`);
        const card = F.listCard(l, cast);
        const paper = F.receiptPaper(l, cast);
        for (const [what, box, row] of [['list', card.box, card.rowH], ['receipt', paper.box, paper.lineH]]) {
          say(box.y >= l.set.y - 1 && box.y + box.h <= l.set.y + l.set.h + 1, `the ${what} does not fit`);
          say(row >= 25, `a row of the ${what} is ${Math.round(row)} high`);
        }
      }
    }
    const jars = F.jarShelf(l);
    say(jars.box.y + jars.box.h <= l.set.y + l.set.h + 1, 'the jars do not fit');
    say(jars.jar.h >= 70, `jars are ${Math.round(jars.jar.h)} high`);
  }
  check(`every scene fits ${Object.keys(SCREENS).length} screens, in every country`, !bad.length, [...new Set(bad)]);
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
