import type { ItemCategory } from '@korb/shared';

/**
 * The first run, worked out: what stands on the shelf, and where everything goes.
 *
 * ---------------------------------------------------------------------------
 * One place, not six pages
 * ---------------------------------------------------------------------------
 *
 * The first run used to be eight full screens in a row, each drawn from nothing
 * and each replacing the last: that was the flashing. It is one stage now, with
 * one basket on it that never leaves, and the same groceries travelling from the
 * shelf to the basket to the list to the receipt to the jar. For that to look
 * like one movement, every scene has to agree about where things are, so all of
 * it is decided here, from the size of the screen, before anything is drawn.
 *
 * Pure: no React and nothing native, so scripts/check-first-run can lay every
 * scene out on a dozen screens and prove that nothing overlaps or falls off.
 */

/* ------------------------------------------------------------- the scenes */

export const SCENES = ['place', 'fill', 'share', 'receipt', 'pantry', 'account'] as const;
/** `sign` is the account scene with the form open; `home` is the landing. */
export type SceneKey = (typeof SCENES)[number] | 'sign' | 'home' | 'intro';

/* -------------------------------------------------------- where you are */

/** Cities whose time zone settles the country. A phone in Berlin set to English
 *  shops in Germany, which its language alone would never say. */
const ZONES: Record<string, string> = {
  'Europe/Berlin': 'DE', 'Europe/Busingen': 'DE', 'Europe/Paris': 'FR', 'Europe/Rome': 'IT',
  'Europe/Madrid': 'ES', 'Atlantic/Canary': 'ES', 'Africa/Ceuta': 'ES', 'Europe/Warsaw': 'PL',
  'Europe/Amsterdam': 'NL', 'Europe/Brussels': 'BE', 'Europe/Vienna': 'AT', 'Europe/Lisbon': 'PT',
  'Atlantic/Madeira': 'PT', 'Atlantic/Azores': 'PT', 'Europe/Dublin': 'IE', 'Europe/Athens': 'GR',
  'Europe/Zurich': 'CH', 'Europe/Stockholm': 'SE', 'Europe/Copenhagen': 'DK', 'Europe/Oslo': 'NO',
  'Europe/Helsinki': 'FI', 'Europe/Prague': 'CZ', 'Europe/Bucharest': 'RO', 'Europe/Budapest': 'HU',
  'Europe/London': 'GB',
};

/**
 * A first guess at country and language, from what the phone already says.
 *
 * Only ever a guess: it decides which flag is lit when the picker opens, and one
 * tap changes it. The time zone is asked before the phone's own region, because
 * the region is often left on whatever the phone was sold with.
 */
export function guessPlace(
  locale: string,
  timeZone: string,
  regions: readonly { code: string; suggestedLanguage: string }[],
  languages: readonly string[],
): { region: string | null; language: string | null } {
  const parts = (locale || '').split(/[-_]/);
  const spoken = parts[0]?.toLowerCase() ?? '';
  const tagged = parts.slice(1).find((p) => /^[A-Za-z]{2}$/.test(p))?.toUpperCase();
  const region =
    [ZONES[timeZone], tagged].find((code) => code && regions.some((r) => r.code === code)) ?? null;
  const language = languages.includes(spoken)
    ? spoken
    : (regions.find((r) => r.code === region)?.suggestedLanguage ?? null);
  return { region, language };
}

/* ---------------------------------------------------------- what is on it */

export interface Good {
  /** File name in assets/pictures, and the key of its name in firstRun.goods. */
  slug: string;
  category: ItemCategory;
}

/** Which aisle each place on the shelf belongs to: one long shelf of fruit, then
 *  two shorter ones side by side, twice. */
export const SHELF_AISLES: readonly ItemCategory[] = [
  'fruit_veg', 'fruit_veg', 'fruit_veg', 'fruit_veg',
  'bakery', 'bakery', 'dairy_eggs', 'dairy_eggs',
  'pantry', 'pantry', 'drinks', 'drinks',
];

const EVERYWHERE = [
  'banana', 'tomato', 'avocado', 'potato',
  'bread', 'croissant', 'milk', 'egg',
  'spaghetti', 'olive-oil', 'ground-coffee', 'orange-juice',
] as const;

/** What a shop in each country has at eye level, by place on the shelf. */
const LOCAL: Record<string, Record<number, string>> = {
  DE: { 4: 'pretzel', 5: 'rye-bread', 7: 'quark', 11: 'apple-juice' },
  FR: { 3: 'zucchini', 4: 'baguette', 7: 'camembert' },
  IT: { 3: 'basil', 4: 'focaccia', 5: 'ciabatta', 7: 'mozzarella-cheese', 8: 'penne' },
  ES: { 3: 'orange', 8: 'rice' },
  PL: { 3: 'beet', 4: 'rye-bread', 5: 'kaiser-roll', 7: 'quark', 11: 'black-tea' },
  NL: { 7: 'gouda-cheese', 9: 'oats', 11: 'black-tea' },
  BE: { 3: 'brussels-sprout', 5: 'waffles', 9: 'dark-chocolate' },
  AT: { 4: 'kaiser-roll', 5: 'rye-bread', 9: 'apricot-jams-preserve', 11: 'apple-juice' },
  PT: { 3: 'orange', 8: 'rice' },
  IE: { 7: 'butter', 9: 'oats', 11: 'black-tea' },
  GR: { 3: 'cucumber', 5: 'pita-bread', 7: 'feta' },
  CH: { 4: 'rye-bread', 7: 'gruyere-cheese', 9: 'dark-chocolate' },
  SE: { 4: 'rye-bread', 7: 'butter', 9: 'oats' },
  DK: { 4: 'rye-bread', 7: 'butter', 9: 'oats' },
  NO: { 4: 'rye-bread', 7: 'butter', 9: 'oats' },
  FI: { 4: 'rye-bread', 7: 'butter', 9: 'oats' },
  CZ: { 4: 'rye-bread', 5: 'kaiser-roll', 7: 'quark', 9: 'rice', 11: 'black-tea' },
  RO: { 3: 'bell-pepper', 7: 'feta', 9: 'beans' },
  HU: { 3: 'bell-pepper', 7: 'sour-cream', 9: 'paprika' },
  GB: { 7: 'cheddar-cheese', 9: 'beans', 11: 'black-tea' },
};

export const SHELF_SIZE = SHELF_AISLES.length;

export function shelfFor(region: string): Good[] {
  const local = LOCAL[region] ?? {};
  return SHELF_AISLES.map((category, i) => ({ slug: local[i] ?? EVERYWHERE[i], category }));
}

/** Every product any shelf can hold, for the check that they all have a name. */
export const ALL_GOODS: Good[] = (() => {
  const seen = new Map<string, Good>();
  for (const region of ['', ...Object.keys(LOCAL)]) {
    for (const good of shelfFor(region)) seen.set(good.slug, good);
  }
  return [...seen.values()];
})();

/**
 * How much of each picture's square is empty under it.
 *
 * The files are centred in their square, so a banana ends well above the bottom
 * edge and an egg right at it. Without this the banana hovers over the shelf.
 */
const GAP_UNDER: Record<string, number> = {
  'apple-juice': 0.02, 'apricot-jams-preserve': 0.03, avocado: 0.08, baguette: 0.2, banana: 0.21,
  basil: 0.14, beans: 0.18, beet: 0.02, 'bell-pepper': 0.02, 'black-tea': 0.12, bread: 0.13,
  'brussels-sprout': 0.03, butter: 0.15, camembert: 0.11, 
  'cheddar-cheese': 0.09, ciabatta: 0.21, croissant: 0.17, cucumber: 0.02, 'dark-chocolate': 0.15,
  egg: 0.02, feta: 0.1, focaccia: 0.08, 'gouda-cheese': 0.17,
  'ground-coffee': 0.02, 'gruyere-cheese': 0.1, 'kaiser-roll': 0.13, milk: 0.02,
  'mozzarella-cheese': 0.08, oats: 0.06, 'olive-oil': 0.02, orange: 0.02, 'orange-juice': 0.02,
  paprika: 0.19, penne: 0.05, 'pita-bread': 0.08, potato: 0.09, pretzel: 0.07, quark: 0.1,
  rice: 0.08, 'rye-bread': 0.15, 'sour-cream': 0.11, spaghetti: 0.06, tomato: 0.04, waffles: 0.16,
  zucchini: 0.27,
};
export const gapUnder = (slug: string): number => GAP_UNDER[slug] ?? 0.05;

/**
 * Example prices in euro cents, for the country picker and the receipt scene.
 *
 * They only have to look like a shelf edge in that country. None of them is
 * saved, and none reaches the list that is made from what was picked.
 */
const SAMPLE_CENTS: Record<string, number> = {
  banana: 169, tomato: 249, avocado: 99, potato: 229, zucchini: 149, basil: 159, orange: 279,
  beet: 129, 'brussels-sprout': 199, cucumber: 79, 'bell-pepper': 189,
  bread: 279, croissant: 119, pretzel: 89, 'rye-bread': 249, baguette: 129, focaccia: 219,
  ciabatta: 189, 'kaiser-roll': 139, waffles: 229, 'pita-bread': 169,
  milk: 129, egg: 299, quark: 139, camembert: 259, 'mozzarella-cheese': 119, 'gouda-cheese': 329,
  'cheddar-cheese': 299, feta: 279, 'gruyere-cheese': 389, butter: 229, 'sour-cream': 89,
  spaghetti: 139, penne: 129, rice: 219, 'olive-oil': 799, 'dark-chocolate': 189,
  'apricot-jams-preserve': 269, beans: 119, oats: 99, paprika: 249,
  'ground-coffee': 599, 'orange-juice': 219, 'apple-juice': 179, 'black-tea': 199,
};
/** Roughly what a euro buys there, and what prices tend to end in. */
const PER_EURO: Record<string, [rate: number, end: number]> = {
  EUR: [1, 9], GBP: [0.85, 5], CHF: [1.25, 5], PLN: [3.6, 99], SEK: [10.5, 90], DKK: [8, 95],
  NOK: [11.5, 90], CZK: [21, 90], RON: [4.6, 99], HUF: [340, 0],
};

export function samplePrice(slug: string, currency: string): number {
  const [rate, end] = PER_EURO[currency] ?? PER_EURO.EUR;
  const raw = (SAMPLE_CENTS[slug] ?? 199) * rate;
  if (currency === 'HUF') return Math.max(10, Math.round(raw / 1000)) * 1000;
  const step = end > 9 ? 100 : 10;
  return Math.max(step, Math.floor(raw / step) * step) + end;
}

/* ------------------------------------------------------ who is in the show */

/** Places on the shelf that stand in when somebody picked nothing: one each. */
const STAND_INS = [6, 0, 4, 8, 10];

/**
 * The groceries the scenes after the shelf are played with.
 *
 * What was picked comes first, because seeing your own bananas on the receipt is
 * the point. With fewer than three there is no scene, so the shelf lends some.
 */
export function castOf(picks: readonly string[], shelf: readonly Good[], max: number): Good[] {
  const chosen = picks
    .map((slug) => shelf.find((g) => g.slug === slug))
    .filter((g): g is Good => g !== undefined)
    .slice(0, max);
  for (const i of STAND_INS) {
    if (chosen.length >= 3) break;
    const extra = shelf[i];
    if (extra && !chosen.some((g) => g.slug === extra.slug)) chosen.push(extra);
  }
  // In the order you walk the shop, which is what the list scene is showing.
  return chosen.sort((a, b) => shelf.indexOf(a) - shelf.indexOf(b));
}

/* ------------------------------------------------------------- the basket */

/**
 * The basket's own measurements. Everything on it is placed from the middle of
 * the logo on its front, because the logo is what the splash screen shows: at
 * the start the basket is simply so close that the logo is all you can see.
 */
export const BASKET_W = 280;
export const BASKET_BODY = 104;
/** From the top of the rim down to the middle of the logo. */
export const RIM_TO_MARK = 62;
/** How much room the groceries take above the rim. */
export const PILE_ROOM = 75;
export const ABOVE_MARK = RIM_TO_MARK + PILE_ROOM;
/** Rim, body, less the bit of body tucked under the rim. */
export const BELOW_MARK = 14 + BASKET_BODY - 7 - RIM_TO_MARK;
/** The logo on the front, and the size the native splash paints it. */
export const MARK_PRINTED = 44;
export const MARK_SPLASH = 128;

export interface Pose {
  x: number;
  y: number;
  s: number;
}

/* ------------------------------------------------------------- the layout */

export interface Frame {
  w: number;
  h: number;
  /** Safe-area insets. */
  top: number;
  bottom: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const RAIL_H = 22;
export const BUTTON_H = 54;
const GUTTER = 16;
/** A tablet gets the same scene in the middle, not a wider one. */
const WIDEST = 460;

export function layoutFor(f: Frame) {
  const cw = Math.min(f.w, WIDEST) - GUTTER * 2;
  const left = (f.w - cw) / 2;
  const usable = f.h - f.top - f.bottom;
  /** Too short for the big headline, or too narrow for it on one line. */
  const tight = usable < 680 || f.w < 375;

  const bar: Box = { x: left, y: f.top + 4, w: cw, h: 40 };
  const head: Box = { x: left, y: bar.y + bar.h + 4, w: cw, h: tight ? 92 : 124 };
  const button: Box = {
    x: left,
    y: f.h - Math.max(f.bottom, 12) - 8 - BUTTON_H,
    w: cw,
    h: BUTTON_H,
  };
  /** The button above it: a link on the first scene, "yes" on the last. */
  const second: Box = { ...button, y: button.y - BUTTON_H - 8 };

  const y0 = head.y + head.h;
  const y1 = button.y - 14;
  const room = y1 - y0;
  const cx = f.w / 2;

  /** A basket of this scale standing on this line. */
  const standing = (s: number, floor: number): Pose => ({ x: cx, y: floor - BELOW_MARK * s, s });
  const topOf = (p: Pose) => p.y - ABOVE_MARK * p.s;

  /* place: the basket hangs under the question, the flags are below it */
  const linkY = button.y - 44;
  const placeS = clamp(room / 700, 0.44, 0.86);
  const place: Pose = { x: cx, y: y0 + ABOVE_MARK * placeS - (tight ? 14 : 6), s: placeS };
  const flagsY = place.y + BELOW_MARK * placeS + (tight ? 8 : 16);
  const under = linkY - flagsY;
  /** Two rows of languages if they fit, otherwise one that scrolls. */
  const langRows = under - 92 >= 4 * 46 ? 2 : 1;
  const langH = langRows === 2 ? 84 : 42;
  const flagH = clamp((under - langH - 12) / 4, 30, 62);
  const flags: Box = { x: left, y: flagsY, w: cw, h: flagH * 4 };
  const languages: Box = { x: left, y: flagsY + flagH * 4 + 10, w: cw, h: langH };

  /* fill: three shelves over the basket */
  const fill = standing(clamp(room / 556, 0.52, 0.92), y1);
  const shelfH = Math.min((topOf(fill) + (PILE_ROOM - 66) * fill.s - y0) / 3, 138);
  const shelf: Box = { x: left, y: y0, w: cw, h: shelfH * 3 };
  const goodSize = Math.min(shelfH - RAIL_H - 6, (cw / 4) * 0.88, 86);

  /* share, receipt, pantry: the same basket on the same spot, a set above it */
  const watch = standing(clamp(room / 700, 0.48, 0.76), y1);
  const set: Box = { x: left, y: y0, w: cw, h: topOf(watch) + 10 * watch.s - y0 };

  /* account: closer */
  const accRoom = second.y - 10 - y0;
  const accS = clamp(accRoom / 262, 0.7, 1.2);
  const account: Pose = {
    x: cx,
    y: y0 + (accRoom - (ABOVE_MARK + BELOW_MARK) * accS) / 2 + ABOVE_MARK * accS,
    s: accS,
  };

  /* sign: out of the way of the keyboard */
  const signS = tight ? 0.42 : 0.56;
  const sign: Pose = { x: cx, y: bar.y + (tight ? 2 : 12) + ABOVE_MARK * signS, s: signS };
  const form: Box = {
    x: left,
    y: sign.y + BELOW_MARK * signS + 10,
    w: cw,
    h: f.h - f.bottom - (sign.y + BELOW_MARK * signS + 10),
  };

  /** As close as the splash screen: the logo at exactly the size it paints it. */
  const intro: Pose = { x: cx, y: f.h / 2, s: MARK_SPLASH / MARK_PRINTED };

  return {
    tight,
    bar,
    head,
    button,
    second,
    link: { x: left, y: linkY, w: cw, h: 40 } as Box,
    flags,
    flagH,
    languages,
    langRows,
    shelf,
    shelfH,
    goodSize,
    set,
    form,
    poses: { intro, place, fill, share: watch, receipt: watch, pantry: watch, account, sign, home: account },
  };
}
export type StageLayout = ReturnType<typeof layoutFor>;

/* ------------------------------------------------- where each thing stands */

/** The middle of a thing, and how wide it is drawn. */
export interface Place {
  x: number;
  y: number;
  size: number;
}

export function shelfPlace(l: StageLayout, i: number, slug: string): Place {
  const cell = l.shelf.w / 4;
  const row = Math.floor(i / 4);
  const rail = l.shelf.y + row * l.shelfH + l.shelfH - RAIL_H;
  return {
    x: l.shelf.x + ((i % 4) + 0.5) * cell,
    y: rail - l.goodSize / 2 + gapUnder(slug) * l.goodSize,
    size: l.goodSize,
  };
}

/** How many rows a list, a receipt, can show in this much room. */
export const castMax = (l: StageLayout): number => (l.set.h >= 330 ? 5 : l.set.h >= 270 ? 4 : 3);

export interface ListRow {
  good: Good;
  /** Set on the first row of an aisle: its sign hangs above. */
  sign: number | null;
  y: number;
}

export function listCard(l: StageLayout, cast: readonly Good[]) {
  const pad = 10;
  const signs = new Set(cast.map((g) => g.category)).size;
  const signH = l.tight ? 25 : 30;
  const rowH = Math.min(54, (l.set.h - pad * 2 - signs * signH) / cast.length);
  const h = pad * 2 + signs * signH + rowH * cast.length;
  const box: Box = { x: l.set.x, y: l.set.y + Math.max(0, (l.set.h - h) / 2), w: l.set.w, h };
  let y = pad;
  const rows: ListRow[] = cast.map((good, i) => {
    const first = i === 0 || cast[i - 1].category !== good.category;
    const sign = first ? y : null;
    if (first) y += signH;
    const row = { good, sign, y };
    y += rowH;
    return row;
  });
  const tile = Math.min(42, rowH - 6);
  return {
    box,
    rows,
    rowH,
    signH,
    tile,
    placeOf: (i: number): Place => ({
      x: box.x + 14 + tile / 2,
      y: box.y + rows[i].y + rowH / 2,
      size: tile * 0.88,
    }),
  };
}

export function receiptPaper(l: Pick<StageLayout, 'set' | 'tight'>, cast: readonly Good[]) {
  const w = Math.min(l.set.w * 0.8, 300);
  const headH = 40;
  const totalH = l.tight ? 50 : 62;
  const lineH = Math.min(46, (l.set.h - headH - totalH - 8) / cast.length);
  const h = headH + lineH * cast.length + totalH;
  const box: Box = { x: l.set.x + (l.set.w - w) / 2, y: l.set.y + Math.max(0, (l.set.h - h) / 2), w, h };
  return {
    box,
    headH,
    totalH,
    lineH,
    placeOf: (i: number): Place => ({
      x: box.x + 32,
      y: box.y + headH + lineH * (i + 0.5),
      size: Math.min(lineH - 8, 34),
    }),
  };
}

/** What each jar starts at and drains to, and the days left it says then. */
export const JARS = [
  { from: 1, to: 0.72, days: 9 },
  { from: 0.9, to: 0.46, days: 5 },
  { from: 0.62, to: 0.1, days: 1 },
] as const;

export function jarShelf(l: StageLayout) {
  const gap = 14;
  const plankH = RAIL_H + 8;
  const w = Math.min(112, (l.set.w - gap * 2 - 16) / 3);
  const h = Math.min(w * 1.44, l.set.h - plankH - 12);
  const total = w * 3 + gap * 2;
  const x = l.set.x + (l.set.w - total) / 2;
  const y = l.set.y + (l.set.h - h - plankH) / 2;
  const lid = Math.round(h * 0.13);
  return {
    box: { x, y, w: total, h: h + plankH } as Box,
    jar: { w, h, lid, gap },
    /** The shelf they stand on. The days left are written along its edge. */
    plank: { x: l.set.x, y: y + h, w: l.set.w, h: plankH } as Box,
    placeOf: (i: number): Place => ({
      x: x + i * (w + gap) + w / 2,
      y: y + lid + (h - lid) * 0.56,
      size: Math.min(w * 0.72, (h - lid) * 0.7),
    }),
  };
}
