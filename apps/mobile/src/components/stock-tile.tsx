import type { ItemCategory } from '@korb/shared';
import { StyleSheet, View } from 'react-native';

import { ItemEmoji } from '@/components/item-emoji';
import { aisleTint } from '@/lib/aisle';
import type { StockTone } from '@/lib/pantry-intel';
import { useTheme } from '@/theme';

/**
 * The item's picture at the front of a pantry row: green while there is plenty,
 * yellow once it is running low.
 *
 * It used to be a small jar with a falling level, like the ones on the pantry
 * shelf (components/stock-jar). Those have a lid. Without one, at nine tenths
 * full, it was a picture with a dark strip above it, and it was reported as
 * exactly that: "the item photos are not completely fitting in the frame". The
 * words beside it say how many days are left, so nothing is lost by filling it.
 *
 * The colour is the tile's own background, never a second view laid inside it:
 * that one left a hairline down the side where the two did not quite meet.
 *
 * Yellow, never red, and a soft one: a pantry nobody has shopped for lately is a
 * whole screen of these.
 */
const SIZE = 46;

export function StockTile({ tone, name, category }: { tone: StockTone; name: string; category: ItemCategory }) {
  const { colors, scheme } = useTheme();
  // Nothing bought yet, nothing to report: the aisle's colour, as elsewhere.
  const fill =
    tone === 'learning'
      ? aisleTint(category, scheme).bg
      : tone === 'ok'
        ? colors.accent + '59'
        : colors.yolk + (scheme === 'dark' ? '40' : '59');

  return (
    <View
      style={[styles.tile, { backgroundColor: fill }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <ItemEmoji name={name} category={category} size={27} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { width: SIZE, height: SIZE, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
