import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { Card } from '@/components/card';
import { ItemPicture } from '@/components/item-picture';
import { ExampleTag, Invitation } from '@/components/preview';
import { PriceTag } from '@/components/price-tag';
import { Screen } from '@/components/screen';
import { SpendTrendChart } from '@/components/spend-trend-chart';
import { aisleTint } from '@/lib/aisle';
import { gapUnder, samplePrice, shelfFor } from '@/lib/first-run';
import { DURATION } from '@/lib/motion';
import { weekStartOf, type WeekSpend } from '@/lib/purchase-log';
import { useLocale } from '@/store/locale';
import { DISPLAY_FONT, spacing, type, useTheme } from '@/theme';

/**
 * What a signed-out visitor sees on the Insights tab: three things on a shelf
 * whose price tags change while you look at them, and a chart of a spending
 * month that is not theirs.
 *
 * Samples, never the guest's own purchases. A brand-new guest has none, and one
 * who has been shopping locally would be shown their own figures next to a
 * sign-in button, as though those had to be bought back. Everything invented
 * here carries the Example tag.
 *
 * ---------------------------------------------------------------------------
 * One message, not two
 * ---------------------------------------------------------------------------
 *
 * There used to be a second variant for guests who already had a history,
 * chosen on "have they logged any purchases at all". A single check-off tripped
 * it, so someone who installed that morning was told they had "been shopping on
 * this device for a while" — a claim about them that the app had no business
 * making and could not verify.
 *
 * The copy now describes what KORB does rather than what the user has done, so
 * it is equally true on day one and after a year. That removes the variant, the
 * threshold, and the whole class of picking-the-wrong-one bugs along with them.
 */

/** Which place on the shelf, and how far its price has moved since. */
const MOVED: readonly { at: number; percent: number }[] = [
  { at: 6, percent: 9 },
  { at: 10, percent: 18 },
  { at: 9, percent: -12 },
];

/** Invented, and stable — a sample that reshuffles on every render looks broken. */
function sampleWeeks(now: number, unit: number): WeekSpend[] {
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  const thisWeek = weekStartOf(now);
  // Eight weeks with a plausible shape: an ordinary run, a big shop, a quiet
  // week, and a current week still filling up. In milk: one country's carton is
  // another's four zloty, and a week of groceries follows it.
  const cartons = [37, 40, 31, 57, 34, 39, 48, 21];
  return cartons.map((c, i) => ({
    weekStart: thisWeek - (cartons.length - 1 - i) * WEEK,
    cents: c * unit,
    count: 6 + (i % 4),
  }));
}

export function InsightsTeaser() {
  const { colors } = useTheme();
  const { t, money, currency, region } = useLocale();
  const shelf = shelfFor(region);

  const weeks = sampleWeeks(Date.now(), samplePrice('milk', currency));
  const peak = weeks.reduce((a, b) => (b.cents > a.cents ? b : a));
  const average = Math.round(weeks.slice(0, -1).reduce((sum, w) => sum + w.cents, 0) / (weeks.length - 1));

  return (
    <Screen title={t('tabs.insights')} subtitle={t('insights.subtitle')}>
      <View>
        <ExampleTag />
        <PriceShelf
          goods={MOVED.map((m) => ({
            slug: shelf[m.at].slug,
            percent: m.percent,
            now: samplePrice(shelf[m.at].slug, currency),
          }))}
        />
      </View>

      <Invitation title={t('teaser.title')} body={t('teaser.body')} />

      <Card>
        <View style={styles.head}>
          <Ionicons name="stats-chart-outline" size={18} color={colors.accent} />
          <Text style={[type.h3, styles.grow, { color: colors.ink }]}>{t('insights.trendTitle')}</Text>
          <ExampleTag />
        </View>
        <View style={styles.heroRow}>
          <Text style={[type.h1, { color: colors.ink }]}>{money(average)}</Text>
          <Text style={[type.sub, { color: colors.muted }]}>{t('insights.trendPerWeek')}</Text>
        </View>
        <SpendTrendChart
          weeks={weeks}
          currentWeekStart={weeks[weeks.length - 1].weekStart}
          peakWeekStart={peak.weekStart}
          averageCents={average}
        />
      </Card>
    </Screen>
  );
}

interface Moved {
  slug: string;
  percent: number;
  now: number;
}

/** Three products, their tags hanging from the shelf under them. */
function PriceShelf({ goods }: { goods: Moved[] }) {
  const { scheme } = useTheme();
  const { width } = useWindowDimensions();
  const wood = aisleTint('pantry', scheme);
  const cell = Math.min(150, (width - spacing.lg * 2) / goods.length);
  const size = Math.round(cell * 0.78);

  return (
    <View style={styles.shelf}>
      <View style={styles.standing}>
        {goods.map((g) => (
          <View key={g.slug} style={[styles.cell, { width: cell }]}>
            <View style={{ marginBottom: -gapUnder(g.slug) * size - 2 }}>
              <ItemPicture slug={g.slug} size={size} />
            </View>
          </View>
        ))}
      </View>
      <View style={[styles.plank, { backgroundColor: wood.bg, borderBottomColor: wood.fg + '40' }]} />
      <View style={styles.standing}>
        {goods.map((g, i) => (
          <MovedTag key={g.slug} good={g} width={cell} index={i} />
        ))}
      </View>
    </View>
  );
}

/** Hangs at the old price for a moment, then becomes the new one. */
function MovedTag({ good, width, index }: { good: Moved; width: number; index: number }) {
  const { colors } = useTheme();
  const still = useReducedMotion();
  const [changed, setChanged] = useState(still);
  useEffect(() => {
    if (still) return;
    const timer = setTimeout(() => setChanged(true), 900 + index * 350);
    return () => clearTimeout(timer);
  }, [still, index]);

  const before = Math.round(good.now / (1 + good.percent / 100));
  const up = good.percent > 0;
  const ink = up ? colors.warn : colors.accent;
  return (
    <View style={[styles.hang, { width }]}>
      <PriceTag cents={changed ? good.now : before} size={width < 105 ? 16 : 19} />
      <View style={styles.trend}>
        {changed && (
          <Animated.View entering={still ? undefined : ZoomIn.duration(DURATION.enter)} style={styles.trendRow}>
            <Ionicons name={up ? 'trending-up' : 'trending-down'} size={17} color={ink} />
            <Text style={[styles.percent, { color: ink }]}>{`${Math.abs(good.percent)}%`}</Text>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shelf: { marginTop: -spacing.xs },
  standing: { flexDirection: 'row', justifyContent: 'space-around' },
  cell: { alignItems: 'center', justifyContent: 'flex-end', zIndex: 1 },
  plank: { height: 13, borderRadius: 5, borderBottomWidth: 3 },
  hang: { alignItems: 'center', gap: 4, marginTop: -3 },
  trend: { height: 24, justifyContent: 'center' },
  trendRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  percent: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 17, lineHeight: 22 },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  grow: { flex: 1, minWidth: 0 },
  // Room under it for the figure that stands on the tallest bar.
  heroRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: spacing.sm, marginBottom: spacing.md },
});
