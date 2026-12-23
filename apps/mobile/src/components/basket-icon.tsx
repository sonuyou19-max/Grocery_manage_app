import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { ItemEmoji } from '@/components/item-emoji';
import type { BasketItem } from '@/components/basket';
import { basketTint } from '@/lib/list-tint';
import { useTheme } from '@/theme';

/**
 * A list's basket, at the size of an icon.
 *
 * The same colour and the same few things sticking out of it as the big one on
 * Home, so choosing where something goes is choosing between baskets you already
 * know rather than between five identical grey list icons.
 *
 * A picture and nothing else: no springs, no shared values. These are drawn a
 * handful at a time in a sheet that has to open the moment you ask for it.
 */
const W = 52;
const RIM = 7;
const BODY = 23;
const GLYPH = 17;

export function BasketIcon({ listId, items }: { listId: string; items: readonly BasketItem[] }) {
  const { scheme } = useTheme();
  const tint = basketTint(listId, scheme);
  return (
    <View
      style={styles.root}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={W} height={20} style={styles.handle}>
        <Path d="M 9 20 C 10 3, 13 3, 18 3 L 34 3 C 39 3, 42 3, 43 20" stroke={tint.rim} strokeWidth={3} fill="none" />
      </Svg>
      <View style={styles.pile}>
        {items.slice(0, 3).map((it) => (
          <View key={it.key} style={styles.glyph}>
            <ItemEmoji name={it.name} category={it.category} size={GLYPH} />
          </View>
        ))}
      </View>
      <View style={[styles.rim, { backgroundColor: tint.rim }]} />
      <View style={[styles.body, { backgroundColor: tint.front }]}>
        <Svg width={W - 6} height={12}>
          {[8, 18, 28].map((x) => (
            <Rect key={x} x={x + 2} y={6} width={6} height={6} rx={2} fill={tint.slot} />
          ))}
        </Svg>
      </View>
    </View>
  );
}

/** The one that does not exist yet: the outline of a basket, with a plus in it. */
export function NewBasketIcon() {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.root, styles.centre]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={[styles.empty, { borderColor: colors.accent }]}>
        <Ionicons name="add" size={20} color={colors.accent} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: W, height: 20 + BODY + RIM / 2, justifyContent: 'flex-end' },
  // No handle or pile above it, so it is centred on the words beside it.
  centre: { justifyContent: 'center' },
  handle: { position: 'absolute', top: 0, left: 0 },
  // Bottom of the glyphs tucked behind the rim, which is drawn after them.
  pile: { flexDirection: 'row', justifyContent: 'center', marginBottom: -7 },
  glyph: { width: 14, alignItems: 'center' },
  rim: { height: RIM, borderRadius: RIM / 2, zIndex: 1 },
  body: {
    height: BODY,
    marginTop: -RIM / 2,
    marginHorizontal: 3,
    borderBottomLeftRadius: 9,
    borderBottomRightRadius: 9,
  },
  empty: {
    height: BODY + 8,
    marginHorizontal: 3,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
