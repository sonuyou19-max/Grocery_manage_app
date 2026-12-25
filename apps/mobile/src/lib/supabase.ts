import { createClient, type Session } from '@supabase/supabase-js';
import 'react-native-url-polyfill/auto';

import { mayUseAi } from '@/lib/ai-consent';
import { sessionStore } from '@/lib/session-store';

/**
 * Project URL and anon/publishable key are safe to commit: they ship inside
 * every user's app bundle regardless, and access is enforced by the
 * database's row-level security policies, not by hiding these values.
 * EXPO_PUBLIC_* env vars override them for pointing at a different project
 * (e.g. staging) without touching this file.
 */
const KORB_SUPABASE_URL = 'https://vtgmvamwspqnrmdliqhh.supabase.co';
const KORB_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ0Z212YW13c3BxbnJtZGxpcWhoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQzNjQ4NzgsImV4cCI6MjA5OTk0MDg3OH0.GsLH0c3Wh38fHZiMcM5MLN7LyZaabSldMxeJdfmsoyQ';

export const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? KORB_SUPABASE_URL;
export const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? KORB_SUPABASE_ANON_KEY;

/** The client's own default, spelled out because readExpiredSession needs it too. */
const SESSION_KEY = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

let signedIn = false;

/** Told by the auth store. See `memberFetch`. */
export function expectSignedIn(yes: boolean): void {
  signedIn = yes;
}

export const isSignedIn = (): boolean => signedIn;

/**
 * Never ask the database for a signed-in person's data as a stranger.
 *
 * When a login has run out and cannot be renewed, because there is no signal at
 * that moment, supabase-js quietly sends the public key instead. The database
 * then answers honestly: a stranger has no lists, and an update by a stranger
 * matches no rows. Both come back as a SUCCESS, so the app would replace the
 * saved lists with nothing and call an unsaved change saved.
 *
 * Failing here turns that into what it is, a request that did not get through,
 * and everything that handles bad reception handles this too.
 */
const memberFetch: typeof fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (
    signedIn &&
    url.includes('/rest/v1/') &&
    new Headers(init?.headers).get('Authorization') === `Bearer ${supabaseAnonKey}`
  ) {
    return Promise.reject(new TypeError('login not renewed yet'));
  }
  return fetch(input, init);
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: memberFetch },
  auth: {
    storage: sessionStore,
    storageKey: SESSION_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/**
 * The session as it was last saved on this phone, but only if it has run out.
 *
 * `getSession()` answers "signed out" when an old login cannot be renewed, and
 * takes up to half a minute to say so. That is the shop with no reception: the
 * app would open as a guest, with no lists. The person is still signed in and
 * this is who they are; the client renews the login when there is signal.
 */
export async function readExpiredSession(): Promise<Session | null> {
  try {
    const raw = await sessionStore.getItem(SESSION_KEY);
    const s = raw ? (JSON.parse(raw) as Partial<Session>) : null;
    if (!s?.access_token || !s.refresh_token || !s.user?.id || !s.expires_at) return null;
    // The client's own margin: inside it, getSession goes to the network.
    return s.expires_at * 1000 - Date.now() < 90_000 ? (s as Session) : null;
  } catch {
    return null;
  }
}

/**
 * End the login on this phone, whatever the network says.
 *
 * The client's own sign-out first renews a login that has run out, and gives up
 * after half a minute without signal WITHOUT signing out. By then this phone's
 * copy of the lists is already cleared, so the person would still be signed in,
 * to nothing. The server is asked for a moment; the phone does not depend on it.
 */
export async function endLogin(): Promise<void> {
  const error = await Promise.race([
    supabase.auth.signOut().then((r) => r.error, (e: unknown) => e),
    new Promise((resolve) => setTimeout(() => resolve('timeout'), 5000)),
  ]);
  if (!error) return;
  await Promise.all(
    ['', '-user', '-code-verifier'].map((end) => sessionStore.removeItem(SESSION_KEY + end)),
  ).catch(() => {});
}

/**
 * Headers for a call to an AI edge function.
 *
 * Sends the signed-in user's access token rather than the anon key, so the
 * server can meter spend per PERSON. Metering by IP alone is both too strict
 * and too loose — carrier-grade NAT puts a whole mobile network behind one
 * address, while any VPN hands out a fresh identity per request. See
 * functions/_shared/rate-limit.ts.
 *
 * Falls back to the anon key when signed out, which is the correct token for a
 * guest and keeps the app working exactly as before for them.
 *
 * getSession() reads from storage and refreshes if needed, so this is async;
 * every caller already awaits a network round trip, so the cost is invisible.
 *
 * Throws unless this person has said yes to AI. The screens ask before they get
 * here; this is what makes a forgotten question harmless. See lib/ai-consent.
 */
export async function aiFunctionHeaders(): Promise<Record<string, string>> {
  if (!mayUseAi()) throw new Error('no yes to AI');
  let token = supabaseAnonKey;
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) token = data.session.access_token;
  } catch {
    // Signed out, or storage unavailable — the anon key is the right answer.
  }
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}
