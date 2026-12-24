import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { ItemPicture } from '@/components/item-picture';
import { DURATION, EASE } from '@/lib/motion';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import { radii, spacing } from '@/theme';

/** Pinned along the top edge: enough to say "ingredients" and no more. */
const PINNED = 46;
const LINE = 24;

/**
 * An index card from the kitchen drawer, and the only field on the page: a link
 * or the recipe itself is written on it. While Korb reads, a light goes down it
 * the way it goes down a receipt.
 *
 * White with dark print in dark mode as well, like every other paper in the app.
 */
export function RecipeCard({
  value,
  onChange,
  placeholder,
  reading,
  children,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  reading: boolean;
  /** Under the text, on the card: the paste button. */
  children?: ReactNode;
}) {
  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.edge} />
        <View style={styles.sheet}>
          {/* Ruled only while empty: text that scrolls would slide over lines
              that do not. */}
          {!value && (
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              {[1, 2, 3, 4].map((n) => (
                <View key={n} style={[styles.line, { top: n * LINE + 2 }]} />
              ))}
            </View>
          )}
          <TextInput
            value={value}
            onChangeText={onChange}
            editable={!reading}
            multiline
            // Bounded, so a long paste scrolls INSIDE the card instead of
            // growing it. Without this the input became thousands of pixels
            // tall and pushed the action button somewhere you had to hunt for.
            scrollEnabled
            placeholder={placeholder}
            placeholderTextColor={FAINT}
            accessibilityLabel={placeholder}
            style={styles.input}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        {children}
        {reading && <Light />}
      </View>
      <View
        style={styles.pins}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {['tomato', 'garlic', 'basil'].map((slug, i) => (
          <View key={slug} style={{ transform: [{ rotate: `${[-9, 7, -4][i]}deg` }], marginLeft: i ? -4 : 0 }}>
            <ItemPicture slug={slug} size={PINNED} />
          </View>
        ))}
      </View>
    </View>
  );
}

function Light() {
  const still = useReducedMotion();
  const [height, setHeight] = useState(0);
  const at = useSharedValue(0.5);

  useEffect(() => {
    if (still || height === 0) return;
    at.value = 0;
    at.value = withRepeat(withTiming(1, { duration: DURATION.sweep, easing: EASE.move }), -1, true);
    return () => cancelAnimation(at);
  }, [at, height, still]);

  const beam = useAnimatedStyle(() => ({ transform: [{ translateY: at.value * (height - 3) }] }));
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={(e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height)}
    >
      {height > 0 && <Animated.View style={[styles.beam, beam]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: PINNED * 0.55 },
  card: {
    backgroundColor: PAPER,
    borderRadius: radii.md,
    overflow: 'hidden',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  // The coloured bar an index card has along its top.
  edge: { height: 6, backgroundColor: '#2F8650', marginHorizontal: -spacing.lg, marginBottom: spacing.lg },
  sheet: { minHeight: LINE * 5 },
  line: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#DCE3D6' },
  input: {
    color: PRINT,
    minHeight: LINE * 5,
    /*
     * The cap that stops a paste from eating the screen. A height rather than a
     * fraction of it: there has to be room for the title and the pinned button
     * ON TOP OF the keyboard, and on a short phone a percentage that looks
     * generous with the keyboard down is too tall the moment it opens.
     */
    maxHeight: LINE * 8,
    padding: 0,
    fontSize: 16,
    lineHeight: LINE,
    textAlignVertical: 'top',
  },
  pins: { position: 'absolute', right: spacing.lg, top: 0, flexDirection: 'row' },
  beam: { height: 3, borderRadius: 2, backgroundColor: '#2F8650', marginHorizontal: spacing.sm },
});
