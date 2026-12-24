import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated';

import { initials } from '@/components/member-avatars';
import { Pressable } from '@/components/pressable';
import { SPRING } from '@/lib/motion';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import { palette, spacing, type } from '@/theme';

/** How far one is turned as it is hung up, before it swings to rest. */
const SWING = 14;

/**
 * One person, on a tag tied to the basket.
 *
 * Paper in both schemes, with the person's own colour and initials at the end it
 * hangs by: the same circle that stands for them on a list. `order` is where it
 * comes in the row, which leans it one way or the other and lets it swing in
 * after the one before.
 */
export function NameTag({
  name,
  suffix,
  color,
  note,
  order = 0,
  onRemove,
  removeLabel,
}: {
  name: string;
  /** After the name, and no part of it: "(you)". */
  suffix?: string;
  color: string;
  note?: string;
  order?: number;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const still = useReducedMotion();
  const lean = [-2, 1.4, -1.2, 2.2][order % 4];
  const turn = useSharedValue(still ? lean : lean + (order % 2 ? SWING : -SWING));
  useEffect(() => {
    turn.value = withDelay(Math.min(order, 8) * 45, withSpring(lean, SPRING.drop));
    return () => cancelAnimation(turn);
  }, [turn, lean, order]);
  const hung = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));

  return (
    <Animated.View style={[styles.tag, hung]}>
      <View style={[styles.head, { backgroundColor: color }]}>
        <Text style={styles.initials} maxFontSizeMultiplier={1.2}>
          {initials(name)}
        </Text>
      </View>
      <View style={styles.words}>
        <Text style={[type.body, { color: PRINT }]} numberOfLines={1}>
          {suffix ? `${name} ${suffix}` : name}
        </Text>
        {note != null && (
          <Text style={[type.label, { color: FAINT }]} numberOfLines={1}>
            {note}
          </Text>
        )}
      </View>
      {onRemove && (
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={removeLabel}
          hitSlop={{ top: 8, bottom: 8, right: 8 }}
          style={styles.remove}
        >
          <Ionicons name="close" size={16} color={FAINT} />
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tag: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 40,
    maxWidth: '100%',
    borderRadius: 8,
    borderTopLeftRadius: 20,
    borderBottomLeftRadius: 20,
    backgroundColor: PAPER,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.light.line,
    // It hangs by the coloured end, so that is what it turns about.
    transformOrigin: 'left center',
  },
  head: {
    width: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 20,
    borderBottomLeftRadius: 20,
  },
  initials: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  words: { flexShrink: 1, minWidth: 0, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: 5 },
  remove: { width: 36, marginLeft: -spacing.sm, alignItems: 'center', justifyContent: 'center' },
});
