import type { ItemCategory } from '@korb/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/empty-state';
import { GlassJar } from '@/components/glass-jar';
import { ItemEmoji } from '@/components/item-emoji';
import { ListPickerSheet } from '@/components/list-picker-sheet';
import { Pressable } from '@/components/pressable';
import { BigButton, RecipePage } from '@/components/recipe-parts';
import { TickBox } from '@/components/tick-box';
import { useToast } from '@/components/toast';
import { categorizeSync } from '@/lib/categorize';
import { haptics } from '@/lib/haptics';
import { DURATION } from '@/lib/motion';
import { dedupeByName } from '@/lib/item-dup';
import { recallItemList } from '@/lib/item-home-list';
import { useGoBack } from '@/lib/navigate';
import { findStat, recipeCategory, reviewRows, type ReviewRow } from '@/lib/recipe';
import { factorFor, probablyEmpty, type Recipe } from '@/lib/recipe-book';
import { endCooking, useCooking } from '@/store/cooking';
import { useGroceries, type List } from '@/store/groceries';
import { useT } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';
import { useRecipe, useRecipes } from '@/store/recipes';
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

export default function UsedScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useRecipe(id);
  const { known } = useRecipes();
  if (recipe) return <Used key={recipe.id} recipe={recipe} />;
  return (
    <RecipePage onBack={goBack}>
      {known ? <EmptyState title={t('recipes.gone')} body="" /> : <ActivityIndicator color={colors.accent} />}
    </RecipePage>
  );
}

const aisleOf = (row: ReviewRow) => recipeCategory(row, categorizeSync);

/** Where most of these usually go. Not the list of another dinner, if there is a choice. */
function usualList(rows: readonly ReviewRow[], lists: readonly List[]): List | null {
  const votes = new Map<string, number>();
  for (const row of rows) {
    const id = recallItemList(row.name);
    if (id) votes.set(id, (votes.get(id) ?? 0) + 1);
  }
  const plain = lists.filter((l) => !l.recipeId);
  const best = [...plain].sort((a, b) => (votes.get(b.id) ?? 0) - (votes.get(a.id) ?? 0))[0];
  return best ?? null;
}

/** What the meal did to the pantry. */
function Used({ recipe }: { recipe: Recipe }) {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const t = useT();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const scrollIndicator = useScrollIndicator();
  const { showToast } = useToast();
  const { lists, addOrReviveItem } = useGroceries();
  const { stats, purchases, markUsedUp } = usePantryIntel();
  const cooking = useCooking(recipe.id);

  // As it was when the page opened: it must not sort itself anew under a thumb.
  const [rows] = useState(() => reviewRows(recipe.items, stats, Date.now()));
  const [empty, setEmpty] = useState<ReadonlySet<string>>(
    () =>
      new Set(probablyEmpty(rows, factorFor(recipe, cooking?.servings ?? recipe.servings), stats, purchases, Date.now())),
  );
  const [buy, setBuy] = useState(true);
  const [picking, setPicking] = useState(false);

  const gone = useMemo(() => dedupeByName(rows.filter((r) => empty.has(r.key)), (r) => r.name), [rows, empty]);
  const target = usualList(gone, lists);

  const columns = fontScale > 1.25 ? 2 : 3;
  const jar = (width - spacing.lg * 2 - spacing.sm * (columns - 1)) / columns;

  const flip = (key: string) => {
    haptics.tick();
    setEmpty((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const save = (list: { id: string; name: string } | null) => {
    haptics.success();
    markUsedUp(gone.flatMap((r) => findStat(stats, r.key)?.key ?? []));
    if (list && gone.length > 0) {
      for (const r of gone) {
        // What the recipe took is not what a pack holds, so no amount.
        addOrReviveItem(list.id, { name: r.name, category: aisleOf(r), quantity: null, unit: null });
      }
      showToast(t('toast.addedCountTo', { count: gone.length, list: list.name }));
    } else showToast(t('recipes.upToDate'));
    endCooking(recipe.id);
    // Dinner is over: back to the start, not to the recipe.
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/');
  };
  const done = () => {
    if (!buy || gone.length === 0) return save(null);
    if (target) return save(target);
    setPicking(true);
  };

  return (
    <RecipePage
      onBack={goBack}
      footer={
        <BigButton onPress={done} color={colors.accent} ink={colors.accentInk}>
          {t('common.save')}
        </BigButton>
      }
    >
      <ScrollView
        {...scrollIndicator}
        style={styles.fill}
        contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 116 }]}
      >
        <View>
          <Text style={[type.display, { color: colors.ink }]} accessibilityRole="header">
            {t('recipes.enjoy')}
          </Text>
          <Text style={[type.bodyRegular, styles.under, { color: colors.muted }]}>{t('recipes.tapEmpty')}</Text>
        </View>
        <View style={styles.shelf}>
          {rows.map((row) => (
            <Jar
              key={row.key}
              name={row.name}
              category={aisleOf(row)}
              w={jar}
              empty={empty.has(row.key)}
              onPress={() => flip(row.key)}
            />
          ))}
        </View>
        {gone.length > 0 && (
          <Pressable
            onPress={() => {
              haptics.tick();
              setBuy((v) => !v);
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: buy }}
            style={[styles.buy, { backgroundColor: colors.surface }]}
          >
            <TickBox on={buy} size={28} />
            <Text style={[type.body, styles.grow, { color: colors.ink }]}>
              {target
                ? t('recipes.buyAgain', { count: gone.length, list: target.name })
                : t('recipes.buyAgainAny', { count: gone.length })}
            </Text>
          </Pressable>
        )}
      </ScrollView>
      <ListPickerSheet
        visible={picking}
        title={t('lists.addTheseTo')}
        items={gone.map((r) => ({ display: r.name, category: aisleOf(r) }))}
        onCancel={() => setPicking(false)}
        onPick={(id, name) => {
          setPicking(false);
          save({ id, name });
        }}
      />
    </RecipePage>
  );
}

function Jar({
  name,
  category,
  w,
  empty,
  onPress,
}: {
  name: string;
  category: ItemCategory;
  w: number;
  empty: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const drain = useSharedValue(empty ? 1 : 0);
  useEffect(() => {
    drain.value = withTiming(empty ? 1 : 0, { duration: DURATION.travel });
  }, [drain, empty]);
  const fade = useAnimatedStyle(() => ({ opacity: 1 - drain.value * 0.68 }));
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: empty }}
      accessibilityLabel={`${name}, ${t('status.usedUp')}`}
      style={[styles.jar, { width: w }]}
    >
      <GlassJar category={category} w={w * 0.82} h={w * 0.86} lid={11} from={0.82} to={0.06} drain={drain}>
        <Animated.View style={fade}>
          <ItemEmoji name={name} category={category} size={w * 0.36} />
        </Animated.View>
      </GlassJar>
      <Text style={[type.sub, styles.name, { color: colors.ink }]} numberOfLines={2}>
        {name}
      </Text>
      <Text style={[type.sub, { color: empty ? colors.warn : colors.muted, fontWeight: empty ? '700' : '400' }]}>
        {empty ? t('status.usedUp') : t('recipes.someLeft')}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1, minWidth: 0 },
  page: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  under: { marginTop: 4 },
  shelf: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: spacing.lg },
  jar: { alignItems: 'center' },
  name: { fontWeight: '600', marginTop: 6, textAlign: 'center' },
  buy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.lg,
    padding: spacing.md,
    paddingHorizontal: spacing.lg,
  },
});
