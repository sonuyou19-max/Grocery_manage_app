// Health and nutrition claims, in the seven languages of the app. Dependency-free,
// so the check scripts run the real thing.

/**
 * Words that turn a sentence about food into a regulated claim.
 *
 * "High in iron" is a nutrition claim under EU Regulation 1924/2006: only
 * claims on the authorised list may be made at all, and each has a legal
 * threshold behind it. A shared table that publishes one to every customer is
 * making that claim on behalf of all of them, about an item somebody typed.
 *
 * Storage advice is not a health claim and is not regulated — it is the same
 * category of statement as the printing on the bag. So the rule is not "no
 * claims about food", it is: say how to keep it, and nothing about what it does
 * to you.
 *
 * Matched at the start of a word against the folded tip, in all seven
 * languages: a tip is written in the language of the item somebody typed.
 * Deliberately broad: a tip refused for containing "healthy" costs a sentence,
 * and one published for lacking the exact phrase costs a compliance problem
 * nobody will notice.
 */
const startsWord = (words: string[]) => new RegExp(`\\b(${words.join('|')})`);

/** What is in it. */
export const CONTENTS_CLAIM = startsWord([
  'vitamin', 'witamin', 'mineral', 'minerau', 'protein', 'eiweiss', 'eiwit', 'bialk', 'calcium', 'kalzium', 'calcio',
  'iron\\b', 'eisen', 'ijzer', 'riche en\\b', 'ricc[oahi]+ di\\b', 'ric[oa]s? en\\b', 'rijk aan\\b', 'reich an\\b',
  'bogat', 'rich in\\b', 'high in\\b', 'low in\\b', 'source of\\b', 'omega', 'antiox', 'folate', 'folic', 'folsaure',
  'fibre\\b', 'fiber', 'ballaststoff', 'fibra\\b', 'vezels', 'blonnik', 'calori', 'kalori', 'kcal', 'nutri', 'nahrstoff',
  'voedingsstof', 'sugar[- ]?free', 'fat[- ]?free', 'zuckerfrei', 'fettarm',
]);

/** What it does to you. */
export const EFFECT_CLAIM = startsWord([
  'health', 'gesund', 'gezond', 'zdrow', 'sante\\b', 'salute', 'salud', 'immun', 'inmun', 'abwehr', 'weerstand', 'odporno',
  'digest', 'verdau', 'spijsvert', 'trawien', 'cholest', 'diabet', 'cancer', 'krebs', 'kanker', 'heart\\b', 'herz', 'coeur',
  'cuore', 'corazon', 'detox', 'superfood', 'metabol', 'stoffwechsel', 'weight', 'slimming', 'abnehm', 'cure[sd]?\\b',
  'heal(s|ing)\\b', 'remed', 'medicin', 'blood', 'blut', 'bloeddruk', 'sleep', 'schlaf', 'energy', 'energie', 'energia',
  'fatigue', 'boost', 'benefi',
]);
