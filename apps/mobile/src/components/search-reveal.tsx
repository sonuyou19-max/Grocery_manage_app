import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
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
  const open = useSharedValue(reduced ? 1 : 0.15);

  useEffect(() => {
    if (!reduced) open.value = withSpring(1, SPRING.snappy);
  }, [open, reduced]);

  const grow = useAnimatedStyle(() => ({ width: `${Math.min(open.value, 1) * 100}%` }));

  return (
    <View style={styles.root}>
      <Animated.View
        style={[
          styles.field,
          { backgroundColor: colors.surface, borderColor: colors.accent },
          grow,
        ]}
      >
        <Ionicons name="search" size={20} color={colors.muted} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          accessibilityLabel={placeholder}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          style={[styles.input, { color: colors.ink }]}
        />
        <Pressable
          onPress={onClose}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          style={styles.close}
        >
          <Ionicons name="close" size={22} color={colors.ink} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'flex-end' },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 52,
    borderWidth: 1.5,
    borderRadius: radii.pill,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    overflow: 'hidden',
  },
  input: { flex: 1, minWidth: 0, fontSize: 17, padding: 0 },
  close: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
});
