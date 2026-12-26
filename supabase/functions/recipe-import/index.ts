// Supabase Edge Function: recipe-import
//
// Turns a recipe URL or a block of pasted text into a name, a serving count and
// a list of ingredients. Two paths, one response shape:
//
//   URL   fetch → the page's own recipe data, or its ingredient list → lines
//   text  the list in it → lines
//
// Then, for every line, the AI says which words are the thing to buy, and code
// works out the amount (_shared/recipe-line). Finding the lines is code too
// (_shared/recipe-page). So when the AI is down or the day's budget is spent, a
// recipe whose lines were found still comes back, only less nicely named.
//
// Structured data first is not an optimisation, it is an accuracy decision: a
// publisher's own `recipeIngredient` array is what the recipe says, while a
// model reading the same page is a very good guess at it. Most food sites ship
// JSON-LD because Google requires it for rich results, so the free, exact path
// covers the majority.
//
// THE STEPS come along as a second thing, found by code and not by the AI: it
// is asked for ingredients and nothing else. What somebody pasted goes back in
// their own words, cut into steps. What a website says is shortened and checked
// first (_shared/shorten-steps): an author's prose is theirs.
//
// READ TO THE END, whether or not the phone is still there. An app that sends a
// `key` can be minimised or closed: the reading goes on, and what comes of it
// waits under that key for a day (_shared/scan-jobs). The ingredients go out as
// soon as there are any, marked `more` while the steps are still to come. The
// apps from before that send no key: they get the page's own steps as `method`,
// and take them to recipe-steps themselves.
//
// Deploy:  supabase functions deploy recipe-import
// Secrets: supabase secrets set ANTHROPIC_API_KEY=sk-ant-...

import Anthropic from 'npm:@anthropic-ai/sdk@0.39.0';

import { FAST_MODEL, LOW_EFFORT, textOf, THINKING_ROOM } from '../_shared/ai-model.ts';
import { asMany, sameWord } from '../_shared/polish.ts';
import { callerBucket, reserveBudget } from '../_shared/rate-limit.ts';
import {
  convertAmount,
  isHeading,
  isWater,
  metricInLine,
  parseAmount,
  quantityOf,
  readLine,
  seasonings,
  saidOf,
  shelfOf,
  tidyLine,
  tidyName,
  withoutHow,
  type Reading,
  type Said,
  type Shelf,
  type Unit,
} from '../_shared/recipe-line.ts';
import {
  besideTitle,
  clampServings,
  cleanTitle,
  headingOf,
  ingredientLinesFromText,
  listIn,
  MAX_LINES,
  pageTitle,
  parseServings,
  relevantPart,
  scrapeJsonLd,
  scrapeMarkup,
  servingsIn,
  stepsIn,
  visibleLines,
} from '../_shared/recipe-page.ts';
import { cutLong, MAX_STEPS, readySteps } from '../_shared/recipe-steps.ts';
import { fetchPage } from '../_shared/safe-fetch.ts';
import { readJob, sweepJobs, writeJob, type JobStatus } from '../_shared/scan-jobs.ts';
import { shortenSteps, strings } from '../_shared/shorten-steps.ts';

/** What the AI is shown when no list could be found, and it has to look itself. */
const MAX_TEXT = 6000;

/* ------------------------------------------------------------------------ */
/* YouTube                                                                   */
/* ------------------------------------------------------------------------ */

/**
 * A video page has no schema.org/Recipe, and the generic text path finds
 * nothing on it — `visibleText` strips <script> blocks first, and the
 * description lives inside one. So the page reduced to navigation chrome and
 * every YouTube link failed.
 *
 * The description is the video's own metadata, served in its own HTML, and
 * reading it is the same kind of act as reading a blog's JSON-LD. This is
 * deliberately NOT the transcript: captions are a different resource behind
 * different terms, and are not worth taking.
 *
 * Expect this to work about half the time. Plenty of cooking channels put a
 * clean ingredient list in the description; plenty put it only in the video, or
 * behind a link to their own site. When it finds nothing the user gets the same
 * honest "paste the ingredients as text" as any other page.
 */
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'youtu.be',
]);

export function isYouTube(input: string): boolean {
  try {
    const host = new URL(input).hostname.toLowerCase().replace(/^www\./, '');
    return YOUTUBE_HOSTS.has(host);
  } catch {
    return false;
  }
}

/**
 * The balanced JSON object following `marker`.
 *
 * A regex cannot do this: the object is one line of minified JavaScript
 * containing every brace and quote a video description can hold, and
 * `/\{.*\}/` would swallow the rest of the page. Walking the braces while
 * tracking string state and escapes is the only way to find where it ends.
 */
function jsonAfter(html: string, marker: string): unknown {
  const at = html.indexOf(marker);
  if (at === -1) return null;
  const start = html.indexOf('{', at + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** Title and description from a watch page, or null if neither is there. */
export function youtubeDescription(html: string): { title: string; description: string } | null {
  const player = jsonAfter(html, 'ytInitialPlayerResponse') as
    | { videoDetails?: { title?: unknown; shortDescription?: unknown } }
    | null;
  const details = player?.videoDetails;
  if (!details) return null;

  const description = String(details.shortDescription ?? '').trim();
  // A video with no description, or a one-line one, has no ingredients in it.
  // Failing here rather than spending a model call on "Thanks for watching!".
  if (description.length < 40) return null;

  return {
    title: String(details.title ?? '').trim().slice(0, 200),
    // Descriptions carry chapter timestamps, affiliate links and sponsor
    // blurbs. The list is looked for in all of it; what is sent is bounded later.
    description: description.slice(0, 8000),
  };
}

/* ------------------------------------------------------------------------ */
/* The model                                                                 */
/* ------------------------------------------------------------------------ */

const SYSTEM_PROMPT = `You extract the shopping-relevant parts of a recipe.
Return ONLY a JSON object, no prose, no code fences:
{"name": "...", "language": "fr", "servings": 4,
 "items": [{"source": "2 c. à s. d'huile d'olive", "name": "huile d'olive",
            "amount": "2", "measure": "c. à s.", "form": "liquid"}]}

======================= THE ONE RULE THAT MATTERS =======================

For every item you return TWO strings:

  source  the ingredient line COPIED CHARACTER-FOR-CHARACTER from the input.
  name    what to write on a shopping list, produced from source by DELETING
          words and nothing else.

You may only DELETE. You may not substitute a word, re-spell a word, correct a
word, singularise a word, or supply a word that is not already in source. If
name contains a letter that is not in source, you have broken the rule.

This is not a style preference. Someone reading "poireaux" is going to look for
"poireaux" on the shelf; "Leeks" sends them down the wrong aisle in a shop that
has never heard of the word. These instructions are written in English and that
is NOT a signal to answer in English.

  "1 gros oignon, émincé"            -> "oignon"          NOT "onion"
  "2 c. à s. d'huile d'olive"        -> "huile d'olive"   NOT "olive oil"
  "500 g Mehl, gesiebt"              -> "Mehl"            NOT "flour"
  "een handvol verse peterselie"     -> "verse peterselie" NOT "parsley"
  "2 spicchi d'aglio"                -> "aglio"           NOT "garlic"

ONE EXCEPTION, for recipes written in Polish. After an amount Polish bends the
word ("białej kapusty"), and no shelf label reads like that. There, and only
there, write name in the nominative: the same words, only their endings changed,
one or many as the line has it.

  "500 g białej kapusty"             -> "biała kapusta"
  "6 jajek"                          -> "jajka"
  "1 łyżka soku z cytryny"           -> "sok z cytryny"
  "2 ząbki czosnku"                  -> "czosnek"

source is still copied exactly as it stands, in Polish too.

Delete: quantities, units, and preparation ("finely diced", "at room
temperature", "gesiebt", "émincé"). Keep the thing you buy, spelled exactly as
the source spells it, with every word that says WHICH one to buy: "smoked
paprika", "dried oregano", "frozen peas", "rote Zwiebeln", "crème liquide". When in doubt, delete less — a slightly long name in the
right language is correct, a tidy one in the wrong language is not.

language is the ISO 639-1 code of the source text ("fr", "de", "nl", "it").
Decide it BEFORE writing any item, and let it be the language of every name.

=========================================================================

name (top level) is the dish, in the source language, as a person would write it
on a shopping list. Strip the website's own name, "Recipe", and SEO padding.
Under 60 characters.

servings is the number the recipe makes, or null if it does not say. Never guess.

=================== DO NOT CONVERT ANYTHING. REPORT IT. ===================

amount and measure are what the line SAYS, copied, not worked out:

  "2 tsp"              -> amount "2",   measure "tsp"
  "1/2 tsp"            -> amount "1/2", measure "tsp"
  "120-130 ml"         -> amount "120-130", measure "ml"
  "2 medium (150 gms)" -> amount "2",   measure "medium"
  "8-9"                -> amount "8-9", measure ""
  "a pinch"            -> amount "",    measure "pinch"
  "to taste"           -> amount "",    measure ""

Do not add up, scale, round, or change a unit into another unit. A previous
version of this prompt asked for conversions and got "2 tsp" back as "2 kg" —
the number kept, the unit swapped. Code downstream does the arithmetic and can
be tested; you cannot. Copy the two strings and stop.

form is "dry" or "liquid": would this ingredient be measured by weight or
poured? Oil, milk, stock, yoghurt, juice, wine -> liquid. Flour, spices, rice,
sugar, chopped vegetables -> dry. This IS a judgement, and it is the only one
asked for here — get it right and the conversion downstream is right.

===========================================================================

Skip water and ice, and titles inside the list ("For the sauce:"). Nothing else:
if it appears in the ingredient list, it goes in the output, INCLUDING things
that arrive prepared. "Boiled eggs" is bought as eggs — return it, with "eggs"
as the name. A previous run silently dropped the eggs from an egg curry. At most
60 items.

Return one entry per ingredient line you are given, in the order given. Only a
line that names two different things to buy gets an entry for each, both with
the whole line as source: "Salz und Pfeffer" -> "Salz" and "Pfeffer"; "2 huevos
y pan rallado" -> "huevos" with amount "2" and "pan rallado" with amount "".
A choice is one thing, the first: "butter or margarine" -> "butter".

The text may be a video description rather than a recipe page. If so, ignore
chapter timestamps ("0:00 Intro"), links, hashtags, sponsor and discount-code
blurbs, equipment lists, and "subscribe" copy — take only the ingredients. If
there is no ingredient list in it, return an empty items array rather than
inventing one from the dish name.

Do NOT return the method, the instructions, or any prose from the page. Only the
ingredient list.`;

/* ------------------------------------------------------------------------ */
/* Keeping the source language — enforced, not requested                     */
/* ------------------------------------------------------------------------ */

/*
 * The prompt above asks for deletion-only extraction. This section checks that
 * it happened, and repairs it deterministically when it did not.
 *
 * The previous version asked for "the SHOPPING name, not the recipe phrasing"
 * and, separately, to never translate. Those two instructions are in tension:
 * rewriting a phrase into its canonical shopping form, in a model whose
 * canonical vocabulary is English, IS translation. Most items survived; a few
 * came back as "Olive oil" and "Flour". Telling it more firmly not to would
 * have been the third attempt at the same approach.
 *
 * So the contract changed shape. `name` must now be obtainable from `source` by
 * deleting characters, which is a property we can TEST — and when the test
 * fails we do not ask again, we build the name from the source line ourselves.
 * A slightly clumsy name in the right language beats a tidy one in the wrong
 * language, which is the user's stated priority and the whole point of the
 * feature for a non-English speaker.
 */

/** Letter runs, lowercased. Splits on punctuation, so "d'huile" -> d, huile. */
function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Is every word of `name` present in `source`?
 *
 * Prefix matching in both directions, because the one rewrite worth tolerating
 * is a plural/singular shift — "oignons" -> "oignon" is still French, still
 * findable on a shelf, and rejecting it would send a correct name through the
 * repair path for nothing. A four-character floor keeps that from being a
 * licence to match anything: "onion" and "oignon" share only "o" and "oi"
 * respectively in the wrong order, so the pair that started this fails.
 */
function groundedIn(name: string, source: string, language = ''): boolean {
  const hay = wordsOf(source);
  if (hay.length === 0) return false;
  return wordsOf(name).every((w) =>
    hay.some((h) => {
      if (language === 'pl' && sameWord(w, h)) return true;
      const need = Math.min(4, w.length, h.length);
      if (w.length <= 3 || h.length <= 3) return w === h;
      return w.slice(0, need) === h.slice(0, need) && (w.startsWith(h) || h.startsWith(w));
    }),
  );
}

/** Where a name begins in its line, though its ending may differ there. */
function placeOf(name: string, line: string, language: string, from = 0): number {
  const at = line.toLowerCase().indexOf(name.toLowerCase(), from);
  const first = wordsOf(name)[0];
  if (at >= 0 || language !== 'pl' || !first) return at;
  for (const m of line.matchAll(/\p{L}+/gu)) {
    if (m.index >= from && sameWord(first, m[0].toLowerCase())) return m.index;
  }
  return -1;
}

/**
 * Build a shopping name out of an ingredient line, using only deletion.
 *
 * The fallback when the model's own `name` is not grounded in its `source`.
 * It never introduces a word, so whatever comes out is in the language that
 * went in.
 */
function nameFromSource(source: string): string {
  // Never return nothing: a whole line beats an empty row.
  return (readLine(source).name || source.trim()).slice(0, 60);
}

/**
 * What the model answered, one ingredient at a time.
 *
 * Read whole, a long recipe whose answer was cut off came back as "there is no
 * recipe here". Ingredients are flat objects, so each complete one can be taken
 * on its own, whatever happened to the last.
 */
function readAnswer(raw: string): { name: string | null; language: string; servings: number | null; items: unknown[] } {
  const items: unknown[] = [];
  for (const [text] of raw.matchAll(/\{[^{}]*\}/g)) {
    try {
      items.push(JSON.parse(text));
    } catch {
      // Not an ingredient; the ones around it may be.
    }
  }
  const head = raw.split(/"items"\s*:/)[0];
  const name = /"name"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(head)?.[1];
  const servings = Number(/"servings"\s*:\s*(\d+)/.exec(raw)?.[1]);
  let title: string | null = null;
  try {
    title = name ? (JSON.parse(name) as string).trim() : null;
  } catch {
    title = null;
  }
  const language = /"language"\s*:\s*"([a-z]{2})/i.exec(head)?.[1].toLowerCase() ?? '';
  return { name: title, language, servings: Number.isFinite(servings) ? servings : null, items };
}

interface OutItem {
  name: string;
  quantity: number | null;
  unit: Unit | null;
  /** What the line said that the name does not: tinned, dried or frozen. */
  shelf?: Shelf;
  /** For the cook, where the amount to buy does not say it: "1½ tsp", "3 cloves". */
  said?: Said[];
}

/** One line as the app gets it when there is no AI to say what to call it. */
function itemsFromLine(line: string): OutItem[] {
  const text = tidyLine(line);
  if (!text || isHeading(text)) return [];
  const pair = seasonings(text);
  if (pair) return pair.map((name) => ({ name, quantity: null, unit: null }));
  const r = readLine(text);
  if (!r.name || isWater(r.name)) return [];
  const q = quantityOf(r) ?? { quantity: null, unit: null };
  return [made(r.name, q, shelfOf(r), saidOf(r, q))];
}

const made = (name: string, q: { quantity: number | null; unit: Unit | null }, shelf: Shelf | null, said: Said[] | null = null): OutItem => ({
  name: name.slice(0, 60),
  quantity: q.quantity,
  unit: q.unit,
  ...(shelf ? { shelf } : {}),
  ...(said ? { said: said.map((s) => ({ ...s, word: s.word.slice(0, 24) })) } : {}),
});

const letters = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Narrow whatever the model returned to the contract the app relies on, and
 * hold it to the deletion-only rule.
 *
 * `haystack` is the text that actually went to the model. An item's `source`
 * has to appear in it, or the line was invented and cannot be trusted to repair
 * from — in that case the model's own name is the best we have. Passing "" (no
 * haystack) skips that outer check and grounds names against `source` alone.
 *
 * `given` is the list, where one was found. Then the lines are what counts: they
 * come out in their own order, read from the line itself and not from the
 * model's copy of it, and one the model left out is put back.
 */
function sanitizeItems(raw: unknown, haystack = '', given: string[] = [], language = ''): OutItem[] {
  const entries = (Array.isArray(raw) ? raw : [])
    .slice(0, MAX_LINES)
    .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object');
  const hay = haystack.toLowerCase().replace(/\s+/g, ' ');

  const keys = given.map(letters);
  const answers = new Map<number, Record<string, unknown>[]>();
  const loose: Record<string, unknown>[] = [];
  for (const e of entries) {
    const key = letters(tidyLine(String(e.source ?? '')));
    let at = keys.indexOf(key);
    if (at < 0 && key.length > 3) at = keys.findIndex((k) => k.includes(key) || (k.length > 5 && key.includes(k)));
    if (at < 0) loose.push(e);
    else answers.set(at, [...(answers.get(at) ?? []), e]);
  }

  const out: OutItem[] = [];
  given.forEach((line, i) => {
    const said = answers.get(i);
    if (said) out.push(...itemsFrom(said, line, true, hay, language));
    // Left out. With an amount it is an ingredient, whatever the model thought.
    else if (readLine(line).amount != null) out.push(...itemsFromLine(line));
  });

  // What came without a line to hold it against, one source at a time.
  const bySource = new Map<string, Record<string, unknown>[]>();
  loose.forEach((e, i) => {
    const source = tidyLine(String(e.source ?? ''));
    const key = source || `#${i}`;
    bySource.set(key, [...(bySource.get(key) ?? []), e]);
  });
  for (const [source, said] of bySource) {
    const real = source.length > 1 && !source.startsWith('#') && (hay === '' || hay.includes(source.toLowerCase()));
    out.push(...itemsFrom(said, source.startsWith('#') ? '' : source, real, hay, language));
  }
  return out;
}

function apart(line: string, n: number): string[] | null {
  const parts = withoutHow(line)
    .split(/\s*[,&+]\s*|\s+(?:and|und|et|y|e|en|i|oraz)\s+/iu)
    .map((p) => readLine(p).name)
    .filter(Boolean);
  return parts.length === n ? parts : null;
}

/** Bay leaves, where the leaf belongs to the name and counts all the same. */
const namedAfterPart = (r: Reading): boolean => r.measure?.kind === 'part' && r.name.toLowerCase().startsWith(r.word.toLowerCase());

/** Flaked, ground and whole almonds are three packets. */
const CUT_IS_THE_PRODUCT = /almond|mandel|amande|almendra|mandorl|migda|coconut|kokos|\bcoco\b|\bcocco\b|h[ae][sz]elnu|noisette|avellana|nocciol/iu;

/**
 * A tin or a packet is bought by all of its name: "2 Dosen gehackte Tomaten"
 * cut down to "Tomaten" is a kilo off the vegetable stand. So is a bay leaf.
 */
function productName(name: string, r: Reading): string {
  const packed = r.measure?.kind === 'tin' || r.measure?.kind === 'whole';
  return (packed || namedAfterPart(r) || CUT_IS_THE_PRODUCT.test(name)) && r.name.length <= 40 && ` ${r.name.toLowerCase()} `.includes(` ${name.toLowerCase()} `) ? r.name : name;
}

/** "2 garlic cloves" called "garlic": two of it would be two whole bulbs. */
function countsParts(r: Reading, name: string): boolean {
  if (r.measure || r.name.toLowerCase() === name.toLowerCase()) return false;
  const kept = wordsOf(name);
  return wordsOf(r.name).some((w) => !kept.includes(w) && readLine(`1 ${w} x`).measure?.kind === 'part');
}

/** The entries the model gave for one line. Nearly always one. */
function itemsFrom(entries: Record<string, unknown>[], source: string, sourceIsReal: boolean, hay: string, language: string): OutItem[] {
  const out: OutItem[] = [];
  const text = tidyLine(source);
  if (sourceIsReal && isHeading(text)) return out;

  /*
   * Two things from one line, and neither name is in it. The model still counted
   * right, so the line is taken apart where it says "and".
   */
  const halves = entries.length > 1 && sourceIsReal ? apart(text, entries.length) : null;
  const named = entries.flatMap((e, i) => {
    let name = tidyName(String(e.name ?? ''));
    /*
     * The language check. When `source` is real, `name` must be derivable from
     * it by deleting words. If it is not, the model rewrote — which is how
     * "huile d'olive" became "Olive oil" — and we rebuild the name from the
     * source line instead of shipping the rewrite.
     */
    if (sourceIsReal && (!name || !groundedIn(name, text, language))) name = halves?.[i] ?? nameFromSource(text);
    // "Kartoffeln, mehligkochend", "Mehl (Type 405)": what it is, then which.
    const [first, ...rest] = name.split(/\s*(?:[,;]\s|\()/);
    if (rest.length && first.length > 1 && !seasonings(name) && !/\s(?:and|und|et|y|e|en|i)\s/i.test(rest.join(' '))) name = first;
    // Neither the line nor the ingredient is anywhere on the page: invented.
    if (!name || (!sourceIsReal && hay !== '' && !groundedIn(name, hay, language))) return [];
    return isWater(name) ? [] : [{ e, name }];
  });

  let from = 0;
  named.forEach(({ e, name: given }, i) => {
    let name = given;
    if (named.findIndex((n) => n.name === given) !== i) return;
    /*
     * Two things on one line share its words, not its number: "2 huevos y pan
     * rallado" is two eggs. Each is read from its own stretch of the line.
     */
    let part = text;
    if (named.length > 1) {
      const next = named[i + 1] ? placeOf(named[i + 1].name, text, language, from) : -1;
      const own = placeOf(name, text, language, from);
      // "2 eggs and 100 g flour": with its amount said, the first one is done.
      const said = own >= 0 && /\d/.test(text.slice(from, own));
      const end = said ? own + name.length : next > own ? next : undefined;
      part = own < 0 ? (i === 0 ? text : name) : text.slice(from, end);
      if (i > 0) part = part.replace(/^[\s,&+]*(?:(?:and|und|et|y|e|en|i|oraz|with|mit|avec|con|met|z)\s+)?/iu, '');
      from = own < 0 ? from : own + name.length;
    }
    const r = readLine(part);
    if (sourceIsReal && named.length === 1) {
      if (language === 'pl') name = asMany(name, text, r.amount, r.measure != null && !namedAfterPart(r));
      name = productName(name, r);
    }
    const amount = String(e.amount ?? '');
    const measure = String(e.measure ?? '');
    const form = String(e.form ?? '');

    /*
     * The amount, read off the line. What the model reported is asked for two
     * things only: whether it pours, and an amount this line does not state.
     */
    let q = sourceIsReal ? (countsParts(r, name) ? { quantity: null, unit: null } : quantityOf(r, name, form)) : null;
    if (sourceIsReal && r.amount != null && !r.measure && measure && metricInLine(part) == null) {
      const other = convertAmount(r.amount, measure, form);
      if (other.quantity == null && readLine(`1 ${measure} x`).measure) q = other;
    }
    if (q == null && (!sourceIsReal || (hay !== '' && !/\d/.test(part) && amount && named.length === 1 && hay.includes(`${amount} ${measure}`.trim().toLowerCase())))) {
      q = convertAmount(parseAmount(amount, measure), measure, form);
    }

    // "Salz, Pfeffer" given back as one.
    const pair = q?.quantity == null ? seasonings(name) : null;
    if (pair) for (const one of pair) out.push(made(one, { quantity: null, unit: null }, null));
    else {
      const buy = q ?? { quantity: null, unit: null };
      out.push(made(name, buy, sourceIsReal ? shelfOf(r, name) : null, sourceIsReal ? saidOf(r, buy, name) : null));
    }
  });
  return out;
}

/* ------------------------------------------------------------------------ */

type Why = 'unreachable' | 'no_recipe' | 'busy';
const STATUS: Record<Why, number> = { unreachable: 422, no_recipe: 422, busy: 503 };
const refusal = (why: Why): Response => Response.json({ error: why }, { status: STATUS[why] });
/** `says`: when somebody else worded the answer, like the day's limit. */
interface No {
  why: Why;
  says?: Response;
}

/** What code finds before anybody is asked. */
interface Source {
  whole: string;
  title: string;
  lines: string[] | null;
  servings: number | null;
  minutes: number | null;
  /** The steps as the page has them. For shortening, and for nothing else. */
  method: string[];
}

async function sourceOf(url: string, text: string): Promise<Source | null> {
  const it: Source = { whole: text, title: '', lines: null, servings: null, minutes: null, method: [] };
  if (url) {
    const html = (await fetchPage(url))?.normalize('NFC');
    // One answer for "blocked", "unreachable", "not html" and "too many
    // redirects" on purpose: the differences are not actionable by the user,
    // and enumerating them would confirm to a prober which hosts are blocked.
    if (!html) return null;
    const video = isYouTube(url) ? youtubeDescription(html) : null;
    const data = video ? null : (scrapeJsonLd(html) ?? scrapeMarkup(html));
    it.title = video?.title ?? (data?.name || pageTitle(html));
    // A video page's description, when there is one, beats its stripped body by
    // a mile — the body is navigation.
    it.whole = video?.description ?? visibleLines(html);
    if (data) {
      it.lines = data.ingredients;
      it.servings = data.servings;
      it.minutes = data.minutes;
      it.method = data.method;
    }
  }
  if (it.method.length === 0) it.method = stepsIn(it.whole, { loose: !url });
  it.method = cutLong(it.method).slice(0, MAX_STEPS);
  return it;
}

interface Found {
  name: string;
  servings: number | null;
  items: OutItem[];
  source: 'structured' | 'inferred' | 'plain';
  minutes: number | null;
}

/**
 * The name, the servings and the ingredients.
 *
 * Every way in ends at an explicit list wherever one can be found: the page's
 * own recipe data, its markup, or the list in its text, under a video or in a
 * paste. Only a text without one falls through to "here it is, find the list",
 * which is the shape that lost three ingredients off the top.
 */
async function ingredientsOf(req: Request, from: Source): Promise<Found | No> {
  const { whole, title, minutes } = from;
  let { lines, servings } = from;
  const structured = lines != null;

  let above: string[] = [];
  if (!lines || servings == null) {
    const list = listIn(whole);
    lines ??= list?.lines ?? null;
    above = list?.above ?? [];
    // The few lines over the list are where "4 Portionen" stands.
    servings ??= servingsIn(besideTitle(whole, title)) ?? servingsIn(list ? [title, ...list.near].join('\n') : `${title}\n${whole.slice(0, 600)}`);
  }

  // No ingredient takes this long to say, and every character is paid for.
  lines = lines && lines.map((l) => l.slice(0, 200));

  const excerpt = relevantPart(whole, MAX_TEXT);
  const heading = title || above.slice(0, 3).join(' | ').slice(0, 200);
  const payload = JSON.stringify(
    lines ? { title: heading, servings, ingredientLines: lines } : { title: heading, text: excerpt },
  );
  if (!lines && excerpt.length < 8) return { why: 'no_recipe' };

  /** The recipe as far as code can read it, for when the AI has no answer. */
  const plainly = (otherwise: No): Found | No => {
    const items = (lines ?? []).flatMap(itemsFromLine);
    if (items.length < 2) return otherwise;
    return { name: cleanTitle(title || above[0] || ''), servings, items, source: 'plain', minutes };
  };

  // Sixty ingredients at about 65 tokens.
  const MAX_TOKENS = 4000 + THINKING_ROOM;
  const guard = await reserveBudget(req, 'recipe-import', SYSTEM_PROMPT + payload, MAX_TOKENS);
  if (guard.denied) {
    const no: No = { why: 'busy', says: guard.denied };
    // Over the limit, or the budget is spent. Anything else it says stands.
    return guard.denied.status === 429 || guard.denied.status === 503 ? plainly(no) : no;
  }

  const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
  let message: Anthropic.Message;
  try {
    message = await guard.charge(() =>
      anthropic.messages.create({
        model: FAST_MODEL,
        max_tokens: MAX_TOKENS,
        ...LOW_EFFORT,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: payload }],
      }),
    );
  } catch {
    // Overloaded or down. The app says "try again later" to this one.
    return plainly({ why: 'busy' });
  }

  const raw = textOf(message);
  const answer = readAnswer(raw);
  const name = cleanTitle(answer.name || title || above[0] || '');
  // What the page says about servings wins; the model's number has to be in
  // what it was shown.
  const shownText = payload.replace(/\\(["\\])/g, '$1').replace(/\\[nrt]/g, ' ');
  if (servings == null && answer.servings != null && new RegExp(`(?<!\\d)${answer.servings}(?!\\d)`).test(shownText)) {
    servings = clampServings(answer.servings);
  }
  const items = answer.items.length > 0 ? sanitizeItems(answer.items, shownText, lines ?? [], answer.language) : [];
  if (items.length === 0) return plainly({ why: 'no_recipe' });

  // `source` tells the client which path answered, so a scraped result can be
  // trusted more than an inferred one if that ever matters.
  return { name: name.slice(0, 60), servings, items, source: structured ? 'structured' : 'inferred', minutes };
}

const namesOf = (items: readonly OutItem[]): string[] => items.map((i) => i.name);

/* ------------------------------------------------------------------------ */
/* Reading on without the phone                                              */
/* ------------------------------------------------------------------------ */

interface Order {
  url: string;
  text: string;
  /** Read already, under these names, and only the steps are wanted. */
  names: string[];
  /** Asks what has come of it, and does not start anything. */
  look: boolean;
}

/**
 * The longest a worker lives is 150 seconds, or 400 on the paid plan. A reading
 * that has not said anything for this long is not coming any more.
 */
const LOST_AFTER_MINUTES = 3;

/**
 * From the link or the text to the finished recipe. `tell` answers the phone and
 * may be called into nothing; what counts is what is written down.
 *
 * What a website says in its own words is never among it.
 */
async function readToTheEnd(req: Request, key: string, order: Order, tell: (r: Response) => void): Promise<void> {
  const caller = callerBucket(req);
  const job = await readJob(caller, key, LOST_AFTER_MINUTES);
  if (job?.status === 'done') return tell(Response.json(job.result));
  if (job?.status === 'failed') return tell(refusal((job.error ?? 'busy') as Why));
  if (job) {
    return tell(job.result ? Response.json({ ...job.result, more: true }) : Response.json({ status: 'running' }, { status: 202 }));
  }
  if (order.look) return tell(Response.json({ error: 'nothing under this key' }, { status: 404 }));

  // Not waited for: the phone should not be. The next line of the diary is.
  let last = writeJob(caller, key, 'running', null, null);
  const file = (status: JobStatus, result: unknown, error: Why | null = null) =>
    (last = last.then(() => writeJob(caller, key, status, result, error)));
  const end = async (result: unknown) => {
    tell(Response.json(result));
    await file('done', result);
  };
  const giveUp = async ({ why, says }: No) => {
    tell(says ?? refusal(why));
    await file('failed', null, why);
  };

  try {
    const from = await sourceOf(order.url, order.text);
    if (!from) return await giveUp({ why: 'unreachable' });

    let names = order.names;
    let recipe: Found | null = null;
    if (names.length === 0) {
      const found = await ingredientsOf(req, from);
      if ('why' in found) return await giveUp(found);
      recipe = found;
      names = namesOf(found.items);
    }
    if (from.method.length === 0) return await end({ ...recipe, steps: null });
    if (!order.url) return await end({ ...recipe, steps: readySteps(from.method, names) });

    if (recipe) {
      tell(Response.json({ ...recipe, more: true }));
      await file('running', recipe);
    }
    const read = await shortenSteps(req, strings(from.method, MAX_STEPS, 4000), strings(names, 60, 60));
    await end(read.refused ? { ...recipe, steps: null, busy: true } : { ...recipe, steps: read.steps });
  } catch (err) {
    console.log(JSON.stringify({ at: 'recipe-import.failed', why: String((err as Error)?.name ?? err) }));
    await giveUp({ why: 'busy' });
  } finally {
    await sweepJobs();
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return Response.json({ error: 'Body must be {"url"} or {"text"}' }, { status: 400 });
  }

  const url = typeof body.url === 'string' ? body.url.trim() : '';
  // Room for a whole blog page with the recipe at the end. What goes to the AI
  // is bounded separately: an unbounded paste is an unbounded bill.
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 60000).normalize('NFC') : '';
  // Chosen by the app before it sent anything. The receipts have theirs in the
  // same table, so these say what they are.
  const key = typeof body.key === 'string' && /^[\w-]{8,64}$/.test(body.key) ? `recipe:${body.key}` : null;
  const look = key != null && body.look === true;

  if (!url && !text && !look) return Response.json({ error: 'Give a url or some text' }, { status: 400 });

  if (key) {
    // The headers say who asks, and are gone once the phone has hung up.
    const who = new Request('http://korb', { headers: new Headers(req.headers) });
    return new Promise<Response>((tell) => {
      const work = readToTheEnd(who, key, { url, text, names: strings(body.ingredients, 60, 60), look }, tell);
      // Handed over before the first of it is done: a request nobody waits for
      // any more can be torn down, and with it what is not registered here.
      (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(work);
    });
  }

  const from = await sourceOf(url, text);
  if (!from) return refusal('unreachable');
  const found = await ingredientsOf(req, from);
  if ('why' in found) return found.says ?? refusal(found.why);
  if (from.method.length === 0) return Response.json(found);
  return Response.json(url ? { ...found, method: from.method } : { ...found, steps: readySteps(from.method, namesOf(found.items)) });
});

// Deliberately absent: the page, its text and its author's steps. They live for
// as long as the reading takes. What came of it waits for the phone for a day,
// and what is kept is kept by the app, in the person's own recipes: the
// ingredients, the link, and the steps once they are Korb's own words or were
// theirs to begin with.

/** Test seam: the pure helpers, so check-recipe.mjs can exercise them. */
export const __test = {
  sanitizeItems,
  ingredientLinesFromText,
  parseAmount,
  convertAmount,
  metricInLine,
  groundedIn,
  nameFromSource,
  wordsOf,
  headingOf,
  parseServings,
  cleanTitle,
  servingsIn,
  besideTitle,
  visibleLines,
  stepsIn,
  pageTitle,
  scrapeJsonLd,
  scrapeMarkup,
  jsonAfter,
  SYSTEM_PROMPT,
};
