import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { SupermarketBadge } from '@/components/supermarket-badge';
import { haptics } from '@/lib/haptics';
import { DURATION, EASE, SPRING } from '@/lib/motion';
import type { PriceHistory } from '@/lib/price-history';
import { supermarketLabel } from '@/lib/supermarkets';
import { useLocale } from '@/store/locale';
import { spacing, type, useTheme } from '@/theme';

const DrawnPath = Animated.createAnimatedComponent(Path);

const PLOT_H = 92;
/** Room round the plot for a dot and its ring at either end. */
const PAD = 9;
const DOT = 14;
/** Past this many, a dot for each is a string of beads and the line says it. */
const MOST_DOTS = 14;

/**
 * What one thing has cost over time.
 *
 * One line in one colour: it is one item, and the shops' own colours cannot tell
 * the shops apart (two of the biggest are the same red, three the same blue). The
 * shop is named instead, above the line, with the price and the day, for the
 * purchase under your finger. Drag along it to read any of them; at rest it is
 * the latest.
 */
export function PriceLine({ history, width }: { history: PriceHistory; width: number }) {
  const { colors } = useTheme();
  const { t, money, language } = useLocale();
  const still = useReducedMotion();
  const { points, unit } = history;
  const [picked, setPicked] = useState(points.length - 1);

  const cents = points.map((p) => p.cents);
  const low = Math.min(...cents);
  const high = Math.max(...cents);
  const labels = [money(high), ...(low < high ? [money(low)] : [])];
  // Room for the longest figure on the scale, so no price meets the line.
  const gutter = Math.max(...labels.map((l) => l.length)) * 7 + spacing.sm;
  const plotW = width - gutter;
  const first = points[0].at;
  const span = points[points.length - 1].at - first;
  const x = (at: number, i: number) =>
    PAD + (span > 0 ? (at - first) / span : i / Math.max(1, points.length - 1)) * (plotW - PAD * 2);
  const y = (c: number) => (high === low ? PLOT_H / 2 : PAD + ((high - c) / (high - low)) * (PLOT_H - PAD * 2));
  const dots = points.map((p, i) => ({ x: x(p.at, i), y: y(p.cents) }));

  const at = Math.min(picked, points.length - 1);
  const now = points[at];

  // The line draws itself once. Its length is known, so nothing is measured.
  const length = dots.reduce((n, d, i) => (i ? n + Math.hypot(d.x - dots[i - 1].x, d.y - dots[i - 1].y) : 0), 0);
  const drawn = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    drawn.value = withTiming(1, { duration: DURATION.travel, easing: EASE.enter });
    return () => cancelAnimation(drawn);
  }, [drawn]);
  const path = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - drawn.value) }));

  const dotX = useSharedValue(dots[at].x);
  const dotY = useSharedValue(dots[at].y);
  const toX = dots[at].x;
  const toY = dots[at].y;
  useEffect(() => {
    dotX.value = withSpring(toX, SPRING.snappy);
    dotY.value = withSpring(toY, SPRING.snappy);
    return () => {
      cancelAnimation(dotX);
      cancelAnimation(dotY);
    };
  }, [dotX, dotY, toX, toY]);
  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dotX.value - DOT / 2 }, { translateY: dotY.value - DOT / 2 }],
  }));
  const ruleStyle = useAnimatedStyle(() => ({ transform: [{ translateX: dotX.value }] }));

  const pick = (i: number) => {
    const next = Math.min(points.length - 1, Math.max(0, i));
    if (next === at) return;
    haptics.tick();
    setPicked(next);
  };
  const under = (e: GestureResponderEvent) => {
    const touch = e.nativeEvent.locationX;
    if (!Number.isFinite(touch)) return;
    let best = 0;
    dots.forEach((d, i) => {
      if (Math.abs(d.x - touch) <= Math.abs(dots[best].x - touch)) best = i;
    });
    pick(best);
  };

  const day = (ms: number, year: boolean) =>
    new Date(ms).toLocaleDateString(language, {
      day: 'numeric',
      month: 'short',
      ...(year ? { year: 'numeric' as const } : null),
    });
  const per = unit == null ? '' : unit === 'pcs' ? ` ${t('itemSheet.each')}` : ` / ${unit}`;
  const shop = supermarketLabel(now.store) ?? t('ledger.noStore');
  const years = new Date(first).getFullYear() !== new Date(points[points.length - 1].at).getFullYear();

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={`${money(low)} – ${money(high)}${per}`}
      accessibilityValue={{ text: `${money(now.cents)}${per}, ${shop}, ${day(now.at, true)}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => pick(at + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
    >
      <View style={styles.readout}>
        <Text style={[type.h1, styles.shrink, { color: colors.ink }]} numberOfLines={1} adjustsFontSizeToFit>
          {money(now.cents)}
          <Text style={[type.sub, { color: colors.muted }]}>{per}</Text>
        </Text>
        <View style={styles.where}>
          <View style={styles.shop}>
            {now.store != null && <SupermarketBadge store={now.store} size={18} />}
            <Text style={[type.sub, styles.shrink, { color: colors.ink }]} numberOfLines={1}>
              {shop}
            </Text>
          </View>
          <Text style={[type.label, { color: colors.muted }]}>{day(now.at, true)}</Text>
        </View>
      </View>

      <View style={{ width, height: PLOT_H }}>
        <View
          style={{ width: plotW, height: PLOT_H }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          // Up and down is still the sheet's: the page scrolls if it wants to.
          onResponderTerminationRequest={() => true}
          onResponderGrant={under}
          onResponderMove={under}
        >
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={plotW} height={PLOT_H}>
              {[high, ...(low < high ? [low] : [])].map((c) => (
                <Line key={c} x1={0} x2={plotW} y1={y(c)} y2={y(c)} stroke={colors.line} strokeWidth={1} />
              ))}
              <DrawnPath
                d={dots.map((d, i) => `${i ? 'L' : 'M'} ${d.x} ${d.y}`).join(' ')}
                stroke={colors.accent}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={[length || 1, length || 1]}
                animatedProps={path}
                fill="none"
              />
              {points.length <= MOST_DOTS &&
                dots.map((d, i) => (
                  <Circle
                    key={points[i].id}
                    cx={d.x}
                    cy={d.y}
                    r={5}
                    fill={colors.accent}
                    stroke={colors.overlaySolid}
                    strokeWidth={2}
                  />
                ))}
            </Svg>
            <Animated.View style={[styles.rule, { backgroundColor: colors.muted }, ruleStyle]} />
            <Animated.View
              style={[styles.dot, { backgroundColor: colors.accent, borderColor: colors.overlaySolid }, dotStyle]}
            />
          </View>
        </View>
        {[high, ...(low < high ? [low] : [])].map((c) => (
          <Text
            key={c}
            style={[type.label, styles.scale, { top: y(c) - 8, color: colors.muted }]}
            maxFontSizeMultiplier={1.1}
          >
            {money(c)}
          </Text>
        ))}
      </View>
      <View style={[styles.days, { width: plotW }]}>
        <Text style={[type.label, { color: colors.muted }]}>{day(first, years)}</Text>
        {span > 0 && (
          <Text style={[type.label, { color: colors.muted }]}>{day(points[points.length - 1].at, years)}</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  readout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingBottom: spacing.sm,
  },
  shrink: { flexShrink: 1, minWidth: 0 },
  where: { alignItems: 'flex-end', gap: 2, flexShrink: 1, minWidth: 0 },
  shop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rule: { position: 'absolute', left: 0, top: 0, bottom: 0, width: StyleSheet.hairlineWidth, opacity: 0.6 },
  dot: { position: 'absolute', left: 0, top: 0, width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 2 },
  scale: { position: 'absolute', right: 0, fontVariant: ['tabular-nums'] },
  days: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 2 },
});
