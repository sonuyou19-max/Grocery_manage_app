/**
 * The rules of the outbox, with nothing in them that touches a phone.
 *
 * lib/outbox.ts stores and sends the writes; this file decides which may go at
 * the same time, what a server's answer means, and what the screen should show
 * while some are still waiting. Kept apart so check-outbox can run every rule
 * without a device, a database or a network.
 */

export type OutboxTable = 'shopping_lists' | 'list_items' | 'pantry_items' | 'price_entries' | 'recipes';

/**
 * The last one is a recipe's ingredients or steps. They go as they are: as text
 * the database would store one long string and refuse it.
 */
export type Cell = string | number | boolean | null | readonly object[];
/** A row as the DATABASE names it: snake_case columns, ISO dates. */
export type OutboxRow = Record<string, Cell>;
type Key = string | number | boolean | null;
export type OutboxMatch = [column: string, op: 'eq' | 'in' | 'is', value: Key | Key[]];

export interface WriteSpec {
  /** A fixed string per call site, for crash reports. Never interpolated. */
  op: string;
  table: OutboxTable;
  verb: 'insert' | 'update' | 'upsert' | 'delete';
  /** insert and upsert. */
  rows?: OutboxRow[];
  /** update. */
  set?: OutboxRow;
  /** update and delete. */
  match?: OutboxMatch[];
  onConflict?: string;
  /** Housekeeping the user never asked for: not counted, no message if refused. */
  quiet?: boolean;
  /** Only makes sense if this earlier write was accepted. */
  after?: string;
}

export interface PendingWrite extends WriteSpec {
  id: string;
  /** The account that made the change. It is never sent as anybody else. */
  owner: string;
  /** Rises by one per write, across restarts: the order things happened in. */
  seq: number;
  /** When the change was made, in ms. */
  at: number;
  tries: number;
}

/* -------------------------------------------------------------------------- */
/* Order                                                                      */
/* -------------------------------------------------------------------------- */

const valuesOf = (w: WriteSpec, column: string): string[] => {
  const out: string[] = [];
  for (const [col, op, value] of w.match ?? []) {
    if (col !== column || op === 'is') continue;
    for (const v of Array.isArray(value) ? value : [value]) out.push(String(v));
  }
  return out;
};

/**
 * What a write changes (`on`) and what must already be there for it (`needs`).
 *
 * Two writes that touch nothing in common may travel together. Everything else
 * goes in the order it happened, because the server does not complain when it
 * does not: a tick that overtakes its own item's insert matches no row, reports
 * success, and is gone.
 */
export function keysOf(w: WriteSpec): { on: string[]; needs: string[] } {
  const on: string[] = [];
  const needs: string[] = [];
  const rows = w.rows ?? [];

  switch (w.table) {
    case 'shopping_lists':
      for (const r of rows) {
        on.push(`list:${r.id}`);
        if (r.recipe_id) needs.push(`recipe:${r.recipe_id}`);
      }
      for (const id of valuesOf(w, 'id')) on.push(`list:${id}`);
      if (w.set?.recipe_id) needs.push(`recipe:${w.set.recipe_id}`);
      break;
    case 'recipes':
      for (const r of rows) on.push(`recipe:${r.id}`);
      for (const id of valuesOf(w, 'id')) on.push(`recipe:${id}`);
      break;
    case 'list_items':
      for (const r of rows) {
        on.push(`item:${r.id}`);
        needs.push(`list:${r.list_id}`);
      }
      for (const id of valuesOf(w, 'id')) on.push(`item:${id}`);
      break;
    case 'pantry_items':
      for (const r of rows) {
        on.push(`pantry:${r.item_key}`);
        if (r.home_list_id) needs.push(`list:${r.home_list_id}`);
      }
      for (const key of valuesOf(w, 'item_key')) on.push(`pantry:${key}`);
      if (w.set?.home_list_id) needs.push(`list:${w.set.home_list_id}`);
      break;
    case 'price_entries':
      for (const r of rows) {
        on.push(`price:${r.id}`);
        needs.push(`priceKey:${r.item_key}`);
        if (r.receipt_id) needs.push(`receipt:${r.receipt_id}`);
      }
      for (const id of valuesOf(w, 'id')) on.push(`price:${id}`);
      for (const key of valuesOf(w, 'item_key')) on.push(`priceKey:${key}`);
      for (const id of valuesOf(w, 'receipt_id')) on.push(`receipt:${id}`);
      break;
  }
  return { on, needs };
}

/**
 * The writes that may leave now, oldest first.
 *
 * `busy` are on their way or being held back after a server error; whatever
 * depends on them waits too, and everything unrelated does not. One pass with
 * running sets rather than comparing pairs, so a long offline shop stays cheap.
 */
export function sendable(queue: PendingWrite[], busy: ReadonlySet<string>): PendingWrite[] {
  const out: PendingWrite[] = [];
  const earlier = new Set<string>();
  const changed = new Set<string>();
  const needed = new Set<string>();
  for (const w of queue) {
    const { on, needs } = keysOf(w);
    const waits =
      (w.after !== undefined && earlier.has(w.after)) ||
      on.some((k) => changed.has(k) || needed.has(k)) ||
      needs.some((k) => changed.has(k));
    if (!waits && !busy.has(w.id)) out.push(w);
    earlier.add(w.id);
    for (const k of on) changed.add(k);
    for (const k of needs) needed.add(k);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* What the server's answer means                                             */
/* -------------------------------------------------------------------------- */

/**
 *  - done       it is in the database
 *  - offline    nothing came back: stop, try all of them later
 *  - retry      the server is having trouble with this one: later
 *  - duplicate  the row is already there
 *  - refused    it will never be accepted
 */
export type Verdict = 'done' | 'offline' | 'retry' | 'duplicate' | 'refused';

const GIVE_UP_TRIES = 8;
const GIVE_UP_MS = 3 * 24 * 60 * 60 * 1000;

export function verdictOf(
  answer: { error: { code?: string | null } | null; status: number },
  write: Pick<PendingWrite, 'tries' | 'at'>,
  now: number,
): Verdict {
  const { error, status } = answer;
  if (!error) return 'done';
  // supabase-js answers 0 when the request itself failed: no signal, timed out.
  if (!status) return 'offline';
  if (error.code === '23505') return 'duplicate';
  // 401 is a login that ran out, not a no: the next attempt has a fresh one.
  if (status === 401 || status === 408 || status === 425 || status === 429 || status >= 500) {
    // A server that has said "not now" for three days means never. Holding on
    // to it would leave the "not saved" note up for good.
    return write.tries >= GIVE_UP_TRIES && now - write.at > GIVE_UP_MS ? 'refused' : 'retry';
  }
  return 'refused';
}

/** Seconds between attempts while there is no signal. */
export function retryDelayMs(attempt: number): number {
  return [2, 4, 8, 15][Math.min(attempt, 3)] * 1000;
}

/* -------------------------------------------------------------------------- */
/* What the screen shows meanwhile                                            */
/* -------------------------------------------------------------------------- */

/**
 * Lay waiting writes over rows the server just returned.
 *
 * Without this, every refresh would undo whatever has not been sent yet.
 * Replaying a write the server already has changes nothing, so it is safe to
 * include one that was answered while the rows were on their way.
 *
 * `scope` names the columns every row here shares and the query did not select
 * (the household, or an item's list). It decides which inserts belong here.
 */
export function applyWrites<T extends object>(
  rows: T[],
  writes: readonly PendingWrite[],
  table: OutboxTable,
  scope: OutboxRow,
  /** What the database fills in by itself, for a row it has not seen yet. */
  defaults: (w: PendingWrite) => OutboxRow = () => ({}),
): T[] {
  let out = rows;
  const read = (row: T, col: string): unknown =>
    col in row ? (row as Record<string, unknown>)[col] : scope[col];
  const inScope = (r: OutboxRow) =>
    Object.entries(scope).every(([col, v]) => r[col] === undefined || r[col] === v);
  const matches = (row: T, match: OutboxMatch[]) =>
    match.every(([col, op, value]) => {
      const has = read(row, col) ?? null;
      if (op === 'in') return (value as Key[]).includes(has as Key);
      return has === value;
    });

  for (const w of writes) {
    if (w.table !== table) continue;
    if (w.verb === 'delete') {
      out = out.filter((row) => !matches(row, w.match ?? []));
    } else if (w.verb === 'update') {
      out = out.map((row) => (matches(row, w.match ?? []) ? { ...row, ...w.set } : row));
    } else {
      const keys = w.verb === 'upsert' ? (w.onConflict ?? 'id').split(',') : ['id'];
      for (const r of w.rows ?? []) {
        if (!inScope(r)) continue;
        const same = (row: T) => keys.every((k) => read(row, k.trim()) === r[k.trim()]);
        if (!out.some(same)) out = [...out, { ...defaults(w), ...r } as unknown as T];
        else if (w.verb === 'upsert') out = out.map((row) => (same(row) ? { ...row, ...r } : row));
      }
    }
  }
  return out;
}

/**
 * Someone else added the same item first, so the server kept their row.
 *
 * A tick made on our copy belongs to theirs now: the milk is in the basket
 * either way. Anything else aimed at our copy is dropped. Above all a delete,
 * which would take away the item THEY wanted.
 */
export function retarget(queue: PendingWrite[], ours: string, theirs: string): PendingWrite[] {
  return queue.flatMap((w) => {
    if (w.table !== 'list_items' || !valuesOf(w, 'id').includes(ours)) return [w];
    if (w.verb !== 'update' || w.set?.checked === undefined) return [];
    return [{ ...w, match: [['id', 'eq', theirs]] as OutboxMatch[] }];
  });
}
