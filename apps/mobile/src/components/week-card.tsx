import type { ItemCategory } from '@korb/shared';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * The one thing the pantry has to say on Home: here is this week's list.
 *
 * ---------------------------------------------------------------------------
 * One card, not two
 * ---------------------------------------------------------------------------
 *
 * There were two, side by side: a Vibe Check that went through what is running
 * low a card at a time, and this list. Both were drawn from the same items, so
 * they always carried the same number and the same three pictures, and somebody
 * had to pick between them without being told what the difference was. There
 * hardly is one. Going through them one at a time is a way of answering the
 * list, so it lives inside the list now (see weekly-list-sheet).
 *
 * The note holds real items, so the picture already answers "is this worth
 * opening".
 */
interface WeekItem {
  key: string;
  display: string;
  category: ItemCategory;
}

export function WeekCard({
  items,
  onPress,
  stacked,
}: {
  items: readonly WeekItem[];
  onPress: () => void;
  /** Large text: the words need the full width, so the note goes above them. */
  stacked: boolean;
}) {
  const { colors } = useTheme();
  const t = useT();
  const title = t('lists.buildWeekly');
  const detail = t('lists.mightNeed', { count: items.length });
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}`}
      style={[styles.card, stacked && styles.stacked, { backgroundColor: colors.surface }]}
    >
      <View
        style={[styles.note, stacked && styles.strip, { backgroundColor: colors.yolk }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {items.slice(0, 4).map((it) => (
          <ItemEmoji key={it.key} name={it.display} category={it.category} size={20} />
        ))}
      </View>
      <View style={!stacked && styles.words}>
        <Text style={[type.h3, { color: colors.ink }]}>{title}</Text>
        <Text style={[type.sub, { color: colors.muted }]}>{detail}</Text>
      </View>
      {!stacked && <Ionicons name="chevron-forward" size={20} color={colors.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  stacked: { flexDirection: 'column', alignItems: 'flex-start' },
  words: { flex: 1, minWidth: 0 },
  // A square of paper with the first few things already on it, two to a line.
  note: {
    width: 68,
    height: 68,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'center',
    justifyContent: 'center',
    rowGap: 2,
    borderRadius: 6,
    transform: [{ rotate: '-4deg' }],
  },
  // The pictures grow with the text, so the paper is as big as they need.
  strip: {
    width: 'auto',
    height: 'auto',
    minHeight: 68,
    flexWrap: 'nowrap',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    transform: [{ rotate: '-2deg' }],
  },
});
