import { Ionicons } from "@expo/vector-icons";
import { Fragment, memo, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Pressable } from "@/components/pressable";
import { Sheet, useSheetDismiss } from "@/components/sheet";
import { ItemEmoji } from "@/components/item-emoji";
import { TickBox } from "@/components/tick-box";
import { haptics } from "@/lib/haptics";
import { lastBoughtLabel } from "@/lib/pantry-intel";
import { Growing, useEvent } from "@/lib/row";
import type { WeeklySuggestion } from "@/lib/weekly-list";
import { useT } from "@/store/locale";
import { radii, spacing, type, useScrollIndicator, useTheme } from "@/theme";

interface WeeklyListSheetProps {
  visible: boolean;
  suggestions: WeeklySuggestion[];
  onClose: () => void;
  /** Every row, sorted into the ones left ticked and the ones that were not. */
  onBuild: (selected: WeeklySuggestion[], skipped: WeeklySuggestion[]) => void;
  /** The same items a card at a time. Called once this sheet has really gone. */
  onOneByOne: () => void;
}

/**
 * Preview/confirm sheet for "Build my weekly list".
 *
 * Everything predicted low is here, however long that makes it, and pre-ticked;
 * untick what you don't need, then Add. Things not bought in a while come last
 * and start unticked. Add answers every row on the sheet (see applyAnswers), so
 * the list is empty afterwards instead of refilling behind you.
 *
 * "Go through one by one" is the same question asked a card at a time. It was a
 * second card on Home called the Vibe Check, showing the same items under
 * another name.
 */
export function WeeklyListSheet({ visible, onClose, ...body }: WeeklyListSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} scrim gutter={0}>
      {/* The Modal inside a Sheet only builds its children while it is showing,
          so this starts afresh every time the sheet opens. */}
      <Body onClose={onClose} {...body} />
    </Sheet>
  );
}

function Body({
  suggestions,
  onClose,
  onBuild,
  onOneByOne,
}: Omit<WeeklyListSheetProps, "visible">) {
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const t = useT();
  /*
   * The list as it was when the sheet opened, held still.
   *
   * The suggestions behind this are live: somebody else in the household ticks
   * something off, or the pantry refreshes, and they are a new array. The ticks
   * used to be set again every time that happened, so anything you had already
   * unticked came back ticked under your thumb.
   */
  const [rows] = useState(suggestions);
  const [selected, setSelected] = useState(
    () => new Set(suggestions.filter((s) => !s.lapsed).map((s) => s.key)),
  );
  const firstLapsed = rows.findIndex((s) => s.lapsed);
  const now = useState(() => Date.now())[0];

  const toggle = useEvent((key: string) => {
    haptics.tick();
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  });

  const count = selected.size;
  // Deferred for the reason BuildFooter gives: it opens a screen of its own.
  const dismiss = useSheetDismiss();
  const due = firstLapsed < 0 ? rows.length : firstLapsed;

  return (
    <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
      <View style={[styles.grab, { backgroundColor: colors.line }]} />

      <View style={styles.header}>
        <Text style={[type.h2, styles.grow, { color: colors.ink }]} accessibilityRole="header">
          {t("weekly.title")}
        </Text>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
        >
          <Ionicons name="close" size={24} color={colors.muted} />
        </Pressable>
      </View>
      <Text style={[type.sub, styles.subtitle, { color: colors.muted }]}>{t("weekly.subtitle")}</Text>

      <View style={styles.tools}>
        {rows.length > 3 && (
          <Pressable
            onPress={() => {
              haptics.tick();
              setSelected(new Set(count > 0 ? [] : rows.map((s) => s.key)));
            }}
            accessibilityRole="button"
            style={styles.tool}
          >
            <Text style={[type.body, { color: colors.accent }]}>
              {count > 0 ? t("weekly.untickAll") : t("weekly.tickAll")}
            </Text>
          </Pressable>
        )}
        {due > 1 && (
          <Pressable
            onPress={() => dismiss(onOneByOne)}
            accessibilityRole="button"
            style={styles.tool}
          >
            <Ionicons name="albums-outline" size={18} color={colors.accent} />
            <Text style={[type.body, { color: colors.accent }]}>{t("weekly.oneByOne")}</Text>
          </Pressable>
        )}
      </View>

      <ScrollView
        {...scrollIndicator}
        style={[styles.scrollArea, { maxHeight: winH * 0.55 }]}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <Growing items={rows}>
          {(s, i) => (
            <Fragment key={s.key}>
              {i === firstLapsed && (
                <Text
                  style={[type.h3, i > 0 && styles.lapsed, { color: colors.ink }]}
                  accessibilityRole="header"
                >
                  {t("weekly.lapsed")}
                </Text>
              )}
              <SuggestionRow item={s} on={selected.has(s.key)} now={now} onToggle={toggle} />
            </Fragment>
          )}
        </Growing>
      </ScrollView>

      <BuildFooter
        count={count}
        bottom={Math.max(insets.bottom, spacing.md)}
        onBuild={() =>
          onBuild(
            rows.filter((s) => selected.has(s.key)),
            rows.filter((s) => !selected.has(s.key)),
          )
        }
      />
    </View>
  );
}

/** Memoised, so a tick on a list of forty redraws one row. */
const SuggestionRow = memo(function SuggestionRow({
  item,
  on,
  now,
  onToggle,
}: {
  item: WeeklySuggestion;
  on: boolean;
  now: number;
  onToggle: (key: string) => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  return (
    <Pressable
      onPress={() => onToggle(item.key)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={item.display}
      style={styles.row}
    >
      <ItemEmoji name={item.display} category={item.category} size={22} />
      <View style={styles.grow}>
        <Text style={[type.body, { color: on ? colors.ink : colors.muted }]} numberOfLines={1}>
          {item.display}
        </Text>
        {/* When, rather than which aisle: the picture says what sort of thing it
            is, and "last bought 5 weeks ago" is the reason it is here. */}
        <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
          {lastBoughtLabel(item.lastPurchasedAt, now, t)}
        </Text>
      </View>
      <TickBox on={on} size={28} />
    </Pressable>
  );
});

/**
 * The confirm row, as its own component so it sits INSIDE the <Sheet> and can
 * call useSheetDismiss().
 *
 * That deferral is the whole point. onBuild hands off to a second sheet, and a
 * Sheet is a native <Modal> that deliberately outlives its `visible` prop so
 * the close animation has something to play on. Opening the picker straight
 * from onPress therefore put two native windows up at once, and on Android the
 * new one lands UNDERNEATH the outgoing one: the picker was there, invisible,
 * behind a window on its way out, and the app looked frozen.
 *
 * dismiss(action) closes this sheet and runs the action a frame after the
 * window has genuinely gone, which is the same rule recipe.tsx follows for
 * navigation and text-prompt-modal follows for its submit.
 */
function BuildFooter({
  count,
  bottom,
  onBuild,
}: {
  count: number;
  bottom: number;
  onBuild: () => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const dismiss = useSheetDismiss();
  return (
    <View style={[styles.footer, { paddingBottom: bottom }]}>
      {/* Never disabled. With nothing ticked it still has a job: it answers "no,
          thank you" to all of them, which used to be impossible to say. */}
      <Pressable
        onPress={() => dismiss(onBuild)}
        accessibilityRole="button"
        style={[
          styles.build,
          { backgroundColor: count ? colors.accent : colors.accentSoft },
        ]}
      >
        <Text style={[type.body, { color: count ? colors.accentInk : colors.accent }]}>
          {count ? t("common.addCount", { count }) : t("weekly.nothing")}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: spacing.sm,
    /*
     * No maxHeight percentage here, deliberately. '85%' has to resolve against
     * a parent height, and this sheet's parent chain is sized by its content,
     * so the percentage came out far smaller than the screen and squeezed the
     * sheet even with a single row in it. Which child absorbed the squeeze just
     * depended on who could shrink: at first the footer overflowed and painted
     * over the list, and once the list was given flexShrink it collapsed to a
     * sliver instead. Same cause, two different-looking bugs.
     *
     * The list is capped in real pixels instead (see winH below), so the sheet
     * is only ever as tall as its content and nothing has to be squeezed.
     */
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
    paddingBottom: spacing.xs,
  },
  /*
   * flexShrink: 1 is what makes the pinned footer work, and its absence is the
   * whole bug. A ScrollView defaults to flexShrink: 0, so once the sheet hits
   * maxHeight the list keeps its full content height and the footer is placed
   * beyond the sheet's bottom edge rather than the list giving up room for it.
   * item-sheet and quick-add-sheet, the other two sheets with a pinned footer,
   * both carry this; this one was written without it.
   */
  // Bounded by a pixel maxHeight applied at the call site, the way
  // recipe-review-sheet does it. flexShrink stays as a safety net for very
  // small screens, but with the cap in place it should never have to act.
  scrollArea: { flexShrink: 1 },
  subtitle: { paddingHorizontal: spacing.lg },
  // Wraps: in Polish on a small phone the two do not fit on one line.
  tools: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  tool: { flexDirection: "row", alignItems: "center", gap: spacing.xs + 2, minHeight: 44 },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 60,
  },
  lapsed: { marginTop: spacing.lg },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(0,0,0,0.08)",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  build: {
    height: 50,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
});
