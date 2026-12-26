/**
 * Reads the saved recipes. What the marks mean is in README.md.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));

export const AISLE = {
  veg: 'fruit_veg', dairy: 'dairy_eggs', meat: 'meat_fish', bakery: 'bakery', pantry: 'pantry',
  frozen: 'frozen', drinks: 'drinks', home: 'household', other: 'other',
};

const ENTITY = { amp: '&', egrave: 'è', icirc: 'î', nbsp: ' ', frac12: '½' };
export const plain = (s) => s.replace(/&(\w+);/g, (all, name) => ENTITY[name] ?? all);

/** `{1} <kg> [Kartoffeln], fest = 1 kg @ veg` → the line, and what must come out of it. */
function ingredient(marked, where) {
  const cut = marked.lastIndexOf(' = ');
  if (cut < 0) throw new Error(`${where}: no " = " in "${marked}"`);
  const left = marked.slice(0, cut).trim();
  const right = marked.slice(cut + 3).trim();
  const line = left.replace(/ → [^\]]*(?=\])/g, '').replace(/[{}<>[\]]/g, '').replace(/~/g, '').trim();
  if (right === 'skip') return { line, want: [], read: [] };

  // "[białej kapusty → biała kapusta]": what the line says, and what a shelf does.
  // "→ sliced carrots | carrots": either will do.
  const said = [...left.matchAll(/\[([^\]]*)\]/g)].map((m) => plain(m[1].trim()).split(' → '));
  const shelf = said.map((s) => s.at(-1).split(' | '));
  const names = shelf.map((s) => s[0]);
  const outs = right.split(' + ').map((o) => {
    // "2?": two of them, or no amount when the name leaves out what was counted.
    const m = /^(-|[\d.]+)(\?)?(?: (kg|g|ml|L|pcs))? @ ([\w|]+)(?: ~ (.+))?$/.exec(o.trim());
    if (!m || m[4].split('|').some((a) => !AISLE[a])) throw new Error(`${where}: cannot read "= ${right}"`);
    return {
      quantity: m[1] === '-' ? null : Number(m[1]),
      orNone: Boolean(m[2]),
      unit: m[1] === '-' ? null : (m[3] ?? 'pcs'),
      // "veg|pantry": shops differ, and so may Korb.
      aisle: m[4].split('|').map((a) => AISLE[a]),
      // "~ 2 tsp": what the cook is told, where the shopper is told something else.
      cook: m[5]?.replaceAll(' & ', ' + ') ?? null,
    };
  });
  if (names.length !== outs.length) throw new Error(`${where}: ${names.length} names, ${outs.length} answers`);

  const measure = /<([^>]*)>/.exec(left)?.[1] ?? '';
  return {
    line,
    want: names.map((name, i) => ({ name, names: shelf[i], said: said[i][0], ...outs[i] })),
    // What a careful reader reports for this line: copied, never worked out.
    read: names.map((name) => ({
      name,
      amount: /\{([^}]*)\}/.exec(left)?.[1] ?? '',
      measure: measure.replace('~', ''),
      form: measure.endsWith('~') ? 'liquid' : 'dry',
    })),
  };
}

export function loadRecipes(only) {
  const out = [];
  for (const file of readdirSync(HERE).filter((f) => /^[a-z]{2}\.txt$/.test(f)).sort()) {
    const lang = file.slice(0, 2);
    let now = null;
    readFileSync(join(HERE, file), 'utf8').split('\n').forEach((row, i) => {
      const where = `${file}:${i + 1}`;
      if (row.startsWith('#')) return;
      if (row.startsWith('@ ')) {
        now = { id: row.slice(2).trim(), lang, kind: 'page', title: '', name: '', yield: null, servings: null, bullet: '', rows: [] };
        out.push(now);
        return;
      }
      if (row.startsWith('- ')) {
        now.rows.push({ ...ingredient(row.slice(2), where) });
        return;
      }
      const m = /^(\w+):\s?(.*)$/.exec(row);
      if (!m) {
        if (row.trim()) throw new Error(`${where}: cannot read "${row}"`);
        return;
      }
      const [, key, value] = m;
      if (key === 'text') now.rows.push({ text: value });
      else if (key === 'yield') {
        const [said, means] = value.split(' -> ');
        now.yield = said === 'null' ? null : said.startsWith('[') ? JSON.parse(said) : said;
        now.servings = means ? Number(means) : null;
      } else if (key === 'name') now.names = value.split(' | '), now.name = now.names[0];
      else if (key in now) now[key] = value;
      else throw new Error(`${where}: unknown "${key}"`);
    });
  }
  const seen = new Set();
  for (const r of out) {
    if (seen.has(r.id)) throw new Error(`two recipes are called ${r.id}`);
    seen.add(r.id);
    if (!r.title) r.title = r.name;
  }
  return only ? out.filter((r) => r.id.startsWith(only) || r.lang === only) : out;
}

/* ------------------------------------------------- the recipe as it arrives */

const STORY = {
  en: 'My grandmother made this every Sunday and the smell still takes me back to her kitchen. ',
  de: 'Dieses Rezept gab es bei uns jeden Sonntag, und der Duft erinnert mich an ihre Küche. ',
  fr: 'Ma grand-mère le préparait chaque dimanche et son parfum me rappelle sa cuisine. ',
  es: 'Mi abuela lo preparaba cada domingo y su aroma me recuerda siempre a su cocina. ',
  it: 'Mia nonna lo preparava ogni domenica e il profumo mi ricorda sempre la sua cucina. ',
  nl: 'Mijn oma maakte dit elke zondag en de geur doet me nog altijd aan haar keuken denken. ',
  pl: 'Moja babcia robiła to w każdą niedzielę, a zapach zawsze przypomina mi jej kuchnię. ',
};
const HEAD = {
  en: ['Ingredients', 'Method'], de: ['Zutaten', 'Zubereitung'], fr: ['Ingrédients', 'Préparation'],
  es: ['Ingredientes', 'Elaboración'], it: ['Ingredienti', 'Preparazione'], nl: ['Ingrediënten', 'Bereiding'],
  pl: ['Składniki', 'Sposób przygotowania'],
};

/** What the person gives Korb: a page behind a link, or text pasted into the field. */
export function arrival(r, i = 0) {
  const lines = r.rows.filter((x) => x.line != null).map((x) => x.line);
  if (r.kind === 'text') {
    return { text: r.rows.map((x) => (x.line == null ? x.text : r.bullet ? `${r.bullet} ${x.line}` : x.line)).join('\n') };
  }
  if (r.kind === 'video') {
    const shortDescription = r.rows.map((x) => x.line ?? x.text).join('\n');
    const player = JSON.stringify({ videoDetails: { title: r.title, shortDescription } });
    return { url: 'https://www.youtube.com/watch?v=test', html: `<html><title>${r.title} - YouTube</title><script>var ytInitialPlayerResponse = ${player};</script></html>` };
  }
  const nav = `<nav>${'<a href="/x">Menu</a> '.repeat(40)}</nav>`;
  const [ing, method] = HEAD[r.lang];
  if (r.kind === 'web') {
    return {
      url: 'https://example.com/recipe',
      html:
        `<html><head><title>${r.title}</title><style>body{margin:0}</style></head><body>${nav}<h1>${r.name}</h1>` +
        `<p>${STORY[r.lang].repeat(90)}</p><p>${r.yield ?? ''}</p><h2>${ing}</h2>\n<ul>${lines.map((l) => `\n<li>${l}</li>`).join('')}</ul>` +
        `\n<h2>${method}</h2><ol><li>${STORY[r.lang]}</li></ol><p>${STORY[r.lang].repeat(20)}</p></body></html>`,
    };
  }
  const node = {
    '@type': i % 3 === 1 ? ['Recipe', 'NewsArticle'] : 'Recipe',
    name: r.title,
    recipeYield: r.yield,
    recipeIngredient: lines,
    recipeInstructions: [{ '@type': 'HowToStep', text: STORY[r.lang] }],
  };
  const shapes = [
    { '@context': 'https://schema.org', ...node },
    { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage', name: r.title }, node] },
    [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList' }, node],
  ];
  return {
    url: 'https://example.com/recipe',
    html: `<html><head><title>${r.title}</title><script type="application/ld+json">${JSON.stringify(shapes[i % 3])}</script></head><body>${nav}</body></html>`,
  };
}

/* ---------------------------------------- the same recipe, as sites serve it */

const escape = (s) => s.replace(/&(?!\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/é/g, '&eacute;').replace(/ü/g, '&uuml;').replace(/½/g, '&#189;');
const wrap = (r, head, body) =>
  `<!doctype html><html><head><title>${escape(r.title)}</title>${head}</head><body><nav><ul>${'<li><a href="/x">Menu 1</a></li>'.repeat(12)}</ul></nav>` +
  `<h1>${escape(r.title)}</h1><p>${STORY[r.lang].repeat(60)}</p>${body}<footer><ul><li>2 Newsletter</li><li>3 Kontakt</li><li>4 Cookies</li></ul></footer></body></html>`;
const ld = (json) => `<script type='application/ld+json' class="yoast">${json}</script>`;
const FOR = { en: 'Servings', de: 'Portionen', fr: 'Personnes', es: 'Raciones', it: 'Porzioni', nl: 'Personen', pl: 'Porcje' };
const yieldOf = (r) => escape(String([r.yield].flat().at(-1) ?? '').replace(/^\d+$/, (n) => `${FOR[r.lang]}: ${n}`));
const linesOf = (r) => r.rows.filter((x) => x.line != null).map((x) => x.line);
const node = (r) => ({ '@context': 'https://schema.org/', '@type': 'Recipe', name: r.title, recipeYield: r.yield, recipeIngredient: linesOf(r) });
const steps = (r) => `<h3>${HEAD[r.lang][1]}</h3><ol><li>${STORY[r.lang]}</li><li>${STORY[r.lang]}</li><li>${STORY[r.lang]}</li></ol>`;

export const SHAPES = {
  // A line break inside a string and a comma too many: not valid, and common.
  'broken JSON': (r) => wrap(r, ld(JSON.stringify({ ...node(r), description: 'one@@two' }).replace('@@', '\n').replace(/\]([,}])/, ',]$1')), ''),
  // Wrapped, after another block that is not JSON at all.
  'in a comment': (r) => wrap(r, `${ld('{ oops')}${ld(`\n<!--\n${JSON.stringify(node(r))}\n//-->\n`)}`, ''),
  // The recipe is inside the article about it.
  'deep inside': (r) => wrap(r, ld(JSON.stringify({ '@type': 'WebPage', mainEntity: { '@type': 'Article', about: [{ '@type': 'Thing' }, { ...node(r), '@type': 'http://schema.org/Recipe' }] } })), ''),
  // Before 2015 it was called "ingredients", and some plugins still send one string.
  'old names': (r) => {
    const { recipeIngredient, ...rest } = node(r);
    return wrap(r, ld(JSON.stringify({ ...rest, ingredients: recipeIngredient.map((l) => `<p>${escape(l)}</p>`) })), '');
  },
  'one string': (r) => wrap(r, ld(JSON.stringify({ ...node(r), recipeIngredient: linesOf(r).join('\n') })), ''),
  'escaped twice': (r) => wrap(r, ld(JSON.stringify({ ...node(r), recipeIngredient: linesOf(r).map((l) => escape(l).replace(/&/g, '&amp;')) })), ''),
  // No script block: the facts are in the tags.
  microdata: (r) =>
    wrap(r, '', `<div itemscope itemtype="http://schema.org/Recipe"><h2 itemprop="name">${escape(r.title)}</h2><span itemprop="recipeYield">${yieldOf(r)}</span>` +
      `<ul>${linesOf(r).map((l) => `<li itemprop="recipeIngredient">\n  <b>${escape(l.split(' ')[0])}</b> ${escape(l.split(' ').slice(1).join(' '))}\n</li>`).join('')}</ul>${steps(r)}</div>`),
  plugin: (r) =>
    wrap(r, '', `<p>${yieldOf(r)}</p><h3>${HEAD[r.lang][0]}</h3><ul>${linesOf(r).map((l) => `<li class="wprm-recipe-ingredient" data-uid="1"><span class="wprm-checkbox">▢ </span><span class="wprm-recipe-ingredient-amount">${escape(l.split(' ')[0])}</span>&#32;<span class="wprm-recipe-ingredient-name">${escape(l.split(' ').slice(1).join(' '))}</span></li>`).join('')}</ul>${steps(r)}`),
  // A table, as older blogs lay it out.
  table: (r) => wrap(r, '', `<p>${yieldOf(r)}</p><h2>${HEAD[r.lang][0]}</h2><table>${linesOf(r).map((l) => `<tr><td>${escape(l)}</td></tr>`).join('')}</table>${steps(r)}`),
  // Only line breaks.
  breaks: (r) => wrap(r, '', `<p>${yieldOf(r)}</p><p><strong>${HEAD[r.lang][0]}:</strong><br>${linesOf(r).map(escape).join('<br />')}</p><p><strong>${HEAD[r.lang][1]}:</strong><br>1. ${STORY[r.lang]}<br>2. ${STORY[r.lang]}</p>`),
};
