import type { ItemCategory } from '@korb/shared';
import { StyleSheet, View } from 'react-native';

import { ItemEmoji } from '@/components/item-emoji';
import { aisleTint } from '@/lib/aisle';
import type { StockTone } from '@/lib/pantry-intel';
import { useTheme } from '@/theme';

/**
 * An item's picture with its stock behind it: green while there is plenty,
 * yellow once it is running low. A tile at the front of a pantry row, a jar with
 * a lid on the shelves of app/food.
 *
 * Both used to have a falling level, so at nine tenths full there was a dark
 * strip above the colour. It was reported twice, once for each: "the item photos
 * are not completely fitting in the frame". Nobody saw a level, and how long
 * something lasts is in words beside it, so the colour goes to every edge.
 *
 * It is the tile's own background, never a second view laid inside it: that one
 * left a hairline down the side where the two did not quite meet.
 *
 * Yellow, never red, and a soft one: a pantry nobody has shopped for lately is a
 * whole screen of these.
 */
const SIZE = 46;

export function StockTile({
  tone,
  name,
  category,
  lid = false,
}: {
  tone: StockTone;
  name: string;
  category: ItemCategory;
  /** Standing on a shelf (components/food-shelf), as a jar. */
  lid?: boolean;
}) {
  const { colors, scheme } = useTheme();
  const aisle = aisleTint(category, scheme);
  // Nothing bought yet, nothing to report: the aisle's colour, as elsewhere.
  const fill =
    tone === 'learning'
      ? aisle.bg
      : tone === 'ok'
        ? colors.accent + '59'
        : colors.yolk + (scheme === 'dark' ? '40' : '59');

  return (
    <View style={styles.root} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {lid && <View style={[styles.lid, { backgroundColor: aisle.fg }]} />}
      <View style={[styles.tile, { backgroundColor: fill }]}>
        <ItemEmoji name={name} category={category} size={27} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: SIZE, alignItems: 'center' },
  lid: { width: SIZE - 10, height: 10, borderRadius: 4, marginBottom: -2, zIndex: 1 },
  tile: { width: SIZE, height: SIZE, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
