import type { ItemCategory } from '@korb/shared';
import { StyleSheet, View } from 'react-native';

import { ItemEmoji } from '@/components/item-emoji';
import { DUE_MARK, type StockGeometry } from '@/lib/pantry-intel';
import { aisleTint } from '@/lib/aisle';
import { useTheme } from '@/theme';

/**
 * How much is left, as a jar with that much in it.
 *
 * ---------------------------------------------------------------------------
 * What this replaces, and why
 * ---------------------------------------------------------------------------
 *
 * The pantry row used to end in a gauge: a neutral track one and a half
 * intervals long, a washed fill, a saturated marker, and a tick under it for
 * "due". It was an honest instrument and it needed a page of comment to explain,
 * which is a fair sign that nobody standing in a kitchen was reading it as
 * intended. Before that it was a coloured bar, and the wall of red was reported
 * in as many words as "the red colour is bothering me". The row has a plain tile
 * now (components/stock-tile); the jar stands on the shelves of app/food, where
 * it has a lid. Without the lid nobody could tell it was one.
 *
 * The question a pantry answers is "how much have we got", and everybody already
 * knows how to read that off a jar: full when you have just been shopping,
 * draining from the top, empty on the day it comes due.
 *
 * ---------------------------------------------------------------------------
 * What it deliberately does not say
 * ---------------------------------------------------------------------------
 *
 * How LATE something is. An empty jar is empty; a fortnight over and a day over
 * look the same here, and the words beside it carry the difference. That is one
 * reading fewer than the old gauge had, traded for one anybody can take in while
 * scrolling.
 *
 * And it is never red. The contents are green while there is plenty and shelf
 * yellow when there is not; an overdue item has nothing in it to colour.
 *
 * Level comes straight from stockGeometry, the same reading statusLabel's words
 * agree with, so a jar can never be half full beside "Due now".
 */
const SIZE = 46;
/** A sliver under everything, so "nearly out" is not drawn as "out". */
const MIN_LEVEL = 0.1;

export function StockJar({
  geo,
  name,
  category,
}: {
  geo: StockGeometry;
  name: string;
  category: ItemCategory;
}) {
  const { colors, scheme } = useTheme();
  const aisle = aisleTint(category, scheme);

  // No purchases, no reading: a full jar in the aisle's own colour, which is
  // what the item's tile looks like everywhere that is not measuring anything.
  const learning = geo.position == null;
  const left = geo.position == null ? 1 : 1 - Math.min(geo.position / DUE_MARK, 1);
  const level = left <= 0 ? 0 : Math.max(left, MIN_LEVEL);
  const contents = learning ? aisle.bg : geo.tone === 'ok' ? colors.accent + '59' : colors.yolk;

  return (
    <View style={styles.root} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.lid, { backgroundColor: aisle.fg }]} />
      <View style={[styles.glass, { backgroundColor: colors.bg, borderColor: colors.line }]}>
        <View style={[styles.contents, { height: `${level * 100}%`, backgroundColor: contents }]} />
        <ItemEmoji name={name} category={category} size={23} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: SIZE, alignItems: 'center' },
  glass: {
    width: SIZE,
    height: SIZE,
    borderRadius: 13,
    borderWidth: 1.5,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lid: { width: SIZE - 10, height: 10, borderRadius: 4, marginBottom: -2, zIndex: 1 },
  // A little past the glass, which clips it: flush, a hairline showed at the sides.
  contents: { position: 'absolute', left: -1, right: -1, bottom: -1 },
});
