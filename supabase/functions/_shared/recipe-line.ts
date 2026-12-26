/**
 * One line of a recipe, read by code, in the seven languages the app speaks.
 *
 * The AI is good at saying which words are the thing to buy. It is not needed
 * for "1/2 kg", and leaning on it for that is how half a kilo became two: the
 * line was searched for a number with a unit behind it, and "2 kg" is in there.
 *
 * So the number, the measure and what the line says about the thing (tinned,
 * dried, frozen) come from here. What the AI reports is only asked when this
 * finds nothing. And when the AI cannot be reached at all, this reads the whole
 * recipe by itself: see recipe-import.
 *
 * Every rule has a line in apps/mobile/scripts/recipes. Add the line first.
 */

export const UNITS = ['g', 'kg', 'ml', 'L', 'pcs'] as const;
export type Unit = (typeof UNITS)[number];
export interface Quantity {
  quantity: number | null;
  unit: Unit | null;
}
const NOTHING: Quantity = { quantity: null, unit: null };

/* ------------------------------------------------------------ tidying up */

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '',
  frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔', frac18: '⅛', deg: '°', times: '×',
  ndash: '–', mdash: '—', minus: '-', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', bull: '•',
  middot: '·', szlig: 'ß', oelig: 'œ', OElig: 'Œ', aelig: 'æ', lstrok: 'ł', Lstrok: 'Ł', frasl: '/',
};
const MARK: Record<string, string> = {
  acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', cedil: '\u0327',
  ogon: '\u0328', dot: '\u0307', ring: '\u030A', caron: '\u030C',
};

/** `cr&egrave;me`, `&#189;`, and the ones a plugin escaped twice. */
export function decodeEntities(text: string): string {
  const once = (s: string) =>
    s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]{1,10}\d{0,2}));/gi, (all, dec, hex, name) => {
      if (dec || hex) {
        const code = dec ? Number(dec) : parseInt(hex, 16);
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
      }
      if (NAMED[name] != null) return NAMED[name];
      const mark = MARK[String(name).slice(1)];
      return mark ? (name[0] + mark).normalize('NFC') : all;
    });
  return text.includes('&') ? once(once(text)) : text;
}

/** The boxes, bullets and small pictures lists are drawn with. */
export const BULLET =
  /^[\s*•·◦‣▪▫■□▢☐☑✓✔➤►▸–—-]*[*•·◦‣▪▫■□▢☐☑✓✔➤►▸]\s*|^\s*[-–—]\s+|^\s*(?:\p{Extended_Pictographic}[\uFE0F\u200D]?)+\s*/u;

export function tidyLine(raw: string): string {
  // Longer than any line, and short enough for a line of nothing but "<".
  return decodeEntities(String(raw ?? '').slice(0, 2000))
    // Some pages write "ä" as an "a" and two dots. No word with one is found then.
    .normalize('NFC')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\u2044/g, '/')
    .replace(/[\u00AD\u200B-\u200D\uFE0F\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .replace(BULLET, '')
    .trim();
}

/* --------------------------------------------------------------- numbers */

/** Unicode fractions, which recipe sites use freely. */
const VULGAR: Record<string, number> = {
  '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75,
  '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8, '⅙': 1 / 6, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875,
};

/** Numbers somebody wrote out. Only read where an amount is expected. */
const SPELLED: Record<string, number> = {};
for (const [value, words] of [
  [0.5, 'half halbe halber halbes halben demi demie medio media mezzo mezza halve pół'],
  [1, 'a an one ein eine einen einer eines un une uno una een één jeden jedna jedno jedną'],
  [1.5, 'anderthalb eineinhalb półtora anderhalve anderhalf'],
  [2, 'two zwei deux dos due twee dwa dwie'],
  [3, 'three drei trois tres tre drie trzy'],
  [4, 'four vier quatre cuatro quattro cztery'],
  [5, 'five fünf cinq cinco cinque vijf pięć'],
  [6, 'six sechs seis sei zes sześć'],
  [8, 'eight acht huit ocho otto osiem'],
  [10, 'ten zehn dix diez dieci tien dziesięć'],
] as const) {
  for (const w of words.split(' ')) SPELLED[w] = value;
}
const HALF = Object.keys(SPELLED).filter((w) => SPELLED[w] === 0.5).join('|');
const WORD_NUMBER = Object.keys(SPELLED).sort((a, b) => b.length - a.length).join('|');

/** Between two numbers: "2-3", "2 à 3", "2 bis 3", "2 lub 3". */
const TO = String.raw`(?:-|–|—|to|or|bis|oder|à|ou|a|o|u|e|tot|of|do|lub|albo)`;
const FIGURE = String.raw`(?:\d+\s+\d+\s?\/\s?\d+|\d+\s?\/\s?\d+|\d+\s?[¼-¾⅐-⅞]|\d+(?:[.,]\d+)*|[¼-¾⅐-⅞])`;
const NUMBER = String.raw`(?:${FIGURE}(?:\s*${TO}\s*${FIGURE})?)`;

/**
 * One mark for the point, and none for the thousands.
 *
 * "1.000 g" and "1,000 ml" are a thousand in both notations: nobody weighs
 * flour to a thousandth of a gram. "1.500 kg" is one and a half, for the same
 * reason the other way round, so only the small units are read that way.
 */
const SMALL_UNIT = /^(g|gr|gms?|grams?|grammes?|gramm|ml|millilit(er|re)s?)$/i;
function plainNumber(text: string, measure: string): string {
  const grouped = SMALL_UNIT.test(measure.replace(/\./g, '').trim())
    ? text.replace(/\b([1-9]\d{0,2})[.,](\d{3})\b(?![.,]\d)/g, '$1$2')
    : text;
  return grouped.replace(/,/g, '.');
}

/**
 * "2", "1.5", "1/2", "1 1/2", "2-3", "2 à 3", "½", "une" → a number, or null.
 *
 * A range resolves to its TOP. "Boil 8-9 eggs" means buy nine; rounding a
 * shopping quantity down is the one direction that sends someone back to the
 * shop.
 */
export function parseAmount(raw: string, measure = ''): number | null {
  const text = plainNumber(String(raw ?? '').replace(/\u2044/g, '/').trim(), measure).toLowerCase();
  if (!text) return null;

  // Ranges first, so "2-3" is not read as a subtraction, or "2 à 3" as five.
  const range = text.match(new RegExp(String.raw`^(.*[\d¼-¾⅐-⅞])\s*${TO}\s*([\d¼-¾⅐-⅞].*)$`, 'u'));
  if (range) return parseAmount(range[2], measure) ?? parseAmount(range[1], measure);

  let total = 0;
  let seen = false;
  for (const part of text.replace(/\s*\/\s*/g, '/').replace(/(\d)([¼-¾⅐-⅞])/g, '$1 $2').split(/\s+/)) {
    const frac = part.match(/^(\d+)\/(\d+)$/);
    const value =
      VULGAR[part] ??
      (frac ? (Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : null) : /^\d*\.?\d+$/.test(part) ? Number(part) : null);
    if (value == null) continue;
    total += value;
    seen = true;
  }
  // "une demi-botte", "eine halbe": the half is the amount, not one and a half.
  if (!seen) {
    const words = text.split(/[^\p{L}]+/u).filter(Boolean);
    if (words.length === 0 || words.some((w) => SPELLED[w] == null)) return null;
    return words.some((w) => SPELLED[w] === 0.5) ? 0.5 : SPELLED[words[0]];
  }
  return Number.isFinite(total) && total > 0 ? total : null;
}

/* -------------------------------------------------------------- measures */

/**
 * What a measure word means for shopping.
 *
 *   g, ml   weighed or poured: the number is what to buy
 *   spoon   millilitres, but only of something that pours
 *   whole   bought like that: a bunch, a pack, a head
 *   tin     the same, and it says which shelf
 *   part    nobody buys two cloves or five leaves
 *   vague   no number at all
 */
type Kind = 'g' | 'ml' | 'spoon' | 'whole' | 'tin' | 'part' | 'vague';
interface Measure {
  kind: Kind;
  each: number;
}
const MEASURES = new Map<string, Measure>();
const say = (kind: Kind, each: number, words: string) => {
  for (const w of words.split(',')) MEASURES.set(w.trim(), { kind, each });
};

say('g', 1, 'g, gr, gm, gms, gram, grams, gramm, gramme, grammes, grammo, grammi, gramo, gramos, gramy, gramów, grama, gramas');
say('g', 1000, 'kg, kgs, kilo, kilos, kilogram, kilograms, kilogramm, kilogramme, kilogrammes, chilo, chilogrammo, chilogrammi, kilogramo, kilogramos, kilogramy, kilograma, kilogramów');
say('g', 100, 'hg, etto, etti, ons');
say('g', 10, 'dag, dkg, deka');
say('g', 500, 'pfund, pfd, pond, livre, livres');
say('g', 28, 'oz, ounce, ounces');
say('g', 454, 'lb, lbs, pound, pounds');
say('ml', 1, 'ml, milliliter, milliliters, millilitre, millilitres, millilitri, mililitro, mililitros, mililitrów, mililitry');
say('ml', 10, 'cl, centiliter, centiliters, centilitre, centilitres, centilitri, centilitros');
say('ml', 100, 'dl, deciliter, deciliters, decilitre, décilitre, décilitres, decilitri');
say('ml', 1000, 'l, lt, ltr, litre, litres, liter, liters, litro, litri, litros, litr, litra, litry, litrów');

say('spoon', 5, 'tsp, tsps, teaspoon, teaspoons, tl, teelöffel, teeloffel, kaffeelöffel, c à c, càc, cac, c à café, cuil à café, cuillère à café, cuillères à café, cuillere a cafe, cuilleres a cafe, cuillerée à café, cuillerées à café, theelepel, theelepels, cucchiaino, cucchiaini, cucharadita, cucharaditas, cucharilla, cucharillas, cdta, cdtas, cdita, cditas, łyżeczka, łyżeczki, łyżeczkę, łyżeczek');
say('spoon', 10, 'dessertspoon, dessertspoons, dstspn');
say('spoon', 15, 'tbsp, tbsps, tbs, tbl, tablespoon, tablespoons, el, esslöffel, eßlöffel, essloffel, c à s, càs, cas, cs, c à soupe, cuil à soupe, cuillère à soupe, cuillères à soupe, cuillere a soupe, cuilleres a soupe, cuillerée à soupe, cuillerées à soupe, eetlepel, eetlepels, cucchiaio, cucchiai, cucharada, cucharadas, cucharada sopera, cucharadas soperas, cda, cdas, łyżka, łyżki, łyżkę, łyżek');
say('spoon', 240, 'cup, cups, tasse, tasses, tassen, kop, koppen, kopje, kopjes, tazza, tazze, taza, tazas');
say('spoon', 250, 'szklanka, szklanki, szklankę, szklanek, szkl, filiżanka, filiżanki, filiżanek');
say('spoon', 30, 'fl oz, floz, fluid ounce, fluid ounces');
say('spoon', 473, 'pint, pints');
say('spoon', 946, 'quart, quarts');

say('whole', 1, [
  'pcs, pc, count, piece, pieces, bunch, bunches, head, heads, bulb, bulbs, pack, packs, packet, packets, package, packages, pkg, box, boxes, bag, bags, bottle, bottles, tub, tubs, carton, cartons, loaf, loaves, block, blocks, cube, cubes, sheet, sheets, roll, rolls, punnet, punnets, ear, ears, container, small pack',
  'stück, stücke, stk, st, bund, bd, kopf, köpfe, knolle, knollen, packung, packungen, päckchen, pck, pkt, paket, pakete, beutel, flasche, flaschen, becher, würfel, rolle, rollen, netz, schale, schalen, tüte, tüten, tafel, tafeln, kugel, kugeln',
  'pièce, pièces, botte, bottes, bouquet, bouquets, tête, têtes, paquet, paquets, sachet, sachets, bouteille, bouteilles, pot, pots, brique, briques, briquette, briquettes, barquette, barquettes, boule, boules, rouleau, rouleaux, tablette, tablettes, plaquette, plaquettes, dose, doses',
  'pezzo, pezzi, mazzo, mazzi, mazzetto, mazzetti, testa, teste, cespo, cespi, confezione, confezioni, conf, pacco, pacchi, pacchetto, pacchetti, bustina, bustine, busta, buste, bottiglia, bottiglie, rotolo, rotoli, panetto, panetti, cubetto, cubetti, tavoletta, tavolette, vaschetta, vaschette',
  'pieza, piezas, unidad, unidades, ud, uds, manojo, manojos, cabeza, cabezas, paquete, paquetes, sobre, sobres, botella, botellas, brik, briks, bolsa, bolsas, tableta, tabletas, pastilla, pastillas, barra, barras, bandeja, bandejas, racimo, racimos',
  'stuk, stuks, stukje, stukjes, bos, bossen, bosje, bosjes, bol, bollen, krop, kroppen, struik, stronk, stronken, pak, pakken, pakje, pakjes, zak, zakken, zakje, zakjes, fles, flessen, flesje, flesjes, beker, bekers, bekertje, bekertjes, bak, bakje, bakjes, doos, doosje, doosjes, blokje, blokjes, rol, rollen, kuipje, reep, repen',
  'sztuka, sztuki, sztuk, szt, pęczek, pęczki, pęczków, główka, główki, główek, opakowanie, opakowania, opakowań, opak, op, paczka, paczki, paczek, torebka, torebki, torebek, butelka, butelki, butelek, kubek, kubki, kubków, kartonik, karton, kostka, kostki, kostek, tabliczka, tabliczki, laska, laski, kula, kulki, rolka, kawałek, kawałki, kawałków, bochenek',
].join(','));

say('tin', 1, [
  'can, cans, tin, tins, jar, jars, dosen, büchse, büchsen, glas, gläser, boîte, boîtes, boite, boites, bocal, bocaux, conserve, conserves',
  'blik, blikken, blikje, blikjes, potje, potjes, potten, scatola, scatole, scatoletta, scatolette, barattolo, barattoli, lattina, lattine, vasetto, vasetti',
  'lata, latas, bote, botes, tarro, tarros, puszka, puszki, puszek, puszkę, słoik, słoiki, słoików, słoiczek',
].join(','));

say('part', 1, [
  'clove, cloves, slice, slices, rasher, rashers, sprig, sprigs, leaf, leaves, stalk, stalks, stick, sticks, rib, ribs, strip, strips, wedge, wedges, floret, florets, drop, drops, strand, strands',
  'zehe, zehen, scheibe, scheiben, zweig, zweige, stängel, stiel, stiele, blatt, blätter, stange, stangen, streifen, spalte, spalten, tropfen, fäden, halme',
  'gousse, gousses, tranche, tranches, brin, brins, branche, branches, feuille, feuilles, rondelle, rondelles, quartier, quartiers, côte, côtes, tige, tiges, lamelle, lamelles, goutte, gouttes',
  'spicchio, spicchi, fetta, fette, fettina, fettine, rametto, rametti, foglia, foglie, foglioline, gambo, gambi, costa, coste, ciuffo, ciuffi, goccia, gocce',
  'diente, dientes, rebanada, rebanadas, loncha, lonchas, rodaja, rodajas, ramita, ramitas, rama, ramas, hoja, hojas, tallo, tallos, hebra, hebras, gota, gotas, tira, tiras',
  'teen, tenen, teentje, teentjes, plak, plakken, plakje, plakjes, snee, sneetje, sneetjes, sneden, takje, takjes, tak, takken, blaadje, blaadjes, blad, stengel, stengels, druppel, druppels, reepje, reepjes, schijfje, schijfjes',
  'ząbek, ząbki, ząbków, plaster, plastry, plastrów, plasterek, plasterki, plasterków, kromka, kromki, kromek, gałązka, gałązki, gałązek, listek, listki, listków, liść, liście, liści, łodyga, łodygi, ziarno, ziarna, ziaren, kropla, krople',
].join(','));

say('vague', 1, [
  'pinch, pinches, dash, dashes, splash, drizzle, handful, handfuls, knob, glug, sprinkle, sprinkling, few, couple, little, bit, some',
  'prise, prisen, msp, messerspitze, messerspitzen, schuss, spritzer, handvoll, hand voll, etwas, wenig, bisschen, paar, einige',
  'pincée, pincées, poignée, poignées, soupçon, trait, peu, quelques, verre, verres, louche, louches',
  'pizzico, pizzichi, presa, manciata, manciate, goccio, spruzzata, bicchiere, bicchieri, bicchierino, po, qualche, alcune, alcuni',
  'pizca, pizcas, puñado, puñados, chorro, chorrito, poco, unas, unos, algunas, algunos, vaso, vasos',
  'snuf, snufje, snufjes, mespunt, mespuntje, handje, handjes, handvol, scheut, scheutje, scheutjes, klontje, klont, beetje, enkele, paar',
  'szczypta, szczypty, szczyptę, garść, garści, garstka, odrobina, trochę, kilka, kieliszek, kieliszki',
].join(','));

const DOZEN = 'dozen, dutzend, douzaine, dozzina, docena, dozijn, tuzin'.split(', ');
for (const w of DOZEN) MEASURES.set(w, { kind: 'whole', each: 12 });

/** "C. à S." and "c.à.s." are the same measure; so are "tsp" and "tsp.". */
const measureKey = (measure: string): string =>
  String(measure ?? '').toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();

const spelled = (words: string[]): string =>
  words
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/ /g, String.raw`[\s.]*`))
    .join('|');
const MEASURE = spelled([...MEASURES.keys()]);
const METRIC = spelled([...MEASURES.keys()].filter((w) => {
  const m = MEASURES.get(w)!;
  return (m.kind === 'g' && m.each !== 28 && m.each !== 454) || m.kind === 'ml';
}));
/** A measure ends where the word does: "2 l" is litres, "2 limes" is not. */
const END = String.raw`(?![\p{L}\p{N}])\.?`;

/** How big or how full, said between the number and the measure. */
const ADJECTIVE =
  '(?:heaped|heaping|level|scant|generous|packed|good|gehäufte[rn]?|gestrichene[rn]?|gestr|geh|gute[rs]?|volle[rn]?|bombées?|rases?|belles?|beaux|bonnes?|bons?|' +
  'colm[ei]|colmo|ras[ie]|raso|colmadas?|rasas?|buen|buena|afgestreken|volle|flinke|czubat[ae]|płask[aie]+|pełn[ae]|' +
  '(?:very |extra |sehr )?(?:small|medium|large|big)(?:[- ]sized)?|klein(?:e[nrs]?)?|mittel(?:gro(?:ß|ss)(?:e[nrs]?)?)?|gro(?:ß|ss)(?:e[nrs]?)?|' +
  'petite?s?|moyen(?:ne)?s?|gros(?:se)?s?|grande?s?|piccol[oaie]|medi[oaie]|grand[ei]|pequeñ[oa]s?|median[oa]s?|middelgrote?|grote?|' +
  'mał[ayei]|małych|średni(?:a|e|ch)?|duż[ayei]|dużych)';

const PARTICLE = String.raw`(?:de la|de l['’]|dell['’]|della|delle|dello|del|dei|degli|des|du|de|d['’]|di|da|von|van|of|an|the)`;

/** "cut 3 cm thick", "30% fat", "for 20 minutes": numbers about something else. */
const NOT_AN_AMOUNT = String.raw`\s*(?:-\s*)?(?:cm|mm|inch(?:es)?|zoll|pouces?|["”″%°]|min|minut|hour|stund|heure|uur|godz)`;

/* ------------------------------------------------------- turning into a unit */

/**
 * Below this, a gram or millilitre figure is not shopping information.
 *
 * Nobody buys ten grams of chilli powder; they buy a jar. Counts are exempt:
 * "5 pcs" of cloves is a real instruction.
 */
const MIN_USEFUL = 25;
const round = (n: number): number => Math.round(n * 100) / 100;

const weighed = (grams: number): Quantity =>
  grams >= 1000 ? { quantity: round(grams / 1000), unit: 'kg' } : grams < MIN_USEFUL ? NOTHING : { quantity: round(grams), unit: 'g' };
const poured = (ml: number): Quantity =>
  ml >= 1000 ? { quantity: round(ml / 1000), unit: 'L' } : ml < MIN_USEFUL ? NOTHING : { quantity: round(ml), unit: 'ml' };
/** Half a cabbage is bought as one; one and a half lemons as two. */
const pieces = (n: number): Quantity => ({ quantity: Math.max(1, Math.ceil(n - 0.001)), unit: 'pcs' });

const SIZE = new RegExp(`^${ADJECTIVE}$`, 'iu');

/**
 * What the AI said, turned into what the app stores. The second choice: see
 * `quantityOf`, which reads the line itself.
 *
 * The rule that matters: a DRY volume never becomes a mass. A teaspoon of
 * saffron and a teaspoon of salt weigh an order of magnitude apart, so
 * "tsp → grams" is a guess wearing a number's clothing.
 */
export function convertAmount(amount: number | null, measure: string, form: string): Quantity {
  if (amount == null) return DOZEN.includes(measureKey(measure)) ? pieces(12) : NOTHING;
  const key = measureKey(measure);
  const m = MEASURES.get(key);
  if (!m) return key === '' || key === 'x' || SIZE.test(key) || key === 'whole' ? pieces(amount) : NOTHING;
  if (m.kind === 'g') return weighed(amount * m.each);
  if (m.kind === 'ml') return poured(amount * m.each);
  if (m.kind === 'spoon') return String(form).toLowerCase() === 'liquid' ? poured(amount * m.each) : NOTHING;
  if (m.kind === 'vague') return NOTHING;
  return pieces(amount * m.each);
}

/**
 * "200 g butter (or 150 g margarine)" is 200 g of butter. Everything from the
 * word for "or" on is about something else, unless it stands between numbers.
 */
const ALTERNATIVE = /(?<![\d¼-¾⅐-⅞])[\s(](?:or|oder|ou|oppure|of|lub|albo|o|bzw\.?)\s.*$/iu;

/** Said of one: "à 180 g", "je 400 g", and after it "each", "chacun". */
const EACH_BEFORE = /(?:^|[\s(])(?:à|je|jeweils|cada un[oa] de)\s*(?:je\s*)?(?:ca\.?|circa|about|env\.?|environ|ongeveer)?\s*$/iu;
const EACH_AFTER = /^\s*(?:each|apiece|per\s|je(?![\p{L}])|jeweils|pro\s|chacune?|l['’]une?|la pièce|ciascun|l['’]un[oa]|cada|elk|każd)/iu;
const TIMES = new RegExp(String.raw`(\d+)\s*(?:[x×*]|(?:${MEASURE})${END}\s*(?:${PARTICLE}|po))\s*$`, 'iu');

/**
 * A metric amount written plainly in the line — "(around 10 gms)", "(150
 * gms)", "120-130 ml", "1/2 kg".
 *
 * When the source has already done the conversion, use it: that is the one
 * number in the line nobody had to derive. What stands outside brackets goes
 * first: "1 kg Kartoffeln (geschält 800 g)" is a kilo to buy.
 */
export function metricInLine(source: string): Quantity | null {
  const line = tidyLine(source);
  const find = (text: string) => {
    const all = [...text.matchAll(new RegExp(String.raw`(?<![\d.,/])(${NUMBER}|(?<![\p{L}])(?:${HALF}))\s*-?\s*(${METRIC})${END}`, 'giu'))];
    const inBrackets = (at: number) => text.lastIndexOf('(', at) > text.lastIndexOf(')', at);
    return all.find((m) => !inBrackets(m.index)) ?? all[0];
  };
  const found = find(line.replace(ALTERNATIVE, '')) ?? find(line);
  if (!found) return null;
  const measure = MEASURES.get(measureKey(found[2]));
  const one = parseAmount(found[1], found[2]);
  if (one == null || !measure) return null;

  const before = line.slice(0, found.index);
  const after = line.slice(found.index + found[0].length);
  const lead = Number(/^\s*(\d{1,2})(?![\d.,/]|\s*[¼-¾⅐-⅞]|\s+\d+\/)/.exec(before)?.[1] ?? 1);
  const times =
    Number(TIMES.exec(before)?.[1] ?? 0) || (EACH_BEFORE.test(before) || EACH_AFTER.test(after) ? lead : 1);
  // "200 g + 50 g butter" is a quarter of a kilo.
  const more = PLUS.exec(after);
  const second = more && MEASURES.get(measureKey(more[2]));
  const extra = second?.kind === measure.kind ? (parseAmount(more![1], more![2]) ?? 0) * second.each : 0;
  const total = one * measure.each * Math.max(1, times) + extra;
  return measure.kind === 'g' ? weighed(total) : poured(total);
}

/* ------------------------------------------------------- reading the line */

/**
 * An amount as the line has it: "1½ tsp", "3 cloves", "a pinch".
 *
 * Useless in a shop, where a jar is a jar, and all that counts at the stove.
 */
export interface Said {
  /** Null for a pinch nobody counted. */
  n: number | null;
  /** The lower end of "1 to 1½ tsp". */
  from?: number;
  /** As written, or nothing: "½" of an onion. */
  word: string;
}

export interface Reading {
  /** The line, cleaned of tags, bullets and escapes. */
  text: string;
  amount: number | null;
  /** The amounts one by one, before "1 cup plus 2 tbsp" is added up. */
  said: Said[];
  measure: Measure | null;
  /** The measure as written, to tell "2 cloves garlic" from "2 garlic cloves". */
  word: string;
  /** What is left once amount, measure and preparation are gone. */
  name: string;
}

const LEAD = new RegExp(
  String.raw`^(?:(?:ca|circa|about|approx|environ|env|etwa|ungefähr|około|ok|ongeveer|unos|unas|aprox|roughly|zirka)\.?\s+)?` +
    // "the juice of 1 lemon", "la scorza di 1 limone", "le zeste d'un citron"
    String.raw`(?:(?:the |le |la |el |il |l['’])?(?:juice|zest|zeste|jus|saft|schale|abrieb|zumo|jugo|ralladura|cáscara|succo|scorza|buccia|sap|rasp|sok|skórka)\s+(?:and zest\s+)?(?:of|von|der|de|d['’]|di|van|z)\s*)?` +
    String.raw`(${NUMBER}|(?:${WORD_NUMBER})(?![\p{L}])(?:[\s-]+(?:${HALF}|a|an)(?![\p{L}]))?)(?!${NOT_AN_AMOUNT})\s*`,
  'iu',
);
const AFTER = new RegExp(
  String.raw`^(?:[x×]\s*)?(?:(?:\([^)]*\)|${FIGURE}\s*-?\s*(?:${METRIC})(?![\p{L}\p{N}])\.?(?=\s*(?:${MEASURE})(?![\p{L}\p{N}])))\s*)?` +
    String.raw`(?:${ADJECTIVE}(?![\p{L}])\.?\s+){0,2}(${MEASURE})${END}\s*(?:(?:(?:firmly |lightly )?packed\s*)?\([^)]*\)\s*)?`,
  'iu',
);
/** "¾ cup + 6 tablespoons of fried onion", "1 cup plus 2 tbsp milk": two amounts of one thing. */
const PLUS = new RegExp(String.raw`^\s*(?:\+|plus|più|más)\s*(${NUMBER})\s*(${MEASURE})${END}\s*`, 'iu');
/** "270 ml / 1¼ cups coconut milk": the same amount once more, for another country. */
const AGAIN = new RegExp(String.raw`^\s*[/|]\s*(?:${NUMBER})\s*-?\s*(?:${MEASURE})${END}\s*(?:${PARTICLE}(?:\s+|(?<=['’])))?`, 'iu');
/** "geräucherter, durchwachsener Speck": two adjectives before their noun, not a name and its cut. */
const TWO_ADJECTIVES = /^(\p{Ll}{3,}(?:er|es|en|e)),\s+(?=(?:\p{Ll}{3,}(?:er|es|en|e)\s+)+\p{Lu}\p{Ll})/u;
/** Names that open with what is a measure anywhere else. */
const NOT_A_MEASURE =
  /^(?:bouquet garni|pa(?:c)?k[- ](?:choi|choy|soi)|bak[- ]choi|rib[- ]?eye|strip (?:loin|steak)|côtes? (?:de |d['’])(?:porc|bœuf|boeuf|veau|agneau)|kostk\p{L}+ rosołow|head cheese|lady ?finger)/iu;
/** A leaf of these is what the packet is called. */
const LEAF_OF = /^(?:laur\p{L}*|lorbeer\p{L}*|bay|alloro)$/iu;
/** "1-inch piece ginger", "een stuk gember van 2 cm": a size, and one of it. */
const PIECE_OF_SIZE =
  /^\d[\d.,/]*\s*(?:-|–)?\s*(?:inch(?:es)?|cm|zoll|pouces?)[\s-]*(?:(?:piece|knob|chunk|stück|morceau|pezzo|trozo|stuk|kawał\p{L}+)\s+)?(?:(?:of|de|di|d['’]|van)\s*)?(?=\p{L})/iu;
/** "Carote 1", "Sedano 1 costa", "Red chilli powder-2 tsp": the amount comes last. */
const TRAIL = new RegExp(
  String.raw`^(\p{L}.*?)[\s:–-]+(${NUMBER})(?!${NOT_AN_AMOUNT})\s*((?:${ADJECTIVE}(?![\p{L}])\s+)?(${MEASURE})${END}.*)?$`,
  'iu',
);
const ONLY_NUMBER_NAMES = /(?<!\p{L})(?:type|typ|tipo|nr\.?|no\.?|t)$/iu;

/** From here on it is about how, not what. */
const HOW = new RegExp(
  String.raw`(?:\s+(?:to taste|for (?:serving|garnish|frying|dusting|brushing|cooking)|to (?:serve|garnish)|as needed|optional|` +
    String.raw`nach (?:belieben|geschmack|bedarf)|zum .*|zur .*|für die form|` +
    String.raw`au goût|selon .*|pour (?:servir|la .*|le .*|les .*|décorer)|facultatif|` +
    String.raw`al gusto|para (?!montar|cocinar|postres|guisar|untar|paella|repostería).*|opcional|q\.?\s?b\.?|a piacere|quanto basta|per (?:servire|decorare|la .*|il .*)|facoltativo|` +
    String.raw`naar smaak|om .*|voor (?:de|het|erbij|erover) .*|eventueel|do smaku|do (?:posypania|smażenia|dekoracji|podania|panierowania)|opcjonalnie))+\s*$`,
  'iu',
);

/** "de 150 g chacun", "à 400 ml", "van 2 cm": how much one of them is. */
const SIZE_OF_ONE = new RegExp(
  String.raw`\s+(?:(?:de|d['’]|di|da|von|van|of|à|a|je|z|po|circa|ca\.?|environ|about|około|ongeveer|unos)\s*)*${FIGURE}\s*-?\s*(?:(?:${METRIC})(?![\p{L}\p{N}])|cm(?![\p{L}])|mm(?![\p{L}])).*$`,
  'iu',
);
/** Said before the name in the languages that put it there. Not the tins. */
const CUT =
  /^(?:(?:finely|roughly|coarsely|freshly|thinly|frisch|fein|grob|fijn|vers|świeżo|drobno)\s+(?:chopped|diced|minced|sliced|grated|shredded|crushed|ground|squeezed|torn|cracked|gehackt\p{L}*|gerieben\p{L}*|gemahlen\p{L}*|geschnitten\p{L}*|gepresst\p{L}*|gehakte?|gesneden|geraspte?|gemalen|geperste?|zmielon\p{L}+|posiekan\p{L}+|start\p{L}+)|(?:chopped|diced|melted|softened|toasted|beaten|peeled|zerlassene?|geschmolzene?|gesmolten|gesneden|roztopion\p{L}+))\s+(?!tomato|tomat|nuts|nüsse|mandeln|almond|hazel)(?=\p{L})/iu;

/** "Maple syrup, to serve" without the serving. */
export const withoutHow = (text: string): string => ` ${text}`.replace(HOW, '').replace(/[\s,;]+$/, '').trim();

function justTheName(text: string): string {
  let name = text
    .replace(ALTERNATIVE, '')
    .replace(SIZE_OF_ONE, '')
    .replace(CUT, '')
    .replace(TWO_ADJECTIVES, '$1 ')
    .split(/[,;(–—]|\s-\s/)[0]
    .replace(HOW, '')
    .trim();
  for (let i = 0; i < 3; i += 1) {
    name = name
      .replace(new RegExp(String.raw`^${PARTICLE}(?:\s+|(?<=['’]))`, 'iu'), '')
      .replace(new RegExp(String.raw`^(?!petite?s? (?:pois|suisse|beurre|four|sal[ée]|lait|épeautre)|gros sel)${ADJECTIVE}(?![\p{L}])\.?\s+(?=\p{L})`, 'iu'), '');
  }
  return name.replace(/[\s:.–-]+$/u, '').trim();
}

/** "1 to 1½" keeps both ends here: a shopper needs the most, a cook wants to know. */
function saying(number: string, n: number, word: string): Said {
  const least = new RegExp(String.raw`^(.*[\d¼-¾⅐-⅞])\s*${TO}\s*[\d¼-¾⅐-⅞]`, 'iu').exec(number);
  const from = least && parseAmount(least[1], word);
  return { n, ...(from && from < n ? { from } : {}), word: word.replace(/\s+/g, ' ').trim() };
}

/** A name from the AI, without what it should have left behind. */
export function tidyName(raw: string): string {
  let name = tidyLine(raw).slice(0, 120).replace(TWO_ADJECTIVES, '$1 ');
  // Given back whole, amount and all.
  if (/^[\d¼-¾⅐-⅞]/u.test(name)) name = readLine(name).name;
  name = name.replace(HOW, '').trim() || name;
  // A bracket whose other half was deleted.
  if (!name.includes('(')) name = name.replace(/\)+$/, '').trim() || name;
  return name.replace(/[\s,;:]+$/u, '').slice(0, 60);
}

export function readLine(raw: string): Reading {
  const text = tidyLine(raw)
    .replace(/^[^\d:()]{3,40}:\s+(?=[\d¼-¾⅐-⅞])/u, '')
    // "Optional – 1 small onion"
    .replace(/^(?:optional(?:ly)?|eventuell|facultatif|opcional(?:mente)?|facoltativ[oi]|optioneel|eventueel|opcjonalnie)\s*[:–—-]\s+(?=[\p{L}\d])/iu, '');
  const none: Reading = { text, amount: null, said: [], measure: null, word: '', name: justTheName(text) || text };

  const little = A_LITTLE.exec(text);
  if (little) return { ...none, said: [{ n: null, word: little[0].replace(/\s+d(?:e|i|['’])\s*$/iu, '').trim() }], measure: MEASURES.get('pinch')!, word: little[0], name: justTheName(text.slice(little.index + little[0].length)) };

  const sized = PIECE_OF_SIZE.exec(text);
  if (sized) return { text, amount: 1, said: [], measure: MEASURES.get('piece')!, word: 'piece', name: justTheName(text.slice(sized[0].length)) };

  const lead = LEAD.exec(text);
  if (lead) {
    const rest = text.slice(lead[0].length);
    const unit = NOT_A_MEASURE.test(rest) ? null : AFTER.exec(rest);
    const word = unit?.[1] ?? '';
    let amount = parseAmount(lead[1], word);
    let measure = MEASURES.get(measureKey(word)) ?? null;
    const said = amount == null ? [] : [saying(lead[1], amount, word)];
    let left = rest.slice(unit?.[0].length ?? 0).replace(unit ? AGAIN : /^$/, '');
    const more = unit && PLUS.exec(left);
    if (more) {
      left = left.slice(more[0].length);
      const second = MEASURES.get(measureKey(more[2]));
      const extra = parseAmount(more[1], more[2]);
      if (extra != null) said.push(saying(more[1], extra, more[2]));
      // Cups and spoons add up. A cup and a pinch do not.
      if (amount != null && extra != null && measure && second?.kind === measure.kind) amount += (extra * second.each) / measure.each;
    }
    let name = justTheName(left);
    // "1 can" of nothing: the word was the thing itself.
    if (!name && word) {
      measure = null;
      name = justTheName(rest);
    }
    if (measure?.kind === 'part' && LEAF_OF.test(name)) name = justTheName(rest);
    if (!unit) name = justTheName(rest.replace(/^(?:[x×]\s+)?\([^)]*\)\s*/u, ''));
    if (amount != null && name) return { text, amount, said: measure ? said : [saying(lead[1], amount, '')], measure, word: measure ? word : '', name };
  }

  const vague = AFTER.exec(text);
  if (vague && MEASURES.get(measureKey(vague[1]))?.kind === 'vague') {
    const rest = AFTER.exec(text.slice(vague[0].length));
    const name = justTheName(text.slice(vague[0].length + (rest?.[0].length ?? 0)));
    if (name) return { ...none, said: [{ n: null, word: vague[1] }], measure: MEASURES.get('pinch')!, word: vague[1], name };
  }

  const trail = TRAIL.exec(text);
  if (trail && !ONLY_NUMBER_NAMES.test(trail[1]) && !/^0\d/.test(trail[2])) {
    const word = trail[4] ?? '';
    const amount = parseAmount(trail[2], word);
    const name = justTheName(trail[1]);
    if (amount != null && name) return { text, amount, said: [saying(trail[2], amount, word)], measure: MEASURES.get(measureKey(word)) ?? null, word, name };
  }
  return none;
}

/* ------------------------------------------------------ what it is made of */

/** What pours, for the times nobody said. */
const POURS = new RegExp(
  '(?:\\boils?|öl|huile|\\bolio|aceite|olie|olej|oleju|oliw[ay]|milk|milch|\\blait|\\blatte|leche|melk|mlek[oa]|' +
    'wine|wein|\\bvin|\\bvino|wijn|\\bwin[oa]|stock|broth|bouillon|brühe|\\bfond|brodo|caldo|buli?onu?|' +
    'vinegar|essig|vinaigre|aceto|vinagre|azijn|ocet|octu|juice|saft|\\bjus|succo|zumo|jugo|\\bsap|\\bsok|\\bsoku|' +
    'soy sauce|soja[- ]?(?:sauce|soße|saus)|sauce soja|salsa di soia|salsa de soja|sosu? sojow\\p{L}+|fish sauce|vissaus|' +
    'syrup|sirup|sirop|sciroppo|jarabe|syrop|rum|rhum|vodka|cognac|brandy|marsala|beer|bier|bière|birra|cerveza|' +
    'yogh?urts?|joghurt|yaourts?|yogure?s?|jogurtu?|curd|mayonn?aise|mayo|maionese|mayonesa|majonez|majonezu|cream|sahne|crème liquide|\\bpanna|\\bnata|kookroom|slagroom|water|wasser|\\beau|agua|acqua|wod[ay]|extract|extrakt|extrait)(?![\\p{L}])',
  'iu',
);

const MELTED = /(?<!\p{L})(?:melted|geschmolzen|zerlassen|flüssig|fondue?|fuso|derretid|gesmolten|roztopion|stopion)\p{L}*\s*(?:butter|boter|margarine|masł)|(?:beurre|burro|mantequilla|boter|masł[oa]) (?:fondu|fuso|derretid|roztopion|stopion)/iu;

/** Thick, whatever the AI says: nobody buys 30 ml of tomato paste. */
const THICK = /schmalz|ghee|tomatenmark|pur[ée]e|puree|\bpast[ae]\b|paste\b|con[cz]entr|koncentrat|erdnussbutter|peanut ?butter|pindakaas|smalec|smalc|\blard\b|saindoux|strutto|manteca/iu;

/** A stalk of these is the vegetable; a stalk of anything else is a bit of one. */
const STALK_IS_WHOLE = /lauch|porree|\bleeks?\b|poireau|puerro|\bporri?\b|\bprei\b|\bpor[ay]?\b|spargel|aspara|asperge|rhabarber|rhubarb|lemon ?grass|zitronengras|citronnelle|kiełbas/iu;
const STALK = /^(?:stalks?|stange[n]?|tiges?|gamb[oi]|tallos?|stengels?|łodyg[ai]|lask[ai])$/iu;
const STICK = /^sticks?$/i;
/** A yoghurt pot of flour is a way of measuring, not a pot to buy. */
const POT = /^(?:pots?|vasett[oi]|beker(?:s|tje)?|kub(?:ek|ki))$/iu;
const BULK = /sucre|farine|huile|fécule|maïzena|cacao|zucchero|farina|olio|fecola|suiker|bloem|cukru|mąki|oleju/iu;

/** "Une noix de beurre", "un filo d'olio": a little of it, whatever the number. */
const A_LITTLE =
  /(?<!\p{L})(?:(?:noix|noisette)s? de (?=beurre|margarine)|noc[ei] di (?=burro)|nuez de (?=mantequilla)|filet d(?:e |['’])(?=huile|vinaigre|citron|jus)|fil[oi] d(?:i |['’])(?=olio))/iu;

/** What the line itself says to buy, or null when it says no number. */
export function quantityOf(r: Reading, name = r.name, form = ''): Quantity | null {
  const stated = metricInLine(r.text);
  if (stated) return stated;
  if (r.measure?.kind === 'vague' || A_LITTLE.test(r.text)) return NOTHING;
  if (r.amount == null) return null;
  const m = r.measure;
  if (!m) return r.amount > 99 ? NOTHING : pieces(r.amount);
  if (m.kind === 'g') return weighed(r.amount * m.each);
  if (m.kind === 'spoon') {
    const said = String(form).toLowerCase();
    if (THICK.test(name)) return NOTHING;
    return said === 'liquid' || (said !== 'dry' && (POURS.test(name) || MELTED.test(r.text))) ? poured(r.amount * m.each) : NOTHING;
  }
  if (m.kind === 'part') {
    // An American stick of butter is a quarter of a pound.
    if (STICK.test(r.word) && /butter|margarine/i.test(name)) return weighed(r.amount * 113);
    if (STALK.test(r.word) && STALK_IS_WHOLE.test(r.text)) return pieces(r.amount);
    // The number counts what the name says. "Garlic, 3" would be three bulbs.
    return new RegExp(String.raw`(?<![\p{L}])${r.word}(?![\p{L}])`, 'iu').test(name) ? pieces(r.amount) : NOTHING;
  }
  if (POT.test(r.word) && BULK.test(name)) return NOTHING;
  return pieces(r.amount * m.each);
}

/** "Some", "a little": no amount for a cook either. */
const NO_AMOUNT = new Set(
  ('few couple little bit some etwas wenig bisschen paar einige peu quelques po qualche alcune alcuni poco unas unos algunas algunos ' +
    'beetje enkele trochę kilka odrobina').split(' '),
);
/** "2 pieces" says no more than "2". */
const JUST_PIECES = /^(?:pcs?|count|pieces?|stücke?|stk|st|pièces?|pezz[oi]|piezas?|unidad(?:es)?|uds?|stuks?|sztuk[ai]?|szt)$/iu;
const mentions = (name: string, word: string): boolean => new RegExp(String.raw`(?<![\p{L}])${word}(?![\p{L}])`, 'iu').test(name);

/**
 * What to tell the cook, where the amount to buy does not say it: spoons,
 * cloves, pinches, seven grams of yeast, half an onion.
 *
 * Null when there is nothing to add: "500 g" is the same in a shop and in a pan.
 */
export function saidOf(r: Reading, q: Quantity, name = r.name): Said[] | null {
  const weight = q.unit != null && q.unit !== 'pcs';
  const said = r.said.flatMap((s): Said[] => {
    const m = MEASURES.get(measureKey(s.word));
    if (m?.kind === 'vague') return NO_AMOUNT.has(measureKey(s.word)) ? [] : [s];
    if (m?.kind === 'g' || m?.kind === 'ml') return q.quantity == null ? [s] : [];
    // A spoon stays a spoon, whatever it weighs. A cup of milk is in millilitres already.
    if (m?.kind === 'spoon') return m.each <= 15 || !weight ? [s] : [];
    if (weight || (s.n ?? 0) > 99) return [];
    const word = !m || JUST_PIECES.test(s.word) || DOZEN.includes(measureKey(s.word)) || mentions(name, s.word) ? '' : s.word;
    return [{ ...s, n: m && DOZEN.includes(measureKey(s.word)) ? (s.n ?? 1) * 12 : s.n, word }];
  });
  // "2 garlic cloves" called "garlic": what was counted has to be said.
  if (said.length === 1 && said[0].word === '' && q.quantity == null) {
    const left = r.name.split(/\s+/).find((w) => !mentions(name, w) && MEASURES.get(measureKey(w))?.kind === 'part');
    if (left) return [{ ...said[0], word: left }];
  }
  const same = said.length === 1 && said[0].word === '' && said[0].n === q.quantity && said[0].from == null;
  const short = (n: number) => Math.round(n * 1000) / 1000;
  return said.length === 0 || same
    ? null
    : said.map((s) => ({ n: s.n == null ? null : short(s.n), ...(s.from == null ? {} : { from: short(s.from) }), word: s.word }));
}

/* ------------------------------------------------------- which shelf */

/**
 * What the line said about the thing that its name no longer does.
 *
 * "2 tins plum tomatoes" goes on the list as plum tomatoes, and the app looks
 * for those with the vegetables. A teaspoon of oregano is a jar, a bunch of it
 * is not, and by the time the app sees "oregano" both look the same.
 */
export type Shelf = 'tinned' | 'dried' | 'frozen';

const FROZEN = /(?<!\p{L})(?:frozen|tk|tiefgekühlt\p{L}*|tiefkühl\p{L}*|gefroren\p{L}*|surgelée?s?|congelad[oa]s?|surgelat[oaie]|diepvries\p{L}*|bevroren|mrożon\p{L}+)(?!\p{L})/iu;
const TINNED = /(?<!\p{L})(?:tinned|canned|aus der dose|aus dem glas|im glas|\(glas\)|jarred|from a jar|en bocal|in barattolo|en bote|uit een pot|ze słoika|en conserve|en boîte|in scatola|en lata|en conserva|uit blik|z puszki|w puszce|konserwow\p{L}+)(?!\p{L})/iu;
const DRIED =
  /(?<!\p{L})(?:dried|ground|powder(?:ed)?|getrocknet\p{L}*|gemahlen\p{L}*|\p{L}*pulver|séchée?s?|en poudre|moulue?s?|sec[oa]s?|molid[oa]s?|en polvo|secc[ohaie]+|macinat[oaie]|in polvere|gedroogde?|gemalen|\p{L}*poeder|suszon\p{L}+|mielon\p{L}+|w proszku)(?!\p{L})/iu;
/** Ground, and no spice. */
const MEAT = /meat|beef|pork|lamb|turkey|chicken|veal|fleisch|\bhack|viande|bœuf|boeuf|carne|manzo|maiale|ternera|cerdo|vlees|gehakt|mięs|wołow|wieprz|indyk|kurcz/iu;
const FRESH =
  /(?<!\p{L})(?:fresh(?:ly)?|chopped|minced|grated|sliced|leaves|zest|frisch\p{L}*|gehackt\p{L}*|gerieben\p{L}*|geschnitten\p{L}*|frais|fraîche?s?|haché\p{L}*|ciselé\p{L}*|râpé\p{L}*|fresc[oahi]s?|picad[oa]s?|rallad[oa]s?|tritat[oaie]|grattugiat[oaie]|vers\p{L}?|gehakt\p{L}*|geraspt\p{L}*|fijngesneden|śwież\p{L}+|posiekan\p{L}+|start\p{L}+|natk\p{L}+|natka)(?!\p{L})/iu;
/** In a jar when it comes by the spoon, in a bunch when it does not. */
const ALSO_A_SPICE =
  /^(?:oregano|orégano|origan|origano|thyme|thymian|thym|tomillo|timo|tijm|tymian(?:ek|ku)|rosemary|rosmarin|romarin|romero|rosmarino|rozemarijn|rozmaryn(?:u)?|basil|basilikum|basilic|albahaca|basilico|basilicum|bazyli[ai]|marjoram|majoran|marjolaine|mejorana|maggiorana|marjolein|majerane?ku?|majeranek|sage|salbei|sauge|salvia|salie|szałwi[ai]|dill|dillspitzen|coriander|koriander|coriandre|cilantro|coriandolo|kolendr[ay]|ginger|ingwer|gingembre|jengibre|zenzero|gember|imbiru?|tarragon|estragon|bohnenkraut|savory|mint|minze|menthe|menta|munt|mięt[ay]|chil+i(?:es)?|piment|peperoncino)$/iu;

/** The thing itself is fresh. "Freshly ground" is about the grinding. */
const IS_FRESH = /(?<!\p{L})(?:fresh|frische[rnms]?|frisch|frais|fraîches?|fraiches?|fresc[oaie]s?|freschi|fresche|verse?|śwież(?:y|a|e|ego|ej|ych))(?!\p{L})/iu;

export function shelfOf(r: Reading, name = r.name): Shelf | null {
  // "Fresh tomatoes (or 1 cup canned)": the tin is what somebody else may take.
  const whole = r.text.replace(ALTERNATIVE, '');
  // What comes before "fresh" still counts: "1 can tomatoes with fresh basil".
  const fresh = IS_FRESH.exec(whole);
  const text = fresh ? whole.slice(0, fresh.index) : whole;
  if (FROZEN.test(text)) return 'frozen';
  if (r.measure?.kind === 'tin' || TINNED.test(text)) return 'tinned';
  if (r.word.toLowerCase() === 'dose' && !/safran|saffron/i.test(name)) return 'tinned';
  if (DRIED.test(text) && !MEAT.test(text)) return 'dried';
  const spooned = (r.measure?.kind === 'spoon' && r.measure.each <= 15) || /^(?:pinch|prise|msp|pincée|pizzico|pizca|snufje|szczypta)/i.test(r.word);
  return spooned && ALSO_A_SPICE.test(name.trim()) && !FRESH.test(whole) ? 'dried' : null;
}

/* ------------------------------------------------- lines that are no thing */

const WATER =
  /^(?:(?:cold|warm|hot|boiling|lukewarm|tepid|iced?|tap|kalte[ns]?|warme[ns]?|heiße[ns]?|kochende[ns]?|lauwarme[ns]?|eau|froide|chaude|tiède|bouillante|agua|fría|caliente|tibia|hirviendo|acqua|fredda|calda|tiepida|bollente|koud|kokend|heet|lauw|zimn(?:a|ej)|ciepł(?:a|ej)|gorąc(?:a|ej)|letni(?:a|ej)|przegotowan(?:a|ej)|water|wasser|wod[ayęą]|ice|eis|eiswürfel|ice cubes|glaçons|hielo|ghiaccio|ijs|lód|lodu)\s*)+$/iu;
/** What the pasta was boiled in. Nobody buys that either. */
const FROM_THE_POT = new RegExp(
  '^(?:' +
    [
      String.raw`(?:(?:reserved|starchy|salted|hot|warm)\s+)*(?:(?:pasta|spaghetti|noodle|potato)\s+)?(?:cooking\s+)?water`,
      '(?:nudel|pasta|spaghetti|kartoffel)?(?:koch)?wasser',
      String.raw`eau de (?:la )?cuisson(?: des? .+)?`,
      String.raw`agua de (?:la )?cocci[oó]n(?: de .+)?`,
      String.raw`acqua di cottura(?: d.+)?`,
      '(?:pasta|kook|pastakook)(?:water|vocht)',
      String.raw`wod[ayęą] (?:z|po) (?:gotowania |gotowaniu )?makaron\p{L}+`,
    ].join('|') +
    ')$',
  'iu',
);
export const isWater = (name: string): boolean => WATER.test(name.trim()) || FROM_THE_POT.test(name.trim());

/** "For the sauce:", "Für den Teig:" — a title inside the list. */
export const isHeading = (line: string): boolean => /:\s*$/.test(line) && !/\d/.test(line);

/** What recipes list side by side on one line, in the app's languages. */
const SEASONING =
  /^(?:(?:freshly ground|ground|sea|fine|black|white|schwarzer|weißer|frisch gemahlener|noir|zwarte|czarny|nero|negra|fleur de)\s+)*(?:salt|pepper|sugar|nutmeg|oil|olive oil|salz|pfeffer|zucker|öl|muskat(?:nuss)?|sel|poivre|sucre|muscade|huile(?: d['’]olive)?|sale|pepe|zucchero|olio|noce moscata|sal|pimienta|aceite|azúcar|canela|nuez moscada|zout|peper|suiker|nootmuskaat|olie|sól|pieprz|cukier|olej|gałka muszkatołowa)(?:\s+(?:noir|nero|negra|czarny|du moulin|moulu|fino|fin))?$/iu;

/**
 * "Salz, Pfeffer", "olio, sale e pepe" is so many things on a shopping list.
 * "Tomatoes, chopped" is one thing and its cut, so every part has to be one of
 * the few that are listed like this.
 */
export function seasonings(name: string): string[] | null {
  const parts = name
    .replace(HOW, '')
    .split(/\s*[,&+/]\s*|\s+(?:and|und|et|y|e|en|i|oraz)\s+/iu)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 1 && parts.every((p) => SEASONING.test(p)) ? parts : null;
}
