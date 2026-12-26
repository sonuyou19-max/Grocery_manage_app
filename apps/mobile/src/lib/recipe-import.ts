import type { ParsedRecipe } from '@/lib/recipe';
import { asItems, asSteps, type RecipeStep } from '@/lib/recipe-book';
import { aiFunctionHeaders, supabaseUrl } from '@/lib/supabase';

/**
 * One question to the recipe reader and what it answered. Asking again, and
 * what to do in between, is lib/recipe-jobs.
 *
 * The refusals are named rather than collapsed into "something went wrong",
 * because they need different sentences on screen. "We couldn't reach that
 * page" and "that page has no ingredient list" lead a user to different next
 * actions, and this feature lives or dies on whether the failure path is
 * survivable — scraping the open web fails often and normally.
 */
export type ReadFailure =
  /** Fetched nothing: blocked, not a page, too many redirects. */
  | 'unreachable'
  /** Got the page, found no ingredients in it. */
  | 'noRecipe'
  /** Rate limited or the AI budget is spent — worth saying, and try later. */
  | 'busy'
  | 'failed';

export interface ReadOrder {
  /** What the reader files its answer under, for a phone that comes back for it. */
  key: string;
  url?: string;
  text?: string;
  /** Read before, under these names: only the steps are wanted. */
  ingredients?: readonly string[];
  /** Only asks what has come of it. */
  look?: boolean;
}

export type ReadAnswer =
  | {
      is: 'read';
      /** Null when only the steps were asked for. */
      recipe: ParsedRecipe | null;
      /** As they came. They point at ingredients by number: see asSteps. */
      steps: unknown;
      /** The steps are still being read. */
      more: boolean;
      /** The steps could not be read now, but maybe later. */
      busy: boolean;
      /**
       * What a web page says to do, word for word, from a reader that does not
       * shorten it itself. Only for `shortenSteps`: not Korb's to show or keep.
       */
      method: string[];
    }
  | { is: 'refused'; why: ReadFailure }
  | { is: 'running' }
  /** Nothing is filed under that key: it never got there, or it was lost. */
  | { is: 'nothing' }
  /** No answer. The reader may well be reading. */
  | { is: 'lost'; why: ReadFailure };

export async function askReader(order: ReadOrder, signal?: AbortSignal): Promise<ReadAnswer> {
  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/functions/v1/recipe-import`, {
      method: 'POST',
      headers: await aiFunctionHeaders(),
      body: JSON.stringify(order),
      signal,
    });
    if (res.status === 202) return { is: 'running' };
    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>;
      const items = asItems(data.items);
      // The function already refuses to return an empty list, but a client that
      // trusts a server's contract is a client that crashes when the contract
      // changes.
      if (items.length === 0 && !order.ingredients) return { is: 'refused', why: 'noRecipe' };
      return {
        is: 'read',
        recipe:
          items.length === 0
            ? null
            : {
                name: String(data.name ?? '').trim(),
                servings: typeof data.servings === 'number' ? data.servings : null,
                minutes: typeof data.minutes === 'number' ? data.minutes : null,
                items,
              },
        steps: data.steps,
        more: data.more === true,
        busy: data.busy === true,
        method: Array.isArray(data.method) ? data.method.filter((m): m is string => typeof m === 'string') : [],
      };
    }
  } catch {
    return { is: 'lost', why: 'unreachable' };
  }

  const { error } = (await res.json().catch(() => ({}))) as { error?: string };
  if (error === 'unreachable') return { is: 'refused', why: 'unreachable' };
  if (error === 'no_recipe') return { is: 'refused', why: 'noRecipe' };
  // A reader that does not know about looking takes it for an empty order.
  if (order.look && (res.status === 404 || res.status === 400)) return { is: 'nothing' };
  if (error === 'busy' || (!order.look && (res.status === 429 || res.status === 503))) return { is: 'refused', why: 'busy' };
  // Anything else says nothing about the recipe: a gateway, a login just renewed.
  return { is: 'lost', why: 'failed' };
}

/**
 * A website's method in Korb's own, shorter words, from a reader that left that
 * to the app.
 *
 * Null when what came back could not be held against the page: then there is
 * the link, and nothing made up. 'busy' is worth another try later.
 */
export async function shortenSteps(
  method: readonly string[],
  ingredients: readonly string[],
): Promise<RecipeStep[] | 'busy' | null> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/recipe-steps`, {
      method: 'POST',
      headers: await aiFunctionHeaders(),
      body: JSON.stringify({ method, ingredients }),
    });
    if (res.status === 429 || res.status === 503) return 'busy';
    if (!res.ok) return null;
    return asSteps(((await res.json()) as { steps?: unknown }).steps, ingredients.length);
  } catch {
    return 'busy';
  }
}
