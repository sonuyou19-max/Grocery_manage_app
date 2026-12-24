import { Ionicons } from '@expo/vector-icons';
import type { ItemCategory } from '@korb/shared';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import {
  Alert,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { EmptyState } from '@/components/empty-state';
import { ItemEmoji } from '@/components/item-emoji';
import { ListPickerSheet } from '@/components/list-picker-sheet';
import { PantryTeaser } from '@/components/pantry-teaser';
import { CoachMark } from '@/components/coach-mark';
import { Pressable } from '@/components/pressable';
import { PurchaseLedger } from '@/components/purchase-ledger';
import { Screen } from '@/components/screen';
import { PurchaseSheet } from '@/components/purchase-sheet';
import { SearchReveal } from '@/components/search-reveal';
import { Segmented, type Segment } from '@/components/segmented';
import { StapleSheet } from '@/components/staple-sheet';
import { StockTile } from '@/components/stock-tile';
import { TextPromptModal } from '@/components/text-prompt-modal';
import { useToast } from '@/components/toast';
import { SyncNote } from '@/components/sync-note';
import { categorizeSync } from '@/lib/categorize';
import { coachMarkDue, useCoachMark } from '@/lib/coach-marks';
import { haptics } from '@/lib/haptics';
import { cascade } from '@/lib/cascade';
import { DURATION, rubberBand, springTo } from '@/lib/motion';
import { usePlusGate } from '@/lib/plus-gate';
import {
  dueAt,
  isLowStat,
  hasStopped,
  lastBoughtLabel,
  listsHolding,
  normalizeKey,
  queuedKeys,
  sinceBoughtLabel,
  statusLabel,
  stillGoodDays,
  stockGeometry,
  type ItemStat,
  type StockTone,
} from '@/lib/pantry-intel';
import { Growing, sameRow, useEvent } from '@/lib/row';
import { settleLayout } from '@/lib/settle-layout';
import { useHomeListAdd } from '@/lib/use-home-list-add';
import { useAuth } from '@/store/auth';
import { useGroceries } from '@/store/groceries';
import { HoldStill } from '@/store/hold-still';
import { useT } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';
import { radii, spacing, type, useTheme } from '@/theme';

/*
 * No setLayoutAnimationEnabledExperimental call here, deliberately — see the
 * same note in components/store-groups.tsx. It is a no-op on the New
 * Architecture that warns in dev, and Fabric enables LayoutAnimations for
 * Android unconditionally, so there is nothing to switch on.
 */

type Colors = ReturnType<typeof useTheme>['colors'];

type Shelf = 'low' | 'stock' | 'rest';

/**
 * Pantry: the honest view of what Korb is tracking. Every item you check off a
 * list is learned here with a real burn-rate: how many days are left, on a green
 * tile while there is plenty and a yellow one when there is not.
 *
 * One shelf at a time, chosen from the row at the top. These were three
 * collapsible sections stacked in one scroll, two of them shut, so "what have we
 * got" was behind a chevron somewhere below everything that was running out.
 *
 * Swipe a row to snooze a prediction ("Still good", no hard delete) or send it to
 * a shopping list; the add button on the row does the second without needing to
 * know about the swipe. Search looks across all three shelves at once.
 */
/**
 * The gate. Signed out, the whole tab is a teaser.
 *
 * Two components rather than an early return, for the same reason as Insights:
 * the screen below is full of useMemo and a conditional return above them would
 * change the hook count between renders, so React throws the moment a guest
 * signs in — which is exactly the transition this exists to cause.
 */
export default function PantryScreen() {
  const { user } = useAuth();
  if (!user) return <PantryTeaser />;
  return (
    <HoldStill>
      <SignedInPantry />
    </HoldStill>
  );
}

function SignedInPantry() {
  const { colors } = useTheme();
  const t = useT();
  // Shared with Insights and the dashboard — see lib/plus-gate.ts.
  const { locked, requirePlus } = usePlusGate();
  const {
    stats,
    purchases,
    logPurchase,
    markAlmostOut,
    markStillGood,
    setStaple,
    setStopped,
    forgetItem,
  } = usePantryIntel();
  const { addToHomeList, addToChosenList } = useHomeListAdd();
  const { lists } = useGroceries();
  const { showToast } = useToast();
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [shelf, setShelf] = useState<Shelf>('low');
  // The item awaiting a list-picker choice (null when the picker is closed).
  const [pendingAdd, setPendingAdd] = useState<ItemStat | null>(null);
  // The item whose restock settings are open. Held by key, not by value, so the
  // sheet re-reads from `stats` and reflects each change as it's made.
  const [stapleKey, setStapleKey] = useState<string | null>(null);
  const [ledgerFor, setLedgerFor] = useState<{ name: string; category: ItemCategory } | null>(null);
  // The item whose purchase form is open. By value rather than by key: the form
  // is about a shop that already happened, so nothing it shows should change
  // underneath it while somebody is filling it in.
  const [recording, setRecording] = useState<
    { key: string; display: string; category: ItemCategory } | null
  >(null);
  /** The staple sheet is mounted exactly while `stapleKey` is set. */

  // To the minute. Every row is handed this, and a clock that has moved on by
  // three milliseconds would be a reason for all of them to draw again.
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  // Stopped items are split off before anything else: every count, section and
  // prediction on this screen is about what Korb is actively tracking.
  const { items, stopped } = useMemo(() => {
    const all = Object.values(stats);
    return {
      items: all.filter((s) => !hasStopped(s)).sort((a, b) => dueAt(a) - dueAt(b)),
      stopped: all
        .filter(hasStopped)
        .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0)),
    };
  }, [stats]);

  const q = query.trim().toLowerCase();
  const searching = q.length > 0;

  // Anything sitting unticked on a shopping list is, by the user's own hand,
  // running low — that's what putting it on the list *means*. A tick anywhere
  // cancels it again, including on a different list: see queuedKeys, which owns
  // the rule so it can be tested against the case that broke it.
  const queued = useMemo(() => queuedKeys(lists), [lists]);

  // The lists holding whichever item's sheet is open — tagged under its name so
  // "have I already put this on a list?" is answerable without leaving here.
  const stapleLists = useMemo(
    () =>
      stapleKey
        ? listsHolding(lists, stapleKey).map((l) => ({ id: l.id, name: l.name }))
        : [],
    [lists, stapleKey],
  );

  // The rule itself lives in lib/pantry-intel so the dashboard can describe the
  // same state without restating it — restating it is how the two screens came
  // to disagree in the first place.
  const isLow = useCallback((s: ItemStat) => isLowStat(s, queued, now), [queued, now]);

  const { low, stocked } = useMemo(() => {
    const matches = (s: ItemStat) => !q || s.display.toLowerCase().includes(q);
    const low: ItemStat[] = [];
    const stocked: ItemStat[] = [];
    for (const s of items) {
      if (!matches(s)) continue;
      (isLow(s) ? low : stocked).push(s);
    }
    return { low, stocked };
  }, [items, q, isLow]);

  const stoppedMatches = useMemo(
    () => (q ? stopped.filter((s) => s.display.toLowerCase().includes(q)) : stopped),
    [stopped, q],
  );

  // The stopped shelf only exists while something is on it, so resuming the last
  // item there has to land somewhere.
  const showing: Shelf = shelf === 'rest' && stopped.length === 0 ? 'low' : shelf;
  const segments: Segment<Shelf>[] = [
    { key: 'low', label: t('pantry.runningLow'), count: low.length },
    { key: 'stock', label: t('pantry.inStock'), count: stocked.length },
  ];
  if (stopped.length > 0) {
    segments.push({ key: 'rest', label: t('stopped.badge'), count: stopped.length });
  }

  // "I've stopped buying this": out of every forward-looking reading, history
  // kept. Reversible in one tap from the toast, and in one tap from the section
  // it lands in after that.
  const onStopBuying = (item: ItemStat) => {
    setStapleKey(null);
    setStopped(item.key, true);
    haptics.success();
    /*
     * Undo, not "Buying again" — the two are different operations and the
     * difference matters exactly here.
     *
     * Resuming restarts the countdown, which is right when you have decided to
     * buy something again. Undo means the tap should never have happened, so
     * the item goes back to precisely what it was: same last-bought date, same
     * snooze. Restarting the clock on the button somebody reached for to
     * prevent a change would destroy the one field the stop was preserving.
     */
    showToast(t('stopped.toastStopped', { item: item.display }), {
      label: t('common.undo'),
      onPress: () => {
        setStopped(item.key, false, { restartClock: false });
        haptics.tick();
      },
    });
  };

  /*
   * Delete for good: the item and every purchase ever logged against it.
   *
   * Confirmed here rather than in the sheet because the warning has to name
   * what else disappears, and only this screen knows. The purchase log is what
   * Insights is computed FROM — spending, staples, cheaper-elsewhere, the
   * impact score — so erasing an item's log silently rewrites four cards on
   * another tab. A user who is told that and proceeds has made a choice; one
   * who is not has had data taken.
   *
   * Shopping lists are deliberately left alone. A row on a list is a thing
   * somebody intends to buy, possibly the person holding a different phone in
   * a different shop right now, and quietly removing it from under them is a
   * worse surprise than the item returning. If it IS bought later, it comes
   * back as a fresh item with one purchase and no history, which is exactly
   * what the pantry should say about it — so the message promises that rather
   * than hiding it.
   */
  const onDelete = (item: ItemStat) => {
    Alert.alert(
      t('forget.title', { item: item.display }),
      t('forget.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('forget.confirm'),
          style: 'destructive',
          onPress: () => {
            setStapleKey(null);
            forgetItem(item.key);
            haptics.success();
            showToast(t('forget.toast', { item: item.display }));
          },
        },
      ],
    );
  };

  const onWake = (item: ItemStat) => {
    settleLayout();
    setStopped(item.key, false);
    haptics.success();
    showToast(t('stopped.toastResumed', { item: item.display }));
  };

  /*
   * Swipe right: the item's fine — teach the model to wait longer (no delete).
   *
   * The toast is the only thing that says what happened. This swipe takes the
   * row out of Running low, so the whole visible result is a row disappearing —
   * which reads as a delete, and is the opposite of what the gesture means. The
   * number comes from stillGoodDays so it is the same number markStillGood is
   * about to apply, not a second guess at it.
   *
   * Read before the write, and asserted that way: the number has to be derived
   * from the stat as it stands, and the day this reads from the store instead
   * of from a captured one the order becomes the whole of that.
   */
  const onStillGood = (item: ItemStat) => {
    const days = stillGoodDays(item);
    markStillGood(item.key);
    haptics.tick();
    showToast(t('pantry.stillGoodToast', { item: item.display, count: days }));
  };

  // Swipe left: send the item back to its home list without interrupting. Only
  // when it has no usable home do we ask which list.
  const onAddToList = (item: ItemStat) => {
    haptics.snap();
    if (addToHomeList(item.display, item.category)) {
      markAlmostOut(item.key);
      haptics.success();
      return;
    }
    setPendingAdd(item);
  };

  const pickList = (listId: string, listName: string) => {
    const item = pendingAdd;
    setPendingAdd(null);
    if (!item) return;
    addToChosenList(listId, listName, item.display, item.category);
    markAlmostOut(item.key);
    haptics.success();
  };

  /*
   * Two tips on one screen, and only ever one of them at a time.
   *
   * The swipe is the thing the whole tab is built around and the least
   * discoverable, so it goes first; the details tap waits until the swipe tip
   * has been dealt with, which in practice means a later visit. Stacking both
   * would put a second dimmed overlay on screen the instant the first is
   * dismissed, which reads as the app nagging.
   *
   * `low.length > 0` is the readiness gate: a tip pointing at the first row is
   * only sensible once there IS a first row, which on a new install is several
   * shops away.
   */
  const coachRef = useRef<ComponentRef<typeof View>>(null);
  const swipeCoach = useCoachMark('pantrySwipe', low.length > 0, coachRef);
  const detailsCoach = useCoachMark(
    'pantryDetails',
    low.length > 0 && !swipeCoach.visible && coachMarkDue('pantrySwipe') === false,
    coachRef,
  );

  // The same functions every render, so a row redraws when ITS item changes and
  // not when any of the other eighty does. See lib/row.
  const onRowStillGood = useEvent(onStillGood);
  const onRowAdd = useEvent(onAddToList);
  const onRowOpen = useEvent((item: ItemStat) => {
    haptics.tick();
    setStapleKey(item.key);
  });

  const renderRows = (rows: ItemStat[]) => (
    <View style={styles.rowStack}>
      <Growing items={rows}>
        {(item, i) => (
        /*
         * The cascade goes on a wrapper, not on the row.
         *
         * PantrySwipeRow already owns a transform — the swipe — driven by a
         * shared value on the UI thread. An entering animation on the same view
         * writes the same property from the layout-animation side, and the two
         * fight: a row swiped while the screen is still arriving snaps back to
         * wherever the entrance had got to.
         *
         * The wrapper is also what makes the numbering right. `i` restarts at
         * zero for each section, which is what you want — a collapsed section
         * expanding should cascade from its own top, not continue a count from
         * whatever was above it.
         *
         * There is deliberately no `exiting` and no `layout`. Both were here, and
         * both are retractions. The `layout` left rows overlapping with a hole
         * where one used to be; the `exiting` kept a swiped row alive on the
         * native side while the rows around it were being re-sorted, which is a
         * shape the library is known to crash on, and the app was closing on
         * exactly that swipe. A row that is leaving now fades itself out FIRST
         * and is removed once that has finished: see `leaves` below.
         */
        <Animated.View key={item.key} entering={cascade(i)}>
        <PantrySwipeRow
          /* Only the first row of the FIRST section carries a coach ref, and
             collapsable={false} inside the row keeps Android from flattening
             the view away — a flattened view measures nothing. */
          coachRef={i === 0 && rows === low ? coachRef : undefined}
          item={item}
          now={now}
          queued={queued.has(item.key)}
          colors={colors}
          // Whether "still good" takes it off the shelf it is on.
          leaves={rows === low && !queued.has(item.key)}
          onStillGood={onRowStillGood}
          onAddToList={onRowAdd}
          onOpen={onRowOpen}
        />
        </Animated.View>
        )}
      </Growing>
    </View>
  );

  const stoppedShelf = (
    <View style={styles.rowStack}>
      <Text style={[type.sub, { color: colors.muted }]}>{t('stopped.sectionHint')}</Text>
      {stoppedMatches.map((item) => (
        <RestingRow
          key={item.key}
          item={item}
          now={now}
          colors={colors}
          onWake={() => onWake(item)}
        />
      ))}
    </View>
  );

  // Only for search results, which mix all three shelves and so need saying which
  // is which. Browsing one shelf, the pill above it is the heading.
  const heading = (text: string) => (
    <Text accessibilityRole="header" style={[type.h3, { color: colors.ink }]}>
      {text}
    </Text>
  );

  return (
    <>
      <Screen
        title={t('tabs.pantry')}
        // Nothing once there is a pantry: the counts are on the shelves below.
        subtitle={items.length === 0 ? t('pantry.subtitleEmpty') : undefined}
        /*
         * The one thing you come here to add, in the corner opposite the
         * title.
         *
         * It was a green "+ Track item" pill floating over the bottom-right of
         * the list. Two problems with that on this screen in particular: it sat
         * on top of the rows it was meant to sit beside — a pantry of 85 items
         * always has a row underneath it — and a floating pill is the loudest
         * control the app has, spent on the action people take least often
         * here. Items mostly arrive by being ticked off a list, not by being
         * typed in.
         *
         * At display size beside the title it is unmissable without hovering
         * over anything, and it reads as part of the header rather than as
         * something laid over the content.
         */
        headerAction={
          <View style={styles.headerActions}>
            {items.length > 0 && !searchOpen && (
              <Pressable
                onPress={() => {
                  haptics.tick();
                  setSearchOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('pantry.search')}
                style={styles.headerBtn}
              >
                <Ionicons name="search" size={25} color={colors.accent} />
              </Pressable>
            )}
            <TrackButton onPress={() => setAdding(true)} />
          </View>
        }
      >
        <SyncNote />
        {items.length === 0 && stopped.length === 0 ? (
          <EmptyState
            icon="file-tray-full-outline"
            title={t('pantry.emptyTitle')}
            body={t('pantry.emptyBody')}
          />
        ) : (
          <>
            {searchOpen ? (
              <SearchReveal
                value={query}
                placeholder={t('pantry.search')}
                onChangeText={setQuery}
                onClose={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
              />
            ) : (
              <Segmented segments={segments} value={showing} onChange={setShelf} />
            )}

            {searching ? (
              low.length + stocked.length + stoppedMatches.length === 0 ? (
                <EmptyState
                  icon="search-outline"
                  title={t('pantry.noMatchesTitle')}
                  body={t('pantry.noMatchesBody', { query: query.trim() })}
                />
              ) : (
                <>
                  {low.length > 0 && (
                    <View style={styles.section}>
                      {heading(t('pantry.runningLow'))}
                      {renderRows(low)}
                    </View>
                  )}
                  {stocked.length > 0 && (
                    <View style={styles.section}>
                      {heading(t('pantry.inStock'))}
                      {renderRows(stocked)}
                    </View>
                  )}
                  {stoppedMatches.length > 0 && (
                    <View style={styles.section}>
                      {heading(t('stopped.section'))}
                      {stoppedShelf}
                    </View>
                  )}
                </>
              )
            ) : showing === 'rest' ? (
              stoppedShelf
            ) : items.length === 0 ? (
              /* Everything is resting: say so rather than showing an empty shelf
                 next to one the user can actually act on. */
              <EmptyState
                icon="bag-remove-outline"
                title={t('stopped.allStoppedTitle')}
                body={t('stopped.allStoppedBody')}
              />
            ) : (showing === 'low' ? low : stocked).length > 0 ? (
              // Keyed by shelf, so changing over puts a fresh set of rows on it
              // instead of morphing one shelf's into the other's.
              <View key={showing}>{renderRows(showing === 'low' ? low : stocked)}</View>
            ) : (
              <Text style={[type.bodyRegular, styles.nothing, { color: colors.muted }]}>
                {showing === 'low' ? t('pantry.nothingLow') : t('pantry.nothingHere')}
              </Text>
            )}
          </>
        )}
      </Screen>

      <TextPromptModal
        visible={adding}
        title={t('pantry.trackTitle')}
        placeholder={t('pantry.trackPlaceholder')}
        confirmLabel={t('pantry.trackConfirm')}
        onCancel={() => setAdding(false)}
        /*
         * ---------------------------------------------------------------------
         * THE NAME IS HALF THE ANSWER, SO IT IS HALF THE FLOW
         * ---------------------------------------------------------------------
         *
         * This used to call `logPurchase(clean, category)` right here — one
         * purchase, dated now, with nothing else asked. That is a guess wearing
         * a record: the whole pantry model is built from WHEN things were
         * bought, and a made-up date teaches it a cadence nobody shopped.
         *
         * So the name prompt hands straight to the purchase form, the same one
         * the item sheet opens, and the write happens ONCE at the end of it.
         * Nothing is recorded here — not the item, not a placeholder, not a
         * purchase — which is what makes it impossible to record twice.
         *
         * Backing out of the form therefore adds nothing at all. That is the
         * right reading of a cancelled flow: somebody who abandons "when did
         * you buy it" has not told us they own it either, and an item with an
         * invented date is worse than no item.
         *
         * `TextPromptModal` submits through useSheetDismiss, so this runs once
         * its window is really gone — which is what lets it open a second one.
         * See lib/modal-nav for the four times that was got wrong.
         */
        onSubmit={(name) => {
          const clean = name.trim();
          setAdding(false);
          if (!clean) return;
          setRecording({
            // The key the purchase will be filed under, computed the same way
            // logPurchase computes it. The sheet only reads it to know when it
            // has been handed a different item and should reset its fields.
            key: normalizeKey(clean),
            display: clean,
            category: categorizeSync(clean),
          });
        }}
      />
      <CoachMark
        visible={swipeCoach.visible}
        rect={swipeCoach.rect}
        textKey="coach.pantrySwipe"
        gesture="swipeBoth"
        onDismiss={swipeCoach.dismiss}
        onSkipAll={swipeCoach.skipAll}
      />
      <CoachMark
        visible={detailsCoach.visible}
        rect={detailsCoach.rect}
        textKey="coach.pantryDetails"
        gesture="tap"
        onDismiss={detailsCoach.dismiss}
        onSkipAll={detailsCoach.skipAll}
      />
      <StapleSheet
        item={stapleKey ? stats[stapleKey] ?? null : null}
        /* Computed here rather than inside the sheet: this screen already holds
           the lists, and the sheet stays a presentational component that can be
           rendered from anywhere with whatever the caller knows. */
        lists={stapleLists}
        onClose={() => setStapleKey(null)}
        onChange={(patch) => {
          if (stapleKey) setStaple(stapleKey, patch);
        }}
        onStopBuying={() => {
          const item = stapleKey ? stats[stapleKey] : null;
          if (item) onStopBuying(item);
        }}
        onDelete={() => {
          const item = stapleKey ? stats[stapleKey] : null;
          if (item) onDelete(item);
        }}
        /*
         * The three verbs, wired to what this screen already does.
         *
         * Every one of them existed and none was reachable from the sheet:
         * "still good" and "add to list" were swipe gestures on the row behind
         * it, and logging a purchase was a text prompt on the tab. A sheet that
         * reports a shortage and offers a toggle sends the reader somewhere
         * else to act on what it just told them.
         *
         * The sheet CLOSES on all three. Each one changes the reading the sheet
         * is showing — a purchase resets the cycle, using it up brings the due
         * date forward — so staying open would leave a stale set of numbers on
         * screen with no sign they had moved.
         */
        /*
         * Add purchase opens a FORM, and the form is a second Modal.
         *
         * So this only records which item to record against; the sheet itself
         * closes through `useSheetDismiss` (see PurchaseButton in
         * staple-sheet), and the form opens once this one's native window is
         * actually gone. Opening it here on the next line is the exact
         * modal-over-modal bug check-modal-nav exists about — on iOS UIKit
         * simply refuses the second presentation and the tab locks up under an
         * invisible sheet.
         */
        onAddPurchase={() => {
          const item = stapleKey ? stats[stapleKey] : null;
          if (!item) return;
          setStapleKey(null);
          setRecording({ key: item.key, display: item.display, category: item.category });
        }}
        onAddToList={() => {
          const item = stapleKey ? stats[stapleKey] : null;
          if (!item) return;
          setStapleKey(null);
          // The same path the swipe takes, list picker and all.
          onAddToList(item);
        }}
        purchases={purchases}
        /* Plus gates this by PROMPTING, not hiding.
           The row stays in the settings sheet because an item visibly HAS a
           history — the pantry above it already says "last bought yesterday",
           so hiding the way in would look like a missing feature rather than a
           paid one.

           Both outcomes leave this sheet, so both wait for it to close. It used
           to be wrapped in `guard`, which put the close INSIDE the unlocked
           branch — so a free account pushed the paywall under a Modal that was
           still up and got a blank screen. Closing is not part of either
           branch; it is what happens before either can run. */
        /* No deferral here any more, and that is the fix.

           This used to wrap the follow-up in `useDeferUntilClosed(stapleKey !=
           null)` — keyed on VISIBLE, which goes false a whole exit animation
           before the Modal's window is gone. StapleSheet's row now goes through
           the Sheet's own `dismiss`, which keys on `mounted`. See HistoryRow. */
        onOpenHistory={() => {
          const item = stapleKey ? stats[stapleKey] : null;
          if (!item) return;
          if (locked) requirePlus();
          else setLedgerFor({ name: item.display, category: item.category });
        }}
      />

      {/*
        The form behind "Add purchase".

        Rendered here rather than inside StapleSheet because it REPLACES it:
        two bottom sheets cannot be on screen at once, and the pantry is the
        only thing that knows both are its own. What it hands back is a draft,
        not a write — `logPurchase` is this screen's to call, the same call the
        one-tap version made, with the four fields somebody actually filled in.
      */}
      <PurchaseSheet
        item={recording}
        onClose={() => setRecording(null)}
        onSave={(draft) => {
          const it = recording;
          setRecording(null);
          if (!it) return;
          logPurchase(it.display, it.category, draft);
          showToast(
            /* The date read back, because it is the field somebody may have
               just changed and the only one they cannot check afterwards
               without opening the ledger. Not lowercased to fit a sentence:
               `toLowerCase` on a translated string is a small bet against
               seven languages, and the em dash makes the case moot. */
            t('purchaseSheet.savedOn', {
              item: it.display,
              when: sinceBoughtLabel(draft.at, Date.now(), t),
            }),
          );
        }}
      />

      <PurchaseLedger
        name={ledgerFor?.name ?? null}
        category={ledgerFor?.category ?? 'other'}
        purchases={purchases}
        onClose={() => setLedgerFor(null)}
      />
      <ListPickerSheet
        visible={pendingAdd != null}
        title={pendingAdd ? t('pantry.addTo', { item: pendingAdd.display }) : t('pantry.addToList')}
        items={pendingAdd ? [pendingAdd] : []}
        onCancel={() => setPendingAdd(null)}
        onPick={pickList}
      />
    </>
  );
}

/**
 * The "+" opposite the title.
 *
 * The name is not written anywhere — a bare "+" beside a screen title is about as
 * conventional as controls get — but it is the accessible label, which is why
 * the string that titled the old floating pill is kept rather than replaced.
 */
function TrackButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  const t = useT();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('pantry.track')}
      style={styles.headerBtn}
    >
      <Ionicons name="add" size={34} color={colors.accent} />
    </Pressable>
  );
}

/**
 * A row on the Resting shelf. Deliberately not a swipe row: a stopped item has
 * no prediction to correct and no reason to be added to a list, so the two
 * swipe actions would both be lies. It has exactly one control — bring it back
 * — and it's a plain, visible button rather than a hidden gesture, because this
 * is the page you land on when you're trying to undo something.
 *
 * Dimmed rather than greyed to a different palette: same row, asleep.
 */
function RestingRow({
  item,
  now,
  colors,
  onWake,
}: {
  item: ItemStat;
  now: number;
  colors: Colors;
  onWake: () => void;
}) {
  const t = useT();
  return (
    <View style={[styles.restRow, { backgroundColor: colors.surface }]}>
      <ItemEmoji name={item.display} category={item.category} size={22} tile dim />
      <View style={styles.grow}>
        <Text style={[type.body, { color: colors.muted }]} numberOfLines={1}>
          {item.display}
        </Text>
        <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
          {lastBoughtLabel(item.lastPurchasedAt, now, t)}
        </Text>
      </View>
      <Pressable
        onPress={onWake}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t('stopped.resumeFor', { item: item.display })}
        style={[styles.wakeBtn, { borderColor: colors.accent }]}
      >
        <Text style={[type.sub, { color: colors.accent, fontWeight: '700' }]}>
          {t('stopped.resume')}
        </Text>
      </Pressable>
    </View>
  );
}

/** How far (px) you must swipe a row before releasing fires its action. */
const ACTION_THRESHOLD = 80;
const MAX_TRAVEL = 130;

/**
 * One pantry row with a two-way swipe: right reveals "Still good" (snooze the
 * prediction — never a delete), left reveals "Add to list". Releasing past the
 * threshold fires that action and springs the row back; the item then moves
 * between sections on its own as its status changes. The gesture only engages
 * on a clear horizontal drag and yields to the vertical scroll (failOffsetY).
 */
const PantrySwipeRow = memo(function PantrySwipeRow({
  item,
  now,
  queued,
  colors,
  leaves,
  onStillGood,
  onAddToList,
  onOpen,
  coachRef,
}: {
  item: ItemStat;
  now: number;
  /** Currently sitting unticked on a shopping list. */
  queued: boolean;
  colors: Colors;
  /** "Still good" would take this row away, so it bows out first. */
  leaves: boolean;
  onStillGood: (item: ItemStat) => void;
  onAddToList: (item: ItemStat) => void;
  onOpen: (item: ItemStat) => void;
  /** Set on the first row only, so a coach mark can measure where it sits. */
  coachRef?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const t = useT();
  const tx = useSharedValue(0);
  const armed = useSharedValue(0); // -1/0/1: which side is past threshold (for haptic)
  const seen = useSharedValue(1); // to 0 as the row leaves the shelf

  /*
   * ---------------------------------------------------------------------------
   * NOTHING MAY STILL BE ANIMATING WHEN THIS ROW IS TORN DOWN
   * ---------------------------------------------------------------------------
   *
   * This row is the one view in the app that removes ITSELF. A right swipe
   * snoozes the item, it leaves the Low section, and React unmounts it — and it
   * used to do so on the same tick that `onEnd` had started a spring on `tx`. A
   * spring running against a view
   * being removed is a use-after-free on the UI thread, and what it looks like
   * from outside is the whole app closing with no red screen and nothing in the
   * log.
   *
   * The asymmetry is what named it: a LEFT swipe puts the item on a shopping
   * list, and `isLowStat` counts a queued item as low — so that row stays
   * mounted and never crashed. Only the right one leaves.
   *
   * Every other animation in this app is already cancelled on unmount —
   * scan-overlay's sweep, sheet's travel. This row is the one that never was,
   * and it is the one whose own gesture unmounts it.
   */
  useEffect(
    () => () => {
      cancelAnimation(tx);
      cancelAnimation(armed);
      cancelAnimation(seen);
    },
    [tx, armed, seen],
  );

  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    .onUpdate((e) => {
      // Rubber-band rather than clamp: past MAX_TRAVEL the row keeps moving,
      // just less per pixel of finger. A hard clamp stops the row dead while
      // the finger carries on, which reads as the gesture having broken.
      tx.value = rubberBand(e.translationX, MAX_TRAVEL);
      const dir = tx.value > ACTION_THRESHOLD ? 1 : tx.value < -ACTION_THRESHOLD ? -1 : 0;
      if (dir !== armed.value) {
        armed.value = dir;
        if (dir !== 0) runOnJS(haptics.snap)();
      }
    })
    .onEnd((e) => {
      const fired =
        tx.value > ACTION_THRESHOLD ? 'right' : tx.value < -ACTION_THRESHOLD ? 'left' : null;
      armed.value = 0;

      /*
       * Everything this row has to animate is OVER before the action is
       * announced. That order is the fix, not a tidy-up: announcing it is what
       * lets the JS side take the row away, and nothing may still be moving on
       * a view that is being removed (see the cleanup above).
       *
       * So a "still good" that takes the row off this shelf fades the row out,
       * and says so when the fade has finished. Any other action leaves the row
       * where it is, and it simply goes back.
       */
      if (fired === 'right' && leaves) {
        seen.value = withTiming(0, { duration: DURATION.exit }, (finished) => {
          if (finished) runOnJS(onStillGood)(item);
        });
        return;
      }
      if (fired) {
        tx.value = 0;
        runOnJS(fired === 'right' ? onStillGood : onAddToList)(item);
        return;
      }
      // Carries the release velocity, so a flung row leaves the finger at the
      // speed the finger was moving instead of stopping and restarting.
      tx.value = springTo(0, e.velocityX);
    });

  const contentStyle = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }] }));
  const rowStyle = useAnimatedStyle(() => ({ opacity: seen.value }));
  const leftStyle = useAnimatedStyle(() => ({
    opacity: interpolate(tx.value, [0, ACTION_THRESHOLD], [0, 1], Extrapolation.CLAMP),
  }));
  const rightStyle = useAnimatedStyle(() => ({
    opacity: interpolate(tx.value, [-ACTION_THRESHOLD, 0], [1, 0], Extrapolation.CLAMP),
  }));

  const geo = stockGeometry(item, now);
  /*
   * Two colours, not three, and neither of them red.
   *
   * A pantry nobody has shopped for lately is mostly overdue, and overdue in red
   * was a screen of red — reported as "the red colour is bothering me". The tile
   * beside it is yellow and the words say by how long; a third way of saying it
   * was the one people minded. A healthy item is captioned quietly, because a
   * caption that shouts on every row leaves nothing louder for the ones that
   * need it.
   */
  const toneColor: Record<StockTone, string> = {
    learning: colors.muted,
    ok: colors.muted,
    low: colors.warn,
    crit: colors.warn,
  };
  const status = statusLabel(item, now, t);

  return (
    /* collapsable={false} so Android keeps this view in the hierarchy — a
       flattened view has nothing to measure, and the coach mark would spotlight
       a rect of zeroes. Harmless on the rows that carry no ref. */
    <Animated.View ref={coachRef} collapsable={false} style={[styles.swipeWrap, rowStyle]}>
      {/* Revealed behind the row; only the swiped side fades in. */}
      <Animated.View style={[styles.actionPanel, styles.actionLeft, { backgroundColor: colors.warn }, leftStyle]}>
        <Ionicons name="time-outline" size={20} color="#FFFFFF" />
        <Text style={styles.actionText}>{t('pantry.stillGood')}</Text>
      </Animated.View>
      <Animated.View style={[styles.actionPanel, styles.actionRight, { backgroundColor: colors.accent }, rightStyle]}>
        <Text style={styles.actionText}>{t('pantry.addToList')}</Text>
        <Ionicons name="add-circle-outline" size={20} color="#FFFFFF" />
      </Animated.View>

      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.rowContent, { backgroundColor: colors.surface }, contentStyle]}>
          {/* Tap opens restock settings. Nested inside the pan gesture rather
              than wrapping it, so a swipe still wins over a press. */}
          <Pressable
            onPress={() => onOpen(item)}
            style={styles.body}
            accessibilityRole="button"
            accessibilityLabel={[
              item.display,
              status,
              item.keepStocked ? t('staple.badge') : null,
              queued ? t('pantry.onList') : null,
            ]
              .filter(Boolean)
              .join(', ')}
            /* Both swipes, for anyone who cannot make one. */
            accessibilityActions={[
              { name: 'stillGood', label: t('pantry.stillGood') },
              { name: 'addToList', label: t('pantry.addToList') },
            ]}
            onAccessibilityAction={(e) =>
              e.nativeEvent.actionName === 'stillGood' ? onStillGood(item) : onAddToList(item)
            }
          >
            {/*
              THE ROW'S LEADING COLUMN, not a character in the name: it gives a
              scrolled column a straight rail to follow. Green while there is
              plenty, yellow when there is not; the words say how long.
            */}
            <StockTile tone={geo.tone} name={item.display} category={item.category} />
            <View style={styles.bodyText}>
              <View style={styles.nameRow}>
                <Text style={[type.body, styles.name, { color: colors.ink }]} numberOfLines={1}>
                  {item.display}
                </Text>
                {/* Staples carry a mark, and the row's label says so too —
                    never colour or icon alone. */}
                {item.keepStocked && (
                  <Ionicons name="bookmark" size={14} color={colors.accent} />
                )}
              </View>
              {/* One fact. Its category, its last shop and its usual interval
                  were all on this line too, ellipsised, and every one of them is
                  a tap away on the sheet with room to be read. */}
              <Text
                style={[type.sub, styles.status, { color: toneColor[geo.tone] }]}
                numberOfLines={1}
              >
                {status}
              </Text>
            </View>
          </Pressable>

          {/*
            The left swipe, as a button.

            The swipe is quicker once you know it and there is nothing on screen
            to tell you it is there. Once the item is on a list this says so and
            stops being pressable, which is also how the row used to say it.
          */}
          <Pressable
            onPress={() => onAddToList(item)}
            disabled={queued}
            accessibilityRole="button"
            accessibilityLabel={`${queued ? t('pantry.onList') : t('pantry.addToList')}, ${item.display}`}
            accessibilityState={{ disabled: queued }}
            style={[
              styles.addBtn,
              { backgroundColor: queued ? 'transparent' : colors.accentSoft },
            ]}
          >
            <Ionicons
              name={queued ? 'cart' : 'add'}
              size={queued ? 22 : 26}
              color={queued ? colors.muted : colors.accent}
            />
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}, sameRow);

const styles = StyleSheet.create({
  headerActions: { flexDirection: 'row', alignItems: 'center', marginRight: -5 },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  nothing: { textAlign: 'center', paddingVertical: spacing.xxl },
  section: { gap: spacing.sm },
  rowStack: { gap: spacing.sm },
  restRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radii.lg,
  },
  wakeBtn: {
    borderWidth: 1.5,
    borderRadius: radii.pill,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  swipeWrap: { borderRadius: radii.lg, overflow: 'hidden' },
  actionPanel: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  actionLeft: { justifyContent: 'flex-start' },
  actionRight: { justifyContent: 'flex-end' },
  actionText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
  },
  grow: { flex: 1, minWidth: 0 },
  body: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  bodyText: { flex: 1, minWidth: 0, gap: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  // Shrinks for the bookmark rather than pushing it to the far edge.
  name: { flexShrink: 1 },
  status: { fontWeight: '600' },
  addBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
