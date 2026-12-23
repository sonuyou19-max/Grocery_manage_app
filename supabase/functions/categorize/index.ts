// Supabase Edge Function: categorize
// Classifies a single grocery item name into one of Korb's fixed categories,
// and — in the same call, so each is ~free — a coarse food group for the basket
// balance insight, an emoji for the item row, and whether the term is generic
// enough to share. Called only for items the on-device keyword map, the shared
// lexicon and the local cache all failed to resolve.
//
// Piling four answers into one call is the whole cost story of this function.
// The request, the model load and the round trip are paid once; each extra
// field is a handful of output tokens. A separate "get me an emoji" endpoint
// would have doubled the calls to answer a question we were already asking.
//
// The answer also goes into the shared item_lexicon so the next person to type
// the same word gets it for free, with no call at all. Publication is gated —
// see migration 0019 and _shared/lexicon.ts.
//
// Deploy:  supabase functions deploy categorize
// Secrets: supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
//          supabase secrets set LEXICON_SALT=$(openssl rand -hex 32)
//          (without LEXICON_SALT the function still answers; it just stops
//           contributing to the shared lexicon — see offerToLexicon)

import Anthropic from 'npm:@anthropic-ai/sdk@0.39.0';

import { FAST_MODEL, LOW_EFFORT, textOf, THINKING_ROOM } from '../_shared/ai-model.ts';
import { EMOJI_ALLOWLIST, isAllowedEmoji } from '../_shared/emoji-allowlist.ts';
import { offerToLexicon } from '../_shared/lexicon.ts';
import { callerBucket, reserveBudget } from '../_shared/rate-limit.ts';

const CATEGORIES = [
  'fruit_veg', 'dairy_eggs', 'meat_fish', 'bakery', 'pantry',
  'frozen', 'drinks', 'household', 'personal_care', 'other',
] as const;
type Category = (typeof CATEGORIES)[number];

const GROUPS = ['protein', 'carbs', 'produce', 'fats', 'other', 'nonfood'] as const;
type Group = (typeof GROUPS)[number];

// Kept in step with UNITS in packages/shared and the CHECK on
// item_lexicon.unit (migration 0021). Deno can't import from the workspace, so
// this is a copy — the CHECK is what stops the two drifting silently.
const UNITS = ['g', 'kg', 'ml', 'L', 'pcs'] as const;
type Unit = (typeof UNITS)[number];

// Kept in step with CARBON_TIERS in packages/shared and the CHECK on
// item_lexicon.carbon (migration 0027). Same copy-and-CHECK arrangement as
// UNITS above, for the same reason: Deno cannot import from the workspace.
const CARBONS = ['low', 'medium', 'high'] as const;
type Carbon = (typeof CARBONS)[number];

const SYSTEM_PROMPT = `You classify a single grocery item. The name may be in ANY
language — Hindi, Turkish, Arabic, anything — not only the ones this app ships in.
Return ONLY a JSON object, no prose, no code fences. EVERY key is required:
{"category": "...", "group": "...", "emoji": "...", "generic": true, "unit": "...", "carbon": "...", "tip": "..."}
category is one of: ${CATEGORIES.join(', ')}.
- produce/herbs -> fruit_veg; milk/cheese/eggs -> dairy_eggs; fresh meat/fish -> meat_fish;
  bread/pastries -> bakery; dry/canned/staples/condiments -> pantry; frozen goods -> frozen;
  beverages -> drinks; cleaning/paper/kitchen -> household; toiletries/cosmetics -> personal_care;
  if genuinely unclear, other.
group is the coarse food group, one of: ${GROUPS.join(', ')}.
- meat/fish/eggs/tofu/beans/lentils/high-protein dairy -> protein;
  bread/pasta/rice/cereal/potato/sugar/flour -> carbs;
  fresh fruit & vegetables -> produce;
  oils/butter/nuts/seeds/avocado -> fats;
  drinks/snacks/sweets/condiments or unclear food -> other;
  cleaning/toiletries/anything not eaten -> nonfood.
emoji MUST be copied exactly from this list, nothing else:
${EMOJI_ALLOWLIST.join(' ')}
Pick the closest match. For a branded product pick the emoji for what is inside
the packet, not the packet. If nothing fits, use the one that best matches the
category you chose.
generic is a boolean: true if this is an ordinary grocery product that any
shopper in Europe might write on a list, in any language. false for anything
personal, one-off, or not really a product — a person's name, a note to self, a
specific shop or address, a medication brand, a gift description, gibberish.
When in doubt, false.
unit is how a European shopper normally BUYS this item, one of: ${UNITS.join(', ')},
or null. Answer with a unit ONLY when one is clearly standard for the product:
milk -> L, potatoes -> kg, bread -> pcs, coffee -> g, olive oil -> ml.
Use null whenever it is genuinely a toss-up — yoghurt sold in both small pots
and big tubs, sauces that come in bottles and jars, anything you would have to
guess at. null is a good answer and is expected often; the app leaves the choice
to the user, which is much better than a confident wrong unit they have to
notice and undo. Do not pick a unit just because the category usually uses it.
carbon is the item's climate impact band, one of: ${CARBONS.join(', ')}, or null.
Judge it by emissions PER KILOGRAM of the product, using global averages, not by
how much of it someone eats:
- high  -> beef, lamb, hard cheese, butter, farmed prawns, chocolate, coffee;
- medium -> pork, chicken, eggs, fish, cow's milk, cream, yoghurt, rice, oils;
- low   -> vegetables, fruit, grains, bread, pasta, potatoes, legumes, tofu,
           nuts, plant milks.
Use null for anything not eaten or drunk — cleaning products, toiletries, pet
food, a note to self — and for anything you genuinely cannot place. Do not
guess: the app has its own table for the items that matter and falls back to
the food group, so null costs nothing and a wrong band is a wrong number in a
score people are trying to improve.
tip is ONE short sentence on how to keep this item well at home, or null.

- Storage only. Where it lives, what it likes, what shortens its life. "Keep
  spinach unwashed in the fridge with a dry paper towel." "Bananas brown faster
  next to apples." "Once opened, olive oil is happiest in a dark cupboard."
- NEVER say how long something keeps, in days, weeks or months, and never that
  something cooked, raw or chilled may stand at room temperature. Somebody will
  rely on it.
- NEVER say anything about nutrition or health. Not what it contains, not what
  it is good for, not vitamins, minerals, protein, calories, fibre, immunity,
  digestion or wellbeing. Those are regulated claims in Europe and this is a
  sentence about a fridge. A tip that mentions any of it is thrown away.
- Under 140 characters, one sentence, plain text. No links, no lists, no
  markup, no brand names.
- null whenever there is nothing specific worth saying. Most pantry staples
  keep perfectly well in a cupboard and need no advice at all, and "store in a
  cool dry place" on forty items is noise the reader learns to skip. null is a
  good answer and is expected often.`;

/** Pull the outermost JSON object out of a possibly-noisy model response. */
function extractJson(raw: string): string {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  return start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned;
}

/** Nothing anybody buys is called more than this. */
const MAX_NAME = 100;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  // Bounded because it goes into the prompt, and every character of it is billed.
  const { name } = await req.json().catch(() => ({}));
  if (typeof name !== 'string' || !name.trim() || name.length > MAX_NAME) {
    return Response.json({ error: `Body must be {"name": string} (1-${MAX_NAME} chars)` }, { status: 400 });
  }

  // Six short fields plus JSON punctuation. Generous on purpose: a truncated
  // response parses as nothing and costs a whole call. Declared here rather
  // than inline because the budget guard has to know the ceiling before the
  // call, and the two must never drift apart.
  const MAX_TOKENS = 220 + THINKING_ROOM;
  const guard = await reserveBudget(req, 'categorize', SYSTEM_PROMPT + name, MAX_TOKENS);
  if (guard.denied) return guard.denied;

  const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });

  const message = await guard.charge(() =>
    anthropic.messages.create({
      model: FAST_MODEL,
      max_tokens: MAX_TOKENS,
      ...LOW_EFFORT,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: name.trim() }],
    }),
  );

  const raw = textOf(message);
  let category: Category = 'other';
  let group: Group | null = null;
  let emoji: string | null = null;
  let generic = false;
  let unit: Unit | null = null;
  let carbon: Carbon | null = null;
  // Never returned to this caller — it exists only to be offered to the shared
  // dictionary, which is the one place a tip is any use to anybody.
  let tip: string | null = null;
  try {
    const parsed = JSON.parse(extractJson(raw)) as {
      category?: string;
      group?: string;
      emoji?: string;
      generic?: boolean;
      unit?: string | null;
      carbon?: string | null;
    };
    if (parsed.category && (CATEGORIES as readonly string[]).includes(parsed.category)) {
      category = parsed.category as Category;
    }
    if (parsed.group && (GROUPS as readonly string[]).includes(parsed.group)) {
      group = parsed.group as Group;
    }
    // Membership test, not a shape test. Anything the model invented outside
    // the list is dropped and the client falls back to its category emoji —
    // a slightly generic icon beats an unvetted glyph on every customer's
    // screen. See _shared/emoji-allowlist.ts.
    if (isAllowedEmoji(parsed.emoji)) emoji = parsed.emoji;
    generic = parsed.generic === true;
    // Membership test again, and anything else — including the model deciding
    // to answer "piece" or "litre" — collapses to null, which is the same
    // outcome as it saying it wasn't sure. Falling back to a guess would
    // undo the whole point of letting it decline.
    if (typeof parsed.unit === 'string' && (UNITS as readonly string[]).includes(parsed.unit)) {
      unit = parsed.unit as Unit;
    }
    // Membership test once more. A band outside the three is not a near miss
    // to be coerced — it is evidence the model was improvising, and the client
    // has a food-group default that is right more often than an improvisation.
    if (typeof parsed.carbon === 'string' && (CARBONS as readonly string[]).includes(parsed.carbon)) {
      carbon = parsed.carbon as Carbon;
    }
    /*
     * The tip is the one field with no list to be a member of, so it is taken
     * as given here and judged by isShareableTip on the way into the table. The
     * judging happens THERE rather than here because the table is what publishes
     * it — this endpoint's own caller never sees the tip at all.
     */
    if (typeof parsed.tip === 'string') tip = parsed.tip;
  } catch {
    // leave defaults
  }

  // Offer the answer to the shared dictionary, but never make this caller wait
  // for it: they already have everything they asked for. EdgeRuntime.waitUntil
  // keeps the isolate alive for the write after the response has been sent;
  // where it isn't available the promise is simply left to run.
  if (emoji) {
    const write = offerToLexicon(
      { term: name.trim(), emoji, category, generic, unit, carbon, group, tip },
      callerBucket(req),
    );
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
      .EdgeRuntime;
    if (runtime?.waitUntil) runtime.waitUntil(write);
    else void write;
  }

  return Response.json({ category, group, emoji, unit, carbon });
});
