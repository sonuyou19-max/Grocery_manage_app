import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { BasketIcon } from '@/components/basket-icon';
import { Pressable } from '@/components/pressable';
import { haptics } from '@/lib/haptics';
import { pileOf } from '@/lib/list-status';
import { listTint } from '@/lib/list-tint';
import { useT } from '@/store/locale';
import type { List } from '@/store/groceries';
import { DURATION } from '@/lib/motion';
import { radii, spacing, type, useTheme } from '@/theme';

/** Fixed row height so drag math maps 1:1 to indices. */
const ROW_HEIGHT = 76;
const ROW_GAP = spacing.sm;
const STEP = ROW_HEIGHT + ROW_GAP;

type Positions = Record<string, number>;

interface EditListProps {
  lists: List[];
  onDelete: (id: string) => void;
  onReorder: (orderedIds: string[]) => void;
  onRename: (list: List) => void;
}

const toPositions = (lists: List[]): Positions =>
  Object.fromEntries(lists.map((l, i) => [l.id, i]));

/**
 * Edit mode for Your Lists: the same baskets, laid on their side.
 *
 * Each row keeps its list's own colour and its own basket, so going into edit
 * mode does not turn five things you know by sight into five white boxes you
 * have to read. They hold still. Nothing on the row is red either: deleting a
 * list asks first, and the weight belongs in the question.
 *
 * Dragging a row's handle moves it up/down and the row it passes over slides
 * into the vacated slot immediately (live swap), so the exchange is always
 * visible and nothing waits for the drop. For somebody using a screen reader
 * the handle is an adjustable control, and swiping up or down moves the list.
 */
export function EditList({ lists, onDelete, onReorder, onRename }: EditListProps) {
  const positions = useSharedValue<Positions>(toPositions(lists));

  // Keep the animated position map in sync when lists change (add/delete/commit).
  const ids = lists.map((l) => l.id).join(',');
  useEffect(() => {
    positions.value = toPositions(lists);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (current: Positions) => {
    const ordered = [...lists].sort((a, b) => (current[a.id] ?? 0) - (current[b.id] ?? 0));
    onReorder(ordered.map((l) => l.id));
  };

  /** One place up or down, for the handle's screen-reader actions. */
  const nudge = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= lists.length) return;
    const order = lists.map((l) => l.id);
    [order[index], order[to]] = [order[to]!, order[index]!];
    onReorder(order);
  };

  return (
    <View style={{ height: lists.length * STEP - ROW_GAP }}>
      {lists.map((list, index) => (
        <Row
          key={list.id}
          list={list}
          positions={positions}
          count={lists.length}
          index={index}
          onCommit={commit}
          onNudge={nudge}
          onDelete={onDelete}
          onRename={onRename}
        />
      ))}
    </View>
  );
}

interface RowProps {
  list: List;
  positions: SharedValue<Positions>;
  count: number;
  index: number;
  onCommit: (positions: Positions) => void;
  onNudge: (index: number, by: -1 | 1) => void;
  onDelete: (id: string) => void;
  onRename: (list: List) => void;
}

function Row({ list, positions, count, index, onCommit, onNudge, onDelete, onRename }: RowProps) {
  const { colors, scheme } = useTheme();
  const t = useT();
  const id = list.id;

  const dragging = useSharedValue(false);
  const dragY = useSharedValue(0);
  const startY = useSharedValue(0);

  // Deleting a list unmounts its row, and nothing may still be driving it then.
  useEffect(
    () => () => {
      cancelAnimation(dragging);
      cancelAnimation(dragY);
    },
    [dragging, dragY],
  );

  const pan = Gesture.Pan()
    .activateAfterLongPress(100)
    .onStart(() => {
      dragging.value = true;
      startY.value = (positions.value[id] ?? 0) * STEP;
      dragY.value = startY.value;
      runOnJS(haptics.tick)(); // picked up a card
    })
    .onUpdate((e) => {
      dragY.value = startY.value + e.translationY;

      // Live swap: when the dragged row crosses a slot boundary, move the
      // occupant of that slot into our old slot right away.
      const newIndex = Math.min(
        Math.max(Math.round(dragY.value / STEP), 0),
        count - 1,
      );
      const oldIndex = positions.value[id] ?? 0;
      if (newIndex !== oldIndex) {
        const next: Positions = { ...positions.value };
        for (const key in next) {
          if (key !== id && next[key] === newIndex) {
            next[key] = oldIndex;
            break;
          }
        }
        next[id] = newIndex;
        positions.value = next;
        runOnJS(haptics.snap)(); // snapped into a new slot
      }
    })
    .onEnd(() => {
      dragging.value = false;
      runOnJS(onCommit)(positions.value);
    })
    .onFinalize(() => {
      dragging.value = false;
    });

  const animStyle = useAnimatedStyle(() => {
    const slotY = (positions.value[id] ?? 0) * STEP;
    return {
      top: dragging.value ? dragY.value : withTiming(slotY, { duration: DURATION.settle }),
      zIndex: dragging.value ? 10 : 0,
      transform: [{ scale: withTiming(dragging.value ? 1.03 : 1, { duration: DURATION.settle }) }],
    };
  });

  const confirmDelete = () => {
    Alert.alert(t('lists.deleteTitle'), t('lists.deleteBody', { name: list.name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('lists.deleteConfirm'),
        style: 'destructive',
        onPress: () => onDelete(list.id),
      },
    ]);
  };

  return (
    <Animated.View style={[styles.rowWrap, animStyle]}>
      <View style={[styles.row, { backgroundColor: listTint(id, scheme).bg }]}>
        {/* Tapping the name renames it. Only reachable in edit mode, where the
            row no longer navigates into the list — so the tap has nothing to
            compete with, and the two other controls (delete, drag) keep their
            own hit areas beside it. The pencil is there because a tappable line
            of text with no affordance is one nobody taps. */}
        <Pressable
          onPress={() => onRename(list)}
          style={styles.body}
          accessibilityRole="button"
          accessibilityLabel={t('lists.renameA11y', { name: list.name })}
        >
          <BasketIcon listId={id} items={pileOf(list)} />
          <View style={styles.words}>
            <View style={styles.nameRow}>
              <Text style={[type.h3, { color: colors.ink }, styles.name]} numberOfLines={1}>
                {list.name}
              </Text>
              <Ionicons name="pencil" size={14} color={colors.muted} />
            </View>
            <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
              {t('lists.itemsCount', { count: list.items.length })}
            </Text>
          </View>
        </Pressable>

        <Pressable
          onPress={confirmDelete}
          style={styles.control}
          accessibilityRole="button"
          accessibilityLabel={t('lists.deleteA11y', { name: list.name })}
        >
          <Ionicons name="trash-outline" size={21} color={colors.muted} />
        </Pressable>

        <GestureDetector gesture={pan}>
          <View
            style={styles.control}
            collapsable={false}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={t('lists.moveA11y', { name: list.name })}
            accessibilityValue={{ text: `${index + 1}/${count}` }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) =>
              onNudge(index, e.nativeEvent.actionName === 'increment' ? -1 : 1)
            }
          >
            <Ionicons name="reorder-three" size={28} color={colors.ink} />
          </View>
        </GestureDetector>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  rowWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: ROW_HEIGHT,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.lg,
    paddingRight: spacing.xs,
  },
  body: {
    flex: 1,
    minWidth: 0,
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: spacing.md,
  },
  words: { flex: 1, minWidth: 0, gap: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  // Shrinks so a long list name truncates rather than pushing the pencil out.
  name: { flexShrink: 1 },
  control: {
    width: 44,
    height: ROW_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
