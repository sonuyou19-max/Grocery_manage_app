// Supabase Edge Function: suggest-swaps
// Three lighter alternatives for one high-impact grocery item, as a ladder:
// an easy like-for-like swap, a plant-based stand-in, and a whole-food change.
//
// Called only when a shopper TAPS one of their own heavy items on the Climate
// Mix page. That matters for cost as much as for tone: the call is gated behind
// a deliberate finger rather than fired for every row on a screen, so the ceiling
// is "items a person was curious enough to open", not "items they own".
//
// Every answer is cached in item_swaps by (folded term, locale), so the second
// household to wonder about beef pays nothing — and the cache is checked BEFORE
// the budget is reserved, because a cache hit is not an AI call and must not
// consume anyone's daily allowance.
//
// Deploy:  supabase functions deploy suggest-swaps
// Secrets: supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
//          (the same key the other functions use; nothing new to set)

import Anthropic from 'npm:@anthropic-ai/sdk@0.39.0';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { FAST_MODEL, LOW_EFFORT, textOf, THINKING_ROOM } from '../_shared/ai-model.ts';
import { canonicalize } from '../_shared/canonical.ts';
import { EMOJI_ALLOWLIST, isAllowedEmoji, isShareableTerm } from '../_shared/emoji-allowlist.ts';
import { fold } from '../_shared/fold.ts';
import { offerToLexicon } from '../_shared/lexicon.ts';
import { callerBucket, reserveBudget } from '../_shared/rate-limit.ts';
import { swapProblems } from '../_shared/swap-check.ts';

/** Mirrors packages/shared. Deno cannot import from the workspace. */
const CATEGORIES = [
  'fruit_veg', 'dairy_eggs', 'meat_fish', 'bakery', 'pantry',
  'frozen', 'drinks', 'household', 'personal_care', 'other',
] as const;
const GROUPS = ['protein', 'carbs', 'produce', 'fats', 'other', 'nonfood'] as const;

/**
 * The canonical vocabulary: what the item ASKED ABOUT fundamentally is, as one
 * form-encoded slug. Stored on the row (migration 0035) so distinct spellings of
 * one product can later be seen as the same thing — for now to be measured, not
 * yet to redirect a lookup.
 *
 * Form-encoded where form changes the right answer, which is the whole reason a
 * steak must not be handed mince: beef_mince and beef_whole_cut are two keys, so
 * are cheese_hard and cheese_grated. Coarser elsewhere, where it does not.
 *
 * Only high-impact items are ever tapped (Heavy Hitters shows `high` only), so
 * this leans to the heavy foods; `other` is the honest escape when none fits,
 * and a hallucinated key outside this list is dropped rather than stored.
 */
const CANONICAL_KEYS = [
  'beef_mince', 'beef_whole_cut', 'beef_roast', 'beef_stew', 'beef_processed',
  'lamb_mince', 'lamb_whole_cut', 'veal',
  'pork_whole_cut', 'pork_mince', 'pork_processed',
  'chicken_whole_cut', 'chicken_mince', 'chicken_processed', 'turkey',
  'fish_white', 'fish_oily', 'fish_processed', 'prawns_shellfish',
  'cheese_hard', 'cheese_soft', 'cheese_blue', 'cheese_grated', 'cheese_processed',
  'butter', 'ghee', 'cream', 'milk', 'yogurt', 'ice_cream', 'eggs',
  'oil', 'chocolate', 'cocoa', 'coffee', 'tea', 'rice',
  'other',
] as const;

/** The app's seven, mirrored by the CHECK in migration 0033. */
const LOCALES = ['en', 'de', 'fr', 'it', 'es', 'nl', 'pl'] as const;
type Locale = (typeof LOCALES)[number];

const LANGUAGE: Record<Locale, string> = {
  en: 'English',
  de: 'German',
  fr: 'French',
  it: 'Italian',
  es: 'Spanish',
  nl: 'Dutch',
  pl: 'Polish',
};

let admin: SupabaseClient | null = null;
function adminClient(): SupabaseClient {
  if (!admin) {
    admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false } },
    );
  }
  return admin;
}

/**
 * Which generation of the prompt below produced an answer.
 *
 * Part of item_swaps' key (migration 0034). BUMP THIS whenever a change to the
 * prompt would change the answers — every cached row from an older version
 * becomes invisible rather than wrong-but-served, and warms again on the next
 * reader. Leaving it alone after a real prompt change is the failure mode this
 * exists to prevent: the improvement ships and nobody who already asked ever
 * sees it.
 *
 *   1  first version. One worked example, beef mince, which anchored the model
 *      hard enough that a steak got mince suggested back.
 *   2  format-aware: read the FORM the shopper bought and keep it.
 *   3  form rule extended past meat — solid before liquid — and the dairy
 *      ladder named, because cheese was answering rung 2 with a seasoning
 *      (nutritional yeast) and rung 3 with a sauce (cashew cream). Neither is
 *      something you slice onto bread.
 *   4  two holes closed. Rung 1 was offering CONCENTRATED versions of the same
 *      animal product — ghee for butter — which is heavier per kilo, not
 *      lighter. And anything that was not meat or dairy fell through the ladder
 *      entirely: coffee answered ok:false, because the model could find no
 *      "lighter coffee" and no "plant-based coffee" and the shape demands all
 *      three rungs. Also tells the model the item name may be in any language.
 *   5  the concentration rule from 4 said "the same ANIMAL product", so it did
 *      not stop cocoa powder being offered for chocolate — the identical
 *      mistake, one crop over. Generalised to any product, with the test named:
 *      which ingredient makes this heavy, and does the answer contain more of it
 *      per kilo. Version 4's own chocolate example was wrong for the same
 *      reason and is replaced; dark chocolate has MORE cocoa, not less.
 *   6  the answer now also carries a canonical key for the item asked about
 *      (migration 0035). No change to the RUNGS' quality — but it is a change to
 *      the output shape and the key is part of what a row means, so a row from
 *      version 5 has no key and must re-ask to get one, which the bump ensures.
 *   7  stocks and condiments. "Beef stock cubes" came back with nothing: the
 *      ladder was written for foods on a plate and drinks in a cup, so a
 *      flavouring made from meat fit nowhere and the model refused rather than
 *      offer vegetable stock. Now spelled out — a thing that flavours a pot is
 *      answered with other things that flavour a pot.
 */
const PROMPT_VERSION = 7;

/*
 * The three rungs are named in the prompt because they are a designed ladder,
 * not a ranked list of "greener foods". Asking for three alternatives without
 * saying what each rung is for reliably produced three versions of the same
 * answer — three kinds of bean for beef — which is useless to the one shopper
 * who will not eat beans and reads as a lecture to everyone else.
 *
 * The tone rules are load-bearing, not decoration. This app deleted a
 * suggestions feature once for being preachy (see lib/eco.ts), and a model
 * asked for "climate-friendly swaps" volunteers guilt unprompted.
 */
const SYSTEM_PROMPT = `You suggest lighter-footprint grocery alternatives.

Given one grocery item with a high climate footprint, reply with exactly three
alternatives a supermarket shopper could buy instead, as a ladder.

The item name arrives as the shopper typed it, in ANY of the languages this app
ships — "Kawa" is coffee, "Kaas" is cheese, "Rindfleisch" is beef. Work out what
the food is first. Never refuse because a name is unfamiliar; refuse only when
the thing genuinely is not food or genuinely has no lighter alternative.

FIRST read the FORM the shopper bought, not just the food. "Steak", "ground
beef", "stewing beef", "beef roast", "sliced ham", "cheese block" and "grated
cheese" are different products that get bought for different meals, and an
alternative in the wrong form is useless however light it is. Nobody grills
mince, and nobody slices a sauce onto bread.

So: a solid stays a solid, sliced stays sliced, grated stays gratable, a spread
stays spreadable. Never answer a solid food with a liquid, a cream or a
seasoning while a solid alternative exists. Reach for a sauce or a sprinkle only
when the thing asked about was one.

Then, keeping that form:

1. The easy swap — the same kind of product in the SAME FORM, noticeably
   lighter. Steak becomes a chicken breast, not chicken mince. Ground beef
   becomes turkey mince. Stewing beef becomes diced chicken thigh. Hard cheese
   becomes a fresh, high-moisture cheese: ricotta, cottage cheese, feta.
2. The plant-based stand-in — a manufactured product that plays the same part,
   in the same form. This rung is a 1:1 REPLACEMENT and nothing else: if the
   shopper could not use it the same way, it does not belong here. Steak becomes
   a plant-based steak or seitan steak; ground beef becomes plant-based mince;
   sliced ham becomes plant-based deli slices; cheese becomes plant-based
   cheddar slices or a vegan mozzarella block — NOT nutritional yeast, which is
   a seasoning, and NOT cashew cream, which is a sauce.
3. The whole-food change — an unprocessed plant food or simple store-cupboard
   staple that fills the same place on the plate. This is the rung where a
   seasoning or a spread is finally the right answer. Steak becomes portobello
   mushrooms; ground beef becomes lentils; stewing beef becomes butter beans;
   cheese becomes nutritional yeast flakes; butter becomes olive oil.

NEVER answer with a more CONCENTRATED form of the same product. Ghee is butter
with the water cooked out — about 1.25 kg of butter per kilo — so it is HEAVIER
than butter, not lighter. This applies to plants exactly as much as to animals:
cocoa powder is not lighter than a chocolate bar, because cocoa is the part of
the bar that carries the footprint and the powder is that part with the sugar
and milk removed. The same trap catches cream for milk, condensed milk for milk,
hard cheese for a soft one, tomato puree for tomatoes, and any oil for the crop
it is pressed from. Ask which ingredient makes the item heavy, and never answer
with MORE of that ingredient per kilo.

If the only same-family option is more concentrated, use a diluted, reduced-fat
or bulked-out version instead — butter becomes a light spread or a
butter-and-oil blend; chocolate becomes a bar bulked out with nuts, raisins or
wafer, so there is less cocoa in the same bar — or skip straight to what rung 2
would have been.

The three rungs apply to everything, not only meat and dairy. For a drink or a
store-cupboard good, read them the same way: rung 1 is a lighter version of the
same thing, rung 2 is a manufactured substitute used the same way, rung 3 is a
different product that fills the same moment. Coffee becomes instant coffee,
then a chicory or barley coffee substitute, then tea. Chocolate becomes a bar
bulked out with nuts or raisins, then a carob bar, then dried fruit and nuts —
NOT dark chocolate, which has more cocoa per bar and is therefore heavier than
the chocolate asked about, not lighter. A food with no lighter version of ITSELF
still has rungs 2 and 3, so reach for those rather than refusing.

A STOCK, BOUILLON, BROTH, GRAVY or other flavouring made from meat is a real
case of that, and must NOT be refused: it flavours a pot, so its rungs are other
things that flavour a pot. A beef stock cube becomes a chicken or fish stock cube
(lighter meat), then a vegetable or mushroom stock cube (the manufactured
plant-based stand-in), then yeast extract, miso or dried herbs and pepper (the
whole-food seasoning). Keep the FORM — a cube stays a cube, a paste stays a
paste, a liquid stock stays liquid — the same rule as everywhere else. The same
shape covers a fish sauce, a shrimp paste or a meat gravy granule.

Those examples are illustrations of the three rungs, not a menu to pick from.
The constraint that each rung be genuinely lighter than the item ASKED ABOUT
always wins: if a listed example is not lighter than what the shopper bought,
choose something else rather than using it.

If the item names no form at all ("beef", "cheese", "coffee"), do NOT invent
one: answer with the plainest common version of each rung.

Rules:
- Product names a shopper would write on a list, 1-3 words each.
- Every name in %{language}, spelled as a shopper in that country would write
  it. Do not answer in English unless %{language} is English.
- Each rung genuinely lighter than the item asked about, and rung 3 lighter
  than rung 1.
- Never repeat the item asked about, and never repeat a rung.
- No sentences, no reasons, no encouragement, no judgement. Names only.
- If the item is not food, or has no sensible lighter alternative, reply
  {"ok": false}.

For EACH rung also give the fields below. They cost a few tokens on a call
already being made, and without them the app has to ask a second time — once to
draw the row and again the moment somebody adds it to a list.

category is one of: ${CATEGORIES.join(', ')}.
group is the coarse food group, one of: ${GROUPS.join(', ')}.
emoji MUST be copied exactly from this list, nothing else:
${EMOJI_ALLOWLIST.join(' ')}
Pick the closest match for what the food IS.

Also give ONE "key" for the ITEM ASKED ABOUT — not the rungs — the slug from
this list that best describes what the shopper bought. It exists to group
different wordings of the same product: "sharp cheddar" and "mature cheddar" are
both cheese_hard; a steak is beef_whole_cut and mince is beef_mince, because
those are different products. Match the FORM, the same way the rungs do. Use
"other" only when nothing here fits.
key is one of: ${CANONICAL_KEYS.join(', ')}.

Reply with JSON only, no prose:
{"ok": true, "key": "...", "tiers": [
  {"name": "...", "emoji": "...", "category": "...", "group": "..."},
  {"name": "...", "emoji": "...", "category": "...", "group": "..."},
  {"name": "...", "emoji": "...", "category": "...", "group": "..."}
]}`;

/** Pull the outermost JSON object out of a possibly-noisy model response. */
function extractJson(raw: string): string {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  return start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned;
}

/**
 * A suggestion the table will accept.
 *
 * Length matches the CHECK in 0033 rather than being merely "sensible": a value
 * this rejects is one the insert would refuse anyway, and finding that out here
 * costs nothing while finding it out there loses the whole answer.
 */
function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 40) return null;
  return name;
}

/** One rung, as the client receives it. */
interface Rung {
  name: string;
  /** Null when the model gave something outside the allowlist. */
  emoji: string | null;
  category: string | null;
  group: string | null;
}

function pick<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

/**
 * Read one rung out of the model's answer.
 *
 * The NAME is required and everything else is optional, because they fail
 * differently. Without a name there is no rung. Without an emoji the client
 * falls back to its own category glyph, which is a slightly worse row rather
 * than a broken one — so a single out-of-allowlist emoji must not throw away a
 * ladder that is otherwise correct.
 */
function readRung(value: unknown): Rung | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const name = cleanName(raw.name);
  if (!name) return null;
  const emoji = typeof raw.emoji === 'string' && isAllowedEmoji(raw.emoji) ? raw.emoji : null;
  return {
    name,
    emoji,
    category: pick(raw.category, CATEGORIES),
    group: pick(raw.group, GROUPS),
  };
}

interface Ladder {
  tiers: [Rung, Rung, Rung];
  /** The item's canonical key; see CANONICAL_KEYS. Null when it is not one. */
  key: string | null;
}

/** The model's answer: three rungs, 'none' when it declined, null when unreadable. */
function readLadder(raw: string): Ladder | 'none' | null {
  try {
    const parsed = JSON.parse(extractJson(raw)) as { ok?: boolean; key?: unknown; tiers?: unknown };
    if (parsed.ok === false) return 'none';
    if (!Array.isArray(parsed.tiers)) return null;
    const rungs = parsed.tiers.map(readRung);
    // All three or none. Two rungs of a three-rung ladder is not a smaller
    // answer, it is a different and worse one — the shape is the meaning.
    if (rungs.length !== 3 || !rungs.every((r): r is Rung => r !== null)) return null;
    // A key the model invented would fragment the very grouping the column
    // exists for, so an unknown one is dropped to null.
    return { tiers: rungs as [Rung, Rung, Rung], key: pick(parsed.key, CANONICAL_KEYS) };
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const body = await req.json().catch(() => ({}));
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const locale = (LOCALES as readonly string[]).includes(body?.locale)
    ? (body.locale as Locale)
    : 'en';

  // Bounded because it goes into the prompt, and every character of it is billed.
  if (!name || name.length > 100) {
    return Response.json({ error: 'Body must be {"name": string} (1-100 chars)' }, { status: 400 });
  }

  // fold makes "Beef" and "beef " one key; canonicalize makes "Sharp Cheddar",
  // "Mature Cheddar" and "Organic Cheddar" one key too, so the first spelling
  // tapped warms the row the rest hit for free. The ORIGINAL name still goes to
  // the model below — canonicalisation only decides which cache slot the answer
  // lives in, and dropping "sharp" does not change what's lighter than cheddar.
  const term = canonicalize(fold(name));
  // The same gate the lexicon uses. A term too long or too odd to share is one
  // that probably carries a person's own words ("beef for sarah's party"), and
  // it must not reach a table every household reads through.
  if (!isShareableTerm(term)) {
    return Response.json({ ok: false, reason: 'term' });
  }

  const db = adminClient();

  // Cache first, and BEFORE reserveBudget. A hit is not an AI call; charging a
  // caller's daily allowance for one would mean the more popular a term became,
  // the more it cost to look up.
  const { data: cached } = await db
    .from('item_swaps')
    .select('tier1, tier2, tier3')
    .eq('term', term)
    .eq('locale', locale)
    // Rows from an older prompt are not answers to the current question. See
    // PROMPT_VERSION.
    .eq('prompt_version', PROMPT_VERSION)
    .maybeSingle();

  // Rows saved before answers were checked are held to the same rules, and one
  // that breaks them is asked for again and replaced below.
  if (cached && swapProblems(name, [cached.tier1, cached.tier2, cached.tier3], locale).length === 0) {
    /*
     * The names are cached here; their emoji, category and group are NOT, and
     * deliberately are not. item_lexicon is already the app's term → metadata
     * store and every client syncs it, so copying those three fields into
     * item_swaps as well would be the same facts in two tables, free to drift.
     *
     * One extra read fills them in, and it is a read rather than a model call —
     * which is the whole point of getting here.
     */
    const names: string[] = [cached.tier1, cached.tier2, cached.tier3];
    const terms = names.map(fold);
    const { data: known } = await db
      .from('item_lexicon')
      .select('term, emoji, category, food_group')
      .in('term', terms);

    const byTerm = new Map(
      (known ?? []).map((r) => [
        r.term as string,
        { emoji: r.emoji as string | null, category: r.category as string | null, group: r.food_group as string | null },
      ]),
    );

    return Response.json({
      ok: true,
      cached: true,
      tiers: names.map((n, i) => ({
        name: n,
        emoji: byTerm.get(terms[i])?.emoji ?? null,
        category: byTerm.get(terms[i])?.category ?? null,
        group: byTerm.get(terms[i])?.group ?? null,
      })),
    });
  }

  const system = SYSTEM_PROMPT.replace(/%\{language\}/g, LANGUAGE[locale]);

  // Three rungs of four short fields, plus JSON punctuation. Raised from 120
  // when the emoji, category and group were added: a truncated response parses
  // as nothing and costs the whole call, so the ceiling has to clear the
  // biggest honest answer with room to spare. Declared once, because the budget
  // guard has to know it before the call and the two must not drift apart.
  const MAX_TOKENS = 480 + THINKING_ROOM;
  const guard = await reserveBudget(req, 'suggest-swaps', system + name, MAX_TOKENS);
  if (guard.denied) return guard.denied;

  const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
  const ask = async (messages: Anthropic.MessageParam[]) => {
    const message = await guard.charge(() =>
      anthropic.messages.create({
        model: FAST_MODEL,
        max_tokens: MAX_TOKENS,
        ...LOW_EFFORT,
        system,
        messages,
      }),
    );
    return textOf(message);
  };

  const question: Anthropic.MessageParam = { role: 'user', content: name };
  let raw: string;
  try {
    raw = await ask([question]);
  } catch {
    return Response.json({ error: 'busy' }, { status: 503 });
  }

  let answer = readLadder(raw);
  // The model looked at the food and has nothing for it. The one case that may
  // be shown as "there is no lighter alternative".
  if (answer === 'none') return Response.json({ ok: false, reason: 'no-answer' });

  // One more try for an answer that cannot be shown, saying what was wrong.
  const problemsIn = (a: Ladder | null) =>
    a ? swapProblems(name, a.tiers.map((t) => t.name), locale, a.key) : ['That was not the JSON asked for.'];
  let problems = problemsIn(answer);
  if (problems.length > 0) {
    const again = await ask([
      question,
      { role: 'assistant', content: raw || '{}' },
      { role: 'user', content: `${problems.join('\n')}\n\nAnswer again, JSON only.` },
    ]).catch(() => '');
    const second = readLadder(again);
    if (second === 'none') return Response.json({ ok: false, reason: 'no-answer' });
    answer = second;
    problems = problemsIn(answer);
  }
  // Not "there is nothing lighter": that would be a claim about the food.
  if (!answer || problems.length > 0) {
    return Response.json({ error: 'no usable answer' }, { status: 502 });
  }
  const { tiers, key } = answer;

  /*
   * Fire-and-forget, and two separate writes because they answer to two
   * different tables with two different lifetimes.
   *
   * item_swaps is the ladder: which three foods stand in for this one, in this
   * language. Overwriting, because a row that is already there and was not
   * served is one that broke the rules.
   *
   * item_lexicon is what each suggested food IS — emoji, category, group. That
   * belongs there and nowhere else, so a suggestion the shopper adds to a list
   * arrives already classified and costs no second call to categorize. It goes
   * through the same publication gates as any other term; `generic: true`
   * because these names are ours, not something a user typed.
   */
  const writes = Promise.all([
    db
      .from('item_swaps')
      .upsert(
        {
          term,
          locale,
          prompt_version: PROMPT_VERSION,
          canonical_key: key,
          tier1: tiers[0].name,
          tier2: tiers[1].name,
          tier3: tiers[2].name,
        },
        { onConflict: 'term,locale,prompt_version' },
      )
      .then(() => {}),
    ...tiers
      .filter((r) => r.emoji)
      .map((r) =>
        offerToLexicon(
          {
            term: r.name,
            emoji: r.emoji as string,
            category: r.category,
            generic: true,
            group: r.group,
          },
          callerBucket(req),
        ),
      ),
  ]).then(() => {});

  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
    .EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(writes);
  else void writes;

  return Response.json({ ok: true, cached: false, tiers });
});
