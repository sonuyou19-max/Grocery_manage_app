import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { Basket, HERO_GLYPH } from '@/components/basket';
import { PressScale } from '@/components/press-scale';
import { Pressable } from '@/components/pressable';
import { PriceTag } from '@/components/price-tag';
import { cascade } from '@/lib/cascade';
import { haptics } from '@/lib/haptics';
import { listStatus } from '@/lib/list-status';
import { basketTint } from '@/lib/list-tint';
import { SPRING } from '@/lib/motion';
import { oneWord } from '@/lib/one-word';
import { supermarketLabel } from '@/lib/supermarkets';
import type { List } from '@/store/groceries';
import { useLocale } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * One shopping list, on the home screen.
 *
 * Two sizes of the same object. The first list gets the big one with a "Start
 * shopping" button on it, because the overwhelmingly common thing to do with
 * the list at the top is go shopping with it, and that used to be two screens
 * away. Which list is first is the user's own ordering, so making a different
 * one big is a drag in edit mode rather than a setting.
 *
 * ---------------------------------------------------------------------------
 * How it is put together, for screen readers
 * ---------------------------------------------------------------------------
 *
 * The obvious structure — a Pressable card with a Pressable button inside — is
 * the one that does not work: a pressable groups everything in it into a single
 * element, so VoiceOver would announce the card and never offer the button. So
 * the card's own target is an invisible sibling BEHIND the content, with the
 * whole sentence as its label, and the button is a separate stop after it.
 */
export const ListBasket = memo(function ListBasket({
  list,
  width,
  hero = false,
  order,
  onLongPress,
}: {
  list: List;
  width: number;
  hero?: boolean;
  order: number;
  onLongPress: () => void;
}) {
  const { scheme } = useTheme();
  const { t, money } = useLocale();
  const reduced = useReducedMotion();
  const tint = basketTint(list.id, scheme);

  const { left, total, priced, pile } = useMemo(() => {
    const open = list.items.filter((it) => !it.checked);
    const withPrice = list.items.filter((it) => it.priceCents != null);
    return {
      left: open.length,
      total: withPrice.reduce((sum, it) => sum + (it.priceCents ?? 0), 0),
      priced: withPrice.length > 0,
      // Still to buy first, so on a long list it is the bought ones that fall
      // off the end of the pile rather than the ones you are going out for.
      pile: [...open, ...list.items.filter((it) => it.checked)].map((it) => ({
        key: it.id,
        name: it.name,
        category: it.category,
      })),
    };
  }, [list.items]);

  const status = listStatus(list, t);

  // The groceries jump when you press the basket, as they would.
  const hop = useSharedValue(0);
  const squeeze = useAnimatedStyle(() => ({ transform: [{ scale: 1 - hop.value * 0.02 }] }));
  const pressTo = (v: 0 | 1) => {
    if (reduced) return;
    hop.value = withSpring(v, v === 1 ? SPRING.press : SPRING.drop);
  };

  return (
    <Animated.View entering={cascade(order)} style={{ width }}>
      <Animated.View style={[styles.fill, squeeze]}>
        <Pressable
          onPress={() => router.push({ pathname: '/list/[id]', params: { id: list.id } })}
          onLongPress={onLongPress}
          delayLongPress={350}
          onPressIn={() => pressTo(1)}
          onPressOut={() => pressTo(0)}
          accessibilityRole="button"
          accessibilityLabel={[list.name, status, supermarketLabel(list.store), priced ? money(total) : null]
            .filter(Boolean)
            .join(', ')}
          accessibilityActions={[{ name: 'edit', label: t('lists.edit') }]}
          onAccessibilityAction={onLongPress}
          style={StyleSheet.absoluteFill}
        />
        <Basket
          items={pile}
          tint={tint}
          width={width}
          size={hero ? HERO_GLYPH : 25}
          hop={hop}
          style={[styles.fill, styles.through]}
        >
          <View style={[styles.front, hero ? styles.frontHero : styles.frontSmall]}>
            <View
              style={hero ? styles.headHero : styles.headSmall}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <View style={hero ? styles.grow : null}>
                <Text style={[hero ? type.h1 : type.h2, styles.ink]} numberOfLines={2} {...oneWord(list.name)}>
                  {list.name}
                </Text>
                <Text style={[type.sub, styles.meta]} numberOfLines={2}>
                  {status}
                  {hero && list.store ? `, ${supermarketLabel(list.store)}` : ''}
                </Text>
              </View>
              {priced && (
                <View style={styles.tag}>
                  <PriceTag cents={total} size={hero ? 25 : 18} />
                </View>
              )}
            </View>

            {hero && left > 0 && (
              <PressScale
                onPress={() => {
                  haptics.tick();
                  router.push({ pathname: '/shop/[id]', params: { id: list.id } });
                }}
                accessibilityRole="button"
                style={styles.go}
              >
                <Ionicons name="basket" size={20} color={tint.front} />
                <Text style={[type.body, { color: tint.front }]}>
                  {t('listDetail.startShopping')}
                </Text>
              </PressScale>
            )}
          </View>
        </Basket>
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  fill: { flexGrow: 1 },
  // Lets a press on the basket's picture reach the target behind it while the
  // button on its front still takes its own.
  through: { pointerEvents: 'box-none' },
  grow: { flex: 1, minWidth: 0 },
  front: { pointerEvents: 'box-none' },
  frontHero: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.lg, gap: spacing.lg },
  frontSmall: { flexGrow: 1, paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.lg },
  headHero: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, pointerEvents: 'none' },
  headSmall: { flexGrow: 1, gap: spacing.md, pointerEvents: 'none' },
  // Pinned to the bottom of a small basket, so two side by side line their
  // prices up whether a name took one line or two.
  tag: { marginTop: 'auto', alignSelf: 'flex-start' },
  ink: { color: '#FFFFFF' },
  meta: { color: '#FFFFFF', fontWeight: '500' },
  go: {
    minHeight: 50,
    borderRadius: radii.pill,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
});
