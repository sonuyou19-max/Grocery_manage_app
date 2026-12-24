import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Basket, type BasketItem } from '@/components/basket';
import { GlassView } from '@/components/glass';
import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import { haptics } from '@/lib/haptics';
import { useDeferUntilClosed } from '@/lib/modal-nav';
import {
  checkedCount,
  cleanRecipeName,
  inPantryCount,
  reviewRows,
  scaleQuantity,
  type ParsedRecipe,
  type ReviewRow,
} from '@/lib/recipe';
import { categorizeSync } from '@/lib/categorize';
import { useLocale } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';
import type { BasketTint } from '@/lib/list-tint';
import { DURATION, EASE } from '@/lib/motion';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import { DISPLAY_FONT, radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * What Korb found, before anything is written.
 *
 * Nothing here touches a list until the button at the bottom is pressed. A
 * parser reading somebody else's web page will occasionally return nonsense,
 * and the cost of that landing straight in a shopping list — silently, ten
 * wrong rows to delete by hand — is the difference between a feature people
 * trust and one they try once.
 *
 * ---------------------------------------------------------------------------
 * It owns its own exit — and the moment it is truly gone
 * ---------------------------------------------------------------------------
 *
 * This used to be a plain `<Modal visible={recipe != null} animationType=
 * "slide">`, and the parent found out it had closed by watching `recipe`
 * flip to null — which happens on the SAME frame the parent asks it to close,
 * not the frame the native window actually finishes animating away on. Three
 * times running, that gap is where a navigation landed while the native
 * window was still on top of the screen it was navigating to: the blank
 * white cover in the bug reports, gone the instant you tap Back because the
 * screen underneath was correct the whole time.
 *
 * So the Modal's own `visible` is now `mounted`, a LOCAL state this component
 * drives itself: it flips true the instant `recipe` arrives, and false only
 * once a JS-timed fade has actually finished playing — the same pattern
 * create-sheet.tsx uses for the same reason. `onDismissed` fires one frame
 * after that, via `useDeferUntilClosed` (see lib/modal-nav.ts), which is the
 * extra beat native needs to tear the window down. A caller that navigates
 * from `onDismissed` — recipe.tsx does — is navigating into a screen that has
 * genuinely already replaced this one, not one still fading out on top of it.
 */
export function RecipeReviewSheet({
  recipe,
  into,
  tint,
  onClose,
  onConfirm,
  onDismissed,
}: {
  recipe: ParsedRecipe | null;
  /** The list it is added to. Null makes a new one, which is named here. */
  into: string | null;
  /** The colour of the basket they fall into: that list's own. */
  tint: BasketTint;
  onClose: () => void;
  onConfirm: (name: string, rows: ReviewRow[]) => void;
  /**
   * Fires once this sheet has ACTUALLY closed — its own exit animation done,
   * one more frame for the native window. Fires for every close, cancel or
   * confirm alike; the caller decides whether that means "go somewhere" or
   * "nothing to do", exactly like `onConfirm` already decides what to write.
   */
  onDismissed?: () => void;
}) {
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { t, amount } = useLocale();
  const { stats } = usePantryIntel();

  const [name, setName] = useState('');
  const [servings, setServings] = useState<number | null>(null);
  const [rows, setRows] = useState<ReviewRow[]>([]);

  /*
   * The shared numbers, not this sheet's own. It closed in 160ms while every
   * other sheet took 200 — the same motion, two speeds, and only one of them
   * had a reason: this one has a scrim too, and a dim needs the tail. See
   * DURATION.scrimExit.
   */
  const OPEN_MS = DURATION.enter;
  const CLOSE_MS = DURATION.scrimExit;
  const open = recipe != null;
  const [mounted, setMounted] = useState(open);
  const progress = useSharedValue(open ? 1 : 0);
  const whenReallyClosed = useDeferUntilClosed(mounted);
  // The prop, not captured directly in the effect below: `onDismissed` is a
  // fresh arrow function on the parent's every render, and putting it in that
  // effect's deps would re-arm the queued action on every one of them while
  // the sheet sits open. A ref always holds the latest without doing that.
  const onDismissedRef = useRef(onDismissed);
  onDismissedRef.current = onDismissed;

  useEffect(() => {
    if (open) {
      setMounted(true);
      progress.value = withTiming(1, { duration: OPEN_MS, easing: EASE.enter });
      // Armed on every open, not once: `whenClosed` only remembers the LATEST
      // action, and each open needs its own turn to report back when it ends.
      whenReallyClosed(() => onDismissedRef.current?.());
    } else {
      progress.value = withTiming(
        0,
        { duration: CLOSE_MS, easing: EASE.exit },
        (done) => {
          if (done) runOnJS(setMounted)(false);
        },
      );
    }
  }, [open, progress, whenReallyClosed]);

  const sheetStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 32 }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  // Re-seed whenever a new recipe arrives. Keyed on the object identity rather
  // than its contents: a second import of the same URL is still a fresh start.
  useEffect(() => {
    if (!recipe) return;
    setName(cleanRecipeName(recipe.name) || t('recipe.untitled'));
    setServings(recipe.servings);
    setRows(reviewRows(recipe.items, stats, Date.now()));
  }, [recipe]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * How much the quantities are multiplied by.
   *
   * Both halves come from the same import, so this is 1 until the user touches
   * the stepper — and when the source never stated a serving count there is no
   * baseline, no stepper, and no scaling at all. A scaler with an invented
   * baseline silently rewrites every quantity against a number nobody supplied.
   */
  const original = recipe?.servings ?? null;
  const factor = original && servings ? servings / original : 1;

  const adding = useMemo(() => checkedCount(rows), [rows]);
  const known = useMemo(() => inPantryCount(rows), [rows]);
  /* What will be bought is in the basket and nothing else is, so taking a row
     off takes its picture out, and putting it back drops it in again. */
  const chosen = useMemo<BasketItem[]>(
    () => rows.filter((r) => r.checked).map((r) => ({ key: r.key, name: r.name, category: categorizeSync(r.name) })),
    [rows],
  );
  const basketW = Math.min(width - spacing.lg * 2, 380);
  const glyph = height < 700 ? 34 : 42;

  /**
   * How far up the stepper goes.
   *
   * A flat 50 was wrong for a recipe that already states more than that: the
   * server accepts any stated count up to 100, so a 60-serving recipe arrived
   * with 60 as its baseline and a + button that did nothing, because it was
   * already over the ceiling. It could only be scaled down.
   *
   * Doubling, floored at 50, means the answer is always "at least twice what
   * the recipe makes, and never less than 50" — which is the same promise for
   * a four-serving dinner as for a sixty-serving batch. The bound exists to
   * stop absurd input, not to be exact.
   */
  const maxServings = Math.max(50, (original ?? 0) * 2);

  const step = (delta: number) => {
    if (servings == null) return;
    const next = Math.min(maxServings, Math.max(1, servings + delta));
    if (next === servings) return;
    haptics.tick();
    setServings(next);
  };

  const toggle = (key: string) => {
    haptics.tick();
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, checked: !r.checked } : r)));
  };

  const confirm = () => {
    haptics.success();
    // Quantities are scaled at the moment of adding, not as the stepper moves,
    // so the rows keep the source's numbers and one rounding is applied once.
    onConfirm(
      name.trim() || t('recipe.untitled'),
      rows
        .filter((r) => r.checked)
        .map((r) => ({
          ...r,
          quantity: r.quantity == null ? null : scaleQuantity(r.quantity, r.unit, factor),
        })),
    );
  };

  return (
    <Modal
      visible={mounted}
      transparent
      // "none": the fade/slide below IS the transition, JS-driven so we know
      // exactly when it finishes. RN's own "slide" would run underneath it,
      // the two would fight, and we'd be back to not knowing when it's done.
      animationType="none"
      onRequestClose={onClose}
    >
      {/* Tap outside to close, as a layer UNDER the card rather than a pair of
          Pressables wrapped around it. An ancestor Pressable claims the JS
          responder on touch down, and on iOS that stops UIScrollView's pan from
          ever starting — the ingredient list below could not be scrolled, while
          Android (which terminates the responder on intercept) was fine. See
          components/sheet.tsx, which had the same shape for the same reason. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.dim, backdropStyle]}
      />
      <View pointerEvents="box-none" style={styles.backdrop}>
        <Animated.View style={sheetStyle}>
          <GlassView
            over="content"
            radius={radii.lg}
            style={[styles.card, { maxHeight: height - insets.top - spacing.lg, paddingBottom: insets.bottom + spacing.lg }]}
          >
            <Basket items={chosen} tint={tint} width={basketW} size={glyph} style={styles.basket}>
              <View style={styles.front}>
                {into == null ? (
                  /* Editable, because scrapers return "Best Ever Curry Recipe |
                     Foodie Blog" and nobody should be stuck with that as a list
                     name. cleanRecipeName has already had a go at it. */
                  <View style={styles.plate}>
                    <TextInput
                      value={name}
                      onChangeText={setName}
                      placeholder={t('recipe.untitled')}
                      placeholderTextColor={FAINT}
                      accessibilityLabel={t('recipe.listName')}
                      returnKeyType="done"
                      maxFontSizeMultiplier={1.2}
                      // A field cannot shrink its own text to fit.
                      style={[styles.plateInput, name.length > 22 && { fontSize: name.length > 30 ? 15 : 17.5 }]}
                    />
                    <Ionicons name="pencil" size={16} color={FAINT} />
                  </View>
                ) : (
                  <>
                    <Text style={[type.sub, styles.onBasket]}>{t('recipe.addToList')}</Text>
                    <Text style={[type.h2, styles.onBasket]} numberOfLines={2}>
                      {into}
                    </Text>
                  </>
                )}
              </View>
            </Basket>

            {original != null && servings != null && (
              <View style={styles.scaler}>
                <Stepper icon="remove" label={t('recipe.fewer')} onPress={() => step(-1)} colors={colors} />
                <View style={styles.scalerMid}>
                  {/* Laid for that many. Past eight nobody counts plates. */}
                  {servings <= 8 && (
                    <View style={styles.table} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      {Array.from({ length: servings }, (_, i) => (
                        <View key={i} style={[styles.plateRound, { borderColor: colors.muted }]}>
                          <View style={[styles.plateWell, { borderColor: colors.line }]} />
                        </View>
                      ))}
                    </View>
                  )}
                  <Text style={[type.body, { color: colors.ink }]}>
                    {t('recipe.servings', { count: servings })}
                  </Text>
                  {servings !== original && (
                    /* Says WHY the numbers moved. Without it a doubled recipe
                       looks like the parser got the quantities wrong. */
                    <Text style={[type.sub, { color: colors.muted }]}>
                      {t('recipe.scaledFrom', { count: original })}
                    </Text>
                  )}
                </View>
                <Stepper icon="add" label={t('recipe.more')} onPress={() => step(1)} colors={colors} />
              </View>
            )}

            {known > 0 && (
              <Text style={[type.sub, { color: colors.muted }]}>
                {t('recipe.alreadyHave', { count: known, total: rows.length })}
              </Text>
            )}

            <ScrollView style={styles.scroll} {...scrollIndicator} keyboardShouldPersistTaps="handled">
              {rows.map((r) => {
                const much =
                  r.quantity == null ? null : amount(scaleQuantity(r.quantity, r.unit, factor), r.unit);
                const home = r.state === 'missing' ? null : t(r.state === 'low' ? 'recipe.runningLow' : 'recipe.inPantry');
                return (
                  <Pressable
                    key={r.key}
                    style={[styles.row, { borderColor: colors.line }]}
                    onPress={() => toggle(r.key)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: r.checked }}
                    accessibilityLabel={[r.name, much, home].filter(Boolean).join(', ')}
                  >
                    <View style={!r.checked && styles.out}>
                      <ItemEmoji name={r.name} category={categorizeSync(r.name)} size={36} />
                    </View>
                    <View style={styles.grow}>
                      <Text style={[type.body, { color: r.checked ? colors.ink : colors.muted }]} numberOfLines={2}>
                        {r.name}
                      </Text>
                      {home && (
                        <View style={styles.home}>
                          <Ionicons
                            name={r.state === 'low' ? 'hourglass-outline' : 'home-outline'}
                            size={13}
                            color={r.state === 'low' ? colors.warn : colors.accent}
                          />
                          <Text style={[type.sub, { color: r.state === 'low' ? colors.warn : colors.accent }]}>{home}</Text>
                        </View>
                      )}
                    </View>
                    {much && <Text style={[type.sub, { color: colors.muted }]}>{much}</Text>}
                    <View
                      style={[
                        styles.box,
                        {
                          borderColor: r.checked ? colors.accent : colors.line,
                          backgroundColor: r.checked ? colors.accent : 'transparent',
                        },
                      ]}
                    >
                      {r.checked && <Ionicons name="checkmark" size={15} color={colors.accentInk} />}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Pressable
              onPress={confirm}
              disabled={adding === 0}
              style={[styles.cta, { backgroundColor: colors.accent, opacity: adding === 0 ? 0.5 : 1 }]}
            >
              <Text style={[type.body, { color: colors.accentInk }]}>
                {adding === 0 ? t('recipe.nothingChosen') : t('recipe.addCount', { count: adding })}
              </Text>
            </Pressable>
          </GlassView>
        </Animated.View>
      </View>
    </Modal>
  );
}

function Stepper({
  icon,
  label,
  onPress,
  colors,
}: {
  icon: 'add' | 'remove';
  label: string;
  onPress: () => void;
  colors: ReturnType<typeof useTheme>['colors'];
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.step, { borderColor: colors.line }]}
    >
      <Ionicons name={icon} size={18} color={colors.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Its own layer so it can fade with the card instead of snapping on and off
  // with the Modal window.
  dim: { backgroundColor: 'rgba(12,18,10,0.45)' },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  card: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  basket: { alignSelf: 'center' },
  front: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.md },
  plate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: PAPER,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  plateInput: { flex: 1, minWidth: 0, color: PRINT, fontFamily: DISPLAY_FONT, fontSize: 21, height: 48, padding: 0 },
  onBasket: { color: '#FFFFFF', textAlign: 'center' },
  scaler: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  scalerMid: { flex: 1, alignItems: 'center' },
  step: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  table: { flexDirection: 'row', gap: 4, marginBottom: 2 },
  plateRound: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  plateWell: { width: 9, height: 9, borderRadius: 5, borderWidth: 1 },
  // Takes what is left between the basket and the button, and scrolls the rest.
  scroll: { flexGrow: 0, flexShrink: 1 },
  grow: { flex: 1, minWidth: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 54,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  /** Not in the basket: still there to be put back. */
  out: { opacity: 0.35 },
  home: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cta: { paddingVertical: spacing.md, borderRadius: radii.pill, alignItems: 'center' },
});
