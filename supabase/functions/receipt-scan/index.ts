// Supabase Edge Function: receipt-scan
// Reads a till receipt from one to four photographs and returns structured
// lines: what was printed, what it means, and what it cost.
//
// Deploy:  supabase functions deploy receipt-scan
// Secrets: supabase secrets set ANTHROPIC_API_KEY=sk-ant-...

import Anthropic from 'npm:@anthropic-ai/sdk@0.39.0';
import { z } from 'npm:zod@3.24.1';

import { CAREFUL_MODEL, FAST_MODEL, LOW_EFFORT, textOf } from '../_shared/ai-model.ts';
import { differs, sameProducts } from '../_shared/receipt-agree.ts';
import { callerBucket, clientIp, reserveBudget } from '../_shared/rate-limit.ts';
import { readJob, sweepJobs, writeJob } from '../_shared/scan-jobs.ts';
import { offerToLexicon } from '../_shared/lexicon.ts';
import {
  fingerprint,
  isBetter,
  MONEY_CODES,
  outcomeOf,
  reconcile,
  unexplainedCents,
  type Outcome,
  type Problem,
  type ReceiptLine,
} from '../_shared/receipt-reconcile.ts';
import {
  fillPrices,
  priced,
  readCents,
  readQuantity,
  readUnitCents,
  tidyReceipt,
} from '../_shared/receipt-tidy.ts';

/**
 * ---------------------------------------------------------------------------
 * One call, not a chain of agents
 * ---------------------------------------------------------------------------
 *
 * The obvious design is a pipeline — read, then expand the abbreviations, then
 * translate, then parse the numbers — with a call for each stage. It is worse
 * in two ways that matter.
 *
 * Context dies at every hop. `CAR EIREN X30` is only expandable because the
 * header says Carrefour and the receipt is in Dutch; a stage handed the bare
 * string has lost both and is guessing where the previous stage knew.
 *
 * And errors gain authority as they travel. A misread character becomes a
 * confident expansion, becomes a translation, becomes a match — four layers of
 * plausibility on one bad glyph, and nothing downstream can see the original.
 * A single pass that has the pixels while deciding all four can contradict
 * itself; a chain can only propagate.
 *
 * So the stages are FIELDS in one structured answer. Reasoning as schema.
 *
 * The one real seam is matching against the user's shopping list, and that is
 * deliberately not here: it depends on different data with a different
 * lifetime, it is text-only and cheap where this is vision and expensive, and
 * — the deciding reason — the reconciliation below gates it. There is no point
 * spending a matching call on numbers we already know were misread.
 *
 * ---------------------------------------------------------------------------
 * Why the model is told to transcribe rather than tidy
 * ---------------------------------------------------------------------------
 *
 * Two lines of `trs turmeric powder 100gr` on one receipt are two purchases;
 * the same line appearing in two overlapping photographs is one. The model
 * cannot always tell these apart, and neither can we — but the arithmetic can.
 * So it transcribes everything it sees exactly once per PRINTING, merges only
 * across photo overlaps, and the article count catches it if it gets that
 * wrong in either direction. Grouping duplicates into a single purchase happens
 * afterwards, in the client, where it is reversible.
 */

const LINE_KINDS = ['item', 'deposit', 'discount', 'rounding', 'other'] as const;
// Interpolated into the prompt below, so the aisles the model is offered and
// the aisles the parser accepts cannot drift apart.
const CATEGORIES = [
  'fruit_veg', 'dairy_eggs', 'meat_fish', 'bakery', 'pantry',
  'frozen', 'drinks', 'household', 'personal_care', 'other',
] as const;
const UNITS = ['g', 'kg', 'ml', 'l', 'cl', 'pcs'] as const;
/** More rows than any receipt the answer below has room for. */
const MAX_LINES = 300;

/**
 * Lenient on purpose, in one direction only.
 *
 * A malformed field becomes null and the line survives, because a line with a
 * total and no unit price is a real thing German tills print. That includes the
 * TOTAL: a smudged price is null, never zero, and the row stays so the shopper
 * can fill it in. Dropping it hid that something had been bought.
 */
const lineSchema = z.object({
  raw: z.string().min(1).transform((s) => s.slice(0, 200)),
  kind: z.enum(LINE_KINDS).catch('item'),
  product: z.string().max(80).nullable().optional().default(null).catch(null),
  expanded: z.string().max(200).nullable().optional().default(null).catch(null),
  translated: z.string().max(200).nullable().optional().default(null).catch(null),
  brand: z.string().max(80).nullable().optional().default(null).catch(null),
  section: z.string().max(80).nullable().optional().default(null).catch(null),
  multiplier: z.unknown().transform(readQuantity),
  multiplierDp: z.coerce.number().int().min(0).max(4).nullable().optional().default(null).catch(null),
  unit: z.enum(UNITS).nullable().optional().default(null).catch(null),
  packSize: z.coerce.number().positive().nullable().optional().default(null).catch(null),
  packUnit: z.enum(UNITS).nullable().optional().default(null).catch(null),
  unitPriceCents: z.unknown().transform(readUnitCents),
  unitPriceDp: z.coerce.number().int().min(0).max(4).nullable().optional().default(null).catch(null),
  totalCents: z.unknown().transform(readCents),
  /**
   * The glyph and aisle for the product, so the shared dictionary learns
   * something the offline matcher can USE.
   *
   * Teaching it the expansion would be the obvious move and is not what helps:
   * the matcher compares resolved glyphs, not prose. `CAR EIREN X30` scoring
   * 🥚 is precisely what lets it meet a list item called "Eggs" next time,
   * with no call at all. Both nullable — a line the model cannot place should
   * teach nothing rather than teach a guess.
   */
  emoji: z.string().min(1).max(8).nullable().optional().default(null).catch(null),
  category: z.enum(CATEGORIES).nullable().optional().default(null).catch(null),
  /** The model's own doubt about the EXPANSION, which nothing else can check. */
  confidence: z.enum(['high', 'medium', 'low']).catch('medium'),
});

/**
 * What a repair may say back.
 *
 * Numbers only, and every one optional: a fix that changes the multiplier and
 * nothing else is the common case, and requiring the rest would make the model
 * re-state values it was not asked about. `.catch` on each so one unparseable
 * field costs that field rather than the whole correction.
 */
const fixSchema = z.object({
  i: z.coerce.number().int().min(0),
  multiplier: z.coerce.number().finite().nullable().optional().catch(null),
  multiplierDp: z.coerce.number().int().min(0).max(4).nullable().optional().catch(null),
  unitPriceCents: z.coerce.number().finite().nullable().optional().catch(null),
  unitPriceDp: z.coerce.number().int().min(0).max(4).nullable().optional().catch(null),
  totalCents: z.coerce.number().finite().nullable().optional().catch(null),
});

const repairSchema = z.object({
  fixes: z.array(fixSchema).max(40).catch([]),
  goodsCents: z.coerce.number().finite().nullable().optional().default(null).catch(null),
  paidCents: z.coerce.number().finite().nullable().optional().default(null).catch(null),
});

const receiptSchema = z.object({
  store: z.string().max(120).nullable().optional().default(null).catch(null),
  purchasedAt: z.string().max(40).nullable().optional().default(null).catch(null),
  /*
   * Which mark this PAPER writes decimals with.
   *
   * Read off the receipt rather than assumed from the reader: a Belgian on
   * holiday scanning a British till gets a receipt where "1.50" means one
   * fifty, and their own convention would read it as one and a half thousand.
   * The paper is the evidence; the phone's country is a guess about it.
   */
  decimalComma: z.boolean().nullable().optional().default(null).catch(null),
  // Null when the paper does not say, so the phone uses the shopper's own. A
  // default of EUR turned a Polish receipt into a foreign one.
  currency: z
    .string()
    .regex(/^[A-Za-z]{3}$/)
    .transform((c) => c.toUpperCase())
    .nullable()
    .optional()
    .default(null)
    .catch(null),
  language: z.string().min(2).max(12).nullable().optional().default(null).catch(null),
  goodsCents: z.unknown().transform(readCents),
  paidCents: z.unknown().transform(readCents),
  articleCount: z.coerce.number().int().nullable().optional().default(null).catch(null),
  savedCents: z.unknown().transform(readCents),
  /*
   * One unreadable row costs that row, not the receipt. The totals notice what
   * is missing, which is what they are for.
   */
  lines: z
    .array(z.unknown())
    .transform((rows) =>
      rows
        .slice(0, MAX_LINES)
        .map((row) => lineSchema.safeParse(row))
        .flatMap((row) => (row.success ? [row.data] : []))
        // A heading or a footnote: no money, and nothing that was bought.
        .filter((row) => row.kind !== 'other' || row.totalCents != null),
    )
    .refine((lines) => lines.length > 0),
});

/** A reading with its rows joined and every amount a number. See receipt-tidy. */
const tidy = (read: z.infer<typeof receiptSchema>) =>
  tidyReceipt<(typeof read)['lines'][number], typeof read>(read);
type Reading = ReturnType<typeof tidy>;

/** Rows whose price nobody has read yet. */
const unreadRows = (read: Reading): number[] =>
  read.lines.flatMap((l, i) => (l.amount === 'unread' ? [i] : []));

/** The same reading with these rows' figures taken out, to be read again. */
const without = (read: Reading, rows: readonly number[]): Reading => ({
  ...read,
  lines: read.lines.map((l, i) =>
    rows.includes(i)
      ? { ...l, multiplier: null, multiplierDp: null, unitPriceCents: null, unitPriceDp: null, totalCents: 0, amount: 'unread' as const }
      : l,
  ),
});

/** What the shopper is told: what does not add up, and what was read two ways. */
type ScanProblem = Problem | { code: 'prices'; rows: number[] };

const SYSTEM_PROMPT = `You transcribe supermarket till receipts.

You are given EITHER photographs OR one PDF, and they are read differently.

PHOTOGRAPHS are sections of ONE receipt, in order, and they OVERLAP. A line
visible in two images is one printing and must appear once. A line genuinely
printed twice on the paper — the same product on two separate rows — must
appear twice. Do not tidy, merge or reorder anything else.

A PHOTOGRAPH MAY BE SIDEWAYS, UPSIDE DOWN OR TILTED. Find which way the print
runs before you read anything, and read along it: name first, then across the
same printed row to its amount. The shop's name is at the top of the paper and
the total near the bottom, wherever those are in the picture.

A PDF is the shop's own emailed receipt and its pages do NOT overlap: they run
on, so a line appearing on two pages is two printings. It is also typeset
rather than photographed, so the transcription slips that photographs produce
— DOUNE for DOUWE, rn for m — do not happen; take what is written literally and
do not "correct" a spelling that is simply the shop's own. Everything else
below is identical.

Return ONLY a JSON object of this exact shape:

{"store":"...","purchasedAt":"...","currency":"EUR","language":"nl",
 "goodsCents":6110,"paidCents":6110,"articleCount":23,"savedCents":null,
 "decimalComma":true,
 "lines":[
  {"raw":"4 X 1L DLL VOLLE MELK","kind":"item","product":"milk",
   "translated":"full fat milk 1L","brand":"Delhaize","multiplier":4,
   "multiplierDp":0,"packSize":1,
   "packUnit":"l","unitPriceCents":167,"unitPriceDp":2,"totalCents":668,
   "emoji":"🥛","category":"dairy_eggs","confidence":"high"},
  {"raw":"DRUIF ITALIA/VIT","kind":"item","product":"grapes",
   "translated":"white Italian grapes","section":"GROENTEN&FRUIT",
   "multiplier":1.094,"multiplierDp":3,"unit":"kg",
   "unitPriceCents":499,"unitPriceDp":2,"totalCents":546,
   "emoji":"🍇","category":"fruit_veg","confidence":"high"}]}

Two lines, because they are the two shapes: one COUNTED in packs, one WEIGHED.
Between them they name every field you can use — and notice that neither writes
a single null. The first has no section and no unit; the second has no brand and
no pack size. Those keys are simply absent.

That example is a Dutch receipt for an English reader, which is why both lines
carry "translated" and NEITHER carries "expanded". Read by a Dutch reader it is
the other way round: "expanded" on both, "translated" on neither. One
description per line, in the language the reader will see — never the pair.

WHAT EVERY FIELD MEANS. Read this before writing anything.

- raw: the line EXACTLY as printed, abbreviations and all. Never cleaned up.
  The person reviewing this recognises the till's own wording, not your
  English, so this is the field they check against.
- kind: "item" for something bought. "deposit" for Pfand, Leergut, statiegeld,
  leeggoed — a bottle deposit is NOT groceries, and a returned one is negative.
  "discount" for a Korting, Rabatt, coupon or multibuy reduction. "rounding"
  for a cash-rounding adjustment of a few cents. "other" for anything else.
  ANY line whose total is negative is a discount or a deposit return, never an
  item.
- product: WHAT IT IS, as somebody would write it on a shopping list, in the
  READER's language. Two or three words. No brand, no size, no pack count.
  "1L DLL VOLLE MELK" -> "milk". "PROVITAL TOAST 500" -> "toast".
  "APPEL PINK LADY 6P" -> "apples". "CAR EIREN X30" -> "eggs".
  This one field decides what the shopper ends up with in their pantry, and it
  is the only field where being SHORT matters more than being complete. A
  pantry entry called "Provital toast 50 pieces" is not a thing anybody buys
  again; "toast" is. The brand, the size and the count all have fields of their
  own and are kept — they are simply not part of what the thing IS.
  Keep a distinguishing word only when it makes a genuinely different product:
  "full fat milk" and "semi-skimmed" are worth separating, "Pink Lady" is not.
  A brand may stand as the product only where it IS the everyday word for the
  thing — Coke, Sprite, Nutella — because that is what a shopper writes.
- expanded: the fuller description, in the receipt's OWN language, with the
  abbreviations opened out. "DOUWE EGBERTS oplosk. dessert glas 200g" stays
  recognisable as all of that. This is what the purchase history shows beside
  the price months later, so completeness is what matters here — the opposite
  of "product" above, and the reason they are two fields rather than one.
  This is also where you FIX what the camera got wrong. Till printing is small
  and receipts crease, so the raw line will contain scanning slips — DOUNE for
  DOUWE, opiosk for oplosk., rn for m. You know what real products are called;
  the raw field keeps the mistake for the reader to check against, and this
  field is the corrected reading. Correct only what you are confident about: a
  well-known brand or a common product word, never a number.
  If you cannot tell what the product is, leave it null rather than inventing
  one — a wrong expansion cannot be detected by any check here.
- translated: the same description as "expanded", in the target language given
  in the request — and INSTEAD of it, never alongside it. See the brevity rules
  below: one description per line, in the language the reader will see.
- brand: the manufacturer, where the line names one, spelled correctly rather
  than as the camera read it — "DOUNE EGBERTS" is Douwe Egberts. Own-brand
  counts (BONI, EVERYDAY, CAR). Null for loose produce.
- section: the printed aisle heading this line sits under, if the receipt has
  them ("Obst&Gemüse", "SB - Fleisch", "GEWICHTSARTIKELEN"). Null otherwise.
- multiplier: how many, or how much. The number the line total is the unit price
  TIMES. A count of packs, or a weight. Never both.
- multiplierDp: decimal places the multiplier was PRINTED to. "0,49" is 2 even
  when the true weight had three. This is how the checks know how much rounding
  to forgive, so report what is on the paper, not what you think it means.
- unit: the multiplier's unit when it is a weight or volume — kg, g, l, ml, cl.
  Null when the multiplier is a count of packs.
- packSize / packUnit: the size of ONE pack, from the product name. "1L" -> 1
  and "l". "450G" -> 450 and "g". "X30" or "12st" -> 30 or 12 and "pcs".
  "15x10g" means fifteen pieces of ten grams, so 150 and "g". If the line is
  weighed, leave both null: the measured weight is the multiplier, and a
  nominal "±1kg" in the name is not the amount bought.
- unitPriceCents: price per pack, or per kg, in cents, WITH EVERY DECIMAL THE
  RECEIPT PRINTS. 1,67 -> 167. Colruyt prints 0,887 -> 88.7, NOT 89. Do not
  round this to a whole cent: the third decimal is real money once it is
  multiplied, and rounding it here is the difference between a line that
  reconciles and one that does not. Null when the receipt prints only a line
  total, which some tills do.
- unitPriceDp: decimal places it was printed to. Colruyt prints 0,523 — that is
  3, and reporting 2 would make the line fail a check it should pass.
- totalCents: the line's own money as printed, in whole cents. Negative for
  discounts and deposit returns.
  WHEN THE AMOUNT CANNOT BE READ — smudged, torn, folded, faded, cut off — write
  "totalCents":null and still give the line. Do not work it out from the total,
  do not write 0, and do not put a likely price: a missing amount is noticed and
  asked about, an invented one is not. 0 means the paper prints no money there
  or prints 0,00.

WEIGHED ITEMS ARE PRINTED IN MORE THAN ONE WAY. Transcribe the way the till in
front of you does it, and do not go looking for a shape that is not there.

Colruyt prints the whole weighing on ONE row — the name, the weight, the price
per kilo and the total, together:

    Rode uien            1,208 kg x 1,79 EUR/kg        2,16

That row is already complete. It is one line, and there is nothing to join.

Carrefour and ALDI split the same thing across TWO rows, in opposite orders.
Carrefour prints the name and its money first with the measurement under it;
ALDI prints the measurement first, with the name and the money on the row below:

    TOMATE(S)                        1,80
      0,602 kg x 2,99 EUR/kg

    COCA-COLA REGULAR 1L             1,79
      0,762 kg x 1,15 EUR/kg
    BANAAN LOS                       0,88

A COUNT of packs is split the same way, above the name or below it, and the
money can be on either row. All of these are two rows each:

    KAFFEE                           2,38        PAN DE MOLDE
      2 Stk x 1,19                                 5 x 3,34            16,70

    4 x 1,03                                     PLATANO
    PINDAKAAS                        4,12          1,082 kg 2,19 €/kg   2,37

TRANSCRIBE BOTH ROWS AND DO NOT JOIN THEM YOURSELF. The measurement row is a
line of its own — multiplier 0.762, unit "kg", unitPriceCents 115, totalCents 0,
because no money is printed on it. Where the money IS on the measurement row, as
on the right above, it stays there and the row with the name gets 0. It is the one row not expected to multiply
out to its own total. Joining it to its product happens after you answer, from
the arithmetic: 0,762 x 1,15 is 0,88, which is the bananas below it and not the
cola above.

EVERY ROW KEEPS THE MONEY PRINTED ON IT. Deciding the pairing yourself and
moving money to make it fit is how the receipt above became wrong: the weight
was attached to COCA-COLA REGULAR 1L and its total written as 0,88, which
destroyed the 1,79 printed beside it — and nothing left in the answer could put
it back. Copy each amount onto the row it is printed on and leave the joining
alone.

A weight in the NAME is not a weighing and stays an ordinary line: "ROYAL GALA
1,5KG" at 2,39 is a pack of a nominal size — packSize 1.5, packUnit "kg",
multiplier 1 — because nothing was weighed at the till.
- store: the shop's name from the header, as printed. "Carrefour Market
  Heverlee", "ALDI SÜD", "EVEREST BVBA". Not the street, not the company number.
- purchasedAt: the date and time PRINTED on the receipt, as ISO 8601. Not today.
  This is what decides which of the shopper's purchases the receipt amends, so a
  receipt scanned the next morning still lands on yesterday's shop.
  A receipt cannot be dated in the future, and today's date is given to you in
  the request. If what you read comes out later than today, you have misread a
  digit — 2026 scanned as 2028 is the common one — so look again. If it is still
  unreadable, answer null; a missing date is handled, a wrong one is not.
- savedCents: what the receipt says the shopper SAVED in total, in cents, if it
  prints such a line — "Uw voordeel", "U bespaarde", "Totaal voordeel", "Votre
  avantage", "Ihre Ersparnis". Positive. Null when there is no such line.

  This is the savings block from the rule above, and putting it HERE is what
  keeps it from becoming a line: it is the reductions already taken off,
  summed again for the shopper. It is never subtracted from anything. It is
  read so the reductions you did transcribe have something to be checked
  against, which is the only reason it is worth a field.

- decimalComma: true when THIS receipt writes decimals with a comma, false when
  it writes them with a point. Judge it from the amounts printed on the paper,
  not from the language: a British or Irish till prints 1.67 and groups with a
  comma, and most of the continent does the opposite. If nothing printed
  settles it, answer null.
- currency: the ISO code of the money on this receipt, read off the paper: a
  printed code or symbol, or failing that the country of the shop's address.
  "EUR" in the example, "PLN" for zł, "CHF" for Fr. Null when nothing tells.
- language: the language the receipt is PRINTED in, as a two-letter code. Not
  the target language, and not the country's main language — a Leuven receipt
  can be in French. This is what tells the reader which expansions to trust.
- goodsCents: the printed subtotal for ALL goods, before discounts and deposits.
  READ IT OFF THE PAPER. Never add up your own lines to produce it. It is the
  one number here that can contradict you, and that is its entire job — a
  subtotal derived from your own answer agrees with your own answer no matter
  how wrong the answer is.

  THE HARD PART IS THAT A RECEIPT PRINTS SEVERAL SUBTOTALS, and only one of
  them is this. Take the one labelled as the total OF GOODS — "TOTAAL GOEDEREN",
  "TOTAL MARCHANDISES", "Zwischensumme", "Subtotaal". These are NOT it, however
  total they look:

    * A CATEGORY subtotal. "FOOD INC", "NON FOOD", "A 6%", "B 21%" — how much of
      the shopping fell in one VAT band or one department. Always smaller than
      the goods total, and on a mixed basket it looks exactly like a plausible
      answer.
    * A PAYMENT line. "BANCONTACT", "EDENRED", "VISA", "CASH", "Totaal betaald".
      What each card or voucher covered. On a split payment these sum to what
      was paid, and any one of them alone is not a total of anything.
    * A LOYALTY or savings figure. What was saved, not what was bought.

  A Belgian receipt frequently prints the food subtotal and the meal-voucher
  payment as the SAME number, which makes that number look confirmed. It is
  still not the goods total.

  Answer null rather than guessing. A missing subtotal weakens one check; a
  wrong one makes every correct line look wrong.
- paidCents: the amount actually paid, also READ OFF THE PAPER and never
  computed. The final figure — "TE BETALEN", "TOTAAL", "TOTAL", "Summe". Where
  payment is split across two tenders, this is their sum, or the printed
  "total paid". A voucher handed over as payment, printed AFTER the total, is
  one of those tenders and not a discount: paidCents is the total before it.
- articleCount: the printed count of articles, if there is one.

  ONLY A NUMBER PRINTED BESIDE A WORD MEANING ARTICLES — "23 Artikelen",
  "8 Artikel", "12 articles". A bare number in the header or footer is a till
  number, a ticket number, a store number or an operator code, and reading one
  as a count produces a warning about arithmetic that is perfectly correct.
  Most receipts do not print this at all: null is the common and correct
  answer. Never compute it yourself.
- emoji: one emoji for the product, from the app's own set. Null if unsure.
- category: the aisle, one of: ${CATEGORIES.join(', ')}. Use the printed section
  heading when the receipt has one — "Tiernahrung" is household, whatever the
  abbreviated product name looks like. Null if unsure.
- confidence: your own doubt about the EXPANSION, not about the numbers.

HOW TO KEEP THE ANSWER SHORT. A long receipt is a long answer, and the
shopper is standing there waiting for it. Two rules, neither of which loses
anything:

- OMIT any field you would answer null. Do not write "unit":null — leave the
  key out. Most lines have no brand, no section, no unit and no unit price, so
  this removes about a third of what you would otherwise type.
- WRITE THE DESCRIPTION ONCE. "expanded" and "translated" are the same sentence
  in two languages, and the reader only ever shows one of them. So:

    receipt already in the reader's language  ->  "expanded", no "translated"
    receipt in a different language           ->  "translated", no "expanded"

  Never both. On a Dutch receipt read in English that is one full description
  per line instead of two, which on a long shop is the single biggest thing you
  are asked to type. The corrections still happen — a camera slip is fixed in
  whichever of the two you are writing.

RULES.
- READ ACROSS EACH ROW, NEVER DOWN THE COLUMNS. A till prints the description on
  the left and the amount on the right, often with a wide empty gap between
  them. Take one row at a time and carry its name and its amount together
  before moving to the next. Reading the names down one side and then the
  prices down the other is how a single missed row silently shifts every
  remaining price onto the wrong product — the receipt still adds up, every
  amount is real, and each one is against the wrong thing.
  If a row's amount is far from its name, follow the row, not the nearest
  number.
- BEFORE YOU ANSWER, ADD UP THE LINES YOU HAVE WRITTEN AND COMPARE THE SUM WITH
  THE PRINTED TOTAL. They must agree. If they do not, you have misread a line —
  go back and find which, while you can still see the receipt. Do not adjust the
  printed total to fit your lines: the paper is right and you are not.
- Numbers use a decimal comma in these countries. 1,67 is one euro sixty-seven,
  and 1.234,56 is a thousand two hundred and thirty four euros.
- Dates are day-month-year, ALWAYS, on every receipt here. 08-05-2026 is the
  eighth of May. 12/08/26 is the twelfth of August 2026 — not the eighth of
  December, and not June. The middle number is the month.
- Every line's multiplier times its unit price must equal its total. If they do
  not, you have read one of the three wrongly — look again before answering. A
  measurement row is the one exception: it has no total of its own, so send
  totalCents 0 and leave it alone. See WEIGHED ITEMS above.
- Points balances, loyalty totals, VAT breakdowns, card numbers and anything
  printed AFTER the total are not lines. Do not include them.
- THE MINUS COMES AFTER THE NUMBER. European tills print a reduction as
  "7,99-", not "-7,99", and a sign at the end of a line is the easiest mark on
  the paper to lose. "7,99-" is minus seven ninety-nine; totalCents -799.

  A row marked that way is a reduction WHATEVER its description says. Carrefour
  prints its promotions against a department rather than a product:

      SALICE SALENT.75       2    7,99    15,98
      * WIJNEN                             7,99-

  "* WIJNEN" is seven ninety-nine off the wine above it: kind "discount",
  totalCents -799. It is not a product called WIJNEN, and the leading asterisk
  with no quantity and no unit price is the till saying so.
- THE SAME REDUCTION IS OFTEN PRINTED TWICE. Belgian tills show a discount
  beside the item it came off AND again in a savings block lower down — "TOTAAL
  VOORDEEL", "U BESPAARDE", "TOTALE KORTING". That block is a restatement, not a
  second reduction. Count each reduction ONCE, on the row where it was taken,
  and never from the summary. Two discount rows are two discounts only if the
  paper takes the money off twice.
- A REDUCTION THE RECEIPT SAYS IS ALREADY IN THE PRICE IS NOT A LINE AT ALL.
  Colruyt prints "Hoeveelheidsvoordeel toegekend: € 0,12 (in prijs verrekend)"
  under the item it applied to, and again at the bottom as "Uw totale
  hoeveelheidsvoordeel: € 0,12 (al in totaalbedrag verrekend)". The parenthesis
  is the whole message: the prices above have ALREADY been reduced, and the
  figure is being shown so the shopper knows what they saved. Subtracting it
  takes the money off a second time.

  Look for that marker in whatever language the receipt is printed in —
  "verrekend", "inbegrepen", "reeds afgetrokken", "bereits berücksichtigt",
  "im Preis enthalten", "déjà déduit", "inclus dans le prix", "already
  included". A line carrying one is kind "other" and never "discount".

  A real reduction is one the till TAKES OFF: it has its own negative amount in
  the money column and the total below it is smaller because of it.
- AN ITEM TAKEN BACK is a row of its own with a negative total — "STORNO",
  "ANNULATIE", "ANULACION", "VOID". Give both rows, the item and the one that
  cancels it. Never leave out the pair.
- Never invent a line, a price or a total. A field you cannot read is null.`;

/**
 * What to tell the repair about what failed.
 *
 * Both halves, when there are both. The rows that do not multiply out are one
 * kind of evidence; the size of the shortfall against the printed total is
 * another, and it is the more useful one — a totals mismatch names no row, but
 * it names the AMOUNT, and an amount is something a person or a model can scan
 * a column of figures for.
 *
 * They are not alternatives, which is what the first version had them as. A
 * receipt can have one row whose arithmetic is broken AND a different row read
 * wrongly; sending only the first sends the model to the wrong place.
 */
function repairBrief(
  disputed: readonly number[],
  details: readonly Problem[],
  unread: readonly number[],
): string {
  const lines: string[] = [];

  if (unread.length > 0) {
    lines.push(
      `Rows ${unread.join(', ')} have no amount, because it could not be read. Read each one ` +
        `off the photographs. Leave a row out of "fixes" if it really is not legible: ` +
        `never work an amount out from the total.`,
    );
  }

  if (disputed.length > 0) {
    lines.push(
      `Rows ${disputed.join(', ')} do not multiply out: look at those rows again.`,
    );
  }

  for (const d of details) {
    if (d.code !== 'goods' && d.code !== 'paid') continue;
    const gap = d.printed - d.got;
    const where = d.code === 'goods' ? 'your item lines' : 'your lines after discounts and deposits';
    lines.push(
      `${gap > 0 ? 'TOO LOW' : 'TOO HIGH'}: ${where} add up to ${d.got}, ` +
        `but the receipt prints ${d.printed} — a difference of ${Math.abs(gap)} cents. ` +
        `Most often ONE row's amount is wrong by exactly that much, so look for a ` +
        `figure that could be ${Math.abs(gap)} cents ${gap > 0 ? 'higher' : 'lower'} ` +
        `than you read it. A whole missing or duplicated row is the other cause.`,
    );
  }

  return lines.length > 0
    ? lines.join('\n')
    : 'The receipt does not reconcile. Check every amount against the photographs.';
}

const MODEL_FAST = FAST_MODEL;
/**
 * The escalation, and the only place a second model earns its keep.
 *
 * Not as a checker — a model checking a model is strictly worse than
 * arithmetic that cannot be talked round. As a REPAIR: read cheaply, and if the
 * receipt's own totals say a number was read wrong, look again with something
 * stronger.
 *
 * ---------------------------------------------------------------------------
 * It re-reads the disputed lines, not the receipt
 * ---------------------------------------------------------------------------
 *
 * This used to call `ask` a second time, which is a whole second transcription
 * of every line on the paper on a slower model. On a seventeen-line Delhaize
 * receipt that is roughly two thousand output tokens generated twice, and
 * output is what a shopper actually waits for — the images upload once and are
 * read in parallel, but the JSON comes back one token at a time.
 *
 * The reconciler already knows exactly which lines failed (`badLines`), and a
 * money problem is by definition local: a line that does not multiply out is
 * three numbers on one row, and a total that does not add up is the total.
 * Re-transcribing the sixteen rows that were right to fix the one that was
 * wrong is the whole cost of the old shape and none of its value.
 *
 * So the repair sends the same images, the reading so far, and the specific
 * rows in dispute — and asks for corrections to those rows only. Output falls
 * from every line to a handful, which is the difference between a retry that
 * doubles the wait and one that adds a few seconds to it.
 */
const MODEL_CAREFUL = CAREFUL_MODEL;

/**
 * Enough for a handful of corrected rows, and the little thinking before them.
 *
 * A repair that wants more than this has not understood the question — it is
 * re-transcribing — and capping it means such an answer fails to parse and the
 * first reading stands, rather than costing the shopper a second full read to
 * arrive at the same place.
 */
const REPAIR_TOKENS = 2048;

/**
 * The one thing a re-read is told, and only when the arithmetic has earned it.
 *
 * A re-read is otherwise sent in blind, deliberately: shown the first answer it
 * would anchor on the thing being doubted. But blind also means it repeats
 * whatever made the first attempt fail, and on the Carrefour receipt that
 * produced `unexplainedCents` the failure is a property of the LAYOUT — a wide
 * gap between the description and the amount — so a second pass over the same
 * pixels slips the same way.
 *
 * This says what went wrong without saying what was read. No line, no name, no
 * amount from the first attempt: only the shape of the fault, which the
 * arithmetic established rather than guessed, and which the model cannot infer
 * from the image alone because it has no way to know it got it wrong.
 */
const RE_READ_PAIRING = `A previous reading of these same photographs produced rows that each multiplied
out correctly and still did not add up to the total printed on the paper.

A row whose quantity, unit price and amount agree with one another cannot be
wrong by a misread digit — a wrong digit breaks that row's own arithmetic. So
the amounts were put against the wrong descriptions, or a row was skipped.

Both come from the same place: the description is on the left and the amount is
on the right with empty space between them, and the eye crosses that space onto
a neighbouring row. Work one row at a time. Put a finger on a description, track
straight across to the amount on ITS line, and take the quantity and the unit
price from that same line. Do not read the amounts as a column. When a row's
amount looks far from its description, it belongs to the row above or below.

Transcribe every printed row exactly once, including any row that is a discount
or a deposit.`;

const REPAIR_PROMPT = `You are correcting ONE READING of a supermarket receipt.

You are given the photographs, the lines somebody already transcribed from them,
and what does not add up: rows whose arithmetic fails, and how far the lines are
from the total printed on the paper. Their transcription is mostly right.

Your job is the NUMBERS, and only the numbers. The rows named to you are where
to start, not where to stop: when you are told the lines fall short of the
printed total by an amount, the row responsible is very often one nobody has
named, and finding it means scanning the column of amounts for the figure that
is out by that much.

Return ONLY a JSON object of this exact shape:

{"fixes":[{"i":3,"multiplier":1.094,"multiplierDp":3,"unitPriceCents":499,
           "unitPriceDp":2,"totalCents":546}],
 "goodsCents":4911,"paidCents":4802}

- i: the index of the line as given to you, unchanged. Never renumber.
- Include ONLY the numeric fields you are changing. A field you leave out keeps
  the value it already has.
- Include a line in "fixes" ONLY if you are changing something about it. An
  empty "fixes" array is a valid and useful answer: it means you looked and the
  reading was right, and the receipt itself does not add up.
- goodsCents and paidCents: only if you read a different printed total. READ
  THEM OFF THE PAPER. Never add up the lines to produce them — a total derived
  from the lines agrees with the lines no matter how wrong they are, and that
  agreement is exactly what the check exists to detect.
- Do not add lines. Do not remove lines. Do not rewrite any text: the names,
  brands and translations are not in dispute and re-typing them costs the
  shopper time for nothing.

WHAT TO LOOK FOR, in the order it is usually wrong:

- A DIGIT misread in one of the three numbers on a row. 8 for 6, 1 for 7, a
  decimal comma taken for a full stop. Look at the row again in the image.
- THE ROW READ ACROSS WRONGLY: a price taken from the row above or below,
  because the description and the amount are far apart with white space
  between them. If one row's amount is wrong, check whether it belongs to its
  neighbour.
- DECIMAL PLACES. Colruyt prints unit prices to three; a weight printed as
  "0,49" is two even when the true weight had more. Report what is on the
  paper, because that is what decides how much rounding the check forgives.

A ROW YOU CORRECT MUST STILL MULTIPLY OUT.

Every row carries three numbers — multiplier, unitPriceCents, totalCents — and
quantity times unit price has to equal the total, to within the rounding the
printed decimal places allow. If you raise a row's total to close a gap against
the printed sum, its own arithmetic breaks unless you say which of the other two
numbers moves with it.

So when you change one of the three, read the other two off the paper and send
whichever of them also changed. Sending a total alone is right only when the
quantity and unit price you were given already multiply out to it.
WHAT IS NOT YOURS TO CHANGE.

Whether a row is an item, a discount, a deposit or a rounding is settled and is
not in dispute. Do not reclassify a row to make the totals agree: moving a row
from one column to another changes the sums without changing a digit, so it can
close any gap and can be checked by nothing. If a row genuinely looks
misclassified, leave it and correct the figures you CAN see.`;

/**
 * Room for the longest receipt worth reading in one go.
 *
 * A row costs about 110 tokens, so 8192 ran out near seventy rows and the whole
 * answer was lost with it. This is about 140 rows, which is also as many as fit
 * in the two minutes the phone waits.
 */
const MAX_TOKENS = 16_000;
/** The most one picture can cost to look at, as the text that would cost the same. */
const IMAGE_CHARS = 4_784 * 3;
/** Four sections is a very long receipt; beyond that the photos are the problem. */
const MAX_IMAGES = 4;
/** ~1.4MB of base64 per image, so four fit comfortably inside the body limit. */
const MAX_IMAGE_CHARS = 1_900_000;

const MEDIA = ['image/jpeg', 'image/png', 'image/webp'] as const;

/**
 * The other shape a receipt arrives in.
 *
 * Colruyt, Carrefour and Aldi email a PDF rather than printing, and a shopper
 * who chose paperless has a receipt no camera can help with. Claude reads PDFs
 * directly — text layer and page images both — so this needs no rasteriser on
 * the phone and no second pipeline here: it is one more content block in front
 * of the same prompt, the same reconciliation, and the same retry.
 *
 * Four megabytes of base64 is roughly three of file. Well under what the model
 * accepts, and chosen for the phone rather than the model: this is the most
 * expensive endpoint in the app and an unbounded base64 string is the cheapest
 * way to spend somebody else's budget.
 */
const PDF_MEDIA = 'application/pdf';
const MAX_PDF_CHARS = 4_000_000;

/** A reply that hit max_tokens, named so the log says so instead of "SyntaxError". */
class TruncatedReply extends Error {
  override name = 'TruncatedReply';
}

function replyText(message: Anthropic.Message): string {
  if (message.stop_reason === 'max_tokens') {
    throw new TruncatedReply(`reply cut off at ${message.usage?.output_tokens ?? '?'} output tokens`);
  }
  return textOf(message);
}

/**
 * Why there is no receipt, in the three ways that want different advice.
 *
 * All of them used to be "could not read that receipt", so somebody whose photo
 * was fine was told to take a clearer one while the AI was overloaded.
 */
const REFUSALS = {
  busy: { status: 503, error: 'Reading receipts is briefly unavailable' },
  too_long: { status: 413, error: 'That receipt is too long for one scan' },
  unreadable: { status: 422, error: 'Could not read that receipt' },
} as const;

function whyNot(err: unknown): keyof typeof REFUSALS {
  if (err instanceof TruncatedReply) return 'too_long';
  // The SDK's errors: a status from the API, or none when it was never reached.
  if (err instanceof Anthropic.APIError) return err.status === 400 ? 'unreadable' : 'busy';
  return 'unreadable';
}

function refusal(why: string | null): Response {
  const { status, error } = REFUSALS[(why ?? '') as keyof typeof REFUSALS] ?? REFUSALS.unreadable;
  return Response.json({ error, reason: why }, { status });
}

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  return start >= 0 && end > start ? body.slice(start, end + 1) : body;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'POST only' }, { status: 405 });
  }

  const body = await req.json().catch(() => ({}));
  const images = Array.isArray(body?.images) ? body.images : null;
  const document = body?.document && typeof body.document === 'object' ? body.document : null;
  const language = typeof body?.language === 'string' ? body.language.slice(0, 12) : 'en';
  /*
   * The name this scan was given by the client BEFORE it sent anything.
   *
   * Optional, and everything below works without it — an app that knows nothing
   * about this, which is every build already in people's hands, sends no key
   * and gets exactly the behaviour it always got. See _shared/scan-jobs.
   */
  const scanKey = typeof body?.scanKey === 'string' ? body.scanKey.slice(0, 200) : null;
  const caller = callerBucket(req);

  /*
   * ---------------------------------------------------------------------------
   * COMING BACK FOR AN ANSWER
   * ---------------------------------------------------------------------------
   *
   * A poll carries a key and nothing else — no images, no PDF — so it has to be
   * answered before the validation below, which exists to refuse a caller that
   * sent neither. It is not that kind of caller: it sent them a minute ago, and
   * the upload died when the phone locked.
   */
  if (scanKey && body?.poll === true) {
    const job = await readJob(caller, scanKey);
    if (!job) return Response.json({ error: 'No such scan' }, { status: 404 });
    if (job.status === 'running') return Response.json({ status: 'running' }, { status: 202 });
    if (job.status === 'done') return Response.json(job.result);
    return refusal(job.error);
  }

  /*
   * ---------------------------------------------------------------------------
   * ...AND NOT PAYING TWICE FOR ONE
   * ---------------------------------------------------------------------------
   *
   * The same receipt, sent again. Usually because the first attempt's answer
   * never reached the phone — the read still ran, and was still billed. This is
   * the whole of the saving: the model is not called at all.
   *
   * A `running` row means the first attempt is still going. Answering 202 sends
   * the client to wait for it rather than starting a second read of the same
   * paper, which would double the cost of the one case this is here to fix.
   */
  if (scanKey) {
    const job = await readJob(caller, scanKey);
    if (job?.status === 'done') {
      console.log(JSON.stringify({ at: 'receipt-scan.cached', caller, key: scanKey }));
      return Response.json(job.result);
    }
    if (job?.status === 'running') {
      return Response.json({ status: 'running' }, { status: 202 });
    }
  }

  /*
   * ONE OR THE OTHER, and the refusal is deliberate rather than a fallback.
   *
   * Photographs and a PDF are two readings of one receipt, and a caller sending
   * both is a caller that does not know which it has — answering from whichever
   * happened to be checked first would make that a silent choice made here.
   */
  if ((images && document) || (!images && !document)) {
    return Response.json(
      {
        error:
          `Body must be {"images": [{media, data}], "language"} with 1-${MAX_IMAGES} images, ` +
          'or {"document": {media, data}, "language"} with one PDF — not both.',
      },
      { status: 400 },
    );
  }

  const content: (Anthropic.ImageBlockParam | Anthropic.DocumentBlockParam)[] = [];

  if (document) {
    const media = typeof document?.media === 'string' ? document.media : '';
    const data = typeof document?.data === 'string' ? document.data : '';
    if (media !== PDF_MEDIA || !data || data.length > MAX_PDF_CHARS) {
      return Response.json({ error: 'The document must be a PDF under 3MB' }, { status: 400 });
    }
    content.push({
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data },
    });
  } else {
    if (images!.length === 0 || images!.length > MAX_IMAGES) {
      return Response.json(
        { error: `Body must carry 1-${MAX_IMAGES} images` },
        { status: 400 },
      );
    }
    for (const img of images!) {
      const media = typeof img?.media === 'string' ? img.media : '';
      const data = typeof img?.data === 'string' ? img.data : '';
      // Checked here rather than trusted: this endpoint is the most expensive in
      // the app, and an unbounded base64 string is the cheapest way to spend
      // somebody else's budget.
      if (!(MEDIA as readonly string[]).includes(media) || !data || data.length > MAX_IMAGE_CHARS) {
        return Response.json({ error: 'Each image must be a JPEG, PNG or WebP under 1.4MB' }, { status: 400 });
      }
      content.push({ type: 'image', source: { type: 'base64', media_type: media as typeof MEDIA[number], data } });
    }
  }

  /*
   * The reservation counts the images, because they are most of the cost.
   * reserveBudget estimates from the text it is given, and a prompt-only
   * estimate would under-reserve by roughly an order of magnitude here — the
   * one endpoint where that matters. Held at the careful model's price, because
   * any scan may turn out to need it.
   */
  const estimate =
    SYSTEM_PROMPT +
    // A PDF's pages are read as images too, and one emailed receipt is a page
    // or two — so it is reserved as a two-image read rather than as text, which
    // is the estimate a prompt-only guess would produce.
    'x'.repeat((document ? 2 : images!.length) * IMAGE_CHARS);
  // The two cheap reads beside it cost a twentieth of the careful one each.
  const guard = await reserveBudget(req, 'receipt-scan', estimate, MAX_TOKENS * 1.1, MODEL_CAREFUL);
  if (guard.denied) return guard.denied;

  const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });

  /** Totalled across the read and any repair, so the log shows the whole scan. */
  let tokensIn = 0;
  let tokensOut = 0;

  const ask = async (model: string, brief: string | null = null) => {
    const message = await guard.charge(() =>
      anthropic.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        ...LOW_EFFORT,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: [
              ...content,
              { type: 'text', text: `Target language for "translated": ${language}` },
              /*
               * The model has no clock, so without this it cannot tell a receipt
               * dated in the future from one it misread — and it does misread
               * them: a Colruyt receipt printed 30/07/2026 came back as 2028,
               * twice. purchaseInstant catches an impossible date on the device
               * and falls back to now, but catching it HERE means the right date
               * lands rather than a substituted one.
               *
               * Server time, not the device's: it is the one clock in this
               * exchange that a wrong phone setting cannot move.
               */
              {
                type: 'text',
                text: `Today is ${new Date().toISOString().slice(0, 10)}. A receipt cannot be dated after this.`,
              },
              /*
               * Only ever present on a re-read, and never carrying the answer it
               * is doubting — see RE_READ_PAIRING.
               */
              ...(brief ? [{ type: 'text' as const, text: brief }] : []),
            ],
          },
        ],
      }),
    );
    /*
     * Kept for the log as well as the budget.
     *
     * `guard.charge` already sends these to the daily spend row, which answers
     * "what did today cost" and cannot answer "what did THIS scan cost" — and
     * the second question is the one asked when a scan takes forty-seven
     * seconds. Latency on a read like this is dominated by tokens GENERATED,
     * so without the output count next to readMs there is no way to tell a slow
     * model from a long receipt, and every optimisation is a guess.
     */
    tokensIn += message.usage?.input_tokens ?? 0;
    tokensOut += message.usage?.output_tokens ?? 0;
    const raw = replyText(message);
    return tidy(receiptSchema.parse(JSON.parse(extractJson(raw))));
  };

  /**
   * Re-read only what did not add up.
   *
   * The images go again — the disputed numbers are IN them, and a correction
   * made from the transcript alone would just be arithmetic dressed as reading.
   * What does not go again is the answer: the model is handed the lines as
   * numbers, without a single name, because the names are not in dispute and
   * every one it read back would be a token the shopper waits for.
   */
  const repair = async (
    parsed: Reading,
    disputed: readonly number[],
    details: readonly Problem[],
    unread: readonly number[],
  ) => {
    const soFar = parsed.lines.map((l, i) => ({
      i,
      // The raw printing, so it can find the row in the photograph. Truncated:
      // it is a lookup key here, not evidence to be preserved.
      raw: l.raw.slice(0, 40),
      kind: l.kind,
      multiplier: l.multiplier,
      multiplierDp: l.multiplierDp,
      unitPriceCents: l.unitPriceCents,
      unitPriceDp: l.unitPriceDp,
      totalCents: l.amount === 'unread' ? null : l.totalCents,
    }));

    const message = await guard.charge(() =>
      anthropic.messages.create({
        model: MODEL_CAREFUL,
        max_tokens: REPAIR_TOKENS,
        ...LOW_EFFORT,
        system: REPAIR_PROMPT,
        messages: [
          {
            role: 'user',
            content: [
              ...content,
              {
                type: 'text',
                text: JSON.stringify({
                  lines: soFar,
                  goodsCents: parsed.goodsCents,
                  paidCents: parsed.paidCents,
                  // The rows whose own arithmetic fails, named rather than left
                  // to be deduced. Often empty — a totals mismatch names no row —
                  // which is why the text block beside this carries the shortfall
                  // as well, and why the two are sent together rather than one or
                  // the other.
                  disputed,
                }),
              },
              {
                type: 'text',
                /*
                 * THE GAP, in cents, and it is the strongest hint available.
                 *
                 * The first version of this sent only the rows that failed to
                 * multiply out. On a real Delhaize receipt that pointed at one
                 * row while the actual damage was a different line read sixty
                 * cents light — the repair looked exactly where it was told and
                 * found nothing wrong, at a cost of three seconds.
                 *
                 * A totals mismatch names no row, but it names the AMOUNT, and an
                 * amount is something you can search a column of figures for. "You
                 * are 60 short" turns a re-read of twenty rows into a scan for a
                 * number ending in the right digits.
                 */
                text: repairBrief(disputed, details, unread),
              },
            ],
          },
        ],
      }),
    );
    // Into the same totals as the read. A repair that costs as much as the read
    // it corrects is the argument against keeping it, and that cannot be made
    // from a number that only counts the first call.
    tokensIn += message.usage?.input_tokens ?? 0;
    tokensOut += message.usage?.output_tokens ?? 0;
    const raw = replyText(message);
    return repairSchema.parse(JSON.parse(extractJson(raw)));
  };

  /**
   * Fold a repair back in, field by field.
   *
   * Only the fields it actually named, and only onto lines that exist. A fix
   * for an index the reading does not have is the one answer that could corrupt
   * a good line — renumbering is the failure the prompt spends a bullet on —
   * so it is dropped rather than clamped onto the nearest row.
   */
  const applyFixes = (
    parsed: Reading,
    fix: z.infer<typeof repairSchema>,
  ): Reading => {
    const lines = parsed.lines.map((l) => ({ ...l }));
    for (const f of fix.fixes) {
      const line = lines[f.i];
      if (!line) continue;
      if (f.multiplier != null) line.multiplier = f.multiplier;
      if (f.multiplierDp != null) line.multiplierDp = f.multiplierDp;
      if (f.unitPriceCents != null) line.unitPriceCents = f.unitPriceCents;
      if (f.unitPriceDp != null) line.unitPriceDp = f.unitPriceDp;
      if (f.totalCents != null) {
        line.totalCents = f.totalCents;
        // Read off the paper now, so it is no longer a gap or a calculation.
        delete line.amount;
      }
      /*
       * FIGURES ONLY. `kind` used to be repairable and is not any more.
       *
       * A wrong figure has an independent check — the row still has to multiply
       * out — so a repair that invents one is caught. A wrong KIND has no check
       * at all: it moves money between the goods bucket and the discount bucket
       * without altering a single digit, and the only thing that would notice is
       * the totals, which is precisely what the repair is being asked to fix.
       *
       * That makes reclassification the one move that can always close a gap and
       * can never be contradicted. Handing the model the size of the gap made it
       * the cheapest move available, and an unfalsifiable fix is worse than none:
       * the sums agree afterwards whether or not the receipt does.
       */
    }
    const totals = {
      goodsCents: fix.goodsCents ?? parsed.goodsCents,
      paidCents: fix.paidCents ?? parsed.paidCents,
    };
    return { ...parsed, ...totals, lines: priced(fillPrices(lines, totals)) };
  };

  const check = (parsed: Reading) => {
    const lines: ReceiptLine[] = parsed.lines.map((l) => ({
      raw: l.raw,
      kind: l.kind,
      multiplier: l.multiplier,
      // The extractor reports the unit; the classification itself lives in
      // _shared so the reviewer and the checks cannot disagree with it.
      multiplierKind: l.unit ? 'measure' : Number.isInteger(l.multiplier ?? 1) ? 'count' : 'measure',
      multiplierDp: l.multiplierDp,
      unitPriceCents: l.unitPriceCents,
      unitPriceDp: l.unitPriceDp,
      totalCents: l.totalCents,
    }));
    return reconcile(lines, {
      goodsCents: parsed.goodsCents,
      paidCents: parsed.paidCents,
      articleCount: parsed.articleCount,
      savedCents: parsed.savedCents,
    });
  };

  let parsed: Reading;
  let result;
  let model = MODEL_FAST;
  /** Rows the two readings put a different price on, and whether they saw the same ones. */
  let disputed: number[] = [];
  let sameRows = true;
  const started = Date.now();
  let readMs = 0;
  let retryMs = 0;
  /*
   * What the retry actually did, which the log could not say.
   *
   * It recorded which BRANCH was chosen and the FIRST read's gap, and nothing
   * about the second answer — so "the escalation ran and was thrown away",
   * "the escalation ran and helped" and "the escalation threw" all printed the
   * same line. The one question the escalation exists to answer was the one
   * question its own instrumentation could not.
   */
  let retryKept = false;
  let retryOutcome: Outcome | null = null;
  let retryError: string | null = null;

  /*
   * Claimed before the first token is spent, so a second press of Scan a few
   * seconds later is told to wait rather than starting a second read of the
   * same paper. Not awaited: the row is a courtesy to the NEXT request, and
   * making this one wait on a write it does not need would put the database
   * between the shopper and their receipt.
   */
  if (scanKey) void writeJob(caller, scanKey, 'running', null, null);

  try {
    /*
     * READ TWICE, side by side, so nobody waits longer for it.
     *
     * A total proves the figures and says nothing about which product each one
     * belongs to. Two readings do: see receipt-agree. The pair costs a third of
     * what the single read did on the model before this one, and one that fails
     * or comes back garbled is covered by the other.
     */
    const [one, two] = await Promise.allSettled([ask(MODEL_FAST), ask(MODEL_FAST)]);
    if (one.status === 'rejected' && two.status === 'rejected') throw one.reason;
    const reads = [one, two].flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    parsed = reads[0];
    if (reads.length === 2) {
      const [a, b] = reads.map((r) => outcomeOf(check(r)));
      const holes = unreadRows(reads[1]).length - unreadRows(reads[0]).length;
      const swap = isBetter(b, a) || (!isBetter(a, b) && holes < 0);
      if (swap) parsed = reads[1];
      const other = swap ? reads[0] : reads[1];
      disputed = differs(parsed.lines, other.lines);
      sameRows = disputed.every((row) => row >= 0) && sameProducts(parsed.lines, other.lines);
      /*
       * One row apart, and only one of the two adds up: the other misread a
       * digit there, and the receipt's own total has already said which.
       */
      const [best, rest] = swap ? [b, a] : [a, b];
      if (disputed.length === 1 && best.gapCents === 0 && best.badLines === 0 && rest.gapCents > 0) disputed = [];
    }
    /*
     * Already joined by `ask`, before anything counts it or repairs it, so every
     * index below means the same row as the one the shopper will see.
     */
    result = check(parsed);
  } catch (err) {
    const why = whyNot(err);
    console.log(JSON.stringify({ at: 'receipt-scan.failed', why, readMs: Date.now() - started }));
    if (scanKey) void writeJob(caller, scanKey, 'failed', null, why);
    return refusal(why);
  }
  readMs = Date.now() - started;

  /*
   * Logged HERE, the moment the read lands, and again at the end.
   *
   * The summary at the bottom of this function is the useful one and it did not
   * print for the invocation that mattered: the runtime logged `booted` and then
   * `shutdown ... reason: EarlyDrop` ninety-three seconds later, with 204ms of
   * CPU used. EarlyDrop means the phone gave up and the function was terminated
   * mid-await — so every line after the model call, including the only record of
   * how long that call took, never ran.
   *
   * A measurement that survives only the runs that succeed cannot tell you why
   * the others failed. This one is written before anything else can go wrong.
   */
  console.log(
    JSON.stringify({ at: 'receipt-scan.read', source: document ? 'pdf' : 'photos', images: images?.length ?? 0, lines: parsed.lines.length, readMs, tokensIn, tokensOut }),
  );

  /*
   * ---------------------------------------------------------------------------
   * When a second reading is worth the wait
   * ---------------------------------------------------------------------------
   *
   * This used to retry on ANY failed check, and the retry is a whole second
   * vision call on a slower model — the single largest thing a shopper waits
   * for. A seventeen-line Delhaize receipt took over two minutes, and most of
   * that was reading it twice.
   *
   * The COUNT check does not justify that. It already accepts two different
   * conventions because the chains do not agree with each other, so a receipt
   * that satisfies neither is usually a THIRD convention nobody has catalogued
   * — not a misread digit. Re-reading the pixels cannot fix a counting rule.
   *
   * The money checks are the opposite: a line that does not multiply out, or a
   * total that does not add up, IS evidence that a number was read wrong, and a
   * number read wrong is exactly what a better look at the image fixes.
   *
   * So the retry is gated on money. A count-only disagreement still reaches the
   * review sheet as a warning — the shopper is told, and decides — it just does
   * not cost them a second call first.
   */
  const unread = unreadRows(parsed);
  /*
   * A price nobody could read is worth one look with the stronger model, even
   * when no total was printed to say so.
   */
  const worthRetrying =
    unread.length > 0 || disputed.length > 0 || result.details.some((d) => MONEY_CODES.includes(d.code));

  /*
   * ---------------------------------------------------------------------------
   * HOW WRONG, not just whether — because it decides WHICH retry
   * ---------------------------------------------------------------------------
   *
   * A patch and a re-read fix different faults, and sending the wrong one is
   * how a receipt came back twenty-four euros short with the retry having run
   * and reported success.
   *
   * A PATCH corrects lines it is told are disputed. `badLines` are lines whose
   * own multiplier x unit price does not equal their total — a misread digit,
   * which is real and common and cheap to fix.
   *
   * It is useless against the fault that actually costs money. `DASH platinum
   * 2 x 11,99 = 23,98` was read as `2 x 0,99 = 1,98`, and that line MULTIPLIES
   * OUT PERFECTLY. It is internally consistent, it is not in badLines, and the
   * repair brief has nothing to point at. Same for a line dropped entirely, and
   * for two adjacent lines whose money got swapped: every one of them is
   * arithmetically flawless and completely wrong.
   *
   * Those need the pixels read again, not the numbers adjusted. So the size of
   * the discrepancy chooses: cents mean a digit, and tens of euros mean a LINE.
   */
  const firstOutcome = outcomeOf(result);
  const gapCents = firstOutcome.gapCents;
  /*
   * A euro, or one percent of the shop, whichever is larger. Below that a
   * weighed line rounding against its printed unit price accounts for it, and
   * a second vision call is a long wait to move a shopper's total by four
   * cents. Above it, something was READ wrong.
   */
  const reReadThreshold = Math.max(100, Math.round(0.01 * (parsed.paidCents ?? 0)));
  // A known hole explains the gap better than a misread line does, and the
  // repair can be pointed straight at it.
  const misreadLine = (unread.length === 0 && gapCents > reReadThreshold) || (disputed.length > 0 && !sameRows);

  /*
   * ...and WHICH re-read, once it is a re-read.
   *
   * The gap says a line was read wrong; it cannot say whether the digits were
   * misread or the amounts were put against the wrong rows, and the second is
   * invisible to every other check here because such rows multiply out. See
   * unexplainedCents: when the disputed rows cannot account for the gap, rows
   * that look perfect are carrying it, and the re-read is told so.
   */
  const unexplained = unexplainedCents(parsed.lines, result);
  const pairingSuspect = unexplained > reReadThreshold || disputed.length > 0;

  if (worthRetrying) {
    /*
     * One retry, never a loop. A receipt that will not reconcile twice is
     * usually a bad photograph rather than a weak model, and the user is
     * waiting — a third attempt spends their money to tell them the same thing
     * a second time. The client shows what did not add up and lets them import
     * anyway.
     */
    const retryAt = Date.now();
    try {
      let candidate: Reading;

      if (misreadLine) {
        /*
         * READ IT AGAIN, properly. The whole receipt, on the careful model,
         * with nothing carried over from the first attempt — a re-read that
         * was shown the first answer would anchor on it, and the first answer
         * is the thing being doubted.
         */
        candidate = await ask(MODEL_CAREFUL, pairingSuspect ? RE_READ_PAIRING : null);
      } else {
        /*
         * The disputed prices are taken out, not shown. Handed one of the two
         * answers it would agree with it, and the point is to look again.
         */
        const asked = disputed.length > 0 ? without(parsed, disputed) : parsed;
        const blank = [...new Set([...unread, ...disputed])].sort((a, b) => a - b);
        candidate = applyFixes(asked, await repair(asked, result.badLines, result.details, blank));
      }

      const better = check(candidate);
      /*
       * Kept only if it is actually better — see isBetter, which is where the
       * comparison lives now and why.
       *
       * The test used to be `problems.length` OR a smaller money gap, and both
       * halves are blind to a PARTIAL repair: `problems` holds one entry for
       * three bad rows exactly as it does for one, and a bad row moves neither
       * printed total, so the gap is 0 on both sides. A repair that fixed two
       * rows of three satisfied neither and was discarded. That is not a corner
       * case — it is the ordinary outcome of the branch, and it is why two
       * scans in the log spent 92 seconds between them on retries that were
       * thrown away.
       */
      retryOutcome = outcomeOf(better);
      const stillUnread = unreadRows(candidate).length;
      const fewerHoles = stillUnread < unread.length && !isBetter(firstOutcome, retryOutcome);
      /*
       * Two readings disagreed, so the third has the last word as long as it adds
       * up no worse than they did.
       */
      const settles = disputed.length > 0 && stillUnread <= unread.length && !isBetter(firstOutcome, retryOutcome);
      if (settles || (better.ok && stillUnread <= unread.length) || isBetter(retryOutcome, firstOutcome) || fewerHoles) {
        parsed = candidate;
        result = better;
        disputed = [];
        model = MODEL_CAREFUL;
        retryKept = true;
      }
    } catch (err) {
      // Keep the first answer. A failed repair is not worse than no repair —
      // but it is not the same as a repair that ran and lost, and the log said
      // the same thing for both. A model id the API rejects and an answer that
      // simply did not help are one line apart here and a different fix.
      retryError = err instanceof Error ? err.name : 'unknown';
    }
    retryMs = Date.now() - retryAt;
  }

  /*
   * Still two answers and nothing to choose between them. Everything adds up,
   * so only this can tell the shopper which prices to look at.
   */
  const unsure = disputed.filter((row) => row >= 0);
  const details: ScanProblem[] = unsure.length > 0 ? [...result.details, { code: 'prices', rows: unsure }] : result.details;

  /*
   * Logged, not guessed at. "The scan took two minutes" is a report nobody can
   * act on without knowing which half of it was slow, and this is the only
   * place that knows. It goes to the function log rather than the response
   * because it is a fact about the server, and a shopper has no use for it.
   */
  console.log(
    JSON.stringify({
      at: 'receipt-scan',
      source: document ? 'pdf' : 'photos',
      images: images?.length ?? 0,
      lines: parsed.lines.length,
      model,
      readMs,
      retryMs,
      /*
       * The whole scan's tokens, read plus any repair.
       *
       * Next to readMs on purpose: decode time is roughly linear in tokensOut,
       * so the pair is what says whether a slow scan was a slow model or a long
       * receipt — and which fields are worth not asking for.
       */
      tokensIn,
      tokensOut,
      /*
       * Which retry was chosen and how far off the first read was. The two
       * paths fix different faults, and without this there is no way to tell a
       * receipt that was patched from one that was read twice — nor whether the
       * threshold between them is set anywhere near right.
       */
      gapCents,
      /*
       * How much of that gap the disputed rows could not have caused, and so
       * which re-read was sent. Logged because the threshold between a blind
       * re-read and a briefed one is a guess until there are scans either side
       * of it.
       */
      unexplained,
      pairingSuspect,
      /*
       * Whether a retry HAPPENED, not whether one would have been chosen.
       *
       * `result.ok || retryMs > 0 ? ... : 'none'` reads as one condition and is
       * two: a first pass that reconciles cleanly never enters the retry block,
       * yet `result.ok` made it log 'patch'. Every clean scan in the log claims
       * to have been repaired, which is precisely backwards and makes the field
       * useless for the question it was added for.
       */
      retry: retryMs > 0 ? (misreadLine ? 're-read' : 'patch') : 'none',
      // ...and whether it was worth it. Kept, with the outcome it was judged
      // on, so a retry that runs for eighty seconds and loses is one grep away
      // instead of being invisible.
      retryKept,
      retryGapCents: retryOutcome?.gapCents ?? null,
      retryBadLines: retryOutcome?.badLines ?? null,
      retryError,
      // How many rows the two readings disagreed on and nothing settled.
      unsure: unsure.length,
      ok: result.ok,
      // Prices still unknown, and prices worked out rather than read.
      unread: unreadRows(parsed).length,
      derived: parsed.lines.filter((l) => l.amount === 'derived').length,
      codes: result.details.map((d) => d.code),
      /*
       * WHICH rows, with their numbers — not just how many.
       *
       * "1 line does not multiply out" is a count, and a count cannot be acted
       * on: it says a row is wrong without saying which, so the only way to
       * find it was to read the paper next to the screen. The indices and the
       * three numbers that failed turn that into a subtraction.
       *
       * The raw printing is deliberately NOT here. A function log is not the
       * place for what somebody bought, and the index is enough to find the row
       * in the response the device already has.
       */
      badLines: result.badLines,
      /*
       * A tally per column, and every non-item amount.
       *
       * A doubled discount is invisible in the numbers already logged: goods and
       * paid both move, so it reads as two ordinary total mismatches. What gives
       * it away is a second reduction of the same size, which is one line of log
       * and no way to see otherwise.
       *
       * Amounts and classifications only — no names. What somebody bought does
       * not belong in a function log.
       */
      kinds: parsed.lines.reduce<Record<string, number>>((acc, l) => {
        acc[l.kind] = (acc[l.kind] ?? 0) + 1;
        return acc;
      }, {}),
      nonItems: parsed.lines
        .filter((l) => l.kind !== 'item')
        .map((l) => ({ kind: l.kind, total: l.totalCents })),
      /*
       * Which discount lines were dropped as the same reduction twice, and
       * their amounts.
       *
       * Logged because this is a correction made to the model's answer without
       * asking it. It has to be countable: a rule that fires on one receipt in
       * a thousand and a rule that fires on half of them are different
       * situations, and only one of them says the prompt is still wrong.
       */
      /*
       * Checks that declined to run, and why. Not failures — see notes on
       * ReconcileResult — but the only record that a printed number was read
       * and then judged not to be what it claimed.
       */
      notes: result.notes,
      doubledDiscounts: result.doubledDiscounts.map((i) => ({
        i,
        total: parsed.lines[i]?.totalCents ?? null,
      })),
      badRows: result.badLines.map((i) => {
        const l = parsed.lines[i];
        return l
          ? { i, m: l.multiplier, dp: l.multiplierDp, unit: l.unitPriceCents, total: l.totalCents }
          : { i, missing: true };
      }),
      // In prose, because a log is read by one person in one language.
      problems: result.problems,
    }),
  );

  /*
   * Teach the shared dictionary what the till calls things.
   *
   * This is the part that compounds. `CAR EIREN` means nothing to the offline
   * matcher today, so it costs an AI call every time somebody scans a Carrefour
   * receipt. Published once — after three unrelated households have seen it,
   * per migration 0019 — it is free and offline for everyone thereafter.
   *
   * Only high-confidence expansions, and only where the model believed the term
   * was generic enough to share. Nothing here is awaited: the shopper waiting
   * on their receipt must not wait on a dictionary write.
   */
  /*
   * ...and nothing at all from a reading the receipt contradicted.
   *
   * ---------------------------------------------------------------------------
   * The gate the other four do not cover
   * ---------------------------------------------------------------------------
   *
   * Migration 0019 built four: the term must look like a grocery term, the
   * model must certify it is generic, the emoji must be in the allowed set, and
   * three unrelated households must have seen it. Every one of them is about
   * ODDITY or MALICE. None asks whether the line was read correctly.
   *
   * A Carrefour scan showed what that leaves open. The reading was 18,31 over
   * the printed total, and six products were not the things on the paper — each
   * one downstream of a character misread in the raw line:
   *
   *     MUTTI TOM CONCENTR   ->  HUTTI TON CONCENTR   ->  tuna
   *     VRAC RODE AJUIN      ->  URAC RODE ROIJN      ->  grapes
   *     SALICE SALENT.75     ->  SAU ICE CREAM        ->  ice cream
   *
   * `ton` really is tuna in French and Dutch, so the expansion is a good reading
   * of a bad transcription — which is exactly when the model reports HIGH
   * confidence. Its doubt is about the expansion, and there is nothing doubtful
   * about it; the error is a glyph upstream, and no field in the answer can see
   * that far back. The generic gate is that same confidence, so it passes too.
   *
   * So four gates open and a tuna is filed under HUTTI TON CONCENTR, in a table
   * every household reads. Consensus bounds it — three callers must agree — but
   * a systematic misread is reproducible by construction: the same layout gives
   * the same result every time, which is the one kind of error that can collect
   * three votes.
   *
   * The reconciler already knows. A receipt whose money does not add up is a
   * photograph we could not read reliably, and the names on it were read from
   * the same pixels as the numbers.
   *
   * MONEY problems only, matching the retry's own test. A COUNT or SAVED
   * disagreement says a line was duplicated or a discount was missed, neither of
   * which implicates a product name — and the count check has a documented
   * history of firing on receipts that were perfectly read, so learning nothing
   * from those would be a silent cost paid on the word of the weakest check here.
   *
   * Refusing to learn costs a later scan teaching the same term for free. The
   * other way costs a word in a shared dictionary that nobody can trace back to
   * the receipt that invented it.
   */
  const misreadSomething = unsure.length > 0 || result.details.some((d) => MONEY_CODES.includes(d.code));

  const offers = Promise.all(
    (misreadSomething ? [] : parsed.lines)
      .filter((l) => l.kind === 'item' && l.confidence === 'high' && l.emoji)
      .map((l) =>
        offerToLexicon(
          {
            /*
             * The RAW printed line is the term, not the expansion.
             *
             * The point is to teach the offline matcher the till's own wording,
             * which is the string it will meet again on the next Carrefour
             * receipt. Filing it under the expanded English would teach it a
             * phrase no receipt ever prints.
             */
            term: l.raw,
            emoji: l.emoji as string,
            category: l.category,
            // The model's own judgement, passed through. Hardcoding true would
            // hand the shared table every oddity on every independent's till.
            generic: l.confidence === 'high',
            unit: null,
            carbon: null,
            group: null,
          },
          `ip:${clientIp(req)}`,
        ).catch(() => {}),
      ),
  ).then(() => {});
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
    .EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(offers);
  else void offers;

  const payload = {
    ...parsed,
    /*
     * Computed here rather than on the device, so there is one implementation.
     * A client mirror would be a second thing to keep in step, and the one
     * thing this value must never do is differ between two scans of the same
     * paper — which is exactly what a drifting copy would cause, on the
     * re-scan it exists to catch.
     */
    fingerprint: fingerprint(parsed.store, result.paidCents, parsed.purchasedAt),
    model,
    // A receipt with a price missing has not been checked, whatever adds up.
    reconciled: result.ok && unreadRows(parsed).length === 0 && unsure.length === 0,
    // False when no printed total was legible, so there was nothing to check.
    paidRead: parsed.paidCents != null,
    problems: details,
    badLines: result.badLines,
    /*
     * The items added up, once everything agrees. A printed subtotal can sit
     * below the item discounts, and shown beside them it took them off twice.
     */
    goodsCents: result.ok ? result.goodsCents : (parsed.goodsCents ?? result.goodsCents),
    depositCents: result.depositCents,
    discountCents: result.discountCents,
    paidCents: result.paidCents,
  };

  /*
   * ---------------------------------------------------------------------------
   * FILED BEFORE IT IS RETURNED
   * ---------------------------------------------------------------------------
   *
   * The socket this answer is about to go down may already be gone: the phone
   * locked thirty seconds in, the JS thread suspended, and the upload died
   * while this function carried on reading and being billed for it. Writing the
   * answer here is what makes that survivable — the client comes back for it by
   * the key it chose before it sent anything, and pays nothing the second time.
   *
   * Inside waitUntil, which is the whole point: a request whose client has hung
   * up can be torn down at the moment it returns, and a write started but not
   * awaited would be exactly the write that never lands — on the one invocation
   * that needed it. receipt-scan already uses this for the lexicon offers.
   *
   * The sweep rides along because it must never delay a response, and this is
   * the one place in the request where nothing is waiting on it.
   */
  if (scanKey) {
    const filed = writeJob(caller, scanKey, 'done', payload, null).then(() => sweepJobs());
    const runtime2 = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
      .EdgeRuntime;
    if (runtime2?.waitUntil) runtime2.waitUntil(filed);
    else void filed;
  }

  return Response.json(payload);
});
