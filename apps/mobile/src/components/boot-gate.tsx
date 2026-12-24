import { router } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type PropsWithChildren,
  type RefObject,
} from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { EMPTY_GLYPH, HERO_GLYPH } from '@/components/basket';
import { FirstRunStage, type Landing } from '@/components/first-run/stage';
import { KorbWordmark } from '@/components/korb-wordmark';
import { MeshBackground } from '@/components/mesh-background';
import { loadFonts } from '@/lib/fonts';
import { DURATION, EASE } from '@/lib/motion';
import { hydrateOnboarding, onboardingSeen } from '@/lib/onboarding';
import { useAuth } from '@/store/auth';
import { useGroceries } from '@/store/groceries';
import { useHousehold } from '@/store/household';
import { useLocale } from '@/store/locale';

/**
 * What is on screen between the app being tapped and the app being ready, and
 * the one way from there to Home.
 *
 * The native splash paints a white logo on green. This paints the same logo in
 * the same place, and then one of two things happens. On every launch but the
 * first, the app is built underneath and the cover lifts off it. On the first,
 * the logo becomes a basket and the introduction starts from it, on a stage laid
 * over the app (components/first-run/stage).
 *
 * Either way nothing is ever swapped for something else in the same place. The
 * app was the last of about eight full-screen replacements on a fresh install,
 * and each one was a flash.
 *
 * ---------------------------------------------------------------------------
 * Read this before changing anything here
 * ---------------------------------------------------------------------------
 *
 * A gate like this has been attempted twice before and broke the app both
 * times — the logo on screen forever, then an Android ANR. Both attempts held
 * the NATIVE splash via expo-splash-screen. That is the part that made them
 * unrecoverable: once `preventAutoHideAsync()` has been called, the only thing
 * that can take that screen down is JS calling `hideAsync()`, so any way JS can
 * fail to get there — a promise that never settles, a bundle that never
 * finishes evaluating — leaves a screen nothing can dismiss. The second attempt
 * added an unconditional 2.5s timeout and STILL hung, which says the failure
 * was never in the readiness logic at all.
 *
 * This gate is a React component. It cannot outlive the JS that draws it: if
 * the bundle is broken, this renders nothing rather than something permanent,
 * and ErrorBoundary is above it either way. That is the whole design.
 *
 * Two rules keep it that way. Both are enforced by scripts/check-splash.mjs:
 *
 *   1. NEVER call expo-splash-screen from here. Expo's default (hide on the
 *      first frame) hands straight over to this component, which paints the
 *      splash's own colour and logo on that frame, so the seam is invisible.
 *   2. NEVER wait on a flag that settles over the network. supabase-js applies
 *      no client timeout, so `useHousehold().loading`, entitlement and pantry
 *      intel can simply never resolve. Everything below is an AsyncStorage read
 *      with a `.catch()` and a `.finally()` — reads that cannot fail to finish.
 *
 * And a backstop for the case where the reasoning above is wrong anyway: an
 * unconditional timer reveals the app at BOOT_CAP_MS regardless of any flag.
 * It has no dependencies and no conditions, so the only way it does not fire is
 * if JS has stopped entirely — in which case this component is not on screen to
 * block anything.
 */

/**
 * How long the loading screen may stay up no matter what.
 *
 * Sized to be longer than the reads it waits on (a handful of AsyncStorage
 * gets, single-digit ms on real hardware) and shorter than a user's patience.
 * If this timer is ever what releases the gate, something is wrong — but the
 * app still starts, which is the only property that matters here.
 */
const BOOT_CAP_MS = 2500;

/** Matches app.json's expo-splash-screen colours, same as the stage's. */
const SPLASH_BG = { light: '#2E7442', dark: '#0E120C' } as const;

/** A launch still going after this gets the name next to the logo, for company. */
const SLOW_MS = 700;
/** How long the lists may take when an account has just been signed in to. */
const LANDING_CAP_MS = 2600;

interface Launch {
  /** The data provider's answer about itself, from underneath. */
  store: RefObject<ReturnType<typeof useGroceries> | null>;
  /** Home's first basket. */
  basket: RefObject<ComponentRef<typeof View> | null>;
  report: (hydrated: boolean) => void;
  /** Whether the app itself may be built yet. */
  open: boolean;
  /** Show the introduction again, over everything. */
  replay: () => void;
}
const Ctx = createContext<Launch | null>(null);

function useLaunch(): Launch {
  const launch = useContext(Ctx);
  if (!launch) throw new Error('useLaunch must be used within BootGate');
  return launch;
}

/** For the View around Home's first basket, so the introduction can land on it. */
export const useLandingBasket = () => useLaunch().basket;
export const useReplayFirstRun = () => useLaunch().replay;

/**
 * `boot`   the cover is up and the reads are out
 * `first`  the introduction is on, over the app
 * `open`   the app
 */
type Phase = 'boot' | 'first' | 'open';

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

export function BootGate({ children }: PropsWithChildren) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  /*
   * The things worth waiting for, and nothing else.
   *
   * - `initializing` is Supabase's stored-session read. It can hit the network
   *   to refresh an expired token, so it is the one flag here with a network
   *   path — but store/auth clears it in a `.finally()` on both the success and
   *   the failure branch, and check-splash asserts that it still does.
   * - `restored` is the remembered household id, read from AsyncStorage. NOT
   *   `loading`, which is false both before the fetch starts and after it ends
   *   and so cannot answer "has this resolved".
   * - `listsRead` is the lists cache, also AsyncStorage, in whichever backend
   *   the selector picked. It comes up from AppGate below, because this sits
   *   ABOVE the provider that knows: signing in swaps that provider, and all
   *   under it, and the introduction has to live through that.
   * - `localeReady` is the country and language, AsyncStorage as well.
   */
  const { initializing, user } = useAuth();
  const { restored } = useHousehold();
  const { ready: localeReady, chosen, previewLocale, t } = useLocale();
  const [listsRead, setListsRead] = useState(false);

  /*
   * Whether the introduction has been seen. Read before anything is shown, so
   * the first thing shown already knows.
   */
  const [flagsRead, setFlagsRead] = useState(false);
  useEffect(() => {
    let alive = true;
    const done = () => {
      if (alive) setFlagsRead(true);
    };
    // hydrateOnboarding swallows its own storage errors, so this cannot
    // reject — the catch is here so that stays true if that ever changes.
    hydrateOnboarding().then(done).catch(done);
    return () => {
      alive = false;
    };
  }, []);

  /*
   * The backstop. No dependency array entries, no conditions, no early return
   * above it — it is armed on mount and fires. Do not make this conditional.
   */
  const [capReached, setCapReached] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setCapReached(true), BOOT_CAP_MS);
    return () => clearTimeout(id);
  }, []);

  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(id);
  }, []);

  /*
   * The display face, or the timer it is raced against. Rule 2 above holds: what
   * is being waited on is a setTimeout, and the font can only shorten it. See
   * lib/fonts for why text drawn before it lands is a problem.
   */
  const [fontsSettled, setFontsSettled] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadFonts().then(() => {
      if (alive) setFontsSettled(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const ready =
    !initializing && restored && listsRead && flagsRead && fontsSettled && localeReady;

  const [phase, setPhase] = useState<Phase>('boot');
  /** The app is being built, under the introduction. */
  const [standingBy, setStandingBy] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [covered, setCovered] = useState(true);
  /** The introduction is over Home and may not be looked past. */
  const [hidden, setHidden] = useState(false);
  /** Where the introduction starts, decided once: choosing a country during it
   *  must not send it back to its own beginning. */
  const [start, setStart] = useState<'place' | 'fill'>('place');

  if (phase === 'boot' && (ready || capReached)) {
    // Out of time without an answer is not an answer: only somebody we KNOW is
    // new gets the introduction.
    const owed = localeReady && flagsRead && (!chosen || onboardingSeen() === false);
    if (owed) {
      setStart(chosen ? 'fill' : 'place');
      setHidden(true);
    }
    setPhase(owed ? 'first' : 'open');
  }

  /* --------------------------------------------- what the app reports up */

  const store = useRef<ReturnType<typeof useGroceries> | null>(null);
  const basket = useRef<ComponentRef<typeof View> | null>(null);

  const replay = useCallback(() => {
    setStart('place');
    setReplaying(true);
    setHidden(true);
    setPhase('first');
  }, []);

  const launch = useMemo<Launch>(
    () => ({ store, basket, report: setListsRead, open: phase === 'open' || standingBy, replay }),
    [phase, standingBy, replay],
  );

  const standBy = useCallback(() => {
    setStandingBy(true);
    // Watched again from Settings: it still ends on Home.
    if (replaying) router.navigate('/');
  }, [replaying]);

  /**
   * Where Home has its basket, once Home is there and knows what is in it.
   *
   * Straight after signing in that takes a moment: the household has to be
   * found, the lists fetched. The stage waits here, with the basket on it,
   * rather than uncovering a screen that is still loading. Not for ever, though:
   * the cap is a clock, and past it Home appears in whatever state it is in.
   *
   * `packed` says there is a list to expect. A brand-new account answers "no
   * lists" once, truthfully, before the ones from this phone have been carried
   * over to it, and landing on that answer puts a full basket down on an empty
   * one that fills up again a second later.
   */
  const findLanding = useCallback(async (packed: boolean): Promise<Landing | null> => {
    const until = Date.now() + LANDING_CAP_MS;
    let last = '';
    while (Date.now() < until) {
      await frame();
      const now = store.current;
      const view = basket.current;
      if (!now?.hydrated || !(now.known || now.unreachable) || !view) continue;
      const box = await new Promise<Omit<Landing, 'size' | 'list'>>((found) =>
        view.measureInWindow((x, y, width, height) => found({ x, y, width, height })),
      );
      if (!(box.width > 0)) continue;
      const list = now.lists[0];
      if (packed && !list) continue;
      // The same answer twice: it has been laid out, and is not still moving.
      const seen = `${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.width)},${Math.round(box.height)},${list?.id},${list?.items.length}`;
      if (seen !== last) {
        last = seen;
        continue;
      }
      return {
        ...box,
        size: list ? HERO_GLYPH : EMPTY_GLYPH,
        list: list
          ? {
              id: list.id,
              // The order Home piles them in: still to buy first.
              items: [...list.items.filter((it) => !it.checked), ...list.items.filter((it) => it.checked)].map(
                (it) => ({ key: it.id, name: it.name, category: it.category }),
              ),
            }
          : null,
      };
    }
    return null;
  }, []);

  const reveal = useCallback(() => setHidden(false), []);
  const finish = useCallback(() => {
    previewLocale(null);
    setPhase('open');
    setReplaying(false);
  }, [previewLocale]);

  /* ------------------------------------------------------------ the cover */

  /*
   * The cover comes off once what is under it has been drawn, two frames after
   * it was built. Over the introduction it is simply taken away, because the
   * first frame under it is the same picture; over the app it lifts.
   */
  const lift = useSharedValue(0);
  useEffect(() => {
    if (phase === 'boot' || !covered) return;
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        if (phase === 'first') {
          setCovered(false);
          return;
        }
        lift.value = withTiming(1, { duration: DURATION.enter, easing: EASE.exit }, (done) => {
          if (done) runOnJS(setCovered)(false);
        });
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [phase, covered, lift]);
  useEffect(() => () => cancelAnimation(lift), [lift]);

  const cover = useAnimatedStyle(() => ({ opacity: 1 - lift.value }));
  const mark = useAnimatedStyle(() => ({ transform: [{ scale: 1 + lift.value * 0.12 }] }));

  return (
    <Ctx.Provider value={launch}>
      <View
        style={styles.fill}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        aria-hidden={hidden}
      >
        {children}
      </View>

      {phase === 'first' && (
        <FirstRunStage
          start={start}
          replay={replaying}
          signedIn={user !== null}
          uncovered={!covered}
          groceries={() => store.current}
          onStandBy={standBy}
          findLanding={findLanding}
          onReveal={reveal}
          onDone={finish}
        />
      )}

      {covered && (
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.centre, { backgroundColor: SPLASH_BG[scheme] }, cover]}
          pointerEvents={phase === 'boot' ? 'auto' : 'none'}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('boot.loading')}
        >
          {/*
            The native splash paints this basket at 128dp in white, in the
            middle, and hands over on the first frame. The same thing in the
            same place, so nothing moves at the seam. The name only comes out
            when there is a wait for it to fill.
          */}
          <Animated.View style={mark}>
            <KorbWordmark size={128} handover named={slow && phase === 'boot'} />
          </Animated.View>
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

/**
 * The app, once there is something to show in it.
 *
 * Under the data provider, so that it can say when the lists have been read.
 * That provider is replaced when somebody signs in or changes household, and
 * everything below it with it; until the new one has read its own copy there is
 * only the app's plain background here, not a screen of nothing and not the
 * launch cover coming back.
 */
export function AppGate({ children }: PropsWithChildren) {
  const groceries = useGroceries();
  const { hydrated } = groceries;
  const { store, report, open } = useLaunch();

  useEffect(() => {
    store.current = groceries;
  }, [store, groceries]);
  useEffect(() => {
    if (hydrated) report(true);
  }, [report, hydrated]);

  // Its own unconditional timer, for its own wait. Same reasoning as above.
  const [capReached, setCapReached] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setCapReached(true), BOOT_CAP_MS);
    return () => clearTimeout(id);
  }, []);

  if (open && (hydrated || capReached)) return <>{children}</>;
  return (
    <View style={styles.fill}>
      <MeshBackground />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { alignItems: 'center', justifyContent: 'center' },
});
