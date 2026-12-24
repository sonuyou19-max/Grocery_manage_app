import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { ParsedItem } from "@korb/shared";

import { Basket, type BasketItem } from "@/components/basket";
import { Frosted } from "@/components/frosted";
import { NotePad } from "@/components/note-pad";
import { PickRow } from "@/components/pick-row";
import { Pressable } from "@/components/pressable";
import { haptics } from "@/lib/haptics";
import { basketTint } from "@/lib/list-tint";
import { rubberBand, SPRING, springTo } from "@/lib/motion";
import { dedupeByName, findEquivalent } from "@/lib/item-dup";
import { parseQuickAdd } from "@/lib/quick-add";
import { FAINT, PRINT } from "@/lib/receipt-paper";
import { useGroceries, useList } from "@/store/groceries";
import { useLocale } from "@/store/locale";
import { radii, spacing, type, useScrollIndicator, useTheme } from "@/theme";

interface QuickAddSheetProps {
  visible: boolean;
  listId: string;
  onClose: () => void;
}

/**
 * AI quick-add: type or dictate a plain sentence ("we're out of milk, need 2kg
 * potatoes and coffee"), the model turns it into structured items, and you
 * confirm which to add. Voice works via the keyboard's own dictation mic.
 */
export function QuickAddSheet({
  visible,
  listId,
  onClose,
}: QuickAddSheetProps) {
  const { colors, scheme } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const insets = useSafeAreaInsets();
  const { t, amount } = useLocale();
  const { addOrReviveItem } = useGroceries();
  const list = useList(listId);
  const { height: screenH, width: screenW } = useWindowDimensions();

  /*
   * What is already on this list, so quick-add doesn't silently add a second
   * "Milk".
   *
   * Matched with findEquivalent, not a local trim-and-lowercase. Item identity is
   * decided in exactly one place in this app, and the database enforces the same
   * rule as a generated column — so a check that normalises differently here
   * does not merely miss a duplicate, it lets through an insert Postgres will
   * reject. See lib/item-dup and migration 0018.
   */
  const listItems = useMemo(() => list?.items ?? [], [list]);

  const [text, setText] = useState("");
  const [phase, setPhase] = useState<"input" | "loading" | "review">("input");
  const [items, setItems] = useState<ParsedItem[]>([]);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [error, setError] = useState<string | null>(null);

  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const sheetY = useSharedValue(screenH);
  // Native keyboard height, driven per-frame by the platform (not JS `Keyboard`
  // events, which are unreliable inside a Modal's own window on Android — the
  // bug this replaced). `height` runs negative as the keyboard rises, so the
  // spacer style below flips the sign; it floors at the safe-area inset when
  // the keyboard is hidden.
  const { height: kbHeight } = useReanimatedKeyboardAnimation();

  const focusInput = () => inputRef.current?.focus();

  useEffect(() => {
    if (visible) {
      setText("");
      setPhase("input");
      setItems([]);
      setSelected([]);
      setError(null);
      cancelAnimation(sheetY);
      sheetY.value = screenH;
      // Slide the sheet fully up first, THEN raise the keyboard — decoupling the
      // two motions is what makes the entrance read as smooth.
      sheetY.value = withSpring(0, SPRING.sheet, (finished) => {
        if (finished) runOnJS(focusInput)();
      });
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const requestClose = (velocity = 0) => {
    Keyboard.dismiss();
    cancelAnimation(sheetY);
    sheetY.value = withSpring(
      screenH,
      { ...SPRING.sheet, velocity },
      (finished) => {
        if (finished) runOnJS(onClose)();
      },
    );
  };

  /**
   * Pull down on the grab handle to dismiss — the same gesture the item sheet
   * has, so every sheet in the app answers to the same movement.
   *
   * Scoped to the handle and header rather than the whole sheet on purpose:
   * this one holds a TextInput and a scrolling review list, and a pan over
   * those would fight text selection and scrolling.
   */
  const dragGesture = Gesture.Pan()
    .activeOffsetY(8)
    .onUpdate((e) => {
      sheetY.value =
        e.translationY >= 0
          ? e.translationY
          : -rubberBand(-e.translationY, 0, 44);
    })
    .onEnd((e) => {
      if (sheetY.value > 110 || e.velocityY > 800)
        runOnJS(requestClose)(e.velocityY);
      else sheetY.value = springTo(0, e.velocityY, SPRING.sheet);
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sheetY.value }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      sheetY.value,
      [0, screenH * 0.7],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));
  const keyboardSpacerStyle = useAnimatedStyle(() => ({
    height: Math.max(-kbHeight.value, insets.bottom),
  }));

  const runParse = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setPhase("loading");
    setError(null);
    const { items: parsed, error: err } = await parseQuickAdd(trimmed);
    if (err || !parsed) {
      setError(err ? t(`quickAdd.err.${err}`) : t("quickAdd.somethingWrong"));
      setPhase("input");
      return;
    }
    setItems(parsed);
    // Pre-tick everything except items already on the list — those default to
    // skipped so you don't add duplicates without meaning to.
    setSelected(parsed.map((p) => findEquivalent(listItems, p.name) == null));
    setPhase("review");
  };

  /**
   * Add the ticked items — through `addOrReviveItem`, never a raw insert.
   *
   * The badge below already says which of these are on the list, but a badge is
   * advice and the row stays tappable, because sometimes the right answer IS to
   * tick it: a duplicate of an item you bought this morning should bring that
   * ticked row back to "to buy". What must not happen is the old behaviour —
   * `addParsedItem` inserting a second open row, migration 0018's unique index
   * rejecting it, and the item the user just watched appear disappearing about a
   * second later. That was the reported bug, and it was the same one the add bar
   * and the rename field had: a check the UI performs and the write ignores.
   *
   * `addOrReviveItem` decides per item — insert, revive the ticked row, or do
   * nothing because it is already waiting — and every branch is a write the
   * database accepts.
   *
   * dedupeByName covers the case the list cannot: one PARSE returning "milk"
   * and "Milk". Those collide with each other rather than with anything already
   * on the list, and this loop runs inside a single render — so addOrReviveItem
   * cannot see the first of them when it judges the second.
   */
  const confirmAdd = () => {
    const chosen = dedupeByName(
      items.filter((_, i) => selected[i]),
      (item) => item.name,
    );
    for (const item of chosen) addOrReviveItem(listId, item);
    requestClose();
  };

  const selectedCount = selected.filter(Boolean).length;
  const chosen = useMemo<BasketItem[]>(
    () =>
      items
        .map((it, i) => ({ key: `${it.name}-${i}`, name: it.name, category: it.category }))
        .filter((_, i) => selected[i]),
    [items, selected],
  );
  const hasText = text.trim().length > 0;
  const canParse = hasText && phase !== "loading";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={() => requestClose()}
    >
      {/* Gesture root per Modal window — see sheet.tsx. Without it the drag
          handle below is inert. */}
      <GestureHandlerRootView style={styles.fill}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable style={styles.fillPlain} onPress={() => requestClose()} />
        </Animated.View>

        <Animated.View style={[styles.sheet, sheetStyle]}>
          <Frosted
            over="content"
            intensity={scheme === "dark" ? 40 : 60}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          {/* Drag zone: grab handle + header — pull down to dismiss */}
          <GestureDetector gesture={dragGesture}>
            <View>
              <View style={[styles.grab, { backgroundColor: colors.line }]} />

              <View style={styles.header}>
                <Ionicons name="sparkles" size={20} color={colors.accent} />
                <Text style={[type.h2, { color: colors.ink, flex: 1 }]}>
                  {t("quickAdd.title")}
                </Text>
                <Pressable
                  onPress={() => requestClose()}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t("common.close")}
                >
                  <Ionicons name="close" size={24} color={colors.muted} />
                </Pressable>
              </View>
            </View>
          </GestureDetector>

          {phase === "review" && (
            <View style={styles.top}>
              {/* What will be added is in the list's own basket, so leaving a
                  row out takes its picture out again. */}
              <Basket
                items={chosen}
                tint={basketTint(listId, scheme)}
                width={Math.min(screenW - spacing.lg * 2, 380)}
                size={screenH < 700 ? 34 : 42}
              >
                <View style={styles.front}>
                  <Text style={[type.sub, styles.onBasket]}>{t("recipe.addToList")}</Text>
                  <Text style={[type.h2, styles.onBasket]} numberOfLines={1}>
                    {list?.name}
                  </Text>
                </View>
              </Basket>
              <Text style={[type.sub, { color: colors.muted }]}>
                {t("quickAdd.tapToInclude")}
              </Text>
            </View>
          )}
          {phase === "review" ? (
            <ScrollView
              {...scrollIndicator}
              style={styles.scrollArea}
              contentContainerStyle={styles.rows}
              keyboardShouldPersistTaps="handled"
            >
              {items.map((item, i) => (
                <PickRow
                  key={`${item.name}-${i}`}
                  name={item.name}
                  category={item.category}
                  much={item.quantity != null ? amount(item.quantity, item.unit) : null}
                  note={
                    findEquivalent(listItems, item.name) != null
                      ? { icon: "list-outline", text: t("quickAdd.alreadyOnList"), tone: "muted" }
                      : null
                  }
                  picked={selected[i]}
                  onToggle={() => {
                    haptics.tick();
                    setSelected((prev) => prev.map((v, idx) => (idx === i ? !v : v)));
                  }}
                />
              ))}
            </ScrollView>
          ) : (
            /* Scrollable so that on small screens — where the 88%-height cap
               minus the keyboard leaves less room than the content needs — the
               button and mic hint can still be scrolled into view. */
            <ScrollView
              {...scrollIndicator}
              style={styles.scrollArea}
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
            >
              <NotePad reading={phase === "loading"}>
                <TextInput
                  ref={inputRef}
                  value={text}
                  onChangeText={setText}
                  placeholder={t("quickAdd.placeholder")}
                  placeholderTextColor={FAINT}
                  accessibilityLabel={t("quickAdd.title")}
                  style={[
                    styles.input,
                    // Compact screens: a shorter field so the button and mic hint
                    // still fit above the keyboard without scrolling.
                    screenH < 700 && styles.inputCompact,
                  ]}
                  multiline
                  scrollEnabled
                  editable={phase !== "loading"}
                />
              </NotePad>
              {/* Button sits directly under the field so the keyboard never hides
                  it — which holds because the field above is height-capped. */}
              <Pressable
                onPress={runParse}
                disabled={!canParse}
                style={[
                  styles.primaryBlock,
                  { backgroundColor: colors.accent, opacity: hasText ? 1 : 0.45 },
                ]}
              >
                {phase === "loading" ? (
                  <ActivityIndicator color={colors.accentInk} />
                ) : (
                  <Text style={[type.body, { color: colors.accentInk }]}>
                    {t("quickAdd.addWithAi")}
                  </Text>
                )}
              </Pressable>
              {error ? (
                <View
                  accessibilityRole="alert"
                  style={[styles.error, { borderColor: colors.warn, backgroundColor: colors.warnSoft }]}
                >
                  <Ionicons name="alert-circle-outline" size={18} color={colors.warn} />
                  <Text style={[type.sub, styles.grow, { color: colors.ink }]}>{error}</Text>
                </View>
              ) : null}
              <View style={styles.hint}>
                <Ionicons name="mic-outline" size={15} color={colors.muted} />
                <Text style={[type.sub, { color: colors.muted, flex: 1 }]}>
                  {t("quickAdd.micHint")}
                </Text>
              </View>
            </ScrollView>
          )}

          {phase === "review" && (
            <View style={[styles.footer, { borderTopColor: colors.line }]}>
              <View style={styles.footerRow}>
                <Pressable
                  onPress={() => {
                    setPhase("input");
                    setTimeout(focusInput, 60);
                  }}
                  style={styles.back}
                >
                  <Text style={[type.body, { color: colors.muted }]}>
                    {t("common.back")}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={confirmAdd}
                  disabled={selectedCount === 0}
                  style={[
                    styles.primary,
                    {
                      backgroundColor: colors.accent,
                      opacity: selectedCount ? 1 : 0.45,
                    },
                  ]}
                >
                  <Text style={[type.body, { color: colors.accentInk }]}>
                    {t("common.addCount", { count: selectedCount })}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* Fills the space in front of the keyboard (or the safe area at rest),
              lifting the content while the blurred background stays anchored to
              the screen bottom — so no gap ever shows at the sheet's corners. */}
          <Animated.View style={keyboardSpacerStyle} />
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: "flex-end" },
  fillPlain: { flex: 1 },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(12,18,10,0.45)",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: spacing.sm,
    maxHeight: "88%",
    overflow: "hidden",
  },
  grab: {
    width: 44,
    height: 5,
    borderRadius: 3,
    alignSelf: "center",
    marginBottom: spacing.sm,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  scrollArea: { flexShrink: 1 },
  body: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  grow: { flex: 1, minWidth: 0 },
  input: {
    minHeight: 96,
    /**
     * Capped for the same reason as the recipe screen's field: a multiline
     * TextInput sizes to its content, and the Add button sits directly under
     * it inside the scroller. That placement is what keeps the button clear of
     * the keyboard — but only while the field is short, so a long paste would
     * push it away exactly as it did there. Bounded, the text scrolls inside
     * the box and the button stays put.
     */
    maxHeight: 160,
    padding: spacing.md,
    fontSize: 17,
    lineHeight: 25,
    color: PRINT,
    textAlignVertical: "top",
  },
  // Short screens: less room above the keyboard, so both bounds come in.
  inputCompact: { minHeight: 64, maxHeight: 110 },
  hint: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  top: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, alignItems: "center", gap: spacing.md },
  front: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.md },
  onBasket: { color: "#FFFFFF", textAlign: "center" },
  rows: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  error: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  footerRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  back: { paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  primary: {
    flex: 1,
    height: 50,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  // Same as primary but for a vertical (column) context — no flex, so its
  // height isn't collapsed to zero. Stretches full width via the column's
  // default align-items: stretch.
  primaryBlock: {
    height: 50,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
