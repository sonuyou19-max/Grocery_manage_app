import type { ItemCategory } from '@korb/shared';

import { canonicalize, fold } from '@/lib/item-emoji';
import { NAMED_AISLE, PICTURE_AISLE } from '@/lib/picture-aisle';
import { PICTURE_WORDS } from '@/lib/picture-words';
import { saysFresh } from '@/lib/says-fresh';

/**
 * Item name → product picture, or nothing.
 *
 * ---------------------------------------------------------------------------
 * Why this is not emojiFor with better drawings
 * ---------------------------------------------------------------------------
 *
 * `emojiFor` always answers. It scans a name word by word and takes the first
 * thing it knows, because an approximate emoji reads as a hint: 🌽 beside "Corn
 * flour" is a bit off and nobody minds much. A photograph does not get that
 * allowance. A cob of corn beside "Corn flour" is simply the wrong product, and
 * somebody in a shop will believe it.
 *
 * So the rule here is the opposite one: a picture is shown only when the WHOLE
 * name is accounted for, and otherwise the answer is null and the caller draws
 * the emoji it always drew. The only words that may be set aside are ones that
 * cannot change which product it is — a size, a pack, "organic", a shop's own
 * brand. "Corn flour" is known as itself (cornstarch); "Corn relish" is not
 * known and gets no picture, rather than half of one.
 *
 * emojiFor and its table are untouched on purpose. They are evidence as well as
 * decoration: the aisle, the receipt matcher and the storage tips all read them.
 *
 * Pure, like item-emoji: no React, no storage, no network. The images themselves
 * live in lib/picture-files, so scripts/check-item-picture can run this alone.
 */

let index: Map<string, string> | null = null;

/** Built on first use: ten thousand short words, once per launch. */
function words(): Map<string, string> {
  if (index) return index;
  index = new Map();
  for (const [slug, list] of Object.entries(PICTURE_WORDS)) {
    for (const word of list.split(',')) index.set(word, slug);
  }
  return index;
}

/**
 * Words that mean one thing in one aisle and something else everywhere else.
 *
 * "Pan" is bread in Spanish and a frying pan in English; "rose" is a wine or a
 * flower; "mint" is a herb and "mints" are sweets. In the aisle named here the
 * reading is safe. Anywhere else there is no picture.
 */
const ONLY_IN: Record<string, readonly ItemCategory[]> = {
  pan: ['bakery'], rose: ['drinks'], roses: ['drinks'], room: ['dairy_eggs'],
  look: ['fruit_veg', 'other'], more: ['fruit_veg'], mures: ['fruit_veg'], the: ['drinks'],
  mint: ['fruit_veg', 'other'], mints: [], menta: ['fruit_veg'], sap: ['drinks'], jus: ['drinks'],
  creme: ['dairy_eggs'], cream: ['dairy_eggs', 'other'], nata: ['dairy_eggs'], ice: ['frozen', 'drinks'],
  pads: ['personal_care'], always: ['personal_care'], ob: ['personal_care'],
  binden: ['personal_care'], couches: ['personal_care', 'household'],
  piles: ['household'], pile: ['household'], ampoule: ['household'], ampoules: ['household'],
  tempo: ['personal_care', 'household'], felix: ['household', 'other'], pedigree: ['household', 'other'],
  foil: ['household'], date: ['fruit_veg', 'pantry'], dado: ['pantry'], hack: ['meat_fish'],
  rolls: ['bakery'], wraps: ['bakery', 'pantry'], wrap: ['bakery'], plaster: ['personal_care'],
  medium: [], port: ['drinks'], sole: ['meat_fish'], sol: ['pantry'], sale: ['pantry'],
  curry: ['pantry'], stock: ['pantry'], vela: ['household'], squash: ['fruit_veg'],
  spray: [], wings: ['meat_fish'], drumstick: ['meat_fish'], drumsticks: ['meat_fish'],
  ribs: ['meat_fish'], cleaner: ['household'], softener: ['household'], lager: ['drinks'],
  fuji: ['fruit_veg'], chips: ['frozen'], pickle: ['pantry', 'fruit_veg'], conditioner: ['personal_care'],
};

/** The same word, a different product, because of the aisle it is filed under. */
const BY_AISLE: Partial<Record<ItemCategory, Record<string, string>>> = {
  fruit_veg: {
    'black-pepper': 'bell-pepper', paprika: 'bell-pepper', coriander: 'cilantro',
    'canned-corn': 'corn',
  },
  pantry: {
    tuna: 'tuna-in-oil', corn: 'canned-corn', tomato: 'canned-tomatoes', salmon: 'canned-salmon',
    'ginger-root': 'ground-ginger',
    // Herbs on the pantry shelf are the ones in a jar.
    basil: 'dried-basil', dill: 'dried-dill', 'fresh-mint': 'dried-mint', parsley: 'dried-parsley',
    rosemary: 'dried-rosemary', thyme: 'dried-thyme', oregano: 'dried-leaves', marjoram: 'dried-leaves',
    sage: 'dried-leaves', tarragon: 'dried-leaves',
  },
  frozen: {
    spinach: 'frozen-spinach', pea: 'frozen-peas', corn: 'frozen-corn', broccoli: 'frozen-broccoli',
    strawberry: 'frozen-strawberries', raspberry: 'frozen-raspberries',
    blueberry: 'frozen-blueberries', shrimp: 'frozen-shrimp', potato: 'frozen-fries',
  },
};

/** Things bought to clean with that happen to be food. */
const CLEANS_TOO = new Set(['salt', 'white-wine-vinegar', 'baking-soda', 'lemon', 'ice', 'apple-cider-vinegar']);

const NON_FOOD = new Set(
  ('air-freshener all-purpose-cleaner aluminum-foil antiseptic-cream baby-shampoo baby-wipes balloons ' +
    'bandages bar-soap batteries body-lotion body-wash candles cat-food cat-litter cat-treats ' +
    'clear-tape clothespins coffee-filters conditioner cotton-pads cotton-swabs dental-floss dental-sticks ' +
    'deodorant diaper-cream diapers dish-soap dishwasher-rinse-aid dishwasher-salt dishwasher-tablets ' +
    'disinfectant-spray dog-food dog-treats dustpan eye-drops fabric-softener face-cream face-toner ' +
    'face-wash feminine-pads fever-reducer floor-cleaner freezer-bags glass-cleaner glue-stick hair-dye ' +
    'hair-gel hair-ties hand-cream hand-sanitizer hand-soap laundry-detergent light-bulbs lip-balm ' +
    'makeup-remover microfiber-cloths mouthwash oven-cleaner oxygen-bleach pacifiers packing-tape ' +
    'pain-reliever panty-liners paper-towels parchment-paper pet-waste-bags plastic-cutlery plastic-wrap ' +
    'razors recycling-bags rubber-gloves scrub-brushes shampoo shaving-cream sponges stain-remover ' +
    'sunscreen tampons tissues toilet-bowl-cleaner toilet-paper toothbrushes toothpaste toothpicks ' +
    'trash-bags vitamin-c wrapping-paper').split(' '),
);

/**
 * Words that never change WHICH product it is, only how it is sold.
 *
 * Deliberately short, and deliberately without "frozen", "dried", "smoked",
 * "tinned", "sugar-free" and the colours. Every one of those is a different
 * thing on the shelf, and where there is a picture of that thing it is in the
 * word list under its full name.
 */
const SET_ASIDE = new Set(
  ('fresh frisch frische frischer frisches frais fraiche fraiches verse vers fresco fresca freschi fresche frescos frescas frischen frischem swiezy swieze swieza swiezego swiezej swiezych ' +
    'large small big medium grosse klein kleine grote kleine grand petit grande piccolo duzy maly ' +
    'pack packs packet bag bags bottle bottles jar jars box carton bunch bund loose lose piece pieces ' +
    'packung pack. flasche flaschen beutel glas becher stuck kiste paquet bouteille sachet boite zak pak ' +
    'fles potje doos paquete botella bolsa bote confezione bottiglia sacchetto busta paczka butelka torebka ' +
    'ripe reif reife seedless kernlos washed whole gewaschen deutsche deutsch german italian spanish greek ' +
    'regional regionale fairtrade vegan vegane veggie natur nature naturel natural naturale classic ' +
    'klassik original gut gunstig gunstige edeka rewe lidl aldi penny netto kaufland tesco sainsburys asda ' +
    'morrisons waitrose carrefour auchan leclerc jumbo albert heijn delhaize colruyt mercadona dia eroski ' +
    'coop esselunga conad biedronka milbona milsani ja kg g gr mg l ml cl dl lt ltr litre litres liter liters ' +
    'st stk pcs pc x ' +
    // What a recipe wants done to it before it goes in. Not "minced": that is meat.
    'chopped sliced diced melted softened peeled shredded boneless skinless cooked cold warm ' +
    'weiche weicher weiches kalte kalter kaltes lauwarme warme geschmolzene zerlassene gehackte gewurfelte ' +
    'koude zachte lauwe warm gesmolten gesneden fijngesneden fondu fondue ramolli froid froide ' +
    'fuso morbido freddo fredda tritato tritata derretida derretido troceado troceada ' +
    'raw roh rohe roher rohes rohen cru crue crus crues crudo cruda crudi crude crudos crudas rauw rauwe ' +
    'surowy surowa surowe surowej surowych slit soaked halved quartered ' +
    'miekkie miekkiego zimne zimnego stopione stopionego roztopione roztopionego posiekana posiekanej posiekane').split(/\s+/),
);

/** The endings a shopper adds and removes without noticing, in seven languages. */
const ENDINGS = ['en', 'es', 's', 'n', 'e', 'i', 'y', 'a'];

function known(term: string): string | undefined {
  const table = words();
  const exact = table.get(term);
  if (exact) return exact;
  if (term.endsWith('ies')) {
    const y = table.get(`${term.slice(0, -3)}y`);
    if (y) return y;
  }
  // A short word with a letter changed is a different short word.
  for (const end of ENDINGS) {
    if (term.endsWith(end) && term.length - end.length >= 4) {
      const hit = table.get(term.slice(0, -end.length));
      if (hit) return hit;
    }
  }
  if (term.length >= 5) {
    for (const end of ENDINGS) {
      const hit = table.get(term + end);
      if (hit) return hit;
    }
  }
  return undefined;
}

/** Brackets, amounts and punctuation: "Eggs (10 pcs)", "Milch 3,5% 1L". */
const tidy = (folded: string): string =>
  folded
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\d+([.,]\d+)?\s*(%|x|kg|g|gr|mg|l|ml|cl|dl|st|stk|pcs|er)?(?![a-z])/g, ' ')
    .replace(/[-_/&+!?*:;"”“’'`´.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The ways to ask for a name, the most exact first: as written, tidied, without
 * organic/salted/mature, without the pack and the shop. So "Whole milk" is asked
 * for before "milk" is.
 */
function asked(name: string): string[] {
  const folded = fold(name);
  if (!folded) return [];

  const plain = tidy(folded);
  const bare = plain
    .split(' ')
    .filter((w) => !SET_ASIDE.has(w))
    .join(' ');
  return [...new Set([folded, plain, canonicalize(plain), bare, canonicalize(bare)])].filter(Boolean);
}

/** The picture whose name accounts for the whole of this one, and as what. */
function wholeName(name: string): { term: string; slug: string } | null {
  for (const term of asked(name)) {
    const slug = known(term) ?? (term.includes(' ') ? words().get(term.replace(/ /g, '')) : undefined);
    if (slug) return { term, slug };
  }
  return null;
}

/** The slug of the picture for this item, or null for "draw the emoji". */
export function pictureFor(name: string, category: ItemCategory = 'other'): string | null {
  const hit = wholeName(name);
  if (!hit) return null;
  const { term, slug } = hit;
  const aisles = ONLY_IN[term];
  if (aisles && !aisles.includes(category)) return null;
  const food = !NON_FOOD.has(slug);
  if (food && (category === 'household' || category === 'personal_care') && !CLEANS_TOO.has(slug)) {
    return null;
  }
  // "Pepper" alone is either one. "Crushed pepper" is the spice, even on a list
  // that filed it with the vegetables.
  if (slug === 'black-pepper' && term !== 'pepper') return slug;
  // Nor is it in a tin or a jar when the name says it is fresh.
  if (saysFresh(name)) return slug;
  return BY_AISLE[category]?.[slug] ?? slug;
}

const SEEDS = /(?:^| )(?:seeds?|graines?|semillas?|semi|zaden|nasiona)(?: |$)|(?:samen|zaad|zaadjes)$/;

/**
 * The aisle of a thing known by its whole name: its picture's, or its own in
 * the short list of names that have no picture.
 *
 * Null for the words that are one thing in one aisle and another elsewhere:
 * they need the aisle to find the picture, so they cannot be asked for it.
 */
export function pictureAisle(name: string): ItemCategory | null {
  const hit = wholeName(name);
  // Neither the vegetable nor the spice, until somebody says which.
  if (hit?.term === 'pepper') return null;
  if (hit && !ONLY_IN[hit.term]) {
    // Coriander is a herb, and its seeds are in a jar.
    const aisle = PICTURE_AISLE.get(hit.slug) ?? null;
    return aisle === 'fruit_veg' && SEEDS.test(hit.term) ? 'pantry' : aisle;
  }
  for (const term of asked(name)) {
    const aisle = NAMED_AISLE.get(term);
    if (aisle) return aisle;
  }
  return null;
}

/** One picture per aisle, for rows that are about the aisle and not an item. */
export const CATEGORY_PICTURE: Partial<Record<ItemCategory, string>> = {
  fruit_veg: 'broccoli',
  dairy_eggs: 'milk',
  meat_fish: 'whole-chicken',
  bakery: 'bread',
  pantry: 'canned-tomatoes',
  frozen: 'ice',
  drinks: 'orange-juice',
  household: 'toilet-paper',
  personal_care: 'shampoo',
};
