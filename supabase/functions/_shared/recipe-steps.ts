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
/** "auf der 1. Schiene": the full stop belongs to the number. */
const ORDINAL = /(?<!\p{L})(?:der|die|das|den|dem|am|im|zum|zur|vom|beim|jede[nrs]?|na|od|do) \d{1,2}\.$/iu;

function sentences(text: string): string[] {
  const out: string[] = [];
  for (const bit of text.split(/(?<=[.!?…])\s+(?=[\p{Lu}\d¿¡"„«])/u)) {
    const last = out.at(-1);
    if (last && (ABBREVIATED.test(last) || ORDINAL.test(last))) out[out.length - 1] = `${last} ${bit}`;
    else out.push(bit);
  }
  return out;
}

/** "Grate them. 2. Add the egg. 3. Fry." in one row: its own numbers say where to cut. */
function atItsNumbers(line: string): string[] {
  const marks = [...line.matchAll(/(?<=^|[.!?…:;)]\s+)(\d{1,2})[.)]\s+(?=\p{L})/gu)];
  const first = Number(marks[0]?.[1]);
  if (marks.length < 2 || first > 2 || marks.some((m, i) => Number(m[1]) !== first + i)) return [line];
  const cuts = [{ from: 0, to: 0 }, ...marks.map((m) => ({ from: m.index, to: m.index + m[0].length }))];
  return cuts.map((c, i) => line.slice(c.to, cuts[i + 1]?.from).replace(/\s+\d{1,2}[.)]\s*$/, '').trim()).filter(Boolean);
}

/** A wall of text into steps somebody can find their place in. No word changes. */
export function cutLong(lines: readonly string[]): string[] {
  return lines.flatMap(atItsNumbers).flatMap((line) => {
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

export type Lang = 'en' | 'de' | 'fr' | 'es' | 'it' | 'nl' | 'pl';

/** By language: "four" is an oven in French, "ten" is "have" in Spanish, "sei" is "be" in German. */
const VALUES = [1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 30, 40, 45, 60];
const COUNTING: Record<Lang, string> = {
  en: 'one/a/an|-|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|-|sixty',
  de: 'ein/eine/einen/einer/einem|anderthalb/eineinhalb|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwölf|fünfzehn|zwanzig|dreißig|vierzig|fünfundvierzig|sechzig',
  fr: 'un/une|-|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|quinze|vingt|trente|quarante|quarante-cinq|soixante',
  es: 'uno/una/un|-|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|quince|veinte|treinta|cuarenta|-|sesenta',
  it: 'uno/una/un|-|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|dodici|quindici|venti|trenta|quaranta|quarantacinque|sessanta',
  nl: 'een/één|anderhalf/anderhalve|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|twaalf|vijftien|twintig|dertig|veertig|vijfenveertig|zestig',
  pl: 'jeden/jedna/jedną/jedno/jednej|półtora/półtorej|dwa/dwie/dwóch/dwu|trzy/trzech|cztery/czterech|pięć/pięciu|sześć/sześciu|siedem|osiem|dziewięć|dziesięć/dziesięciu|dwanaście|piętnaście/piętnastu|dwadzieścia/dwudziestu|trzydzieści/trzydziestu|czterdzieści|-|sześćdziesiąt',
};
/** All of them together, for times: next to "minutes" there is no mistaking them. */
const SPELLED: Record<string, number> = {};
const SPELLED_IN = {} as Record<Lang, Record<string, number>>;
for (const [lang, row] of Object.entries(COUNTING) as [Lang, string][]) {
  SPELLED_IN[lang] = {};
  row.split('|').forEach((words, i) => {
    for (const w of words.split('/')) if (w !== '-') SPELLED[w] = SPELLED_IN[lang][w] = VALUES[i];
  });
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
const MINUTE = 'minutes?|mins?|minuten?|minutos?|minut[ií]?(?:llos?|tos?)|minut[oi]|minuut|minuutjes?|minütchen|minut[aęy]?';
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
  // "En hora y media", without the "una".
  [/(?<!\p{L}|\d\s?|½\s?|(?<!\p{L})(?:una|dos|tres|cuatro|cinco|seis)\s)hora y media(?!\p{L})/giu, 5400],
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
const GAS = /(?<!\p{L})(?:gas(?:\s?(?:mark|stufe|stand|no\.?))?|gasstufe|gasstand|thermostat|th\.?)\s?(\d)(?!\d)/giu;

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
function countsIn(text: string, { spelled }: { spelled: Lang | null }): number[] {
  const rest = blank(text, [...timesIn(text), ...heatIn(text)]);
  const out = [...rest.matchAll(new RegExp(FIGURE, 'gu'))].map((m) => valueOf(m[0]));
  // "A" and "one" are said without counting anything.
  if (spelled) for (const w of wordsIn(rest)) if ((SPELLED_IN[spelled][w.raw] ?? 0) > 1) out.push(SPELLED_IN[spelled][w.raw]);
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
const STRANGERS = new Set(['pasta paste', 'paste pasta', 'pasta pastes', 'pastes pasta', 'pesce pesche', 'pesche pesce']);
/** Seasoning said as something to do: "salzen" is salt, "salpimienta" is both. */
const SEASONING: Partial<Record<Lang, readonly (readonly [RegExp, string])[]>> = {
  de: [[/(?<!\p{L})(?:nach)?salz(?:en|e|t)(?!\p{L})/giu, 'Salz'], [/(?<!\p{L})(?:nach)?pfeffer(?:n|t|e)(?!\p{L})/giu, 'Pfeffer']],
  fr: [[/(?<!\p{L})(?:re)?sal(?:er|ez|ons|e)(?!\p{L})/giu, 'sel'], [/(?<!\p{L})poivr(?:er|ez|ons|e)(?!\p{L})/giu, 'poivre']],
  es: [[/(?<!\p{L})salpim(?:ent|ient)\p{L}+/giu, 'sal, pimienta'], [/(?<!\p{L})sal(?:ar|amos|a)(?!\p{L})/giu, 'sal']],
  it: [[/(?<!\p{L})sal(?:ate|are|ando|a)(?!\p{L})/giu, 'sale'], [/(?<!\p{L})pep(?:ate|are|ando|a)(?!\p{L})/giu, 'pepe']],
  pl: [[/(?<!\p{L})(?:po|o|do)?s[oó]l(?:|ić|imy|cie)(?!\p{L})/giu, 'sól'], [/(?<!\p{L})(?:po|do)?pieprz(?:yć|ymy|cie)?(?!\p{L})/giu, 'pieprz']],
};
const asFoods = (text: string, lang: Lang): string => (SEASONING[lang] ?? []).reduce((t, [says, food]) => t.replace(says, food), text);

/** What a Polish noun or adjective can end in: "masł-o, -a, -em", and not "mas-a". */
const PL_END = /^(?:|[aeiouy]|ow|om|em|am|ie|ia|ii|iu|io|iem|iom|iow|ami|ach|iami|iach|ej|ego|emu|ym|im|ych|ich|ymi|imi|k[aeiouy]|ek|kow|kom|kiem|kami|kach|c[aeu])$/;

/** A slip of the pen in a long word: one letter too many, missing, or another. */
function oneSlip(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 8 || Math.abs(a.length - b.length) > 1) return false;
  let front = 0;
  while (front < a.length && a[front] === b[front]) front += 1;
  let back = 0;
  while (back < Math.min(a.length, b.length) - front && a.at(-1 - back) === b.at(-1 - back)) back += 1;
  return Math.max(a.length, b.length) - front - back <= 1;
}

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
  if (oneSlip(short, long)) return true;
  // Polish bends every noun: "mąka", "mąkę"; "czosnek", "czosnku".
  if (lang !== 'pl' || more > 3) return false;
  let same = 0;
  while (same < short.length && short[same] === long[same]) same += 1;
  return same >= Math.max(3, short.length - (short.length < 6 ? 1 : 2)) && PL_END.test(short.slice(same)) && PL_END.test(long.slice(same));
}

const PLURAL = /(?:en|n|e|s)$/;
/** "Öl" for "Olivenöl", "Nudeln" for "Eiernudeln", "Rouladen" for "Rinderroulade": the end of the name, alone. */
function endOf(said: Word, name: Word, lang: Lang): boolean {
  if (lang !== 'de' && lang !== 'nl') return false;
  if ((said.key.length < 3 && !/^(?:ol|ei|ui)$/.test(said.key)) || SAYS_LITTLE.has(said.key) || A_CUT.has(said.key)) return false;
  if (name.key.length - said.key.length >= 3 && name.key.endsWith(said.key)) return true;
  const [end, whole] = [said.key.replace(PLURAL, ''), name.key.replace(PLURAL, '')];
  return end.length >= 5 && whole.length - end.length >= 3 && whole.endsWith(end);
}
/** "Kartoffelsuppe" is the dish and not the potatoes. */
const A_DISH = /(?:suppen?|eintopf|auflauf|salate?|kuchen|torte|pfanne|gratin|curry|gulasch|brei|soep|taart|schotel|stamppot|salade)$/;
/** "Zwiebelwürfel" for "Zwiebel". */
const startOf = (said: Word, name: Word): boolean => name.key.length >= 5 && said.key.startsWith(name.key.replace(PLURAL, '')) && !A_DISH.test(said.key.slice(name.key.length - 2));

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

/**
 * Part of a name, and by itself something else: "all ingredients" is not the
 * all-purpose flour, and "brown the meat" is not the brown sugar.
 */
const NOT_ALONE = new Set(
  ('all purpose cooking baking frying table kosher self raising rising whole plain strong light dark heavy double single low full free fat extra virgin baby hot cold warm dry sweet sour thick thin ' +
    'white red green black brown yellow golden ' +
    'rote roter rotes roten weisse weisser weisses grune gruner grunes schwarze schwarzer brauner braune brauner weiche warme kalte heisse trockener trockene susse saure scharfer scharfe mittelscharfer gerauchter geraucherter natives neutrales ' +
    'blanc blanche rouge vert verte noir noire doux douce sec entier entiere liquide epaisse fume fumee sale demi vierge cuisson ' +
    'blanco blanca rojo roja verde negro negra dulce entero entera ' +
    'bianco bianca rosso rossa nero nera dolce extravergine vergine intero grosso fino ' +
    'wit witte rood rode groen groene zwarte zoete zure droge volle halfvolle milde donkere bruin bruine').split(' '),
);
/** "Fresh pasta for lasagne" is the pasta. Behind the "for" stands a dish. */
const PURPOSE = /(?<=\p{L}{3}.*)\s(?:for|für|zum|zur|pour|para|per|voor|do)\s.*$/iu;

interface Known {
  words: Word[];
  /** The word that names the thing itself. */
  head: Word | undefined;
}

/** Polish puts "white" before the cabbage and "wheat" behind the flour. */
const PL_ADJECTIVE = /(?:[nw]y|[nw]a|[nw]e|sk[iae]|[sc]ki[ej]?|rwon[aey]|ał[aey]|lon[aey]|łod[ak]i[ej]?)$/u;

function known(name: string, lang: Lang): Known {
  const words = wordsIn(name.replace(/\([^)]*\)/g, ' ').replace(PURPOSE, '')).filter((w) => w.key.length > 1 && !SAYS_LITTLE.has(w.key));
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
  text = asFoods(text, lang);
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
      const other = by((k) => k.words.filter((n) => !A_PART.has(n.key) && !NOT_ALONE.has(n.key) && !(lang === 'pl' && PL_ADJECTIVE.test(n.raw))));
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

/**
 * Foods an AI likes to add by itself: en | de | fr | es | it | nl | pl.
 *
 * Every language only against its own column. "Fondo" is the bottom of a Spanish
 * pan and "caldo" is hot in Italian, and neither is a broth.
 */
const LANGS: readonly Lang[] = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl'];
const FOODS: readonly (readonly Word[][])[] = `milk|milch|lait|leche|latte|melk|mleko
cream|sahne schlagsahne creme|crème|nata|panna|room slagroom|śmietana śmietanka
butter|butter|beurre|mantequilla|burro|boter|masło
cheese|käse|fromage|queso|formaggio|kaas|ser
parmesan|parmesan|parmesan|parmesano|parmigiano|parmezaan|parmezan
mozzarella|mozzarella|mozzarella|mozzarella|mozzarella|mozzarella|mozzarella
feta|feta|feta|feta|feta|feta|feta
egg eggs|ei eier|œuf œufs oeuf oeufs|huevo huevos|uovo uova|ei eieren|jajko jajka jajek
flour|mehl|farine|harina|farina|bloem|mąka
sugar|zucker|sucre|azúcar|zucchero|suiker|cukier
honey|honig|miel|miel|miele|honing|miód
salt|salz|sel|sal|sale|zout|sól
pepper|pfeffer|poivre|pimienta|pepe|peper|pieprz
oil|öl|huile|aceite|olio|olie|olej oliwa
vinegar|essig|vinaigre|vinagre|aceto|azijn|ocet
garlic|knoblauch|ail|ajo|aglio|knoflook|czosnek
onion shallot|zwiebel schalotte|oignon échalote|cebolla chalota|cipolla scalogno|ui uien sjalot|cebula szalotka
tomato|tomate|tomate|tomate|pomodoro|tomaat|pomidor
potato|kartoffel|patate|patata|patata|aardappel|ziemniak
carrot|karotte möhre|carotte|zanahoria|carota|wortel|marchew
mushroom|champignon pilz|champignon|champiñón seta|fungo|champignon paddenstoel|pieczarka grzyb
lemon|zitrone|citron|limón|limone|citroen|cytryna
wine|wein|vin|vino|vino|wijn|wino
broth stock|brühe|bouillon|caldo|brodo|bouillon|bulion rosół
soy|soja sojasauce|soja|soja|soia|soja sojasaus|soja
nuts walnut hazelnut|nüsse walnuss haselnuss|noix noisette|nueces avellana|noci nocciola|noten walnoot hazelnoot|orzechy
almond|mandel|amande|almendra|mandorla|amandel|migdał
peanut|erdnuss|cacahuète arachide|cacahuete|arachide|pinda|orzeszki
fish salmon tuna|fisch lachs thunfisch|poisson saumon thon|pescado salmón atún|pesce salmone tonno|vis zalm tonijn|ryba łosoś tuńczyk
shrimp prawn|garnele|crevette|gamba langostino|gambero|garnaal|krewetka
chicken|hähnchen huhn|poulet|pollo|pollo|kip|kurczak
beef|rindfleisch|bœuf boeuf|ternera|manzo|rundvlees|wołowina
pork|schweinefleisch|porc|cerdo|maiale|varkensvlees|wieprzowina
bacon ham|speck bacon schinken|lardon jambon|bacon panceta jamón|pancetta speck prosciutto|spek bacon ham|boczek szynka
rice|reis|riz|arroz|riso|rijst|ryż
parsley|petersilie|persil|perejil|prezzemolo|peterselie|pietruszka
basil|basilikum|basilic|albahaca|basilico|basilicum|bazylia
cinnamon|zimt|cannelle|canela|cannella|kaneel|cynamon
chocolate|schokolade|chocolat|chocolate|cioccolato|chocolade|czekolada
yeast|hefe|levure|levadura|lievito|gist|drożdże`
  .split('\n')
  .map((row) => row.split('|').map((own) => own.split(' ').map((raw) => ({ raw, key: fold(raw) }))));

/** The foods in a text, as rows of the table above. */
function foodsIn(text: string, lang: Lang): Set<number> {
  const out = new Set<number>();
  // "Ajo", "ajos".
  // "Rapsöl" is oil. "Dabei" is no egg, and "Alkohol" no oil.
  const inside = (f: Word, w: Word) => endOf(f, w, lang) && (f.key.length > 2 || (f.raw === 'öl' && w.raw.endsWith('öl')));
  const short = (f: Word, w: Word) => f.key === w.key || (/^(?:en|fr|es)$/.test(lang) && `${f.key}s` === w.key);
  for (const w of wordsIn(asFoods(text, lang))) {
    FOODS.forEach((row, i) => {
      if (row[LANGS.indexOf(lang)].some((f) => (f.key.length < 4 ? short(f, w) : alike(w, f, lang)) || inside(f, w))) out.add(i);
    });
  }
  return out;
}

/* ------------------------------------------------------------- warnings */

/** What the reader is told not to do. "Don't worry" and "if you don't have" are chat. */
const DONT =
  /(?<!if you |falls du |wenn du |si vous |si tu |se |vergiss |vergesst |vergessen sie |vergeet |aarzel )(?<!\p{L})(?:do not|don['’]t|never|avoid|(?:nicht|nie|niemals)(?! (?:vergessen|zapom\p{L}*|tylko|więcej|zu|ganz|nur|unbedingt|so|alle|alles)| mehr (?!(?:\p{L}+ )?\p{L}+(?:en|eln|ern)(?!\p{L})))|auf keinen fall|vermeide\w*|(?:ne |n['’])(?!oubli|hésit)\p{L}+ (?:pas|jamais)|évite[rz]?|no (?:lo |la |los |las |se |le )?(?:dejes?|dejar|hierva|remuevas?|abras?|abrir|remover|tapar|mezcles?|cocines?|pases?|quemes?)|nunca|evita(?:r|ndo)?|non (?:lo |la |li |le |si )?(?:far|fate|deve|devono|mescol|apr|bruc|cuoc|copr|lascia)\p{L}*|mai|evitare|(?:niet|nooit)(?! (?:vergeten|te|helemaal|alleen|zo)| meer (?!(?:\p{L}+ )?\p{L}+en(?!\p{L})))|vermijd|nie (?!tylko|więcej|zapom)\p{L}+|nigdy|unikaj)(?!\p{L})(?! (?:worry|forget|have|mind|like|want))/iu;
const A_NO =
  /(?<!\p{L})(?:not|don['’]t|never|avoid|without|no|nicht|nie|niemals|kein\p{L}*|ohne|vermeide\w*|pas|jamais|sans|évite\p{L}*|nunca|sin|evita\p{L}*|non|mai|senza|niet|nooit|geen|zonder|vermijd|nigdy|bez|unikaj)(?!\p{L})/iu;
/** Whether meat is safe to eat, and whether somebody gets hurt. */
const SAFETY: readonly RegExp[] = [
  /(?<!\p{L})(?:pink|raw)(?!\p{L})|cooked through|undercooked|core temp|internal temp|run clear|(?<!\p{L})(?:zart)?rosa(?!\p{L})|(?<!\p{L})roh(?!\p{L})|durchgegart|durchgebraten|durch ist|kerntemperatur|(?<!\p{L})rosée?s?(?!\p{L})|(?<!\p{L})crue?s?(?!\p{L})|à cœur|a coeur|crud[ao]s?(?!\p{L})|rosad[ao]|(?<!\p{L})cotto al|al cuore|crudo|gaar|rauw|kerntemp|surow|różow/iu,
  /be careful|caution|warning|danger|hot oil|hot fat|splatter|(?<!\p{L})spits?(?!\p{L})|allerg|vorsicht(?!ig)|achtung|gefahr|spritz(?!beutel|tülle|gebäck)|heißes? (?:öl|fett)|(?:faites |)attention|prudence|éclabouss|(?<!con )cuidado(?!samente)|peligro|salpic|attenzione|pericolo|schizz|pas op|gevaar|spatten|uwaga|uważaj|niebezp|pryska|alerg/iu,
];

/** How hot the hob is, and whether the lid is on: said differently, it burns or boils over. */
const TO_MIDDLE = String.raw`(?: (?:bis|à|a|tot|do) (?:mitt|moy|med|midd|śred)\p{L}*)?`;
const SETTINGS: readonly (readonly [RegExp, boolean])[] = [
  [new RegExp(String.raw`(?:low|gentle) heat|(?<!\p{L})(?:on|over|to) (?:medium[- ])?low(?!\p{L})|(?:niedrig|schwach|gering|klein|sanft|mild)\p{L}*${TO_MIDDLE} (?:hitze|stufe|flamme)|(?:feu|température) (?:très )?doux|petit feu|(?:fuego|temperatura|calor) (?:muy )?(?:lento|baj[oa]|suave)|(?:fuoco|fiamma) (?:molto )?(?:lent[oa]|bass[oa]|dolce)|(?:laag|zacht|lage|zachte) (?:vuur|stand|pit)|(?:mał|niewielk|woln)\p{L}+ ogni`, 'iu'), true],
  [/medium(?:[- ](?:low|high))? heat|(?<!\p{L})(?:on|over|to) medium(?!\p{L})|mittler\p{L}* (?:hitze|stufe|flamme)|feu moyen|(?:fuego|temperatura|calor) medi[oa]|(?:fuoco|fiamma) medi[oa]|(?:middelhoog|matig|halfhoog|middelmatig) vuur|średni\p{L}+ ogni/iu, true],
  [/(?<!medium[- ])high heat|(?<!\p{L})(?:on|over|to) high(?!\p{L})|(?:stark|hoh|groß)\p{L}* (?:hitze|stufe|flamme)|feu (?:vif|fort)|(?:fuego|temperatura|calor) (?:vivo|fuerte|alt[oa])|(?:fuoco|fiamma) (?:viv[oa]|vivace|alt[oa])|(?:hoog|hoge) (?:vuur|stand|pit)|(?:duż|wysok|ostr|mocn)\p{L}+ ogni/iu, true],
  [/uncovered|without (?:a|the) lid|lid off|off (?:with )?the lid|(?:remove|lift) (?:the )?lid|(?:ohne|offen\p{L}*|geöffnet\p{L}*) (?:deckel|topf)|deckel (?:ab|öffnen|entfernen)|(?<!\p{L})offen (?:k|g|e)|à découvert|sans couvercle|(?:retir|enlev|ôt)\p{L}+ le couvercle|sin tapa|destapa|(?:quit|retir)\p{L}+ la tapa|senza coperchio|scopert|scoperchi|to(?:gli|glie)\p{L}* il coperchio|zonder deksel|deksel (?:van|af|eraf)|bez przykryc|zdejm\p{L}* pokryw|odkry[ćtj]/iu, false],
  [/(?<!un)cover(?:ed)?(?!\p{L})|lid on|(?:with|place|put) (?:a|the) lid|zugedeckt|abgedeckt|abdecken|geschlossen\p{L}* deckel|(?<!dé)couvr|à couvert|(?<!des)tapad[ao]|(?<!s)coperto|coprire|afgedekt|deksel op|pod przykryciem|przykry[ćtj]/iu, false],
];

/* ------------------------------------------------------------ the check */

/** "For the chicken, mix the spices": the chicken is not in it yet. */
const FOR_WHAT = /^(?:for|für|pour|para|per|voor|do|na)\s+(?:(?:the|die|den|das|la|le|les|el|los|las|il|lo|gli|i|de|het|l['’])\s*)?\p{L}+(?=[\s,:])/iu;

/** The oven is hot before anything goes in. Said once is enough. */
const HOT_OVEN =
  /pre-?heat|(?:hot|heat(?: up)?(?: the)?) oven|vorheiz|vorgeheiz|heiß\p{L}* (?:back)?ofen|(?:back)?ofen (?:auf .{0,30})?(?:auf)?heizen|préchauff|chauff\p{L}* le four|four (?:bien |très )?chaud|precal[ie]|cal[ie]\p{L}* el horno|horno (?:ya |bien )?caliente|pre-?ri?scald|scald\p{L}+ il forno|forno (?:già |ben )?caldo|voorverwarm|verwarm\p{L}* de oven|hete oven|(?:nagrz|rozgrz)\p{L}+ (?:\p{L}+ )?piekarnik|piekarnik\p{L}* (?:nagrz|rozgrz)/iu;

/** Back into it: it is hot already. */
const IN_AGAIN = /(?<!\p{L})(?:back|return|again|zurück|wieder|nochmals?|erneut|remet\p{L}*|nouveau|encore|volver|vuelv\p{L}*|devuelv\p{L}*|otra vez|rimett\p{L}*|di nuovo|ancora|terug|opnieuw|weer|ponownie|z powrotem|znowu)(?!\p{L})/iu;

/** "Reduce by a third" and "reduce to a third" are one small word apart. */
const FRACTION = String.raw`(?:[1-5]\/[2-6]|[⅓⅔¼¾])(?!\s?(?:inch|"|cm|cups?|tsp|tbsp|[te]l|l)(?!\p{L}))|(?:(?:an?|one|two|three|ein(?:e[mnr]?)?|zwei|drei|une?|deux|trois|uno|dos|tres|due|tre|een|twee|drie)\s+)?(?:thirds?|quarters?|drittel|viertel|tiers|quarts?|tercios?|cuart[oa]s?|terz[oi]|quart[oi]|derden?|kwart)(?!\p{L})`;
const A_FRACTION = new RegExp(String.raw`(?<![\p{L}\d/])(?:${FRACTION})`, 'iu');
const TO_WORDS: Record<Lang, string> = { en: 'to', de: 'auf', fr: 'à|aux?', es: 'a|al', it: 'ad?|al', nl: 'tot', pl: 'do' };
const toAFraction = (text: string, lang: Lang): boolean =>
  new RegExp(String.raw`(?<!\p{L})(?:${TO_WORDS[lang]})\s+(?:(?:about|around|etwa|rund|ca\.?|circa|environ|ongeveer)\s+)?(?:${FRACTION})`, 'iu').test(text);

/** "Half of it", "the rest": a part, without a number. */
const A_SHARE =
  /(?<!\p{L})(?:hal(?:f|ve)|rest|remaining|left ?over|third|quarter|hälfte|restlich|übrig|drittel|viertel|moitié|reste?|restant|tiers|quart|mitad|terci|cuart|metà|rimanent|rimast|terz|helft|overig|overgebleven|resterend|derde|kwart|połow|reszt|pozostał|jedn\p{L}+ trzeci)/iu;
/** Where one thing ends and the next begins, but not inside "1,5". */
const PIECES = /[;:()]|[.,](?!\d)|(?<!\p{L})(?:and|then|und|dann|et|puis|y|luego|e|poi|en|dan|i|oraz|potem)(?!\p{L})/iu;

/** What an amount measures is the first thing named behind it: in "2 tbsp flour over the chicken" the flour. */
function measuredBy(piece: string, names: readonly string[], lang: Lang): { from: number; name: number } | null {
  const from = (new RegExp(FIGURE, 'u').exec(piece) ?? A_SHARE.exec(piece))?.index;
  if (from == null) return null;
  const words = piece.slice(from).split(/\s+/).slice(0, 10);
  const upTo = (n: number) => namedIn(words.slice(0, n).join(' '), names, lang);
  for (let n = 1; n <= words.length; n += 1) {
    const [name] = upTo(n);
    if (name == null) continue;
    // "Chicken" is the chicken until "broth" comes behind it.
    const longer = upTo(n + 1);
    return { from, name: longer.length > 0 && !longer.includes(name) ? longer[0] : name };
  }
  return null;
}

/** Which ingredients go in here in part, and how often: "250 ml broth", "the rest of the broth". */
function partsIn(text: string, names: readonly string[], lang: Lang): Map<number, number> {
  const out = new Map<number, number>();
  const rest = blank(text, [...timesIn(text), ...heatIn(text)]);
  for (const piece of rest.split(PIECES)) {
    const i = measuredBy(piece, names, lang)?.name;
    if (i != null) out.set(i, (out.get(i) ?? 0) + 1);
  }
  return out;
}

const WATER = String.raw`(?:(?:salz|koch|leitungs|eis)?wasser|(?:kook|kraan|ijs)?water|eau|agua|acqua|wod[yaęą])(?!\p{L})`;
const POURED_BY = String.raw`(?:[mcd]?l|lit(?:er|re|ro|ri|ry|r)s?|litros|pints?|cups?|tbsps?|tsps?|(?:table|tea)spoons?|[et]l|(?:ess|tee)löffel|tassen?|tasses?|gläser|glas(?:zen)?|glasses|verres?|cuill\p{L}*(?: à (?:soupe|café))?|c\.? ?à ?[sc]\.?|cucharad\p{L}*|vasos?|tazas?|cucchiai\p{L}*|bicchier\p{L}|tazz\p{L}|(?:eet|thee)lepels?|kopjes?|glazen|łyż\p{L}+|szklan\p{L}+|part[es]*|teile?|delen|części)`;
const HOW_MUCH_WATER = new RegExp(String.raw`(${FIGURE})(?:${TO}${FIGURE})?\s?${POURED_BY}\.?(?!\p{L})\s+(?:d['’]|(?:\p{L}+['’]?\s+){0,3}?)${WATER}`, 'giu');

/** "2 litres of water". It is not on the shopping list, so the app shows it nowhere else. */
const waterIn = (text: string): { says: string; count: number }[] =>
  [...text.matchAll(HOW_MUCH_WATER)].map((m) => ({ says: m[0], count: valueOf(m[1]) }));

/**
 * The amounts that have to stay in the text, because the app cannot show them:
 * water, and what goes in at several places. The AI is told, step by step.
 */
export function amountsToKeep(was: string, names: readonly string[], before: readonly string[], after: readonly string[], lang: Lang): string[] {
  const out = waterIn(was).map((w) => w.says);
  const here = partsIn(was, names, lang);
  if (here.size === 0) return out;
  const elsewhere = [...before, ...after].map((s) => partsIn(s, names, lang));
  for (const piece of blank(was, [...timesIn(was), ...heatIn(was)]).split(PIECES)) {
    const of = new RegExp(FIGURE, 'u').test(piece) ? measuredBy(piece, names, lang) : null;
    if (!of || (here.get(of.name) ?? 0) + elsewhere.reduce((n, p) => n + (p.get(of.name) ?? 0), 0) < 2) continue;
    const says = piece.slice(of.from).trim().split(/\s+/).slice(0, 5).join(' ');
    if (!out.some((s) => says.startsWith(s))) out.push(says);
  }
  return out;
}

/** What is wrong with a shortened step, in words the next AI can act on. */
export function stepFaults(
  was: string,
  now: string,
  names: readonly string[],
  before: readonly string[],
  lang: Lang,
  after: readonly string[] = [],
): string[] {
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

  const counted = new Set(countsIn(was, { spelled: lang }).map((n) => n.toFixed(2)));
  for (const n of countsIn(now, { spelled: lang })) if (!counted.has(n.toFixed(2))) faults.push(`the number ${Number(n.toFixed(2))} is not in the original`);

  const doing = (text: string) => text.replace(FOR_WHAT, '');
  const [has, had, everHad] = [namedIn(now, names, lang), namedIn(doing(was), names, lang), namedIn(earlier, names, lang)];
  const goneIn = namedIn(before.map(doing).join('\n'), names, lang);
  for (const i of had) if (!goneIn.includes(i) && !has.includes(i)) faults.push(`${names[i]} is missing`);
  for (const i of has) if (!everHad.includes(i)) faults.push(`${names[i]} is not in the original`);
  const there = foodsIn(earlier, lang);
  for (const f of foodsIn(now, lang)) if (!there.has(f)) faults.push(`${wordsIn(now).find((w) => foodsIn(w.raw, lang).has(f))?.raw ?? FOODS[f][LANGS.indexOf(lang)][0].raw} is not in the original`);

  /*
   * The app shows all of an ingredient where it is first used. Where the page
   * pours in 250 ml now and a litre later, the step has to say so.
   */
  const parts = partsIn(was, names, lang);
  if (parts.size > 0) {
    const elsewhere = [...before, ...after].map((s) => partsIn(s, names, lang));
    const kept = partsIn(now, names, lang);
    const shares = now.split(PIECES).filter((p) => A_SHARE.test(p)).length;
    for (const [i, times] of parts) {
      const all = times + elsewhere.reduce((n, p) => n + (p.get(i) ?? 0), 0);
      if (all > 1 && Math.max(kept.get(i) ?? 0, shares) < times) faults.push(`${names[i]} goes in at several places: say how much of it here`);
    }
  }

  const water = waterIn(was);
  if (water.length > 0) {
    const said = new Set(countsIn(now, { spelled: lang }).map((n) => n.toFixed(2)));
    const named = new RegExp(String.raw`(?<!\p{L})${WATER}`, 'iu').test(now);
    for (const w of water) if (!named || !said.has(w.count.toFixed(2))) faults.push(`"${w.says}" is missing: the app shows water nowhere else`);
  }

  if (A_FRACTION.test(was) && A_FRACTION.test(now) && toAFraction(was, lang) !== toAFraction(now, lang)) {
    faults.push(`"${A_FRACTION.exec(now)?.[0]}": by how much and to how much are not the same`);
  }
  if (HOT_OVEN.test(was) && !HOT_OVEN.test(now) && !IN_AGAIN.test(was) && !before.some((s) => HOT_OVEN.test(s))) faults.push('that the oven is hot is missing');

  for (const [says, both] of SETTINGS) {
    if (says.test(now) && !says.test(was)) faults.push(`"${says.exec(now)?.[0]}" is not in the original`);
    if (both && says.test(was) && !says.test(now)) faults.push(`"${says.exec(was)?.[0]}" is missing`);
  }
  if (DONT.test(was) && !A_NO.test(now)) faults.push(`what NOT to do is missing: "${DONT.exec(was)?.[0]}"`);
  for (const s of SAFETY) if (s.test(was) && !s.test(now)) faults.push(`the warning "${s.exec(was)?.[0]}" is missing`);

  if (/https?:|www\.|[#@]\p{L}|<\w/u.test(now)) faults.push('it has a link or a tag in it');
  // The page may have been short already. Then there is nothing to shorten.
  if (now.length > 300) faults.push('it is too long');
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

/**
 * The step each ingredient goes in at: where it is first named.
 *
 * Listed twice, for the marinade and for the sauce, the second one goes in where
 * it is named the second time.
 */
function placesOf(named: readonly number[][], names: readonly string[]): number[][] {
  const places: number[][] = named.map(() => []);
  const before = new Map<string, number>();
  names.forEach((name, i) => {
    const key = name.toLowerCase().trim();
    const nth = before.get(key) ?? 0;
    before.set(key, nth + 1);
    const at = named.flatMap((list, step) => (list.includes(i) ? [step] : []));
    if (at.length) places[at[Math.min(nth, at.length - 1)]].push(i);
  });
  return places;
}

/** The steps as the app keeps them. */
export function readySteps(texts: readonly string[], names: readonly string[]): Step[] {
  const lang = languageOf(texts.join('\n'));
  const kept = texts
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, MAX_STEPS);
  const places = placesOf(kept.map((text) => namedIn(text, names, lang)), names);
  return kept.map((text, step) => {
    const timers = timesIn(text)
      .filter((t) => t.wait && t.from >= 20 && t.from <= TIMER_MAX)
      // "25 to 30 minutes" rings at 25: looking early costs nothing.
      .map((t) => ({ at: t.at, len: t.len, seconds: t.from }));
    return { text, uses: places[step], timers, ...(countsIn(text, { spelled: null }).length ? { amounts: true as const } : {}) };
  });
}
