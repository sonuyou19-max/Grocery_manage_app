import type { ItemCategory } from '@korb/shared';

import { curatedWhole, curatedWord, fold, __ITEM_EMOJI } from '@/lib/item-emoji';
import { pictureAisle } from '@/lib/item-picture';

/**
 * Which aisle an item belongs to, in every language Korb ships.
 *
 * ---------------------------------------------------------------------------
 * The bug this exists to fix
 * ---------------------------------------------------------------------------
 *
 * Three tables answered three questions about the same word, and only two of
 * them had ever been translated:
 *
 *   ITEM_EMOJI  646 terms, 7 languages   creme -> 🥛
 *   ITEM_UNIT   189 terms, 7 languages   creme -> ml
 *   KEYWORDS     55 terms, English only  creme -> (nothing)
 *
 * So a French shopper typing "crème" got the right emoji, the right unit, and
 * "Autre". 619 terms the device could already recognise had no aisle without
 * asking the AI — every `milch`, `lait`, `leche`, `mleko`, `fromage`, `kaas`.
 * Each one cost a network round trip and a fraction of a cent to learn
 * something already sitting in the bundle, and showed the wrong aisle for the
 * seconds that took. Offline, it never resolved at all.
 *
 * ---------------------------------------------------------------------------
 * Derived, not duplicated
 * ---------------------------------------------------------------------------
 *
 * The obvious fix — write out 646 more entries — would create a third list to
 * keep in step with the other two, and the drift above is exactly what happens
 * to lists that must be edited in parallel.
 *
 * Instead this maps the 86 distinct EMOJI to aisles, and every term inherits
 * from its emoji. The emoji already IS the concept: everything the curated
 * table marks 🧀 is cheese in some language, and cheese is dairy wherever you
 * shop. Adding "kaas" to the emoji table now yields an emoji, a unit and a
 * category from one edit.
 *
 * 86 lines instead of 646, and a check that fails the build if a new emoji
 * appears without an aisle.
 */

/**
 * Aisle per curated emoji.
 *
 * Ordered as the emoji table is: dairy, produce, meat, bakery, pantry, drinks,
 * frozen, household, personal care.
 */
const EMOJI_CATEGORY: Record<string, ItemCategory> = {
  // Dairy & eggs
  '🥛': 'dairy_eggs', // milk, cream, and their translations
  '🧀': 'dairy_eggs',
  '🧈': 'dairy_eggs',
  '🥚': 'dairy_eggs',
  '🥣': 'dairy_eggs', // yogurt — breakfast cereal borrows it, see TERM_CATEGORY

  // Fruit & veg
  '🍎': 'fruit_veg',
  '🍌': 'fruit_veg',
  '🍊': 'fruit_veg',
  '🍋': 'fruit_veg', // lemon — but "lemonade" is a drink
  '🍓': 'fruit_veg', // strawberry — but jam is pantry
  '🍇': 'fruit_veg',
  '🍉': 'fruit_veg',
  '🍑': 'fruit_veg',
  '🍐': 'fruit_veg',
  '🍒': 'fruit_veg',
  '🍍': 'fruit_veg',
  '🥝': 'fruit_veg',
  '🥭': 'fruit_veg',
  '🥑': 'fruit_veg',
  '🫐': 'fruit_veg',
  '🥥': 'fruit_veg',
  '🍅': 'fruit_veg', // tomato — but ketchup is pantry
  '🥔': 'fruit_veg',
  '🧅': 'fruit_veg',
  '🧄': 'fruit_veg',
  '🥕': 'fruit_veg',
  '🥬': 'fruit_veg',
  '🎃': 'fruit_veg',
  '🥦': 'fruit_veg',
  '🥒': 'fruit_veg',
  '🫑': 'fruit_veg',
  '🌶️': 'fruit_veg',
  '🌽': 'fruit_veg',
  '🍄': 'fruit_veg',
  '🍆': 'fruit_veg',
  '🌿': 'fruit_veg', // fresh herbs live with the produce

  // Meat & fish
  '🍗': 'meat_fish',
  '🥩': 'meat_fish',
  '🥓': 'meat_fish',
  '🍖': 'meat_fish',
  '🌭': 'meat_fish',
  '🐟': 'meat_fish',
  '🦐': 'meat_fish',

  // Bakery
  '🍞': 'bakery',
  '🥖': 'bakery',
  '🥐': 'bakery',
  '🥯': 'bakery',
  '🍰': 'bakery',
  '🍪': 'bakery',
  '🥞': 'bakery',

  // Pantry
  '🍝': 'pantry',
  '🍜': 'pantry',
  '🍚': 'pantry',
  '🌾': 'pantry',
  '🍬': 'pantry',
  '🧂': 'pantry',
  '☕': 'pantry',
  '🍵': 'pantry',
  '🍯': 'pantry',
  '🥜': 'pantry',
  '🌰': 'pantry',
  '🍫': 'pantry',
  '🫘': 'pantry',
  '🥫': 'pantry', // tinned soup, sauces, condiments
  '🫒': 'pantry', // olives and cooking oil share this one; both are pantry

  // Drinks
  '💧': 'drinks',
  '🧃': 'drinks',
  '🍷': 'drinks',
  '🍺': 'drinks',
  '🥤': 'drinks',

  // Frozen
  '🍕': 'frozen',
  '🍨': 'frozen',
  '🧊': 'frozen',
  '🍟': 'frozen',

  // Household
  '🧻': 'household',
  '🧼': 'household', // detergent — but hand soap is personal care
  '🧽': 'household',
  '🗑️': 'household',
  '🕯️': 'household',
  '🔋': 'household',
  '💐': 'household',
  '🐱': 'household',
  '🐶': 'household',
  '🎨': 'household', // paint, crayons — the aisle a school-supplies run lands in

  // Personal care
  '🧴': 'personal_care', // shampoo, deodorant — but vinegar shares the bottle
  '🪥': 'personal_care',
  '🪒': 'personal_care',
  '💊': 'personal_care',
};

/**
 * The handful of terms whose emoji points at the wrong aisle.
 *
 * Six groups, all of them cases where the curated table reasonably reuses one
 * glyph for two different things. Listed per term rather than resolved by
 * splitting the emoji table, because the emoji really is right in each case —
 * jam does look like a strawberry, and there is no better glyph for it.
 */
const TERM_CATEGORY: Record<string, ItemCategory> = {
  // Tinned, and nowhere near the fresh milk.
  'coconut milk': 'pantry',
  kokosmilch: 'pantry',
  'lait de coco': 'pantry',
  'latte di cocco': 'pantry',
  'leche de coco': 'pantry',
  kokosmelk: 'pantry',
  'mleko kokosowe': 'pantry',

  'rose water': 'pantry',
  'kewra water': 'pantry',
  rosenwasser: 'pantry',
  'eau de rose': 'pantry',

  // A pepper once; a jar on the spice rack now.
  cayenne: 'pantry',
  'cayenne pepper': 'pantry',
  'red pepper flakes': 'pantry',
  'pepper flakes': 'pantry',
  'crushed red pepper': 'pantry',
  'smoked paprika': 'pantry',
  'sweet paprika': 'pantry',
  'hot paprika': 'pantry',
  'ground paprika': 'pantry',

  // Sold frozen, whatever is in them.
  'fish finger': 'frozen',
  'fish stick': 'frozen',
  fischstabchen: 'frozen',
  'batonnets de poisson': 'frozen',
  vissticks: 'frozen',
  'bastoncini di pesce': 'frozen',
  'palitos de pescado': 'frozen',
  'paluszki rybne': 'frozen',

  // A potato once.
  crisps: 'pantry',
  doritos: 'pantry',
  kurkure: 'pantry',
  'tortilla chips': 'pantry',
  tortillachips: 'pantry',
  'potato chips': 'pantry',
  kartoffelchips: 'pantry',

  // 🥣 is yogurt's glyph; breakfast cereal borrows it.
  cereal: 'pantry',
  cornflakes: 'pantry',
  muesli: 'pantry',
  granola: 'pantry',
  platki: 'pantry',

  // 🍓 is strawberry; jam borrows it in six languages.
  jam: 'pantry',
  marmelade: 'pantry',
  confiture: 'pantry',
  mermelada: 'pantry',
  marmellata: 'pantry',
  dzem: 'pantry',

  // 🍅 is tomato; ketchup is not produce.
  ketchup: 'pantry',

  // 🍋 is lemon; lemonade is a drink.
  lemonade: 'drinks',

  // 🧴 is the lotion bottle, shared with vinegar.
  vinegar: 'pantry',
  essig: 'pantry',
  vinaigre: 'pantry',
  azijn: 'pantry',
  vinagre: 'pantry',
  aceto: 'pantry',
  ocet: 'pantry',

  // 🧼 is the detergent bar; hand soap is personal care, as it was before.
  soap: 'personal_care',
  seife: 'personal_care',
  savon: 'personal_care',
  zeep: 'personal_care',
  jabon: 'personal_care',
  sapone: 'personal_care',
  mydlo: 'personal_care',
};

/**
 * Every curated term with its aisle. Built once at module load.
 *
 * Terms whose emoji has no entry above are simply absent, which reads as "we
 * don't know" and falls through to the AI exactly as before — a missing aisle
 * degrades, it never guesses wrong. The check makes that state fail the build
 * anyway.
 */
const ITEM_CATEGORY: Record<string, ItemCategory> = (() => {
  const out: Record<string, ItemCategory> = {};
  for (const [term, emoji] of Object.entries(__ITEM_EMOJI)) {
    const category = TERM_CATEGORY[term] ?? EMOJI_CATEGORY[emoji];
    if (category) out[term] = category;
  }
  return out;
})();

/*
 * Words that mean "this is not the food that word usually names".
 *
 * The word-by-word scan below is what makes this table work at all — "organic
 * beef mince" finds beef — and it is also how "water colour" became a drink.
 * The scan has no idea that `colour` changes what `water` refers to.
 *
 * This is the fourth item of the same shape after butter beans (a legume read as
 * dairy), beef stock cubes (a flavouring read as a joint) and cocoa powder. What
 * they share is a qualifier that outranks the noun, so it is checked BEFORE the
 * scan and wins outright.
 *
 * Deliberately narrow: only words whose presence makes a food reading wrong in
 * every context I can think of. "Paint" is never a drink; "cleaner" is never a
 * food. A word that is merely usually non-food does not belong here — this rule
 * is strong enough to be worth being sure about.
 */
const NON_FOOD_QUALIFIERS = new Set<string>([
  // en
  'colour', 'color', 'paint', 'paints', 'crayon', 'crayons', 'brush',
  'cleaner', 'detergent', 'bleach', 'varnish', 'glue',
  /*
   * de / nl. The compounds are spelled out because German and Dutch write them
   * as ONE word — "Wasserfarben" contains no separate `farben` for a word scan
   * to find, so the qualifier never fires unless the compound is itself a key.
   * Same reason rindfleisch and kakaopulver are listed elsewhere in the app.
   */
  'farbe', 'farben', 'malfarbe', 'malfarben', 'wasserfarbe', 'wasserfarben',
  'pinsel', 'reiniger', 'waschmittel', 'putzmittel', 'spulmittel',
  'verf', 'waterverf', 'kwast', 'schoonmaak', 'wasmiddel', 'afwasmiddel',
  // fr
  'peinture', 'peintures', 'pinceau', 'nettoyant', 'lessive',
  // es / it
  'pintura', 'pinturas', 'pincel', 'limpiador', 'detergente',
  'pittura', 'pennello', 'detersivo',
  // pl
  'farba', 'farby', 'pedzel', 'plyn', 'proszek',
]);

/** Frozen peas are not in the vegetable aisle. */
const FROZEN = new Set<string>([
  'frozen', 'tiefkuhl', 'tk', 'gefroren', 'gefrorene', 'surgele', 'surgeles', 'surgelee', 'surgelees',
  'surgelato', 'surgelati', 'surgelata', 'surgelate', 'congelado', 'congelados', 'congelada',
  'congeladas', 'diepvries', 'bevroren', 'mrozony', 'mrozone', 'mrozona', 'mrozonego', 'mrozonej',
  'mrozonych', 'tiefgekuhlt', 'tiefgekuhlte', 'tiefgekuhlter', 'tiefgekuhltes', 'gefrorener', 'gefrorenes',
]);

/**
 * German and Dutch write the thing last and in one word: Kalbsschnitzel,
 * Vanillezucker, runderbouillon, abrikozenjam. No list holds them all and no
 * word scan finds the end of a word, so this looks at the ends.
 *
 * Folded, like everything here. At least three letters have to stand before the
 * ending, and the ones that belong to somebody's hair, dog or dishwasher do not.
 */
const NOT_TO_EAT =
  /^(?:hund|katz|honden|katten|vogel|baby|haar|korper|lichaam|fuss|gesicht|mund|mond|zahn|tand|tooth|wasch|spul|putz|topf|reinig|scheuer|motor|lampen|auto|bade|dusch|sonnen|zonne|gras|blumen|husten|kontakt|contact|toilet)|maschinen/;
/** Peanut butter and coconut milk are on the shelf, a wild boar is not wine. */
const ENDS_IN: readonly [ItemCategory, RegExp, RegExp?][] = [
  ['fruit_veg', /...(?:(?:stangen|busch|prinzess|brech|sperzie|snij|tuin)(?:bohnen|bonen)|kohl|kool|(?:feld|kopf|eisberg|eichblatt|pfluck|endivien)salat|(?:veld|krop|ijsberg|eikenblad)sla|beeren|bessen|zwiebeln?|tomaten?|kartoffeln?|aardappel(?:en|s)|pilze?|champignons|paprika|schoten?|mohren|gurken?|apfel|appels?|birnen|kurbis(?:se)?|pompoen|spinat|spinazie|sprossen)$/],
  ['dairy_eggs', /...(?:kase|kaas|joghurt|yoghurt|quark|kwark|milch|melk|sahne|rahm|room|butter|boter)$/, /(?:nuss|kakao|cacao|pinda|kokos|noten|leber)[a-z]{4,7}$/],
  ['meat_fish', /...(?:fleisch|vlees|wurst|wurstchen|worst|worstjes|schinken|speck|spek|spekjes|filets?|schnitzel|koteletts?|karbonades?|braten|rouladen?|steaks?|hack|gehakt|gehacktes|keulen?|schenkel|rippchen|lachs|zalm|forellen?|garnelen|garnalen)$/, /(?:frucht|vrucht|kokos)(?:fleisch|vlees)$/],
  ['bakery', /...(?:brot|brotchen|brood|broodjes?|semmeln?|kuchen|teig|deeg)$/],
  ['drinks', /...(?:wein|wijn|bier|saft|sap|limonade|likor|likeur|schnaps|(?:mineral|tafel|quell|mineraal|bron)wass?ser|mineraalwater|bronwater)$/, /schwein$/],
  ['pantry', /...(?:mehl|meel|bloem|zucker|suiker|salz|zout|essig|azijn|olie|(?:kern|nuss|samen|raps|lein|distel|keim|brat|speise|pflanzen|kokos|truffel|chili)ol|nudeln|noedels|pasta|(?:lang|rund|basmati|jasmin|natur|voll)korn?reis|rijst|linsen|linzen|bohnen|bonen|erbsen|erwten|bruhe|bouillon|fond|sauce|sosse|saus|senf|mosterd|pulver|poeder|gewurz|kruiden|paste|samen|zaad|zaden|pitten|kerne|nusse|noten|mandeln|flocken|vlokken|griess|sirup|siroop|honig|honing|marmelade|konfiture|jam|schokolade|chocolade|aufstrich|extrakt|extract|aroma|starke|zetmeel|kekse|koekjes|blokjes|wurfel)$/],
];
function byEnding(words: string[]): ItemCategory | null {
  for (const w of [...words].reverse()) {
    if (w.length < 6 || NOT_TO_EAT.test(w)) continue;
    const hit = ENDS_IN.find(([, end, not]) => end.test(w) && !not?.test(w));
    if (hit) return hit[0];
  }
  return null;
}

/** What a freezer cabinet also has. */
const EDIBLE = new Set<ItemCategory>(['fruit_veg', 'meat_fish', 'dairy_eggs', 'bakery', 'pantry']);

/** Fish and meat are only on the shelf in these. Dried beef is still at the counter. */
const IN_TINS = new Set<string>(['canned', 'tinned', 'tin', 'can', 'dose', 'conserve', 'conserva', 'scatola', 'lata', 'blik', 'puszce', 'puszki']);

/** Dried, ground or tinned, it has left the fresh counter: chilli powder, canned corn. */
const KEEPS = new Set<string>([
  'dried', 'powder', 'paste', 'flakes', 'canned', 'tinned', 'pickled', 'ground',
  'getrocknet', 'getrocknete', 'pulver', 'dose', 'seche', 'seches', 'sechees', 'poudre', 'conserve',
  'seco', 'secos', 'seca', 'secas', 'polvo', 'conserva', 'secco', 'secchi', 'secche', 'polvere',
  'scatola', 'gedroogd', 'gedroogde', 'poeder', 'blik', 'suszone', 'suszony', 'suszona', 'puszce',
]);

/**
 * The aisle for a name, from the curated tables alone. Null when unknown.
 *
 * ---------------------------------------------------------------------------
 * One scan, two questions
 * ---------------------------------------------------------------------------
 *
 * This used to run its own copy of emojiFor's resolution — whole name first,
 * then word by word — over ITEM_CATEGORY. Two scans over the same words in the
 * same order, which is fine until one of them learns something the other has
 * not. It did: the nut rule taught the emoji scan that "almond milk" is a milk,
 * and this one went on stopping at `almond`, so the row showed 🥛 and filed
 * itself under Pantry.
 *
 * So the MATCH comes from lib/item-emoji now, and only the ANSWER is computed
 * here. Both files see the same term, and any future precedence rule lands in
 * one place instead of needing to be remembered in two.
 *
 * The term, not the emoji, is what comes back — because the emoji is not always
 * enough to answer with. 🍓 is strawberry and jam; 🧴 is shampoo and vinegar.
 * ITEM_CATEGORY is keyed by term precisely so TERM_CATEGORY can overrule the
 * glyph, and that only works if the caller knows which word matched.
 */
export function categoryFromTables(name: string): ItemCategory | null {
  const folded = fold(name);
  if (!folded) return null;

  const whole = curatedWhole(folded);
  if (whole) {
    const known = ITEM_CATEGORY[whole.term];
    if (known) return known;
  }

  // Then the names with a photograph, which are whole names too, and far more of
  // them: "baking soda" is known here, and the word scan below reads "soda".
  const words = folded.split(/[\s,./-]+/);
  const pictured = pictureAisle(name);
  if (pictured && EDIBLE.has(pictured) && words.some((w) => FROZEN.has(w))) return 'frozen';
  if (pictured === 'fruit_veg' && words.some((w) => KEEPS.has(w))) return 'pantry';
  if (pictured === 'meat_fish' && words.some((w) => IN_TINS.has(w))) return 'pantry';
  if (pictured) return pictured;

  // Before the word scan, never after. See NON_FOOD_QUALIFIERS.
  if (words.some((w) => NON_FOOD_QUALIFIERS.has(w))) return 'household';
  if (words.some((w) => FROZEN.has(w))) return 'frozen';

  const word = curatedWord(folded);
  // A term whose emoji has no aisle reads as "we don't know" and falls through
  // to the AI, exactly as it did when this scanned ITEM_CATEGORY directly.
  // check-item-category fails the build on an emoji without one, so the state
  // is a guard failure rather than a silent miscategorisation.
  const category = (word && ITEM_CATEGORY[word.term]) || byEnding(words);
  const fresh = category === 'fruit_veg' || (category === 'meat_fish' && !words.includes('ground'));
  return fresh && words.some((w) => KEEPS.has(w)) ? 'pantry' : category;
}

/** Test seams: the check script asserts coverage against these. */
export const __EMOJI_CATEGORY = EMOJI_CATEGORY;
export const __TERM_CATEGORY = TERM_CATEGORY;
export const __ITEM_CATEGORY = ITEM_CATEGORY;
