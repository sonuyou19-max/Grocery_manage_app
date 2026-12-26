import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { looksLikeUrl } from '@/lib/recipe';
import { asSteps, type Recipe, type RecipeStep } from '@/lib/recipe-book';
import { askReader, shortenSteps, type ReadAnswer, type ReadFailure } from '@/lib/recipe-import';
import { uuidv4 } from '@/lib/uuid';

/**
 * Recipes that are being read.
 *
 * The reading happens on the server and goes on whatever the phone does. This
 * is the phone's half: which ones it is waiting for, written down at once, so
 * that somebody can put the app away or close it and find the recipe in My
 * recipes when they come back. Asking twice is safe, because the key was chosen
 * here before anything was sent.
 *
 * It ends when the recipe is saved with its steps, or when somebody has seen
 * why it could not be read.
 */
export interface RecipeJob {
  key: string;
  /** The link or the text as it was pasted, to try again with. */
  input: string;
  /** The household it was for. Null: none, only this phone. */
  home: string | null;
  at: number;
  /** In My recipes already, and the names its steps will point at. */
  recipe?: { id: string; names: readonly string[] };
  /** How often it was handed to the server. */
  sent: number;
  /** Nobody was looking when it went wrong. */
  failed?: ReadFailure;
}

const KEY = 'korb.recipes.waiting.v1';

/** Between two looks, while the server is at it. */
const LOOK_EVERY_MS = 2500;
/** Somebody who is watching is told after this many looks without an answer. */
const TRIES = 3;
/** Lost by the server this often, it is not worth a fourth. */
const MOST_SENT = 3;
/** For a household somebody has left: nobody will come for it. */
const FORGET_MS = 7 * 24 * 60 * 60 * 1000;

let jobs: readonly RecipeJob[] = [];
const listeners = new Set<() => void>();

function change(next: readonly RecipeJob[]): void {
  jobs = next;
  for (const fn of listeners) fn();
  (next.length === 0 ? AsyncStorage.removeItem(KEY) : AsyncStorage.setItem(KEY, JSON.stringify(next))).catch(() => {});
}

/** The ones written down before the app was closed. */
export function stillWaiting(saved: unknown, now: number): RecipeJob[] {
  if (!Array.isArray(saved)) return [];
  return saved.filter(
    (j: Partial<RecipeJob> | null): j is RecipeJob =>
      typeof j?.key === 'string' &&
      typeof j.input === 'string' &&
      typeof j.sent === 'number' &&
      now - (j.at ?? 0) < FORGET_MS &&
      (!j.recipe || Array.isArray(j.recipe.names)),
  );
}

void AsyncStorage.getItem(KEY)
  .then((raw) => {
    const saved = raw ? stillWaiting(JSON.parse(raw), Date.now()) : [];
    if (saved.length === 0) return;
    jobs = [...saved, ...jobs];
    for (const fn of listeners) fn();
  })
  .catch(() => {});

export const recipeJobs = (): readonly RecipeJob[] => jobs;

export function useRecipeJobs(): readonly RecipeJob[] {
  return useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, recipeJobs);
}

export function addRecipeJob(job: Pick<RecipeJob, 'input' | 'home' | 'recipe'>): RecipeJob {
  const added: RecipeJob = { ...job, key: uuidv4(), at: Date.now(), sent: 0 };
  // What went wrong with the same link before is answered by trying again.
  change([...jobs.filter((j) => !(j.failed && j.input === job.input)), added]);
  return added;
}

const jobOf = (key: string): RecipeJob | undefined => jobs.find((j) => j.key === key);
const edit = (key: string, set: Partial<RecipeJob>): void => change(jobs.map((j) => (j.key === key ? { ...j, ...set } : j)));

export function dropRecipeJob(key: string): void {
  if (jobOf(key)) change(jobs.filter((j) => j.key !== key));
  watchers.delete(key);
}

/** Signed out, or no AI any more. */
export function forgetRecipeJobs(): void {
  watchers.clear();
  change([]);
}

/* ------------------------------------------------------------ who is looking */

export type RecipeNews =
  | { is: 'recipe'; recipe: Recipe }
  | { is: 'steps'; how: 'ok' | 'none' | 'busy' }
  | { is: 'failed'; why: ReadFailure };

const watchers = new Map<string, (news: RecipeNews) => void>();

/** Told what comes of it, until the returned function is called. */
export function watchRecipeJob(key: string, fn: (news: RecipeNews) => void): () => void {
  watchers.set(key, fn);
  return () => {
    if (watchers.get(key) === fn) watchers.delete(key);
  };
}

export const isWatched = (key: string): boolean => watchers.has(key);

/* ------------------------------------------------------------ the waiting */

/** What the store does with what arrives. */
export interface Hands {
  /** Into My recipes. `watched`: somebody is on the page and sees it come. */
  keep: (job: RecipeJob, read: Extract<ReadAnswer, { is: 'read' }>, watched: boolean) => Recipe;
  /** The steps of one that is there already. */
  fill: (id: string, names: readonly string[], steps: RecipeStep[]) => void;
}

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', end);
      done();
    };
    const timer = setTimeout(end, ms);
    signal.addEventListener('abort', end);
  });

/**
 * See one of them through. Stopped when the app is put away, and started again
 * with it: every look stands on its own, so nothing is lost in between.
 */
export async function follow(key: string, hands: Hands, signal: AbortSignal, everyMs = LOOK_EVERY_MS): Promise<void> {
  let lost = 0;
  let look = (jobOf(key)?.sent ?? 0) > 0;

  const giveUp = (job: RecipeJob, why: ReadFailure): void => {
    const watcher = watchers.get(key);
    // The recipe itself is here, and its page says that the steps are not.
    if (watcher || job.recipe) dropRecipeJob(key);
    else edit(key, { failed: why });
    watcher?.({ is: 'failed', why });
  };

  while (!signal.aborted) {
    const job = jobOf(key);
    if (!job || job.failed) return;
    if (!look) {
      if (job.sent >= MOST_SENT) return giveUp(job, 'failed');
      edit(key, { sent: job.sent + 1 });
    }
    const said = await askReader(
      look
        ? { key, look, ingredients: job.recipe?.names }
        : { key, ...(looksLikeUrl(job.input) ? { url: job.input } : { text: job.input }), ingredients: job.recipe?.names },
      signal,
    );
    // Put away meanwhile, or dropped.
    if (signal.aborted || !jobOf(key)) return;
    look = said.is !== 'nothing';

    if (said.is === 'refused') return giveUp(job, said.why);
    if (said.is === 'lost') {
      lost += 1;
      if (lost >= TRIES && isWatched(key)) return giveUp(job, said.why);
      await pause(Math.min(everyMs * 2 ** (lost - 1), 30_000), signal);
      continue;
    }
    lost = 0;
    if (said.is === 'running') await pause(everyMs, signal);
    if (said.is !== 'read') continue;

    let to = job.recipe;
    let full = false;
    if (!to && said.recipe) {
      const watcher = watchers.get(key);
      const recipe = hands.keep(job, said, watcher != null);
      to = { id: recipe.id, names: recipe.items.map((it) => it.name) };
      full = recipe.steps != null;
      // Before anybody is told: the recipe must not be saved twice.
      if (!full) edit(key, { recipe: to });
      watcher?.({ is: 'recipe', recipe });
    }
    if (said.more && !full) {
      await pause(everyMs, signal);
      continue;
    }

    let steps = to && !full ? asSteps(said.steps, to.names.length) : null;
    let busy = said.busy;
    if (to && !full && !steps && said.method.length > 0) {
      const short = await shortenSteps(said.method, to.names);
      if (signal.aborted) return;
      busy = short === 'busy';
      steps = short === 'busy' ? null : short;
    }
    if (to && steps) hands.fill(to.id, to.names, steps);
    const watcher = watchers.get(key);
    dropRecipeJob(key);
    watcher?.({ is: 'steps', how: full || steps ? 'ok' : busy ? 'busy' : 'none' });
    return;
  }
}
