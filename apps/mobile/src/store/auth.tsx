import { isAuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';

import { wipeLoyaltyCards } from '@/lib/loyalty-cards';
import { clearAccountDataFromDevice } from '@/lib/local-data';
import { forgetProfileName } from '@/lib/profile-name';
import { syncLexicon } from '@/lib/item-lexicon';
import { flushOutbox, setOutboxOwner } from '@/lib/outbox';
import { forgetPushToken } from '@/lib/push';
import { isReviewer } from '@/lib/review-access';
import { endLogin, expectSignedIn, readExpiredSession, supabase } from '@/lib/supabase';
import { useT } from '@/store/locale';

/**
 * Authentication. Sign-in is optional — the app works fully logged-out with
 * local data; signing in unlocks household sharing and sync. Session is
 * persisted by the Supabase client (AsyncStorage).
 *
 * The production sign-in is passwordless email codes (sendCode / verifyCode),
 * which requires a working email sender in Supabase (Auth → SMTP). The
 * password methods are kept as a fallback but are no longer used by the UI.
 */

interface AuthContext {
  /** Goes up when the phone's own data was erased, so its stores start over. */
  wipes: number;
  session: Session | null;
  user: User | null;
  initializing: boolean;
  /** Send a 6-digit login code to the email. */
  sendCode: (email: string) => Promise<{ error?: string }>;
  /**
   * Verify the code and start a session. Returns the signed-in user's id on
   * success, so a caller can look up per-user on-device state (the remembered
   * profile name) without waiting for this context to re-render.
   */
  verifyCode: (email: string, token: string) => Promise<{ error?: string; userId?: string }>;
  /** Create an account with email + password. */
  signUpPassword: (email: string, password: string) => Promise<{ error?: string }>;
  /** Sign in with email + password. */
  signInPassword: (email: string, password: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  /** Permanently delete the account and all its data, then sign out. */
  deleteAccount: () => Promise<{ error?: string }>;
}

const Ctx = createContext<AuthContext | null>(null);

type TFn = (key: string, options?: Record<string, unknown>) => string;

/**
 * What went wrong, in the reader's language.
 *
 * Never the server's own sentence. It is always English, and it used to be
 * passed through whenever it was short enough: "Token has expired or is
 * invalid" is what somebody in Lyon read after mistyping a code. `fallback` is
 * what usually goes wrong at that step; only what needs different advice has a
 * sentence of its own.
 */
function cleanError(raw: unknown, fallback: string, t: TFn): string {
  if (isAuthRetryableFetchError(raw)) return t('authError.network');
  const { status, code } = (raw ?? {}) as { status?: number; code?: string };
  if (status === 429) return t('authError.tooMany');
  if (code === 'email_address_invalid') return t('authError.emailInvalid');
  return fallback;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [wipes, setWipes] = useState(0);
  const t = useT();
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);

  // One door in, so the outbox and the database client always hear about a
  // change of user before anything on screen can act on it.
  const apply = useCallback((next: Session | null) => {
    setOutboxOwner(next?.user.id ?? null);
    expectSignedIn(next != null);
    setSession(next);
  }, []);

  useEffect(() => {
    let answered = false;

    // A login that has run out: show the app as this person straight away and
    // let the renewal below happen in its own time. See readExpiredSession.
    void readExpiredSession().then((stored) => {
      if (answered || !stored) return;
      apply(stored);
      setInitializing(false);
    });

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        // No signal is not a sign-out. The stored session above stands.
        if (!data.session && isAuthRetryableFetchError(error)) return;
        answered = true;
        apply(data.session);
      })
      /*
       * getSession() reads the stored session, and will hit the network to
       * refresh an expired token — so it CAN reject, and this had no rejection
       * path at all. That was invisible for as long as nothing waited on
       * `initializing`; the moment the splash gate did, one failed refresh
       * meant an app that never finished launching.
       *
       * Whatever is stored on the phone is left standing. If there is nothing,
       * the session is already null and the app opens signed out, which is the
       * recoverable state: a permanent splash is not.
       */
      .catch(() => {})
      .finally(() => {
        setInitializing(false);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      // The client also announces "no session" when it merely failed to renew
      // one. Only an actual sign-out, or a login the server has ended, is one.
      if (!next && event !== 'SIGNED_OUT') return;
      answered = true;
      apply(next);
    });

    return () => sub.subscription.unsubscribe();
  }, [apply]);

  const value = useMemo<AuthContext>(
    () => ({
      session,
      wipes,
      user: session?.user ?? null,
      initializing,
      sendCode: async (email) => {
        if (isReviewer(email)) return {};
        try {
          const { error } = await supabase.auth.signInWithOtp({
            email: email.trim(),
            options: { shouldCreateUser: true },
          });
          if (error) {
            return { error: cleanError(error, t('authError.sendFailed'), t) };
          }
          return {};
        } catch (e) {
          return { error: cleanError(e, t('authError.network'), t) };
        }
      },
      verifyCode: async (email, token) => {
        try {
          const { data, error } = isReviewer(email)
            ? await supabase.auth.signInWithPassword({ email: email.trim(), password: token.trim() })
            : await supabase.auth.verifyOtp({
                email: email.trim(),
                token: token.trim(),
                type: 'email',
              });
          if (error) {
            return { error: cleanError(error, t('authError.codeWrong'), t) };
          }
          return { userId: data.user?.id };
        } catch (e) {
          return { error: cleanError(e, t('authError.network'), t) };
        }
      },
      signUpPassword: async (email, password) => {
        try {
          const { data, error } = await supabase.auth.signUp({
            email: email.trim(),
            password,
          });
          if (error) return { error: cleanError(error, t('authError.createFailed'), t) };
          if (!data.session) {
            return { error: t('authError.confirmEmailOn') };
          }
          return {};
        } catch (e) {
          return { error: cleanError(e, t('authError.network'), t) };
        }
      },
      signInPassword: async (email, password) => {
        try {
          const { error } = await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });
          if (error) return { error: cleanError(error, t('authError.signInFailed'), t) };
          return {};
        } catch (e) {
          return { error: cleanError(e, t('authError.network'), t) };
        }
      },
      signOut: async () => {
        // Clear BEFORE dropping the session, and the order is not arbitrary.
        //
        // Signing out first flips the providers to their local backends, which
        // immediately begin hydrating from the very keys we are about to
        // remove. The local grocery store then persists whatever it read on a
        // 300ms debounce — so a read that started before the wipe would write
        // the stale lists straight back, and the user would see the ghost of
        // their old data until the next launch.
        //
        // Clearing first leaves one much smaller race: a cloud fetch already in
        // flight can rewrite its own cache. That cache is keyed per household
        // and is only ever read again after signing back in as the same user,
        // at which point a fresh fetch replaces it anyway.
        //
        // Before either: whatever is still waiting gets one short chance to be
        // sent, because without the login it never can be. The same goes for
        // telling the server that this phone is no longer theirs to notify.
        await Promise.all([flushOutbox(4000), forgetPushToken(4000)]);
        await clearAccountDataFromDevice();
        await endLogin();
        apply(null);
        void syncLexicon();
      },
      deleteAccount: async () => {
        // Grab the id before anything signs us out — it's the key the local
        // loyalty cards and the remembered profile name are filed under, and
        // the session is gone afterwards.
        const deletedUserId = session?.user.id ?? null;
        try {
          const { error } = await supabase.rpc('delete_account');
          if (error) return { error: cleanError(error, t('authError.deleteFailed'), t) };
          // Loyalty cards live only on this device, so the server-side delete
          // can't reach them — clear them here or they'd outlive the account.
          await wipeLoyaltyCards(deletedUserId);
          if (deletedUserId) await forgetProfileName(deletedUserId);
          // The server rows are deleted, so a lingering cache would be a copy
          // of exactly the data they asked to have destroyed. Before the login
          // goes, for the reason given in signOut.
          await clearAccountDataFromDevice({ everything: true });
          // Without a household the lists are also in memory, in a store that
          // would write them back with the next change. This starts it afresh.
          setWipes((n) => n + 1);
          // The account is gone; drop the now-invalid session locally.
          await endLogin();
          apply(null);
          return {};
        } catch (e) {
          return { error: cleanError(e, t('authError.network'), t) };
        }
      },
    }),
    [session, initializing, wipes, apply, t],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
