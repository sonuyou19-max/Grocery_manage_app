import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useEffect, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import {
  LayoutAnimation,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { ItemCategory } from "@korb/shared";

import { AnimatedMoney } from "@/components/animated-money";
import { BalanceBar } from "@/components/balance-bar";
import { BalanceDonut } from "@/components/balance-donut";
import { Card } from "@/components/card";
import { EcoBar } from "@/components/eco-bar";
import { Pressable } from "@/components/pressable";
import {
  RangePicker,
  withinRange,
  type Range,
} from "@/components/range-picker";
import { OverflowSheet, RankedRow } from "@/components/overflow-sheet";
import { RangeCard } from "@/components/range-card";
import { InsightsTeaser } from "@/components/insights-teaser";
import { PlusBadge } from "@/components/plus-badge";
import { Screen } from "@/components/screen";
import { Segmented } from "@/components/segmented";
import { useSheetDismiss } from "@/components/sheet";
import { SupermarketBadge } from "@/components/supermarket-badge";
import { WeeklyRecapCard } from "@/components/weekly-recap-card";
import { SpendTrendChart } from "@/components/spend-trend-chart";
import { categoryLabel, CATEGORY_ORDER } from "@/lib/categorize";
import { haptics } from "@/lib/haptics";
import {
  heaviestStaple,
  weeklyEco,
  type EcoScore,
  type EcoWeek,
  type HeaviestStaple,
} from "@/lib/eco";
import { ItemEmoji } from "@/components/item-emoji";
import { CATEGORY_EMOJI } from "@/lib/item-emoji";
import { CATEGORY_PICTURE } from "@/lib/item-picture";
import { ecoScoreFor } from "@/lib/item-carbon";
import { basketBalance, basketItems } from "@/lib/nutrition";
import { hasStopped } from "@/lib/pantry-intel";
import { bandForRegion, inSeason, PRODUCE_EMOJI, PRODUCE_PICTURE } from "@/lib/seasonal";
import {
  cheaperStoreHints,
  spendByStore,
  type CheaperHint,
  type StoreSpend,
} from "@/lib/price-intel";
// `priced` is imported under a longer name on purpose. As `priced` it sat one
// character away from the `pricedItems` array below, and `priced.length` — the
// arity of a function, which is 1 — type-checked perfectly as a number and shipped
// "1 priced" onto a Spending card totalling €0.00. See the card itself.
import {
  priced as pricedPurchases,
  priceMoves,
  spendTrend,
  weekStartOf,
  type PriceMove,
} from "@/lib/purchase-log";
import { settleLayout } from "@/lib/settle-layout";
import { startOver, useClimateRange } from "@/lib/climate-range";
import { supermarketLabel } from "@/lib/supermarkets";
import { useLastPresent } from "@/lib/motion";
import { usePlusGate } from "@/lib/plus-gate";
import { PurchaseLedger } from "@/components/purchase-ledger";
import { ReceiptSlip, SLIP_PICTURES } from "@/components/receipt-slip";
import { useReceiptPictures } from "@/lib/use-receipt-pictures";
import { useReceipts } from "@/lib/use-receipts";
import { useAuth } from "@/store/auth";
import { useEntitlement } from "@/store/entitlement";
import { useGroceries } from "@/store/groceries";
import { HoldStill } from "@/store/hold-still";
import { useLocale, useT } from "@/store/locale";
import { usePantryIntel } from "@/store/pantry-intel";
import { radii, spacing, type, useTheme } from "@/theme";

type IconName = keyof typeof Ionicons.glyphMap;

/**
 * How many rows each card shows before handing off to the overflow sheet.
 *
 * Every one of these lists was already truncated or already bounded; what was
 * missing was the door. `cheaper` and `moves` sliced silently, so a household
 * with forty items cheaper somewhere else saw six and was never told the other
 * thirty-four existed — worse than a long card, because you cannot tell you are
 * missing anything. Stores are bounded at eighteen by the catalog, which is not
 * unbounded but is still more card than anyone reads.
 *
 * Spend-by-category deliberately has no entry here. It maxes out at ten rows
 * (CATEGORY_ORDER, zeros filtered) and the whole job of that card is showing
 * where the money went — putting the complete answer behind a tap would cost
 * more than the height it saves.
 */
const STAPLES_SHOWN = 5;
const MOVES_SHOWN = 5;
const STORES_SHOWN = 6;
const CHEAPER_SHOWN = 6;

/** Which card, if any, has its full list open in the overflow sheet. */
type Expanded = "staples" | "moves" | "stores" | "cheaper";

/** Derived on this screen rather than in a lib, so it is named here. */
interface StapleDatum {
  key: string;
  display: string;
  times: number;
  /**
   * The aisle, so the row can draw a glyph.
   *
   * From the PURCHASE, not from the pantry: the log records the category at the
   * time of buying, which is migration 0023's whole point — a category the user
   * corrected by hand survives a rebuild, and a staple that has since been
   * deleted from the pantry still knows what it was.
   */
  category: ItemCategory;
}

/**
 * Insights: a feed of what the app has learned about your shopping. Basket
 * balance (a rough food-group mix), your staples, and — once you log prices —
 * spending. Everything degrades gracefully while there isn't much data yet.
 *
 * Three states, not two:
 *
 *   guest   the whole tab is a blurred teaser — there is nothing of theirs to
 *           show, so the question being answered is "what is this for"
 *   free    their own real figures, for the last few weeks, with the three
 *           cards that need a longer history replaced by one that explains them
 *   Plus    everything
 *
 * The middle state only exists once billing is switched on server-side; until
 * then the tier is off and free reads identically to Plus. See lib/plus-gate.ts.
 *
 * Split into two components rather than an early return inside one, because
 * the screen below is full of useMemo and a conditional return above them
 * would change the hook count between renders — React throws "rendered fewer
 * hooks than expected" the moment a guest signs in, which is precisely the
 * transition this feature exists to encourage.
 *
 * The split also buys the stronger property: a guest's figures are never
 * computed at all, so no rendering slip can leak them through the blur.
 */
type Topic = "money" | "food" | "climate";

export default function InsightsScreen() {
  const { user } = useAuth();
  if (!user) return <InsightsTeaser />;
  return (
    <HoldStill>
      <SignedInInsights />
    </HoldStill>
  );
}

function SignedInInsights() {
  const { colors } = useTheme();
  const { t, money } = useLocale();
  const { lists } = useGroceries();
  const { stats, purchases } = usePantryIntel();
  const [ledgerFor, setLedgerFor] = useState<{ name: string; category: ItemCategory } | null>(null);
  const { historyCutoff } = useEntitlement();
  // The one definition, shared with the Pantry, the dashboard and the Vibe
  // Check. See lib/plus-gate.ts for why it is not two lines written here.
  const { locked } = usePlusGate();
  /*
   * The five most recent, and five is the whole reason there is a "See all".
   * A card is a glance; the receipt somebody wants to correct is nearly always
   * the one they just scanned, and a household's full history belongs on a
   * screen of its own rather than unrolled down a tab about spending.
   */
  /*
   * FREE, deliberately, and the gate sits on SCANNING instead.
   *
   * This card was briefly Plus-only. It is the wrong place for the wall: a
   * receipt already scanned is the shopper's own record, and a household that
   * loses sight of what it imported cannot check the numbers Insights is
   * computed from. Charging for the door and then also for the room behind it
   * is what makes a paywall feel like a hostage.
   *
   * So the archive stays open to everyone who has one, and the paid step is
   * making a new one — see listDetail's scan button.
   */
  const { receipts: recentReceipts, reload: reloadReceipts } = useReceipts(5);
  const picturesOf = useReceiptPictures(SLIP_PICTURES);
  /*
   * Re-read when this tab comes back, because the change worth catching is the
   * one made two screens away: correct a receipt, come back, and a list held
   * from the last render would still call it uncorrected.
   */
  useFocusEffect(
    useCallback(() => {
      reloadReceipts();
    }, [reloadReceipts]),
  );

  // The purchase log outlives the lists it came from, so these are the only
  // figures here that describe weeks rather than what's on a list right now.
  // Recomputed against a single `now` so the chart and the copy agree.
  //
  // Quantised to the minute, and that is not a detail. A raw Date.now() is a
  // new number on every render, and five useMemos below take `now` as a
  // dependency — so not one of them ever hit. Every render of this tab, for any
  // reason, walked the whole purchase log five times and rebuilt every derived
  // array, including the 39 row objects the staples sheet renders. The tab has
  // twenty-one cards; that work lands on the JS thread while the user is
  // touching the screen.
  //
  // Every consumer asks a question about days, weeks or months — "last 7 days",
  // "last 8 weeks", which week are we in, what's in season — so a boundary that
  // moves up to 60s late is invisible, and in exchange the memos below become
  // real memos.
  const minute = Math.floor(Date.now() / 60_000);
  const now = useMemo(() => minute * 60_000, [minute]);

  /**
   * How many weeks the free tier is showing, derived from the server's own
   * cutoff rather than repeated as a constant here. If the number in the SQL
   * changes, the sentence on screen changes with it.
   */
  const freeWeeks = Math.max(
    1,
    Math.round((now - (historyCutoff ?? now)) / (7 * 24 * 60 * 60 * 1000)),
  );
  // Eight weeks of bars over a four-week log would be half an empty chart, so
  // the axis follows whatever history this account actually has.
  const trend = useMemo(
    () => spendTrend(purchases, now, locked ? 4 : 8),
    [purchases, now, locked],
  );
  const moves = useMemo(() => priceMoves(purchases), [purchases]);
  const openHistory = (name: string) => {
    haptics.tick();
    setLedgerFor({ name, category: purchases.find((p) => p.name === name)?.category ?? "other" });
  };
  const hasTrend = trend.weeks.some((w) => w.count > 0);

  /**
   * One range per card, defaulting to a month.
   *
   * Held here rather than inside each card because the derivations below need
   * them, and because a card that owned its own state would reset every time
   * the tab re-rendered for an unrelated reason.
   */
  const [spendRange, setSpendRange] = useState<Range>("month");
  const [storeRange, setStoreRange] = useState<Range>("month");
  const [stapleRange, setStapleRange] = useState<Range>("month");
  // The one that has a page behind it with a picker of its own, so it is shared.
  const [ecoRange, setEcoRange] = useClimateRange();
  useEffect(() => startOver, []);
  // One state, not one flag per card: only ever one sheet is up, and four
  // booleans would let a bug open two Modals at once — which on Android is the
  // stacked-window hazard lib/modal-nav.ts exists for.
  const [topic, setTopic] = useState<Topic>("money");
  const [expanded, setExpanded] = useState<Expanded | null>(null);
  /*
   * Which card the sheet is SHOWING, which is not the same question once it is
   * closing. Sheet deliberately keeps its children mounted through the exit
   * animation so there is something to animate, so reading `expanded` directly
   * blanked the title and dropped every row on the frame the user tapped Done —
   * the sheet then spent its exit folding away empty.
   *
   * The fifth place this was worked out from scratch, and the one that found
   * the guard rather than the other way round. See useLastPresent.
   */
  const showing = useLastPresent(expanded);

  const cart = useMemo(
    () =>
      basketBalance(
        // basketItems, not every row on every list: a ticked row has been
        // bought and belongs to the Pantry, so counting it here described the
        // same groceries twice and left this card at its least accurate the
        // moment the shop was finished.
        basketItems(lists).map((it) => ({ name: it.name, category: it.category })),
      ),
    [lists],
  );
  // Stopped items are out of every reading here: they're history Korb keeps but
  // no longer tracks, so counting them would describe a pantry you don't have.
  const tracked = useMemo(
    () => Object.values(stats).filter((s) => !hasStopped(s)),
    [stats],
  );

  const pantry = useMemo(
    () =>
      basketBalance(
        tracked.map((s) => ({ name: s.display, category: s.category })),
      ),
    [tracked],
  );

  /**
   * Staples, counted over the chosen window from the purchase log.
   *
   * This used to read `sampleCount` off the pantry model, which is a lifetime
   * figure and therefore could not answer "what have I bought most THIS
   * quarter" at all. Counting the log instead makes the range control mean
   * something; the pantry model still owns prediction, which is a different
   * question.
   */
  const staples = useMemo(() => {
    const counts = new Map<string, StapleDatum>();
    for (const p of withinRange(purchases, stapleRange, now)) {
      const found = counts.get(p.key);
      if (found) found.times += 1;
      else
        counts.set(p.key, {
          key: p.key,
          display: p.name,
          times: 1,
          // The FIRST purchase in range decides the glyph. They are the same
          // item, so a later row disagreeing about its aisle is a correction
          // that has not reached the older rows rather than a second thing.
          category: p.category ?? 'other',
        });
    }
    return [...counts.values()].sort((a, b) => b.times - a.times);
  }, [purchases, stapleRange, now]);

  /** Category per item, looked up from the pantry — the log doesn't carry one. */
  const statsByKey = useMemo(() => {
    const m = new Map<string, (typeof tracked)[number]>();
    for (const s of tracked) m.set(s.key, s);
    return m;
  }, [tracked]);

  /**
   * Money comes from the PURCHASE LOG, never from the lists.
   *
   * This read `lists.flatMap(...)` — the items currently sitting on a list —
   * which meant editing a price after checking off silently rewrote history,
   * and deleting a list erased the spending that happened on it. What you spent
   * last Tuesday is a fact about last Tuesday; it must not move because a row
   * was edited today.
   *
   * Quantity and unit travel with the price. They used to be dropped here,
   * which is what made cheaperStoreHints compare a 1 L bottle against a 2 L one
   * and name the dearer shop as the bargain — the helper could not have been
   * right, because the data it needed never arrived.
   */
  const pricedItems = useMemo(
    () =>
      // `pricedPurchases` has already dropped every null price, so the narrowing
      // is a fact about the filter rather than an assumption about the data.
      pricedPurchases(purchases).map((p) => ({
        name: p.name,
        category: statsByKey.get(p.key)?.category ?? ("other" as ItemCategory),
        priceCents: p.priceCents as number,
        store: p.store,
        /*
         * Carried through, not dropped. Without these the cheaper-elsewhere
         * card compared €1.20 for 1 L against €2.00 for 2 L and named the
         * dearer shop as the bargain. See lib/price-intel.ts.
         *
         * `packs` is here for the second half of that same bug. quantity is ONE
         * pack's size, so without the count a four-pack of litre bottles at
         * €3.56 read as €3.56 a litre rather than €0.89 — and the card named
         * the shop that was more expensive, which is the exact failure the
         * comment above is about. Fixed once for quantity, and the pack count
         * was still being left behind.
         */
        quantity: p.quantity,
        unit: p.unit,
        packs: p.packs,
        // Carried so the range pickers can scope this array; the price helpers
        // ignore it, and a filter that had to re-join against `purchases` would
        // be a second source of truth for what "in this window" means.
        at: p.at,
      })),
    [purchases, statsByKey],
  );

  /**
   * One range per card, defaulting to a month.
   *
   * Held here rather than inside each card because the derivations below need
   * them, and because a card that owned its own state would reset every time
   * the tab re-rendered for an unrelated reason.
   */
  const spendScoped = useMemo(
    () => withinRange(pricedItems, spendRange, now),
    [pricedItems, spendRange, now],
  );
  const storeScoped = useMemo(
    () => withinRange(pricedItems, storeRange, now),
    [pricedItems, storeRange, now],
  );

  const spendTotal = spendScoped.reduce((sum, it) => sum + it.priceCents, 0);
  const spendByCat = useMemo(() => {
    const m = new Map<ItemCategory, number>();
    for (const it of spendScoped)
      m.set(it.category, (m.get(it.category) ?? 0) + it.priceCents);
    return CATEGORY_ORDER.map((c) => ({ category: c, cents: m.get(c) ?? 0 }))
      .filter((x) => x.cents > 0)
      .sort((a, b) => b.cents - a.cents);
  }, [spendScoped]);
  const storeSpend = useMemo(() => spendByStore(storeScoped), [storeScoped]);
  /*
   * Whether a store has EVER been priced, independent of the chosen range.
   *
   * The card used to be gated on the scoped result, so picking a range with no
   * store spend in it unmounted the whole card — including the range picker,
   * which is the only way back. Gating on the unscoped answer keeps the card
   * (and the picker) present whenever it has anything to say at all.
   */
  const hasStoreSpendEver = useMemo(
    () => spendByStore(pricedItems).some((x) => x.store != null),
    [pricedItems],
  );
  const cheaper = useMemo(() => cheaperStoreHints(pricedItems), [pricedItems]);

  /**
   * The eco figures, all from the purchase log rather than the live lists.
   *
   * Same reasoning as the money above: what you bought last Tuesday is a fact
   * about last Tuesday, and a score that moved because somebody edited a row
   * today would be unimprovable by definition. The live-list read lives on the
   * list screen, where it is about the shop you are doing right now.
   *
   * `category` is looked up from the pantry only as a fallback — the log has
   * carried its own since 0023, and the item's recorded category is the one the
   * user may have corrected by hand.
   */
  const ecoPurchases = useMemo(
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
  /*
   * Scoped like the money cards, and for a plainer reason than they are: this
   * count is PURCHASES, not items, so it only ever climbs. Unscoped it read
   * "312 purchases" for a household six months in — a number that describes the
   * install, not the shop, and which nothing on the card could be compared
   * against. A window makes the score answerable ("this month") and the count
   * finite.
   */
  const ecoScoped = useMemo(
    () => withinRange(ecoPurchases, ecoRange, now),
    [ecoPurchases, ecoRange, now],
  );

  /*
   * Whether this household has EVER logged something the climate card can
   * score — as opposed to whether the chosen window has any, which is
   * `ecoScoped` and is a different question entirely.
   *
   * The card used to mount on `eco.score != null`, and `eco` is computed from
   * `ecoScoped`. So picking "Last 7 days" in a quiet week removed the whole
   * card, and with it the range picker that had just been used — leaving no
   * way back to a window with data in it. See components/range-card.
   *
   * Unfiltered on purpose. `ecoScoreFor` answers null for an empty list, so
   * asking it about everything is the same question the card is for: is there
   * anything here to score, ever.
   */
  const hasEcoEver = useMemo(
    () =>
      ecoScoreFor(
        ecoPurchases.map((p) => ({
          name: p.name,
          category: p.category ?? ("other" as ItemCategory),
          bio: p.bio,
        })),
      ).score != null,
    [ecoPurchases],
  );

  const eco = useMemo(
    () =>
      ecoScoreFor(
        ecoScoped.map((p) => ({
          name: p.name,
          category: p.category ?? ("other" as ItemCategory),
          bio: p.bio,
        })),
      ),
    [ecoScoped],
  );
  const ecoWeeks = useMemo(
    () => weeklyEco(ecoPurchases, now, weekStartOf, locked ? 4 : 8),
    [ecoPurchases, now, locked],
  );
  /**
   * The one heavy thing this household buys most. Null until it has been bought
   * three times — below that it is a meal, not a habit, and the sentence says
   * "regularly" out loud.
   */
  // Scoped with the score, or the card would say "this month" above a
  // sentence about a habit from last spring.
  const heaviest = useMemo(() => heaviestStaple(ecoScoped), [ecoScoped]);

  /** Two scored weeks is the minimum that can show a direction. */
  const ecoScored = ecoWeeks.filter((w) => w.score != null);

  return (
    <Screen
      title={t("tabs.insights")}
      /* The tier sits on the status line, exactly as it does on the dashboard,
         instead of in a card at the foot of the tab. That card was the last
         thing you reached after scrolling every chart — the worst place to
         explain a subscription and the worst place to notice a trial running
         out. Up here it is the same badge, in the same slot, saying the same
         three things (Plus / Plus · N days / Unlock Plus), and it opens the
         same screen. One description of Plus, one way in. */
      subtitle={
        <View style={styles.statusRow}>
          <Text style={[type.sub, { color: colors.muted }]}>
            {t("insights.subtitle")}
          </Text>
          <PlusBadge />
        </View>
      }
    >
      {/* Plus. The recap is the only card here that costs money to produce —
          one AI call per household per week — so it is also the one whose
          price and paid status line up without argument. */}
      {!locked && <WeeklyRecapCard />}

      {/*
        Three questions, one at a time.

        This tab had grown to a dozen cards of the same weight in one scroll —
        spending, then climate, then stock, then spending again — and finding any
        of them was a matter of remembering how far down it was. What is money
        going on, what are we eating, and what does it weigh on the climate are
        separate visits, so they are separate shelves. No card was taken away.
      */}
      <Segmented
        segments={[
          { key: "money", label: t("insights.tabMoney") },
          { key: "food", label: t("insights.tabFood") },
          { key: "climate", label: t("insights.tabClimate") },
        ]}
        value={topic}
        onChange={setTopic}
      />

      {topic === "money" && (
        <>
          {/* Spend across weeks, from the purchase log — this is the only card that
              survives deleting the list the prices were logged on. */}
          {hasTrend && (
            <Card order={1}>
              <CardHead
                icon="stats-chart-outline"
                title={t("insights.trendTitle")}
                hint={t("insights.trendWeeks", { count: trend.weeks.length })}
              />
              <View style={styles.heroRow}>
                <AnimatedMoney
                  value={trend.averageCents}
                  style={[type.h1, { color: colors.ink }]}
                />
                <Text style={[type.sub, { color: colors.muted }]}>
                  {t("insights.trendPerWeek")}
                </Text>
              </View>
              {trend.weekOverWeekCents != null && (
                <View style={styles.deltaRow}>
                  <Ionicons
                    name={trend.weekOverWeekCents >= 0 ? "arrow-up" : "arrow-down"}
                    size={14}
                    // Neither direction is good or bad — spending more isn't a
                    // failure — so this stays ink, not a status colour.
                    color={colors.muted}
                  />
                  {/*
                    A PERCENTAGE ONLY WHILE IT IS STILL READ AS A PROPORTION.
                
                    This said "5797% more than the week before", which was
                    arithmetically correct: €117 against a week where a single
                    €1,98 item had been logged. Nobody reads 5797% as a
                    proportion — it is a number that has stopped meaning anything,
                    on a card whose whole job is to mean something.
                
                    A grocery week is often not a base worth dividing by. People
                    shop fortnightly, do one big shop and three top-ups, go away.
                    So past a quadrupling the card shows the MONEY, which cannot
                    explode because subtraction has no denominator, and which
                    answers the question a percentage was standing in for.
                  */}
                  <Text style={[type.sub, { color: colors.muted }]}>
                    {trend.weekOverWeek != null && Math.abs(trend.weekOverWeek) < 3
                      ? t(
                          trend.weekOverWeek >= 0
                            ? "insights.trendUp"
                            : "insights.trendDown",
                          { percent: Math.abs(Math.round(trend.weekOverWeek * 100)) },
                        )
                      : t(
                          trend.weekOverWeekCents >= 0
                            ? "insights.trendUpMoney"
                            : "insights.trendDownMoney",
                          { amount: money(Math.abs(trend.weekOverWeekCents)) },
                        )}
                  </Text>
                </View>
              )}
              <SpendTrendChart
                weeks={trend.weeks}
                currentWeekStart={weekStartOf(now)}
                peakWeekStart={trend.peak?.weekStart ?? null}
                averageCents={trend.averageCents}
              />
              <Text style={[type.sub, { color: colors.muted }]}>
                {t("insights.trendCaveat")}
              </Text>
              {/* The one sentence worth keeping from the Plus card that used to sit
                  at the foot of this tab. It belongs on the chart it is about: a
                  free reader looking at five weeks of bars needs to know the axis is
                  a tier boundary and not the whole of their history. Said plainly,
                  in the same breath as the caveat, and not as a sales pitch — the
                  badge in the header is where the selling happens. */}
              {locked && (
                <Text style={[type.sub, { color: colors.muted }]}>
                  {t("plus.showingWeeks", { count: freeWeeks })}
                </Text>
              )}
            </Card>
          )}

          {/* Two different empty states, and only one of them means "there is
              nothing to show here". No price has EVER been logged is the teaser
              below. This range happens to be empty is NOT: the card stays, with its
              picker, because unmounting it took away the only control that could
              get back to a range with data in it. */}
          {pricedItems.length > 0 ? (
            <RangeCard
              order={2}
              icon="cash-outline"
              title={t("insights.spendingTitle")}
              range={spendRange}
              onRange={setSpendRange}
              ever={pricedItems.length > 0}
              empty={spendScoped.length === 0}
            >
                <View style={styles.spendTotal}>
                  <Text style={[type.sub, { color: colors.muted }]}>
                    {t("insights.totalLogged")}
                  </Text>
                  <AnimatedMoney
                    value={spendTotal}
                    style={[type.h2, { color: colors.ink }]}
                  />
                </View>
                {spendByCat.map((x) => (
                  <View key={x.category} style={styles.row}>
                    {/*
                      `glyph`, not a name lookup. These rows are AISLES rather than
                      items — "Fruit & Veg" is not a thing anybody buys — so there is
                      no name to resolve and asking emojiFor to match a translated
                      category label would find nothing in six languages out of
                      seven. CATEGORY_EMOJI is keyed on the category itself and is
                      right in all of them.
                    */}
                    <ItemEmoji
                      name={x.category}
                      category={x.category}
                      glyph={CATEGORY_EMOJI[x.category]}
                      picture={CATEGORY_PICTURE[x.category]}
                    />
                    <Text style={[type.sub, styles.grow, { color: colors.ink }]}>
                      {categoryLabel(x.category, t)}
                    </Text>
                    <Text style={[type.sub, { color: colors.muted }]}>
                      {money(x.cents)}
                    </Text>
                  </View>
                ))}
            </RangeCard>
          ) : (
            <Card order={2}>
              <CardHead
                icon="pricetag-outline"
                title={t("insights.spendingTitle")}
                hint={t("insights.spendingOptional")}
              />
              <Text style={[type.sub, { color: colors.muted }]}>
                {t("insights.spendingEmpty")}
              </Text>
            </Card>
          )}

          {/* Spend per store — whenever a store has ever been priced. Scoped to the
              chosen range inside, so an empty range says so rather than vanishing. */}
          <RangeCard
            order={3}
            icon="storefront-outline"
            title={t("insights.whereTitle")}
            range={storeRange}
            onRange={setStoreRange}
            ever={hasStoreSpendEver}
            empty={storeSpend.length === 0}
          >
            {storeSpend.slice(0, STORES_SHOWN).map((s) => (
              <StoreRow key={s.store ?? "none"} spend={s} />
            ))}
            {storeSpend.length > STORES_SHOWN && (
              <ViewAllRow
                label={t("insights.viewAllShops", { count: storeSpend.length })}
                onPress={() => setExpanded("stores")}
              />
            )}
          </RangeCard>

          {/* pricedItems, the array — NOT the `priced` filter it came from.
              `priced.length` is a function's arity: permanently 1, never 0, and a
              perfectly valid number as far as TypeScript is concerned. So this card
              rendered on every account that had never entered a price, the empty
              state two branches down was unreachable, and the header read "1 priced"
              above a total of €0.00. */}
            {/*
              THE RECEIPTS, above the spending they are the evidence for.

              Placed here and not lower because of what it is for: everything below
              this card is arithmetic over the purchase log, and this is the only
              card on the tab from which a wrong number in that log can be fixed. A
              shopper who looks at a spending figure and thinks "that is not right"
              should find the way to check it in the same glance, not three screens
              further down.

              Hidden entirely when the household has never scanned one. An empty
              state here would be advertising a feature on a tab about numbers, and
              the place that offers scanning is the list screen where the receipt is
              actually in somebody's hand.
            */}
            {recentReceipts.length > 0 && (
              <Card order={4}>
                <CardHead
                  icon="receipt-outline"
                  title={t("receipts.title")}
                  action={
                    <Pressable
                      onPress={() => {
                        haptics.tick();
                        router.push("/receipts");
                      }}
                      accessibilityRole="button"
                      hitSlop={8}
                    >
                      <Text style={[type.sub, { color: colors.accent }]}>
                        {t("receipts.seeAll")}
                      </Text>
                    </Pressable>
                  }
                />
                <Text style={[type.sub, { color: colors.muted }]}>
                  {t("receipts.cardHint")}
                </Text>
                {/* Paper needs something to lie on: the card is white too. */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={[styles.slips, { backgroundColor: colors.accentSoft }]}
                  contentContainerStyle={styles.slipRow}
                >
                  {recentReceipts.map((r) => (
                    <ReceiptSlip
                      key={r.id}
                      receipt={r}
                      width={156}
                      pictures={picturesOf(r.id)}
                    />
                  ))}
                </ScrollView>
              </Card>
            )}

          {/* Items that cost more (or less) than they usually do. Plus: "usually"
              is a claim about the past, and five weeks is not enough past to make
              it. */}
          {!locked && moves.length > 0 && (
            <Card order={5}>
              <CardHead
                icon="swap-vertical-outline"
                title={t("insights.movesTitle")}
                hint={t("insights.movesHint")}
              />
              {moves.slice(0, MOVES_SHOWN).map((m) => (
                <MoveRow
                  key={m.key}
                  move={m}
                  onPress={() => openHistory(m.name)}
                />
              ))}
              {moves.length > MOVES_SHOWN && (
                <ViewAllRow
                  label={t("insights.viewAllMoves", { count: moves.length })}
                  onPress={() => setExpanded("moves")}
                />
              )}
            </Card>
          )}

          {/* Cheaper elsewhere — same item priced at 2+ stores. Plus: same reason.
              Comparing shops needs enough trips to have visited more than one.

              The figures are PER UNIT whenever the user gave a quantity, so they
              are labelled as such — "€1.00 / L" is a different claim from "€1.00",
              and somebody who logged a 2 L bottle has to be able to tell which one
              they are reading. */}
          {!locked && cheaper.length > 0 && (
            <Card order={6}>
              <CardHead
                icon="trending-down-outline"
                title={t("insights.cheaperTitle")}
                hint={t("insights.cheaperHint")}
              />
              {cheaper.slice(0, CHEAPER_SHOWN).map((h) => (
                <CheaperRow key={h.name} hint={h} onPress={() => openHistory(h.name)} />
              ))}
              {cheaper.length > CHEAPER_SHOWN && (
                <ViewAllRow
                  label={t("insights.viewAllCheaper", { count: cheaper.length })}
                  onPress={() => setExpanded("cheaper")}
                />
              )}
            </Card>
          )}
        </>
      )}

      {topic === "food" && (
        <>
          {cart.total > 0 && (
            <Card order={1}>
              <CardHead
                icon="nutrition-outline"
                title={t("insights.basketTitle")}
                hint={t("insights.basketHint", { count: cart.total })}
              />
              <BalanceBar slices={cart.slices} />
              {/* A route rather than a sheet, unlike everything else that expands
                  on this tab — see app/food.tsx. Whole footer is the
                  target, not just the chevron. */}
              <Pressable
                onPress={() => {
                  haptics.tick();
                  router.push("/food?of=basket");
                }}
                accessibilityRole="button"
                style={styles.basketMore}
              >
                <Text style={[type.sub, styles.grow, { color: colors.muted }]}>
                  {t("insights.basketNote")}
                </Text>
                <Text style={[type.sub, { color: colors.accent }]}>
                  {t("basket.seeAll")}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={colors.accent} />
              </Pressable>
            </Card>
          )}

          {/* Plus: HIDE, same reasoning. Staples is a list of names; without the
              names there is nothing to show. */}
          {/* `ever` is the unfiltered log, `empty` the chosen window. Mounted on
              `staples.length > 0` this card vanished — with its own range picker —
              the moment you asked it about a week you did not shop. */}
          {!locked && (
            <RangeCard
              order={2}
              icon="repeat-outline"
              title={t("insights.staplesTitle")}
              range={stapleRange}
              onRange={setStapleRange}
              ever={purchases.length > 0}
              empty={staples.length === 0}
              emptyMessage={t("insights.noneBoughtInRange")}
            >
              {/* Five, then a door. A household with sixty tracked items turned this
                card into most of the tab, and the sixtieth staple is not what
                anybody came for — but it should still be reachable. */}
              {staples.slice(0, STAPLES_SHOWN).map((s) => (
                <View key={s.key} style={styles.row}>
                  <StapleRow staple={s} />
                </View>
              ))}
              {staples.length > STAPLES_SHOWN && (
                <ViewAllRow
                  label={t("insights.viewAllStaples", { count: staples.length })}
                  onPress={() => setExpanded("staples")}
                />
              )}
            </RangeCard>
          )}

          {/* No per-item purchase history here. The Pantry already gives every item
              a history behind a tap, and a second copy on this tab was the same
              data twice — one row per item-and-shop, which also grew without bound
              and made Insights unreadable the more you shopped. Insights answers
              "where is my money going"; the Pantry answers "what happened with this
              one thing". See components/purchase-ledger.tsx for the surviving one. */}

          {/* Plus: HIDE, not prompt. A pantry mix is a ring and a legend — there is
              no shell worth leaving behind, and a locked one would just be a
              rectangle asking for money in the middle of the reader's own figures.
              The Plus card at the foot of the tab makes the offer once.

              No `hint` here, unlike the basket above: the total now sits in the
              middle of the ring, and the same count in both places was the header
              repeating what the chart already said. */}
          {!locked && pantry.total > 0 && (
            <Card order={3}>
              <CardHead
                icon="file-tray-full-outline"
                title={t("insights.pantryMixTitle")}
              />
              <BalanceDonut slices={pantry.slices} total={pantry.total} />
              {/* The same footer the basket card carries, to the same kind of
                  page — its other half. Whole footer is the target, not
                  just the chevron. */}
              <Pressable
                onPress={() => {
                  haptics.tick();
                  router.push("/food?of=pantry");
                }}
                accessibilityRole="button"
                style={styles.basketMore}
              >
                <Text style={[type.sub, styles.grow, { color: colors.muted }]}>
                  {t("insights.pantryMixNote")}
                </Text>
                <Text style={[type.sub, { color: colors.accent }]}>
                  {t("pantryMix.seeAll")}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={colors.accent} />
              </Pressable>
            </Card>
          )}

          {/* Nothing bought and nothing tracked yet. What is in season is true
              for everybody, so a first visit is not a blank shelf. */}
          {cart.total === 0 && purchases.length === 0 && pantry.total === 0 && (
            <SeasonCard now={now} order={1} />
          )}
        </>
      )}

      {topic === "climate" && (
        <>
          {/* FREE, and the only new card that is.
              The impact mix is what makes the dots on the list mean something —
              without a place that adds them up, a coloured dot is decoration. It is
              also the hook: somebody has to see the feature work before there is
              any reason to pay for its history. See lib/eco.ts for why the number
              is what it is. */}
          <EcoCard
            order={1}
            eco={eco}
            heaviest={heaviest}
            now={now}
            range={ecoRange}
            onRange={setEcoRange}
            /* Not `eco.score != null` — that is derived from the chosen window, so
               it hid the card and its own range picker together. See range-card. */
            ever={hasEcoEver}
          />

          {/* FREE, and ungated on data — it is a fact about the month rather than
              about the reader, so it is the one card a day-one install can show.
              Directly after the climate card on purpose: see EcoCard's header, which
              now depends on something good following it. */}
          <SeasonCard now={now} order={2} />

          {/* Plus: HIDE. A trend needs weeks, and the whole thing a free account is
              missing here IS the weeks — a locked shell would be an empty chart
              with a price on it. */}
          {!locked && ecoScored.length >= 2 && (
            <Card order={3}>
              <CardHead
                icon="trending-up-outline"
                title={t("eco.trendTitle")}
                hint={t("eco.trendHint", { count: ecoScored.length })}
              />
              <EcoTrend weeks={ecoWeeks} />
              {(() => {
                // First scored week against last. Not "this week vs last week":
                // one quiet week would swamp it, and the card is about a direction
                // over the window, which is what the bars behind it show.
                const first = ecoScored[0].score as number;
                const last = ecoScored[ecoScored.length - 1].score as number;
                const delta = last - first;
                if (Math.abs(delta) < 3) {
                  return (
                    <Text style={[type.sub, { color: colors.muted }]}>
                      {t("eco.trendFlat")}
                    </Text>
                  );
                }
                return (
                  <View style={styles.row}>
                    <Ionicons
                      name={delta > 0 ? "arrow-up" : "arrow-down"}
                      size={14}
                      color={delta > 0 ? colors.accent : colors.muted}
                    />
                    <Text style={[type.sub, styles.grow, { color: colors.ink }]}>
                      {t(delta > 0 ? "eco.trendUp" : "eco.trendDown", {
                        points: Math.abs(delta),
                      })}
                    </Text>
                  </View>
                );
              })()}
            </Card>
          )}
        </>
      )}

      {/* Last, where the three cards it stands in for would have been — so it
          is found at the end of the reader's own figures rather than in front
          of them. A free tab still ends with something to read. */}

      <OverflowSheet
        visible={expanded !== null}
        title={showing ? t(SHEET_TITLE[showing]) : ""}
        range={
          showing === "stores" ? storeRange : showing === "staples" ? stapleRange : undefined
        }
        onClose={() => setExpanded(null)}
      >
        {/* The sheet shows the SAME rows the card does, from the same arrays,
            just without the slice — so the two can never disagree about what a
            row says. Staples keep their rank column because that list is a
            ranking the reader is scanning by position; the others are not. */}
        {showing === "staples" &&
          staples.map((s, i) => (
            <RankedRow key={s.key} rank={i + 1}>
              <StapleRow staple={s} />
            </RankedRow>
          ))}
        {showing === "moves" &&
          moves.map((m) => (
            <AfterSheet key={m.key} open={() => openHistory(m.name)}>
              {(go) => <MoveRow move={m} onPress={go} />}
            </AfterSheet>
          ))}
        {showing === "stores" &&
          storeSpend.map((s) => <StoreRow key={s.store ?? "none"} spend={s} />)}
        {showing === "cheaper" &&
          cheaper.map((h) => (
            <AfterSheet key={h.name} open={() => openHistory(h.name)}>
              {(go) => <CheaperRow hint={h} onPress={go} />}
            </AfterSheet>
          ))}
      </OverflowSheet>

      <PurchaseLedger
        name={ledgerFor?.name ?? null}
        category={ledgerFor?.category ?? "other"}
        purchases={purchases}
        onClose={() => setLedgerFor(null)}
      />
    </Screen>
  );
}

/** The overflow sheet reuses each card's own title — it is the same list. */
const SHEET_TITLE: Record<Expanded, string> = {
  staples: "insights.staplesTitle",
  moves: "insights.movesTitle",
  stores: "insights.whereTitle",
  cheaper: "insights.cheaperTitle",
};

/**
 * The row of each expandable card, extracted so the card and the sheet render
 * one definition rather than two copies that drift.
 *
 * They read their own theme and locale instead of taking them as props, which
 * keeps the call sites to the datum alone — and keeps them at module scope,
 * where React can reconcile them across renders. Declared inside the screen
 * they would be new component types every render, and every row would remount
 * on every keystroke of state above them.
 */
function StapleRow({ staple }: { staple: StapleDatum }) {
  const { colors } = useTheme();
  const t = useT();
  return (
    <>
      {/* Resolved from the NAME, which is what ItemEmoji is for: these are
          items, and "Bananas" has a glyph of its own that the category's
          generic one would throw away. */}
      <ItemEmoji name={staple.display} category={staple.category} />
      <Text
        style={[type.body, styles.grow, { color: colors.ink }]}
        numberOfLines={1}
      >
        {staple.display}
      </Text>
      <Text style={[type.sub, { color: colors.muted }]}>
        {t("insights.boughtTimes", { count: staple.times })}
      </Text>
    </>
  );
}

function MoveRow({ move, onPress }: { move: PriceMove; onPress?: () => void }) {
  const { colors } = useTheme();
  const { t, money, unitName } = useLocale();
  const up = move.change > 0;
  /*
    The unit rides on the SECOND figure only: "€5.09 vs €6.05 / kg" says what
    both numbers are per without printing it twice, and it keeps the existing
    moveUp/moveDown strings unchanged in all seven languages.
  */
  const usual = move.unit
    ? `${money(move.baselineCents)} / ${unitName(move.unit)}`
    : money(move.baselineCents);
  const row = (
    <>
      <Ionicons
        name={up ? "trending-up" : "trending-down"}
        size={18}
        color={up ? colors.warn : colors.accent}
      />
      {/* The item's own glyph, resolved from the name and its category exactly
          as the staples card does — these are items, and a row of them should
          read the same wherever it appears. */}
      <ItemEmoji name={move.name} category={move.category ?? "other"} />
      {/* Two lines. On one, "18% up · €2.49 vs €2.11 / kg" took the room and the
          name was what gave way: "Appl…", "Tomat…", in every language. */}
      <View style={styles.grow}>
        <Text style={[type.body, { color: colors.ink }]} numberOfLines={1}>
          {move.name}
        </Text>
        <Text style={[type.sub, { color: colors.muted }]}>
          {t(up ? "insights.moveUp" : "insights.moveDown", {
            percent: Math.abs(Math.round(move.change * 100)),
            price: money(move.latestCents),
            usual,
          })}
        </Text>
      </View>
      {onPress && <Ionicons name="chevron-forward" size={16} color={colors.muted} />}
    </>
  );
  // Where the figure came from: every price paid for it, on a line.
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.row}>
      {row}
    </Pressable>
  ) : (
    <View style={styles.row}>{row}</View>
  );
}

/**
 * A row of the overflow sheet that opens the ledger, which is a sheet as well:
 * this one has to be gone first. The rows under "View all" did nothing when
 * tapped, while the same three on the card opened.
 */
function AfterSheet({
  open,
  children,
}: {
  open: () => void;
  children: (go: () => void) => ReactNode;
}) {
  const dismiss = useSheetDismiss();
  return children(() => dismiss(open));
}

function StoreRow({ spend }: { spend: StoreSpend }) {
  const { colors } = useTheme();
  const { t, money } = useLocale();
  return (
    <View style={styles.row}>
      {spend.store ? (
        <SupermarketBadge store={spend.store} size={20} />
      ) : (
        <Ionicons name="pricetag-outline" size={20} color={colors.muted} />
      )}
      <Text
        style={[type.sub, styles.grow, { color: colors.ink }]}
        numberOfLines={1}
      >
        {spend.store
          ? (supermarketLabel(spend.store) ?? spend.store)
          : t("insights.noStore")}
      </Text>
      <Text style={[type.sub, { color: colors.muted }]}>
        {money(spend.cents)}
      </Text>
    </View>
  );
}

function CheaperRow({ hint, onPress }: { hint: CheaperHint; onPress?: () => void }) {
  const { colors } = useTheme();
  const t = useT();
  const perUnitPrice = usePerUnitPrice();
  const row = (
    <View style={[styles.hintRow, onPress && styles.grow]}>
      <Text style={[type.body, { color: colors.ink }]} numberOfLines={1}>
        {hint.name}
      </Text>
      <View style={styles.hintDetail}>
        <SupermarketBadge store={hint.cheapStore} size={16} />
        {/* The saving is the point of the row, so the winning price is the only
            thing here set in a bold weight. The two prices were the same size,
            the same weight and one step apart in colour, which made the reader
            compare two numbers instead of being handed the answer. */}
        <Text style={[type.sub, styles.cheapPrice, { color: colors.accent }]}>
          {t("insights.cheaperAt", {
            price: perUnitPrice(hint.cheapCents, hint.perUnit),
            store: supermarketLabel(hint.cheapStore) ?? hint.cheapStore,
          })}
        </Text>
        {/* Still legible — it is half the comparison and removing it would
            leave a price with nothing to be cheaper THAN — but set back so the
            eye reaches it second. */}
        <Text style={[type.sub, styles.dearPrice, { color: colors.muted }]}>
          {t("insights.cheaperVs", {
            price: perUnitPrice(hint.lastCents, hint.perUnit),
          })}
        </Text>
      </View>
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.row}>
      {row}
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  ) : (
    row
  );
}

/**
 * The row that opens the sheet. Shared by all four cards so the affordance is
 * one thing wherever it appears — it was a one-off inside the staples card, and
 * the whole point of this pass is that a truncated list always says so.
 */
function ViewAllRow({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptics.tick();
        onPress();
      }}
      accessibilityRole="button"
      style={styles.moreRow}
    >
      <Text style={[type.sub, { color: colors.accent }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.accent} />
    </Pressable>
  );
}

/**
 * A price, labelled with the unit it is per — or plain, when it isn't.
 *
 * "€1.00" and "€1.00 / L" are different claims, and the cheaper-elsewhere card
 * shows whichever the underlying comparison actually made. Assembled here
 * rather than in price-intel because it needs the locale's own money
 * formatter, which is a screen concern.
 */
function usePerUnitPrice() {
  const { money, unitName } = useLocale();
  return (cents: number, unit: string | null) =>
    unit ? `${money(cents)} / ${unitName(unit)}` : money(cents);
}

/**
 * A card's header: icon, title, and either a static hint or a control.
 *
 * `hint` and `action` occupy the same corner and are mutually exclusive by
 * convention rather than by type — a card that wants a range picker has nothing
 * useful to also say there, and two things fighting for the right edge is how
 * the header starts wrapping in German.
 */
function CardHead({
  icon,
  title,
  hint,
  action,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.cardHead}>
      <Ionicons name={icon} size={20} color={colors.accent} />
      {/* The hint sits under the title, never beside it. Beside it, the two
          fought over one line and the title lost: "Preisänderungen" came out
          two letters wide and eight lines tall next to its own explanation. */}
      <View style={styles.grow}>
        <Text accessibilityRole="header" style={[type.h3, { color: colors.ink }]}>
          {title}
        </Text>
        {hint && !action ? (
          <Text style={[type.sub, { color: colors.muted }]}>{hint}</Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}

/**
 * The free climate card: the score, what it is made of, and two sentences.
 *
 * ---------------------------------------------------------------------------
 * Why the methodology note moved behind an (i)
 * ---------------------------------------------------------------------------
 *
 * "Counted by item, not by weight" is the most important sentence on the card
 * and also the one nobody needs twice. Printed permanently it was a caveat
 * competing with the finding, and once two more lines arrived below it the card
 * was four sentences of hedging around one number. Behind the (i) it is still
 * one tap from anybody who wants to know how the figure is made — and the same
 * gesture as the basket strip on the list screen, so the pattern is learned
 * once.
 *
 * ---------------------------------------------------------------------------
 * Something good still has to follow this card
 * ---------------------------------------------------------------------------
 *
 * Score, mix, then "the heaviest thing you buy" — three readings in a row that
 * are, at best, neutral. A feature whose every sentence is a shortcoming is one
 * people stop opening, which is why this card used to end on what is in season.
 *
 * That line is now SeasonCard, immediately below. The reasoning did not change
 * and neither did the reading order — the good news still lands right after the
 * shortcomings, it just has room to name six things instead of three and does
 * not have to borrow a climate card's last line to do it. If the two are ever
 * separated in the layout, this card goes back to ending on a shortcoming and
 * something else has to answer for that.
 */
/**
 * What is in season, as its own card.
 *
 * It was the last line of the climate card and a section at the foot of the
 * Climate Mix page. Both were the wrong home for it. Inside the climate card it
 * was a consolation prize appended to three neutral readings; on the Climate Mix
 * page it sat under "Heavy hitters", which made a list of good things read as a
 * footnote to a list of bad ones.
 *
 * It also does not belong to the climate feature in the way the rest of that
 * card does. Everything else there is computed from what the reader bought and
 * says something about them. This is a fact about the month — it needs no
 * purchases, no history and no Plus, and it is the one card a brand-new install
 * can show on day one.
 *
 * Free, and ungated on data for exactly that reason.
 */
function SeasonCard({ now, order }: { now: number; order?: number }) {
  const { colors } = useTheme();
  const { t, region } = useLocale();

  // Banded by the country chosen at setup — a Finn and a Sicilian do not have
  // the same June. See lib/seasonal.ts.
  const season = useMemo(
    () => inSeason(new Date(now), bandForRegion(region)),
    [now, region],
  );

  // Two columns, chunked here: six items is three tidy rows, and a name like
  // "fasolka szparagowa" needs half a card's width rather than a third.
  const rows = useMemo(() => {
    const out: (typeof season)[] = [];
    for (let i = 0; i < season.length; i += 2) out.push(season.slice(i, i + 2));
    return out;
  }, [season]);

  if (season.length === 0) return null;

  return (
    <Card order={order}>
      <CardHead icon="sunny-outline" title={t("climate.seasonTitle")} />
      {rows.map((row) => (
        <View key={row.join("|")} style={styles.seasonRow}>
          {row.map((key) => (
            <View key={key} style={styles.seasonCell}>
              {/* No impact dot. Every item here is seasonal produce, so a green
                  dot on all six marked nothing — it distinguished them from
                  nothing else on the card. The emoji already says what each one
                  is.

                  This used to add "the Climate page keeps its dots because
                  there the colour varies". It did not vary: every row under
                  Heavy hitters was hardcoded to the same red, for the same
                  reason these were all green. Both are gone now. */}
              <ItemEmoji
                name={key}
                category="fruit_veg"
                glyph={PRODUCE_EMOJI[key]}
                picture={PRODUCE_PICTURE[key]}
              />
              <Text
                style={[type.sub, styles.grow, { color: colors.ink }]}
                numberOfLines={2}
              >
                {t(`eco.season.${key}`)}
              </Text>
            </View>
          ))}
          {/* Holds a lone last item at half width rather than letting it stretch
              across and break the column the eye is following. Six divides by
              two, so this is defensive rather than reachable today. */}
          {row.length < 2 && <View style={styles.seasonCell} />}
        </View>
      ))}
    </Card>
  );
}

function EcoCard({
  eco,
  heaviest,
  now,
  range,
  onRange,
  ever,
  order,
}: {
  order?: number;
  eco: EcoScore;
  heaviest: HeaviestStaple | null;
  now: number;
  range: Range;
  onRange: (r: Range) => void;
  /**
   * Whether this household has ever logged anything scoreable — NOT whether the
   * chosen window has. See hasEcoEver, and components/range-card for the bug
   * that distinction exists to close.
   */
  ever: boolean;
}) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const [explained, setExplained] = useState(false);

  /*
   * Its own card rather than a <RangeCard>, because this header is not the
   * shared one: it carries an (i) that opens the methodology. What it does
   * share is the RULE — `ever` decides whether the card exists, the window only decides
   * what it says — and that is the part that was wrong.
   */
  if (!ever) return null;
  const emptyWindow = eco.score == null;

  return (
    <Card order={order}>
      <View style={styles.cardHead}>
        <Ionicons name="leaf-outline" size={18} color={colors.accent} />
        <Text
          accessibilityRole="header"
          style={[type.h3, styles.grow, { color: colors.ink }]}
        >
          {t("eco.cardTitle")}
        </Text>
        <RangePicker value={range} onChange={onRange} />
        <Pressable
          onPress={() => {
            haptics.tick();
            settleLayout();
            setExplained((v) => !v);
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t("eco.whatIsThis")}
        >
          <Ionicons
            name={
              explained ? "information-circle" : "information-circle-outline"
            }
            size={18}
            color={colors.muted}
          />
        </Pressable>
      </View>

      {/* The count sits with the score it describes rather than in the header.
          It was up there next to the title, which put two unrelated numbers a
          few pixels apart — a score of 69 beside "69 food items" read as one
          fact stated twice. */}
      {/* The window, not the household. A quiet week is a fact about the week
          — the card stays, the picker stays, and the way back to a range with
          shopping in it is exactly where it was. */}
      {emptyWindow ? (
        <Text style={[type.sub, { color: colors.muted }]}>
          {t("insights.noneBoughtInRange")}
        </Text>
      ) : (
        <>
          <View style={styles.heroRow}>
            <Text style={[type.h1, { color: colors.ink }]}>{eco.score}</Text>
            <Text style={[type.sub, styles.grow, { color: colors.muted }]}>
              {t("eco.outOf")}
            </Text>
            <Text style={[type.sub, { color: colors.muted }]}>
              {t("eco.cardHint", { count: eco.total })}
            </Text>
          </View>
          <EcoBar shares={eco.shares} counts={eco.counts} />
        </>
      )}
      {explained && (
        <Text style={[type.sub, { color: colors.muted }]}>
          {t("eco.cardNote")}
        </Text>
      )}

      {!emptyWindow && eco.bioCount > 0 && (
        /* Its own line, never folded into the bar. Organic is frequently higher
           carbon per kilo, so showing it as part of the impact mix would state
           something false; showing it beside is true and still gives credit. */
        <View style={styles.row}>
          <Ionicons name="leaf" size={16} color={colors.accent} />
          <Text style={[type.sub, styles.grow, { color: colors.ink }]}>
            {t("eco.bioCount", { count: eco.bioCount })}
          </Text>
        </View>
      )}

      {/* A fact, with no instruction attached. See heaviestStaple in eco.ts for
          why there is no "try swapping" on the end of it. */}
      {!emptyWindow && heaviest && (
        <View style={styles.row}>
          <Ionicons
            name="arrow-up-circle-outline"
            size={16}
            color={colors.muted}
          />
          <Text style={[type.sub, styles.grow, { color: colors.ink }]}>
            {t("eco.heaviest", { item: heaviest.name })}
          </Text>
        </View>
      )}

      {/* A route rather than a sheet, same as the basket card — see
          app/climate.tsx. Whole footer is the target, not just the chevron. */}
      <Pressable
        onPress={() => {
          haptics.tick();
          router.push("/climate");
        }}
        accessibilityRole="button"
        style={styles.basketMore}
      >
        <Text style={[type.sub, styles.grow, { color: colors.muted }]}>
          {t("climate.seeAll")}
        </Text>
        <Ionicons name="chevron-forward" size={16} color={colors.accent} />
      </Pressable>
    </Card>
  );
}

/**
 * The eco score across weeks, as columns.
 *
 * Deliberately not the spend chart with different numbers. Spend has no ceiling
 * so its bars are scaled to the tallest; a score is out of 100, so the bars are
 * scaled to 100 and a tall bar means "close to as good as it gets" rather than
 * "the biggest of these". A week with no score draws a stub, matching the spend
 * chart's rule that an empty week is data rather than a gap.
 */
function EcoTrend({ weeks }: { weeks: EcoWeek[] }) {
  const { colors } = useTheme();
  const { t, language } = useLocale();
  const dayMonth = new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
  });
  const first = weeks[0];

  return (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.ecoPlot}>
        {weeks.map((w) => (
          <View key={w.weekStart} style={styles.ecoColumn}>
            <View
              style={{
                height: w.score == null ? 2 : Math.max(2, (w.score / 100) * 56),
                width: 14,
                borderTopLeftRadius: 4,
                borderTopRightRadius: 4,
                backgroundColor: w.score == null ? colors.line : colors.accent,
              }}
            />
          </View>
        ))}
      </View>
      <View style={[styles.ecoAxis, { backgroundColor: colors.line }]} />
      <View style={styles.ecoLabels}>
        <Text style={[type.sub, { color: colors.muted }]}>
          {first ? dayMonth.format(new Date(first.weekStart)) : ""}
        </Text>
        <Text style={[type.sub, { color: colors.muted }]}>
          {t("insights.trendThisWeek")}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slips: { marginHorizontal: -spacing.lg, flexGrow: 0 },
  slipRow: { gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  // The seasonal grid. flex-start so a two-line name in one cell does not drag
  // the other cell's dot and emoji down to meet it.
  seasonRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  // Equal halves whatever the words: basis 0 is what makes the two share the row
  // evenly, and it is safe here because the parent row is full-width. In a
  // content-sized parent the same line collapses the cell to nothing — which is
  // how the pantry-mix legend lost its labels.
  seasonCell: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexBasis: 0,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  // Mirrors the dashboard's status row: wraps rather than squeezing the
  // subtitle, which is what broke the greeting into three lines last time.
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  grow: { flex: 1, minWidth: 0 },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.md,
    rowGap: spacing.xs,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  dot: { width: 10, height: 10, borderRadius: 5 },
  // The bar's footer doubles as the way into the detail page, so the note and
  // the affordance share a line rather than stacking two rows of chrome.
  basketMore: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  moreRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  ecoPlot: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    height: 56,
    gap: spacing.xs,
  },
  ecoColumn: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  ecoAxis: { height: StyleSheet.hairlineWidth, borderRadius: radii.sm },
  ecoLabels: { flexDirection: "row", justifyContent: "space-between" },
  /**
   * The gap <Card> used to apply BETWEEN these rows.
   *
   * Card sets `gap: spacing.sm` on its children, so wrapping a card's rows in
   * <Recalc> turns N spaced children into one — and the rows inside collapse
   * against each other. The wrapper has to carry the gap it displaced.
   */
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  spendTotal: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: spacing.xs,
  },
  // marginBottom, because the chart that follows draws its peak label at the
  // very top of its own box: without clearance the label sat on the baseline of
  // "a week, on average" and the two overlapped. flexWrap keeps the caption on
  // its own line when the amount is long or the translation is (pl:
  // "tygodniowo, średnio"), and alignItems baseline keeps them on one line when
  // it isn't.
  heroRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
    flexWrap: "wrap",
    marginBottom: spacing.sm,
  },
  deltaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    // Clears the peak's figure, which the chart prints above its own box.
    marginBottom: spacing.lg,
  },
  hintRow: { gap: spacing.xs, paddingVertical: spacing.xs },
  hintDetail: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    flexWrap: "wrap",
  },
  cheapPrice: { fontWeight: "700" },
  /**
   * 0.9, and that is the floor rather than a taste call.
   *
   * `muted` on a card is 5.84:1. This text is 13px, so AA wants 4.5:1, which
   * leaves room for a fade to about 0.9 — at 0.75 it lands on 3.39:1 and fails.
   * Most of the separation in this row therefore comes from weight, not from
   * value: the cheap price is bold accent, this stays regular. Fading it
   * further would trade a readable comparison for a slightly prettier one.
   */
  dearPrice: { opacity: 0.9 },
});
