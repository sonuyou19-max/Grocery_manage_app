import { asUnit, type ItemCategory } from '@korb/shared';

import { categorizeSync } from '@/lib/categorize';
import { pictureFor } from '@/lib/item-picture';
import type { OutboxRow } from '@/lib/outbox-core';
import { lifeRemaining, normalizeKey, type ItemStat } from '@/lib/pantry-intel';
import type { Purchase } from '@/lib/purchase-log';
import {
  findStat,
  recipeCategory,
  reviewRows,
  scaleQuantity,
  type RecipeItem,
  type ReviewRow,
  type Shelf,
} from '@/lib/recipe';

/**
 * A recipe somebody kept: what is in it, what to do, and what can be worked out
 * from the two. No network and no React, so check-recipes can run all of it.
 */

export interface StepTimer {
  /** Where in the text the time stands, so it can be marked there. */
  at: number;
  len: number;
  seconds: number;
}

export interface RecipeStep {
  text: string;
  /** Which ingredients go in here, as places in `items`. */
  uses: number[];
  timers: StepTimer[];
  /** It says how much of something, and that does not follow the servings. */
  amounts?: true;
}

export interface Recipe {
  id: string;
  name: string;
  servings: number | null;
  minutes: number | null;
  sourceUrl: string | null;
  items: RecipeItem[];
  /** Null when they could not be read, and then the link is all there is. */
  steps: RecipeStep[] | null;
  /** The steps are the text somebody pasted, not one the AI shortened. */
  ownWords: boolean;
  createdAt: number;
}

export type RecipeDraft = Omit<Recipe, 'id' | 'createdAt'>;

/* ------------------------------------------------------------ in and out */

const SHELVES = new Set<unknown>(['tinned', 'dried', 'frozen']);
const whole = (n: unknown, max: number): number | null =>
  typeof n === 'number' && Number.isFinite(n) && Math.round(n) >= 1 && Math.round(n) <= max ? Math.round(n) : null;

/** Ingredients from anywhere: the reader, the server, or a copy on the phone. */
export function asItems(raw: unknown): RecipeItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((it: Record<string, unknown> | null) => {
    const name = String(it?.name ?? '').trim();
    if (!name) return [];
    return [
      {
        name,
        quantity: typeof it?.quantity === 'number' && it.quantity > 0 ? it.quantity : null,
        unit: asUnit(it?.unit),
        ...(SHELVES.has(it?.shelf) ? { shelf: it?.shelf as Shelf } : {}),
      },
    ];
  });
}

/**
 * Steps from anywhere, or null for "none that can be shown".
 *
 * A place in the list that does not exist, or a time outside the text, is left
 * out rather than trusted: it would be the wrong ingredient beside the pan.
 */
export function asSteps(raw: unknown, items: number): RecipeStep[] | null {
  if (!Array.isArray(raw)) return null;
  const steps = raw.flatMap((s: Record<string, unknown> | null) => {
    const text = String(s?.text ?? '').trim();
    if (!text) return [];
    const uses = (Array.isArray(s?.uses) ? s.uses : []).filter(
      (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < items,
    );
    const timers = (Array.isArray(s?.timers) ? s.timers : []).filter(
      (t: Partial<StepTimer> | null): t is StepTimer =>
        t != null && whole(t.seconds, 4 * 3600) != null && t.at! >= 0 && t.len! > 0 && t.at! + t.len! <= text.length,
    );
    return [{ text, uses, timers, ...(s?.amounts === true ? { amounts: true as const } : {}) }];
  });
  return steps.length > 0 ? steps : null;
}

const NAME_MAX = 120;

/** What the database accepts, whatever was read. */
export function tidyDraft(d: RecipeDraft): RecipeDraft {
  const items = asItems(d.items);
  return {
    name: d.name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim(),
    servings: whole(d.servings, 99),
    minutes: whole(d.minutes, 1440),
    sourceUrl: d.sourceUrl && siteOf(d.sourceUrl) && d.sourceUrl.length <= 2000 ? d.sourceUrl : null,
    items,
    steps: asSteps(d.steps, items.length),
    ownWords: d.ownWords,
  };
}

/** The row as the database names it. `steps` and `items` go as they are, not as text. */
export function toRow(r: Recipe, householdId: string): OutboxRow {
  return {
    id: r.id,
    household_id: householdId,
    name: r.name,
    servings: r.servings,
    minutes: r.minutes,
    source_url: r.sourceUrl,
    items: r.items as unknown as OutboxRow[string],
    steps: r.steps as unknown as OutboxRow[string],
    own_words: r.ownWords,
  };
}

export interface DbRecipe {
  id: string;
  name: string;
  servings: number | null;
  minutes: number | null;
  source_url: string | null;
  items: unknown;
  steps: unknown;
  own_words: boolean;
  created_at: string;
}

/** Every column `fromRow` reads. The query is built from it. */
export const RECIPE_COLUMNS = 'id, name, servings, minutes, source_url, items, steps, own_words, created_at';

export function fromRow(r: DbRecipe): Recipe {
  const items = asItems(r.items);
  return {
    id: r.id,
    name: r.name,
    servings: r.servings,
    minutes: r.minutes,
    sourceUrl: r.source_url,
    items,
    steps: asSteps(r.steps, items.length),
    ownWords: r.own_words === true,
    createdAt: Date.parse(r.created_at) || 0,
  };
}

/* ------------------------------------------------------ where it came from */

/** "kitchen.example" for a link, null for anything that is not one. */
export function siteOf(link: string | null): string | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/** The page without what a newsletter or an app added to its address. */
export function cleanLink(link: string): string {
  try {
    const url = new URL(link.trim());
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_\w+|fbclid|gclid|igshid|mc_[ce]id)$/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return link.trim();
  }
}

const linkKey = (link: string | null): string =>
  link ? cleanLink(link).replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '').toLowerCase() : '';

const itemsKey = (items: readonly RecipeItem[]): string =>
  JSON.stringify(items.map((it) => [normalizeKey(it.name), it.quantity, it.unit]));

/**
 * The one that is already there: the same page, or the same text pasted again.
 *
 * Two people's pancakes share a name, so a name alone never replaces anything.
 */
export function savedBefore(recipes: readonly Recipe[], draft: RecipeDraft): Recipe | undefined {
  const link = linkKey(draft.sourceUrl);
  if (link) return recipes.find((r) => linkKey(r.sourceUrl) === link);
  const name = normalizeKey(draft.name);
  return recipes.find((r) => !r.sourceUrl && normalizeKey(r.name) === name && itemsKey(r.items) === itemsKey(draft.items));
}

/**
 * Read once more, a recipe keeps the name its owner gave it, and its steps too
 * while the ingredients they point at are still the same.
 */
export function readAgain(old: Recipe, draft: RecipeDraft): Recipe {
  const same = itemsKey(old.items) === itemsKey(draft.items);
  return { ...old, ...draft, name: old.name, steps: draft.steps ?? (same ? old.steps : null) };
}

/* ------------------------------------------------------------- at home */

export interface AtHome {
  /** Not here, or running out. */
  buy: ReviewRow[];
  home: ReviewRow[];
}

/** What of it is in the kitchen, in the recipe's order, for this many servings. */
export function atHome(recipe: Pick<Recipe, 'items'>, stats: Record<string, ItemStat>, now: number): AtHome {
  const rows = reviewRows(recipe.items, stats, now);
  return { buy: rows.filter((r) => r.state !== 'stocked'), home: rows.filter((r) => r.state === 'stocked') };
}

/** How much more or less than the recipe says. 1 when it never said for how many. */
export const factorFor = (recipe: Pick<Recipe, 'servings'>, servings: number | null): number =>
  recipe.servings && servings ? servings / recipe.servings : 1;

const PARTS: [number, string][] = [[0, ''], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾'], [1, '']];

/**
 * How much of it goes in the pan. "½" for half an onion: at the shelf that is a
 * whole one (scaleQuantity), at the stove it is not.
 *
 * `amount` writes a weight the reader's way (store/locale).
 */
export function cookAmount(
  item: Pick<RecipeItem, 'quantity' | 'unit'>,
  factor: number,
  amount: (quantity: number, unit: string | null) => string | null,
): string | null {
  if (item.quantity == null) return null;
  if (item.unit != null && item.unit !== 'pcs') return amount(scaleQuantity(item.quantity, item.unit, factor), item.unit);
  const n = item.quantity * factor;
  const full = Math.floor(n + 1e-6);
  const rest = n - full;
  const [part, sign] = PARTS.reduce((best, p) => (Math.abs(p[0] - rest) < Math.abs(best[0] - rest) ? p : best));
  const count = full + (part === 1 ? 1 : 0);
  if (count === 0) return sign || '¼';
  return `${count}${sign}`;
}

/**
 * What goes in at one step. `whole` when all of it goes in here: oil that is
 * needed twice has its full amount on neither step, the text says how much.
 */
export function usesOf(recipe: Pick<Recipe, 'items' | 'steps'>, step: number): { item: RecipeItem; whole: boolean }[] {
  const steps = recipe.steps ?? [];
  return (steps[step]?.uses ?? []).map((i) => ({
    item: recipe.items[i],
    whole: steps.filter((s) => s.uses.includes(i)).length === 1,
  }));
}

/* ----------------------------------------------------------- how it looks */

const aisleOf = (it: RecipeItem): ItemCategory => recipeCategory(it, categorizeSync);
/** In nearly every recipe, so they say nothing about this one. */
const EVERYWHERE = /(?:^|-)(?:salt|pepper|oil|sugar|flour|water|vinegar|butter)$/;
const FIRST: readonly ItemCategory[] = ['fruit_veg', 'meat_fish'];

/** The three pictures that say most about the dish. */
export function pinsOf(recipe: Pick<Recipe, 'items'>): string[] {
  const seen = new Set<string>();
  const found = recipe.items.flatMap((it, i) => {
    const aisle = aisleOf(it);
    const slug = pictureFor(it.name, aisle);
    if (!slug || seen.has(slug)) return [];
    seen.add(slug);
    return [{ slug, rank: (EVERYWHERE.test(slug) ? 1000 : FIRST.includes(aisle) ? 0 : 100) + i }];
  });
  return found.sort((a, b) => a.rank - b.rank).slice(0, 3).map((f) => f.slug);
}

export interface TextBit {
  text: string;
  /** A time, to be marked. */
  mark: boolean;
}

/** A step's text, cut where its times stand. */
export function bitsOf(step: Pick<RecipeStep, 'text' | 'timers'>): TextBit[] {
  const out: TextBit[] = [];
  let from = 0;
  for (const t of [...step.timers].sort((a, b) => a.at - b.at)) {
    if (t.at < from) continue;
    if (t.at > from) out.push({ text: step.text.slice(from, t.at), mark: false });
    out.push({ text: step.text.slice(t.at, t.at + t.len), mark: true });
    from = t.at + t.len;
  }
  if (from < step.text.length) out.push({ text: step.text.slice(from), mark: false });
  return out;
}

/** "Tomato" finds the pasta, and so does "pasta". */
export function findRecipes(recipes: readonly Recipe[], query: string): Recipe[] {
  const q = normalizeKey(query);
  if (!q) return [...recipes];
  return recipes.filter((r) => normalizeKey(r.name).includes(q) || r.items.some((it) => normalizeKey(it.name).includes(q)));
}

/* ----------------------------------------------------------- after cooking */

/** 1.5 kg as 1500, so that two amounts can be compared. Null when they cannot. */
function plain(quantity: number | null, unit: string | null): { n: number; of: string } | null {
  if (quantity == null) return null;
  if (unit === 'kg') return { n: quantity * 1000, of: 'g' };
  if (unit === 'L') return { n: quantity * 1000, of: 'ml' };
  return { n: quantity, of: unit ?? 'pcs' };
}

/**
 * What is probably empty now: the recipe took about as much as was left.
 *
 * Only for what was bought with an amount in the same measure. Everything else
 * is not guessed at, and the person says it with a tap.
 */
export function probablyEmpty(
  rows: readonly ReviewRow[],
  factor: number,
  stats: Record<string, ItemStat>,
  purchases: readonly Purchase[],
  now: number,
): string[] {
  return rows.flatMap((row) => {
    const stat = findStat(stats, row.key);
    if (!stat || !stat.lastPurchasedAt) return [];
    const last = purchases.reduce<Purchase | null>(
      (best, p) => (p.key === stat.key && (!best || p.at > best.at) ? p : best),
      null,
    );
    const took = plain(row.quantity == null ? null : row.quantity * factor, row.unit);
    const had = last ? plain(last.quantity == null ? null : last.quantity * last.packs, last.unit) : null;
    if (!took || !had || took.of !== had.of) return [];
    return took.n >= had.n * lifeRemaining(stat, now) * 0.85 ? [row.key] : [];
  });
}
