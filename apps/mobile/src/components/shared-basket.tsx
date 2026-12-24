import { useMemo, type PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';

import { Basket, type BasketItem } from '@/components/basket';
import { shelfFor } from '@/lib/first-run';
import { BASKETS } from '@/lib/list-tint';
import { normalizeKey } from '@/lib/pantry-intel';
import { useGroceries } from '@/store/groceries';
import { useLocale } from '@/store/locale';
import { spacing, useTheme } from '@/theme';

const MOST = 14;

/**
 * A household, as the one basket everybody in it shops into. In Korb green, since
 * it is no list in particular.
 *
 * What is in it is what its lists still need. With nothing to show, or for a
 * household whose lists are not the ones loaded, it holds a few everyday things.
 */
export function SharedBasket({
  own,
  width,
  size,
  children,
}: PropsWithChildren<{
  /** Whether the lists on this phone are this household's. */
  own: boolean;
  width: number;
  size: number;
}>) {
  const { scheme } = useTheme();
  const { lists } = useGroceries();
  const { t, region } = useLocale();

  const items = useMemo<BasketItem[]>(() => {
    const seen = new Set<string>();
    const needed: BasketItem[] = [];
    for (const item of own ? lists.flatMap((l) => l.items) : []) {
      const key = normalizeKey(item.name);
      if (item.checked || !key || seen.has(key)) continue;
      seen.add(key);
      needed.push({ key, name: item.name, category: item.category });
      if (needed.length === MOST) break;
    }
    if (needed.length > 0) return needed;
    return shelfFor(region)
      .slice(0, 7)
      .map((g) => ({ key: g.slug, name: t(`firstRun.goods.${g.slug}`), category: g.category }));
  }, [own, lists, region, t]);

  return (
    <Basket items={items} tint={BASKETS[scheme][0]} width={width} size={size}>
      <View style={styles.front}>{children}</View>
    </Basket>
  );
}

const styles = StyleSheet.create({
  front: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.lg + spacing.xs, gap: spacing.md },
});
