import type { ItemCategory } from '@korb/shared';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import { mixHex } from '@/lib/color-mix';
import { GROUP_COLORS, groupLabel, groupTint, type DisplayGroup } from '@/lib/nutrition';
import { useT } from '@/store/locale';
import { spacing, type, useTheme } from '@/theme';

/** One product on a shelf, and what its label says. */
export interface ShelfGood {
  key: string;
  name: string;
  category: ItemCategory;
  /** Under the name: an amount, or when it was last bought. */
  note: string | null;
}

/** Tall enough for a jar with its lid, and for a loose product to breathe. */
const STAND = 66;
const LEDGE = 8;

/** How many products stand side by side. Two on the smallest phones: names. */
export const shelfColumns = (width: number) =>
  Math.max(2, Math.min(6, Math.floor((width - spacing.lg * 2) / 108)));

/**
 * One board of a shelf, with the products standing on it and a label hanging
 * off the edge under each, the way a shop does it.
 *
 * The board is the food group's colour, the same one its slice of the bar has,
 * so the picture at the top and the shelves under it are one legend.
 */
export function FoodShelf({
  group,
  goods,
  columns,
  width,
  stand,
  onPress,
}: {
  group: DisplayGroup;
  goods: ShelfGood[];
  columns: number;
  /** Of the board. */
  width: number;
  /** What stands on it. Left out, the product itself. */
  stand?: (good: ShelfGood) => ReactNode;
  onPress: (good: ShelfGood) => void;
}) {
  const { colors } = useTheme();
  const board = GROUP_COLORS[group];
  const slot = (width - spacing.sm * (columns - 1)) / columns;

  return (
    <View>
      <View style={[styles.board, { backgroundColor: board }]}>
        <View style={[styles.edge, { backgroundColor: mixHex(board, '#000000', 0.78) }]} />
      </View>
      <View style={styles.row}>
        {goods.map((good) => {
          // A label is a third of a phone wide, and a word that does not fit is
          // broken in the middle: "Rinderhackflei-sch". The longest one decides.
          const longest = Math.max(1, ...good.name.split(/[\s-]+/).map((w) => w.length));
          const fontSize = Math.max(10, Math.min(13, (slot - 14) / (longest * 0.58)));
          return (
            <Pressable
              key={good.key}
              onPress={() => onPress(good)}
              accessibilityRole="button"
              accessibilityLabel={good.note ? `${good.name}, ${good.note}` : good.name}
              style={{ width: slot }}
            >
              <View style={styles.stand}>
                {stand ? stand(good) : <ItemEmoji name={good.name} category={good.category} size={48} />}
              </View>
              <View style={[styles.tag, { backgroundColor: colors.surface }]}>
                <Text
                  style={[type.label, styles.centred, { color: colors.ink, fontSize, lineHeight: fontSize + 4 }]}
                  numberOfLines={3}
                >
                  {good.name}
                </Text>
                {good.note ? (
                  <Text style={[styles.note, { color: colors.muted }]} numberOfLines={2}>
                    {good.note}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** The sign over a food group's shelves: its name, and its share of the whole. */
export function ShelfSign({ group, share }: { group: DisplayGroup; share: number }) {
  const { scheme } = useTheme();
  const t = useT();
  const tint = groupTint(group, scheme);
  return (
    <View style={[styles.sign, { backgroundColor: tint.bg }]}>
      <Text accessibilityRole="header" style={[type.h3, { color: tint.fg }]}>
        {groupLabel(group, t)} {Math.round(share * 100)}%
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Behind the products and under their feet, so the row is laid over it.
  board: { position: 'absolute', left: 0, right: 0, top: STAND, height: LEDGE, borderRadius: 3, overflow: 'hidden' },
  edge: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3 },
  row: { flexDirection: 'row', gap: spacing.sm },
  stand: { height: STAND, alignItems: 'center', justifyContent: 'flex-end' },
  tag: {
    marginTop: LEDGE,
    marginHorizontal: 2,
    paddingHorizontal: 5,
    paddingTop: 5,
    paddingBottom: 6,
    borderBottomLeftRadius: 9,
    borderBottomRightRadius: 9,
    alignItems: 'center',
  },
  centred: { textAlign: 'center' },
  note: { fontSize: 11.5, lineHeight: 15, textAlign: 'center' },
  sign: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: spacing.md, paddingVertical: 3 },
});
