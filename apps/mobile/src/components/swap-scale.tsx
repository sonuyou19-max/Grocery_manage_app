import { Ionicons } from '@expo/vector-icons';
import type { ItemCategory } from '@korb/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import { CARBON_COLORS, type CarbonTier } from '@/lib/eco';
import { BASKETS } from '@/lib/list-tint';
import { SPRING } from '@/lib/motion';
import { bandDrop, rungBand, type SwapResult, type SwapRung } from '@/lib/swaps';
import { useLocale } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

const GOODS = 58;
const PAN = 92;
/** How far one arm may swing, and so the room above and below it. */
const SWING = 24;
const PIVOT = GOODS + 22 + SWING;
const STAND = 44;

/**
 * The heavy thing on one pan and what could be bought instead on the other.
 *
 * It tips by what the app's own table says and by nothing else. The answers come
 * from a model, and more than one "lighter" suggestion has turned out to be in
 * the same band as what it replaces (see bandDrop): then the beam stays
 * level, which says it without a sentence.
 */
export function SwapScale({
  name,
  category,
  swaps,
  width,
  onBuy,
}: {
  name: string;
  category: ItemCategory;
  /** undefined = still asking. */
  swaps: SwapResult | undefined;
  width: number;
  onBuy: (alt: SwapRung) => void;
}) {
  const { colors, scheme } = useTheme();
  const { t } = useLocale();
  const [picked, setPicked] = useState(0);

  const rungs = typeof swaps === 'object' ? swaps.tiers : null;
  const alt = rungs?.[picked] ?? null;
  const band = alt ? rungBand(alt) : null;
  // Nothing on the other pan yet: the heavy one is all the way down.
  const drop = alt ? bandDrop(name, alt) : 2;

  const still = useReducedMotion();
  const arm = Math.min(width * 0.31, 116);
  const lean = useSharedValue(drop);
  useEffect(() => {
    lean.value = still ? drop : withSpring(drop, SPRING.gentle);
    return () => cancelAnimation(lean);
  }, [drop, lean, still]);
  // Sine of the angle, so the pans and the beam's ends are the same number.
  const most = Math.min(0.21, SWING / arm);
  const beam = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-Math.asin((lean.value / 2) * most)}rad` }],
  }));
  const down = useAnimatedStyle(() => ({ transform: [{ translateY: (lean.value / 2) * most * arm }] }));
  const up = useAnimatedStyle(() => ({ transform: [{ translateY: -(lean.value / 2) * most * arm }] }));

  // A tile is a third of the width, and a word that does not fit is broken in
  // two: "Halbfettmargari-ne". The longest one decides the size for all three.
  const longest = Math.max(1, ...(rungs ?? []).flatMap((r) => r.name.split(/[\s-]+/).map((w) => w.length)));
  const small = Math.max(9.5, Math.min(13, ((width - spacing.sm * 2) / 3 - 10) / (longest * 0.56)));

  const metal = BASKETS[scheme][0];
  const pan = (at: number, style: typeof down, goods: ReactNode) => (
    <Animated.View style={[styles.pan, { left: width / 2 + at - PAN / 2 }, style]}>
      <View style={styles.goods}>{goods}</View>
      <View style={[styles.dish, { backgroundColor: metal.rim }]} />
      <View style={[styles.post, { backgroundColor: metal.front }]} />
    </Animated.View>
  );

  return (
    <View style={styles.all}>
      <View
        style={{ height: PIVOT + STAND, width }}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width={76} height={STAND + 8} style={[styles.stand, { left: width / 2 - 38 }]}>
          <Path d={`M 33 8 h 10 l 9 ${STAND - 12} h 14 a 4 4 0 0 1 4 4 v 8 h -64 v -8 a 4 4 0 0 1 4 -4 h 14 Z`} fill={metal.front} />
        </Svg>
        <Animated.View
          style={[styles.beam, { left: width / 2 - arm - 6, width: arm * 2 + 12, backgroundColor: metal.front }, beam]}
        />
        <Svg width={20} height={20} style={[styles.knob, { left: width / 2 - 10 }]}>
          <Circle cx={10} cy={10} r={8} fill={colors.yolk} stroke={metal.slot} strokeWidth={3} />
        </Svg>
        {pan(-arm, down, <ItemEmoji name={name} category={category} size={GOODS * 0.78} />)}
        {pan(
          arm,
          up,
          alt && (
            <Landing key={alt.name}>
              <ItemEmoji name={alt.name} category={alt.category ?? 'other'} size={GOODS * 0.78} />
            </Landing>
          ),
        )}
      </View>

      {rungs == null ? (
        <Text style={[type.sub, styles.centred, { color: colors.muted }]}>
          {t(
            swaps === undefined ? 'climate.loading' : swaps === 'error' ? 'climate.swapsFailed' : 'climate.noSwaps',
          )}
        </Text>
      ) : (
        <>
          <View style={styles.sides}>
            <Side tier="high" />
            {/* The rung's own band, whatever it is. Nothing when the table does
                not know it: an empty side is a worse scale, an invented one is
                a worse app. */}
            {band ? <Side tier={band} /> : <View style={styles.side} />}
          </View>

          <View style={styles.choice} accessibilityRole="radiogroup">
            {rungs.map((rung, i) => (
              <Pressable
                key={rung.name}
                onPress={() => setPicked(i)}
                accessibilityRole="radio"
                accessibilityState={{ selected: i === picked }}
                accessibilityLabel={rung.name}
                style={[
                  styles.tile,
                  { backgroundColor: colors.surface, borderColor: i === picked ? colors.accent : 'transparent' },
                ]}
              >
                <ItemEmoji name={rung.name} category={rung.category ?? 'other'} size={30} />
                <Text
                  style={[type.sub, styles.centred, { color: colors.ink, fontSize: small, lineHeight: small + 4 }]}
                  numberOfLines={3}
                >
                  {rung.name}
                </Text>
              </Pressable>
            ))}
          </View>

          {alt && (
            <Pressable
              onPress={() => onBuy(alt)}
              accessibilityRole="button"
              style={[styles.buy, { backgroundColor: colors.accent }]}
            >
              <Ionicons name="swap-horizontal" size={19} color={colors.accentInk} />
              <Text style={[type.body, styles.buyText, { color: colors.accentInk }]} numberOfLines={2}>
                {t('climate.buyInstead', { item: alt.name })}
              </Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

/** Which band a pan is in, in the colours of the bar at the top of the page. */
function Side({ tier }: { tier: CarbonTier }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  return (
    <View style={styles.side}>
      <View style={[styles.dot, { backgroundColor: CARBON_COLORS[tier] }]} />
      <Text style={[type.sub, styles.sideText, { color: colors.ink }]}>{t(`eco.tier.${tier}`)}</Text>
    </View>
  );
}

/** Put down on the pan, not simply there. */
function Landing({ children }: { children: ReactNode }) {
  const still = useReducedMotion();
  const fall = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    fall.value = still ? 1 : withSpring(1, SPRING.drop);
    return () => cancelAnimation(fall);
  }, [fall, still]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, fall.value * 3),
    transform: [{ translateY: (fall.value - 1) * 40 }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  all: { gap: spacing.md },
  centred: { textAlign: 'center' },
  stand: { position: 'absolute', top: PIVOT - 8 },
  beam: { position: 'absolute', top: PIVOT - 4, height: 8, borderRadius: 4 },
  knob: { position: 'absolute', top: PIVOT - 10 },
  pan: { position: 'absolute', top: PIVOT - GOODS - 22, width: PAN, alignItems: 'center' },
  // A little into the dish, so it stands in it and not on its edge.
  goods: { height: GOODS, justifyContent: 'flex-end', marginBottom: -5, zIndex: 1 },
  dish: { width: PAN - 10, height: 13, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  post: { width: 6, height: 12 },
  sides: { flexDirection: 'row', gap: spacing.sm },
  side: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  sideText: { flexShrink: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  choice: { flexDirection: 'row', gap: spacing.sm },
  tile: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: 2,
    borderRadius: radii.md,
    borderWidth: 2,
  },
  buy: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
  },
  buyText: { flexShrink: 1, textAlign: 'center' },
});
