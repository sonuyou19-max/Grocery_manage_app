/**
 * Item-picture check.
 *
 * A wrong emoji is a rough hint; a wrong photograph is the wrong product. So the
 * rule under test is mostly about when NOT to draw one:
 *
 *  * **A part of a name is not the name.** "Corn flour" used to show a cob of
 *    corn, because the emoji lookup stops at the first word it knows. Nothing
 *    here may do that.
 *  * **The aisle settles what the word cannot.** Pepper is a vegetable or a
 *    spice, tuna is a steak or a tin, and `pan` is bread or a frying pan.
 *  * **The files and the words are one set.** A word pointing at a picture that
 *    was deleted draws nothing at all, and only in the language it was in.
 *
 * Run with `pnpm --filter mobile check:item-picture`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const lib = (f) => join(root, 'src', 'lib', `${f}.ts`);
const read = (...p) => readFileSync(join(root, ...p), 'utf8');

const data = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64');
const compile = (file, links = {}) => {
  let source = readFileSync(lib(file), 'utf8').replace(/^import\s[^;]*?from '@korb\/shared';/gm, '');
  for (const [from, to] of Object.entries(links)) source = source.replaceAll(`'@/lib/${from}'`, `'${to}'`);
  return data(
    ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText,
  );
};
const emojiUrl = compile('item-emoji');
const wordsUrl = compile('picture-words');
const aisleUrl = compile('picture-aisle');
const freshUrl = compile('says-fresh');
const { PICTURE_WORDS } = await import(wordsUrl);
const { NAMED_AISLE, PICTURE_AISLE } = await import(aisleUrl);
const { pictureFor, pictureAisle, CATEGORY_PICTURE } = await import(
  compile('item-picture', { 'item-emoji': emojiUrl, 'picture-words': wordsUrl, 'picture-aisle': aisleUrl, 'says-fresh': freshUrl })
);
const { PRODUCE_PICTURE } = await import(compile('seasonal'));

let failures = 0;
const check = (name, actual, expected) => {
  if (actual === expected) return;
  failures += 1;
  console.log(`FAIL ${name}\n  expected ${expected}\n  actual   ${actual}`);
};

/* ------------------------------------------------- files, map and words agree */

const dir = join(root, 'assets', 'pictures');
const files = new Set(readdirSync(dir).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)));
const mapped = new Set([...read('src', 'lib', 'picture-files.ts').matchAll(/^ {2}'([a-z0-9-]+)': /gm)].map((m) => m[1]));
const slugs = new Set(Object.keys(PICTURE_WORDS));
const missing = (a, b) => [...a].filter((x) => !b.has(x)).join(', ');

check('every file is in the generated map (run pnpm gen:pictures)', missing(files, mapped), '');
check('...and the map names no file that is gone', missing(mapped, files), '');
check('every picture has words', missing(files, slugs), '');
check('...and every word has a picture', missing(slugs, files), '');
check('every picture has an aisle', missing(slugs, PICTURE_AISLE), '');
check('...and only pictures do', missing(new Set(PICTURE_AISLE.keys()), slugs), '');
{
  // Except where the picture needs to know the aisle first.
  const ONLY = new Set(['menta', 'wraps']);
  const words = new Set(Object.values(PICTURE_WORDS).flatMap((l) => l.split(',')));
  check('a name with a picture is not also listed without one', [...NAMED_AISLE.keys()].filter((n) => words.has(n) && !ONLY.has(n)).join(', '), '');
  check('...and those are folded like the rest', [...NAMED_AISLE.keys()].filter((n) => !/^[a-z0-9 ]+$/.test(n)).join(', '), '');
}
for (const [name, aisle] of [
  ['Baking soda', 'pantry'], ['Chopped onion', 'fruit_veg'], ['Rosmarin', 'fruit_veg'], ['mąki pszennej', 'pantry'],
  ['Vanillezucker', 'pantry'], ["huile d'olive", 'pantry'], ['Toilet paper', 'household'], ['Zahnpasta', 'personal_care'],
  ['Pan', null], ['Mint', null], ['Birthday gift', null],
]) check(`"${name}" is known to be in ${aisle}`, pictureAisle(name), aisle);
check('the seasonal grid names real pictures', missing(new Set(Object.values(PRODUCE_PICTURE)), files), '');
check('...and so do the aisles', missing(new Set(Object.values(CATEGORY_PICTURE)), files), '');
const source = read('src', 'lib', 'item-picture.ts');
const named = [...source.matchAll(/^ {4}'?([a-z-]+)'?: '([a-z-]+)'|, '?([a-z-]+)'?: '([a-z-]+)'/gm)].flatMap((m) => [m[1] ?? m[3], m[2] ?? m[4]]);
check('...and the aisle swaps', missing(new Set(named), files), '');
const nonFood = source.match(/const NON_FOOD = new Set\(([\s\S]*?)\.split/)[1].match(/[a-z][a-z-]+/g);
check('...and the non-food list', missing(new Set(nonFood), files), '');

const owner = new Map();
for (const [slug, list] of Object.entries(PICTURE_WORDS)) {
  for (const word of list.split(',')) {
    if (owner.has(word)) check(`"${word}" belongs to one picture`, `${owner.get(word)} and ${slug}`, 'one');
    owner.set(word, slug);
    if (word !== word.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()) {
      check(`"${word}" is stored folded`, word, 'folded');
    }
  }
}

/*
 * An over-the-air update takes at most a thousand assets per platform, fonts and
 * icons included, and is refused whole past it.
 */
check('there is room left in an update', files.size <= 900, true);
const bytes = [...files].reduce((n, f) => n + statSync(join(dir, `${f}.webp`)).size, 0);
check('the pictures stay under 12 MB', bytes < 12_000_000, true);

/* ------------------------------------------------------- the same thing, 7 ways */

const SAME = [
  ['milk', 'dairy_eggs', 'Milk', 'Milch', 'Lait', 'Melk', 'Leche', 'Latte', 'Mleko'],
  ['egg', 'dairy_eggs', 'Eggs', 'Eier', 'Œufs', 'Eieren', 'Huevos', 'Uova', 'Jajka'],
  ['bread', 'bakery', 'Bread', 'Brot', 'Pain', 'Brood', 'Pan', 'Pane', 'Chleb'],
  ['apple', 'fruit_veg', 'Apples', 'Äpfel', 'Pommes', 'Appels', 'Manzanas', 'Mele', 'Jabłka'],
  ['tomato', 'fruit_veg', 'Tomatoes', 'Tomaten', 'Tomates', 'Tomaten', 'Tomates', 'Pomodori', 'Pomidory'],
  ['potato', 'fruit_veg', 'Potatoes', 'Kartoffeln', 'Pommes de terre', 'Aardappels', 'Patatas', 'Patate', 'Ziemniaki'],
  ['onion', 'fruit_veg', 'Onions', 'Zwiebeln', 'Oignons', 'Uien', 'Cebollas', 'Cipolle', 'Cebula'],
  ['cornstarch', 'pantry', 'Corn flour', 'Speisestärke', 'Fécule de maïs', 'Maïzena', 'Maicena', 'Amido di mais', 'Skrobia kukurydziana'],
  ['toilet-paper', 'household', 'Toilet paper', 'Klopapier', 'Papier toilette', 'Wc-papier', 'Papel higiénico', 'Carta igienica', 'Papier toaletowy'],
  ['toothpaste', 'personal_care', 'Toothpaste', 'Zahnpasta', 'Dentifrice', 'Tandpasta', 'Pasta de dientes', 'Dentifricio', 'Pasta do zębów'],
];
for (const [slug, aisle, ...names] of SAME) {
  for (const name of names) check(`"${name}"`, pictureFor(name, aisle), slug);
}

/* -------------------------------------------------- how people really write it */

for (const [name, aisle, slug] of [
  ['Eggs (10 pcs)', 'dairy_eggs', 'egg'],
  ['Milch 3,5% 1L', 'dairy_eggs', 'milk'],
  ['Bio Bananen', 'fruit_veg', 'banana'],
  ['2 onions', 'fruit_veg', 'onion'],
  ['Organic whole milk', 'dairy_eggs', 'milk'],
  ['a zzz of apples', 'fruit_veg', null],
]) check(`"${name}"`, pictureFor(name, aisle), slug);

/* ---------------------------------------------------- the aisle settles the word */

for (const [name, aisle, slug] of [
  ['Pepper', 'fruit_veg', 'bell-pepper'], ['Pepper', 'pantry', 'black-pepper'],
  ['Paprika', 'fruit_veg', 'bell-pepper'], ['Paprika', 'pantry', 'paprika'],
  // Reported from a recipe: "crushed pepper" with a bell pepper beside it.
  ['crushed pepper', 'pantry', 'black-pepper'], ['crushed pepper', 'fruit_veg', 'black-pepper'],
  ['Freshly ground black pepper', 'pantry', 'black-pepper'], ['Poivre du moulin', 'pantry', 'black-pepper'],
  ['Smoked paprika', 'pantry', 'paprika'], ['Papryka', 'pantry', 'paprika'], ['Papryka', 'fruit_veg', 'bell-pepper'], ['Peppers', 'fruit_veg', 'bell-pepper'],
  ['Coriander', 'fruit_veg', 'cilantro'], ['Coriander', 'pantry', 'coriander'],
  ['Tuna', 'pantry', 'tuna-in-oil'], ['Tuna', 'meat_fish', 'tuna'],
  ['Spinach', 'frozen', 'frozen-spinach'], ['Spinach', 'fruit_veg', 'spinach'],
  ['Pan', 'bakery', 'bread'], ['Pan', 'household', null],
  ['Rosé', 'drinks', 'rose-wine'], ['Roses', 'other', null],
  ['Cream', 'dairy_eggs', 'cream'], ['Cream', 'personal_care', null],
]) check(`"${name}" in ${aisle}`, pictureFor(name, aisle), slug);

/* ------------------------------------------ fresh, raw, dried and off the bone */

for (const [name, aisle, slug] of [
  // Whatever shelf it was put on, a name that says fresh is not the tin.
  ['Fresh tomatoes', 'pantry', 'tomato'], ['Frische Tomaten', 'pantry', 'tomato'], ['Tomates fraîches', 'pantry', 'tomato'],
  ['Świeże pomidory', 'pantry', 'tomato'], ['Tomatoes', 'pantry', 'canned-tomatoes'],
  ['Thyme', 'fruit_veg', 'thyme'], ['Thyme', 'pantry', 'dried-thyme'], ['Frischer Thymian', 'pantry', 'thyme'],
  ['Oregano', 'pantry', 'dried-leaves'], ['Dried oregano', 'pantry', 'dried-leaves'], ['Fresh oregano', 'pantry', 'oregano'],
  ['Kasuri methi', 'pantry', 'dried-leaves'], ['Fenugreek seeds', 'pantry', 'fenugreek'],
  // Raw is how it is sold, except where it is another thing.
  ['Whole raw cashews', 'pantry', 'cashew'], ['Rohe Garnelen', 'meat_fish', 'shrimp'], ['Lait cru', 'dairy_eggs', 'milk'],
  ['Raw sugar', 'pantry', 'brown-sugar'], ['Roher Schinken', 'meat_fish', 'prosciutto'], ['Prosciutto crudo', 'meat_fish', 'prosciutto'],
  // No bones, so not the whole bird.
  ['Boneless chicken', 'meat_fish', 'chicken-breast'], ['Hähnchenfleisch', 'meat_fish', 'chicken-breast'],
  ['Boneless chicken thighs', 'meat_fish', 'chicken-thighs'], ['Chicken', 'meat_fish', 'whole-chicken'],
]) check(`"${name}" in ${aisle}`, pictureFor(name, aisle), slug);

/* ------------------------------------------------- not sure means no photograph */

for (const [name, aisle] of [
  ['Corn relish', 'pantry'], ['Coconut water', 'drinks'], ['Tomato soup', 'pantry'],
  ['Apple cake', 'bakery'], ['Chocolate milk', 'dairy_eggs'], ['Ice tea', 'drinks'],
  ['Chicken nuggets', 'frozen'], ['Peanut butter cups', 'other'], ['Water colour', 'other'],
  ['Mints', 'other'], ['Grapes', 'fruit_veg'], ['Fish', 'meat_fish'], ['Rice cakes', 'pantry'],
  ['Birthday gift', 'other'], ['zzzqqq', 'other'], ['', 'other'], ['   ', 'pantry'], ['500 g', 'pantry'],
]) check(`"${name}" keeps its emoji`, pictureFor(name, aisle), null);

/* --------------------------------------------------------- one door for a picture */

{
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const emoji = strip(read('src', 'components', 'item-emoji.tsx'));
  const pic = strip(read('src', 'components', 'item-picture.tsx'));
  const want = (name, ok) => check(name, Boolean(ok), true);
  want('the row mark asks for a picture first', /pictureFor\(name, category\)/.test(emoji));
  want('...and still has the emoji under it', /fallback=\{emoji\}/.test(emoji) && /emojiFor\(name, category\)/.test(emoji));
  want('...in the glyph\'s own box, so no row changes height', /width: size \* 1\.45, height: size \* 1\.3/.test(emoji));
  want('a picture that will not load gives way', /onError=/.test(pic) && /return fallback/.test(pic));
  want('...and never takes the touch from the row or card under it', /pointerEvents: 'none'/.test(pic));
  want('...and is not read out', /accessibilityElementsHidden/.test(pic) && /importantForAccessibility="no"/.test(pic));
  want('what flies to the bag is what the row drew', /picture: pictureFor\(item\.name, item\.category\)/.test(strip(read('src', 'app', 'list', '[id].tsx'))));
  want('one-by-one draws the same picture', /<ItemPicture slug=\{picture\}/.test(strip(read('src', 'app', 'vibe-check.tsx'))));
  want('Settings says where they come from', /settings\.pictures/.test(read('src', 'app', '(tabs)', 'settings.tsx')));
  // Evidence, not decoration: the matcher and the tips read the glyph itself.
  for (const f of ['receipt', 'item-tip']) {
    want(`lib/${f} still reads the emoji table`, !/item-picture/.test(read('src', 'lib', `${f}.ts`)));
  }
  // The aisle asks the emoji table first and the pictures second: "Paprika" is
  // settled there, and so is every name people have been filing for months.
  const category = strip(read('src', 'lib', 'item-category.ts'));
  want('the aisle asks the emoji table before the pictures', category.indexOf('curatedWhole(folded)') < category.indexOf('pictureAisle(name)'));
  want('the licence travels with the files', existsSync(join(dir, 'README.md')));
}

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log(`ok   ${files.size} pictures, ${owner.size} words, ${(bytes / 1e6).toFixed(1)} MB`);
