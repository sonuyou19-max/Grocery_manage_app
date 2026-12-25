import { Ionicons } from '@expo/vector-icons';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BalanceBar } from '@/components/balance-bar';
import { EmptyState } from '@/components/empty-state';
import { FoodShelf, shelfColumns, ShelfSign, type ShelfGood } from '@/components/food-shelf';
import { MeshBackground } from '@/components/mesh-background';
import { Pressable } from '@/components/pressable';
import { PurchaseLedger } from '@/components/purchase-ledger';
import { Safe } from '@/components/safe';
import { Segmented } from '@/components/segmented';
import { StockTile } from '@/components/stock-tile';
import { cascade } from '@/lib/cascade';
import { haptics } from '@/lib/haptics';
import { useGoBack } from '@/lib/navigate';
import { basketBalance, basketItems, foodGroupOf, type DisplayGroup } from '@/lib/nutrition';
import { hasStopped, lastBoughtLabel, normalizeKey, stockTone } from '@/lib/pantry-intel';
import { usePlusGate } from '@/lib/plus-gate';
import { useGroceries } from '@/store/groceries';
import { useLocale } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';
import { spacing, type, useTheme } from '@/theme';

type Of = 'basket' | 'pantry';

/**
 * What is in the basket, and what is in the pantry, on shelves by food group.
 *
 * These were two pages with one question, "what is in there, grouped by kind?",
 * and one layout copied from the other. Now it is one page with a switch, so
 * the two can be held against each other: what the household has, and what it is
 * about to buy.
 *
 * ---------------------------------------------------------------------------
 * Why the shelves come from the slices
 * ---------------------------------------------------------------------------
 *
 * The sections walk `slices`, the very array the bar is drawn from, so the
 * shelves are in the bar's order and nothing the bar does not count can stand
 * on one. It counts FOOD only: washing-up liquid is in the basket and not in
 * this breakdown, and a shelf with a percentage over it would claim otherwise.
 *
 * ---------------------------------------------------------------------------
 * What differs between the two
 * ---------------------------------------------------------------------------
 *
 * The basket is rows on lists: loose products with their amount, and a tap goes
 * to the list. The pantry is what the household buys, one entry a thing: the
 * jars of the Pantry tab, as full as they are there, and a tap opens what was
 * paid. Items nobody buys any more are left out, as they are on the card.
 *
 * The pantry half is Plus. Without it this is the basket's page and no switch:
 * the Insights tab makes the offer once, at its foot.
 */
export default function FoodScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const { t, amount: amountOf } = useLocale();
  const { lists } = useGroceries();
  const { stats, purchases } = usePantryIntel();
  const { locked } = usePlusGate();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const params = useLocalSearchParams<{ of?: string }>();
  const [of, setOf] = useState<Of>(params.of === 'pantry' ? 'pantry' : 'basket');
  const [ledgerFor, setLedgerFor] = useState<ShelfGood | null>(null);

  const now = Date.now();
  const width = windowWidth - spacing.lg * 2;
  const columns = shelfColumns(windowWidth);

  // The same calls the two cards make, on the same input, so the bar here and
  // the chart there cannot disagree.
  const basket = useMemo(() => basketItems(lists), [lists]);
  const inBasket = useMemo(() => basketBalance(basket), [basket]);
  const pantry = useMemo(
    () =>
      Object.values(stats)
        .filter((s) => !hasStopped(s))
        // Most recently bought first: the part of the pantry that is live.
        .sort((a, b) => b.lastPurchasedAt - a.lastPurchasedAt),
    [stats],
  );
  const inPantry = useMemo(
    () => basketBalance(pantry.map((s) => ({ name: s.display, category: s.category }))),
    [pantry],
  );
  const { slices, total } = of === 'basket' ? inBasket : inPantry;

  /** Which list a product is on, for the tap. The first, if it is on several. */
  const listOf = useMemo(() => {
    const at = new Map<string, string>();
    for (const list of lists) {
      for (const item of list.items) {
        const key = normalizeKey(item.name);
        if (!item.checked && !at.has(key)) at.set(key, list.id);
      }
    }
    return at;
  }, [lists]);

  const sections = useMemo(() => {
    const byGroup = new Map<DisplayGroup, ShelfGood[]>();
    const put = (good: ShelfGood) => {
      const group = foodGroupOf(good.name, good.category);
      if (!group) return;
      const shelf = byGroup.get(group);
      if (!shelf) byGroup.set(group, [good]);
      else {
        // Milk on two lists is one milk on the shelf, with both amounts.
        const same = shelf.find((g) => g.key === good.key);
        if (same) same.note = [same.note, good.note].filter(Boolean).join(' + ') || null;
        else shelf.push(good);
      }
    };
    if (of === 'basket') {
      for (const it of basket) {
        put({
          key: normalizeKey(it.name),
          name: it.name,
          category: it.category,
          note: amountOf(it.quantity, it.unit) || null,
        });
      }
    } else {
      for (const s of pantry) {
        put({ key: s.key, name: s.display, category: s.category, note: lastBoughtLabel(s.lastPurchasedAt, now, t) });
      }
    }
    // A row is a board. `order` runs down the whole page, so the shelves are
    // stocked once from top to bottom and not once per group.
    let order = 0;
    return slices.map((s) => {
      const goods = byGroup.get(s.group) ?? [];
      const data: { key: string; order: number; goods: ShelfGood[] }[] = [];
      for (let i = 0; i < goods.length; i += columns) {
        data.push({ key: goods[i].key, order: order++, goods: goods.slice(i, i + columns) });
      }
      return { group: s.group, share: s.fraction, data };
    });
    // `now` only words "3 days ago"; it must not restock the shelves each frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [of, basket, pantry, slices, columns, amountOf, t]);

  // Its card is hidden without Plus, so only a stale link gets here.
  if (locked && of === 'pantry') return <Redirect href="/(tabs)/insights" />;

  const open = (good: ShelfGood) => {
    haptics.tick();
    if (of === 'pantry') {
      setLedgerFor(good);
      return;
    }
    const id = listOf.get(good.key);
    if (id) router.push({ pathname: '/list/[id]', params: { id } });
  };

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => goBack()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
          >
            <Ionicons name="chevron-back" size={26} color={colors.ink} />
          </Pressable>
          <View style={styles.grow}>
            <Text style={[type.h2, { color: colors.ink }]}>
              {locked ? t('insights.basketTitle') : t('food.title')}
            </Text>
            {locked && (
              <Text style={[type.sub, { color: colors.muted }]}>
                {t('insights.basketHint', { count: total })}
              </Text>
            )}
          </View>
        </View>

        {!locked && (
          <View style={styles.switch}>
            <Segmented<Of>
              segments={[
                { key: 'basket', label: t('food.basket'), count: inBasket.total },
                { key: 'pantry', label: t('tabs.pantry'), count: inPantry.total },
              ]}
              value={of}
              onChange={setOf}
            />
          </View>
        )}

        {total === 0 ? (
          <EmptyState
            icon={of === 'basket' ? 'nutrition-outline' : 'file-tray-full-outline'}
            title={t(of === 'basket' ? 'basket.emptyTitle' : 'pantryMix.emptyTitle')}
            body={t(of === 'basket' ? 'basket.emptyBody' : 'pantryMix.emptyBody')}
          />
        ) : (
          <SectionList
            // Another set of shelves: from the top, and stocked afresh.
            key={of}
            sections={sections}
            keyExtractor={(row) => row.key}
            stickySectionHeadersEnabled
            // No rail beside the shelves; the rest of the app shows one.
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xxl }]}
            ListHeaderComponent={
              <View style={styles.summary}>
                <BalanceBar slices={slices} />
              </View>
            }
            ListFooterComponent={
              <Text style={[type.sub, styles.foot, { color: colors.muted }]}>{t('insights.basketNote')}</Text>
            }
            renderSectionHeader={({ section }) => (
              // Solid, in the page's own colour: through glass the last sign
              // showed behind this one, as a second and wrong percentage.
              <View style={[styles.sectionHead, { backgroundColor: colors.bg }]}>
                <ShelfSign group={section.group} share={section.share} />
              </View>
            )}
            renderItem={({ item: row, section }) => (
              <Animated.View entering={cascade(row.order)} style={styles.shelf}>
                <FoodShelf
                  group={section.group}
                  goods={row.goods}
                  columns={columns}
                  width={width}
                  onPress={open}
                  stand={
                    of === 'pantry'
                      ? (good) =>
                          stats[good.key] ? (
                            <StockTile
                              tone={stockTone(stats[good.key], now)}
                              name={good.name}
                              category={good.category}
                              lid
                            />
                          ) : null
                      : undefined
                  }
                />
              </Animated.View>
            )}
          />
        )}
      </Safe>

      <PurchaseLedger
        name={ledgerFor?.name ?? null}
        category={ledgerFor?.category ?? 'other'}
        purchases={purchases}
        onClose={() => setLedgerFor(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1, backgroundColor: 'transparent' },
  grow: { flex: 1, minWidth: 0 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  switch: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  list: { paddingHorizontal: spacing.lg },
  summary: { paddingBottom: spacing.lg },
  sectionHead: {
    paddingVertical: spacing.sm,
    // Out through the list's own padding, so the strip reaches both edges and
    // nothing slides past it in the margins.
    marginHorizontal: -spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  shelf: { paddingTop: spacing.sm, paddingBottom: spacing.lg },
  foot: { paddingTop: spacing.md, textAlign: 'center' },
});
