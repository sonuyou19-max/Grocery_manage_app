import { Ionicons } from '@expo/vector-icons';
import type { ItemCategory } from '@korb/shared';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { KorbMark } from '@/components/korb-mark';
import { Pressable } from '@/components/pressable';
import { aisleTint } from '@/lib/aisle';
import { categoryLabel } from '@/lib/categorize';
import {
  JARS,
  RAIL_H,
  samplePrice,
  shelfPlace,
  type Good,
  type jarShelf,
  type listCard,
  type receiptPaper,
  type StageLayout,
} from '@/lib/first-run';
import { DURATION, SPRING } from '@/lib/motion';
import { useLocale, useT } from '@/store/locale';
import { DISPLAY_FONT, type, useTheme } from '@/theme';

/**
 * The furniture: shelves, a list, a receipt, three jars.
 *
 * Only the furniture. The groceries on it are actors (see actor.tsx) that were
 * here before it slid in and leave without it, so everything below draws the
 * places they go and nothing of what goes there.
 */

/** The edge of a shelf, in the colour of its aisle, with the aisle's name on it.
 *  The same strip heads each group on the list, so the two are seen to match. */
function Rail({ category, width, height = RAIL_H }: { category: ItemCategory; width?: number; height?: number }) {
  const { scheme } = useTheme();
  const t = useT();
  const tint = aisleTint(category, scheme);
  return (
    <View style={[styles.rail, { width, height, backgroundColor: tint.bg, borderBottomColor: tint.fg + '40' }]}>
      <Text style={[styles.railText, { color: tint.fg }]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
        {categoryLabel(category, t)}
      </Text>
    </View>
  );
}

/* ----------------------------------------------------------------- shelves */

export function Shelves({
  layout,
  goods,
  picks,
  onToggle,
}: {
  layout: StageLayout;
  goods: readonly Good[];
  picks: readonly string[];
  onToggle: (slug: string) => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const { shelf, shelfH, goodSize } = layout;
  const cell = shelf.w / 4;

  return (
    <>
      {goods.map((good, i) => {
        if (i > 0 && goods[i - 1].category === good.category) return null;
        const span = goods.filter((g) => g.category === good.category).length;
        const row = Math.floor(i / 4);
        return (
          <View
            key={good.category}
            style={[
              styles.placed,
              { left: shelf.x + (i % 4) * cell + 2, top: shelf.y + (row + 1) * shelfH - RAIL_H },
            ]}
          >
            <Rail category={good.category} width={span * cell - 4} />
          </View>
        );
      })}
      {goods.map((good, i) => {
        const at = shelfPlace(layout, i, good.slug);
        const picked = picks.includes(good.slug);
        const rail = shelf.y + (Math.floor(i / 4) + 1) * shelfH - RAIL_H;
        return (
          <Pressable
            key={`${i}`}
            dim={false}
            onPress={() => onToggle(good.slug)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: picked }}
            accessibilityLabel={t(`firstRun.goods.${good.slug}`)}
            style={[
              styles.placed,
              styles.spot,
              { left: at.x - cell / 2, top: rail - shelfH + RAIL_H, width: cell, height: shelfH },
            ]}
          >
            <View
              style={[
                styles.shadow,
                { width: goodSize * 0.72, bottom: RAIL_H - 3, backgroundColor: colors.ink, opacity: picked ? 0 : 0.1 },
              ]}
            />
            {picked && (
              <View style={{ position: 'absolute', bottom: RAIL_H + goodSize / 2 - 15 }}>
                <Ionicons name="checkmark-circle" size={30} color={colors.accent} />
              </View>
            )}
          </Pressable>
        );
      })}
    </>
  );
}

/* ---------------------------------------------------------------- the list */

/** Somebody else, ticking. Their finger is their face. */
export interface Partner {
  row: number;
  /** On the box rather than beside it. */
  pressing: boolean;
}

export function ListCard({
  card,
  ticked,
  partner,
  onTick,
  active,
}: {
  card: ReturnType<typeof listCard>;
  ticked: readonly string[];
  partner: Partner | null;
  onTick: (slug: string) => void;
  active: boolean;
}) {
  const { colors, scheme } = useTheme();
  const t = useT();
  const { box, rows, rowH, signH, tile } = card;

  return (
    <View
      style={[
        styles.placed,
        styles.card,
        { left: box.x, top: box.y, width: box.w, height: box.h, backgroundColor: colors.surface, borderColor: colors.line },
      ]}
    >
      {rows.map(({ good, sign, y }) => {
        const done = ticked.includes(good.slug);
        return (
          <View key={good.slug}>
            {sign !== null && (
              <View style={[styles.placed, { left: 12, top: sign + (signH - RAIL_H) / 2 }]}>
                <Rail category={good.category} />
              </View>
            )}
            <Pressable
              onPress={() => onTick(good.slug)}
              disabled={!active}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done }}
              accessibilityLabel={t(`firstRun.goods.${good.slug}`)}
              style={[styles.placed, styles.row, { top: y, height: rowH, width: box.w - 2 }]}
            >
              <View style={{ width: tile, height: tile, borderRadius: 11, backgroundColor: aisleTint(good.category, scheme).bg }} />
              <View style={styles.nameBox}>
                <View style={styles.name}>
                  <Text
                    style={[type.body, { color: done ? colors.muted : colors.ink }]}
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.2}
                  >
                    {t(`firstRun.goods.${good.slug}`)}
                  </Text>
                  <Strike on={done} color={colors.muted} />
                </View>
              </View>
              <Tick on={done} />
            </Pressable>
          </View>
        );
      })}
      <PartnerFace partner={partner} card={card} />
    </View>
  );
}

function Tick({ on }: { on: boolean }) {
  const { colors } = useTheme();
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    v.value = on ? withSpring(1, SPRING.punch) : withTiming(0, { duration: DURATION.exit });
    return () => cancelAnimation(v);
  }, [v, on]);
  const fill = useAnimatedStyle(() => ({ opacity: Math.min(1, v.value * 2), transform: [{ scale: 0.5 + v.value * 0.5 }] }));
  return (
    <View style={[styles.tick, { borderColor: colors.line }]}>
      <Animated.View style={[styles.tickFill, { backgroundColor: colors.accent }, fill]}>
        <Ionicons name="checkmark-sharp" size={18} color={colors.accentInk} />
      </Animated.View>
    </View>
  );
}

function Strike({ on, color }: { on: boolean; color: string }) {
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    v.value = withTiming(on ? 1 : 0, { duration: DURATION.enter });
    return () => cancelAnimation(v);
  }, [v, on]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: v.value }], opacity: v.value > 0 ? 1 : 0 }));
  return <Animated.View style={[styles.strike, { backgroundColor: color }, style]} />;
}

const FACE = 34;
function PartnerFace({ partner, card }: { partner: Partner | null; card: ReturnType<typeof listCard> }) {
  const { colors } = useTheme();
  const there = partner !== null;
  const row = partner?.row ?? 0;
  const pressing = partner?.pressing ?? false;
  const y = card.rows[Math.min(row, card.rows.length - 1)].y + card.rowH / 2 - FACE / 2;

  const vy = useSharedValue(y);
  const on = useSharedValue(0);
  const press = useSharedValue(0);
  useEffect(() => {
    vy.value = withSpring(y, SPRING.settle);
    return () => cancelAnimation(vy);
  }, [vy, y]);
  useEffect(() => {
    on.value = withSpring(there ? 1 : 0, SPRING.snappy);
    return () => cancelAnimation(on);
  }, [on, there]);
  useEffect(() => {
    press.value = withSpring(pressing ? 1 : 0, SPRING.press);
    return () => cancelAnimation(press);
  }, [press, pressing]);

  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, on.value * 1.5),
    transform: [
      { translateX: (1 - on.value) * 60 + press.value * 27 },
      { translateY: vy.value },
      { scale: Math.max(0, 1 - press.value * 0.14) },
    ],
  }));
  return (
    <Animated.View style={[styles.face, { borderColor: colors.surface }, style]} pointerEvents="none">
      <Text style={styles.faceText} allowFontScaling={false}>M</Text>
    </Animated.View>
  );
}

/* ------------------------------------------------------------- the receipt */

/** Paper is paper: it stays white with dark print on it in the dark, too. */
const PAPER = '#FFFFFF';
const PRINT = '#1B1F17';
const FAINT = '#6A7163';
const TOOTH = 9;

const torn = (w: number, down: boolean): string => {
  const n = Math.round(w / (TOOTH * 1.6));
  const step = w / n;
  let d = down ? 'M 0 0' : `M 0 ${TOOTH}`;
  for (let i = 0; i < n; i += 1) {
    const mid = (i + 0.5) * step;
    d += down ? ` L ${mid} ${TOOTH} L ${(i + 1) * step} 0` : ` L ${mid} 0 L ${(i + 1) * step} ${TOOTH}`;
  }
  return `${d} Z`;
};

export function Receipt({
  paper,
  cast,
  scan,
}: {
  paper: ReturnType<typeof receiptPaper>;
  cast: readonly Good[];
  /** 0..1, the light travelling down the paper. */
  scan: SharedValue<number>;
}) {
  const { colors } = useTheme();
  const { t, money, currency } = useLocale();
  const { box, headH, lineH, totalH } = paper;
  const total = cast.reduce((sum, g) => sum + samplePrice(g.slug, currency), 0);

  const beam = useAnimatedStyle(() => ({
    opacity: interpolate(scan.value, [0, 0.06, 0.94, 1], [0, 1, 1, 0], 'clamp'),
    transform: [{ translateY: scan.value * box.h }],
  }));

  return (
    <>
      <View style={[styles.placed, { left: box.x, top: box.y, width: box.w, height: box.h }]}>
        <Svg width={box.w} height={TOOTH} style={[styles.placed, { top: -TOOTH + 0.5 }]}>
          <Path d={torn(box.w, false)} fill={PAPER} />
        </Svg>
        <View style={[styles.paper, { height: box.h }]}>
          <View style={[styles.paperHead, { height: headH }]}>
            <KorbMark size={26} color={PRINT} />
          </View>
          {cast.map((good, i) => (
            <View key={good.slug} style={[styles.line, { height: lineH }]}>
              <Text style={[styles.print, styles.grow]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {t(`firstRun.goods.${good.slug}`)}
              </Text>
              <Lit scan={scan} at={(headH + lineH * (i + 0.6)) / box.h}>
                <Text style={styles.print} maxFontSizeMultiplier={1.1}>
                  {money(samplePrice(good.slug, currency))}
                </Text>
              </Lit>
            </View>
          ))}
          <View style={[styles.total, { height: totalH }]}>
            <Text style={styles.totalText} maxFontSizeMultiplier={1.1}>{t('firstRun.receiptTotal')}</Text>
            <Lit scan={scan} at={0.93}>
              <Text style={styles.totalText} maxFontSizeMultiplier={1.1}>{money(total)}</Text>
            </Lit>
          </View>
        </View>
        <Svg width={box.w} height={TOOTH} style={[styles.placed, { bottom: -TOOTH + 0.5 }]}>
          <Path d={torn(box.w, true)} fill={PAPER} />
        </Svg>
      </View>

      {/* What the camera sees: four corners, and a light going down it. */}
      <View
        style={[styles.placed, { left: box.x - 14, top: box.y - 12, width: box.w + 28, height: box.h + 24 }]}
        pointerEvents="none"
      >
        {CORNERS.map((corner, i) => (
          <View key={i} style={[styles.corner, corner, { borderColor: colors.accent }]} />
        ))}
      </View>
      <Animated.View
        style={[
          styles.placed,
          styles.beam,
          { left: box.x - 14, top: box.y, width: box.w + 28, backgroundColor: colors.accent, shadowColor: colors.accent },
          beam,
        ]}
        pointerEvents="none"
      />
    </>
  );
}

/** A price is read when the light reaches it. */
function Lit({ scan, at, children }: { scan: SharedValue<number>; at: number; children: React.ReactNode }) {
  const style = useAnimatedStyle(() => {
    const on = interpolate(scan.value, [at - 0.03, at + 0.04], [0, 1], 'clamp');
    return { opacity: 0.12 + on * 0.88, transform: [{ scale: 0.9 + on * 0.1 }] };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

/* ------------------------------------------------------------------- jars */

export function JarShelf({
  jars,
  goods,
  drain,
}: {
  jars: ReturnType<typeof jarShelf>;
  goods: readonly Good[];
  /** 0 when they are put away, 1 some days later. */
  drain: SharedValue<number>;
}) {
  const { scheme } = useTheme();
  const t = useT();
  const { box, jar, plank } = jars;
  const wood = aisleTint('pantry', scheme);
  return (
    <>
      <View
        style={[
          styles.placed,
          styles.plank,
          {
            left: plank.x,
            top: plank.y,
            width: plank.w,
            height: plank.h,
            backgroundColor: wood.bg,
            borderBottomColor: wood.fg + '40',
          },
        ]}
      />
      {goods.map((good, i) => (
        <View key={i} style={[styles.placed, { left: box.x + i * (jar.w + jar.gap), top: box.y }]}>
          <Jar good={good} jar={jar} level={JARS[i]} drain={drain} />
          <View style={[styles.days, { width: jar.w, height: plank.h - 3 }]}>
            {JARS[i].to < LOW && <LowTag drain={drain} />}
            <Text
              style={[styles.railText, { color: wood.fg }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              maxFontSizeMultiplier={1.1}
            >
              {t('status.daysLeft', { count: JARS[i].days })}
            </Text>
          </View>
        </View>
      ))}
    </>
  );
}

/** Under this a jar is nearly out. */
const LOW = 0.2;

/** The label on the shelf turns yellow with the jar that stands on it. */
function LowTag({ drain }: { drain: SharedValue<number> }) {
  const { colors } = useTheme();
  const style = useAnimatedStyle(() => ({ opacity: interpolate(drain.value, [0.45, 0.85], [0, 1], 'clamp') }));
  return <Animated.View style={[styles.lowTag, { backgroundColor: colors.yolk + '66' }, style]} />;
}

function Jar({
  good,
  jar,
  level,
  drain,
}: {
  good: Good;
  jar: ReturnType<typeof jarShelf>['jar'];
  level: (typeof JARS)[number];
  drain: SharedValue<number>;
}) {
  const { colors, scheme } = useTheme();
  const tint = aisleTint(good.category, scheme);
  const glassH = jar.h - jar.lid;
  const runsLow = level.to < LOW;
  const full = colors.accent + '66';

  const contents = useAnimatedStyle(() => {
    const now = level.from + (level.to - level.from) * drain.value;
    return {
      transform: [{ translateY: (1 - now) * glassH }],
      backgroundColor: runsLow
        ? interpolateColor(drain.value, [0.45, 0.85], [full, colors.yolk])
        : full,
    };
  });
  // The one that is nearly out says so.
  const shake = useAnimatedStyle(() => ({
    transform: [
      { rotate: runsLow ? `${Math.sin(interpolate(drain.value, [0.8, 1], [0, Math.PI * 4], 'clamp')) * 3}deg` : '0deg' },
    ],
  }));

  return (
    <Animated.View style={[{ width: jar.w, height: jar.h }, shake]}>
      <View style={[styles.lid, { height: jar.lid + 4, marginHorizontal: jar.w * 0.1, backgroundColor: tint.fg }]} />
      <View style={[styles.glass, { height: glassH - 4, backgroundColor: colors.surface, borderColor: colors.line }]}>
        <Animated.View style={[styles.contents, { height: glassH }, contents]} />
        <View style={styles.shine} />
      </View>
    </Animated.View>
  );
}

const CORNERS = [
  { left: 0, top: 0, borderLeftWidth: 4, borderTopWidth: 4, borderTopLeftRadius: 12 },
  { right: 0, top: 0, borderRightWidth: 4, borderTopWidth: 4, borderTopRightRadius: 12 },
  { left: 0, bottom: 0, borderLeftWidth: 4, borderBottomWidth: 4, borderBottomLeftRadius: 12 },
  { right: 0, bottom: 0, borderRightWidth: 4, borderBottomWidth: 4, borderBottomRightRadius: 12 },
] as const;

const styles = StyleSheet.create({
  placed: { position: 'absolute' },
  grow: { flex: 1, minWidth: 0 },
  rail: {
    borderRadius: 5,
    borderBottomWidth: 3,
    paddingHorizontal: 9,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  railText: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 16, lineHeight: 19 },
  spot: { alignItems: 'center' },
  shadow: { position: 'absolute', height: 6, borderRadius: 3 },

  card: { borderRadius: 24, borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 13, paddingRight: 14 },
  nameBox: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  name: { maxWidth: '100%', justifyContent: 'center' },
  strike: { position: 'absolute', left: 0, right: 0, height: 2, borderRadius: 1, transformOrigin: 'left' },
  tick: { width: 28, height: 28, borderRadius: 14, borderWidth: 2 },
  tickFill: {
    position: 'absolute',
    left: -2,
    top: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  face: {
    position: 'absolute',
    right: 14 + 28 - 2,
    top: 0,
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    borderWidth: 2,
    backgroundColor: '#8455A0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  faceText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },

  paper: { backgroundColor: PAPER },
  paperHead: { alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 58, paddingRight: 18 },
  print: { fontSize: 15, fontWeight: '600', color: PRINT, fontVariant: ['tabular-nums'] },
  total: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 18,
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: FAINT,
  },
  totalText: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 27, lineHeight: 32, color: PRINT },
  corner: { position: 'absolute', width: 26, height: 26 },
  beam: { height: 4, borderRadius: 2, shadowOpacity: 0.9, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },

  lid: { borderRadius: 7, zIndex: 1 },
  glass: { borderWidth: 2, borderRadius: 22, marginTop: -4, overflow: 'hidden' },
  contents: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  shine: { position: 'absolute', left: 9, top: 12, bottom: 18, width: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.45)' },
  plank: { borderRadius: 6, borderBottomWidth: 3 },
  days: { alignItems: 'center', justifyContent: 'center' },
  lowTag: { ...StyleSheet.absoluteFill, marginVertical: 3, borderRadius: 5 },
});
