import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { Pressable } from '@/components/pressable';
import { SPRING } from '@/lib/motion';
import { useT } from '@/store/locale';
import { radii, spacing, useTheme } from '@/theme';

/**
 * A search field that grows out of the button that opened it.
 *
 * It exists only while somebody is searching. A permanent field under the title
 * is a second heading on a screen people mostly come to read, and it stands in
 * front of the content on every visit for the sake of the few that need it.
 *
 * It grows leftwards from the right-hand edge because that is where the
 * magnifying glass was: the thing you pressed becomes the thing you type into.
 *
 * What grows is a window onto the field. The field itself is its full width from
 * the first frame and as tall as the pill: laid out again on every step of the
 * animation, and left to choose its own height, it settled one line high and
 * drew its text off the bottom of that line.
 */
export function SearchReveal({
  value,
  placeholder,
  onChangeText,
  onClose,
}: {
  value: string;
  placeholder: string;
  onChangeText: (text: string) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const open = useSharedValue(reduced ? 1 : 0.15);

  useEffect(() => {
    if (!reduced) open.value = withSpring(1, SPRING.snappy);
  }, [open, reduced]);

  const grow = useAnimatedStyle(() => ({ width: `${Math.min(open.value, 1) * 100}%` }));

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.window, { backgroundColor: colors.surface }, grow]}>
        <View style={[styles.field, { width: width - spacing.lg * 2 }]}>
          <Ionicons name="search" size={20} color={colors.muted} />
          <TextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={colors.muted}
            selectionColor={colors.accent}
            accessibilityLabel={placeholder}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            style={[styles.input, { color: colors.ink }]}
          />
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            style={styles.close}
          >
            <View style={[styles.disc, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="close" size={18} color={colors.accent} />
            </View>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

/** The shelves' own height, so nothing below moves when one replaces the other. */
const HEIGHT = 58;

const styles = StyleSheet.create({
  root: { alignItems: 'flex-end' },
  window: { height: HEIGHT, borderRadius: radii.pill, alignItems: 'flex-end', overflow: 'hidden' },
  field: {
    height: HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
  },
  input: { flex: 1, minWidth: 0, height: HEIGHT, fontSize: 17, padding: 0 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  disc: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
