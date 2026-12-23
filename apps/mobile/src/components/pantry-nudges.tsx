import type { ItemCategory } from '@korb/shared';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import { StockJar } from '@/components/stock-jar';
import type { StockGeometry } from '@/lib/pantry-intel';
import { useT } from '@/store/locale';
import { radii, spacing, type, useTheme } from '@/theme';

/**
 * The two things the pantry has to say on Home: check it, or shop for it.
 *
 * ---------------------------------------------------------------------------
 * A pair, in one place
 * ---------------------------------------------------------------------------
 *
 * They have been two outlined cards above the lists, as loud as a list and
 * pushing the first one halfway down the screen; and then a panel of two rows
 * wedged between the first basket and the rest, which was reported as oddly
 * placed and was. It cut the baskets in half with something that is not a
 * basket.
 *
 * So the baskets stay together and these stand side by side, small, each drawn
 * as the thing it is about: jars off the pantry shelf that have run out, and the
 * shopping note that would come of it. They hold real items, so the picture
 * already answers "is this worth opening".
 */
interface NudgeItem {
  key: string;
  display: string;
  category: ItemCategory;
}

/** What "due" looks like: nothing left in it. */
const EMPTY: StockGeometry = { tone: 'crit', position: 1, progress: 1, overdue: true };

export function PantryNudges({
  items,
  onCheck,
  onBuild,
  stacked,
}: {
  items: readonly NudgeItem[];
  onCheck: () => void;
  onBuild: () => void;
  /** Large text: half a phone is not enough for the words, so one above the other. */
  stacked: boolean;
}) {
  const t = useT();
  const count = items.length;
  return (
    <View style={[styles.pair, stacked && styles.stacked]}>
      <Nudge
        title={t('lists.vibeTitle')}
        detail={t('lists.vibeReview', { count })}
        onPress={onCheck}
        stacked={stacked}
      >
        {items.slice(0, 3).map((it, i) => (
          <View key={it.key} style={i > 0 && styles.overlap}>
            <StockJar geo={EMPTY} name={it.display} category={it.category} />
          </View>
        ))}
      </Nudge>
      <Nudge
        title={t('lists.buildWeekly')}
        detail={t('lists.itemsCount', { count })}
        onPress={onBuild}
        stacked={stacked}
      >
        <Note items={items.slice(0, 3)} />
      </Nudge>
    </View>
  );
}

function Nudge({
  title,
  detail,
  onPress,
  stacked,
  children,
}: {
  title: string;
  detail: string;
  onPress: () => void;
  stacked: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}`}
      style={[styles.nudge, !stacked && styles.half, { backgroundColor: colors.surface }]}
    >
      <View style={styles.object}>{children}</View>
      <View>
        <Text style={[type.body, { color: colors.ink }]}>{title}</Text>
        <Text style={[type.sub, { color: colors.muted }]}>{detail}</Text>
      </View>
    </Pressable>
  );
}

/** A shopping note with the first few things already written on it. */
function Note({ items }: { items: readonly NudgeItem[] }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.note, { backgroundColor: colors.yolk }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {items.map((it) => (
        <ItemEmoji key={it.key} name={it.display} category={it.category} size={20} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: spacing.md },
  stacked: { flexDirection: 'column' },
  // Side by side only. Stacked, there is no height to take a share of, and a
  // flex of 1 would fold each card up to nothing.
  half: { flex: 1 },
  nudge: {
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.md,
  },
  object: { flexDirection: 'row', alignItems: 'center', height: 46 },
  overlap: { marginLeft: -10 },
  note: {
    flexDirection: 'row',
    gap: spacing.xs,
    height: 40,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: 6,
    transform: [{ rotate: '-3deg' }],
  },
});
