import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';

import { Pressable } from '@/components/pressable';
import { flagFor, LANGUAGES, REGIONS, type Region } from '@/i18n';
import type { StageLayout } from '@/lib/first-run';
import { SPRING } from '@/lib/motion';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * Twenty flags and seven languages, all in view at once.
 *
 * A flag is found faster than a word, and it reads the same before there is a
 * language to read in. The name of the one that is lit stands under the question
 * (in its own language, so it needs no translating), and the tag on the basket
 * shows what a litre of milk looks like there.
 */
const COLUMNS = 5;

export function PlacePicker({
  layout,
  region,
  language,
  arrive,
  onRegion,
  onLanguage,
}: {
  layout: StageLayout;
  region: string;
  language: string;
  /** 0..1 as the opening ends: the flags come up in a wave. */
  arrive: SharedValue<number>;
  onRegion: (region: Region) => void;
  onLanguage: (code: string) => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const { flags, flagH, languages, langRows } = layout;
  const cell = flags.w / COLUMNS;

  // Four and three, or one line that scrolls where there is no height for two or
  // the letters are set larger. That line starts with the language already
  // chosen, which could otherwise be the one out of sight.
  const { fontScale } = useWindowDimensions();
  const twoRows = langRows === 2 && fontScale <= 1.05;
  const [firstChoice] = useState(language);
  const inOrder = twoRows
    ? LANGUAGES
    : [...LANGUAGES].sort((a, b) => Number(b.code === firstChoice) - Number(a.code === firstChoice));

  const rise = useAnimatedStyle(() => ({
    opacity: interpolate(arrive.value, [0.6, 1], [0, 1], 'clamp'),
    transform: [{ translateY: interpolate(arrive.value, [0.6, 1], [14, 0], 'clamp') }],
  }));

  const pills = inOrder.map((l) => {
    const active = l.code === language;
    return (
      <Pressable
        key={l.code}
        onPress={() => onLanguage(l.code)}
        accessibilityRole="radio"
        accessibilityState={{ checked: active }}
        style={[
          styles.pill,
          flags.w < 340 && styles.slim,
          { backgroundColor: active ? colors.accent : colors.surface, borderColor: active ? colors.accent : colors.line },
        ]}
      >
        <Text
          style={[type.sub, styles.pillText, { color: active ? colors.accentInk : colors.ink }]}
          maxFontSizeMultiplier={1.2}
        >
          {l.endonym}
        </Text>
      </Pressable>
    );
  });

  return (
    <>
      <View
        style={[styles.flags, { left: flags.x, top: flags.y, width: flags.w }]}
        accessibilityRole="radiogroup"
        accessibilityLabel={t('setup.countryLabel')}
      >
        {REGIONS.map((r, i) => (
          <Flag
            key={r.code}
            region={r}
            width={cell}
            height={flagH}
            order={i}
            arrive={arrive}
            active={r.code === region}
            onPress={() => onRegion(r)}
          />
        ))}
      </View>

      <Animated.View
        style={[styles.languages, { left: 0, right: 0, top: languages.y, height: languages.h }, rise]}
        accessibilityRole="radiogroup"
        accessibilityLabel={t('setup.languageLabel')}
      >
        {twoRows ? (
          <View style={styles.rows}>
            <View style={styles.line}>{pills.slice(0, 4)}</View>
            <View style={styles.line}>{pills.slice(4)}</View>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.scrolls, { paddingHorizontal: languages.x }]}
          >
            {pills}
          </ScrollView>
        )}
      </Animated.View>
    </>
  );
}

function Flag({
  region,
  width,
  height,
  order,
  arrive,
  active,
  onPress,
}: {
  region: Region;
  width: number;
  height: number;
  order: number;
  arrive: SharedValue<number>;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const lit = useSharedValue(active ? 1 : 0);
  useEffect(() => {
    lit.value = withSpring(active ? 1 : 0, SPRING.snappy);
    return () => cancelAnimation(lit);
  }, [lit, active]);

  const start = 0.1 + (order / REGIONS.length) * 0.5;
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(arrive.value, [start, start + 0.25], [0, 1], 'clamp'),
    transform: [
      { translateY: interpolate(arrive.value, [start, start + 0.3], [22, 0], 'clamp') },
      { scale: 1 + lit.value * 0.12 },
    ],
  }));
  const plate = useAnimatedStyle(() => ({ opacity: lit.value }));
  const size = Math.min(height, 52);

  return (
    <Pressable
      dim={false}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      accessibilityLabel={region.endonym}
      style={[styles.cell, { width, height }]}
    >
      <Animated.View style={[styles.cell, { width: width - 8, height: size }, style]}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.plate,
            { backgroundColor: colors.surface, borderColor: colors.accent },
            plate,
          ]}
        />
        <Text style={{ fontSize: size * 0.66, lineHeight: size * 0.86 }} allowFontScaling={false}>
          {flagFor(region.code)}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flags: { position: 'absolute', flexDirection: 'row', flexWrap: 'wrap' },
  cell: { alignItems: 'center', justifyContent: 'center' },
  plate: { borderWidth: 2.5, borderRadius: radii.md },
  languages: { position: 'absolute', justifyContent: 'center' },
  rows: { gap: 6 },
  line: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  scrolls: { gap: 6, alignItems: 'center' },
  pill: {
    height: 38,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
  },
  slim: { paddingHorizontal: 9 },
  pillText: { fontWeight: '600' },
});
