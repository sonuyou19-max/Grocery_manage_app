import type { ParsedRecipe } from '@/lib/recipe';
import { asItems, asSteps, type RecipeStep } from '@/lib/recipe-book';
import { aiFunctionHeaders, supabaseUrl } from '@/lib/supabase';

/**
 * The client half of recipe import: one call, three outcomes.
 *
 * The failures are named rather than collapsed into "something went wrong",
 * because they need different sentences on screen. "We couldn't reach that
 * page" and "that page has no ingredient list" lead a user to different next
 * actions, and this feature lives or dies on whether the failure path is
 * survivable — scraping the open web fails often and normally.
 */
export type ImportOutcome =
  | {
      status: 'ok';
      recipe: ParsedRecipe;
      /**
       * What a web page says to do, word for word. Only to be handed to
       * `shortenSteps`: it is not Korb's to show or to keep.
       */
      method: string[];
      /** The steps of a pasted text, in its own words and ready to show. */
      steps: RecipeStep[] | null;
    }
  /** Fetched nothing: blocked, offline, not a page, too many redirects. */
  | { status: 'unreachable' }
  /** Got the page, found no ingredients in it. */
  | { status: 'noRecipe' }
  /** Rate limited or the AI budget is spent — worth saying, and try later. */
  | { status: 'busy' }
  | { status: 'failed' };

export async function importRecipe(input: { url?: string; text?: string }): Promise<ImportOutcome> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/recipe-import`, {
      method: 'POST',
      headers: await aiFunctionHeaders(),
      body: JSON.stringify(input),
    });

    if (res.status === 429 || res.status === 503) return { status: 'busy' };
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (body.error === 'unreachable') return { status: 'unreachable' };
      if (body.error === 'no_recipe') return { status: 'noRecipe' };
      return { status: 'failed' };
    }

    const data = (await res.json()) as {
      name?: string;
      servings?: number | null;
      minutes?: number | null;
      items?: unknown;
      method?: unknown;
      steps?: unknown;
    };
    const items = asItems(data.items);

    // The function already refuses to return an empty list, but a client that
    // trusts a server's contract is a client that crashes when the contract
    // changes.
    if (items.length === 0) return { status: 'noRecipe' };

    return {
      status: 'ok',
      recipe: {
        name: String(data.name ?? '').trim(),
        servings: typeof data.servings === 'number' ? data.servings : null,
        minutes: typeof data.minutes === 'number' ? data.minutes : null,
        items,
      },
      method: Array.isArray(data.method) ? data.method.filter((m): m is string => typeof m === 'string') : [],
      steps: asSteps(data.steps, items.length),
    };
  } catch {
    return { status: 'unreachable' };
  }
}

/**
 * A website's method in Korb's own, shorter words.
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
