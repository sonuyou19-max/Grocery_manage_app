import type { ItemCategory } from '@korb/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  cancelAnimation,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated';

import { GlassJar, LOW } from '@/components/glass-jar';
import { ItemPicture } from '@/components/item-picture';
import { ExampleTag, Invitation } from '@/components/preview';
import { Pressable } from '@/components/pressable';
import { Screen } from '@/components/screen';
import { aisleTint } from '@/lib/aisle';
import { shelfFor } from '@/lib/first-run';
import { haptics } from '@/lib/haptics';
import { SPRING } from '@/lib/motion';
import { useLocale } from '@/store/locale';
import { DISPLAY_FONT, spacing, useTheme } from '@/theme';

/**
 * What a signed-out visitor sees on the Pantry tab: a shelf of jars, emptying.
 *
 * The Pantry is the one surface where gating is not only a monetisation choice
 * but a structural one. Its four decision fields — "still good", "always keep
 * this", a pinned cadence, "stop asking" — cannot be reconstructed from a
 * purchase log, so allowing a guest to set them would recreate exactly the
 * merge ambiguity the whole log-as-source-of-truth model removes. Behind an
 * account, nothing a guest can do ever needs reconciling.
 *
 * The copy describes what Korb does, not what the user has done. An earlier
 * version had a second variant for people with existing history, but it was
 * chosen on a threshold of one check-off, so a first-day user was told they had
 * been shopping here "for a while". Describing the feature is true whenever it
 * is read; describing the user is a guess.
 *
 * The groceries are the ones a shop in the reader's country has on its shelf,
 * from the same list the first run picks from. Tapping a jar fills it, which is
 * the whole idea of the tab in one gesture: you bought some, so there is some.
 */

/** Which place on the shelf each jar is filled from, how much is left in it, and
 *  how long that lasts. Fixed: a sample that reshuffles looks broken. */
const JARS: readonly { at: number; to: number; days: number; full: number }[] = [
  { at: 6, to: 0.1, days: 1, full: 6 },
  { at: 0, to: 0.46, days: 3, full: 6 },
  { at: 10, to: 0.72, days: 16, full: 22 },
  { at: 4, to: 0.12, days: 1, full: 4 },
  { at: 7, to: 0.6, days: 6, full: 9 },
  { at: 8, to: 0.86, days: 25, full: 30 },
  { at: 9, to: 0.4, days: 14, full: 35 },
  { at: 1, to: 0.34, days: 2, full: 6 },
  { at: 11, to: 0.55, days: 4, full: 7 },
  { at: 3, to: 0.66, days: 9, full: 14 },
  { at: 5, to: 0.14, days: 1, full: 5 },
  { at: 2, to: 0.5, days: 2, full: 4 },
];

export function PantryTeaser() {
  const { t, region } = useLocale();
  const { width, height } = useWindowDimensions();
  const shelf = shelfFor(region);

  const cols = width < 350 ? 3 : 4;
  const rows = height < 640 ? 1 : height < 800 ? 2 : 3;
  const gap = 10;
  const w = Math.min(96, (width - spacing.lg * 2 - 16 - gap * (cols - 1)) / cols);
  const shown = JARS.slice(0, cols * rows);

  return (
    <Screen title={t('tabs.pantry')} subtitle={t('pantry.subtitleEmpty')}>
      <View style={styles.scene}>
        <ExampleTag />
        {Array.from({ length: rows }, (_, r) => (
          <Shelf
            key={r}
            w={w}
            gap={gap}
            jars={shown.slice(r * cols, (r + 1) * cols).map((j) => ({ ...j, ...shelf[j.at] }))}
          />
        ))}
      </View>
      <Invitation title={t('teaser.pantryTitle')} body={t('teaser.pantryBody')} />
    </Screen>
  );
}

type SampleJar = (typeof JARS)[number] & { slug: string; category: ItemCategory };

const PLANK = 27;

function Shelf({ jars, w, gap }: { jars: SampleJar[]; w: number; gap: number }) {
  const { scheme } = useTheme();
  const wood = aisleTint('pantry', scheme);
  return (
    <View>
      <View style={[styles.row, { gap }]}>
        {jars.map((jar, i) => (
          <JarOnShelf key={jar.slug} jar={jar} w={w} index={i} ink={wood.fg} />
        ))}
      </View>
      <View style={[styles.plank, { backgroundColor: wood.bg, borderBottomColor: wood.fg + '40' }]} />
    </View>
  );
}

function JarOnShelf({ jar, w, index, ink }: { jar: SampleJar; w: number; index: number; ink: string }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const still = useReducedMotion();
  const [full, setFull] = useState(false);
  const h = Math.round(w * 1.22);

  const drain = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    const target = full ? 0 : 1;
    drain.value = still ? target : withDelay(full ? 0 : 350 + index * 90, withSpring(target, SPRING.gentle));
    return () => cancelAnimation(drain);
  }, [drain, full, index, still]);

  const name = t(`firstRun.goods.${jar.slug}`);
  const count = full ? jar.full : jar.days;
  const low = !full && jar.to < LOW;

  return (
    <Pressable
      dim={false}
      onPress={() => {
        haptics.tick();
        setFull((was) => !was);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${t('status.daysLeft', { count })}`}
    >
      <GlassJar category={jar.category} w={w} h={h} lid={Math.round(h * 0.13)} from={1} to={jar.to} drain={drain}>
        <ItemPicture slug={jar.slug} size={w * 0.62} />
      </GlassJar>
      <View style={[styles.days, { width: w }]}>
        {low && <View style={[styles.low, { backgroundColor: colors.yolk + '66' }]} />}
        <Text
          style={[styles.daysText, { color: ink }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          maxFontSizeMultiplier={1.1}
        >
          {/* The bare count: "~6 jours restants" does not fit a jar's width. */}
          {t('teaser.lasts', { count })}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scene: { gap: spacing.md },
  row: { flexDirection: 'row', justifyContent: 'center', zIndex: 1 },
  // Behind the days, which are written along its edge.
  plank: { position: 'absolute', left: 0, right: 0, bottom: 0, height: PLANK, borderRadius: 6, borderBottomWidth: 3 },
  days: { height: PLANK, alignItems: 'center', justifyContent: 'center', paddingBottom: 3 },
  daysText: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 15, lineHeight: 19 },
  low: { ...StyleSheet.absoluteFill, marginTop: 2, marginBottom: 5, borderRadius: 5 },
});
