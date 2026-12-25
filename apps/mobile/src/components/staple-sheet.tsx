import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState, type PropsWithChildren, type ReactNode } from "react";
import {
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Pressable } from "@/components/pressable";
import { Sheet, SheetHandle, useSheetDismiss } from "@/components/sheet";
import { SheetScrollView } from "@/components/sheet-pull";
import { useLastPresent } from "@/lib/motion";
import { GlassView } from "@/components/glass";
import { ItemEmoji } from "@/components/item-emoji";
import { categoryLabel } from "@/lib/categorize";
import { haptics } from "@/lib/haptics";
import {
  CADENCE_PRESETS,
  effectiveInterval,
  hasUserCadence,
  lastBoughtLabel,
  type ItemStat,
} from "@/lib/pantry-intel";
import { storageTipFor } from "@/lib/item-lexicon";
import { tipKeyFor } from "@/lib/item-tip";
import { listTint } from "@/lib/list-tint";
import { historyFor, type Purchase } from "@/lib/purchase-log";
import { useT } from "@/store/locale";
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * Per-item restock settings: mark it a staple, and pin how often you restock it.
 *
 * Why both, when they sound like one thing:
 *
 * - **Always keep in stock** is a priority claim. It doesn't move the due date —
 *   it decides what comes first on this week's list, because running
 *   out of a declared staple is the failure worth preventing first.
 * - **Cadence** is a correction. The engine learns intervals by watching
 *   check-offs, which is wrong when it has no history (it's guessing from the
 *   category) or when it learned from irregular shopping. Setting a number here
 *   overrides it everywhere at once.
 *
 * Keeping them separate matters: you can want a fixed cadence on something
 * that isn't a staple, and mark a staple while still letting Korb learn its
 * rhythm. Collapsing them into one control would take that away.
 */

interface StapleSheetProps {
  item: ItemStat | null;
  onClose: () => void;
  onChange: (patch: {
    keepStocked?: boolean;
    cadenceDays?: number | null;
  }) => void;
  /**
   * "I have stopped buying this" — it leaves every forward-looking reading
   * while keeping its history. The caller closes the sheet.
   */
  onStopBuying: () => void;
  /**
   * Erase the item and its whole history. The caller confirms first and closes
   * the sheet — this component only offers the control, because the warning
   * has to name what else goes with it and only the caller knows that.
   */
  onDelete: () => void;
  /** Every logged purchase, so the sheet can offer this item's history. */
  purchases: Purchase[];
  onOpenHistory: () => void;
  /**
   * The three things a person can actually do about an item, from the screen
   * that told them it is running out.
   *
   * Handlers rather than behaviour, for the same reason `lists` is a prop: this
   * component draws a pantry item and the Pantry owns what buying, listing and
   * using one MEAN. All three already existed on that screen — two of them
   * behind swipes nobody discovers, and one only reachable from a text prompt.
   */
  onAddPurchase: () => void;
  onAddToList: () => void;
  /**
   * The lists this item is currently on, tagged under its name.
   *
   * Answering "where did I put this?" without leaving the Pantry — the moment
   * you want it is the moment you are looking at the item and wondering whether
   * it is already handled. Empty is the normal case for something tracked but
   * not currently needed, and renders nothing.
   */
  lists: { id: string; name: string }[];
}

export function StapleSheet({
  item: openItem,
  onClose,
  onChange,
  onStopBuying,
  onDelete,
  purchases,
  onOpenHistory,
  onAddPurchase,
  onAddToList,
  lists: openLists,
}: StapleSheetProps) {
  const { colors, scheme } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const t = useT();

  /*
   * What to draw, which stops being "the open item" the moment it closes.
   *
   * The Pantry closes this sheet by clearing the key it looks the item up by,
   * so `item` goes null on the same frame `visible` does — and rendering null
   * there tears the whole Sheet down before it can play a frame of its exit.
   * `useLastPresent` is that rule, named: it was worked out independently in
   * four components before it had a name. `lists` rides along inside the
   * snapshot for the same reason — the tags under the name are derived from the
   * open key too, and would blink out a beat before the sheet did.
   */
  const snapshot = useLastPresent(
    openItem ? { item: openItem, lists: openLists } : null,
  );

  /*
   * EVERY HOOK ABOVE THE GATE.
   *
   * `snapshot` is null only before this sheet has ever opened, so the early
   * return below is real and unavoidable — which makes everything hook-shaped
   * have to come first, derived from a name that may not exist yet. Written the
   * other way round it reads fine and breaks the moment the sheet opens for the
   * first time, because the hook order changes between renders.
   */
  const displayName = snapshot?.item.display ?? null;
  const history = useMemo(
    () => (displayName ? historyFor(purchases, displayName) : []),
    [purchases, displayName],
  );

  /*
   * The storage tip: the curated table first, the shared dictionary second.
   *
   * The table is why this shows at all. The AI path was wired to `categorize`,
   * which by design only runs for terms the app does NOT already know — so
   * milk, spinach and bread, the items advice is actually for, never reached
   * it, and never would have. The table answers the common vocabulary offline,
   * instantly, in seven languages, for nothing.
   *
   * The dictionary stays as the fallback, which is where it earns its keep: a
   * term nobody has a curated tip for is exactly the term the model was asked
   * about, so the two cover opposite halves of the same problem.
   *
   * Null far more often than not, and a missing tip renders nothing. Most of a
   * pantry keeps perfectly well in a cupboard.
   */
  const tipKey = displayName ? tipKeyFor(displayName, snapshot?.item.category ?? 'other') : null;
  const tip = tipKey ? t(tipKey) : displayName ? storageTipFor(displayName) : null;

  // The cadence footnote, which was permanent prose under the chips nobody
  // read. Behind a tap it is there when the question actually occurs.
  const [whyOpen, setWhyOpen] = useState(false);

  if (!snapshot) return null;
  const { item, lists } = snapshot;

  const learned = Math.round(effectiveInterval(item));
  const pinned = hasUserCadence(item);

  /*
   * One `now` for the sheet. Only the history row reads it since the status
   * card came out, but read-once stays the rule: two Date.now() calls a
   * millisecond apart can straddle a day boundary.
   */
  const now = Date.now();

  /*
   * A real pixel ceiling, replacing `maxHeight: '85%'`.
   *
   * The percentage had nothing definite to resolve against: everything above
   * this card in Sheet — a Pressable, an Animated.View, another Pressable — is
   * sized from its own content, so "85% of my parent" asks a parent that is
   * still asking its children. purchase-ledger hit this first and wrote it up;
   * the symptom there and here is the same, a card laid out against a
   * degenerate constraint with its last rows clipped away by GlassView's
   * overflow: hidden. On this sheet that took Done with it, which is the way
   * out of the sheet.
   */
  const cardCap = Math.round(windowHeight * 0.85);

  return (
    // gutter 0 and square bottom corners: this is a bottom sheet that meets the
    // screen edge, the way the list's item sheet does, rather than a card
    // floating inside a margin. Same component, same motion — only the resting
    // shape differs.
    <Sheet
      visible={openItem != null}
      onClose={onClose}
      scrim
      gutter={0}
      motion="slide"
    >
      <GlassView
        over="content"
        radius={radii.lg}
        style={[styles.sheet, { maxHeight: cardCap }]}
      >
        <SheetHandle />
        {/*
          PINNED, outside the ScrollView, for the same reason Done is.

          This sheet is tall enough to scroll, and the first thing to leave the
          screen was the name of the thing it is about — leaving a category, a
          gauge and a set of chips with nothing saying which item they belong
          to. It is also where the two ways out of an item live, and a
          destructive control that scrolls past is a control people hunt for.
        */}
        <View style={styles.pinnedHead}>
          <View style={styles.headRow}>
            {/*
              The item's own glyph, given room.

              Not a photograph. There is no image source in the app, and the
              failure mode decides it: a photo is right for "Spinach" and blank
              for "Provital toast 50 pieces" or "Kawa", which is a large share
              of a receipt-fed pantry. The emoji table covers 646 words across
              seven languages, resolves offline and instantly, and is never
              missing. What it lacked was scale, which is free.
            */}
            <ItemEmoji name={item.display} category={item.category} size={38} tile />
            <View style={styles.grow}>
              <Text
                style={[type.h2, { color: colors.ink }]}
                numberOfLines={2}
                accessibilityRole="header"
              >
                {item.display}
              </Text>
              {/* The aisle, then the lists it is on, each in the list's own
                  colour (lib/list-tint). Under the name rather than beside it:
                  a receipt's idea of a name fills the line by itself, and tags
                  wrapped in behind it read as part of it. The row wraps rather
                  than truncating, because a clipped tag names the wrong list. */}
              <View style={styles.metaRow}>
                <Text style={[type.sub, { color: colors.muted }]}>
                  {categoryLabel(item.category, t)}
                </Text>
                {lists.map((l) => {
                  const tint = listTint(l.id, scheme);
                  return (
                    <View key={l.id} style={[styles.tag, { backgroundColor: tint.bg }]}>
                      <Text style={[styles.tagText, { color: tint.fg }]} numberOfLines={1}>
                        {l.name}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Delete, and only delete.

                "Stopped buying" used to sit here beside it, on the reasoning
                that the two ways an item leaves the pantry read as a choice
                when they are adjacent. They do — but it was ALSO the third
                verb's job to be findable, and the same control in two places is
                worse than either: an icon with no label up here, competing with
                a labelled button eight rows down that does exactly the same
                thing. The labelled one won, because a bag with a minus in it is
                not a sentence anybody reads as "I have stopped buying this".

                Which leaves delete alone up here, where a destructive control
                belongs — out of the run of settings somebody works down
                through, and never at the foot of a scroll. Muted rather than
                red: the weight belongs in its confirmation, and a red button on
                a screen opened to change a cadence is shouting. */}
            <Pressable
              onPress={onDelete}
              accessibilityRole="button"
              accessibilityLabel={t("forget.action", { item: item.display })}
              style={styles.trash}
            >
              <Ionicons name="trash-outline" size={21} color={colors.muted} />
            </Pressable>
          </View>
        </View>
        <SheetScrollView
          {...scrollIndicator}
          style={styles.scrollArea}
          contentContainerStyle={styles.content}
        >
          {/*
            THE TWO THINGS PEOPLE COME HERE TO DO.

            One is filled and one is not. They were three equal tiles, which
            made the eye read all three before it could choose, and put giving
            the item up level with buying it. "Stopped buying" is still a
            labelled button on this sheet, at the end of it.
          */}
          <View style={styles.actions}>
            <ActionButton
              icon="add"
              label={t("staple.actionList")}
              onPress={onAddToList}
              tone="main"
            />
            <ActionButton
              icon="cart-outline"
              label={t("staple.actionBuy")}
              onPress={onAddPurchase}
            />
          </View>

          {/*
            A promise, and it looks like one once it has been made: the bookmark
            fills in, the same green one the row in the Pantry then carries.
          */}
          <View style={styles.row}>
            <Ionicons
              name={item.keepStocked ? "bookmark" : "bookmark-outline"}
              size={22}
              color={item.keepStocked ? colors.accent : colors.muted}
            />
            <View style={styles.grow}>
              <Text style={[type.body, { color: colors.ink }]}>
                {t("staple.keepTitle")}
              </Text>
              <Text style={[type.sub, { color: colors.muted }]}>
                {t("staple.keepHint")}
              </Text>
            </View>
            <Switch
              value={item.keepStocked ?? false}
              onValueChange={(v) => onChange({ keepStocked: v })}
              trackColor={{ true: colors.accent, false: colors.line }}
              accessibilityLabel={t("staple.keepTitle")}
            />
          </View>

          {/*
            HOW OFTEN, as one choice of five.

            The first is a whole line because it is the default and the only one
            that needs a sentence: Korb works it out, and this is what it has
            worked out so far. The other four are a number each, and a number is
            quicker to find than the same number at the end of "Every 14 days".
          */}
          <View style={styles.section}>
            <View style={styles.sectHead}>
              <Text style={[type.h3, styles.grow, { color: colors.ink }]} accessibilityRole="header">
                {t("staple.cadenceTitle")}
              </Text>
              {/* The note used to sit under the choices permanently: prose
                  nobody reads, under controls everybody uses. */}
              <Pressable
                onPress={() => setWhyOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={t("staple.whyThese")}
                accessibilityState={{ expanded: whyOpen }}
                style={styles.why}
              >
                <Ionicons
                  name={whyOpen ? "information-circle" : "information-circle-outline"}
                  size={21}
                  color={colors.muted}
                />
              </Pressable>
            </View>
            {whyOpen && (
              <Text style={[type.sub, { color: colors.muted }]}>
                {t("staple.cadenceNote")}
              </Text>
            )}
            <View style={styles.cadence} accessibilityRole="radiogroup">
              <CadenceTile
                active={!pinned}
                onPress={() => onChange({ cadenceDays: null })}
                a11y={t("staple.cadenceAuto")}
                style={styles.auto}
              >
                {(ink) => (
                  <>
                    <Text style={[type.body, { color: ink }]}>{t("staple.cadenceAuto")}</Text>
                    {!pinned && (
                      <Text style={[type.sub, { color: ink }]}>
                        {t("staple.cadenceLearned", { count: learned })}
                      </Text>
                    )}
                  </>
                )}
              </CadenceTile>
              <View style={styles.days}>
                {CADENCE_PRESETS.map((days) => {
                  // "14 days", split so the number can be the thing you see.
                  const [, unit = ""] =
                    t("staple.cycleDays", { count: days }).split(String(days));
                  return (
                    <CadenceTile
                      key={days}
                      active={pinned && item.cadenceDays === days}
                      onPress={() => onChange({ cadenceDays: days })}
                      a11y={t("staple.everyDays", { count: days })}
                      style={styles.day}
                    >
                      {(ink) => (
                        <>
                          <Text style={[type.h2, { color: ink }]}>{days}</Text>
                          <Text style={[styles.unit, { color: ink }]} numberOfLines={1}>
                            {unit.trim()}
                          </Text>
                        </>
                      )}
                    </CadenceTile>
                  );
                })}
              </View>
            </View>
          </View>

          {/* Every time you bought this. The pantry knows the rhythm; the
                  ledger is the evidence behind it, and the place a wrong price
                  or a purchase at the wrong shop becomes visible. */}
          {/*
            ONE LINE, AND IT CAN NEVER BE EMPTY.

            This was a card with slots — a cycle, a chart, a date box — and most
            items in a real pantry have too little history to fill them. A slot
            with no data is a hole, which is what the card kept developing.

            A calendar rather than a receipt: what is behind the chevron is a
            history of DATES as much as of prices, and the date is the half this
            row now carries on its own second line.
          */}
          {history.length > 0 && (
            <HistoryRow
              onOpenHistory={onOpenHistory}
              style={styles.row}
            >
              <Ionicons name="calendar-outline" size={22} color={colors.accent} />
              <View style={styles.grow}>
                <Text style={[type.body, { color: colors.ink }]}>
                  {t("ledger.openTitle")}
                </Text>
                {/*
                  How many, and when. The count alone was never the reason to
                  open this — when you last bought the thing is. The SENTENCE
                  form of the label is right here, because nothing precedes it
                  saying "last bought" already.
                */}
                <Text style={[type.sub, { color: colors.muted }]}>
                  {t("ledger.subtitle", { count: history.length })}
                  {"\n"}
                  {lastBoughtLabel(item.lastPurchasedAt, now, t)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </HistoryRow>
          )}

          {/*
            KEEPING IT. Advice about the product, never a claim about the
            shopper's own item — hence "Keeping spinach" rather than a sentence
            that sounds like it was measured in their fridge.

            Storage only, and that boundary is enforced three deep: the prompt
            forbids nutrition and health words, isShareableTip refuses any tip
            containing them, and the column's CHECK bounds the shape. "High in
            iron" is a regulated claim under EU 1924/2006; where to keep a bag
            of leaves is not.
          */}
          {tip != null && (
            <View style={styles.row}>
              <Ionicons name="bulb-outline" size={22} color={colors.accent} />
              <Text style={[type.sub, styles.grow, { color: colors.muted }]}>
                {tip}
              </Text>
            </View>
          )}

          {/*
            The way OUT of the item, last and quiet: a decision people make once
            about a thing, under everything they might come back for.
          */}
          <ActionButton
            icon="bag-remove-outline"
            label={t("staple.actionStopped")}
            hint={t("stopped.hint")}
            onPress={onStopBuying}
            tone="quiet"
          />
        </SheetScrollView>

        {/* Outside the ScrollView, like the list's item sheet: the way out of a
            sheet must not be something you have to scroll to find. It also
            carries the safe-area inset, because the card now meets the bottom
            of the screen and the gesture bar is its floor. */}
        <Pressable
          onPress={onClose}
          style={[styles.done, { paddingBottom: spacing.sm + insets.bottom }]}
          hitSlop={8}
        >
          <Text style={[type.body, { color: colors.accent }]}>
            {t("common.done")}
          </Text>
        </Pressable>
      </GlassView>
    </Sheet>
  );
}

/** One of the five answers. Its words take the ink that suits being chosen or not. */
function CadenceTile({
  active,
  onPress,
  a11y,
  style,
  children,
}: {
  active: boolean;
  onPress: () => void;
  a11y: string;
  style: StyleProp<ViewStyle>;
  children: (ink: string) => ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        if (active) return;
        haptics.tick();
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityLabel={a11y}
      accessibilityState={{ checked: active }}
      /*
        Chosen means FILLED. Tinted-with-a-coloured-border is the same weight as
        the four beside it from more than a foot away, and this strip's whole
        job is to answer "which one is on" at a glance.
      */
      style={[
        styles.tile,
        style,
        { backgroundColor: active ? colors.accent : colors.accentSoft },
      ]}
    >
      {children(active ? colors.accentInk : colors.ink)}
    </Pressable>
  );
}

/**
 * The row that opens the purchase ledger.
 *
 * ---------------------------------------------------------------------------
 * Why this is its own component at all
 * ---------------------------------------------------------------------------
 *
 * Only something rendered INSIDE `<Sheet>` can call `useSheetDismiss()`, and
 * only `useSheetDismiss()` knows when the Modal's native window has actually
 * gone. StapleSheet cannot: it is the component that renders the Sheet, so it
 * sits above the context it would need. Exactly the split range-picker made,
 * for exactly the same reason.
 *
 * ---------------------------------------------------------------------------
 * The bug
 * ---------------------------------------------------------------------------
 *
 * The ledger is a second Modal, opened from inside this one. The Pantry used to
 * defer it with its own `useDeferUntilClosed(stapleKey != null)` — keyed on
 * VISIBLE, which goes false a whole exit animation before the window is gone.
 * So the ledger was presented while this sheet was still on screen.
 *
 * Android tolerates that: two Modals are two windows and the second lands on
 * top. iOS does not. UIKit refuses to present a view controller while one is
 * already presenting, so the ledger never appeared — and the Pantry was left
 * with a transparent Modal over it swallowing every touch, which is what "it
 * doesn't open anything and the tab gets stuck" is.
 *
 * `dismiss(action)` closes this sheet and runs the action once `mounted` goes
 * false, which is the Modal's real visibility rather than the prop that drives
 * it.
 */
function HistoryRow({
  onOpenHistory,
  style,
  children,
}: PropsWithChildren<{ onOpenHistory: () => void; style: StyleProp<ViewStyle> }>) {
  const dismiss = useSheetDismiss();
  return (
    <Pressable onPress={() => dismiss(onOpenHistory)} accessibilityRole="button" style={style}>
      {children}
    </Pressable>
  );
}

/**
 * One of the three verbs: the main one filled, the second one soft, and the one
 * that takes the item out of the pantry with no surface at all.
 */
function ActionButton({
  icon,
  label,
  onPress,
  hint,
  tone = "soft",
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  /** What the button does, for screen readers, when two words cannot say it. */
  hint?: string;
  tone?: "main" | "soft" | "quiet";
}) {
  const { colors } = useTheme();
  /*
   * Every verb here leaves this sheet, so every one goes through the sheet's
   * own dismiss rather than firing while the Modal is still up.
   *
   * Two of the three now open a Modal of their own — the purchase form and the
   * list picker — which is exactly the hazard lib/modal-nav.ts exists about: on
   * iOS UIKit refuses to present a second view controller while one is already
   * presenting, so the form never appears and the tab is left under a
   * transparent sheet eating every touch. `dismiss` runs the action once the
   * native window is really gone, which is a thing the `visible` prop cannot
   * tell anybody — it goes false a whole exit animation early.
   *
   * Applied to all three rather than only to the two that need it today. The
   * third is a toast now and could grow a dialog next month, and "remember to
   * add the deferral" is the convention this codebase has already watched fail
   * four times.
   */
  const dismiss = useSheetDismiss();
  const ink = { main: colors.accentInk, soft: colors.ink, quiet: colors.muted }[tone];
  return (
    <Pressable
      onPress={() => dismiss(onPress)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={[
        styles.action,
        tone !== "quiet" && styles.half,
        tone === "main" && { backgroundColor: colors.accent },
        tone === "soft" && { backgroundColor: colors.accentSoft },
      ]}
    >
      <Ionicons name={icon} size={20} color={tone === "soft" ? colors.accent : ink} />
      {/* Two lines allowed: a truncated verb is not a verb. */}
      <Text style={[styles.actionText, { color: ink }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Name block and the delete control, top-aligned so the icon stays level
  // with the first line of a name that wraps to two.
  headRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  // Pulled into the corner so a full-size target does not indent the icon.
  trash: {
    width: 44,
    height: 44,
    marginTop: -8,
    marginRight: -11,
    alignItems: "center",
    justifyContent: "center",
  },
  /*
   * The pinned header's own padding, because it is no longer inside the
   * ScrollView's contentContainer and would otherwise sit flush to the edges.
   */
  pinnedHead: { paddingHorizontal: spacing.lg },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
    rowGap: spacing.xs,
  },
  tag: {
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    // Keeps one very long list name from pushing the sheet wide; the name
    // itself truncates inside the chip rather than the row overflowing.
    maxWidth: "100%",
  },
  tagText: { fontSize: 12, fontWeight: "700" },

  actions: { flexDirection: "row", gap: spacing.sm },
  action: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs + 2,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
  },
  half: { flex: 1, minWidth: 0 },
  // Sentence case at reading size: a button, not a legend.
  actionText: { flexShrink: 1, textAlign: "center", fontSize: 15, fontWeight: "600" },

  section: { gap: spacing.sm },
  sectHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  why: {
    width: 44,
    height: 36,
    marginRight: -11,
    alignItems: "center",
    justifyContent: "center",
  },
  cadence: { gap: spacing.sm },
  tile: { borderRadius: radii.md, justifyContent: "center" },
  auto: { minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  days: { flexDirection: "row", gap: spacing.sm },
  day: { flex: 1, minWidth: 0, minHeight: 64, alignItems: "center" },
  unit: { fontSize: 13, fontWeight: "600" },

  // Capped so a long item name plus the presets can't push the Done row off a
  // short screen — the content scrolls instead. The cap itself is applied
  // inline (cardCap, from the window); flexShrink is the static half that lets
  // it actually squeeze rather than the card overflowing it.
  sheet: {
    flexShrink: 1,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  // flexGrow 0 so a short item sizes the sheet to its own content instead of
  // stretching to the cap; flexShrink 1 so a long one gives way to it.
  scrollArea: { flexGrow: 0, flexShrink: 1 },
  /*
   * ONE spacing system, not two.
   *
   * This gap and a marginTop on every card were both in play, so each seam was
   * the sum of the two — which is most of the empty space the sheet was
   * carrying. The gap owns the rhythm now and no card adds to it. It is also
   * the only thing between the sections: no rules, no boxes.
   */
  content: { padding: spacing.lg, gap: spacing.lg },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  done: { alignItems: "center", paddingVertical: spacing.sm },
});
