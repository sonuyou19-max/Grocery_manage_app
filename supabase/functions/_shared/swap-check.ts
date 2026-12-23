/**
 * Is this ladder of three swaps fit to be saved for everybody?
 *
 * One answer is stored per food and language and shown to every household that
 * asks after it, and nothing looked at it first. "Butter" for butter, English
 * names in the German app and plain nonsense were all saved.
 *
 * Only what is certainly wrong is refused. Whether cottage cheese is a good
 * stand-in for gouda is the prompt's business.
 */
import { canonicalize } from './canonical.ts';
import { fold } from './fold.ts';

const MAX_WORDS = 5;

/** Common food words that belong to one of the seven languages and no other. */
const MARKERS: Record<string, string> = {
  en: 'with and of spread flakes beans mince minced lentils mushrooms chicken cheese milk oil yeast bread nuts dried turkey',
  de: 'mit und hahnchen huhn pute linsen kase ol pflanzlich pflanzliche pflanzlicher pflanzliches hefeflocken bohnen pilze milch getrocknete nusse',
  fr: 'avec et aux poulet dinde lentilles fromage huile levure lait haricots hache hachee sechee seches noix',
  it: 'lenticchie formaggio olio lievito fagioli funghi macinato macinata tacchino noci secca secchi',
  es: 'lentejas queso aceite levadura alubias judias leche setas picada pavo nueces secos',
  nl: 'met en kip kalkoen linzen kaas olie gist gistvlokken bonen melk gehakt plantaardige plantaardig noten gedroogd gedroogde',
  pl: 'z kurczak kurczaka indyk indyka soczewica ser olej drozdze platki drozdzowe fasola mleko grzyby roslinne roslinny roslinna mielone mieso orzechy',
};
const MARKER_SETS = new Map(Object.entries(MARKERS).map(([l, words]) => [l, new Set(words.split(' '))]));

/** What makes "beef" or "parmesan" in a name something else entirely. */
const PLANT = /plant|vegan|vege|vegg|soy|soja|pflanz|roslin|seitan|tofu|tempeh/;
const RED_MEAT =
  /\b(beef|veal|lamb|rindfleisch|rinder\w*|kalb\w*|lamm\w*|boeuf|veau|agneau|manzo|vitello|agnello|ternera|vacuno|cordero|rundvlees|rundergehakt|kalfsvlees|lamsvlees|wolowina|wolowe|cielecina|jagniecina)\b/;

/** For what was asked about, the more concentrated form of the same thing. */
const HEAVIER: Array<[RegExp, RegExp]> = [
  [/^butter$/, /ghee|clarified|butterschmalz|clarifie|chiarificato|clarificada|geklaarde|klarowane/],
  [/^milk$/, /\b(cream|condensed|sahne|kondensmilch|creme|panna|nata|room|smietana|smietanka)\b/],
  [/^chocolate$/, /dark choc|cocoa powder|zartbitter|kakaopulver|chocolat noir|cacao en p|cacao in p|fondente|chocolate negro|pure chocolade|cacaopoeder|gorzka|kakao w/],
  [/^cheese_/, /parmes|parmez|grana padano|pecorino/],
];

const wordsOf = (name: string) => fold(name).split(/[^a-z]+/).filter(Boolean);
/** "Apples" and "apple" are one thing, for telling a repeat. */
const same = (name: string) => canonicalize(fold(name)).replace(/(es|s)$/, '');

function isForeign(name: string, locale: string): boolean {
  const words = wordsOf(name);
  const own = MARKER_SETS.get(locale);
  if (words.some((w) => own?.has(w))) return false;
  return [...MARKER_SETS].some(([l, set]) => l !== locale && words.some((w) => set.has(w)));
}

/** What is wrong with it, worded for the model that has to do it again. */
export function swapProblems(
  asked: string,
  names: readonly string[],
  locale: string,
  key: string | null = null,
): string[] {
  const problems: string[] = [];
  for (const name of names) {
    if (!/^\p{L}(?:[\p{L}\p{M}'’ &(),-]|\d+(?:[.,]\d+)? ?%)*$/u.test(name) || name.split(' ').length > MAX_WORDS) {
      problems.push(`"${name}" is not a product name of one to three words.`);
    }
    if (same(name) === same(asked)) problems.push(`"${name}" is the item asked about.`);
    const folded = fold(name);
    if (PLANT.test(folded)) continue;
    if (RED_MEAT.test(folded)) problems.push(`"${name}" is not lighter: it is red meat.`);
    if (key && HEAVIER.some(([k, heavy]) => k.test(key) && heavy.test(folded))) {
      problems.push(`"${name}" is a more concentrated form, so it is heavier.`);
    }
  }
  if (new Set(names.map(same)).size < names.length) problems.push('Two of the three are the same.');
  // One borrowed word is ordinary ("Seitan Mince" in a German shop). Two of
  // three is an answer in the wrong language.
  if (names.filter((n) => isForeign(n, locale)).length >= 2) {
    problems.push('The names are in the wrong language.');
  }
  return problems;
}
