/**
 * Finding the recipe: on a page, under a video, or in what somebody pasted.
 *
 * The aim is the same every time, an explicit list of lines. A model that is
 * given the lines reads them one by one; a model that is given a page has to
 * decide where the list starts, and once lost the first three ingredients doing
 * it. A page without schema.org data used to be sent as its first 6000
 * characters, which on a food blog is the menu and the story about grandmother.
 *
 * Seven languages throughout. The word that ends the list was only known in
 * English, so everybody else's cooking steps came in as ingredients.
 */
import { BULLET, decodeEntities, isHeading, tidyLine } from './recipe-line.ts';

export interface Found {
  name: string;
  servings: number | null;
  ingredients: string[];
}

/** More than any recipe, and a bound on what goes to the AI. */
export const MAX_LINES = 60;

/* ------------------------------------------------------------- servings */

export const clampServings = (n: number): number | null => (Number.isFinite(n) && n >= 1 && n <= 100 ? Math.round(n) : null);

/** "4 servings", "Serves 6", "6-8", ["4", "4 personnes"] → a number, or null. */
export function parseServings(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return clampServings(value);
  const text = Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '');
  const match = text.match(/\d+/);
  return match ? clampServings(Number(match[0])) : null;
}

const EATERS =
  'servings?|bowls?|plates?|people|persons?|portions?|pers\\.?|personen|portionen|teller|stücke?|personnes?|parts|personas?|raciones|ración|porciones|persone|porzioni|personen|porties|borden|kommen|stuks|stukken|osoby|osób|porcj[eai]|sztuk[ia]?|cookies|muffins|pancakes|pizzas?|pizze|unidades';
const SERVES = new RegExp(
  String.raw`(?:(?:serves|servings?|makes|yields?|für|ergibt|pour|para|raciones|porciones|per|dosi per|porzioni|voor|dla|porcje|portionen|personen|porties|borden|kommen|personnes)\s*:?\s*(?:ca\.?|about|circa|około|ongeveer)?\s*(\d{1,2})(?!\d|[.,/]\d|\s*(?:g|kg|ml|cl|dl|l|min|h|cm|%)(?![\p{L}])))` +
    String.raw`|(?<!\d)(\d{1,2})(?:\s*(?:-|–|à|bis|to|a|tot|do)\s*\d{1,2})?\s*(?:${EATERS})(?![\p{L}])`,
  'iu',
);

/** "Für 4 Personen", "Porcje: 4", "(6 parts)" anywhere in what was pasted. */
export function servingsIn(text: string): number | null {
  const m = SERVES.exec(text.slice(0, 4000));
  return m ? clampServings(Number(m[1] ?? m[2])) : null;
}

/** The lines around the recipe's own title, where a page puts "45 mins, 4 people". */
export function besideTitle(text: string, title: string): string {
  const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const wanted = letters(cleanTitle(title));
  if (wanted.length < 5) return '';
  const lines = text.split('\n', 5000).map((l) => l.trim()).filter(Boolean);
  // Three lines and no more: further on stand the servings of other recipes.
  return lines.flatMap((l, i) => (l.length < 120 && letters(cleanTitle(l)) === wanted ? lines.slice(Math.max(0, i - 3), i + 4) : [])).join('\n');
}

/* ---------------------------------------------------------------- title */

const RECIPE_WORD = 'recipes?|rezepte?|recettes?|ricett[ae]|recetas?|recept(?:en)?|przepisy?';
const SITE = new RegExp(String.raw`${RECIPE_WORD}|blog|kitchen|küche|kuche|kochen|cuisine|cocina|cucina|rinc[oó]n|keuken|kook|kuchnia|gotowanie|baking|food|\.\w{2,}$`, 'iu');

/** A page is titled for search engines. A shopping list is not. */
const SAID_IN_CAPITALS = /^(?:BBQ|XXL|XL|BLT|USA|UK|DIY|NYC)$/;
export function cleanTitle(raw: string): string {
  let name = tidyLine(raw).replace(/\p{Extended_Pictographic}/gu, ' ').replace(/\s+/g, ' ').trim();
  const cut = name.search(/\s[|•»]\s|\s[–—]\s|\s::\s/);
  if (cut > 0) name = name.slice(0, cut);
  // A plain hyphen can belong to the dish. Behind it, a site's name does not.
  const dash = name.lastIndexOf(' - ');
  if (dash > 0 && (SITE.test(name.slice(dash)) || name.length > 60)) name = name.slice(0, dash);
  name = name
    .replace(new RegExp(String.raw`\s*\([^)]*(?:${RECIPE_WORD}|better|easy|facile|einfach)[^)]*\)`, 'giu'), '')
    .replace(new RegExp(String.raw`\s*:\s*(?:la |le |the |das |die |il |het )?(?:meilleure |beste |best |vraie |original[e]? )?(?:${RECIPE_WORD}).*$`, 'iu'), '')
    .replace(new RegExp(String.raw`^(?:(?:the |la |le |il |das |een )?(?:${RECIPE_WORD})\s*(?:de la |de l['’]|des |du |de |d['’]|di |del |della |für |for |voor |na |:)?\s*)(?=\S)`, 'iu'), '')
    .replace(new RegExp(String.raw`[\s,-]+(?:${RECIPE_WORD})$`, 'iu'), '')
    .replace(new RegExp(String.raw`\s*\([^)]*\d+\s*(?:${EATERS})[^)]*\)`, 'giu'), '')
    // SHOUTED, as videos are titled, and the small words between: "AU YAOURT".
    .replace(/(?<!\p{L})\p{Lu}{1,3}(?=\s+\p{Lu}{4,}(?!\p{L}))/gu, (w) => (SAID_IN_CAPITALS.test(w) ? w : w.toLowerCase()))
    .replace(/(?<!\p{L})\p{Lu}{4,}(?!\p{L})/gu, (w) => w[0] + w.slice(1).toLowerCase())
    .replace(/\s+/g, ' ')
    .trim();
  return (name ? name[0].toUpperCase() + name.slice(1) : tidyLine(raw)).slice(0, 60).trim();
}

export function pageTitle(html: string): string {
  for (const t of tagsOf(html)) if (t.name === 'title') return tidyLine(inside(html, t, 300)).slice(0, 200);
  return '';
}

/* --------------------------------------------------------------- the tags */

interface Tag {
  name: string;
  close: boolean;
  /** Everything between the angle brackets. */
  text: string;
  start: number;
  end: number;
}

/**
 * Every tag, in one pass from front to back.
 *
 * Not a regular expression looking for its closing tag: the page is chosen by
 * whoever pasted the link, and two megabytes of "<li " kept one of those busy
 * for minutes.
 */
function* tagsOf(html: string): Generator<Tag> {
  let at = 0;
  while ((at = html.indexOf('<', at)) !== -1) {
    if (html.startsWith('<!--', at)) {
      const end = html.indexOf('-->', at);
      if (end === -1) return;
      yield { name: '!--', close: false, text: '', start: at, end: end + 3 };
      at = end + 3;
      continue;
    }
    const end = html.indexOf('>', at);
    if (end === -1) return;
    const text = html.slice(at + 1, Math.min(end, at + 2000));
    const name = /^\/?([a-z][a-z0-9]*)/i.exec(text)?.[1]?.toLowerCase();
    if (!name) {
      at += 1;
      continue;
    }
    yield { name, close: text[0] === '/', text, start: at, end: end + 1 };
    // What a script contains is not markup.
    const past = name === 'script' && text[0] !== '/' ? html.indexOf('</script', end) : end + 1;
    if (past === -1) return;
    at = past;
  }
}

/** What stands between a tag and its closing one, as far as `max` reaches. */
function inside(html: string, tag: Tag, max: number): string {
  const rest = html.slice(tag.end, tag.end + max);
  const end = rest.toLowerCase().indexOf(`</${tag.name}`);
  return end === -1 ? '' : rest.slice(0, end);
}

/* ------------------------------------------------------- schema.org data */

/** Walk any JSON-LD shape, arrays, @graph, nested, looking for a Recipe. */
function findRecipeNode(node: unknown, depth = 0): Record<string, unknown> | null {
  if (!node || typeof node !== 'object' || depth > 7) return null;
  if (!Array.isArray(node)) {
    const obj = node as Record<string, unknown>;
    const types = Array.isArray(obj['@type']) ? obj['@type'] : [obj['@type']];
    const isRecipe = types.some((x) => /(?:^|\/)recipe$/i.test(String(x ?? '')));
    if (isRecipe && (obj.recipeIngredient || obj.ingredients)) return obj;
  }
  for (const child of Object.values(node)) {
    const found = findRecipeNode(child, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Real pages ship line breaks inside strings, trailing commas and comments. */
function parseLoosely(text: string): unknown {
  const bare = text.replace(/^\s*(?:<!--|\/\*\s*<!\[CDATA\[\s*\*\/|\/\/\s*<!\[CDATA\[|<!\[CDATA\[)/, '').replace(/(?:(?:\/\/\s*)?-->|\/\*\s*\]\]>\s*\*\/|\/\/\s*\]\]>|\]\]>)\s*$/, '').trim();
  for (const attempt of [
    () => bare,
    // deno-lint-ignore no-control-regex
    () => bare.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*([}\]])/g, '$1'),
  ]) {
    try {
      return JSON.parse(attempt());
    } catch {
      // try the next way
    }
  }
  return null;
}

const linesOf = (raw: unknown): string[] =>
  (Array.isArray(raw) ? raw : String(raw ?? '').split(/\r?\n|<br\s*\/?>|<\/li>/i))
    .map((x) => tidyLine(String((x as { text?: unknown })?.text ?? (x as { name?: unknown })?.name ?? x ?? '')))
    .filter(Boolean)
    .slice(0, MAX_LINES);

export function scrapeJsonLd(html: string): Found | null {
  for (const tag of tagsOf(html)) {
    if (tag.name !== 'script' || tag.close || !/ld\+json/i.test(tag.text)) continue;
    const recipe = findRecipeNode(parseLoosely(inside(html, tag, html.length)));
    if (!recipe) continue;
    const ingredients = linesOf(recipe.recipeIngredient ?? recipe.ingredients);
    if (ingredients.length === 0) continue;
    return {
      name: tidyLine(String(recipe.name ?? '')),
      servings: parseServings(recipe.recipeYield ?? recipe.yield),
      ingredients,
    };
  }
  return null;
}

/**
 * The same facts, written into the page's own tags: schema.org microdata, the
 * h-recipe format, and the class names the common recipe plugins use.
 */
export function scrapeMarkup(html: string): Found | null {
  const found: string[][] = INGREDIENT_TAG.map(() => []);
  let name = '';
  let said = '';
  let h1 = '';
  for (const tag of tagsOf(html)) {
    if (tag.close || tag.name === 'script') continue;
    if (tag.name === 'h1') h1 ||= inside(html, tag, 500);
    if (!/itemprop|class/i.test(tag.text)) continue;
    if (/itemprop\s*=\s*["']?name\b/i.test(tag.text) && !name) name = inside(html, tag, 500);
    if (/itemprop\s*=\s*["']?recipeYield\b|class\s*=\s*["'][^"']*recipe-servings(?:-with-unit)?(?![\w-])/i.test(tag.text) && !/\d/.test(said)) {
      said = /content\s*=\s*["']([^"']*\d[^"']*)/i.exec(tag.text)?.[1] ?? inside(html, tag, 300);
    }
    INGREDIENT_TAG.forEach((mark, i) => {
      if (found[i].length >= MAX_LINES || !mark.test(tag.text)) return;
      const line = tidyLine(inside(html, tag, 1500));
      if (line.length > 1 && line.length < 200) found[i].push(line);
    });
  }
  const ingredients = found.find((f) => f.length >= 3);
  return ingredients ? { name: tidyLine(name || h1), servings: said ? parseServings(tidyLine(said)) : null, ingredients } : null;
}
const INGREDIENT_TAG = [
  /itemprop\s*=\s*["']?(?:recipeIngredient|ingredients)\b/i,
  /class\s*=\s*["'][^"']*(?<![\w-])p-ingredient(?![\w-])/i,
  /class\s*=\s*["'][^"']*(?<![\w-])(?:wprm-recipe-ingredient|recipe-ingredients?__(?:list-)?item|ingredients?-item|ingredient|ingredients__item)(?![\w-])/i,
];

/**
 * A page down to the text a reader sees, one line for each thing on a line.
 *
 * The line breaks are the point: "500 g Hackfleisch" and "1 Zwiebel" are two
 * list items on the page, and one run of words without them.
 */
export function visibleLines(html: string): string {
  const out: string[] = [];
  let at = 0;
  const lower = html.toLowerCase();
  const unclosed = new Set<string>();
  for (const tag of tagsOf(html)) {
    if (tag.start < at) continue;
    out.push(html.slice(at, tag.start), tag.name === 'li' && !tag.close ? '\n• ' : A_LINE.has(tag.name) ? '\n' : ' ');
    at = tag.end;
    if (tag.close || !NOT_READ.has(tag.name) || unclosed.has(tag.name)) continue;
    const end = lower.indexOf(`</${tag.name}`, at);
    if (end === -1) unclosed.add(tag.name);
    else at = end;
  }
  out.push(html.slice(at).replace(/<[^<]*$/, ''));
  return decodeEntities(out.join(''))
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n•\s*(?=\n)/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 300_000);
}
const NOT_READ = new Set(['script', 'style', 'noscript', 'svg', 'nav', 'footer', 'select', 'template']);
const A_LINE = new Set('br hr p div li ul ol h1 h2 h3 h4 h5 h6 tr table section article header dt dd figure figcaption blockquote'.split(' '));

/* ------------------------------------------------------ a list in a text */

const LISTS =
  "ingredients?|you(?:'|’)?ll need|you will need|what you(?:'|’)?ll need|what you need|zutaten|zutatenliste|das brauchst du|das brauchen wir|ihr braucht|du brauchst|" +
  'ingr[ée]dients?|il vous faut|ce qu.il vous faut|ingredientes|necesitamos|necesitas|ingredienti|occorrente|cosa serve|' +
  'ingredi[eë]nten|benodigdheden|wat heb je nodig|dit heb je nodig|sk[lł]adniki|potrzebne sk[lł]adniki|potrzebujesz';
const STEPS =
  "preparation|process|method|instructions?|directions?|steps?|to make(?: it)?|how to make(?: it)?|procedure|let(?:'|’)?s cook|" +
  "zubereitung|anleitung|so geht(?:'|’)?s|so wird(?:'|’)?s gemacht|und so wird(?:'|’)?s gemacht|arbeitsschritte|schritte|" +
  'pr[ée]paration|[ée]tapes|r[ée]alisation|la recette|d[ée]roul[ée]|' +
  'preparaci[oó]n|elaboraci[oó]n|modo de preparaci[oó]n|instrucciones|pasos|c[oó]mo (?:se )?hac(?:er|e)(?:lo)?|' +
  'preparazione|procedimento|istruzioni|esecuzione|come (?:si )?fa(?:re)?|' +
  'bereiding|bereidingswijze|zo maak je het|werkwijze|stappen(?:plan)?|aan de slag|' +
  'przygotowanie|spos[oó]b (?:przygotowania|wykonania)|wykonanie|instrukcja|jak zrobi[cć]';
/** What stands before a title: bullets, a hash or two, a small picture. */
const DRESSED = String.raw`^[\s#*•\-–—_=]*(?:\p{Extended_Pictographic}\uFE0F?\s*)*[*_]*`;
const LIST_TITLE = new RegExp(String.raw`${DRESSED}(?:${LISTS})(?![\p{L}])[^.!?]{0,60}$`, 'iu');
const STEPS_TITLE = new RegExp(
  String.raw`${DRESSED}(?:${STEPS})(?![\p{L}])(?:[^.!?\d:]{0,25}:?\**\s*$|\**\s*:(?!\s*\d+\s*(?:min|h|std|stund|heure|ora|ore|uur|godz)))`,
  'iu',
);

const FIGURE_FIRST = /^(?:ca\.?\s*)?(?:\d|[¼-¾⅐-⅞])/u;
const NUMBERED = /^\d\uFE0F?\u20E3|^\d{1,2}\s?[.)](?:\s|$)|^\d{1,2}[.:]\s?\p{Lu}/u;
const CLOCK = /^\d{1,2}:\d{2}|^\d+\s*(?:min|h\b|hours?|std|stunden?|heures?|ore\b|uur|godz)/iu;
const BLURB = /https?:|www\.|#\p{L}|@\p{L}/iu;
const UNIT_LAST = /^\p{L}[^.!?]*\s\d[\d.,/]*\s?(?:g|gr|kg|ml|cl|dl|l)\s*$/iu;

const servesLine = (line: string) => new RegExp(String.raw`^(?:(?:ca|circa|about|environ|około|ongeveer|für|pour|per|voor|para|dla|for|serves|makes|ergibt)\.?\s+)*\d{1,2}(?:\s*(?:-|–|à|bis|to|a|tot|do)\s*\d{1,2})?\s*(?:${EATERS})(?![\p{L}])\s*(?:$|[,;:(|–-]|à |je )`, 'iu').test(line);

/** Does this line open the way ingredients do? */
const amountFirst = (line: string): boolean =>
  line.length <= 120 && (FIGURE_FIRST.test(line) || UNIT_LAST.test(line)) && !NUMBERED.test(line) && !CLOCK.test(line) && !BLURB.test(line) && !servesLine(line);

/**
 * The ingredient lines in a text, or null when there is no telling.
 *
 * Null is a fine answer: the text then goes to the AI as it is.
 */
export function ingredientLinesFromText(text: string): string[] | null {
  const found = listIn(text);
  return found ? found.lines : null;
}

interface Listed {
  lines: string[];
  /** Everything above the list: the name of the dish is the first of it. */
  above: string[];
  /** The last few lines before it, its own title included. */
  near: string[];
}

export function listIn(text: string): Listed | null {
  const rows = String(text ?? '').split(/\r?\n/, 20_000);
  const lines = rows.map((r) => tidyLine(r));
  // A title is short. A row of ten thousand stars is not one.
  const head = rows.map((r) => r.slice(0, 200));
  const page: Rows = {
    lines,
    bullet: head.map((r) => BULLET.test(r)),
    amount: lines.map(amountFirst),
    title: head.map((r) => LIST_TITLE.test(r)),
    steps: head.map((r) => STEPS_TITLE.test(r)),
  };

  /*
   * Where it starts. Pages say "Ingredients" more than once (a menu, "jump to
   * ingredients"), so it is the title with a list under it that counts.
   */
  let best: Listed | null = null;
  const titles = lines.flatMap((_, i) => (page.title[i] && !page.amount[i] ? [i + 1] : [])).slice(0, 20);
  for (const from of [...titles, 0]) {
    const steps = page.steps.indexOf(true, from);
    const got = take(page, from, steps === -1 ? rows.length : steps);
    if (got && (!best || got.lines.length > best.lines.length)) best = got;
    if (best && from > 0 && best.lines.filter(amountFirst).length >= 3) break;
  }
  return best;
}

interface Rows {
  lines: string[];
  bullet: boolean[];
  amount: boolean[];
  title: boolean[];
  steps: boolean[];
}

function take({ lines, bullet, amount, title }: Rows, from: number, to: number): Listed | null {
  const usable = (i: number) =>
    amount[i] ||
    (lines[i].length > 1 && !title[i] && !isHeading(lines[i]) && !BLURB.test(lines[i]) && !CLOCK.test(lines[i]) && !servesLine(lines[i]));
  const region = lines.map((_, i) => i).slice(from, to);
  const bulleted = region.filter((i) => bullet[i] && usable(i));

  let picked: number[] = [];
  // Three is the point where "this is a list" beats "this is prose with a stray
  // dash in it".
  if (bulleted.length >= 3) {
    picked = region.filter((i) => usable(i) && (bullet[i] || amount[i]));
  } else {
    const counted = region.filter((i) => amount[i]);
    if (counted.length < 3) return null;
    // Under its own title the list may open with "Salz"; elsewhere that is prose.
    const start = from > 0 && counted[0] - from <= 4 ? from : counted[0];
    // Written with a gap after every line, a gap says nothing.
    const spaced = counted.filter((i) => lines[i + 1] === '').length > counted.length * 0.6;
    let gap = false;
    for (let i = start; i < to; i += 1) {
      if (!lines[i]) {
        gap = true;
        continue;
      }
      const words = lines[i].split(' ', 8).length;
      // A gap ends the list, unless what follows it goes on listing.
      if (gap && !spaced && picked.length > 0 && !amount[i] && !isHeading(lines[i]) && words > 3) break;
      gap = false;
      // A sentence. The list is over, whatever the next title is called.
      if (picked.length > 2 && !amount[i] && /[.!?]$/.test(lines[i]) && words > 6) break;
      if (usable(i) && lines[i].length <= 120) picked.push(i);
    }
    if (picked.length < 3) return null;
  }
  const above = lines.slice(0, picked[0]).filter((l, i) => l && !title[i] && !isHeading(l));
  return { lines: picked.slice(0, MAX_LINES).map((i) => lines[i]), above, near: lines.slice(Math.max(0, picked[0] - 12), picked[0]) };
}

/** The name and the servings, as they stand above a pasted list. */
export function headingOf(text: string): string {
  const rows = String(text ?? '').split(/\r?\n/);
  const first = rows.findIndex((r) => BULLET.test(r) || amountFirst(tidyLine(r)));
  const above = listIn(text)?.above ?? rows.slice(0, Math.max(0, first)).map(tidyLine).filter(Boolean);
  return above.slice(0, 3).join(' | ').slice(0, 200);
}

/**
 * The part of a long text worth sending when no list was found: from the
 * ingredients title on, or from wherever the numbers are thickest.
 */
export function relevantPart(text: string, max: number): string {
  if (text.length <= max) return text;
  const rows = text.split('\n');
  const title = rows.findIndex((r) => LIST_TITLE.test(r.slice(0, 200)));
  if (title > 0) return rows.slice(title).join('\n').slice(0, max);
  let at = 0;
  let most = -1;
  for (let i = 0; i < text.length; i += Math.floor(max / 4)) {
    const count = (text.slice(i, i + max).match(/\d/g) ?? []).length;
    if (count > most) {
      most = count;
      at = i;
    }
  }
  return text.slice(at, at + max);
}
