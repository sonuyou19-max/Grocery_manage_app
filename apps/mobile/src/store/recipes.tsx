import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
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

import { useToast } from '@/components/toast';
import { useAiConsent } from '@/lib/ai-consent';
import { onOutbox, outboxReady, outboxSnapshot, queueWrite, waitingSince } from '@/lib/outbox';
import { applyWrites, retryDelayMs } from '@/lib/outbox-core';
import { cleanRecipeName, looksLikeUrl } from '@/lib/recipe';
import {
  cleanLink,
  fromRow,
  readAgain,
  RECIPE_COLUMNS,
  savedBefore,
  tidyDraft,
  toRow,
  type DbRecipe,
  type Recipe,
  type RecipeDraft,
} from '@/lib/recipe-book';
import { carryRecipes, LOCAL_RECIPES_KEY } from '@/lib/recipe-carry';
import type { ReadFailure } from '@/lib/recipe-import';
import {
  addRecipeJob,
  dropRecipeJob,
  follow,
  forgetRecipeJobs,
  isWatched,
  recipeJobs,
  useRecipeJobs,
  watchRecipeJob,
  type Hands,
  type RecipeJob,
} from '@/lib/recipe-jobs';
import { supabase } from '@/lib/supabase';
import { useAppActive } from '@/lib/use-app-active';
import { uuidv4 } from '@/lib/uuid';
import { useAuth } from '@/store/auth';
import { useHousehold } from '@/store/household';
import { useT } from '@/store/locale';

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
  /** Being read and not here yet, or not read and nobody has been told. */
  waiting: readonly RecipeJob[];
  /**
   * Read a link or a text and keep what is in it. That goes on when the app is
   * put away or closed: see lib/recipe-jobs. `onRead` is told as long as the
   * returned function has not been called; after that a note says it is here.
   */
  readRecipe: (input: string, onRead: (read: { recipe: Recipe } | { why: ReadFailure }) => void) => () => void;
  /** Leave one that could not be read. */
  forgetReading: (key: string) => void;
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
  const jobs = useRecipeJobs();
  const aiAnswer = useAiConsent();
  const { showToast } = useToast();
  const t = useT();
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

  /** Keep it, or bring up to date the one that is already here. */
  const save = useCallback(
    (raw: RecipeDraft): Recipe => {
      const draft = tidyDraft(raw);
      const old = savedBefore(now.current, draft);
      if (!old) {
        const recipe = { ...draft, id: uuidv4(), createdAt: Date.now() };
        insert(recipe);
        return recipe;
      }
      const recipe = readAgain(old, draft);
      const { id: _id, household_id: _home, name: _name, ...set } = toRow(recipe, householdId ?? '');
      if (patch(old.id, recipe)) {
        queueWrite({ op: 'recipes.again', table: 'recipes', verb: 'update', set, match: [['id', 'eq', old.id]] });
      }
      return recipe;
    },
    [householdId, insert, patch],
  );

  /* ------------------------------------------------- the ones being read */

  const hands: Hands = {
    keep: (job, { recipe: found, steps }, watched) => {
      const isUrl = looksLikeUrl(job.input);
      const recipe = save({
        name: cleanRecipeName(found?.name ?? '') || t('recipe.untitled'),
        servings: found?.servings ?? null,
        minutes: found?.minutes ?? null,
        sourceUrl: isUrl ? cleanLink(job.input) : null,
        items: found?.items ?? [],
        steps: steps as RecipeDraft['steps'],
        ownWords: !isUrl,
      });
      if (!watched) {
        showToast(t('recipes.arrived', { name: recipe.name }), {
          label: t('recipes.open'),
          onPress: () => router.push({ pathname: '/recipes/[id]', params: { id: recipe.id } }),
        });
      }
      return recipe;
    },
    fill: (id, names, steps) => {
      const still = now.current.find((r) => r.id === id);
      // Read once more meanwhile, with other ingredients: these point at the old ones.
      if (still?.items.map((it) => it.name).join('\n') !== names.join('\n')) return;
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
    },
  };
  const latest = useRef(hands);
  useEffect(() => {
    latest.current = hands;
  });

  const known = householdId ? recipes !== NOTHING_YET : read && (!user || needsHousehold);
  const mine = useMemo(() => jobs.filter((j) => j.home == null || j.home === householdId), [jobs, householdId]);
  const mayRead = appActive && aiAnswer === 'yes';
  const following = useRef(new Map<string, AbortController>());

  // Put away, or closed for good: the server reads on, and the phone asks again
  // when it is back.
  useEffect(() => {
    if (!mayRead) return;
    const all = following.current;
    return () => {
      for (const one of all.values()) one.abort();
      all.clear();
    };
  }, [mayRead]);

  useEffect(() => {
    if (!mayRead) return;
    for (const { key, failed } of mine) {
      // One from before the app was closed waits for the book: it may be in it.
      if (failed || following.current.has(key) || !(known || isWatched(key))) continue;
      const stop = new AbortController();
      following.current.set(key, stop);
      const through: Hands = {
        keep: (...a) => latest.current.keep(...a),
        fill: (...a) => latest.current.fill(...a),
      };
      void follow(key, through, stop.signal).finally(() => {
        if (following.current.get(key) === stop) following.current.delete(key);
      });
    }
  }, [mayRead, mine, known]);

  useEffect(() => {
    if (aiAnswer === 'no' && recipeJobs().length > 0) forgetRecipeJobs();
  }, [aiAnswer]);

  const value = useMemo<RecipesContext>(
    () => ({
      recipes,
      known,
      reading: new Set(mine.flatMap((j) => (j.recipe ? [j.recipe.id] : []))),
      waiting: mine.filter((j) => !j.recipe),
      readRecipe: (raw, onRead) => {
        const input = raw.trim();
        // Pasted again while it is being read, by somebody who thought it was lost.
        const twin = mine.find((j) => j.input === input && !j.failed);
        const here = twin?.recipe && now.current.find((r) => r.id === twin.recipe?.id);
        if (here) {
          onRead({ recipe: here });
          return () => {};
        }
        // Kept and deleted again meanwhile: that one has nothing more to say.
        const job = twin && !twin.recipe ? twin : addRecipeJob({ input, home: householdId });
        const leave = watchRecipeJob(job.key, (news) => {
          if (news.is === 'steps') return;
          leave();
          onRead(news.is === 'recipe' ? { recipe: news.recipe } : { why: news.why });
        });
        return leave;
      },
      forgetReading: dropRecipeJob,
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
        const recipe = now.current.find((r) => r.id === id);
        if (!recipe?.sourceUrl) return 'none';
        const job =
          mine.find((j) => j.recipe?.id === id) ??
          addRecipeJob({ input: recipe.sourceUrl, home: householdId, recipe: { id, names: recipe.items.map((it) => it.name) } });
        return new Promise((tell) => {
          watchRecipeJob(job.key, (news) => {
            if (news.is === 'steps') tell(news.how);
            if (news.is === 'failed') tell(news.why === 'busy' || news.why === 'unreachable' ? news.why : 'none');
          });
        });
      },
    }),
    [recipes, known, mine, householdId, patch, insert, show],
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
