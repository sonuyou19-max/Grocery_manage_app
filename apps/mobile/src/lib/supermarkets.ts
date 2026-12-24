/**
 * Popular European supermarket chains for the per-item store picker.
 *
 * We render brand-colored monogram badges (not trademarked logo images): this
 * works offline, avoids asset/copyright overhead, and real logos can replace
 * the badges later without changing the data model. A store is stored on an
 * item as a plain string — a known id here, or any custom name the user types.
 */

export interface Supermarket {
  id: string;
  name: string;
  /** Brand-ish background color. */
  color: string;
  /** Monogram shown on the badge. */
  initials: string;
  /** Use dark text on light brand colors. */
  darkText?: boolean;
  /**
   * The barcode format this chain's loyalty cards are known to use, when we know
   * it. Purely a **hint**: it warns the user when what they typed can't be drawn
   * that way, and never overrides their choice.
   *
   * Left undefined unless observed, and even then treat it as soft — these
   * chains operate across many countries and a format confirmed in Belgium may
   * differ in Poland. A wrong hint should only ever cost a dismissible warning.
   */
  cardFormat?: 'ean13' | 'ean8' | 'upca' | 'itf14' | 'code128' | 'qr';
  /** Digits the printed card number has, when it differs from the barcode's. */
  cardDigits?: number;
  /** Other ways the shop writes its own name, matched the way the name is. */
  also?: string[];
  /**
   * The name is a word, or a surname, that other shops have in theirs: "Plus",
   * "Dia", "Hofer". Believed when it is all there is, never as one word of many.
   */
  common?: true;
}

export const SUPERMARKETS: Supermarket[] = [
  // Observed in testing: the printed account number is longer than the barcode,
  // which encodes 13 digits as EAN-13. Reported for one market — hence a hint,
  // not a rule.
  { id: 'carrefour', name: 'Carrefour', color: '#004E9F', initials: 'C', cardFormat: 'ean13' },
  { id: 'lidl', name: 'Lidl', color: '#0050AA', initials: 'L' },
  { id: 'aldi', name: 'Aldi', color: '#001E5A', initials: 'A' },
  // Observed in testing: Colruyt issues QR loyalty cards.
  { id: 'colruyt', name: 'Colruyt', color: '#E2001A', initials: 'Co', cardFormat: 'qr' },
  { id: 'delhaize', name: 'Delhaize', color: '#B01E23', initials: 'D' },
  { id: 'albert_heijn', name: 'Albert Heijn', color: '#0082B4', initials: 'AH' },
  { id: 'jumbo', name: 'Jumbo', color: '#EDB700', initials: 'J', darkText: true },
  { id: 'action', name: 'Action', color: '#E3000F', initials: 'Ac' },
  { id: 'rewe', name: 'Rewe', color: '#CC071E', initials: 'R' },
  { id: 'edeka', name: 'Edeka', color: '#003399', initials: 'E' },
  { id: 'kaufland', name: 'Kaufland', color: '#E10915', initials: 'K' },
  { id: 'auchan', name: 'Auchan', color: '#C8102E', initials: 'Au' },
  { id: 'mercadona', name: 'Mercadona', color: '#00843D', initials: 'M' },
  { id: 'tesco', name: 'Tesco', color: '#00539F', initials: 'T' },
  { id: 'intermarche', name: 'Intermarché', color: '#E2001A', initials: 'Im' },

  // Germany, Austria, Switzerland
  { id: 'dm', name: 'dm', color: '#322A7A', initials: 'dm', common: true, also: ['dm drogerie'] },
  { id: 'penny', name: 'Penny', color: '#CD1414', initials: 'P' },
  { id: 'netto', name: 'Netto', color: '#FFD800', initials: 'N', darkText: true },
  { id: 'rossmann', name: 'Rossmann', color: '#B5003C', initials: 'Ro' },
  { id: 'norma', name: 'Norma', color: '#C24A00', initials: 'No', common: true },
  { id: 'globus', name: 'Globus', color: '#00703C', initials: 'G', common: true, also: ['globus markthalle'] },
  { id: 'tegut', name: 'tegut', color: '#F08A00', initials: 'te', darkText: true },
  { id: 'alnatura', name: 'Alnatura', color: '#4C7A1E', initials: 'Al' },
  { id: 'billa', name: 'Billa', color: '#FFD500', initials: 'B', darkText: true },
  { id: 'spar', name: 'Spar', color: '#00703C', initials: 'S', also: ['interspar', 'eurospar'] },
  { id: 'hofer', name: 'Hofer', color: '#00305E', initials: 'H', common: true },
  { id: 'mpreis', name: 'MPREIS', color: '#A8123E', initials: 'MP' },
  { id: 'bipa', name: 'Bipa', color: '#C4006A', initials: 'Bi' },
  { id: 'migros', name: 'Migros', color: '#FF7A00', initials: 'M', darkText: true },
  { id: 'coop', name: 'Coop', color: '#C74300', initials: 'Co', also: ['co op', 'the co operative', 'ipercoop', 'unicoop'] },
  { id: 'denner', name: 'Denner', color: '#9C1330', initials: 'De' },
  { id: 'volg', name: 'Volg', color: '#1F5FA8', initials: 'V' },
  // France, Italy, Spain, Portugal
  { id: 'leclerc', name: 'E.Leclerc', color: '#0066B3', initials: 'EL', also: ['leclerc'] },
  { id: 'super_u', name: 'Super U', color: '#00717F', initials: 'U', also: ['hyper u', 'u express', 'systeme u'] },
  { id: 'monoprix', name: 'Monoprix', color: '#2B2B2B', initials: 'Mo' },
  { id: 'casino', name: 'Casino', color: '#00693C', initials: 'Ca', common: true, also: ['casino supermarche', 'geant casino', 'petit casino'] },
  { id: 'franprix', name: 'Franprix', color: '#F28C00', initials: 'F', darkText: true },
  { id: 'picard', name: 'Picard', color: '#0B4EA2', initials: 'Pi', common: true, also: ['picard surgeles'] },
  { id: 'conad', name: 'Conad', color: '#A6192E', initials: 'Co' },
  { id: 'esselunga', name: 'Esselunga', color: '#003C8C', initials: 'E' },
  { id: 'eurospin', name: 'Eurospin', color: '#0055A5', initials: 'Eu' },
  { id: 'md', name: 'MD', color: '#F2C100', initials: 'MD', darkText: true, common: true, also: ['md discount'] },
  { id: 'pam', name: 'Pam', color: '#007A4D', initials: 'Pa', common: true, also: ['pam panorama'] },
  { id: 'despar', name: 'Despar', color: '#00623A', initials: 'De', also: ['interspar despar', 'eurospar despar'] },
  { id: 'dia', name: 'Dia', color: '#B0101E', initials: 'D', common: true, also: ['supermercados dia', 'dia market'] },
  { id: 'eroski', name: 'Eroski', color: '#004B93', initials: 'Er' },
  { id: 'consum', name: 'Consum', color: '#F08A00', initials: 'Cs', darkText: true, common: true, also: ['consum cooperativa'] },
  { id: 'alcampo', name: 'Alcampo', color: '#00774A', initials: 'Al' },
  { id: 'corte_ingles', name: 'El Corte Inglés', color: '#00623A', initials: 'CI', also: ['hipercor'] },
  { id: 'continente', name: 'Continente', color: '#A8123E', initials: 'C', common: true, also: ['modelo continente', 'continente modelo', 'continente bom dia'] },
  { id: 'pingo_doce', name: 'Pingo Doce', color: '#2B741A', initials: 'PD' },
  { id: 'minipreco', name: 'Minipreço', color: '#C24A00', initials: 'Mi' },
  // Netherlands, Belgium
  { id: 'plus', name: 'Plus', color: '#4E7A00', initials: 'Pl', common: true, also: ['plus supermarkt'] },
  { id: 'dirk', name: 'Dirk', color: '#B5101E', initials: 'Di', common: true, also: ['dirk van den broek'] },
  { id: 'picnic', name: 'Picnic', color: '#C4124A', initials: 'Pi', common: true },
  { id: 'hoogvliet', name: 'Hoogvliet', color: '#005AA0', initials: 'Ho' },
  { id: 'vomar', name: 'Vomar', color: '#2E5AAC', initials: 'V' },
  { id: 'kruidvat', name: 'Kruidvat', color: '#B5101E', initials: 'Kr' },
  { id: 'etos', name: 'Etos', color: '#00468C', initials: 'Et' },
  { id: 'okay', name: 'Okay', color: '#00755A', initials: 'OK', common: true, also: ['okay compact'] },
  // Poland, Czechia, Hungary, Romania
  { id: 'biedronka', name: 'Biedronka', color: '#B8001F', initials: 'B' },
  { id: 'zabka', name: 'Żabka', color: '#00693C', initials: 'Ż' },
  { id: 'dino', name: 'Dino', color: '#00743F', initials: 'Di', common: true, also: ['dino polska'] },
  { id: 'stokrotka', name: 'Stokrotka', color: '#5B7F00', initials: 'St' },
  { id: 'polomarket', name: 'POLOmarket', color: '#005CA9', initials: 'PO', also: ['polo market'] },
  { id: 'albert', name: 'Albert', color: '#0069BD', initials: 'Al', common: true, also: ['albert supermarket', 'albert hypermarket'] },
  { id: 'cba', name: 'CBA', color: '#1D5FA6', initials: 'CB' },
  { id: 'mega_image', name: 'Mega Image', color: '#A6192E', initials: 'MI' },
  { id: 'profi', name: 'Profi', color: '#C24A00', initials: 'Pr', common: true, also: ['profi rom food', 'profi city', 'profi loco'] },
  // Britain, Ireland, Greece
  { id: 'sainsburys', name: 'Sainsbury’s', color: '#F06C00', initials: 'S', darkText: true, also: ['sainsburys'] },
  { id: 'asda', name: 'Asda', color: '#4B7A00', initials: 'As' },
  { id: 'morrisons', name: 'Morrisons', color: '#00563F', initials: 'Mo' },
  { id: 'waitrose', name: 'Waitrose', color: '#4B6B1F', initials: 'W' },
  { id: 'iceland', name: 'Iceland', color: '#9C1330', initials: 'Ic', common: true, also: ['iceland foods'] },
  { id: 'marks', name: 'M&S', color: '#2B2B2B', initials: 'MS', common: true, also: ['marks spencer', 'marks and spencer', 'm s simply food', 'm s food'] },
  { id: 'dunnes', name: 'Dunnes Stores', color: '#2B2B2B', initials: 'Du' },
  { id: 'supervalu', name: 'SuperValu', color: '#A6192E', initials: 'SV' },
  { id: 'centra', name: 'Centra', color: '#0055A5', initials: 'Ce', common: true },
  { id: 'sklavenitis', name: 'Sklavenitis', color: '#00559B', initials: 'Sk', also: ['σκλαβενιτης'] },
  { id: 'ab_vassilopoulos', name: 'AB Vassilopoulos', color: '#1F4E8C', initials: 'AB', also: ['αβ βασιλοπουλος'] },
  { id: 'masoutis', name: 'Masoutis', color: '#9C1330', initials: 'Ma', also: ['μασουτης'] },
  { id: 'my_market', name: 'My market', color: '#F28C00', initials: 'My', darkText: true },
  // Sweden, Denmark, Norway, Finland
  { id: 'ica', name: 'ICA', color: '#C1121F', initials: 'IC' },
  { id: 'willys', name: 'Willys', color: '#A8123E', initials: 'Wi' },
  { id: 'hemkop', name: 'Hemköp', color: '#C24A00', initials: 'He' },
  { id: 'city_gross', name: 'City Gross', color: '#00693C', initials: 'CG' },
  { id: 'rema_1000', name: 'REMA 1000', color: '#003E7E', initials: 'R' },
  { id: 'fotex', name: 'Føtex', color: '#002F6C', initials: 'Fø', also: ['foetex', 'fotex'] },
  { id: 'bilka', name: 'Bilka', color: '#0069A3', initials: 'Bi' },
  { id: 'superbrugsen', name: 'SuperBrugsen', color: '#9C1330', initials: 'SB', also: ['brugsen'] },
  { id: 'meny', name: 'Meny', color: '#A6192E', initials: 'Me', common: true },
  { id: 'kiwi', name: 'Kiwi', color: '#3A7D00', initials: 'Ki', common: true, also: ['kiwi minipris'] },
  { id: 'bunnpris', name: 'Bunnpris', color: '#F2C100', initials: 'Bu', darkText: true },
  { id: 's_market', name: 'S-market', color: '#00743A', initials: 'S' },
  { id: 'k_market', name: 'K-Market', color: '#F06C00', initials: 'K', darkText: true, also: ['k citymarket', 'k supermarket'] },
  { id: 'prisma', name: 'Prisma', color: '#00623A', initials: 'Pr', common: true },
];

/**
 * The shops somebody in each country is likely to mean, most likely first.
 *
 * What a picker offers. The whole catalogue in it would put Mercadona in front of
 * a household in Hamburg; a shop from elsewhere is still known when it is typed
 * or printed on a receipt.
 */
const BY_COUNTRY: Record<string, string[]> = {
  DE: ['edeka', 'rewe', 'lidl', 'aldi', 'kaufland', 'dm', 'penny', 'netto', 'rossmann', 'norma', 'globus', 'tegut', 'alnatura', 'action'],
  AT: ['spar', 'billa', 'hofer', 'lidl', 'penny', 'mpreis', 'dm', 'bipa', 'action'],
  CH: ['migros', 'coop', 'denner', 'aldi', 'lidl', 'volg', 'spar'],
  FR: ['leclerc', 'carrefour', 'intermarche', 'super_u', 'auchan', 'lidl', 'aldi', 'monoprix', 'casino', 'franprix', 'picard', 'action'],
  IT: ['conad', 'coop', 'esselunga', 'lidl', 'eurospin', 'carrefour', 'md', 'pam', 'despar', 'aldi', 'penny', 'action'],
  ES: ['mercadona', 'carrefour', 'lidl', 'dia', 'eroski', 'consum', 'alcampo', 'aldi', 'corte_ingles', 'action'],
  PT: ['continente', 'pingo_doce', 'lidl', 'auchan', 'intermarche', 'mercadona', 'aldi', 'minipreco'],
  PL: ['biedronka', 'lidl', 'zabka', 'kaufland', 'dino', 'auchan', 'carrefour', 'aldi', 'netto', 'rossmann', 'stokrotka', 'polomarket', 'action'],
  NL: ['albert_heijn', 'jumbo', 'lidl', 'aldi', 'plus', 'dirk', 'picnic', 'hoogvliet', 'vomar', 'spar', 'kruidvat', 'etos', 'action'],
  BE: ['colruyt', 'delhaize', 'carrefour', 'albert_heijn', 'lidl', 'aldi', 'jumbo', 'okay', 'intermarche', 'spar', 'kruidvat', 'action'],
  IE: ['tesco', 'dunnes', 'supervalu', 'lidl', 'aldi', 'centra', 'spar', 'marks', 'iceland'],
  GB: ['tesco', 'sainsburys', 'asda', 'aldi', 'lidl', 'morrisons', 'coop', 'waitrose', 'marks', 'iceland'],
  GR: ['sklavenitis', 'ab_vassilopoulos', 'lidl', 'masoutis', 'my_market'],
  SE: ['ica', 'coop', 'willys', 'hemkop', 'lidl', 'city_gross'],
  DK: ['netto', 'rema_1000', 'fotex', 'lidl', 'bilka', 'superbrugsen', 'meny', 'coop', 'spar'],
  NO: ['rema_1000', 'kiwi', 'coop', 'meny', 'spar', 'bunnpris'],
  FI: ['s_market', 'k_market', 'prisma', 'lidl'],
  CZ: ['kaufland', 'lidl', 'albert', 'penny', 'tesco', 'billa', 'globus', 'coop', 'dm', 'rossmann', 'action'],
  RO: ['kaufland', 'lidl', 'carrefour', 'mega_image', 'penny', 'profi', 'auchan', 'dm'],
  HU: ['tesco', 'lidl', 'spar', 'aldi', 'penny', 'auchan', 'cba', 'coop', 'rossmann', 'dm'],
};

/** What to offer when the country is not known yet: the ones found in most. */
const ANYWHERE = ['lidl', 'aldi', 'carrefour', 'spar', 'auchan', 'kaufland', 'penny', 'coop', 'rewe', 'edeka', 'albert_heijn', 'tesco'];

const BY_ID = new Map(SUPERMARKETS.map((s) => [s.id, s]));

export function chainsFor(region: string | null | undefined): Supermarket[] {
  return (BY_COUNTRY[region ?? ''] ?? ANYWHERE).flatMap((id) => BY_ID.get(id) ?? []);
}

export function getSupermarket(id: string | null | undefined): Supermarket | undefined {
  if (!id) return undefined;
  return BY_ID.get(id);
}

/**
 * The colours for shops the catalogue does not know: the corner shop, the farm
 * stall, the baker. Each reads under white, none of them is a warning red, and a
 * shop keeps its own because it is worked out from its name.
 */
const SHOP_COLORS = [
  '#0F6E6E', '#6D3B7C', '#2C5E8F', '#5E6B1F', '#7A4B22', '#45556B', '#2F6B4A', '#8A3D6B',
] as const;

/** What to paint for a shop, known or not, and the ink that reads on it. */
export function shopColors(store: string | null | undefined): { bg: string; fg: string } {
  const known = getSupermarket(store) ?? getSupermarket(storeIdFor(store));
  if (known) return { bg: known.color, fg: known.darkText ? '#1B2417' : '#FFFFFF' };
  const name = (store ?? '').trim().toLowerCase();
  // No shop at all is not a shop with a colour of its own.
  if (!name) return { bg: '#5B6353', fg: '#FFFFFF' };
  let hash = 0;
  for (const c of name) hash = (hash * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return { bg: SHOP_COLORS[hash % SHOP_COLORS.length], fg: '#FFFFFF' };
}

/** Lower case, no accents, one space between words and between a word and a number. */
const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\p{L})(\p{N})|(\p{N})(\p{L})/gu, '$1$3 $2$4')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** What a company is, and which of its shops: nothing about which chain. */
const LEGAL = new Set([
  'gmbh', 'co', 'kg', 'ag', 'ohg', 'se', 'sa', 'sas', 'sasu', 'srl', 'spa', 'bv', 'nv', 'bvba', 'sp', 'z', 'o', 'oo', 'ltd', 'plc',
  's', 'l', 'u', 'r', 'p', 'a', 'as', 'ab', 'oy', 'kft', 'zrt', 'sro', 'markt', 'supermarkt', 'supermarket', 'filiale',
]);

const KNOWN = SUPERMARKETS.map((s) => ({ id: s.id, common: s.common, name: fold(s.name), also: (s.also ?? []).map(fold) }));
/** Every spelling that is the name and nothing else. */
const EXACT = new Map(KNOWN.flatMap((k) => [k.name, ...k.also].map((n) => [n, k.id] as const)));

/** The name with the company and the branch number taken off the end. */
const bare = (folded: string): string => {
  const words = folded.split(' ');
  while (words.length > 1 && (LEGAL.has(words[words.length - 1]) || /^\p{N}+$/u.test(words[words.length - 1]))) words.pop();
  return words.join(' ');
};

/**
 * The value to keep a shop under: a chain's id when the name is a chain's and
 * nothing more, otherwise exactly what was typed.
 *
 * "Colruyt" typed by hand and "colruyt" picked from the list were two shops that
 * never compared, and so is every shop typed before its chain was in the
 * catalogue. "Rewe am Markt" stays itself: somebody told two shops apart.
 */
export function canonicalStore<T extends string | null | undefined>(store: T): T | string {
  if (!store || BY_ID.has(store)) return store;
  const folded = fold(store);
  return EXACT.get(folded) ?? EXACT.get(bare(folded)) ?? store;
}

/** Shops whose name begins with what is being typed, then those with it further
 *  in. Every chain, wherever it is, and the shops typed before. */
export function findShops(query: string, custom: readonly string[]): string[] {
  const q = fold(query);
  if (!q) return [];
  const at = (spellings: string[]): number => {
    const words = spellings.map((n) => ` ${n}`);
    if (words.some((w) => w.startsWith(` ${q}`))) return 0;
    return words.some((w) => w.includes(` ${q}`)) ? 1 : -1;
  };
  const hits = [
    ...KNOWN.map((k) => ({ id: k.id, at: at([k.name, ...k.also]) })),
    ...custom.map((id) => ({ id, at: at([fold(id)]) })),
  ].filter((h) => h.at >= 0);
  return hits.sort((a, b) => a.at - b.at).map((h) => h.id);
}

/** Display label for any store value (known id or custom name). */
export function supermarketLabel(store: string | null | undefined): string | null {
  if (!store) return null;
  return getSupermarket(canonicalStore(store))?.name ?? store;
}

/**
 * Which chain a receipt's printed header is, or null for a shop we don't know.
 *
 * Tills print "CARREFOUR MARKET", "COLRUYT SA", "ALDI SUISSE" — the chain name
 * plus whatever the legal entity is called. So this looks for the catalogue
 * name as a whole WORD SEQUENCE inside the printed text, folded for case and
 * accents, and takes the longest match when more than one fits: an "Albert
 * Heijn" is not an "Albert".
 *
 * Whole words rather than a plain substring test, because the short names are
 * the dangerous ones: a bare `includes` would find "aldi" inside "Baldini" and
 * file an Italian deli's receipts under a German discounter forever. A name
 * that is itself an ordinary word has to be all there is — see `common`.
 *
 * Null is an ordinary answer. `store` keeps the printed text either way, so an
 * unrecognised chain loses a badge and nothing else — which is why this is
 * allowed to be conservative and never has to guess.
 */
export function storeIdFor(printed: string | null | undefined): string | null {
  if (!printed) return null;
  const folded = fold(printed);
  const exact = EXACT.get(folded) ?? EXACT.get(bare(folded));
  if (exact) return exact;
  const hay = ` ${folded} `;

  let best: { id: string; length: number } | null = null;
  for (const { id, common, name, also } of KNOWN) {
    for (const needle of common ? also : [name, ...also]) {
      if (!hay.includes(` ${needle} `)) continue;
      if (!best || needle.length > best.length) best = { id, length: needle.length };
    }
  }
  return best?.id ?? null;
}

/** The monogram for any store value: the chain's own, or the first letters. */
export function storeInitials(store: string): string {
  return getSupermarket(canonicalStore(store))?.initials ?? customInitials(store);
}

/** Monogram for a custom (unknown) store name. */
function customInitials(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}
