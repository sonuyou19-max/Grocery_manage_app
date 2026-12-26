/**
 * The steps of a recipe: cut to size, checked, and made ready for a kitchen.
 *
 * Steps from a website are shortened by the AI, and a shortened step that is
 * wrong is worse than none: 180 degrees that became 200, a dropped "until no
 * longer pink". So nothing it writes is taken on trust. Every time, temperature
 * and number is held against the original here, in code, and so are the
 * ingredients and the warnings. What does not pass is not shown.
 *
 * What somebody pasted is theirs. Those words are never changed, only cut into
 * steps, and no AI sees them.
 *
 * Seven languages throughout. Every rule has a line in
 * apps/mobile/scripts/check-recipe-steps.mjs. Add the line first.
 */
import { fold } from './fold.ts';

/** More than this is not a recipe, or not one to read off a phone. */
export const MAX_STEPS = 40;
/** Longer than this and the next thing to do is lost in the text. */
const LONG = 320;
const COMFORTABLE = 230;

export interface StepTimer {
  /** Where in the text the time stands, so it can be marked there. */
  at: number;
  len: number;
  seconds: number;
}

export interface Step {
  text: string;
  /** Which ingredients go in here for the first time, as places in the list. */
  uses: number[];
  timers: StepTimer[];
  /** It says how much of something. That does not follow the servings. */
  amounts?: true;
}

/* -------------------------------------------------------------- cutting */

/** "ca. 10", "z. B.", "2 c. à s.", "Min.": a full stop that ends nothing. */
const ABBREVIATED = /(?:^|[\s(.])\p{L}{1,3}\.$/u;

function sentences(text: string): string[] {
  const out: string[] = [];
  for (const bit of text.split(/(?<=[.!?…])\s+(?=[\p{Lu}\d¿¡"„«])/u)) {
    const last = out.at(-1);
    if (last && ABBREVIATED.test(last)) out[out.length - 1] = `${last} ${bit}`;
    else out.push(bit);
  }
  return out;
}

/** A wall of text into steps somebody can find their place in. No word changes. */
export function cutLong(lines: readonly string[]): string[] {
  return lines.flatMap((line) => {
    if (line.length <= LONG) return [line];
    const out: string[] = [];
    for (const s of sentences(line)) {
      const last = out.at(-1);
      if (last && last.length + s.length < COMFORTABLE) out[out.length - 1] = `${last} ${s}`;
      else out.push(s);
    }
    return out;
  });
}

/* -------------------------------------------------------------- numbers */

const VULGAR: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

const SPELLED: Record<string, number> = {};
for (const [value, list] of [
  [1, 'one a an ein eine einen einer einem un une uno una een één jeden jedna jedną jedno jednej'],
  [1.5, 'anderthalb eineinhalb anderhalf anderhalve półtora półtorej'],
  [2, 'two zwei deux dos due twee dwa dwie dwóch dwu'],
  [3, 'three drei trois tres tre drie trzy trzech'],
  [4, 'four vier quatre cuatro quattro cztery czterech'],
  [5, 'five fünf cinq cinco cinque vijf pięć pięciu'],
  [6, 'six sechs seis sei zes sześć sześciu'],
  [7, 'seven sieben sept siete sette zeven siedem'],
  [8, 'eight acht huit ocho otto osiem'],
  [9, 'nine neun neuf nueve nove negen dziewięć'],
  [10, 'ten zehn dix diez dieci tien dziesięć dziesięciu'],
  [12, 'twelve zwölf douze doce dodici twaalf dwanaście'],
  [15, 'fifteen fünfzehn quinze quince quindici vijftien piętnaście piętnastu'],
  [20, 'twenty zwanzig vingt veinte venti twintig dwadzieścia dwudziestu'],
  [30, 'thirty dreißig trente treinta trenta dertig trzydzieści trzydziestu'],
  [40, 'forty vierzig quarante cuarenta quaranta veertig czterdzieści'],
  [45, 'fünfundvierzig quarante-cinq quarantacinque vijfenveertig'],
  [60, 'sixty sechzig soixante sesenta sessanta zestig sześćdziesiąt'],
] as const) {
  for (const w of list.split(' ')) SPELLED[w] = value;
}
const WORDS = Object.keys(SPELLED).sort((a, b) => b.length - a.length).join('|');
const FIGURE = String.raw`(?:\d+\s+\d\/\d|\d+\s?[½¼¾⅓⅔⅛]|\d+\/\d+|\d+(?:[.,]\d+)?|[½¼¾⅓⅔⅛])`;
const N = String.raw`(?:${FIGURE}|(?<!\p{L})(?:${WORDS})(?!\p{L}))`;
const TO = String.raw`\s*(?:-|–|—|to|or|bis|oder|à|ou|a|o|tot|of|do|lub|al)\s*`;

function valueOf(raw: string): number {
  const text = raw.trim().toLowerCase().replace(',', '.');
  if (SPELLED[text] != null) return SPELLED[text];
  let total = 0;
  for (const part of text.replace(/([½¼¾⅓⅔⅛])/g, ' $1').split(/\s+/).filter(Boolean)) {
    const [top, under] = part.split('/').map(Number);
    total += VULGAR[part] ?? (under ? top / under : top);
  }
  return total;
}

/* ---------------------------------------------------------------- times */

const SECOND = 'seconds?|secs?|sekunden?|sek|secondes?|segundos?|seg|second[oi]|seconden?|sekund[aęy]?';
const MINUTE = 'minutes?|mins?|minuten?|minutos?|minut[oi]|minuut|minuutjes|minut[aęy]?';
const HOUR = 'hours?|hrs?|h|stunden?|std|heures?|horas?|or[ae]|uur|uren|uurtjes?|godzin[aęy]?|godz';
const AND = String.raw`(?:and|und|et|y|e|en|i)`;
/** "1 more minute", "5 bonnes minutes", "nog 3 extra minuten". */
const GOOD = String.raw`\s?-?(?:(?:more|further|good|full|extra|additional|weitere[nr]?|gute|volle|bonnes?|petites?|buon[ie]|altr[ie]|bei|buenos|más|goede|volle|dobre|kolejne)\s)?`;
/** "1 h", "2 to 3 hours", "1 Std. 20 Min.", "1h30", "une heure et demie". */
const HOURS = new RegExp(
  String.raw`(?<![\p{L}\d.,/])(${N})(?:${TO}(${N}))?${GOOD}(?:${HOUR})(?:(?<=h)(\d{2})(?!\d)|(?!\p{L})\.?(?:\s*(${AND}\s+(?:a\s+half|halbe?|demie|media|mezz[ao]|half|pół)(?!\p{L}))|,?\s*(?:${AND}\s+)?(\d{1,2})\s?(?:${MINUTE})(?!\p{L}))?)`,
  'giu',
);
/** Only a figure for seconds: "a second onion" is not a time. */
const MINUTES = new RegExp(String.raw`(?<![\p{L}\d.,/])(?:(${N})(?:${TO}(${N}))?${GOOD}(?:${MINUTE})|(${FIGURE})(?:${TO}(${FIGURE}))?\s?-?(?:${SECOND}))(?!\p{L})`, 'giu');
/** Times said without a number. */
const NAMED_TIMES: readonly (readonly [RegExp, number])[] = [
  [/(?<!\p{L})(?:three[- ]quarters of an hour|dreiviertelstunde|trois quarts d['’]heure|tres cuartos de hora|tre quarti d['’]ora|drie kwartier)(?!\p{L})/giu, 2700],
  [/(?<!\p{L})(?:(?:a )?quarter of an hour|(?:eine )?viertelstunde|(?:un )?quart d['’]heure|(?:un )?cuarto de hora|(?:un )?quarto d['’]ora|(?:een )?kwartier(?:tje)?|kwadrans)(?!\p{L})/giu, 900],
  [/(?<!\p{L})(?:half an hour|half[- ]hour|(?:eine )?halbe stunde|(?:une )?demi[- ]heure|media hora|mezz['’ ]?ora|(?:een )?half uur(?:tje)?|pół godziny)(?!\p{L})/giu, 1800],
  [/(?<!\p{L})(?:half a minute|half[- ]minute|(?:eine )?halbe minute|(?:une )?demi[- ]minute|medio minuto|mezzo minuto|(?:een )?halve minuut|pół minuty)(?!\p{L})/giu, 30],
  [/(?<!\p{L})un['’]ora e mezza(?!\p{L})/giu, 5400],
  [/(?<!\p{L})un['’]ora(?!\p{L})/giu, 3600],
  [/(?<!\p{L}|\d\s?)godzinę(?!\p{L})/giu, 3600],
  [/(?<!\p{L}|\d\s?)minutę(?!\p{L})/giu, 60],
];
/** "Stir every 5 minutes" and "5 minutes before serving" are not to be waited for. */
const AGAIN_AND_AGAIN = /(?:every|each|alle|jede|toutes les|chaque|cada|ogni|elke|iedere|om de|co)\s*$/iu;
const BEFOREHAND = /^\s*(?:before|vor|avant|antes|prima|voor|przed)(?!\p{L})/iu;

export interface Spell {
  at: number;
  len: number;
  /** Seconds. The same twice when it is not a range. */
  from: number;
  to: number;
  /** Something to set a timer for. */
  wait: boolean;
}

/** Every length of time in a text, wherever it is and however it is said. */
export function timesIn(text: string): Spell[] {
  const out: Spell[] = [];
  const add = (at: number, said: string, from: number, to: number) => {
    const len = said.trimEnd().length;
    if (out.some((s) => at < s.at + s.len && s.at < at + len)) return;
    out.push({ at, len, from: Math.round(from), to: Math.round(to), wait: !AGAIN_AND_AGAIN.test(text.slice(0, at)) && !BEFOREHAND.test(text.slice(at + len)) });
  };
  for (const [re, seconds] of NAMED_TIMES) for (const m of text.matchAll(re)) add(m.index, m[0], seconds, seconds);
  const range = (m: RegExpMatchArray, first: string, second: string | undefined, unit: number, more = 0) => {
    const from = valueOf(first) * unit + more;
    const to = second ? valueOf(second) * unit + more : from;
    if (from > 0) add(m.index ?? 0, m[0], Math.min(from, to), Math.max(from, to));
  };
  for (const m of text.matchAll(HOURS)) range(m, m[1], m[2], 3600, m[4] ? 1800 : Number(m[3] ?? m[5] ?? 0) * 60);
  for (const m of text.matchAll(MINUTES)) (m[1] ? range(m, m[1], m[2], 60) : range(m, m[3], m[4], 1));
  return out.sort((a, b) => a.at - b.at);
}

/* ----------------------------------------------------------------- heat */

const DEGREES = String.raw`(?:°|º|degrees?|grad|degrés?|grados|gradi|graden|stopni(?:e|ach)?)`;
const HEAT = new RegExp(String.raw`(?<![\d.,])(\d{2,3})(?:${TO}(\d{2,3}))?\s?(?:${DEGREES}\s?(c|f)?(?!\p{L})|(c|f)(?!\p{L}))`, 'giu');
const GAS = /(?:gas(?:\s?(?:mark|stufe|stand|no\.?))?|gasstufe|gasstand|thermostat|th\.?)\s?(\d)(?!\d)/giu;

interface Heat {
  at: number;
  len: number;
  says: string;
  scale: 'c' | 'f' | 'gas';
}

function heatIn(text: string): Heat[] {
  const out: Heat[] = [];
  for (const m of text.matchAll(HEAT)) {
    const scale = (m[3] ?? m[4] ?? (Number(m[1]) > 260 ? 'f' : 'c')).toLowerCase() as 'c' | 'f';
    for (const n of [m[1], m[2]]) if (n) out.push({ at: m.index, len: m[0].trimEnd().length, says: `${n}${scale}`, scale });
  }
  for (const m of text.matchAll(GAS)) out.push({ at: m.index, len: m[0].length, says: `gas${m[1]}`, scale: 'gas' });
  return out;
}

/** The text with what was already looked at taken out. */
const blank = (text: string, parts: readonly { at: number; len: number }[]): string =>
  parts.reduce((t, p) => t.slice(0, p.at) + ' '.repeat(p.len) + t.slice(p.at + p.len), text);

/** All other numbers: amounts, pieces, the size of a tin. */
function countsIn(text: string, { spelled }: { spelled: boolean }): number[] {
  const rest = blank(text, [...timesIn(text), ...heatIn(text)]);
  const out = [...rest.matchAll(new RegExp(FIGURE, 'gu'))].map((m) => valueOf(m[0]));
  // "A" and "one" are said without counting anything.
  if (spelled) for (const w of wordsIn(rest)) if ((SPELLED[w.raw] ?? 0) > 1) out.push(SPELLED[w.raw]);
  return out;
}

/* ---------------------------------------------------------- ingredients */

interface Word {
  raw: string;
  key: string;
}
/** Words that change in the middle, by the form they are listed in. */
const BENT: Record<string, string> = {
  soli: 'sol', sola: 'sol', cukru: 'cukier', cukrem: 'cukier', sera: 'ser', serem: 'ser', miodu: 'miod', miodem: 'miod', octu: 'ocet', octem: 'ocet',
  ryzu: 'ryz', ryzem: 'ryz', jajek: 'jajka', jaj: 'jajka',
  uovo: 'uova', noci: 'noce', mele: 'mela', pere: 'pera', leaves: 'leaf', loaves: 'loaf', halves: 'half',
};
const wordsIn = (text: string): Word[] =>
  (text.toLowerCase().match(/\p{L}+/gu) ?? []).map((raw) => {
    const key = fold(raw);
    return { raw, key: BENT[key] ?? key };
  });
/** One letter apart, and nothing to do with each other. */
const STRANGERS = new Set(['pasta paste', 'paste pasta', 'pasta pastes', 'pastes pasta']);

/** One word in two of its forms: "carrot" and "carrots", "Zwiebel" and "Zwiebeln". */
function alike(a: Word, b: Word, lang: Lang): boolean {
  if (a.key === b.key) return true;
  if (STRANGERS.has(`${a.key} ${b.key}`)) return false;
  const [short, long] = a.key.length <= b.key.length ? [a.key, b.key] : [b.key, a.key];
  if (short.length < 3) return false;
  const more = long.length - short.length;
  if (long.startsWith(short) && more <= (short.length < 5 ? 1 : 3)) return true;
  // "berries" and "berry", "cipolle" and "cipolla", "cebolli" and "cebollas".
  if (short.length >= 5 && more <= 2 && long.startsWith(short.slice(0, -1))) return true;
  // Polish bends every noun: "mąka", "mąkę"; "czosnek", "czosnku".
  if (lang !== 'pl' || more > 3) return false;
  let same = 0;
  while (same < short.length && short[same] === long[same]) same += 1;
  return same >= Math.max(3, short.length - (short.length < 6 ? 1 : 2));
}

/** "Öl" for "Olivenöl", "Nudeln" for "Eiernudeln": the end of the name, alone. */
const endOf = (said: Word, name: Word, lang: Lang): boolean =>
  (lang === 'de' || lang === 'nl') && (said.key.length >= 3 || /^(?:ol|ei|ui)$/.test(said.key)) && !SAYS_LITTLE.has(said.key) && !A_CUT.has(said.key) && name.key.length - said.key.length >= 3 && name.key.endsWith(said.key);
/** "Zwiebelwürfel" for "Zwiebel". */
const startOf = (said: Word, name: Word): boolean => name.key.length >= 5 && said.key.startsWith(name.key.replace(/(?:en|n|e|s)$/, ''));

/** Words in a name that say nothing about which ingredient it is. */
const SAYS_LITTLE = new Set(
  ('de di du da la le el lo il al au aux en in of from per na do ze an am im die der das den dem ein eine einer einem the with some any fresh frische frischer frisches frais fraiche fraiches fresco fresca freschi frescas verse swieze swiezy swieza large small medium grosse kleine grote gran grande grandi petit petite ' +
    'finely chopped sliced diced ground grated gehackt gehackte gemahlen gemahlener gerieben geriebener hache hachee rape moulu picado picada molido molida rallado tritato macinato grattugiato gemalen geraspte mielony mielona tarty siekany ' +
    'dried getrocknet getrockneter seche seco secchi gedroogde suszony suszona and und et with mit avec con met the der die das les des del della von van per pour for')
    .split(' '),
);
/** How something is cut says nothing about what it is: "in blokjes" is not "tomatenblokjes". */
const A_CUT = new Set('blokjes blokje stukjes stukje plakjes reepjes ringen partjes wurfel stucke stuck stuckchen scheiben streifen ringe spalten'.split(' '));
/** "Chicken thighs" is chicken, and "garlic cloves" is garlic. */
const A_PART = new Set(
  ([...A_CUT].join(' ') + ' ' +
    'thighs thigh breast breasts leg legs wings fillet fillets mince cloves clove stalks stalk sticks stick leaves leaf sprigs sprig bunch florets head heads zest juice ' +
    'brust schenkel filet zehe zehen stange stangen blatter blatt zweige zweig bund gousse gousses branche branches feuilles feuille botte cuisse cuisses blanc blancs ' +
    'diente dientes rama ramas hojas hoja manojo pechuga muslos muslo spicchi spicchio foglie foglia gambi gambo mazzetto petto cosce teentjes teentje stengels stengel blaadjes takjes bosje dijen ' +
    'zabki zabek galazki galazka liscie lisc peczek piers udka filety').split(' '),
);

export type Lang = 'en' | 'de' | 'fr' | 'es' | 'it' | 'nl' | 'pl';
const SMALL_WORDS: Record<Lang, RegExp> = {
  en: /(?<!\p{L})(?:the|and|with|until|into|for|then|to)(?!\p{L})/giu,
  de: /(?<!\p{L})(?:und|die|der|das|mit|bis|den|dann|im|ein)(?!\p{L})/giu,
  fr: /(?<!\p{L})(?:les|le|et|dans|avec|jusqu|puis|du|des|au)(?!\p{L})/giu,
  es: /(?<!\p{L})(?:el|los|las|y|con|hasta|en|una|unos|del)(?!\p{L})/giu,
  it: /(?<!\p{L})(?:il|gli|e|con|fino|nel|per|una|di|della)(?!\p{L})/giu,
  nl: /(?<!\p{L})(?:de|het|een|en|met|tot|dan|voeg|in|op)(?!\p{L})/giu,
  pl: /(?<!\p{L})(?:i|na|do|z|się|przez|aż|oraz|w|ok)(?!\p{L})/giu,
};
/** The language of a recipe, from the small words it is held together with. */
export function languageOf(text: string): Lang {
  let best: Lang = 'en';
  let most = 0;
  for (const [lang, re] of Object.entries(SMALL_WORDS) as [Lang, RegExp][]) {
    const n = (text.match(re) ?? []).length;
    if (n > most) [best, most] = [lang, n];
  }
  return best;
}

interface Known {
  words: Word[];
  /** The word that names the thing itself. */
  head: Word | undefined;
}

/** Polish puts "white" before the cabbage and "wheat" behind the flour. */
const PL_ADJECTIVE = /(?:[nw]y|[nw]a|[nw]e|sk[iae]|[sc]ki[ej]?|rwon[aey]|ał[aey]|lon[aey]|łod[ak]i[ej]?)$/u;

function known(name: string, lang: Lang): Known {
  const words = wordsIn(name.replace(/\([^)]*\)/g, ' ')).filter((w) => w.key.length > 1 && !SAYS_LITTLE.has(w.key));
  const own = words.filter((w) => !A_PART.has(w.key));
  const named = own.length ? own : words;
  // "Egg noodles" are noodles, "huile d'olive" is oil.
  const head =
    lang === 'pl' ? (named.find((w) => !PL_ADJECTIVE.test(w.raw)) ?? named[0])
    : lang === 'en' || lang === 'de' || lang === 'nl' ? (/\s(?:of|von|van)\s/i.test(name) ? named[0] : named[named.length - 1])
    : named[0];
  return { words, head };
}

/** "Knoblauch" for "Knoblauchzehen", "Hähnchen" for "Hähnchenbrust". */
const withoutPart = (said: Word, name: Word): boolean => said.key.length >= 3 && name.key.startsWith(said.key) && A_PART.has(name.key.slice(said.key.length).replace(/^[sn](?=[^aeiou])/, ''));

const hits = (said: Word, name: Word, lang: Lang): boolean => alike(said, name, lang) || endOf(said, name, lang) || startOf(said, name) || withoutPart(said, name);

/** "Bouillon de boeuf" is one thing, "the broth and chicken" and "broth, chicken" are two. */
const JOINT = new Set('de du d des del della dell di da al alla a la l au van von of z ze'.split(' '));
function together(text: string, said: readonly Word[], at: readonly number[]): boolean {
  const [from, to] = [Math.min(...at), Math.max(...at)];
  if (said.slice(from, to).some((w, i) => !at.includes(from + i) && !JOINT.has(w.key))) return false;
  return !/[,;:.!?]/.test([...text.matchAll(/\p{L}+[^\p{L}]*/gu)].slice(from, to).map((m) => m[0]).join(''));
}

/**
 * Which of the ingredients a sentence names.
 *
 * "Beat the eggs" is about the eggs and not the egg noodles, and "olive oil" is
 * not the sesame oil: whoever is named most fully is meant.
 */
export function namedIn(text: string, names: readonly string[], lang: Lang): number[] {
  const said = wordsIn(text);
  const list = names.map((n) => known(n, lang));
  const found = new Set<number>();
  const loose: number[][] = [];

  // "Chicken broth" said in full: that "chicken" is not the chicken thighs.
  const taken = new Map<number, number[]>();
  list.forEach((k, i) => {
    if (k.words.length < 2) return;
    said.forEach((_, from) => {
      const at = k.words.map((n) => said.findIndex((s, j) => j >= from && j <= from + k.words.length && hits(s, n, lang)));
      if (at.includes(-1) || new Set(at).size < at.length || !together(text, said, at)) return;
      for (const j of at) taken.set(j, [...new Set([...(taken.get(j) ?? []), i])]);
    });
  });

  said.forEach((w, at) => {
    const near = said.slice(Math.max(0, at - 3), at + 4);
    // How many of its words are there, then how much of the name that is, then
    // whether it is the word itself: "Zucker" is not the "Vanillezucker".
    const score = (k: Known) => {
      const n = k.words.filter((x) => near.some((s) => hits(s, x, lang))).length;
      return n + n / k.words.length + (k.words.some((x) => alike(w, x, lang)) ? 0.1 : 0);
    };
    const by = (pick: (k: Known) => Word[]) =>
      list.flatMap((k, i) => (pick(k).some((n) => hits(w, n, lang)) && (taken.get(at)?.includes(i) ?? true) ? [i] : []));
    const best = (of: number[]) => {
      const top = Math.max(...of.map((i) => score(list[i])));
      return of.filter((i) => score(list[i]) >= top - 0.001);
    };
    const heads = by((k) => (k.head ? [k.head] : []));
    if (heads.length) for (const i of best(heads)) found.add(i);
    // Only a second word of the name: "the chicken" for "chicken broth".
    else {
      const other = by((k) => k.words.filter((n) => !A_PART.has(n.key)));
      if (other.length) loose.push(best(other));
    }
  });
  for (const of of loose) {
    const left = of.filter((i) => !found.has(i));
    // Two could be meant and neither is said: then nothing is claimed.
    if (left.length === 1 && left.length === of.length) found.add(left[0]);
  }
  return [...found].sort((a, b) => a - b);
}

/** Foods an AI likes to add by itself, one line each, in every language. */
const FOODS = `milk milch lait leche latte melk mleko
cream sahne schlagsahne crème creme nata panna room slagroom śmietana śmietanka
butter beurre mantequilla burro boter masło
cheese käse fromage queso formaggio kaas ser parmesan parmesano parmigiano parmezan mozzarella feta cheddar
egg eggs ei eier œuf œufs oeuf oeufs huevo huevos uovo uova eieren jajko jajka jajek
flour mehl farine harina farina bloem mąka
sugar zucker sucre azúcar zucchero suiker cukier
honey honig miel miele honing miód
salt salz sel sal sale zout sól
pepper pfeffer poivre pimienta pepe peper pieprz
oil öl huile aceite olio olie olej oliwa
vinegar essig vinaigre vinagre aceto azijn ocet
garlic knoblauch ail ajo aglio knoflook czosnek
onion zwiebel oignon cebolla cipolla ui uien cebula shallot schalotte échalote chalota scalogno sjalot szalotka
tomato tomate pomodoro tomaat pomidor
potato kartoffel patata aardappel ziemniak
carrot karotte möhre carotte zanahoria carota wortel marchew
mushroom champignon pilz seta champiñón fungo paddenstoel pieczarka grzyb
lemon zitrone citron limón limone citroen cytryna
wine wein vin vino wijn wino
broth stock brühe fond bouillon caldo brodo bulion rosół
soy soja sojasauce soia
nuts nüsse noix nueces noci noten orzechy walnut walnuss hazelnut haselnuss noisette avellana nocciola hazelnoot
almond mandel amande almendra mandorla amandel migdał
peanut erdnuss cacahuète cacahuete arachide pinda orzeszki
fish fisch poisson pescado pesce vis ryba salmon lachs saumon salmone zalm łosoś tuna thunfisch thon atún tonno tonijn tuńczyk
shrimp prawn garnele crevette gamba langostino gambero garnaal krewetka
chicken hähnchen huhn poulet pollo kip kurczak
beef rind rindfleisch bœuf boeuf ternera manzo rundvlees wołowina
pork schwein schweinefleisch porc cerdo maiale varkensvlees wieprzowina bacon speck lardon pancetta spek boczek ham schinken jambon jamón prosciutto szynka
rice reis riz arroz riso rijst ryż
parsley petersilie persil perejil prezzemolo peterselie pietruszka
basil basilikum basilic albahaca basilico basilicum bazylia
cinnamon zimt cannelle canela cannella kaneel cynamon
chocolate schokolade chocolat cioccolato chocolade czekolada
yeast hefe levure levadura lievito gist drożdże`
  .split('\n')
  .map((row) => row.split(' ').map((raw) => ({ raw, key: fold(raw) })));

/** The foods in a text, as rows of the table above. */
function foodsIn(text: string, lang: Lang): Set<number> {
  const out = new Set<number>();
  for (const w of wordsIn(text)) {
    FOODS.forEach((row, i) => {
      if (row.some((f) => (f.key.length < 4 ? f.key === w.key : alike(w, f, lang)) || endOf(f, w, lang))) out.add(i);
    });
  }
  return out;
}

/* ------------------------------------------------------------- warnings */

/** What the reader is told not to do. "Don't worry" and "if you don't have" are chat. */
const DONT =
  /(?<!if you |falls du |wenn du |si vous |si tu |se )(?<!\p{L})(?:do not|don['’]t|never|avoid|(?:nicht|nie|niemals)(?! (?:zu|ganz|nur|unbedingt|so|alle|alles)| mehr (?!(?:\p{L}+ )?\p{L}+(?:en|eln|ern)(?!\p{L})))|auf keinen fall|vermeide\w*|(?:ne|n['’]) ?\p{L}+ (?:pas|jamais)|évite[rz]?|no (?:lo |la |los |las |se |le )?(?:dejes?|dejar|hierva|remuevas?|abras?|abrir|remover|tapar|mezcles?|cocines?|pases?|quemes?)|nunca|evita(?:r|ndo)?|non (?:lo |la |li |le |si )?(?:far|fate|deve|devono|mescol|apr|bruc|cuoc|copr|lascia)\p{L}*|mai|evitare|(?:niet|nooit)(?! (?:te|helemaal|alleen|zo)| meer (?!(?:\p{L}+ )?\p{L}+en(?!\p{L})))|vermijd|nie (?!tylko|więcej)\p{L}+|nigdy|unikaj)(?!\p{L})(?! (?:worry|have|mind|like|want))/iu;
const A_NO =
  /(?<!\p{L})(?:not|don['’]t|never|avoid|without|no|nicht|nie|niemals|kein\p{L}*|ohne|vermeide\w*|pas|jamais|sans|évite\p{L}*|nunca|sin|evita\p{L}*|non|mai|senza|niet|nooit|geen|zonder|vermijd|nigdy|bez|unikaj)(?!\p{L})/iu;
/** Whether meat is safe to eat, and whether somebody gets hurt. */
const SAFETY: readonly RegExp[] = [
  /pink|raw(?!\p{L})|cooked through|undercooked|core temp|internal temp|run clear|rosa(?!\p{L})|(?<!\p{L})roh(?!\p{L})|durchgegart|durchgebraten|durch ist|kerntemperatur|(?<!\p{L})rosée?s?(?!\p{L})|(?<!\p{L})crue?s?(?!\p{L})|à cœur|a coeur|crud[ao]s?(?!\p{L})|rosad[ao]|(?<!\p{L})cotto al|al cuore|crudo|gaar|rauw|kerntemp|surow|różow/iu,
  /be careful|caution|warning|danger|hot oil|hot fat|splatter|spit|allerg|vorsicht(?!ig)|achtung|gefahr|spritz|heißes? (?:öl|fett)|(?:faites |)attention|prudence|éclabouss|(?<!con )cuidado(?!samente)|peligro|salpic|attenzione|pericolo|schizz|pas op|gevaar|spatten|uwaga|uważaj|niebezp|pryska|alerg/iu,
];

/** How hot the hob is, and whether the lid is on: said differently, it burns or boils over. */
const SETTINGS: readonly (readonly [RegExp, boolean])[] = [
  [/(?:low|gentle) heat|(?:niedrig|schwach|gering|klein|sanft)\p{L}* (?:hitze|stufe|flamme)|feu doux|fuego (?:lento|bajo|suave)|fuoco (?:lento|basso|dolce)|(?:laag|zacht) vuur|(?:mał|niewielk|woln)\p{L}+ ogni/iu, true],
  [/medium(?:[- ](?:low|high))? heat|mittler\p{L}* (?:hitze|stufe|flamme)|feu moyen|fuego medio|fuoco medio|(?:middelhoog|matig|halfhoog|middelmatig) vuur|średni\p{L}+ ogni/iu, true],
  [/(?<!medium[- ])high heat|(?:stark|hoh|groß)\p{L}* (?:hitze|stufe|flamme)|feu vif|fuego (?:vivo|fuerte|alto)|fuoco (?:vivo|alto)|hoog vuur|(?:duż|wysok|ostr|mocn)\p{L}+ ogni/iu, true],
  [/uncovered|without (?:a|the) lid|(?:ohne|offen\p{L}*) (?:deckel|topf)|(?<!\p{L})offen (?:k|g|e)|à découvert|sans couvercle|sin tapa|destapad|senza coperchio|scopert|zonder deksel|bez przykryc/iu, false],
  [/(?<!un)cover(?:ed)?(?!\p{L})|lid on|zugedeckt|abgedeckt|abdecken|geschlossen\p{L}* deckel|(?<!dé)couvr|à couvert|(?<!des)tapad[ao]|coperto|coprire|afgedekt|deksel op|pod przykryciem|przykry[ćtj]/iu, false],
];

/* ------------------------------------------------------------ the check */

/** What is wrong with a shortened step, in words the next AI can act on. */
export function stepFaults(was: string, now: string, names: readonly string[], before: readonly string[], lang: Lang): string[] {
  const faults: string[] = [];
  const earlier = [...before, was].join('\n');
  const [wasTimes, nowTimes] = [timesIn(was), timesIn(now)];
  const [wasHeat, nowHeat] = [heatIn(was), heatIn(now)];

  // Left out altogether: fine for "Enjoy, and tag me!", not for a step.
  if (!now.trim()) {
    const first = namedIn(was, names, lang).filter((i) => !namedIn(before.join('\n'), names, lang).includes(i));
    return wasTimes.length || wasHeat.length || first.length || SAFETY.some((s) => s.test(was)) ? ['this step was left out'] : [];
  }

  for (const t of nowTimes) if (!wasTimes.some((s) => s.from === t.from && s.to === t.to)) faults.push(`"${now.slice(t.at, t.at + t.len)}" is not in the original`);
  for (const s of wasTimes) if (!nowTimes.some((t) => s.from === t.from && s.to === t.to)) faults.push(`"${was.slice(s.at, s.at + s.len)}" is missing`);

  for (const h of nowHeat) if (!wasHeat.some((x) => x.says === h.says)) faults.push(`"${now.slice(h.at, h.at + h.len)}" is not in the original`);
  // 180 °C (350 °F, gas 4) is one heat said three times: the first will do.
  const scale = wasHeat[0]?.scale;
  for (const h of wasHeat) if (h.scale === scale && !nowHeat.some((x) => x.says === h.says)) faults.push(`"${was.slice(h.at, h.at + h.len)}" is missing`);

  const counted = new Set(countsIn(was, { spelled: true }).map((n) => n.toFixed(2)));
  for (const n of countsIn(now, { spelled: true })) if (!counted.has(n.toFixed(2))) faults.push(`the number ${Number(n.toFixed(2))} is not in the original`);

  const [has, had, everHad] = [namedIn(now, names, lang), namedIn(was, names, lang), namedIn(earlier, names, lang)];
  const goneIn = namedIn(before.join('\n'), names, lang);
  for (const i of had) if (!goneIn.includes(i) && !has.includes(i)) faults.push(`${names[i]} is missing`);
  for (const i of has) if (!everHad.includes(i)) faults.push(`${names[i]} is not in the original`);
  const there = foodsIn(earlier, lang);
  for (const f of foodsIn(now, lang)) if (!there.has(f)) faults.push(`${wordsIn(now).find((w) => foodsIn(w.raw, lang).has(f))?.raw ?? FOODS[f][0].raw} is not in the original`);

  for (const [says, both] of SETTINGS) {
    if (says.test(now) && !says.test(was)) faults.push(`"${says.exec(now)?.[0]}" is not in the original`);
    if (both && says.test(was) && !says.test(now)) faults.push(`"${says.exec(was)?.[0]}" is missing`);
  }
  if (DONT.test(was) && !A_NO.test(now)) faults.push(`what NOT to do is missing: "${DONT.exec(was)?.[0]}"`);
  for (const s of SAFETY) if (s.test(was) && !s.test(now)) faults.push(`the warning "${s.exec(was)?.[0]}" is missing`);

  if (/https?:|www\.|[#@]\p{L}|<\w/u.test(now)) faults.push('it has a link or a tag in it');
  if (now.length > 300 || (was.length > 160 && now.length > was.length * 0.9)) faults.push('it is too long');
  return faults;
}

/** Written in another language, hardly any word is the same. */
export function sameLanguage(was: readonly string[], now: readonly string[]): boolean {
  const theirs = wordsIn(was.join(' ')).filter((w) => w.key.length > 3);
  const ours = wordsIn(now.join(' ')).filter((w) => w.key.length > 3);
  if (ours.length < 6) return true;
  return ours.filter((w) => theirs.some((t) => t.key.slice(0, 4) === w.key.slice(0, 4))).length / ours.length >= 0.35;
}

/* ------------------------------------------------------------- finished */

/** No kitchen timer runs for longer. Marinades are not waited for at the stove. */
const TIMER_MAX = 4 * 3600;

/** The steps as the app keeps them. */
export function readySteps(texts: readonly string[], names: readonly string[]): Step[] {
  const seen = new Set<number>();
  const lang = languageOf(texts.join('\n'));
  return texts
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, MAX_STEPS)
    .map((text) => {
      const uses = namedIn(text, names, lang).filter((i) => !seen.has(i));
      for (const i of uses) seen.add(i);
      const timers = timesIn(text)
        .filter((t) => t.wait && t.from >= 20 && t.from <= TIMER_MAX)
        // "25 to 30 minutes" rings at 25: looking early costs nothing.
        .map((t) => ({ at: t.at, len: t.len, seconds: t.from }));
      return { text, uses, timers, ...(countsIn(text, { spelled: false }).length ? { amounts: true as const } : {}) };
    });
}
