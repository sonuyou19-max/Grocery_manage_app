import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { Pressable } from '@/components/pressable';
import { haptics } from '@/lib/haptics';
import { SPRING } from '@/lib/motion';
import { spacing, type, useTheme } from '@/theme';

export interface Segment<K extends string> {
  key: K;
  label: string;
  /** How many things are behind it. Omitted when the number is not the point. */
  count?: number;
}

/**
 * One of a few, side by side, with a pill that slides to the one you chose.
 *
 * This exists to replace stacks of collapsible sections. Three headings each
 * with their own chevron is three questions — is it open, what is in it, how far
 * down does it start — and this is one: which of these am I looking at.
 *
 * The pill is measured from the row rather than computed from the window, for
 * the reason the tab bar's is: it cannot then disagree with where the labels
 * actually are. Motion says "you moved from there to here" and the colour of the
 * label says which is chosen, so with Reduce Motion on nothing is lost.
 */
export function Segmented<K extends string>({
  segments,
  value,
  onChange,
}: {
  segments: Segment<K>[];
  value: K;
  onChange: (key: K) => void;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const slot = width / segments.length;
  const index = Math.max(0, segments.findIndex((s) => s.key === value));
  const at = useSharedValue(index);

  useEffect(() => {
    at.value = withSpring(index, SPRING.snappy);
  }, [at, index]);

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * slot }] }));

  return (
    <View style={[styles.track, { backgroundColor: colors.line + '80' }]} accessibilityRole="tablist">
      <View style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && (
          <Animated.View
            style={[styles.pill, { width: slot, backgroundColor: colors.ink }, pill]}
          />
        )}
        {segments.map((s) => {
          const on = s.key === value;
          const color = on ? colors.bg : colors.ink;
          return (
            <Pressable
              key={s.key}
              onPress={() => {
                if (on) return;
                haptics.tick();
                onChange(s.key);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={s.count == null ? s.label : `${s.label}, ${s.count}`}
              style={styles.segment}
            >
              {/* The number over the name, not beside it: a third of a phone is
                  not wide enough for both in German. */}
              {s.count != null && <Text style={[type.h3, { color }]}>{s.count}</Text>}
              <Text
                style={[styles.label, { color }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {s.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { borderRadius: 32, padding: 4 },
  row: { flexDirection: 'row' },
  pill: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: 28 },
  segment: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs + 2,
  },
  label: { fontSize: 14, fontWeight: '600' },
});
