import type { ItemCategory } from '@korb/shared';
import { useEffect, type PropsWithChildren } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';

import { ItemEmoji } from '@/components/item-emoji';
import { CASCADE_CAP, CASCADE_STEP } from '@/lib/cascade';
import type { BasketTint } from '@/lib/list-tint';
import { DURATION, SPRING } from '@/lib/motion';

/**
 * A basket, with your actual groceries in it.
 *
 * ---------------------------------------------------------------------------
 * Why a list looks like this
 * ---------------------------------------------------------------------------
 *
 * Korb is the German for basket, and a list card used to be a white rectangle
 * with a progress bar — the same rectangle as every other card in the app, told
 * apart only by reading its name. Drawing the list as the thing it stands for
 * makes three of them tellable apart from across the room: by colour, which is
 * the list's own everywhere (lib/list-tint), and by what is sticking out of it.
 *
 * The pile is CONTENT, not illustration. It is the first dozen or so items on
 * the list, each drawn with the glyph it has everywhere else, so an empty list
 * is an empty basket and a barbecue looks like a barbecue.
 *
 * ---------------------------------------------------------------------------
 * Why there is no physics engine
 * ---------------------------------------------------------------------------
 *
 * The resting place of every item is computed (see `pileUp`), and only the fall
 * is animated: one spring per item, on the UI thread, over in under a second
 * and then costing nothing. A simulation would have to keep running to stay
 * settled, would land differently on every phone, and would let a melon come to
 * rest on the price.
 *
 * Under Reduce Motion everything is simply already in the basket.
 *
 * ---------------------------------------------------------------------------
 * And why no `layout` or `exiting`
 * ---------------------------------------------------------------------------
 *
 * Both were here for the shuffle, and both are Reanimated LAYOUT animations:
 * the library keeps a removed view alive on the native side until it has
 * finished with it, while React believes it is gone. These baskets sit on Home,
 * so that was happening behind the Pantry and the Vibe Check on every single
 * add, on a screen nobody could see — and the app was closing on exactly those
 * two actions. The shuffle is an ordinary shared value now and a glyph that
 * leaves just leaves. check-motion keeps it that way.
 *
 * ---------------------------------------------------------------------------
 * And it is silent
 * ---------------------------------------------------------------------------
 *
 * The whole pile is hidden from screen readers. Twelve unlabelled pictures are
 * noise, and the name and count printed on the front say what there is to say.
 */

export interface BasketItem {
  key: string;
  name: string;
  category: ItemCategory;
}

/** The band the basket is held by. */
export const RIM_H = 14;
/** How far the body sits in from the rim on each side. */
const BODY_INSET = 6;

const jitter = (seed: string, salt: number): number => {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i += 1) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  // -1..1
  return ((h >>> 0) % 2001) / 1000 - 1;
};

interface Resting {
  item: BasketItem;
  x: number;
  /** Distance from the bottom of the pile's box. */
  y: number;
  turn: number;
  back: boolean;
}

/**
 * Where everything comes to rest: a front row against the rim, then a second
 * row sitting in the gaps behind it. Two rows and no more — a third would be
 * entirely behind the first two.
 *
 * Rows are centred, so four things in a wide basket huddle in the middle the
 * way four things do.
 */
export function pileUp(items: BasketItem[], width: number, size: number): Resting[] {
  const step = size * 1.06;
  const usable = width - BODY_INSET * 4;
  const cap = Math.max(1, Math.floor(usable / step));
  const front = items.slice(0, cap);
  const back = items.slice(cap, cap + Math.max(0, cap - 1));

  const row = (list: BasketItem[], isBack: boolean): Resting[] => {
    const span = list.length * step;
    const left = (width - span) / 2 - (size * 1.45 - step) / 2;
    return list.map((item, i) => ({
      item,
      x: left + i * step + jitter(item.key, 1) * size * 0.05,
      y: (isBack ? size * 0.42 : -size * 0.16) + jitter(item.key, 2) * size * 0.07,
      turn: jitter(item.key, 3) * 16,
      back: isBack,
    }));
  };

  // Back row first, so the front row paints over it.
  return [...row(back, true), ...row(front, false)];
}

/** How many a pile this wide can show. Anything past it is under the others. */
export function pileCapacity(width: number, size: number): number {
  const cap = Math.max(1, Math.floor((width - BODY_INSET * 4) / (size * 1.06)));
  return cap * 2 - 1;
}

/** The big basket on Home, and the empty one there before there is a list. Named
 *  because the introduction lands on them and has to be the same size. */
export const HERO_GLYPH = 38;
export const EMPTY_GLYPH = 34;

/** How tall the pile stands above the rim for a given glyph size. */
export const pileHeight = (size: number) => Math.round(size * 1.62);

function Falling({
  order,
  rest,
  size,
  hop,
}: {
  order: number;
  rest: Resting;
  size: number;
  hop?: SharedValue<number>;
}) {
  const reduced = useReducedMotion();
  const fall = useSharedValue(reduced ? 1 : 0);
  // When one arrives the rest shuffle along to make room for it.
  const x = useSharedValue(rest.x);
  const lift = 5 + (jitter(rest.item.key, 4) + 1) * 5;

  useEffect(() => {
    fall.value = reduced
      ? 1
      : withDelay(Math.min(order, CASCADE_CAP) * CASCADE_STEP, withSpring(1, SPRING.drop));
    return () => cancelAnimation(fall);
  }, [fall, order, reduced]);

  useEffect(() => {
    x.value = reduced ? rest.x : withTiming(rest.x, { duration: DURATION.settle });
    return () => cancelAnimation(x);
  }, [x, rest.x, reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: interpolate(fall.value, [0, 0.25], [0, 1], 'clamp'),
    transform: [
      { translateX: x.value },
      { translateY: (fall.value - 1) * size * 3 - (hop ? hop.value * lift : 0) },
      { rotate: `${rest.turn + (1 - fall.value) * (rest.turn < 0 ? 70 : -70)}deg` },
    ],
  }));

  return (
    <Animated.View style={[styles.glyph, { bottom: rest.y }, style]}>
      <ItemEmoji name={rest.item.name} category={rest.item.category} size={size} />
    </Animated.View>
  );
}

/** Just the groceries, for a surface that draws its own basket front. */
export function Pile({
  items,
  width,
  size,
  hop,
}: {
  items: BasketItem[];
  width: number;
  size: number;
  /** 0 at rest, 1 at the top of a hop. Shared, so one press moves them all. */
  hop?: SharedValue<number>;
}) {
  return (
    <View
      style={{ height: pileHeight(size), width }}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {pileUp(items, width, size).map((rest, i) => (
        <Falling key={rest.item.key} order={i} rest={rest} size={size} hop={hop} />
      ))}
    </View>
  );
}

/** The row of slots cut into a plastic shopping basket, just under its rim. */
export function Slots({ width, color, rows = 1 }: { width: number; color: string; rows?: number }) {
  const pitch = 22;
  const n = Math.max(1, Math.floor((width - 24) / pitch));
  const left = (width - (n * pitch - 10)) / 2;
  return (
    <Svg width={width} height={rows * 18} pointerEvents="none">
      {Array.from({ length: rows }, (_, r) =>
        Array.from({ length: n }, (__, i) => (
          <Rect
            key={`${r}-${i}`}
            x={left + i * pitch}
            y={r * 18 + 6}
            width={12}
            height={12}
            rx={4}
            fill={color}
          />
        )),
      )}
    </Svg>
  );
}

/** The carrying handle, standing up behind the groceries. */
export function Handle({ width, height, color }: { width: number; height: number; color: string }) {
  const inset = width * 0.13;
  const top = Math.max(5, height * 0.1);
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Path
        d={`M ${inset} ${height} C ${inset + 4} ${top}, ${inset + 14} ${top}, ${inset + 34} ${top} L ${width - inset - 34} ${top} C ${width - inset - 14} ${top}, ${width - inset - 4} ${top}, ${width - inset} ${height}`}
        stroke={color}
        strokeWidth={6}
        fill="none"
      />
    </Svg>
  );
}

export function Basket({
  items,
  tint,
  width,
  size,
  hop,
  style,
  children,
}: PropsWithChildren<{
  items: BasketItem[];
  tint: BasketTint;
  /** Passed in rather than measured, so the first frame is already right. */
  width: number;
  /** Glyph size. Everything above the rim scales with it. */
  size: number;
  hop?: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
}>) {
  const above = pileHeight(size);
  const bodyWidth = width - BODY_INSET * 2;

  return (
    <View style={[{ width }, style]}>
      <View style={{ height: above }} pointerEvents="none">
        <Handle width={width} height={above} color={tint.rim} />
        <Pile items={items} width={width} size={size} hop={hop} />
      </View>
      <View style={[styles.rim, { backgroundColor: tint.rim }]} pointerEvents="none" />
      {/* box-none: a press on the plastic belongs to whoever put the basket
          there, and only the things on its front take their own. */}
      <View
        style={[styles.body, { backgroundColor: tint.front }]}
        pointerEvents="box-none"
      >
        <Slots width={bodyWidth} color={tint.slot} />
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  glyph: { position: 'absolute', left: 0 },
  rim: { height: RIM_H, borderRadius: RIM_H / 2, zIndex: 1 },
  body: {
    flexGrow: 1,
    marginHorizontal: BODY_INSET,
    marginTop: -RIM_H / 2,
    paddingTop: RIM_H / 2,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
  },
});
