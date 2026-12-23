/**
 * What one RevenueCat event means for somebody's access.
 *
 * Pure, so check-billing-webhook.mjs can run it. Getting this wrong costs
 * somebody money in either direction, and none of the mistakes this file fixes
 * would have been visible until it did:
 *
 *   - a refund is NOT an event of its own. It is a CANCELLATION with a reason,
 *     and was read as an ordinary cancellation, which keeps access;
 *   - a failed payment gives its grace period in a field of its own;
 *   - test purchases arrive at the same address as real ones;
 *   - a TRANSFER names no user, only the accounts it goes from and to;
 *   - events may arrive late, twice, or in another order than they happened.
 */

export interface RevenueCatEvent {
  type?: string;
  id?: string;
  app_user_id?: string | null;
  original_app_user_id?: string | null;
  aliases?: string[] | null;
  event_timestamp_ms?: number | null;
  expiration_at_ms?: number | null;
  grace_period_expiration_at_ms?: number | null;
  cancel_reason?: string | null;
  environment?: string | null;
  store?: string | null;
  transferred_from?: string[] | null;
  transferred_to?: string[] | null;
}

export type Decision =
  /** Access ends at `until`. `extendOnly` never takes away what is already there. */
  | { kind: 'set'; user: string; until: number; at: number; store: string; extendOnly: boolean }
  /** Whatever the first accounts had now belongs to the last one. */
  | { kind: 'move'; from: string[]; to: string; at: number }
  | { kind: 'skip'; why: string };

/**
 * Events that mean "this person has access until X".
 *
 * Deliberately a list of what grants. Anything unrecognised — a new event type,
 * a test ping, a pause that has not started — changes nothing, which is the
 * safe direction: an unknown event that quietly extended access would be a free
 * subscription forever.
 *
 * CANCELLATION is here on purpose. Cancelling means "do not renew"; the person
 * has paid through the expiry and keeps Plus until then, as the Terms say.
 */
const GRANTING = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'PRODUCT_CHANGE',
  'UNCANCELLATION',
  'CANCELLATION',
  'BILLING_ISSUE',
  'SUBSCRIPTION_EXTENDED',
  'REFUND_REVERSED',
]);

const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const korbUsers = (ids: Array<string | null | undefined>) =>
  ids.filter((id): id is string => typeof id === 'string' && UUID.test(id));

export function decide(event: RevenueCatEvent, now = Date.now()): Decision {
  const type = event.type ?? '';
  // When it happened, not when it got here. A clock ahead of ours must not
  // make every later event look old.
  const at = Math.min(event.event_timestamp_ms ?? now, now);
  const sandbox = event.environment === 'SANDBOX';

  if (type === 'TRANSFER') {
    if (sandbox) return { kind: 'skip', why: 'sandbox transfer' };
    const [to] = korbUsers(event.transferred_to ?? []);
    const from = korbUsers(event.transferred_from ?? []).filter((id) => id !== to);
    if (!to || from.length === 0) return { kind: 'skip', why: 'transfer without korb user ids' };
    return { kind: 'move', from, to, at };
  }

  // The app user id IS the Supabase user id (see lib/billing.ts). A purchase
  // made before signing in carries an anonymous one first and the real one
  // among the others.
  const [user] = korbUsers([event.app_user_id, event.original_app_user_id, ...(event.aliases ?? [])]);
  if (!user) return { kind: 'skip', why: 'not a korb user id' };

  const store = /APP_STORE/.test(event.store ?? '') ? 'app_store' : 'play';
  // The money has gone back, so the access goes with it.
  const refunded = type === 'CANCELLATION' && event.cancel_reason === 'CUSTOMER_SUPPORT';
  const ended = refunded || type === 'EXPIRATION';
  if (!ended && !GRANTING.has(type)) return { kind: 'skip', why: type || 'no type' };

  const until = ended
    ? Math.min(at, event.expiration_at_ms ?? at)
    : Math.max(event.expiration_at_ms ?? 0, type === 'BILLING_ISSUE' ? event.grace_period_expiration_at_ms ?? 0 : 0);
  // It used to mean "until now", which ended a paid subscription.
  if (until === 0) return { kind: 'skip', why: `${type} without an expiry` };

  /*
   * A test purchase. Refusing them all would leave the people who review the
   * app for the stores without what they came to check, so one is honoured for
   * a day at most and never touches what somebody paid for.
   */
  if (sandbox) {
    if (ended) return { kind: 'skip', why: `sandbox ${type}` };
    return { kind: 'set', user, until: Math.min(until, now + DAY), at, store, extendOnly: true };
  }

  // While a store retries the card, access never gets shorter.
  return { kind: 'set', user, until, at, store, extendOnly: type === 'BILLING_ISSUE' };
}
