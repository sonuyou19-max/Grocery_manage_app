import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { AnimatedMoney } from '@/components/animated-money';
import { Handle, RIM_H, Slots } from '@/components/basket';
import { KorbWordmark } from '@/components/korb-wordmark';
import {
  ABOVE_MARK,
  BASKET_BODY,
  BASKET_W,
  BELOW_MARK,
  MARK_PRINTED,
  MARK_SPLASH,
  PILE_ROOM,
  RIM_TO_MARK,
  type Pose,
} from '@/lib/first-run';
import type { BasketTint } from '@/lib/list-tint';
import { DURATION, SPRING } from '@/lib/motion';
import { DISPLAY_FONT, useTheme } from '@/theme';

/**
 * The basket the whole first run happens around.
 *
 * In two halves with the groceries between them: the handle behind, the front
 * with its rim, the logo and the tag before. That is what lets something thrown
 * from a shelf drop IN, behind the plastic, instead of landing on a picture.
 *
 * It starts so close that only the logo is in view, in the splash screen's green
 * and at the splash screen's size. The logo you have been looking at since the
 * app was tapped turns out to be printed on a basket.
 */
const INSET = 6;
const TALL = ABOVE_MARK + BELOW_MARK;

/** Puts the middle of the logo at `pose`, whatever the scale. */
export function useBasketStyle(pose: SharedValue<Pose>) {
  return useAnimatedStyle(() => {
    const { x, y, s } = pose.value;
    return {
      transform: [
        { translateX: x - BASKET_W / 2 },
        { translateY: y - TALL / 2 - (ABOVE_MARK - TALL / 2) * s },
        { scale: s },
      ],
    };
  });
}

/** How the basket on Home differs from this one, in this one's units. */
export interface Build {
  /** Its handle against ours, and its front against ours. */
  handle: number;
  body: number;
}

export function BasketBack({
  pose,
  shows,
  tint,
  home,
  homeward,
  build,
}: {
  pose: SharedValue<Pose>;
  /** 0 while only the logo shows, 1 once it is a basket. */
  shows: SharedValue<number>;
  tint: BasketTint;
  /** The colour of the list it turns into, and how far along that is. */
  home: BasketTint;
  homeward: SharedValue<number>;
  build: SharedValue<Build>;
}) {
  const place = useBasketStyle(pose);
  const seen = useAnimatedStyle(() => ({
    opacity: interpolate(shows.value, [0.05, 0.55], [0, 1], 'clamp'),
    transform: [{ scaleY: 1 + (build.value.handle - 1) * homeward.value }],
  }));
  const turned = useAnimatedStyle(() => ({ opacity: homeward.value }));
  return (
    <Animated.View style={[styles.basket, place]} pointerEvents="none">
      <Animated.View style={[styles.above, seen]}>
        <Handle width={BASKET_W} height={PILE_ROOM + 2} color={tint.rim} />
        <Animated.View style={[StyleSheet.absoluteFill, turned]}>
          <Handle width={BASKET_W} height={PILE_ROOM + 2} color={home.rim} />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

export interface TagText {
  text?: string;
  /** Money counts up to its value instead of being replaced. */
  cents?: number;
  flag?: string;
  /** Waiting to be filled in. */
  faint?: boolean;
}

export function BasketFront({
  pose,
  shows,
  squash,
  splash,
  tint,
  home,
  homeward,
  build,
  named,
  tag,
}: {
  pose: SharedValue<Pose>;
  shows: SharedValue<number>;
  /** 0 at rest, 1 when something has just landed in it. */
  squash: SharedValue<number>;
  splash: string;
  tint: BasketTint;
  home: BasketTint;
  homeward: SharedValue<number>;
  build: SharedValue<Build>;
  /** Whether the logo has said its name. */
  named: boolean;
  tag: TagText | null;
}) {
  const place = useBasketStyle(pose);
  const give = useAnimatedStyle(() => ({
    transform: [{ scaleX: 1 + squash.value * 0.025 }, { scaleY: 1 - squash.value * 0.05 }],
  }));
  const front = useAnimatedStyle(() => ({
    backgroundColor:
      homeward.value > 0
        ? interpolateColor(homeward.value, [0, 1], [tint.front, home.front])
        : interpolateColor(shows.value, [0.1, 0.8], [splash, tint.front]),
    transform: [{ scaleY: 1 + (build.value.body - 1) * homeward.value }],
  }));
  const rim = useAnimatedStyle(() => ({
    backgroundColor:
      homeward.value > 0
        ? interpolateColor(homeward.value, [0, 1], [tint.rim, home.rim])
        : interpolateColor(shows.value, [0.05, 0.5], [splash, tint.rim]),
  }));
  const slots = useAnimatedStyle(() => ({ opacity: interpolate(shows.value, [0.1, 0.6], [0, 1], 'clamp') }));

  // The logo makes room for the tag.
  const aside = useSharedValue(0);
  const tagged = tag !== null;
  useEffect(() => {
    aside.value = withTiming(tagged ? 1 : 0, { duration: DURATION.travel });
    return () => cancelAnimation(aside);
  }, [aside, tagged]);
  const lockup = useAnimatedStyle(() => ({
    opacity: 1 - homeward.value,
    transform: [{ translateX: aside.value * -64 }, { scale: MARK_PRINTED / MARK_SPLASH }],
  }));

  return (
    <Animated.View style={[styles.basket, place]} pointerEvents="none">
      <Animated.View style={[styles.front, give]}>
        <Animated.View style={[styles.rim, rim]} />
        <Animated.View style={[styles.body, front]} />
        {/* Shadow rather than a darker green, so it holds on any colour the
            basket turns into. */}
        <Animated.View style={[styles.slots, slots]}>
          <Slots width={BASKET_W - INSET * 2} color="rgba(0,0,0,0.26)" />
        </Animated.View>
        <Animated.View style={[styles.lockup, lockup]}>
          <KorbWordmark size={MARK_SPLASH} color="#FFFFFF" handover named={named} />
        </Animated.View>
        <SwingTag tag={tag} homeward={homeward} />
      </Animated.View>
    </Animated.View>
  );
}

/**
 * The tag on the rim: a price, a count, a total, and in the end a name.
 *
 * It is the running commentary, in the only place there is any. When what it
 * says changes it swings, as a tag does when somebody has just touched it.
 */
function SwingTag({ tag, homeward }: { tag: TagText | null; homeward: SharedValue<number> }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const swing = useSharedValue(0);
  const out = useSharedValue(0);
  const says = tag ? `${tag.flag ?? ''}${tag.text ?? tag.cents}` : '';
  const there = tag !== null;

  useEffect(() => {
    out.value = there ? withSpring(1, SPRING.drop) : withTiming(0, { duration: DURATION.exit });
    return () => cancelAnimation(out);
  }, [out, there]);

  useEffect(() => {
    if (reduced || !says) return;
    swing.value = withSequence(
      withTiming(-9, { duration: DURATION.swap }),
      withSpring(0, SPRING.drop),
    );
    return () => cancelAnimation(swing);
  }, [swing, says, reduced]);

  const hang = useAnimatedStyle(() => ({
    opacity: out.value * (1 - homeward.value),
    transform: [{ rotate: `${swing.value - 3}deg` }, { scale: 0.4 + out.value * 0.6 }],
  }));

  return (
    <Animated.View style={[styles.hang, hang]}>
      <View style={[styles.string, { backgroundColor: colors.yolk }]} />
      <View style={[styles.tag, { backgroundColor: colors.yolk }]}>
        <View style={[styles.hole, { backgroundColor: colors.yolkInk }]} />
        {tag?.flag ? <Text style={styles.flag}>{tag.flag}</Text> : null}
        {tag?.cents !== undefined ? (
          <AnimatedMoney
            value={tag.cents}
            style={[styles.says, tag.flag ? styles.besideFlag : null, { color: colors.yolkInk }]}
          />
        ) : (
          <Text
            style={[styles.says, { color: colors.yolkInk, opacity: tag?.faint ? 0.5 : 1 }]}
            numberOfLines={1}
          >
            {tag?.text ?? ' '}
          </Text>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  basket: { position: 'absolute', left: 0, top: 0, width: BASKET_W, height: TALL },
  above: { height: PILE_ROOM + 2, transformOrigin: 'bottom' },
  front: { position: 'absolute', left: 0, right: 0, top: PILE_ROOM, bottom: 0, transformOrigin: 'bottom' },
  rim: { height: RIM_H, borderRadius: RIM_H / 2, zIndex: 1 },
  body: {
    height: BASKET_BODY,
    marginHorizontal: INSET,
    marginTop: -RIM_H / 2,
    transformOrigin: 'top',
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
  },
  slots: { position: 'absolute', left: INSET, top: RIM_H, right: INSET },
  lockup: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: RIM_TO_MARK - MARK_SPLASH / 2,
    height: MARK_SPLASH,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  hang: {
    position: 'absolute',
    right: -18,
    top: RIM_H / 2,
    maxWidth: 178,
    alignItems: 'center',
    transformOrigin: 'top',
    zIndex: 3,
  },
  string: { width: 3, height: 26, borderRadius: 2 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 10,
    paddingRight: 14,
    paddingVertical: 6,
    borderRadius: 8,
    borderTopLeftRadius: 18,
    borderBottomLeftRadius: 18,
  },
  hole: { width: 8, height: 8, borderRadius: 4, opacity: 0.55 },
  flag: { fontSize: 20, lineHeight: 26 },
  // Room for "440,00 Ft" without reaching the logo.
  besideFlag: { fontSize: 24, lineHeight: 28 },
  says: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 28, lineHeight: 32, flexShrink: 1 },
});
