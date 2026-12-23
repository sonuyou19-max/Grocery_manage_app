import { router } from 'expo-router';
import { goBack } from '@/lib/navigate';
import { type ComponentRef, type ReactNode, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AisleSign } from '@/components/aisle-sign';
import { Basket, type BasketItem } from '@/components/basket';
import { ItemEmoji } from '@/components/item-emoji';
import { MemberAvatars } from '@/components/member-avatars';
import { MeshBackground } from '@/components/mesh-background';
import { Pressable } from '@/components/pressable';
import { PriceTag } from '@/components/price-tag';
import { StockJar } from '@/components/stock-jar';
import { haptics } from '@/lib/haptics';
import { BASKETS } from '@/lib/list-tint';
import type { StockGeometry } from '@/lib/pantry-intel';
import { getStartedSeen, markOnboardingSeen } from '@/lib/onboarding';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/** Stable ids, and the translation-key prefix (onboarding.<id>Title / <id>Body). */
const SLIDES = ['welcome', 'add', 'sync', 'vibe', 'insights'] as const;
type SlideId = (typeof SLIDES)[number];

const FIRST_SHOP: BasketItem[] = [
  { key: 'a', name: 'tomato', category: 'fruit_veg' },
  { key: 'b', name: 'bread', category: 'bakery' },
  { key: 'c', name: 'banana', category: 'fruit_veg' },
  { key: 'd', name: 'milk', category: 'dairy_eggs' },
  { key: 'e', name: 'cheese', category: 'dairy_eggs' },
  { key: 'f', name: 'avocado', category: 'fruit_veg' },
  { key: 'g', name: 'egg', category: 'dairy_eggs' },
  { key: 'h', name: 'carrot', category: 'fruit_veg' },
];

/**
 * What each slide is about, shown with the thing itself.
 *
 * These were five outline icons in five identical circles, which is a tour of an
 * icon set. Each is now the object the app uses for that idea — the basket a
 * list is, the signs it sorts by, the jar that drains, the tag on a total — so
 * the first time somebody meets one in the app they have met it before.
 *
 * Pictures only: the title and body beside them carry the meaning.
 */
function Scene({ id }: { id: SlideId }): ReactNode {
  const { scheme } = useTheme();
  switch (id) {
    case 'welcome':
      return (
        <Basket items={FIRST_SHOP} tint={BASKETS[scheme][0]} width={250} size={42}>
          <View style={styles.basketFront} />
        </Basket>
      );
    case 'add':
      return (
        <View style={styles.sorted}>
          <View style={styles.sortedRow}>
            <View>
              <AisleSign category="dairy_eggs" />
            </View>
            <ItemEmoji name="milk" category="dairy_eggs" size={26} tile />
            <ItemEmoji name="egg" category="dairy_eggs" size={26} tile />
          </View>
          <View style={styles.sortedRow}>
            <View>
              <AisleSign category="fruit_veg" />
            </View>
            <ItemEmoji name="avocado" category="fruit_veg" size={26} tile />
          </View>
        </View>
      );
    case 'sync':
      return (
        <MemberAvatars
          size={92}
          members={[
            { id: 'one', displayName: 'Kim' },
            { id: 'three', displayName: 'Lou' },
          ]}
        />
      );
    case 'vibe':
      return (
        <View style={[styles.jars, { transform: [{ scale: 1.7 }] }]}>
          <StockJar geo={jar(0.05, 'ok')} name="coffee" category="drinks" />
          <StockJar geo={jar(0.35, 'ok')} name="cheese" category="dairy_eggs" />
          <StockJar geo={jar(0.55, 'low')} name="honey" category="pantry" />
        </View>
      );
    case 'insights':
      return <PriceTag cents={4720} size={64} />;
  }
}

const jar = (position: number, tone: StockGeometry['tone']): StockGeometry => ({
  position,
  tone,
  progress: position,
  overdue: false,
});

export default function OnboardingScreen() {
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [index, setIndex] = useState(0);

  const isLast = index === SLIDES.length - 1;

  const finish = () => {
    void markOnboardingSeen();
    // Hand straight over to the account prompt rather than returning to the
    // dashboard first — going tour → dashboard → prompt would flash the app
    // behind, which reads as the prompt interrupting rather than following on.
    // `replace` so Back from there cannot walk into the tour again.
    if (getStartedSeen() === false) {
      router.replace('/get-started');
      return;
    }
    goBack();
  };

  const goTo = (i: number) => {
    scrollRef.current?.scrollTo({ x: i * width, animated: true });
  };

  const onNext = () => {
    if (isLast) {
      haptics.snap();
      finish();
      return;
    }
    haptics.tick();
    goTo(index + 1);
  };

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next !== index) {
      setIndex(next);
      haptics.tick();
    }
  };

  return (
    <View style={styles.root}>
      <MeshBackground />

      <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
        {!isLast ? (
          <Pressable onPress={finish} hitSlop={12} style={styles.skip}>
            <Text style={[type.body, { color: colors.muted }]}>{t('onboarding.skip')}</Text>
          </Pressable>
        ) : (
          <View style={styles.skip} />
        )}
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        style={styles.pager}
      >
        {SLIDES.map((id) => (
          <View key={id} style={[styles.slide, { width }]}>
            <View
              style={styles.scene}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Scene id={id} />
            </View>
            <Text
              accessibilityRole="header"
              style={[type.display, styles.title, { color: colors.ink }]}
            >
              {t(`onboarding.${id}Title`)}
            </Text>
            <Text style={[type.bodyRegular, styles.body, { color: colors.muted }]}>
              {t(`onboarding.${id}Body`)}
            </Text>
          </View>
        ))}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <View style={styles.dots}>
          {SLIDES.map((s, i) => (
            <View
              key={s}
              style={[
                styles.dot,
                i === index
                  ? { width: 22, backgroundColor: colors.accent }
                  : { width: 7, backgroundColor: colors.line },
              ]}
            />
          ))}
        </View>

        <Pressable
          onPress={onNext}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[type.body, { color: colors.accentInk }]}>
            {isLast ? t('onboarding.getStarted') : t('onboarding.next')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: { paddingHorizontal: spacing.lg, alignItems: 'flex-end' },
  skip: { minHeight: 24, justifyContent: 'center' },
  pager: { flex: 1 },
  slide: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  // One height for all five, so the title does not hop between slides.
  scene: { height: 210, alignItems: 'center', justifyContent: 'center' },
  basketFront: { height: 74 },
  sorted: { gap: spacing.lg },
  sortedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  jars: { flexDirection: 'row', gap: spacing.md },
  title: { textAlign: 'center' },
  body: { textAlign: 'center', lineHeight: 24, maxWidth: 320 },
  footer: { paddingHorizontal: spacing.xl, gap: spacing.xl },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.xs },
  dot: { height: 7, borderRadius: radii.pill },
  button: {
    height: 54,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
