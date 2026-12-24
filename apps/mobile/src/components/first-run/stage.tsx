import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  BackHandler,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, {
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { pileHeight, pileUp, RIM_H, type BasketItem } from '@/components/basket';
import { MeshBackground } from '@/components/mesh-background';
import { PressScale } from '@/components/press-scale';
import { Pressable } from '@/components/pressable';
import { SignInForm, useSignIn } from '@/components/sign-in-form';
import { flagFor, regionByCode, type Region } from '@/i18n';
import {
  BASKET_BODY,
  BASKET_W,
  castMax,
  castOf,
  JARS,
  jarShelf,
  layoutFor,
  listCard,
  PILE_ROOM,
  receiptPaper,
  RIM_TO_MARK,
  samplePrice,
  SCENES,
  shelfFor,
  shelfPlace,
  type Box,
  type Good,
  type Place,
  type Pose,
  type SceneKey,
} from '@/lib/first-run';
import { haptics } from '@/lib/haptics';
import { basketTint, BASKETS, idForKorbGreen } from '@/lib/list-tint';
import { DURATION, EASE, SPRING } from '@/lib/motion';
import { markOnboardingSeen } from '@/lib/onboarding';
import { uuidv4 } from '@/lib/uuid';
import type { useGroceries } from '@/store/groceries';
import { useLocale } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

import { Actor, type Spot } from './actor';
import { PlacePicker } from './place-picker';
import { JarShelf, ListCard, Receipt, Shelves, type Partner } from './sets';
import { BasketBack, BasketFront, type Build, type TagText } from './stage-basket';
import { at, INTRO_MS, LEG_MS, ORDER, useLayer, type Leg, type Timeline } from './timeline';

/**
 * The first time somebody opens Korb.
 *
 * ---------------------------------------------------------------------------
 * One stage
 * ---------------------------------------------------------------------------
 *
 * It was eight screens, each with its own background, mounted one after the
 * other: green, country, greeting, green, empty Home, a tour, a prompt, a form.
 * Every change was a cut, and that is what was reported as lag and flashing.
 *
 * This is one screen that never unmounts. The logo on the splash turns out to be
 * printed on a basket, and the basket stays for all of it while the scenery
 * slides past: you say where you are, put your own first things in, and those
 * same things go onto a shared list, across a receipt and into the pantry. At
 * the end the basket travels to where Home keeps it, and Home is already there.
 *
 * So the last thing the introduction does is hand you what you made in it.
 *
 * ---------------------------------------------------------------------------
 * How it stays in step
 * ---------------------------------------------------------------------------
 *
 * React decides WHAT is where; one clock on the UI thread (see timeline.ts)
 * decides when. Changing scene is a single state change, and everything that
 * moves because of it starts in the same commit.
 */

/** Where the basket ends up: the one Home has already drawn. */
export interface Landing {
  /** Home's basket, handle and all, in the window. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The size its groceries are drawn at. */
  size: number;
  /** The list it is, or null for the empty basket of a Home with no lists. */
  list: { id: string; items: BasketItem[] } | null;
}

export interface StageProps {
  /** `fill` when the country was settled on an earlier, interrupted run. */
  start: 'place' | 'fill';
  /** Watched again from Settings: nothing is kept that was not there before. */
  replay: boolean;
  signedIn: boolean;
  /** The launch cover has gone, so what happens now is seen. */
  uncovered: boolean;
  groceries: () => ReturnType<typeof useGroceries> | null;
  /** Time to have the app standing by underneath. */
  onStandBy: () => void;
  /** `packed` when a list was made here, so Home has at least one to show. */
  findLanding: (packed: boolean) => Promise<Landing | null>;
  /** Home may be looked at: the stage is coming down around the basket. */
  onReveal: () => void;
  onDone: () => void;
}

/** The size the groceries stand at in the stage's own basket. See PILE_ROOM. */
const PILE_GLYPH = 46;
/** Between one thing setting off and the next. */
const HANDFUL = 55;
/** Taps on the way to a scene are held until it has all but arrived. */
const HOLD_MS = 380;
/** Somebody who is not in a hurry gets shown that the shelf can be touched. */
const NUDGE_MS = 1500;
const NUDGE_AGAIN_MS = 2800;
/** Words only drift. It is the scenery that crosses the screen. */
const WORDS_DRIFT = 48;
const LETTERS_ON = 1.25;

type Words = { title: string; body: string };

export function FirstRunStage(props: StageProps) {
  const { start, replay, signedIn, uncovered, groceries, onStandBy, findLanding, onReveal, onDone } = props;
  const { colors, scheme } = useTheme();
  const { t, region, language, currency, setLocale, previewLocale } = useLocale();
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();

  const layout = useMemo(
    () => layoutFor({ w, h, top: insets.top, bottom: insets.bottom }),
    [w, h, insets.top, insets.bottom],
  );

  const [scene, setScene] = useState<SceneKey>('intro');
  /** The scene everything has arrived at, or null while it is on its way. */
  const [settled, setSettled] = useState<SceneKey | null>(null);
  /** Which scene the form was opened from, so "back" goes there. */
  const [cameFrom, setCameFrom] = useState<'place' | 'account'>('account');
  /** The shelf has been seen. Until then there is nothing to put in a basket. */
  const [walked, setWalked] = useState(start === 'fill');
  const [picks, setPicks] = useState<string[]>([]);
  const [ticked, setTicked] = useState<string[]>([]);
  const [partner, setPartner] = useState<Partner | null>(null);
  const [counted, setCounted] = useState(false);
  const [refilled, setRefilled] = useState(false);
  const [landing, setLanding] = useState<Landing | null>(null);
  const [waiting, setWaiting] = useState(false);

  const goods = useMemo(() => shelfFor(region), [region]);
  const mine = useMemo(() => picks.filter((s) => goods.some((g) => g.slug === s)), [picks, goods]);
  const cast = useMemo(() => castOf(mine, goods, castMax(layout)), [mine, goods, layout]);
  /** Three for the jars, the last of which is the one that runs out. */
  const jarred = useMemo(() => cast.slice(0, JARS.length), [cast]);

  const card = useMemo(() => listCard(layout, cast), [layout, cast]);
  const paper = useMemo(() => receiptPaper(layout, cast), [layout, cast]);
  const jars = useMemo(() => jarShelf(layout), [layout]);
  const total = useMemo(
    () => cast.reduce((sum, g) => sum + samplePrice(g.slug, currency), 0),
    [cast, currency],
  );

  /* ----------------------------------------------------------- the clock */

  const leg = useSharedValue<Leg>({ from: at('intro'), to: at('intro'), dir: 0 });
  const p = useSharedValue(0);
  const timeline = useMemo<Timeline>(() => ({ leg, p }), [leg, p]);
  /** The last leg, onto Home, which has no place in the layout to go to. */
  const land = useSharedValue(0);
  const target = useSharedValue<Pose>(layout.poses.home);
  const build = useSharedValue<Build>({ handle: 1, body: 1 });
  const gone = useSharedValue(0);

  const bump = useSharedValue(0);
  const squash = useSharedValue(0);
  const hint = useSharedValue(0);
  const scan = useSharedValue(0);
  const drain = useSharedValue(0);

  const poses = useMemo(() => ORDER.map((key) => layout.poses[key]), [layout]);
  const INTRO = at('intro');

  const pose = useDerivedValue<Pose>(() => {
    const a = poses[leg.value.from];
    const b = poses[leg.value.to];
    const k = p.value;
    // A basket is picked up to be moved, not slid. Only when it goes anywhere.
    const far = leg.value.from === INTRO ? 0 : Math.hypot(b.x - a.x, b.y - a.y) + Math.abs(b.s - a.s) * 60;
    const lift = Math.sin(k * Math.PI) * Math.min(26, far * 0.4);
    const x = a.x + (b.x - a.x) * k;
    const y = a.y + (b.y - a.y) * k - lift;
    // Scale by ratio, so pulling back from very close does not rush the end.
    const s = a.s * Math.pow(b.s / a.s, k);
    const m = land.value;
    if (m === 0) return { x, y, s };
    const c = target.value;
    return {
      x: x + (c.x - x) * m,
      y: y + (c.y - y) * m - Math.sin(m * Math.PI) * 18,
      s: s + (c.s - s) * m,
    };
  });

  /** 0 while there is only a logo on green, 1 once there is a basket. */
  const shows = useDerivedValue(() =>
    leg.value.to === INTRO ? 0 : leg.value.from === INTRO ? p.value : 1,
  );

  // Everything changes scene here, in one commit: the actors' own effects have
  // run by now, and this starts the clock they and the scenery are read by.
  const shown = useRef<SceneKey>('intro');
  useLayoutEffect(() => {
    const from = shown.current;
    if (from === scene) return;
    shown.current = scene;
    const opening = from === 'intro';
    leg.value = {
      from: at(from),
      to: at(scene),
      dir: opening ? 0 : at(scene) > at(from) ? 1 : -1,
    };
    p.value = 0;
    p.value = withTiming(
      1,
      { duration: opening ? INTRO_MS : LEG_MS, easing: EASE.move },
      (done) => {
        if (done) runOnJS(setSettled)(scene);
      },
    );
  }, [scene, leg, p]);

  // The landing of something in the basket. It gives, a little.
  useAnimatedReaction(
    () => bump.value,
    (now, before) => {
      if (before === null || now === before) return;
      squash.value = withSequence(
        withTiming(1, { duration: DURATION.swap }),
        withSpring(0, SPRING.drop),
      );
    },
  );

  useEffect(
    () => () => {
      for (const v of [p, land, gone, squash, hint, scan, drain]) cancelAnimation(v);
    },
    [p, land, gone, squash, hint, scan, drain],
  );

  /* ------------------------------------------------------- walking about */

  const heldUntil = useRef(0);
  const leaving = useRef(false);

  const goTo = (next: SceneKey) => {
    if (leaving.current || Date.now() < heldUntil.current) return;
    heldUntil.current = Date.now() + HOLD_MS;
    // Set the props for the scene about to come on, never the one going off.
    if (next === 'share') {
      setTicked([]);
      setPartner(null);
    }
    if (next === 'receipt') {
      scan.value = 0;
      setCounted(false);
    }
    if (next === 'pantry') {
      drain.value = 0;
      setRefilled(false);
    }
    if (next !== 'place' && next !== 'sign') setWalked(true);
    hint.value = 0;
    setSettled(null);
    setScene(next);
  };

  // Off the green. Two frames after the cover has gone, so the first thing that
  // moves is on a screen that has been painted.
  useEffect(() => {
    if (!uncovered) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setScene((s) => (s === 'intro' ? start : s)));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [uncovered, start]);

  const opened = scene !== 'intro';
  const introduced = useIntroduced(settled);
  const asked = useLastAsked(scene);

  /* ------------------------------------------------- what happens on each */

  useEffect(() => {
    if (settled !== 'fill' || mine.length > 0 || reduced) return;
    const wave = () => {
      hint.value = withSequence(
        withTiming(1, { duration: DURATION.settle, easing: EASE.enter }),
        withSpring(0, SPRING.drop),
      );
    };
    const first = setTimeout(wave, NUDGE_MS);
    const again = setInterval(wave, NUDGE_AGAIN_MS);
    return () => {
      clearTimeout(first);
      clearInterval(again);
      hint.value = 0;
    };
  }, [settled, mine.length, reduced, hint]);

  useEffect(() => {
    if (settled !== 'share') return;
    onStandBy();
    const tick = (row: number) => {
      const good = cast[row];
      if (good) setTicked((now) => (now.includes(good.slug) ? now : [...now, good.slug]));
    };
    const cue: [number, () => void][] = [
      [350, () => setPartner({ row: 1, pressing: false })],
      [1000, () => setPartner({ row: 1, pressing: true })],
      [1130, () => tick(1)],
      [1320, () => setPartner({ row: 1, pressing: false })],
      [1800, () => setPartner({ row: 2, pressing: false })],
      [2300, () => setPartner({ row: 2, pressing: true })],
      [2430, () => tick(2)],
      [2620, () => setPartner({ row: 2, pressing: false })],
    ];
    const timers = cue.map(([ms, act]) => setTimeout(act, ms));
    return () => timers.forEach(clearTimeout);
  }, [settled, cast, onStandBy]);

  useEffect(() => {
    if (settled !== 'receipt') return;
    scan.value = withDelay(
      DURATION.settle,
      withTiming(1, { duration: DURATION.sweep, easing: EASE.move }, (done) => {
        if (done) runOnJS(setCounted)(true);
      }),
    );
  }, [settled, scan]);

  useEffect(() => {
    if (settled !== 'pantry') return;
    drain.value = withDelay(
      DURATION.settle,
      withTiming(1, { duration: DURATION.sweep, easing: EASE.move }, (done) => {
        if (done) runOnJS(setRefilled)(true);
      }),
    );
  }, [settled, drain]);

  const { title, body } = wordsFor(scene, t, regionByCode(region)?.endonym ?? region);
  useEffect(() => {
    if (settled && title) AccessibilityInfo.announceForAccessibility(`${title}. ${body}`);
    // Once per scene, not each time a word on it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  /* ------------------------------------------------------ what is kept */

  /** The list these groceries became, so walking back and forth makes one. */
  const kept = useRef<{ id: string; key: string } | null>(null);
  const keep = useCallback(() => {
    if (!replay) void markOnboardingSeen();
    const store = groceries();
    if (!store) return;
    const key = mine.join();
    if (kept.current) {
      if (kept.current.key === key) return;
      store.deleteList(kept.current.id);
      kept.current = null;
    } else if (store.lists.length > 0) {
      return;
    }
    // What stood in for somebody who picked nothing is scenery. It is never
    // written down, and neither is a single price.
    if (mine.length === 0) return;
    const id = store.addList(t('firstRun.listName'), idForKorbGreen(uuidv4));
    for (const good of goods.filter((g) => mine.includes(g.slug))) {
      store.addParsedItem(id, {
        name: t(`firstRun.goods.${good.slug}`),
        category: good.category,
        quantity: null,
        unit: null,
      });
    }
    kept.current = { id, key };
  }, [groceries, goods, mine, replay, t]);

  // On arriving at the question about an account, not on answering it: somebody
  // who puts the phone away here has a list, and does not get the tour again.
  useEffect(() => {
    if (settled !== 'account') return;
    onStandBy();
    keep();
  }, [settled, keep, onStandBy]);

  const leave = async () => {
    if (leaving.current) return;
    leaving.current = true;
    Keyboard.dismiss();
    onStandBy();
    if (scene !== 'sign') keep();
    else if (!replay) void markOnboardingSeen();
    setSettled(null);
    setScene('home');
    const slow = setTimeout(() => setWaiting(true), DURATION.breathe);
    if (replay) {
      // Back to the language Home is really in, once the words here have gone and
      // before its basket is measured: a line that wraps in one language and not
      // in the other would move it.
      await new Promise((done) => setTimeout(done, DURATION.enter));
      previewLocale(null);
    }
    const found = await findLanding(kept.current !== null);
    clearTimeout(slow);
    setWaiting(false);

    target.value = found
      ? {
          x: found.x + found.width / 2,
          y: found.y + pileHeight(found.size) + (RIM_TO_MARK * found.width) / BASKET_W,
          s: found.width / BASKET_W,
        }
      : { x: w / 2, y: h * 0.42, s: 1 };
    if (found) {
      const { s } = target.value;
      const above = pileHeight(found.size);
      build.value = {
        handle: above / s / PILE_ROOM,
        body: (found.height - above - RIM_H / 2) / s / BASKET_BODY,
      };
    }
    setLanding(found ?? { x: 0, y: 0, width: BASKET_W, height: 0, size: PILE_GLYPH, list: null });
    onReveal();
    haptics.success();
    land.value = withTiming(1, { duration: LEG_MS, easing: EASE.move }, (there) => {
      if (!there) return;
      gone.value = withTiming(1, { duration: DURATION.enter }, (out) => {
        if (out) runOnJS(onDone)();
      });
    });
  };

  const flow = useSignIn(() => void leave());

  /* ------------------------------------------------------------ the buttons */

  const settlePlace = () => {
    // Watching it again changes nothing, the language you are reading included.
    if (!replay) setLocale(region, language);
  };

  const walk = SCENES.indexOf(scene as (typeof SCENES)[number]);
  const skipsAccount = signedIn;

  const forward = () => {
    haptics.tick();
    if (scene === 'place') settlePlace();
    if (scene === 'account' || (scene === 'pantry' && skipsAccount)) void leave();
    else if (walk >= 0) goTo(SCENES[walk + 1]);
  };

  const skip = () => {
    haptics.tick();
    if (replay || skipsAccount) void leave();
    else goTo('account');
  };

  const openForm = (from: 'place' | 'account') => {
    haptics.tick();
    if (from === 'place') settlePlace();
    setCameFrom(from);
    goTo('sign');
  };

  /** Returns false when there is nowhere further back than this. */
  const back = (): boolean => {
    if (scene === 'home' || scene === 'intro') return true;
    if (scene === 'sign') {
      if (flow.phase === 'name') return true;
      if (flow.phase === 'code') flow.backToEmail();
      else {
        Keyboard.dismiss();
        goTo(cameFrom);
      }
      return true;
    }
    if (walk > 0) {
      goTo(SCENES[walk - 1]);
      return true;
    }
    if (!replay) return false;
    void leave();
    return true;
  };
  const backNow = useRef(back);
  useEffect(() => {
    backNow.current = back;
  });
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => backNow.current());
    return () => sub.remove();
  }, []);

  /* --------------------------------------------------------- the scenery */

  const pickRegion = (next: Region) => {
    haptics.tick();
    // A language somebody tapped is theirs; one that only came with the last
    // country goes with it.
    const followed = regionByCode(region)?.suggestedLanguage === language;
    previewLocale({ region: next.code, language: followed ? next.suggestedLanguage : language });
  };
  const pickLanguage = (code: string) => {
    haptics.tick();
    previewLocale({ region, language: code });
  };

  const toggle = (slug: string) => {
    if (scene !== 'fill') return;
    haptics.tick();
    setPicks((now) => (now.includes(slug) ? now.filter((s) => s !== slug) : [...now, slug]));
  };

  const tickRow = (slug: string) => {
    haptics.tick();
    setTicked((now) => (now.includes(slug) ? now.filter((s) => s !== slug) : [...now, slug]));
  };

  /* ---------------------------------------------------- who stands where */

  const spots = spotsFor({
    scene,
    goods,
    cast,
    jarred,
    mine,
    ticked,
    refilled,
    landing,
    walked,
    width: w,
    shelf: (i, slug) => shelfPlace(layout, i, slug),
    list: card.placeOf,
    receipt: paper.placeOf,
    jar: jars.placeOf,
    nameOf: (slug) => t(`firstRun.goods.${slug}`),
  });

  const tint = BASKETS[scheme][0];
  const home = landing?.list ? basketTint(landing.list.id, scheme) : tint;
  const splash = SPLASH[scheme];

  const tag: TagText | null = !introduced
    ? null
    : scene === 'place'
      ? { flag: flagFor(region), cents: samplePrice('milk', currency) }
      : scene === 'fill'
        ? mine.length > 0
          ? { text: `${mine.length}` }
          : null
        : scene === 'share'
          ? { text: `${ticked.length}/${cast.length}` }
          : scene === 'receipt'
            ? { cents: counted ? total : 0 }
            : (scene === 'sign' || scene === 'home') && flow.phase === 'name'
              ? { text: flow.name.trim() || t('firstRun.nameTag'), faint: !flow.name.trim() }
              : null;

  /** The scenes near this one stand ready, so sliding one on builds nothing. */
  const near = (key: SceneKey) =>
    key === scene || (introduced && scene !== 'home' && Math.abs(at(key) - at(scene)) <= 1);

  /* ------------------------------------------------------------- drawing */

  const arrive = useDerivedValue(() => (leg.value.from === INTRO ? p.value : 1));
  const circle = useAnimatedStyle(() => ({
    transform: [
      { translateX: pose.value.x - SPOT / 2 },
      { translateY: pose.value.y - SPOT / 2 },
      { scale: interpolate(shows.value, [0, 0.85], [1, 0], 'clamp') },
    ],
  }));
  const ground = useAnimatedStyle(() => ({ opacity: interpolate(land.value, [0.3, 0.95], [1, 0], 'clamp') }));
  const everything = useAnimatedStyle(() => ({ opacity: 1 - gone.value }));

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, everything]}
      accessibilityViewIsModal
      onAccessibilityEscape={back}
    >
      <Animated.View style={[StyleSheet.absoluteFill, ground]}>
        <MeshBackground />
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none">
        <Animated.View style={[styles.circle, { backgroundColor: splash }, circle]} />
      </View>

      <Layer timeline={timeline} scene="place" now={scene} width={w} still>
        {near('place') && (
          <PlacePicker
            layout={layout}
            region={region}
            language={language}
            arrive={arrive}
            onRegion={pickRegion}
            onLanguage={pickLanguage}
          />
        )}
      </Layer>
      <Layer timeline={timeline} scene="fill" now={scene} width={w}>
        {near('fill') && <Shelves layout={layout} goods={goods} picks={mine} onToggle={toggle} />}
      </Layer>
      <Layer timeline={timeline} scene="share" now={scene} width={w}>
        {near('share') && (
          <ListCard card={card} ticked={ticked} partner={partner} onTick={tickRow} active={scene === 'share'} />
        )}
      </Layer>
      <Layer timeline={timeline} scene="receipt" now={scene} width={w}>
        {near('receipt') && <Receipt paper={paper} cast={cast} scan={scan} />}
      </Layer>
      <Layer timeline={timeline} scene="pantry" now={scene} width={w}>
        {near('pantry') && <JarShelf jars={jars} goods={jarred} drain={drain} />}
      </Layer>

      <BasketBack pose={pose} shows={shows} tint={tint} home={home} homeward={land} build={build} />
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {goods.map((good, i) => (
          <Actor
            key={good.slug}
            good={good}
            name={t(`firstRun.goods.${good.slug}`)}
            spot={spots[good.slug].spot}
            delay={spots[good.slug].delay}
            pose={pose}
            bump={bump}
            hint={i === 0 ? hint : undefined}
          />
        ))}
      </View>
      <BasketFront
        pose={pose}
        shows={shows}
        squash={squash}
        splash={splash}
        tint={tint}
        home={home}
        homeward={land}
        build={build}
        named={opened}
        tag={tag}
      />

      {SCENES.map((key) => (
        <Headline
          key={key}
          timeline={timeline}
          scene={key}
          current={key === scene}
          box={layout.head}
          words={wordsFor(key, t, regionByCode(region)?.endonym ?? region)}
          tight={layout.tight}
        />
      ))}

      <TopBar
        box={layout.bar}
        step={walk}
        steps={skipsAccount ? SCENES.length - 1 : SCENES.length}
        canGoBack={(walk > 0 || scene === 'sign' || (replay && walk === 0)) && flow.phase !== 'name'}
        canSkip={walk > 0 && scene !== 'account'}
        visible={introduced && scene !== 'home'}
        onBack={() => void back()}
        onSkip={skip}
      />

      <Controls
        layout={layout}
        scene={scene}
        ready={introduced}
        quiet={asked === 'account' || (asked === 'fill' && mine.length === 0)}
        label={asked === 'account' ? t('firstRun.accountLater') : t('common.continue')}
        link={!replay && !signedIn ? t('firstRun.haveAccount') : null}
        yes={t('firstRun.accountYes')}
        onForward={forward}
        onLink={() => openForm('place')}
        onYes={() => openForm('account')}
      />

      <FormLayer timeline={timeline} active={scene === 'sign'} box={layout.form}>
        <SignInForm flow={flow} focus={settled === 'sign'} centred />
      </FormLayer>

      {waiting && (
        <View style={[styles.placed, styles.middle, place(layout.button)]}>
          <ActivityIndicator color={colors.accent} />
        </View>
      )}
    </Animated.View>
  );
}

/** Matches app.json's expo-splash-screen colours, same as components/boot-gate. */
const SPLASH = { light: '#2E7442', dark: '#0E120C' } as const;
/** Wide enough to cover a tablet from corner to corner. */
const SPOT = 1600;

const place = (box: Box) => ({ left: box.x, top: box.y, width: box.w, height: box.h });

/** True from the first arrival on: the opening is over and the rest may show. */
function useIntroduced(settled: SceneKey | null): boolean {
  const [yes, setYes] = useState(false);
  if (settled !== null && !yes) setYes(true);
  return yes;
}

/** The scene the buttons belong to. They leave with their own words on them. */
function useLastAsked(scene: SceneKey): SceneKey {
  const [last, setLast] = useState(scene);
  const asks = (SCENES as readonly string[]).includes(scene);
  if (asks && last !== scene) setLast(scene);
  return asks ? scene : last;
}

function wordsFor(
  scene: SceneKey,
  t: ReturnType<typeof useLocale>['t'],
  country: string,
): Words {
  switch (scene) {
    case 'place':
      return { title: t('setup.regionTitle'), body: country };
    case 'fill':
      return { title: t('firstRun.fillTitle'), body: t('firstRun.fillBody') };
    case 'share':
      return { title: t('firstRun.shareTitle'), body: t('firstRun.shareBody') };
    case 'receipt':
      return { title: t('firstRun.receiptTitle'), body: t('firstRun.receiptBody') };
    case 'pantry':
      return { title: t('firstRun.pantryTitle'), body: t('firstRun.pantryBody') };
    case 'account':
      return { title: t('firstRun.accountTitle'), body: t('firstRun.accountBody') };
    default:
      return { title: '', body: '' };
  }
}

/* ------------------------------------------------------ who stands where */

/** Resting in a basket this wide, measured from the logo on its front. */
function inPile(items: BasketItem[], width: number, size: number): Map<string, Spot> {
  const s = width / BASKET_W;
  const out = new Map<string, Spot>();
  pileUp(items, width, size).forEach((rest, i) => {
    out.set(rest.item.key, {
      inBasket: true,
      x: (rest.x + (size * 1.45) / 2 - width / 2) / s,
      y: -RIM_TO_MARK - (rest.y + size * 0.65) / s,
      size: (size * 1.4) / s,
      turn: rest.turn,
      off: false,
      z: i + 1,
    });
  });
  return out;
}

function spotsFor(o: {
  scene: SceneKey;
  goods: readonly Good[];
  cast: readonly Good[];
  jarred: readonly Good[];
  mine: readonly string[];
  ticked: readonly string[];
  refilled: boolean;
  landing: Landing | null;
  walked: boolean;
  width: number;
  shelf: (i: number, slug: string) => Place;
  list: (i: number) => Place;
  receipt: (i: number) => Place;
  jar: (i: number) => Place;
  nameOf: (slug: string) => string;
}): Record<string, { spot: Spot; delay: number }> {
  const { scene, goods, cast, jarred, mine, ticked } = o;
  const slugs = cast.map((g) => g.slug);
  const low = jarred[JARS.length - 1]?.slug;

  /** Out on the scenery, by the scene. */
  const out = new Map<string, Place>();
  if (scene === 'share') {
    cast.forEach((g, i) => !ticked.includes(g.slug) && out.set(g.slug, o.list(i)));
  } else if (scene === 'receipt') {
    cast.forEach((g, i) => out.set(g.slug, o.receipt(i)));
  } else if (scene === 'pantry') {
    jarred.forEach((g, i) => !(o.refilled && g.slug === low) && out.set(g.slug, o.jar(i)));
  }

  const before = scene === 'intro' || scene === 'place' || !o.walked;
  // What you picked is always somewhere. What stood in for more of it is in the
  // basket only while a scene needs it there, so the one you are asked to keep
  // holds what you put in it and nothing else.
  const lent = slugs.filter(
    (s) =>
      !mine.includes(s) &&
      ((scene === 'share' && ticked.includes(s)) || (o.refilled && s === low)),
  );
  const over = scene === 'account' || scene === 'sign' || scene === 'home';
  const basket = before
    ? []
    : [...mine, ...(over || scene === 'fill' ? [] : lent)].filter((s) => !out.has(s));
  // Newest in front, where it can be seen to have arrived.
  const pile = inPile(
    basket.reverse().map((slug) => ({ key: slug, name: slug, category: 'other' as const })),
    BASKET_W,
    PILE_GLYPH,
  );

  /** On Home they stand exactly as Home's own basket has them. */
  const landed = new Map<string, Spot>();
  if (o.landing?.list) {
    const { items } = o.landing.list;
    const at = inPile(items, o.landing.width, o.landing.size);
    for (const good of goods) {
      const item = items.find((it) => it.name === o.nameOf(good.slug));
      const spot = item && at.get(item.key);
      if (spot) landed.set(good.slug, spot);
    }
  }

  const result: Record<string, { spot: Spot; delay: number }> = {};
  goods.forEach((good, i) => {
    const { slug } = good;
    const order = Math.max(0, slugs.indexOf(slug));
    const spot = ((): Spot => {
      if (o.landing && basket.includes(slug)) {
        // Not on the list Home shows, because there was one there already: it
        // sinks into the basket and is gone.
        return landed.get(slug) ?? { ...SUNK, x: pile.get(slug)?.x ?? 0 };
      }
      const stand = out.get(slug);
      if (stand) return { ...stand, inBasket: false, turn: 0, off: false, z: 30 + i };
      const held = pile.get(slug);
      if (held) return held;
      if (basket.includes(slug) || (over && lent.includes(slug))) return SUNK;
      const shelf = o.shelf(i, slug);
      const on = { ...shelf, inBasket: false, turn: 0, z: 20 + i };
      if (scene === 'fill') return { ...on, off: false };
      return { ...on, x: shelf.x + (before ? o.width : -o.width), off: true };
    })();
    result[slug] = { spot, delay: scene === 'fill' ? 0 : order * HANDFUL };
  });
  return result;
}

/** Under the others, or not kept: in the basket and out of sight. */
const SUNK: Spot = { inBasket: true, x: 0, y: 0, size: 1, turn: 0, off: false, z: 0 };

/* ------------------------------------------------------------- the pieces */

/** A set, sliding on from the side you are walking towards. */
function Layer({
  timeline,
  scene,
  now,
  width,
  still = false,
  children,
}: {
  timeline: Timeline;
  scene: SceneKey;
  now: SceneKey;
  width: number;
  /** Fades on the way out as well. The flags cross the basket's path. */
  still?: boolean;
  children: React.ReactNode;
}) {
  const style = useLayer(timeline, at(scene), width, still);
  const on = scene === now;
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, style]}
      pointerEvents={on ? 'box-none' : 'none'}
      accessibilityElementsHidden={!on}
      importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

function Headline({
  timeline,
  scene,
  current,
  box,
  words,
  tight,
}: {
  timeline: Timeline;
  scene: SceneKey;
  current: boolean;
  box: Box;
  words: Words;
  tight: boolean;
}) {
  const { colors } = useTheme();
  const style = useLayer(timeline, at(scene), WORDS_DRIFT);
  return (
    <Animated.View
      style={[styles.placed, styles.head, place(box), style]}
      pointerEvents="none"
      accessibilityElementsHidden={!current}
      importantForAccessibility={current ? 'auto' : 'no-hide-descendants'}
    >
      <Text
        style={[tight ? type.h1 : type.display, styles.centred, { color: colors.ink }]}
        accessibilityRole="header"
        numberOfLines={tight ? 1 : 2}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        // Already as large as anything on the phone. The line under it grows.
        maxFontSizeMultiplier={1}
      >
        {words.title}
      </Text>
      <Text
        style={[type.bodyRegular, styles.centred, { color: colors.muted }]}
        numberOfLines={2}
        maxFontSizeMultiplier={LETTERS_ON}
      >
        {words.body}
      </Text>
    </Animated.View>
  );
}

function TopBar({
  box,
  step,
  steps,
  canGoBack,
  canSkip,
  visible,
  onBack,
  onSkip,
}: {
  box: Box;
  step: number;
  steps: number;
  canGoBack: boolean;
  canSkip: boolean;
  visible: boolean;
  onBack: () => void;
  onSkip: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const on = useFade(visible);
  const backOn = useFade(canGoBack);
  const skipOn = useFade(canSkip);
  const walking = useFade(step >= 0);
  return (
    <Animated.View style={[styles.placed, styles.bar, place(box), on]} pointerEvents={visible ? 'box-none' : 'none'}>
      <Animated.View style={[styles.side, backOn]} pointerEvents={canGoBack ? 'auto' : 'none'}>
        <Pressable
          onPress={onBack}
          disabled={!canGoBack}
          hitSlop={14}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          accessibilityElementsHidden={!canGoBack}
          importantForAccessibility={canGoBack ? 'auto' : 'no-hide-descendants'}
        >
          <Ionicons name="chevron-back" size={26} color={colors.ink} />
        </Pressable>
      </Animated.View>
      <Animated.View
        style={[styles.steps, walking]}
        accessible={step >= 0}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 1, max: steps, now: step + 1 }}
      >
        {Array.from({ length: steps }, (_, i) => (
          <Step key={i} on={i === step} been={i < step} />
        ))}
      </Animated.View>
      <Animated.View style={[styles.side, styles.end, skipOn]} pointerEvents={canSkip ? 'auto' : 'none'}>
        <Pressable
          onPress={onSkip}
          disabled={!canSkip}
          hitSlop={14}
          accessibilityRole="button"
          accessibilityElementsHidden={!canSkip}
          importantForAccessibility={canSkip ? 'auto' : 'no-hide-descendants'}
        >
          <Text
            // "Überspringen" has to fit between the last dot and the edge.
            style={[type.body, box.w < 340 && styles.skipSlim, { color: colors.muted }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            maxFontSizeMultiplier={LETTERS_ON}
          >
            {t('firstRun.skip')}
          </Text>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

function Step({ on, been }: { on: boolean; been: boolean }) {
  const { colors } = useTheme();
  const v = useEased(on ? 1 : 0);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: 0.36 + v.value * 0.64 }] }));
  return (
    <View style={styles.step}>
      <Animated.View
        style={[styles.stepFill, { backgroundColor: on || been ? colors.accent : colors.line }, style]}
      />
    </View>
  );
}

/**
 * The buttons keep their places for the whole walk.
 *
 * The big one says "Continue" five times from the same spot, which is what makes
 * walking through it one movement of the thumb. On the last scene it says "Maybe
 * later" there, in outline and the same size as "yes": the one you were already
 * pressing is the one that does not sign you up for anything.
 */
function Controls({
  layout,
  scene,
  ready,
  quiet,
  label,
  link,
  yes,
  onForward,
  onLink,
  onYes,
}: {
  layout: ReturnType<typeof layoutFor>;
  scene: SceneKey;
  ready: boolean;
  quiet: boolean;
  label: string;
  link: string | null;
  yes: string;
  onForward: () => void;
  onLink: () => void;
  onYes: () => void;
}) {
  const { colors } = useTheme();
  const walking = ready && scene !== 'sign' && scene !== 'home' && scene !== 'intro';
  const on = useFade(walking);
  const asked = ready && scene === 'account';
  const yesOn = useFade(asked);
  const first = ready && scene === 'place' && link !== null;
  const linkOn = useFade(first);
  const fill = useFade(!quiet);

  return (
    <>
      <Animated.View
        style={[styles.placed, styles.middle, place(layout.link), linkOn]}
        pointerEvents={first ? 'auto' : 'none'}
        accessibilityElementsHidden={!first}
        importantForAccessibility={first ? 'auto' : 'no-hide-descendants'}
      >
        <Pressable onPress={onLink} disabled={!first} hitSlop={10} accessibilityRole="button">
          <Text style={[type.body, { color: colors.accent }]} numberOfLines={1} maxFontSizeMultiplier={LETTERS_ON}>
            {link ?? ' '}
          </Text>
        </Pressable>
      </Animated.View>

      <Animated.View
        style={[styles.placed, place(layout.second), yesOn]}
        pointerEvents={asked ? 'auto' : 'none'}
        accessibilityElementsHidden={!asked}
        importantForAccessibility={asked ? 'auto' : 'no-hide-descendants'}
      >
        <PressScale
          onPress={onYes}
          disabled={!asked}
          accessibilityRole="button"
          style={[styles.button, { backgroundColor: colors.accent, borderColor: colors.accent }]}
        >
          <Text style={[type.body, { color: colors.accentInk }]} maxFontSizeMultiplier={LETTERS_ON}>
            {yes}
          </Text>
        </PressScale>
      </Animated.View>

      <Animated.View
        style={[styles.placed, place(layout.button), on]}
        pointerEvents={walking ? 'auto' : 'none'}
        accessibilityElementsHidden={!walking}
        importantForAccessibility={walking ? 'auto' : 'no-hide-descendants'}
      >
        <PressScale
          onPress={onForward}
          disabled={!walking}
          accessibilityRole="button"
          style={[styles.button, { backgroundColor: colors.surface, borderColor: colors.accent }]}
        >
          <Animated.View style={[StyleSheet.absoluteFill, styles.filled, { backgroundColor: colors.accent }, fill]} />
          <Text
            style={[type.body, { color: quiet ? colors.accent : colors.accentInk }]}
            maxFontSizeMultiplier={LETTERS_ON}
          >
            {label}
          </Text>
        </PressScale>
      </Animated.View>
    </>
  );
}

function FormLayer({
  timeline,
  active,
  box,
  children,
}: {
  timeline: Timeline;
  active: boolean;
  box: Box;
  children: React.ReactNode;
}) {
  const style = useLayer(timeline, at('sign'), WORDS_DRIFT);
  return (
    <Animated.View
      style={[styles.placed, styles.formBox, { top: box.y }, style]}
      pointerEvents={active ? 'box-none' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.grow}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: box.x, paddingBottom: spacing.lg }}
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}

function useEased(to: number): SharedValue<number> {
  const v = useSharedValue(to);
  useEffect(() => {
    v.value = withTiming(to, { duration: DURATION.enter });
    return () => cancelAnimation(v);
  }, [v, to]);
  return v;
}

function useFade(on: boolean) {
  const v = useEased(on ? 1 : 0);
  return useAnimatedStyle(() => ({ opacity: v.value }));
}

const styles = StyleSheet.create({
  placed: { position: 'absolute' },
  grow: { flex: 1 },
  clip: { overflow: 'hidden' },
  middle: { alignItems: 'center', justifyContent: 'center' },
  centred: { textAlign: 'center' },
  circle: { position: 'absolute', left: 0, top: 0, width: SPOT, height: SPOT, borderRadius: SPOT / 2 },
  head: { alignItems: 'center', justifyContent: 'flex-start', gap: 2, paddingHorizontal: spacing.xs },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  side: { flex: 1, alignItems: 'flex-start' },
  end: { alignItems: 'flex-end' },
  steps: { flexDirection: 'row' },
  step: { width: 15, alignItems: 'center' },
  stepFill: { width: 15, height: 6, borderRadius: 3 },
  skipSlim: { fontSize: 14 },
  button: {
    height: '100%',
    borderRadius: radii.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  filled: { margin: -2 },
  formBox: { left: 0, right: 0, bottom: 0 },
});
