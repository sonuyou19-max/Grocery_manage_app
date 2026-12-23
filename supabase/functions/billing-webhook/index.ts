// Supabase Edge Function: billing-webhook
//
// The only thing in the entire system permitted to grant Korb Plus.
//
// RevenueCat posts here on every subscription event — first purchase, renewal,
// cancellation, expiry, billing issue, refund. It writes one row per user in
// `subscriptions` (migration 0024), whose `current_period_end` is what
// `is_entitled()` reads. No client can reach that table: it has a SELECT policy
// and no INSERT, UPDATE or DELETE policy at all, so the absence of those
// policies is what makes a self-granted subscription impossible rather than
// merely discouraged.
//
// Deploy:  supabase functions deploy billing-webhook --no-verify-jwt
// Secrets: supabase secrets set REVENUECAT_WEBHOOK_SECRET=$(openssl rand -hex 32)
//
// --no-verify-jwt is REQUIRED and is not a weakening. RevenueCat is not a Korb
// user and has no Supabase token to present; if the platform rejects the
// request before it reaches this file, no subscription is ever recorded. The
// authentication that replaces it is the shared secret checked below, which is
// the scheme RevenueCat itself specifies.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { decide, type RevenueCatEvent } from '../_shared/billing-event.ts';

/**
 * Constant-time string compare.
 *
 * A plain `===` on a secret leaks its length and, in principle, its prefix
 * through timing. The comparison here is cheap and the attack is exotic, but
 * this is the single check standing between the open internet and the table
 * that decides who has paid, so it is not the place to be relaxed.
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET') ?? '';
  // Fail closed. An unset secret must not mean "accept everything" — that is
  // the exact configuration mistake that turns a webhook into a public
  // "give me a subscription" endpoint.
  if (!secret) return new Response('Not configured', { status: 503 });

  const presented = req.headers.get('Authorization') ?? '';
  if (!timingSafeEqual(presented, secret)) return new Response('Unauthorized', { status: 401 });

  const body = await req.json().catch(() => null);
  const event = (body?.event ?? {}) as RevenueCatEvent;
  const decision = decide(event);
  // 200, so RevenueCat stops retrying a message that can never succeed.
  // Retrying it for days would bury the real failures.
  if (decision.kind === 'skip') return Response.json({ ok: true, skipped: decision.why });

  // Service role: this is the writer the RLS policies were written to exclude
  // everyone else from. It never leaves the function.
  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  );

  // Both compare the time of the event with the last one applied, in one
  // statement (migration 0050): two events can arrive in the same instant.
  const iso = (ms: number) => new Date(ms).toISOString();
  const { data: applied, error } =
    decision.kind === 'move'
      ? await admin.rpc('move_subscription', {
          p_from: decision.from,
          p_to: decision.to,
          p_event_id: event.id ?? null,
          p_at: iso(decision.at),
        })
      : await admin.rpc('apply_subscription_event', {
          p_user: decision.user,
          p_until: iso(decision.until),
          p_store: decision.store,
          p_event_id: event.id ?? null,
          p_at: iso(decision.at),
          p_extend_only: decision.extendOnly,
        });

  // The account was deleted. There is nobody left to credit.
  if (error?.code === '23503') return Response.json({ ok: true, skipped: 'no such user' });
  if (error) {
    // 500 so RevenueCat retries. A dropped RENEWAL would silently expire a
    // paying customer at the end of their period, and they would have no way
    // to tell that anything had gone wrong except losing access.
    console.error('subscription event failed', error.message);
    return new Response('Write failed', { status: 500 });
  }

  return Response.json({ ok: true, applied });
});
