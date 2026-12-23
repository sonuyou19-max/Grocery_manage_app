import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { reportWriteFailure } from '@/lib/monitoring';
import {
  retarget,
  retryDelayMs,
  sendable,
  verdictOf,
  type PendingWrite,
  type WriteSpec,
} from '@/lib/outbox-core';
import { normalizeKey } from '@/lib/pantry-intel';
import { supabase } from '@/lib/supabase';

/**
 * The outbox: every change to a list or the pantry waits here until the server
 * has confirmed it.
 *
 * Shops have bad reception. Before this, each change was sent once, and when
 * that failed the next refresh put the screen back to what the server knew. In
 * a basement supermarket that meant a whole shop ticked off, then unticked, and
 * nobody told. Now a change is written down on the phone first and leaves that
 * list only when it is saved, or when the server says it never will be, in
 * which case the user is told (components/sync-note).
 *
 * Everything here is safe to send twice. Ids are made on the phone, so a repeat
 * of an insert whose answer got lost is a duplicate and not a second row.
 *
 * The rules (order, verdicts, what the screen shows meanwhile) are in
 * lib/outbox-core, where check-outbox can run them.
 */

const STORAGE_KEY = 'korb.outbox.v1';
/** Unrelated writes travel together, so a scanned receipt is not a slow parade. */
const AT_ONCE = 6;
/** A request on one bar of signal can hang for a minute. This is long enough. */
const TIMEOUT_MS = 15_000;
/** Shorter than this and the note would flash on every ordinary tick. */
const QUIET_MS = 4_000;
/** Left by an account that never came back to this phone. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

let queue: PendingWrite[] = [];
let seq = 0;
let owner: string | null = null;
let loaded = false;

/** On their way right now. */
const flying = new Set<string>();
/** The server had trouble with these; they sit out until the next round. */
const held = new Set<string>();
/** Refused or duplicate, so a refresh already under way must not redraw them. */
const dropped = new Set<string>();

let paused = false;
let attempt = 0;
/** Something had to be tried again and the queue has not been empty since. */
let outage = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/* -------------------------------------------------------------------------- */
/* On the phone                                                               */
/* -------------------------------------------------------------------------- */

let saving: Promise<void> | null = null;
let saveAgain = false;

/** Write the queue down. Calls made while one is running share the next one. */
function persist(): Promise<void> {
  if (saving) {
    saveAgain = true;
    return saving;
  }
  saving = (async () => {
    do {
      saveAgain = false;
      try {
        if (queue.length === 0) await AsyncStorage.removeItem(STORAGE_KEY);
        else await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
      } catch {
        // Storage is full or broken. The change is still in memory and still
        // on its way; it only loses its protection against a restart.
      }
    } while (saveAgain);
    saving = null;
  })();
  return saving;
}

/** Read what an earlier run left behind. Resolves once, before the first fetch. */
export const outboxReady: Promise<void> = (async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const old: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(old)) {
      const kept = (old as PendingWrite[]).filter((w) => Date.now() - w.at < KEEP_MS);
      const last = kept.reduce((max, w) => Math.max(max, w.seq), 0);
      // Anything changed while this was loading happened afterwards.
      queue = [...kept, ...queue.map((w) => ({ ...w, seq: w.seq + last }))];
      seq += last;
    }
  } catch {
    // Unreadable. Nothing to send.
  }
  loaded = true;
  announce();
  kickOutbox();
})();

/* -------------------------------------------------------------------------- */
/* What others can see                                                        */
/* -------------------------------------------------------------------------- */

export interface OutboxStatus {
  /** Changes not yet saved, housekeeping excluded. */
  count: number;
  /** True once it has taken long enough to be worth mentioning. */
  waiting: boolean;
}

const IDLE: OutboxStatus = { count: 0, waiting: false };
let status: OutboxStatus = IDLE;
let slow = false;
let slowTimer: ReturnType<typeof setTimeout> | null = null;

const watchers = new Set<() => void>();

const mine = () => queue.filter((w) => w.owner === owner);

function announce(): void {
  const count = mine().filter((w) => !w.quiet).length;
  if (count === 0) {
    slow = false;
    if (slowTimer) clearTimeout(slowTimer);
    slowTimer = null;
  } else if (!slow && !slowTimer) {
    slowTimer = setTimeout(() => {
      slowTimer = null;
      slow = true;
      announce();
    }, QUIET_MS);
  }
  const next = count === 0 ? IDLE : { count, waiting: slow };
  if (next.count === status.count && next.waiting === status.waiting) return;
  status = next;
  watchers.forEach((fn) => fn());
}

export function useOutboxStatus(): OutboxStatus {
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    () => status,
    () => IDLE,
  );
}

export const outboxStatus = (): OutboxStatus => status;

export type OutboxEvent =
  /** The server's rows and ours differ now: read them again. */
  | { type: 'stale' }
  /** A change the user made will not be saved. */
  | { type: 'refused' };

const listeners = new Set<(e: OutboxEvent) => void>();

export function onOutbox(fn: (e: OutboxEvent) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const emit = (e: OutboxEvent) => listeners.forEach((fn) => fn(e));

/** Take this before reading from the server, and hand it to `waitingSince`. */
export const outboxSnapshot = (): readonly PendingWrite[] => mine();

/**
 * Every write the rows just read may be missing: those waiting when the read
 * began, plus those made since.
 */
export function waitingSince(before: readonly PendingWrite[]): PendingWrite[] {
  const now = mine();
  const ids = new Set(now.map((w) => w.id));
  return [...before.filter((w) => !ids.has(w.id) && !dropped.has(w.id)), ...now].sort(
    (a, b) => a.seq - b.seq,
  );
}

/* -------------------------------------------------------------------------- */
/* Adding and sending                                                         */
/* -------------------------------------------------------------------------- */

/** Who is signed in. Changes left by another account stay put and unsent. */
export function setOutboxOwner(userId: string | null): void {
  if (owner === userId) return;
  owner = userId;
  announce();
  // Not from inside the caller: this runs in the auth client's own callback,
  // and sending starts by asking that client for the session.
  setTimeout(kickOutbox, 0);
}

/**
 * Save a change. Returns its id, for a later write that only makes sense if
 * this one is accepted (`after`).
 */
export function queueWrite(spec: WriteSpec): string {
  seq += 1;
  const write: PendingWrite = {
    ...spec,
    id: `${Date.now().toString(36)}-${seq}-${Math.random().toString(36).slice(2, 8)}`,
    owner: owner ?? '',
    seq,
    at: Date.now(),
    tries: 0,
  };
  queue = [...queue, write];
  announce();
  void persist().then(kickOutbox);
  return write.id;
}

/** Try again now: signal may be back. Cheap when there is nothing waiting. */
export function kickOutbox(): void {
  if (flying.size === 0) {
    paused = false;
    held.clear();
  }
  pump();
}

function pump(): void {
  if (!loaded || !owner) return;
  if (!paused) {
    for (const w of sendable(mine(), new Set([...flying, ...held]))) {
      if (flying.size >= AT_ONCE) break;
      void send(w);
    }
  }
  if (flying.size > 0 || mine().length === 0) return;
  // Nothing on its way and something left: wait, then go round again.
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    kickOutbox();
  }, retryDelayMs(attempt));
  attempt += 1;
  outage = true;
}

async function send(w: PendingWrite): Promise<void> {
  flying.add(w.id);
  let answer: Answer;
  try {
    answer = await post(w);
  } catch {
    answer = { error: { message: 'request failed' }, status: 0 };
  }
  // Signed out or cleared while it was away.
  if (!queue.some((x) => x.id === w.id)) {
    flying.delete(w.id);
    return;
  }

  let verdict = verdictOf(answer, w, Date.now());

  if (verdict === 'refused' && answer.error?.code === '23503' && dropHomeList(w)) {
    // The pantry row is fine; the list it remembers is gone. Without the
    // memory it goes through.
    verdict = 'retry';
    flying.delete(w.id);
    void persist();
    pump();
    return;
  }

  const taken = verdict === 'duplicate' && isTakenName(w, answer);
  if (taken) {
    const theirs = await findTheirs(w);
    if (theirs === undefined) verdict = 'offline';
    else queue = theirs ? retarget(queue, String(w.rows?.[0].id), theirs) : queue;
  }

  flying.delete(w.id);
  switch (verdict) {
    case 'offline':
      paused = true;
      break;
    case 'retry':
      held.add(w.id);
      queue = queue.map((x) => (x.id === w.id ? { ...x, tries: x.tries + 1 } : x));
      void persist();
      break;
    default: {
      attempt = 0;
      const rejected = verdict === 'refused' || taken || (verdict === 'duplicate' && w.verb === 'update');
      if (rejected) {
        reportWriteFailure(w.op, answer.error);
        dropped.add(w.id);
      }
      queue = queue.filter((x) => {
        if (x.id === w.id) return false;
        if (verdict !== 'refused' || x.after !== w.id) return true;
        dropped.add(x.id);
        return false;
      });
      void persist();
      if (verdict === 'refused' && !w.quiet) emit({ type: 'refused' });
      // After an outage the live connection may have missed other people's
      // changes too, so the last one out asks for a fresh read.
      const over = outage && mine().length === 0;
      if (over) outage = false;
      if (rejected || over) emit({ type: 'stale' });
    }
  }
  announce();
  pump();
}

interface Answer {
  error: { code?: string; message?: string } | null;
  status: number;
}

/**
 * The login to send with, or null when this account cannot be used right now.
 *
 * Asked for explicitly on every write. Left to itself the client falls back to
 * the PUBLIC key when a login has run out and cannot be renewed, and an update
 * sent that way matches no rows and reports success: the change would be
 * crossed off here and exist nowhere.
 */
async function login(w: PendingWrite): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id === w.owner ? data.session.access_token : null;
}

async function post(w: PendingWrite): Promise<Answer> {
  const token = await login(w);
  if (!token) return { error: { message: 'no session' }, status: 0 };

  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const table = supabase.from(w.table);
    let request =
      w.verb === 'insert'
        ? table.insert(w.rows ?? [])
        : w.verb === 'upsert'
          ? table.upsert(w.rows ?? [], { onConflict: w.onConflict })
          : w.verb === 'update'
            ? table.update(w.set ?? {})
            : table.delete();
    for (const [column, op, value] of w.match ?? []) {
      if (op === 'in') request = request.in(column, value as string[]);
      else if (op === 'is') request = request.is(column, value as null);
      else request = request.eq(column, value as string);
    }
    const { error, status: code } = await request
      .setHeader('Authorization', `Bearer ${token}`)
      .abortSignal(stop.signal);
    return { error, status: code };
  } finally {
    clearTimeout(timer);
  }
}

/** Another member's open row has this name (migration 0018), not a resend of ours. */
function isTakenName(w: PendingWrite, answer: Answer): boolean {
  return (
    w.table === 'list_items' &&
    w.verb === 'insert' &&
    (answer.error?.message ?? '').includes('idx_items_unique_open')
  );
}

/** Their row's id, null when it has gone again, undefined when we cannot ask. */
async function findTheirs(w: PendingWrite): Promise<string | null | undefined> {
  const row = w.rows?.[0];
  if (!row) return null;
  try {
    const { data, error } = await supabase
      .from('list_items')
      .select('id')
      .eq('list_id', String(row.list_id))
      .eq('item_key', normalizeKey(String(row.name)))
      .eq('checked', false)
      .limit(1);
    if (error) return undefined;
    return (data?.[0]?.id as string | undefined) ?? null;
  } catch {
    return undefined;
  }
}

function dropHomeList(w: PendingWrite): boolean {
  if (w.table !== 'pantry_items' || !w.rows?.some((r) => r.home_list_id)) return false;
  const rows = w.rows.map((r) => ({ ...r, home_list_id: null }));
  queue = queue.map((x) => (x.id === w.id ? { ...x, rows } : x));
  return true;
}

/* -------------------------------------------------------------------------- */
/* Signing out                                                                */
/* -------------------------------------------------------------------------- */

/** Give waiting changes a last chance before the login goes away. */
export async function flushOutbox(maxMs: number): Promise<void> {
  kickOutbox();
  const until = Date.now() + maxMs;
  while (mine().length > 0 && !paused && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Forget everything unsent. The rows name what somebody bought. */
export async function clearOutbox(): Promise<void> {
  queue = [];
  held.clear();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  attempt = 0;
  outage = false;
  announce();
  await persist();
}

AppState.addEventListener('change', (state) => {
  if (state === 'active') kickOutbox();
});
