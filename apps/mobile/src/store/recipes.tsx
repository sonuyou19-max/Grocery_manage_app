import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import { onOutbox, outboxReady, outboxSnapshot, queueWrite, waitingSince } from '@/lib/outbox';
import { applyWrites, retryDelayMs } from '@/lib/outbox-core';
import {
  fromRow,
  readAgain,
  RECIPE_COLUMNS,
  savedBefore,
  tidyDraft,
  toRow,
  type DbRecipe,
  type Recipe,
  type RecipeDraft,
  type RecipeStep,
} from '@/lib/recipe-book';
import { carryRecipes, LOCAL_RECIPES_KEY } from '@/lib/recipe-carry';
import { importRecipe, shortenSteps } from '@/lib/recipe-import';
import { supabase } from '@/lib/supabase';
import { useAppActive } from '@/lib/use-app-active';
import { uuidv4 } from '@/lib/uuid';
import { useAuth } from '@/store/auth';
import { useHousehold } from '@/store/household';

/**
 * The recipes somebody kept.
 *
 * Like the lists (store/groceries): on the phone while there is no household,
 * shared with it once there is, a copy on the phone for the kitchen without
 * signal, and every change through the outbox. One provider for both, because
 * here the two differ only in who else gets told.
 */
interface RecipesContext {
  /** Newest first. */
  recipes: Recipe[];
  /** Whether an empty `recipes` can be believed. */
  known: boolean;
  /** Whose steps are being read right now. */
  reading: ReadonlySet<string>;
  /**
   * Keep a recipe, or bring up to date the one that is already here.
   *
   * `method` is what the page says to do, for the helper to shorten. It goes
   * there and nowhere else: neither the phone nor the database keeps it.
   */
  saveRecipe: (draft: RecipeDraft, method?: readonly string[]) => Recipe;
  renameRecipe: (id: string, name: string) => void;
  deleteRecipe: (id: string) => void;
  /** Put a deleted one back as it was. */
  restoreRecipe: (recipe: Recipe) => void;
  /** Go to the website again for the steps. */
  readSteps: (id: string) => Promise<'ok' | 'none' | 'busy' | 'unreachable'>;
}

/** Exported for store/hold-still and nothing else. Read it through the hook. */
export const RecipesCtx = createContext<RecipesContext | null>(null);

/** Compared by identity: an empty list from the server means there are none. */
const NOTHING_YET: Recipe[] = [];
const newestFirst = (list: Recipe[]) => [...list].sort((a, b) => b.createdAt - a.createdAt);

export function RecipesProvider({ children }: PropsWithChildren) {
  const { user, wipes } = useAuth();
  const { household, activeId } = useHousehold();
  // The remembered id first, for the reason given in store/groceries.
  const householdId = user ? (activeId ?? household?.id ?? null) : null;
  return (
    <Book key={householdId ?? `local-${wipes}`} householdId={householdId}>
      {children}
    </Book>
  );
}

function Book({ householdId, children }: PropsWithChildren<{ householdId: string | null }>) {
  const { user } = useAuth();
  const { needsHousehold } = useHousehold();
  const appActive = useAppActive();
  const [recipes, setRecipes] = useState<Recipe[]>(NOTHING_YET);
  const now = useRef(recipes);
  const [read, setRead] = useState(false);
  const [reading, setReading] = useState<ReadonlySet<string>>(new Set());
  const copyKey = householdId ? `korb.recipes.cloud.${householdId}` : LOCAL_RECIPES_KEY;

  const show = useCallback((next: Recipe[]) => {
    now.current = next;
    setRecipes(next);
  }, []);

  /* ------------------------------------------------- the copy on the phone */

  useEffect(() => {
    AsyncStorage.getItem(copyKey)
      .then((raw) => {
        const saved = raw ? (JSON.parse(raw) as Recipe[]) : [];
        if (!Array.isArray(saved)) return;
        // One saved in the moment before the copy was read is newer than it.
        if (now.current === NOTHING_YET) {
          if (saved.length > 0 || !householdId) show(saved);
        } else if (!householdId) {
          show([...now.current, ...saved.filter((r) => !now.current.some((x) => x.id === r.id))]);
        }
      })
      .catch(() => {})
      .finally(() => setRead(true));
  }, [copyKey, householdId, show]);

  useEffect(() => {
    if (!read || recipes === NOTHING_YET) return;
    AsyncStorage.setItem(copyKey, JSON.stringify(recipes)).catch(() => {});
  }, [copyKey, read, recipes]);

  /* ---------------------------------------------------------- the household */

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const misses = useRef(0);
  const watching = useRef(false);

  const fetchAll = useCallback(async () => {
    if (!householdId) return;
    await outboxReady;
    const waiting = outboxSnapshot();
    const { data, error } = await supabase
      .from('recipes')
      .select(RECIPE_COLUMNS)
      .eq('household_id', householdId)
      .order('created_at', { ascending: false });
    if (error || !data) {
      if (!watching.current) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void fetchAll(), retryDelayMs(misses.current));
      misses.current += 1;
      return;
    }
    misses.current = 0;
    const rows = applyWrites(
      data as unknown as DbRecipe[],
      waitingSince(waiting),
      'recipes',
      { household_id: householdId },
      (w) => ({ created_at: new Date(w.at).toISOString() }),
    );
    show(newestFirst(rows.map(fromRow)));
  }, [householdId, show]);

  useEffect(
    () =>
      onOutbox((e) => {
        if (e.type === 'stale') void fetchAll();
      }),
    [fetchAll],
  );

  useEffect(() => {
    if (!householdId || !appActive) return;
    watching.current = true;
    void carryRecipes(householdId).then(fetchAll);
    let joined = false;
    const channel = supabase
      .channel(`recipes-${householdId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recipes' }, () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void fetchAll(), 300);
      })
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        if (joined) void fetchAll();
        joined = true;
      });
    return () => {
      watching.current = false;
      if (timer.current) clearTimeout(timer.current);
      supabase.removeChannel(channel);
    };
  }, [householdId, appActive, fetchAll]);

  /* ------------------------------------------------------------- changing it */

  /** On screen. False when it has gone meanwhile, and then nothing is sent either. */
  const patch = useCallback(
    (id: string, change: Partial<Recipe>): boolean => {
      if (!now.current.some((r) => r.id === id)) return false;
      show(now.current.map((r) => (r.id === id ? { ...r, ...change } : r)));
      return householdId != null;
    },
    [householdId, show],
  );

  const insert = useCallback(
    (recipe: Recipe) => {
      show(newestFirst([recipe, ...now.current.filter((r) => r.id !== recipe.id)]));
      if (!householdId) return;
      queueWrite({
        op: 'recipes.insert',
        table: 'recipes',
        verb: 'insert',
        rows: [{ ...toRow(recipe, householdId), created_at: new Date(recipe.createdAt).toISOString() }],
      });
    },
    [householdId, show],
  );

  const fill = useCallback(
    async (id: string, method: readonly string[]): Promise<RecipeStep[] | 'busy' | null> => {
      const names = now.current.find((r) => r.id === id)?.items.map((it) => it.name) ?? [];
      setReading((was) => new Set(was).add(id));
      try {
        const steps = await shortenSteps(method, names);
        const still = now.current.find((r) => r.id === id);
        // Read once more meanwhile, with other ingredients: these point at the old ones.
        if (!steps || steps === 'busy' || still?.items.map((it) => it.name).join('\n') !== names.join('\n')) return steps;
        if (patch(id, { steps, ownWords: false })) {
          queueWrite({
            op: 'recipes.steps',
            table: 'recipes',
            verb: 'update',
            set: { steps, own_words: false },
            match: [['id', 'eq', id]],
            quiet: true,
          });
        }
        return steps;
      } finally {
        setReading((was) => {
          const next = new Set(was);
          next.delete(id);
          return next;
        });
      }
    },
    [patch],
  );

  const value = useMemo<RecipesContext>(
    () => ({
      recipes,
      known: householdId ? recipes !== NOTHING_YET : read && (!user || needsHousehold),
      reading,
      saveRecipe: (raw, method = []) => {
        const draft = tidyDraft(raw);
        const old = savedBefore(now.current, draft);
        const recipe = old ? readAgain(old, draft) : { ...draft, id: uuidv4(), createdAt: Date.now() };
        if (old) {
          const { id: _id, household_id: _home, name: _name, ...set } = toRow(recipe, householdId ?? '');
          if (patch(old.id, recipe)) {
            queueWrite({ op: 'recipes.again', table: 'recipes', verb: 'update', set, match: [['id', 'eq', old.id]] });
          }
        } else insert(recipe);
        if (!recipe.steps && method.length > 0) void fill(recipe.id, method);
        return recipe;
      },
      renameRecipe: (id, name) => {
        const clean = name.replace(/\s+/g, ' ').trim().slice(0, 120).trim();
        if (clean && patch(id, { name: clean })) {
          queueWrite({
            op: 'recipes.rename',
            table: 'recipes',
            verb: 'update',
            set: { name: clean },
            match: [['id', 'eq', id]],
          });
        }
      },
      deleteRecipe: (id) => {
        show(now.current.filter((r) => r.id !== id));
        if (householdId) queueWrite({ op: 'recipes.delete', table: 'recipes', verb: 'delete', match: [['id', 'eq', id]] });
      },
      restoreRecipe: insert,
      readSteps: async (id) => {
        const url = now.current.find((r) => r.id === id)?.sourceUrl;
        if (!url) return 'none';
        setReading((was) => new Set(was).add(id));
        const again = await importRecipe({ url });
        if (again.status !== 'ok' || again.method.length === 0) {
          setReading((was) => new Set([...was].filter((x) => x !== id)));
          return again.status === 'busy' || again.status === 'unreachable' ? again.status : 'none';
        }
        const steps = await fill(id, again.method);
        return steps === 'busy' ? 'busy' : steps ? 'ok' : 'none';
      },
    }),
    [recipes, householdId, read, user, needsHousehold, reading, patch, insert, fill, show],
  );

  return <RecipesCtx.Provider value={value}>{children}</RecipesCtx.Provider>;
}

export function useRecipes(): RecipesContext {
  const ctx = useContext(RecipesCtx);
  if (!ctx) throw new Error('useRecipes must be used within RecipesProvider');
  return ctx;
}

export function useRecipe(id: string | null | undefined): Recipe | undefined {
  const { recipes } = useRecipes();
  return id ? recipes.find((r) => r.id === id) : undefined;
}
