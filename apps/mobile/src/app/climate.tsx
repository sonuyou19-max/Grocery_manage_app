import { Ionicons } from "@expo/vector-icons";

import type { ItemCategory } from "@korb/shared";
import { router, useLocalSearchParams } from "expo-router";
import { goBack } from '@/lib/navigate';
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  SectionList,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/pressable";
import { Safe } from "@/components/safe";

import { Basket, type BasketItem } from "@/components/basket";
import { EcoBar } from "@/components/eco-bar";
import { EmptyState } from "@/components/empty-state";
import { cascade } from "@/lib/cascade";
import { Frosted } from "@/components/frosted";
import { ItemEmoji } from "@/components/item-emoji";
import { ListPickerSheet } from "@/components/list-picker-sheet";
import { MeshBackground } from "@/components/mesh-background";
import {
  RangePicker,
  RANGES,
  withinRange,
  type Range,
} from "@/components/range-picker";
import { heavyHitters } from "@/lib/eco";
import { haptics } from "@/lib/haptics";
import { ecoScoreFor } from "@/lib/item-carbon";
import { BASKETS } from "@/lib/list-tint";
import { hasStopped, normalizeKey } from "@/lib/pantry-intel";
import { settleLayout } from "@/lib/settle-layout";
import {
  cachedSwaps,
  fetchSwaps,
  hydrateSwaps,
  type SwapResult,
  type SwapRung,
} from "@/lib/swaps";
import { useHomeListAdd } from "@/lib/use-home-list-add";
import { useSwapItem } from "@/lib/use-swap-item";
import { SwapScale } from "@/components/swap-scale";
import { useToast } from "@/components/toast";
import { useHousehold } from "@/store/household";
import { useLocale } from "@/store/locale";
import { usePantryIntel } from "@/store/pantry-intel";
import { DURATION, EASE } from '@/lib/motion';
import { radii, spacing, type, useTheme } from "@/theme";

/**
 * The Climate Mix, in full: the score, the heavy things you buy, and what is
 * good right now.
 *
 * ---------------------------------------------------------------------------
 * Pull, never push
 * ---------------------------------------------------------------------------
 *
 * lib/eco.ts records that a suggested-substitutions feature was built here once
 * and deleted, because "generic advice is noise… the lecture is the part people
 * uninstall over". That judgement stands and this page is built around it
 * rather than against it.
 *
 * The difference is who starts the conversation. The deleted version showed
 * everyone the same eight swaps unasked. Here the rows are the reader's OWN
 * purchases, they say nothing but what was bought, and the alternatives exist
 * only behind a deliberate tap on one of them. A reader who never taps is never
 * advised — they just see what they buy. That is why the hint under a row reads
 * "tap for lighter alternatives" and not "try swapping this".
 *
 * The same rule shapes the copy inside: the three rungs are names and a badge,
 * with no reasons, no targets and no encouragement. A shopper who opens the row
 * has already had the thought; finishing it for them is the part that grates.
 */

/**
 * Which section a row belongs to.
 *
 * One member, and kept as a union rather than deleted: the SectionList still
 * needs a sticky header, and "In season right now" moved to its own card on the
 * Insights tab rather than being cut — so this page may well gain a second
 * section again.
 */
type Part = "heavy";

export default function ClimateScreen() {
  const { colors } = useTheme();
  /*
   * The window the card was showing, handed over on the way in, and adjustable
   * here afterwards.
   *
   * Read defensively rather than cast: route params arrive as strings from a URL
   * and a deep link can carry anything. An unknown value falls back to the same
   * default the card starts on, so a bad link shows the ordinary screen instead
   * of an empty one.
   */
  const params = useLocalSearchParams<{ range?: string }>();
  const [range, setRange] = useState<Range>(
    (RANGES as readonly string[]).includes(params.range ?? "")
      ? (params.range as Range)
      : "month",
  );
  const { t, language, region } = useLocale();
  const { stats, purchases } = usePantryIntel();
  const insets = useSafeAreaInsets();
  const { addToHomeList, addToChosenList } = useHomeListAdd();
  const { planSwap, applySwap, undoSwap } = useSwapItem();
  const { showToast } = useToast();
  const { members } = useHousehold();

  useEffect(() => {
    void hydrateSwaps();
  }, []);

  // Quantised to the hour rather than read fresh, or every memo below becomes a
  // dependency of the clock and recomputes on each render. Same reasoning as the
  // Insights tab's minute. An hour is plenty: nothing here changes faster.
  const hour = Math.floor(Date.now() / 3_600_000);
  const now = useMemo(() => hour * 3_600_000, [hour]);

  const tracked = useMemo(
    () => Object.values(stats).filter((s) => !hasStopped(s)),
    [stats],
  );

  /*
   * The PURCHASE LOG, not the pantry, and the distinction is the whole reason
   * this is written out rather than reaching for `stats`.
   *
   * The card this page opens from scores `ecoPurchases` — one entry per logged
   * purchase, so buying cheese four times counts four times. Scoring the pantry
   * instead counts each tracked item once, which is a different question with a
   * different answer: the first build of this page did exactly that and would
   * have shown a different number under the same title, one tap apart.
   *
   * `category` falls back to the pantry only when the log has none, matching
   * the card: the log has carried its own since 0023, and the recorded category
   * is the one the user may have corrected by hand.
   */
  const statsByKey = useMemo(() => {
    const m = new Map<string, (typeof tracked)[number]>();
    for (const s of tracked) m.set(s.key, s);
    return m;
  }, [tracked]);

  const allPurchases = useMemo(
    () =>
      purchases.map((p) => ({
        name: p.name,
        category: p.category ?? statsByKey.get(p.key)?.category ?? null,
        store: p.store,
        at: p.at,
        bio: p.bio,
      })),
    [purchases, statsByKey],
  );

  // Scoped like the card, and to the same window: the count is PURCHASES, so
  // unscoped it only ever climbs and describes the install rather than the shop.
  const ecoPurchases = useMemo(
    () => withinRange(allPurchases, range, now),
    [allPurchases, range, now],
  );

  const eco = useMemo(
    () =>
      ecoScoreFor(
        ecoPurchases.map((p) => ({
          name: p.name,
          category: p.category ?? ("other" as ItemCategory),
          bio: p.bio,
        })),
      ),
    [ecoPurchases],
  );

  // Same array the score reads, so a heavy hitter is always one of the
  // purchases the number above it was computed from.
  const heavy = useMemo(() => heavyHitters(ecoPurchases), [ecoPurchases]);

  // What the score was read from, newest first, for the basket it stands on.
  const bought = useMemo<BasketItem[]>(() => {
    const seen = new Map<string, BasketItem>();
    for (const p of [...ecoPurchases].sort((a, b) => b.at - a.at)) {
      const key = normalizeKey(p.name);
      if (!key || seen.has(key)) continue;
      seen.set(key, { key, name: p.name, category: p.category ?? "other" });
      if (seen.size === 15) break;
    }
    return [...seen.values()];
  }, [ecoPurchases]);

  /*
   * The button under the scale: use this INSTEAD OF the heavy item, not as well as it.
   *
   * Two shapes, and which one you get is decided by the data rather than by a
   * setting. See lib/use-swap-item for why the second is the common one.
   */
  const onSwap = (from: string, alt: SwapRung) => {
    haptics.success();
    // The rung's real category, so the item lands classified and does NOT
    // trigger a categorize call — resolveIfUnknown fires precisely on "unknown
    // name, category other", which is what this used to pass.
    const category = alt.category ?? ("other" as ItemCategory);
    const plan = planSwap(from, alt.name, category);

    /*
     * Nothing open to replace — the ordinary case, because heavy hitters come
     * from the purchase log rather than from any list.
     *
     * One tap, no confirmation. Tapping (+) already said "I want this"; asking
     * again would be the app doubting an intent it just received. What the user
     * does NOT know is why nothing was replaced, so the toast says it: the
     * sentence carries the information the confirmation would have carried,
     * without costing a decision.
     */
    if (plan.targets.length === 0) {
      if (!addToHomeList(alt.name, category)) {
        // No usable home list. Rare, and the picker is the honest answer —
        // there is genuinely nowhere for this to go without asking.
        setPendingAdd({ name: alt.name, category });
        return;
      }
      showToast(t("climate.swapNotOpen", { from, to: alt.name }));
      return;
    }

    const listNames = [...new Set(plan.targets.map((target) => target.listName))];
    /*
     * Named, not counted. "Replace it on 2 lists" is a number the user has to
     * take on trust; "on Weekly shop and Aldi run" is something they can check
     * against what they remember before saying yes.
     */
    const body = t("climate.swapConfirmBody", {
      from,
      to: alt.name,
      lists: listNames.join(", "),
    });
    /*
     * A claim is somebody else's trip. Editing a row they have said they are
     * getting is not forbidden — households are cooperative, not locked — but it
     * is the kind of thing you want to be told before you do it, not after.
     */
    const claimed = plan.claimedByOthers[0];
    const warning = claimed
      ? `\n\n${t("climate.swapClaimed", { who: nameFor(claimed.item.claimedBy) })}`
      : "";

    Alert.alert(t("climate.swapConfirmTitle", { to: alt.name }), `${body}${warning}`, [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("climate.swapConfirm"),
        onPress: () => {
          const undo = applySwap(plan);
          haptics.success();
          showToast(
            t("climate.swapDone", { from, to: alt.name, lists: listNames.join(", ") }),
            { label: t("common.undo"), onPress: () => undoSwap(undo) },
          );
        },
      },
    ]);
  };

  // A claim stores a user id; the household roster is the only place a name for
  // it exists. Same fallback as the list screen, for the member who has since
  // left.
  const nameFor = (userId: string | null): string =>
    (userId ? members.find((m) => m.user_id === userId)?.display_name?.trim() : "") ||
    t("claim.someone");

  /*
   * The list picker, reached only when the replacement has nowhere to go.
   *
   * Deliberately not the default path. This is a browsing screen, and a modal
   * asking "which list?" on every tap would interrupt the reading it exists
   * for — so the alternative goes to its home list without asking, and this
   * opens only when there is no usable home: a brand-new item on a device whose
   * lists were all deleted, or a first sign-in where the local ids no longer
   * resolve.
   */
  const [pendingAdd, setPendingAdd] = useState<{
    name: string;
    category: ItemCategory;
  } | null>(null);

  /** The one open row, by name. Null when everything is closed. */
  const [openName, setOpenName] = useState<string | null>(null);
  const [swaps, setSwaps] = useState<Record<string, SwapResult>>({});

  // Bring the row to the top as it opens: on a short phone the scale would
  // otherwise unfold under the edge of the screen, and a tap show nothing.
  const listRef = useRef<SectionList<string[], { part: Part; data: string[][] }>>(null);
  const openAt = openName == null ? -1 : heavy.findIndex((h) => h.name === openName);
  const answered = openName != null && swaps[openName] !== undefined;
  useEffect(() => {
    if (openAt < 0) return;
    const frame = requestAnimationFrame(() =>
      // One past the row: 0 is the section's own heading.
      listRef.current?.scrollToLocation({ sectionIndex: 0, itemIndex: openAt + 1, animated: true }),
    );
    return () => cancelAnimationFrame(frame);
    // And once more when the answer makes the row taller.
  }, [openAt, answered]);

  const toggle = (name: string) => {
    haptics.tick();
    // The accordion, and the "close the other one" rule, in one line: setting a
    // new name closes whatever was open because only one can be the open one.
    settleLayout();
    const next = openName === name ? null : name;
    setOpenName(next);
    // An 'error' is not an answer, so reopening the row asks again. A cached
    // 'none' or a real set of rungs is, and does not.
    if (!next || (swaps[next] !== undefined && swaps[next] !== "error")) return;

    const cached = cachedSwaps(name, language);
    if (cached) {
      setSwaps((prev) => ({ ...prev, [name]: cached }));
      return;
    }
    void fetchSwaps(name, language).then((res) => {
      // Straight into state whichever it is: the row has to stop spinning even
      // when the answer is "nothing" or "could not ask". A spinner that never
      // ends is the worst way to say either.
      setSwaps((prev) => ({ ...prev, [name]: res }));
    });
  };

  const sections = useMemo(() => {
    /*
     * Still an array of arrays, and still a SectionList, with one section in it.
     *
     * Heavy hitters are one per row, because a row opens into a scale that wants
     * the whole width. The category rides along so the row's picture can
     * resolve, and how often it was bought.
     */
    const out: { part: Part; data: string[][] }[] = [];
    if (heavy.length > 0) {
      out.push({ part: "heavy", data: heavy.map((h) => [h.name, h.category, String(h.times)]) });
    }
    return out;
  }, [heavy]);

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.safe} edges={["top"]}>
        <View style={styles.header}>
          <Pressable
            onPress={() => goBack()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
          >
            <Ionicons name="chevron-back" size={26} color={colors.ink} />
          </Pressable>
          <View style={styles.grow}>
            <Text style={[type.h2, { color: colors.ink }]}>
              {t("eco.cardTitle")}
            </Text>
            {/* The card's own count, verbatim. Same number under the same title
                on both sides of the tap. */}
            <Text style={[type.sub, { color: colors.muted }]}>
              {t("eco.cardHint", { count: eco.total })}
            </Text>
          </View>
          <RangePicker value={range} onChange={setRange} />
        </View>

        {eco.score == null ? (
          <EmptyState
            icon="leaf-outline"
            title={t("climate.emptyTitle")}
            body={t("climate.emptyBody")}
          />
        ) : (
          <SectionList
            ref={listRef}
            sections={sections}
            keyExtractor={(row, i) => `${row.join("|")}-${i}`}
            stickySectionHeadersEnabled
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.list,
              // Clear of the system gesture bar: this route covers the tab bar,
              // so the inset is all that is under the last row.
              { paddingBottom: insets.bottom + spacing.xxl },
            ]}
            ListHeaderComponent={<Hero eco={eco} items={bought} />}
            renderSectionHeader={({ section }) => (
              /* `over="mesh"` is the translucent fill, not the opaque one: rows
                 should be visible sliding under the heading, which is the whole
                 point of a sticky one. On iOS Frosted is a real blur; on
                 Android it is a 90% wash, because a live blur there costs a
                 full-screen snapshot per frame and this app spent a release
                 removing them — see scripts/check-blur.mjs. */
              <Frosted over="mesh" style={styles.sectionHead}>
                <Text style={[type.h3, { color: colors.ink }]} accessibilityRole="header">
                  {t("climate.heavyTitle")}
                </Text>
                {/* Said once, here, and not again under every row. */}
                <Text style={[type.sub, { color: colors.muted }]}>
                  {t("climate.tapForSwaps")}
                </Text>
              </Frosted>
            )}
            renderItem={({ item, index }) => (
                <HeavyRow
                  name={item[0]}
                  category={item[1] as ItemCategory}
                  times={Number(item[2])}
                  order={index}
                  open={openName === item[0]}
                  swaps={swaps[item[0]]}
                  onToggle={() => toggle(item[0])}
                  onAdd={(alt) => onSwap(item[0], alt)}
                />
            )}
          />
        )}
      </Safe>

      <ListPickerSheet
        visible={pendingAdd != null}
        title={pendingAdd ? t("climate.addAlt", { item: pendingAdd.name }) : undefined}
        items={pendingAdd ? [{ display: pendingAdd.name, category: pendingAdd.category }] : []}
        onCancel={() => setPendingAdd(null)}
        onPick={(listId, listName) => {
          const pick = pendingAdd;
          setPendingAdd(null);
          if (!pick) return;
          // addToChosenList, not addToHomeList: the user has just told us where
          // this goes, and that answer becomes the item's home for next time.
          addToChosenList(listId, listName, pick.name, pick.category);
        }}
      />
    </View>
  );
}

/* ------------------------------------------------------------------- hero */

/** Below this the score is not "green" and there is no leaf. */
const GREEN_SCORE = 70;

function Hero({ eco, items }: { eco: ReturnType<typeof ecoScoreFor>; items: BasketItem[] }) {
  const { scheme } = useTheme();
  const { width } = useWindowDimensions();
  const { t } = useLocale();
  const green = (eco.score ?? 0) >= GREEN_SCORE;

  return (
    <View style={styles.hero}>
      <Basket
        items={items}
        tint={BASKETS[scheme][0]}
        width={Math.min(width - spacing.lg * 2, 400)}
        size={38}
        style={styles.basket}
      >
        <View style={styles.scoreRow}>
          <Text style={[type.display, styles.onBasket]}>{eco.score}</Text>
          <Text style={[type.body, styles.onBasket]}>{t("eco.outOf")}</Text>
          {green && <Sparkle />}
        </View>
      </Basket>
      <EcoBar shares={eco.shares} counts={eco.counts} />
    </View>
  );
}

/**
 * A leaf that breathes, for a score in the green.
 *
 * Opacity and scale only, on the UI thread, on one view — the cheapest kind of
 * loop there is. This app has a hard budget rule about continuous animation
 * (see components/frosted.tsx: an always-on pre-draw listener saturated the UI
 * thread and made every other animation stall), so a celebration has to cost
 * almost nothing or not exist. Two interpolated properties on a single node
 * costs almost nothing.
 */
function Sparkle() {
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: DURATION.breathe, easing: EASE.move }),
        withTiming(0, { duration: DURATION.breathe, easing: EASE.move }),
      ),
      -1,
      false,
    );
    // Cancelled on unmount. An infinite repeat with no teardown keeps running
    // against a view that has gone — scan-overlay's own note says exactly this,
    // and this one never had the return.
    return () => cancelAnimation(pulse);
  }, [pulse]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 + pulse.value * 0.45,
    transform: [{ scale: 0.92 + pulse.value * 0.12 }],
  }));
  return (
    <Animated.View style={style}>
      <Ionicons name="leaf" size={24} color="#FFFFFF" />
    </Animated.View>
  );
}

/* -------------------------------------------------------------- the rows */

function HeavyRow({
  name,
  category,
  times,
  order,
  open,
  swaps,
  onToggle,
  onAdd,
}: {
  name: string;
  /** The purchases' own category, so the emoji can fall back to something true. */
  category: ItemCategory;
  times: number;
  order: number;
  open: boolean;
  /** undefined = not asked yet; otherwise see SwapResult. */
  swaps: SwapResult | undefined;
  onToggle: () => void;
  onAdd: (alt: SwapRung) => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { t } = useLocale();

  return (
    <Animated.View entering={cascade(order)}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint={t("climate.tapForSwaps")}
        style={styles.row}
      >
        {/* No impact dot. Every row under "Heavy hitters" is a heavy hitter, so
            the colour was the same on all of them. */}
        <ItemEmoji name={name} category={category} size={34} />
        <View style={styles.grow}>
          <Text style={[type.body, { color: colors.ink }]} numberOfLines={2}>
            {name}
          </Text>
          <Text style={[type.sub, { color: colors.muted }]}>{t("eco.cardHint", { count: times })}</Text>
        </View>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={18}
          color={colors.muted}
        />
      </Pressable>

      {open && (
        <View style={[styles.drawer, { backgroundColor: colors.accentSoft }]}>
          <SwapScale
            name={name}
            category={category}
            swaps={swaps}
            width={width - spacing.lg * 2 - spacing.md * 2}
            onBuy={onAdd}
          />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1, backgroundColor: "transparent" },
  grow: { flex: 1, minWidth: 0 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  list: { paddingHorizontal: spacing.lg },
  // Room under the score before the first heading, so the hero reads as its own
  // thing rather than as the top of the first section.
  // And above it, for the back row standing over the basket's own box.
  hero: { gap: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xl },
  basket: { alignSelf: "center" },
  scoreRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "center",
    gap: spacing.sm,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
  },
  onBasket: { color: "#FFFFFF" },
  sectionHead: {
    paddingVertical: spacing.sm,
    // Bleeds through the list's own horizontal padding, or rows slide past
    // uncovered in the margins either side of the heading.
    marginHorizontal: -spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 60,
  },
  // The soft tint that says "this belongs to the row above". accentSoft rather
  // than a new colour: it is already the app's "this is a related surface" fill.
  drawer: {
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
});
