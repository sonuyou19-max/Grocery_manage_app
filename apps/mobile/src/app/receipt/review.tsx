import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useGoBack } from '@/lib/navigate';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  cancelAnimation,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Frosted } from '@/components/frosted';
import { GlassView } from '@/components/glass';
import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import { Safe } from '@/components/safe';
import { useToast } from '@/components/toast';
import { MeshBackground } from '@/components/mesh-background';
import { Rule, TornEdge } from '@/components/receipt-paper';
import { PressScale } from '@/components/press-scale';
import { Sheet, SheetHandle } from '@/components/sheet';
import { SheetScrollView } from '@/components/sheet-pull';
import { currencySymbolFor } from '@/i18n';
import { supermarketLabel } from '@/lib/supermarkets';
import { DayPicker } from '@/components/day-picker';
import { StorePickerSheet } from '@/components/store-picker-sheet';
import { haptics } from '@/lib/haptics';
import { decimalMarkFor } from '@/i18n/regions';
import { pictureFor } from '@/lib/item-picture';
import { parsePriceToCents } from '@/lib/money';
import { DURATION, EASE } from '@/lib/motion';
import {
  displayName,
  productName,
  type ListCandidate,
  type ReceiptProblem,
  type ScannedLine,
  type ReceiptPurchase,
} from '@/lib/receipt';
import { FAINT, PAPER, PRINT } from '@/lib/receipt-paper';
import {
  assign,
  doubtOf,
  groupPurchases,
  includedCount,
  includedTotal,
  initialDecisions,
  mergeLateMatches,
  restoreDecisions,
  missingPrices,
  offBy,
  priceMissing,
  collapseRaw,
  parseAmount,
  setAmount,
  setInclude,
  setPacks,
  setUnitPrice,
  unitPriceOf,
  withPaid,
  pickerOptions,
  unclaimed,
  type Decisions,
  type Doubt,
} from '@/lib/receipt-review';
import {
  claimReceipt,
  correctedRows,
  isForeign,
  bareDay,
  isFutureDay,
  planCommit,
  printedInstant,
  purchaseInstant,
  type BoughtRow,
  type ListRow,
} from '@/lib/receipt-commit';
import { takeRun, type ScanRun } from '@/lib/receipt-run';
import {
  linesBefore,
  loadScan,
  packScan,
  saveCorrectedReceipt,
  saveScan,
  type SavedScan,
} from '@/lib/receipt-archive';
import { useGroceries } from '@/store/groceries';
import { useHousehold } from '@/store/household';
import { useLocale } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';
import { DISPLAY_FONT, palette, radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * Check what the scan read, then import it.
 *
 * ---------------------------------------------------------------------------
 * Three groups, and why they are these three
 * ---------------------------------------------------------------------------
 *
 * A receipt and a shopping list overlap; they are not the same set. Every row
 * on this screen is in exactly one of three states, and each wants a different
 * thing from the person reading it:
 *
 *   ON THE LIST     — a line the matcher landed on one of your rows. Check the
 *                     price, check it landed on the right row. Most will be
 *                     fine; the ones that are not are the reason for the raw
 *                     printed line sitting under every name.
 *
 *   ALSO BOUGHT     — a line that is not on the list. Not a failure: most of a
 *                     real shop was never written down, and capturing it is the
 *                     entire point of scanning a receipt rather than ticking
 *                     boxes. In by default.
 *
 *   NOT ON THE      — a list row nothing claimed. Two different situations
 *   RECEIPT           wearing one face — you didn't buy it, or the scan missed
 *                     it — and nothing here can tell them apart, so it doesn't
 *                     guess. It shows them, and they are the rows the picker
 *                     offers when a line is pointed somewhere new.
 *
 * The third group takes no action of its own. An "unbought" list row is not
 * something this screen has any business changing: the list is still the list,
 * and a receipt that didn't mention the milk is not evidence you don't want it.
 *
 * ---------------------------------------------------------------------------
 * The printed line is always visible
 * ---------------------------------------------------------------------------
 *
 * `CAR EIREN X30` under "Eggs", every row, never collapsed. It is the only
 * thing on the screen that is not an interpretation — the name, the emoji, the
 * category and the match are all things a model decided — so it is the only
 * thing anyone can check an interpretation against. Hiding it behind a tap
 * would make the check optional, and a check nobody performs is decoration.
 *
 * ---------------------------------------------------------------------------
 * Brand sits beside the name and never inside it
 * ---------------------------------------------------------------------------
 *
 * "Alpro" is drawn as its own muted chip, not folded into "Alpro almond milk".
 * The moment a brand becomes part of a name it becomes part of the item's
 * identity: item_key is generated from the name, so `Alpro almond milk` and
 * `almond milk` would be two different things forever, with two price
 * histories, neither of which is the price history of almond milk.
 */

/**
 * Which chip is open, and what has been typed into it.
 *
 * The field is part of the state rather than three separate states because only
 * one chip is ever open: opening a second must close the first, and two booleans
 * can disagree about that in a way one discriminated value cannot.
 */
type EditField = 'price' | 'packs' | 'size' | 'paid' | 'discount';
type Editing = { key: string; field: EditField; text: string } | null;

/**
 * The paper is white in dark mode too, so everything printed on it takes the
 * light colours whatever the phone is set to.
 */
const ink = palette.light;

/** What a marked line says about itself. */
const DOUBT_KEY: Record<Doubt, string> = {
  missing: 'receipt.priceNotRead',
  maths: 'receipt.lineMaths',
  twice: 'receipt.priceTwice',
  derived: 'receipt.priceWorkedOut',
};

/**
 * The `key` the receipt's own chips edit under.
 *
 * The editing state is keyed by purchase, because until now every chip belonged
 * to a line. The paid total and the discount belong to the RECEIPT, so they
 * need a key of their own — and it has to be one no purchase can ever have, or
 * a line would share an open chip with the header. Purchase keys are built as
 * `${normalizeKey(raw)}|${'m'|'c'}#${index}` (see groupLines), so a leading
 * space is unreachable: normalizeKey trims.
 */
const RECEIPT_KEY = ' receipt';

export default function ReceiptReviewScreen() {
  const goBack = useGoBack();
  const { t, moneyIn, currency: own, region, language, unitName } = useLocale();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const scrollIndicator = useScrollIndicator();
  /*
   * Two ways in, and the params say which.
   *
   * `id` is a shopping list, and means this is a fresh scan: the run is waiting
   * in the module stash, the candidates are that list's rows, and importing
   * ticks them off. `receipt` is a saved one being REOPENED, and means the scan
   * comes out of the database, the candidates are pantry items, and saving
   * rewrites what that receipt already logged.
   */
  const { id, receipt: receiptId } = useLocalSearchParams<{ id?: string; receipt?: string }>();
  const amending = receiptId != null;
  const { lists, toggleItem, updateItem, addBoughtItem } = useGroceries();
  const { logPurchase, amendReceipt, stats } = usePantryIntel();
  /** Saved, or found to be saved already: from here on, leaving loses nothing. */
  const [kept, setKept] = useState(false);
  const { activeId } = useHousehold();
  const { showToast } = useToast();

  /*
   * Read once, in state, because takeRun() CONSUMES the stash — calling it in
   * the render body would hand the first paint a scan and every render after
   * it nothing, so the screen would blank on the first keystroke.
   */
  const [run] = useState<ScanRun | null>(() => (amending ? null : takeRun()));

  /*
   * The saved scan, when one is being reopened. Three states and they are all
   * real: still loading, loaded, and loaded-but-unreadable.
   *
   * The third is not a hypothetical. Receipts imported before the scan was kept
   * have no blob at all, and one written by a build whose shape has since
   * changed will not validate — see unpackScan. Both must land on a screen that
   * says so, because the alternative is an empty review over purchases that
   * very much exist, and a shopper who "corrects" it to nothing.
   */
  const [saved, setSaved] = useState<SavedScan | null>(null);
  const [loading, setLoading] = useState(amending);

  const [decisions, setDecisions] = useState<Decisions>(() =>
    run ? initialDecisions(run.purchases, run.matches) : new Map(),
  );

  useEffect(() => {
    if (!receiptId) return;
    let alive = true;
    void loadScan(receiptId).then((scan) => {
      if (!alive) return;
      setSaved(scan);
      setLoading(false);
      // The decisions come back with it: what was persisted is the OUTCOME of
      // the last review, not a fresh match, so there is nothing to re-derive
      // and nothing a matcher could add that would not overwrite a choice
      // somebody already made.
      if (scan) setDecisions(restoreDecisions(scan));
    });
    return () => {
      alive = false;
    };
  }, [receiptId]);
  /*
   * The AI matcher's answers, arriving after the sheet is already up.
   *
   * Guarded twice over. `mergeLateMatches` refuses to touch a purchase that is
   * already assigned or a list row already spoken for, and `alive` stops the
   * write entirely once this screen has gone — a setState after an import has
   * navigated away is a warning at best and a resurrected sheet at worst.
   */
  useEffect(() => {
    if (!run) return;
    let alive = true;
    run.settle.then((matches) => {
      if (alive) setDecisions((prev) => mergeLateMatches(prev, matches));
    });
    return () => {
      alive = false;
    };
  }, [run]);

  // Whichever source this screen has. Both carry the same two things — the
  // receipt and its lines — which is why everything below is written once
  // rather than once per mode.
  /*
   * WHAT THE SHOPPER HAS CORRECTED ABOUT THE RECEIPT ITSELF.
   *
   * Four facts that belong to the paper rather than to any one line — which
   * shop, which day, what was paid, what came off — held as overrides on top of
   * the scan rather than written into it. Kept apart for two reasons.
   *
   * A correction has to survive being saved and reopened, and what is saved is
   * the corrected receipt: `packScan` is handed the merged value below, so a
   * shop fixed today is the shop the receipt shows next month.
   *
   * And the FINGERPRINT must not move. It is derived from store, paid total and
   * printed time, and it is what stops the same paper being imported twice —
   * so it stays exactly as the scan computed it. Correcting a misread total
   * after the fact and then rescanning the same receipt produces the same
   * misreading again, which still collides, which is the behaviour wanted. A
   * fingerprint that tracked the corrections would let the second scan through.
   */
  const [edits, setEdits] = useState<{
    store?: string | null;
    purchasedAt?: string | null;
    paidCents?: number;
    /** Set with it: a total somebody typed in is one that has been read. */
    paidRead?: boolean;
    discountCents?: number;
    currency?: string;
  }>({});
  const [pickingStore, setPickingStore] = useState(false);
  const [pickingDate, setPickingDate] = useState(false);
  /** Import was pressed while the date was blank; the chip stays red until one is picked. */
  const [dateFlagged, setDateFlagged] = useState(false);


  const source = run ?? saved;

  /*
   * The receipt as it will actually be imported: what was read, with what the
   * shopper corrected on top.
   *
   * Everything below reads THIS and nothing reads the raw scan. A screen that
   * displays one value and writes another is the exact bug the date header had
   * once — it showed the printed 2028 while the import quietly substituted
   * today — and it is silent every time.
   */
  const receipt = source
    ? withPaid({ ...source.receipt, ...edits }, source.purchases, decisions)
    : null;
  // Every amount on this screen is the paper's, so it is shown in its money.
  const currency = receipt?.currency ?? own;
  const money = (cents: number) => moneyIn(cents, currency);
  // "€ ?", with the sign where this currency puts it. A bare ellipsis is taken:
  // it is what an unprinted size looks like, and that one may stay empty.
  const unknownPrice = money(0).replace(/\d+([.,]\d+)?/, '?');
  const foreign = isForeign(currency, own);

  /*
   * THE RECEIPT'S CONVENTION, NOT THE READER'S.
   *
   * Everything typed on this screen is a correction to a number printed on
   * paper, so the paper decides what a comma means. A Belgian scanning a
   * British till would otherwise read a corrected "1.50" as one and a half
   * thousand — their own convention applied to somebody else's receipt.
   *
   * The device's country is the fallback and only that: it is used when the
   * model could not tell from the paper, or when the scan came from a
   * deployment that predates the field.
   */
  const decimal =
    receipt?.decimalComma == null
      ? decimalMarkFor(region)
      : receipt.decimalComma
        ? ','
        : '.';
  /** An amount as it goes into a field: with the mark it will be read back by. */
  const typed = (cents: number) => (cents / 100).toFixed(2).replace('.', decimal);

  const [editing, setEditing] = useState<Editing>(null);
  const [picking, setPicking] = useState<string | null>(null);
  /** The line lying open. One at a time: the paper is for reading. */
  const [opened, setOpened] = useState<string | null>(null);
  /** Marked lines somebody has held against the paper and found right. */
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  /*
   * The picker's height, measured rather than guessed.
   *
   * Well under the window on purpose: this answers "which item is this?" about
   * a row the shopper was just looking at, and a picker that covers that row
   * has hidden the question it is asking. Nine list items used to run the whole
   * screen with no way to scroll.
   */
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const paperW = windowWidth - spacing.md * 2;
  const pickerCap = Math.round(windowHeight * 0.6);
  // The estimate only paints the first frame, before onLayout has fired; the
  // sheet is still animating in for another 220ms after that.
  const [pickHeadHeight, setPickHeadHeight] = useState(72);
  const onPickHeadLayout = (e: LayoutChangeEvent) =>
    setPickHeadHeight(e.nativeEvent.layout.height);
  const [committing, setCommitting] = useState(false);

  /*
   * LEAVING ASKS FIRST, WHILE THERE IS SOMETHING TO LOSE.
   *
   * A scan is held by this screen alone: one stray swipe back and the photos,
   * the wait and every line put right were gone without a word. A reopened
   * receipt is safe in the database, so there it asks only once something has
   * been changed.
   */
  const corrected = useMemo(
    () =>
      saved != null &&
      (Object.keys(edits).length > 0 ||
        JSON.stringify([...decisions]) !== JSON.stringify([...restoreDecisions(saved)])),
    [saved, edits, decisions],
  );
  const atStake =
    !kept && !committing && (amending ? corrected : (source?.purchases.length ?? 0) > 0);
  const letGo = usePreventRemove(atStake, ({ repeat }) => {
    haptics.snap();
    Alert.alert(
      t(amending ? 'receipt.leaveEdits' : 'receipt.leaveScan'),
      t(amending ? 'receipt.leaveEditsBody' : 'receipt.leaveScanBody'),
      [
        { text: t('receipt.leaveStay'), style: 'cancel' },
        {
          text: t('receipt.leaveGo'),
          style: 'destructive',
          onPress: () => {
            setKept(true);
            repeat();
          },
        },
      ],
    );
  });
  const leave = () => {
    setKept(true);
    letGo();
    goBack();
  };

  const list = amending ? undefined : lists.find((l) => l.id === id);
  /*
   * WHAT A LINE CAN BE MATCHED TO, and it is not the same question in the two
   * modes.
   *
   * On a fresh scan it is the shopping list, because that is what the shopper
   * is holding and what importing will tick off.
   *
   * On a reopened receipt the list is gone — the sweep deletes checked rows
   * once a shop is over — and offering today's list would be worse than
   * offering nothing: it would invite matching a fortnight-old line to a row
   * somebody wrote for NEXT week. What survives, and what the correction is
   * actually about, is the PANTRY: the purchase log is keyed on item identity,
   * so re-matching a line means moving its price from one item's history to
   * another's. Pantry items stand in as rows, keyed by the same item key the
   * saved decisions hold.
   *
   * `checked: true` on those is not a claim about anything. Nothing in amend
   * mode reads it — planCommit skips the whole list half — and it is set so the
   * planner could never be tempted to tick an id that no list has ever held.
   */
  const rows: ListRow[] = useMemo(() => {
    if (amending) {
      return Object.values(stats)
        .map((s) => ({ id: s.key, name: s.display, category: s.category, checked: true }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    return (list?.items ?? []).map((it) => ({
      id: it.id,
      name: it.name,
      category: it.category,
      checked: it.checked,
    }));
  }, [amending, stats, list]);
  // The matcher's view of the same rows. `checked` is the planner's business
  // only — which row a receipt line IS has nothing to do with whether the
  // shopper already ticked it.
  const candidates: ListCandidate[] = rows;

  const byId = useMemo(() => new Map(candidates.map((c) => [c.id, c])), [candidates]);

  const purchases = source?.purchases ?? [];
  const { matched, extra } = useMemo(
    () => groupPurchases(purchases, decisions),
    [purchases, decisions],
  );
  const missing = useMemo(() => unclaimed(candidates, decisions), [candidates, decisions]);

  const total = includedTotal(purchases, decisions);
  const count = includedCount(purchases, decisions);
  const blanks = missingPrices(purchases, decisions);
  /*
   * ONE warning, the most serious that holds: figures that contradict the
   * paper, then prices nobody could read, then a total that was cut off and
   * left nothing to check against. The last two go away once filled in.
   */
  const warning = !receipt
    ? null
    : receipt.problems?.length === 1 && receipt.problems[0].code === 'prices'
      ? // Everything adds up here, so "these do not add up" would be untrue.
        phrase(receipt.problems[0], t, money, receipt.lines)
      : (receipt.problems ?? []).length > 0
        ? t('receipt.notReconciled')
        : blanks > 0
          ? t('receipt.pricesMissing', { count: blanks, mark: unknownPrice })
          : receipt.paidRead === false
            ? t('receipt.totalNotRead')
            : null;
  /*
   * The last comparison, against the number on the paper rather than against
   * the model's own arithmetic. Null when it cannot mean anything — see offBy.
   */
  const gap = receipt
    ? offBy(
        purchases,
        decisions,
        receipt.paidCents,
        receipt.depositCents,
        receipt.discountCents,
      )
    : null;

  if (!source || !receipt) {
    /*
     * Three ways to have nothing, and they are not the same thing to a reader.
     *
     * LOADING is a saved receipt on its way from the database — a spinner, not
     * a verdict.
     *
     * UNREADABLE is a saved receipt whose scan is missing or written in a shape
     * this build does not know: imported before the scan was kept, or by a
     * version whose document has since changed. It matters that this does not
     * say "nothing to review", because there IS something — the purchases are
     * in the log and the receipt is in the list. What cannot be done is edit
     * it, and the message says exactly that.
     *
     * EMPTY is a fresh scan with no stash: a back gesture after the run was
     * consumed, or a deep link. Nothing is recoverable there — the photographs
     * went with the capture screen.
     */
    return (
      <View style={styles.root}>
        <MeshBackground />
        <Safe style={styles.safe} edges={['top']}>
          <Header title={t('receipt.reviewTitle')} subtitle={null} />
          {loading ? (
            <ActivityIndicator style={styles.empty} color={colors.accent} />
          ) : (
            <Text style={[type.sub, styles.empty, { color: colors.muted }]}>
              {t(amending ? 'receipt.cannotReopen' : 'receipt.nothingToReview')}
            </Text>
          )}
        </Safe>
      </View>
    );
  }


  /*
   * WHEN this shopping happened, as the import will actually record it.
   *
   * Two bugs in one line before this. It printed the raw ISO string —
   * `2028-07-30T19:55:00` — which is a machine's spelling of a date, in front of
   * somebody checking their groceries.
   *
   * And it printed the value off the PAPER while the import used a different
   * one. purchaseInstant rejects a date more than a year out and falls back to
   * now, which is right: a receipt read as 2028 must not file a purchase two
   * years into a history that cannot show it. But the header went on displaying
   * 2028, so the screen and the write disagreed and nothing said so. Now the
   * header shows the instant that will be used, and says when the printed one
   * was not believed.
   */
  const now = Date.now();
  const chosen = purchaseInstant(receipt.purchasedAt, now);
  const printed = printedInstant(receipt.purchasedAt, now);
  /*
   * A date still to come is left BLANK rather than shown. It is a misread —
   * 13 Oct read as 19 Oct — and displaying it would invite the shopper to
   * accept it. See isFutureDay. The import refuses until a day is picked.
   */
  const dateBlank = isFutureDay(receipt.purchasedAt, now);
  const when = {
    label: dateBlank
      ? t('receipt.datePick')
      : new Date(chosen).toLocaleDateString(language, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
    // Only when the paper gave a date AND we declined to use it. A receipt with
    // no legible date at all is ordinary and needs no explaining.
    substituted: !dateBlank && printed != null && printed !== chosen,
  };
  const dateInvalid = dateFlagged && dateBlank;

  // How many lines still want a look, and whether there is nothing to look at.
  const doubts = new Map(purchases.map((p) => [p.key, doubtOf(p, decisions.get(p.key), receipt)]));
  const marks = purchases.filter(
    (p) => decisions.get(p.key)?.include === true && !settled.has(p.key) && doubts.get(p.key) != null,
  ).length;
  // Said once: a problem marked on its own line is not listed above as well.
  const marked = new Set(doubts.values());
  const onLine = (code: ReceiptProblem['code']) =>
    (code === 'line' && marked.has('maths')) || (code === 'prices' && marked.has('twice'));
  const adds = receipt.reconciled && warning == null && marks === 0 && !gap;

  const sections = [
    { key: 'matched' as const, title: t('receipt.groupMatched'), data: matched },
    { key: 'extra' as const, title: t('receipt.groupExtra'), data: extra },
  ].filter((s) => s.data.length > 0);

  /**
   * Commit the chip that is open, if any. Called on blur and on submit.
   *
   * Every branch fails the same way: an unparseable field leaves the value
   * alone rather than zeroing it. A half-typed price is a price mid-thought,
   * not a decision to pay nothing — and the same is true of a pack count
   * somebody has just cleared in order to retype.
   */
  const commitEdit = () => {
    if (!editing) return;
    const { key, field, text } = editing;

    /*
     * The receipt's own two figures, which are not about any line.
     *
     * Both go into `edits` rather than into `decisions`: they describe the
     * paper, they are merged over the scan wherever it is read, and they are
     * what gets saved and re-imported. The same refusal as every branch below
     * applies — an unparseable field leaves the value alone rather than zeroing
     * it, because a half-typed total is a total mid-thought.
     */
    if (key === RECEIPT_KEY) {
      const cents = parsePriceToCents(text, decimal);
      if (cents != null) {
        setEdits((e) =>
          field === 'paid'
            ? { ...e, paidCents: cents, paidRead: true }
            : /*
               * NEGATIVE, always. A discount is money coming off, every sum on
               * both sides of this app adds it rather than subtracting it, and
               * a shopper typing a correction types "2.10" — nobody types a
               * minus sign into a box labelled Discounts. Read as +210 it
               * would move the total by twice the amount and in the wrong
               * direction.
               */
              { ...e, discountCents: -Math.abs(cents) },
        );
      }
      setEditing(null);
      return;
    }

    if (field === 'price') {
      const cents = parsePriceToCents(text, decimal);
      // The PER-PACK price. setUnitPrice multiplies it back up, so the total —
      // which is what gets imported and summed — follows the shopper's edit.
      if (cents != null) setDecisions((d) => setUnitPrice(d, key, cents));
      /*
       * SAID, not swallowed.
       *
       * Leaving the value alone is right — a number nobody could read must not
       * become a price — but doing it in silence is not. The chip snaps back to
       * what it held before, which is indistinguishable from the app having
       * done some arithmetic of its own to the number just typed. That is
       * exactly how a refused edit gets reported as a maths bug.
       *
       * Only for a field somebody actually put something in: closing an
       * untouched chip, or one cleared in order to retype, is not a mistake to
       * be told about.
       */
      else if (text.trim()) showToast(t('receipt.numberUnreadable'));
    } else if (field === 'packs') {
      const n = Number(text.replace(',', '.'));
      if (Number.isFinite(n) && n >= 1) setDecisions((d) => setPacks(d, key, n));
      else if (text.trim()) showToast(t('receipt.numberUnreadable'));
    } else {
      /*
       * "750g", "1 L", "33cl" — the shapes printed on packaging, which is what
       * people are copying from. A bare number keeps the unit the row already
       * had, so correcting 1L to 2L does not mean retyping the unit.
       */
      const parsed = parseAmount(text, decimal);
      if (parsed) {
        setDecisions((d) => {
          const current = d.get(key);
          const unit = parsed.quantity == null ? null : parsed.unit ?? current?.unit ?? null;
          return setAmount(d, key, parsed.quantity, unit);
        });
      }
    }
    setEditing(null);
  };

  /**
   * Write it.
   *
   * ---------------------------------------------------------------------------
   * The order is the idempotency
   * ---------------------------------------------------------------------------
   *
   * The receipt row is claimed FIRST, against `unique (household_id,
   * fingerprint)`. A conflict means this paper has been imported before — by
   * this device a moment ago, or by a housemate's phone — and the right answer
   * is to write nothing and say so. People re-scan when they are unsure the
   * first one worked, which is exactly when a second copy of a week's spend
   * would otherwise land.
   *
   * `committing` guards the double-tap, which the claim would also catch; it is
   * here because catching it at the database costs a round trip and shows the
   * shopper a "already imported" message for their own second tap.
   *
   * The purchases then go through `logPurchase` — the same function a check-off
   * uses — so the amendment window, the burn-rate update and the pantry upsert
   * are the ones the app already has, not a second copy written for receipts.
   */
  const commit = async () => {
    if (committing || !source) return;
    if (dateBlank) {
      // Nothing gets filed under a day nobody chose. The chip turns red and
      // stays red until one is picked; picking clears it by itself.
      setDateFlagged(true);
      haptics.snap();
      showToast(t('receipt.dateRequired'));
      return;
    }
    if (!activeId) {
      // No household, nowhere to write: receipts.household_id is not null and
      // RLS answers to membership. Reachable by signing out mid-review.
      showToast(t('receipt.needHousehold'));
      return;
    }

    setCommitting(true);
    const plan = planCommit(
      receipt,
      source.purchases,
      decisions,
      rows,
      Date.now(),
      amending ? 'amend' : 'import',
      own,
    );

    /*
     * A CORRECTION REPLACES; IT DOES NOT IMPORT AGAIN.
     *
     * There is no claim to make — this receipt was claimed the first time — and
     * claiming it again would collide with its own fingerprint and tell the
     * shopper their correction was a duplicate. `amendReceipt` deletes every
     * row this receipt wrote and writes the corrected set in its place, then
     * rebuilds the pantry for both sides of the change.
     *
     * Nothing is ticked or added on a list. See CommitMode: the rows this
     * receipt ticked are usually swept away by now, and today's list belongs to
     * next week's shop. A row that is still there with the old price on it is
     * brought along; see correctedRows for how it is told apart.
     */
    if (amending && receiptId) {
      amendReceipt(receiptId, plan.purchases);
      if (saved) {
        const bought: BoughtRow[] = lists.flatMap((l) => l.items.map((it) => ({ ...it, listId: l.id })));
        const was = linesBefore(saved, own);
        for (const { listId, itemId, patch } of correctedRows(bought, was, plan.purchases)) {
          updateItem(listId, itemId, patch);
        }
      }
      await saveScan(
        receiptId,
        packScan(receipt, source.purchases, decisions, plan.purchases),
        true,
      );
      /*
       * And whether it reconciles NOW, which is a different question from
       * whether the scan did. Somebody who reopens a receipt to fix the price
       * the model misread has, if they got it right, just made it add up — and
       * a receipt that still carried its warning would be telling them their
       * own correction had not worked.
       */
      await saveCorrectedReceipt(receiptId, {
        reconciled: gap == null || gap === 0,
        store: plan.receipt.store,
        storeId: plan.receipt.storeId,
        purchasedAt: plan.receipt.purchasedAt,
        totalCents: plan.receipt.totalCents,
        currency: plan.receipt.currency,
      });
      haptics.success();
      showToast(t('receipt.amended', { count: plan.purchases.length }));
      leave();
      return;
    }

    const claim = await claimReceipt(activeId, plan.receipt);

    if (claim.kind !== 'ok') {
      setCommitting(false);
      if (claim.kind === 'duplicate') setKept(true);
      showToast(t(claim.kind === 'duplicate' ? 'receipt.alreadyImported' : 'receipt.importFailed'));
      return;
    }

    for (const p of plan.purchases) {
      logPurchase(p.name, p.category, { ...p.detail, receiptId: claim.receiptId });
    }
    /*
     * Then the list rows themselves.
     *
     * Without this the import wrote a perfect purchase log and left the list
     * saying €0.00 with an empty quantity — the receipt's numbers existed, in
     * the one place nobody opens. Patch before tick: a ticked row starts the
     * sweep that can take it off the list, and it should carry its price when
     * it goes.
     *
     * `patches` and `tick` are both empty unless a row matched, which cannot
     * happen without a list; the check is here so a list deleted mid-review
     * cannot throw over writes that have already succeeded.
     */
    if (list) {
      for (const { itemId, patch } of plan.patches) updateItem(list.id, itemId, patch);
      for (const itemId of plan.tick) toggleItem(list.id, itemId);
      /*
       * And the lines nobody wrote down, as rows that are already bought.
       *
       * Last, so a failure part-way through cannot leave a list holding new
       * rows for a shop whose matched rows never got their prices. These are
       * the only writes here that ADD something, which makes them the ones to
       * do once everything else has worked.
       */
      for (const row of plan.adds) addBoughtItem(list.id, row, row.detail);
    }

    /*
     * The scan itself, last and best-effort.
     *
     * After every write that matters, because this is the only one whose
     * failure is survivable: the purchases are logged and the receipt is
     * claimed either way, and what is lost is the ability to open it again. Put
     * before them it would be one more thing that could turn a good import into
     * a failed one.
     */
    await saveScan(
      claim.receiptId,
      packScan(receipt, source.purchases, decisions, plan.purchases),
      false,
    );

    haptics.success();
    showToast(t('receipt.imported', { count: plan.purchases.length }));
    // back(), not replace: the list is the screen under this one, and it
    // re-renders from the same store with the rows now ticked.
    leave();
  };

  const renderRow = (p: ReceiptPurchase, first: boolean) => {
    const d = decisions.get(p.key);
    if (!d) return null;
    const target = d.itemId != null ? byId.get(d.itemId) : null;
    const isEditing = editing?.key === p.key;
    /*
     * Derived, never stored. Three packs at €2.09 are 69.67 cents each, the
     * chip says €0.70, and three times seventy is €2.10 — so the total stays
     * the stored figure and this is what the chip shows.
     */
    const unitCents = unitPriceOf(d);
    const noPrice = priceMissing(p, d);

    /*
     * ---------------------------------------------------------------------------
     * THE TOTAL FOLLOWS THE CHIP, WHILE IT IS BEING TYPED
     * ---------------------------------------------------------------------------
     *
     * The arithmetic here runs one way and always has: the chip is the price of
     * ONE pack, and setUnitPrice multiplies it up. What was missing is that you
     * could not see that until you had already committed.
     *
     * Mid-edit the row said: price `2.88`, `× 2`, TOTAL €2,88 — the stored
     * total, unchanged, because nothing recomputed it until the field closed.
     * Those three numbers, read together, say the exact opposite of what the
     * app is about to do: they say the amount typed became the total and the
     * per-pack price was derived back down from it. Reported as "it makes the
     * unit price 1.44 if I enter 2.88 because the quantity is 2", which is a
     * fair reading of that frame and not what happens on commit.
     *
     * So the total is computed from what is in the field. Type 2.88 against two
     * packs and TOTAL reads €5,76 immediately — the multiplication is on screen
     * before the decision is made, rather than being something to find out
     * about afterwards.
     *
     * Display only. Nothing is written until commitEdit; a half-typed "2." is a
     * price mid-thought, and it simply does not parse, so the row keeps showing
     * what it last understood rather than flickering to zero.
     */
    const typedUnit =
      isEditing && editing.field === 'price' ? parsePriceToCents(editing.text, decimal) : null;
    const shownUnit = typedUnit ?? unitCents;
    const shownTotal = typedUnit == null ? d.priceCents : typedUnit * Math.max(1, d.packs);

    const doubt = settled.has(p.key) ? null : (doubts.get(p.key) ?? null);
    /*
     * A line lies closed: what it is and what it cost, the way it is printed.
     * It opens on a tap, and by itself when there is a gap to fill, because
     * there the thing to touch has to be on screen already.
     */
    const open = opened === p.key || isEditing || doubt === 'missing';
    const name = productName(p);
    // With the paper's own decimal mark, on screen and in the field. A field
    // that opened on "1.082kg" was read back on a German receipt as 1082 kg.
    const size =
      d.quantity == null ? '' : `${String(d.quantity).replace('.', decimal)} ${d.unit ? unitName(d.unit) : ''}`.trim();
    const paidMore = p.savedCents != null && d.priceCents === p.priceCents;
    // A row matched to a list item of the same name has nothing to add.
    const landedOn = target && target.name.toLowerCase() !== name.toLowerCase() ? target.name : null;

    return (
      <View style={[styles.row, first && styles.rowFirst]}>
        <View style={[styles.line, doubt && styles.marked, !d.include && styles.excluded]}>
          <Pressable
            onPress={() => {
              haptics.tick();
              setOpened(open && doubt !== 'missing' ? null : p.key);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            style={styles.lineTop}
          >
            <ItemEmoji
              name={p.name}
              category={p.category ?? 'other'}
              size={22}
              picture={pictureFor(name, p.category ?? 'other') ?? undefined}
              glyph={p.emoji ?? undefined}
            />
            <View style={styles.grow}>
              {/* The PRODUCT, which is what this becomes. The brand and the size
                  sit below it rather than inside it: that separation is what
                  lets "milk" stay one item across every dairy that sells it. */}
              <Text style={[type.body, styles.name, !d.include && styles.struck]} numberOfLines={2}>
                {productName(p)}
              </Text>

              {/* The till's own words, always, but each distinct line once. The
                  only thing here that is not an interpretation, and so the only
                  thing an interpretation can be checked against. */}
              {collapseRaw(p.raw).map(({ text, count }) => (
                <Text key={text} style={[type.label, styles.faint]} numberOfLines={1}>
                  {text}
                  {count > 1 ? `  ×${count}` : ''}
                </Text>
              ))}

              {!open && landedOn && (
                <View style={styles.landed}>
                  <Ionicons name="checkmark" size={13} color={ink.accent} />
                  <Text style={[type.label, styles.shrink, { color: ink.accent }]} numberOfLines={1}>
                    {landedOn}
                  </Text>
                </View>
              )}

              {/* Said on the row itself, because only this row has the problem. */}
              {doubt && (
                <Text style={[type.label, styles.doubt]}>
                  {t(DOUBT_KEY[doubt])}
                </Text>
              )}

              {/* The paper prints the full price, so say how this one was
                  reached. Not beside a price the shopper has typed. */}
              {paidMore && (
                <Text style={[type.label, styles.faint]}>
                  {t('receipt.priceDiscounted', {
                    full: money(p.priceCents + (p.savedCents ?? 0)),
                    off: money(p.savedCents ?? 0),
                  })}
                </Text>
              )}
            </View>

            {/*
              What the line came to, in a column of its OWN that never shrinks:
              the amount was once a bare sibling of the name, and a long name ran
              under it. shownTotal, so the multiplication is on screen while the
              price is still being typed.
            */}
            <View style={styles.amountCol}>
              {(!noPrice || typedUnit != null) && (
                <Text
                  style={[type.price, styles.name, !d.include && styles.struck]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {money(shownTotal)}
                </Text>
              )}
              {!open && (d.packs > 1 || d.quantity != null) && (
                <Text style={[type.label, styles.faint]} numberOfLines={1} adjustsFontSizeToFit>
                  {[d.packs > 1 && `${d.packs} ×`, size].filter(Boolean).join(' ')}
                </Text>
              )}
            </View>
          </Pressable>

          {open && (
            <Animated.View entering={opened === p.key ? FadeIn.duration(DURATION.settle) : undefined} style={styles.details}>
              {/*
                THE EDITABLE GROUP. A dashed outline means "typing here changes
                this", and nothing else on the paper borrows it.
              */}
              <View style={styles.chipRow}>
                <Labelled label={t('receipt.perPack')}>
                  <EditChip
                    accessibilityLabel={t('receipt.editPrice')}
                    open={isEditing && editing.field === 'price'}
                    text={editing?.text ?? ''}
                    onChangeText={(text) => setEditing({ key: p.key, field: 'price', text })}
                    onOpen={() =>
                      setEditing({
                        key: p.key,
                        field: 'price',
                        text: noPrice ? '' : typed(unitCents),
                      })
                    }
                    onDone={commitEdit}
                    keyboardType="decimal-pad"
                    colors={ink}
                  >
                    {noPrice ? unknownPrice : money(shownUnit)}
                  </EditChip>
                </Labelled>

                {/* Empty is a real state and looks different: grey dashes and an
                    ellipsis, a gap you may fill. */}
                <Labelled label={t('receipt.packSize')}>
                  <EditChip
                    accessibilityLabel={t('receipt.editSize')}
                    open={isEditing && editing.field === 'size'}
                    empty={d.quantity == null}
                    text={editing?.text ?? ''}
                    onChangeText={(text) => setEditing({ key: p.key, field: 'size', text })}
                    onOpen={() =>
                      setEditing({
                        key: p.key,
                        field: 'size',
                        text: size,
                      })
                    }
                    onDone={commitEdit}
                    colors={ink}
                  >
                    {d.quantity == null ? '···' : size}
                  </EditChip>
                </Labelled>

                {/* A pack count of one is not missing, the receipt said one, so
                    it is a real chip rather than the placeholder. */}
                <Labelled label={t('receipt.packCount')}>
                  <EditChip
                    accessibilityLabel={t('receipt.editPacks')}
                    open={isEditing && editing.field === 'packs'}
                    text={editing?.text ?? ''}
                    onChangeText={(text) => setEditing({ key: p.key, field: 'packs', text })}
                    onOpen={() => setEditing({ key: p.key, field: 'packs', text: String(d.packs) })}
                    onDone={commitEdit}
                    keyboardType="number-pad"
                    colors={ink}
                  >
                    {`× ${d.packs}`}
                  </EditChip>
                </Labelled>
              </View>

              {p.brand && (
                <View style={[styles.brand, { borderColor: ink.line }]}>
                  <Text style={[type.label, styles.faint]} numberOfLines={1}>
                    {p.brand}
                  </Text>
                </View>
              )}

              <View style={styles.actions}>
                <PressScale
                  onPress={() => {
                    haptics.tick();
                    setPicking(p.key);
                  }}
                  accessibilityRole="button"
                  style={[styles.action, styles.shrink, { backgroundColor: target ? ink.accentSoft : ink.bg }]}
                >
                  <Text style={[type.sub, styles.shrink, { color: target ? ink.accent : ink.ink }]} numberOfLines={1}>
                    {target ? t('receipt.onList', { name: target.name }) : t('receipt.notOnList')}
                  </Text>
                  <Ionicons name="chevron-down" size={14} color={target ? ink.accent : ink.ink} />
                </PressScale>
                <PressScale
                  onPress={() => {
                    haptics.tick();
                    setDecisions((prev) => setInclude(prev, p.key, !d.include));
                    if (d.include) setOpened(null);
                  }}
                  accessibilityRole="button"
                  style={[styles.action, { backgroundColor: ink.bg }]}
                >
                  <Text style={[type.sub, { color: ink.ink }]}>
                    {t(d.include ? 'receipt.leaveOut' : 'receipt.putBack')}
                  </Text>
                </PressScale>
                {doubt && doubt !== 'missing' && (
                  <PressScale
                    onPress={() => {
                      haptics.success();
                      setSettled((prev) => new Set(prev).add(p.key));
                      setOpened(null);
                    }}
                    accessibilityRole="button"
                    style={[styles.action, { backgroundColor: ink.accent }]}
                  >
                    <Ionicons name="checkmark" size={16} color={ink.accentInk} />
                    <Text style={[type.sub, { color: ink.accentInk }]}>{t('receipt.looksRight')}</Text>
                  </PressScale>
                )}
              </View>
            </Animated.View>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.safe} edges={['top']}>
        {/* The shop and the date have left the subtitle. They were the two
            facts on this screen that looked like a caption and were in fact
            editable — see the chip row below, where they now sit beside the
            two figures they belong with. */}
        <Header title={t('receipt.reviewTitle')} subtitle={null} />

        <Feed>
          <SectionList
            sections={sections}
            keyExtractor={(p) => p.key}
            stickySectionHeadersEnabled
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.list, { paddingBottom: spacing.xxl }]}
            ListHeaderComponent={
              <View style={styles.head}>
                {/*
                  The banner, first and plainly.

                  It says one specific thing: the lines we read do not add up to
                  the total the receipt prints about itself. That is not the same
                  as "something is wrong with your shopping" and it is not the
                  same as a failed scan — it means at least one number on this
                  screen is not the number on the paper, and there is no way to
                  know which. Hence: check before trusting, with the receipt's own
                  complaints listed underneath.
                */}
                {warning && (
                  <View style={[styles.note, { backgroundColor: ink.yolk }]}>
                    <Text style={[type.body, { color: ink.yolkInk }]}>{warning}</Text>
                    {receipt.problems
                      .map((p) => ({ code: p.code, text: phrase(p, t, money, receipt.lines) }))
                      .filter((p) => p.text && p.text !== warning && !onLine(p.code))
                      .map((p) => (
                        <Text key={p.code} style={[type.sub, { color: ink.yolkInk }]}>
                          {p.text}
                        </Text>
                      ))}
                    {receipt.problems.length > 0 && blanks > 0 && (
                      <Text style={[type.sub, { color: ink.yolkInk }]}>
                        {t('receipt.pricesMissing', { count: blanks, mark: unknownPrice })}
                      </Text>
                    )}
                  </View>
                )}

                {when.substituted && (
                  <View style={[styles.note, { backgroundColor: ink.yolk }]}>
                    <Text style={[type.sub, { color: ink.yolkInk }]}>
                      {t('receipt.dateSubstituted', {
                        printed: new Date(printed ?? chosen).toLocaleDateString(language, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        }),
                        used: when.label,
                      })}
                    </Text>
                  </View>
                )}

                {/*
                  WHAT THE RECEIPT IS, at the head of the paper, where it is
                  printed: which shop, which day, what it came to, what came off.
                  In the order a person checks them.

                  All four decide where every purchase below gets filed, so all
                  four wear the dashed outline that means "this can be changed". A
                  receipt read as the wrong branch, or dated a day out, is a whole
                  shop landing in the wrong place with nothing having looked wrong.
                */}
                <View>
                  <TornEdge width={paperW} />
                  <View style={styles.paperHead}>
                    <View style={styles.totals}>
                      <TapChip
                        heading
                        label={t('receipt.store')}
                        value={supermarketLabel(receipt.store) ?? t('receipt.unknownStore')}
                        empty={receipt.store == null}
                        onPress={() => setPickingStore(true)}
                        accessibilityLabel={t('receipt.storeChange')}
                        colors={ink}
                      />
                      <TapChip
                        label={t('receipt.date')}
                        value={when.label}
                        empty={dateBlank}
                        invalid={dateInvalid}
                        onPress={() => setPickingDate(true)}
                        accessibilityLabel={t('receipt.dateChange')}
                        colors={ink}
                      />
                      <Rule width={paperW - spacing.lg * 2} />
                      <FieldChip
                        main
                        label={t('receipt.paid')}
                        value={money(receipt.paidCents)}
                        open={editing?.key === RECEIPT_KEY && editing.field === 'paid'}
                        text={editing?.key === RECEIPT_KEY ? editing.text : ''}
                        onChangeText={(text) => setEditing((e) => (e ? { ...e, text } : e))}
                        onOpen={() =>
                          setEditing({
                            key: RECEIPT_KEY,
                            field: 'paid',
                            text: typed(receipt.paidCents),
                          })
                        }
                        onDone={commitEdit}
                        accessibilityLabel={t('receipt.paidChange')}
                        colors={ink}
                      />
                      {/*
                        DISCOUNTS ARE ALWAYS SHOWN, even at zero, unlike the
                        deposit. A receipt with no deposit is ordinary; a discount
                        that reads zero and should not is a real fault, and a chip
                        that disappears exactly when the number is wrong is one you
                        cannot use to correct it.
                      */}
                      <FieldChip
                        label={t('receipt.discount')}
                        value={money(receipt.discountCents)}
                        open={editing?.key === RECEIPT_KEY && editing.field === 'discount'}
                        text={editing?.key === RECEIPT_KEY ? editing.text : ''}
                        onChangeText={(text) => setEditing((e) => (e ? { ...e, text } : e))}
                        onOpen={() =>
                          setEditing({
                            key: RECEIPT_KEY,
                            field: 'discount',
                            text: typed(receipt.discountCents),
                          })
                        }
                        onDone={commitEdit}
                        accessibilityLabel={t('receipt.discountChange')}
                        colors={ink}
                      />
                    </View>
                    {/* The deposit stays a plain reading: money on the paper that is
                        not a purchase and not a saving. */}
                    {receipt.depositCents !== 0 && (
                      <View style={styles.field}>
                        <Text style={[type.sub, styles.faint]}>{t('receipt.deposit')}</Text>
                        <Text style={[type.sub, styles.figure]}>{money(receipt.depositCents)}</Text>
                      </View>
                    )}
                    {foreign && (
                      <View>
                        <Text style={[type.sub, styles.faint]}>
                          {t('receipt.foreignMoney', { currency, own })}
                        </Text>
                        <PressScale
                          onPress={() => setEdits((e) => ({ ...e, currency: own }))}
                          accessibilityRole="button"
                          style={styles.foreignFix}
                        >
                          <Text style={[type.sub, { color: ink.accent }]}>
                            {t('receipt.foreignMoneyFix', { own })}
                          </Text>
                        </PressScale>
                      </View>
                    )}
                    {/* One stamp, for the only thing worth knowing before the
                        lines: that they come to what was paid, or how many do not
                        look right. */}
                    {(adds || marks > 0) && (
                      <View
                        style={[
                          styles.stamp,
                          adds ? { borderColor: ink.accent } : { borderColor: ink.yolk, backgroundColor: ink.yolk },
                        ]}
                      >
                        <Text style={[styles.stampText, { color: adds ? ink.accent : ink.yolkInk }]}>
                          {adds ? t('receipt.addsUp') : t('receipt.toCheck', { count: marks })}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              </View>
            }
            renderSectionHeader={({ section }) => (
              <View style={styles.sectionHead}>
                <Rule width={paperW - spacing.lg * 2} />
                <View style={styles.sectionTitle}>
                  <Text style={[type.h3, styles.name]}>{section.title}</Text>
                  <Text style={[type.sub, styles.faint]}>{section.data.length}</Text>
                </View>
              </View>
            )}
            renderItem={({ item, index }) => renderRow(item, index === 0)}
            ListFooterComponent={
              /*
                WHAT THE RECEIPT DID NOT ACCOUNT FOR — and only on a fresh scan.

                On an import this is a short, useful list: rows you wrote down
                that the receipt has no line for, which usually means you did not
                buy them. On a reopened receipt the candidates are the whole
                pantry, so "unclaimed" would be every item the household has ever
                bought minus this one shop — hundreds of rows answering a question
                nobody asked.
              */
              <>
                <TornEdge width={paperW} down />
                {!amending && missing.length > 0 ? (
                  <View style={styles.missing}>
                    <Text style={[type.label, { color: colors.muted }]}>
                      {t('receipt.groupMissing')}
                    </Text>
                    <Text style={[type.sub, { color: colors.muted }]}>
                      {t('receipt.groupMissingBody')}
                    </Text>
                    <View style={styles.missingRows}>
                      {missing.map((c) => (
                        <View key={c.id} style={[styles.chip, { borderColor: colors.line }]}>
                          <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
                            {c.name}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}
              </>
            }
          />
        </Feed>

        {/*
          What the import comes to, and nothing about whether it "should".

          The figure is the ticked lines only, so it is smaller than the total
          as soon as one is left out, and that is fine. The warning under it
          compares ALL lines with the paper. See offBy.
        */}
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <Frosted over="content" style={styles.footerInner}>
            <View style={styles.grow}>
              <Text style={[type.sub, { color: colors.muted }]}>
                {t(amending ? 'receipt.logging' : 'receipt.importing', { count })}
              </Text>
              <Text style={[type.h2, { color: colors.ink }]}>{money(total)}</Text>
              {/* Only when the gap is real. A receipt that adds up says nothing
                  here. */}
              {dateInvalid && (
                <Text style={[type.label, { color: colors.crit }]}>
                  {t('receipt.dateRequired')}
                </Text>
              )}
              {gap != null && (
                <Text style={[type.label, { color: colors.warn }]}>
                  {count === purchases.length || receipt.paidCents == null
                    ? t('receipt.offBy', { amount: money(Math.abs(gap)) })
                    : t('receipt.offByAll', {
                        // Lines left out count too, and are not in the figure above.
                        sum: money(receipt.paidCents + gap),
                        paid: money(receipt.paidCents),
                      })}
                </Text>
              )}
            </View>
            {/* Nothing to import is a real state — untick every row and the
                button has no work to do. */}
            {/*
              Nothing to import is a dead button on a FRESH scan — untick every
              row and there is no work to do. On a correction it is a real
              instruction: it means "this receipt should have logged nothing",
              which is the only way to undo an import that was wrong from end to
              end, and refusing it would leave the shopper with no way out.
            */}
            <PressScale
              onPress={() => void commit()}
              disabled={committing || (count === 0 && !amending)}
              accessibilityRole="button"
              accessibilityState={{ disabled: committing || (count === 0 && !amending) }}
              style={[
                styles.importBtn,
                { backgroundColor: colors.accent },
                (committing || (count === 0 && !amending)) && styles.importOff,
              ]}
            >
              {committing ? (
                <ActivityIndicator color={colors.accentInk} />
              ) : (
                <Text style={[type.body, { color: colors.accentInk }]}>
                  {t(amending ? 'receipt.saveChanges' : 'receipt.import')}
                </Text>
              )}
            </PressScale>
          </Frosted>
        </View>
      </Safe>

      {/*
        The picker. Offers the rows nothing has claimed, plus whatever this line
        already holds — without that second part, re-opening the picker on a
        matched line would show every option EXCEPT the one currently chosen.
      */}
      <StorePickerSheet
        visible={pickingStore}
        value={receipt.store}
        onPick={(store) => setEdits((e) => ({ ...e, store }))}
        onClose={() => setPickingStore(false)}
      />

      {/*
        THE DAY, on the same calendar the pantry's purchase form uses.
        Future days are inert there and inert here for the same reason: a
        receipt cannot have been printed tomorrow, and a shop dated forward
        stops the item ever coming due with nothing on screen to say why.

        Stored back as the bare day, which is all that was picked: a receipt
        with no time on it. The hour is then nobody's claim, so anything ticked
        that day is taken for the same shopping. See openRecordFor.
      */}
      <Sheet
        visible={pickingDate}
        onClose={() => setPickingDate(false)}
        scrim
        gutter={0}
        motion="slide"
      >
        <GlassView over="content" radius={radii.lg} style={styles.dateSheet}>
          <SheetHandle />
          <View style={styles.dateBody}>
            <Text style={[type.h2, { color: colors.ink }]}>{t('receipt.dateTitle')}</Text>
            <DayPicker
              value={dateBlank ? Date.now() : chosen}
              onChange={(ms) => {
                setEdits((e) => ({ ...e, purchasedAt: bareDay(ms) }));
                setPickingDate(false);
              }}
            />
          </View>
        </GlassView>
      </Sheet>

      <Sheet visible={picking != null} onClose={() => setPicking(null)} align="end" scrim gutter={spacing.md}>
        {/*
          A CARD, which this sheet did not have.

          <Sheet> supplies the scrim, the motion and a wrapper that can shrink —
          it deliberately supplies no surface, because a menu and a bottom sheet
          want different ones. The rows were handed to it bare, so the picker
          rendered with no fill at all and the review sheet showed straight
          through it. Every other sheet in this app wraps its children in a
          GlassView for exactly this reason.

          `over="content"` and not "mesh": there is a list of prices behind this,
          not the gradient background, and the translucent variant would let it
          read through — see components/frosted.
        */}
        <GlassView over="content" radius={radii.lg} style={[styles.picker, { maxHeight: pickerCap }]}>
          <View style={styles.pickHead} onLayout={onPickHeadLayout}>
            <Text style={[type.h2, { color: colors.ink }]}>{t('receipt.pickTitle')}</Text>
            {/* The line being answered about. The question is meaningless
                without it, and it is now behind a card. */}
            {picking && (
              <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
                {purchases.find((p) => p.key === picking)?.raw[0] ?? ''}
              </Text>
            )}
          </View>

          {/*
            Capped with a MEASURED number rather than a percentage, and scrolled.

            A nine-item list ran the full height of the screen and could not be
            scrolled, so the rows past the fold were unreachable. The cap is
            deliberately well under the window: this answers "which item is
            this?" about a row the shopper was just looking at, and a picker that
            covers that row has hidden the question.

            The measured header is subtracted for the same reason the purchase
            ledger measures its own — see check-modal-nav, which pins that one.
          */}
          <SheetScrollView
            {...scrollIndicator}
            style={[styles.pickScroll, { maxHeight: Math.max(140, pickerCap - pickHeadHeight) }]}
            contentContainerStyle={styles.pickList}
          >
            <Pressable
              onPress={() => {
                haptics.tick();
                if (picking) setDecisions((d) => assign(d, picking, null));
                setPicking(null);
              }}
              style={[styles.pickRow, { borderColor: colors.line }]}
            >
              <Ionicons name="add-circle-outline" size={20} color={colors.muted} />
              <Text style={[type.body, { color: colors.ink }]}>{t('receipt.notOnList')}</Text>
            </Pressable>
            {pickerOptions(candidates, decisions, picking).map((c) => {
              const mine = picking != null && decisions.get(picking)?.itemId === c.id;
              /*
                A row another line holds is offered, not hidden — see
                pickerOptions. What it must not be is silent about it: tapping
                here MOVES the row, and the line that had it becomes "not on
                your list", so the shopper is told which line that is before
                they choose rather than discovering it afterwards.
              */
              const heldBy =
                c.takenBy == null
                  ? null
                  : purchases.find((p) => p.key === c.takenBy)?.raw[0] ?? null;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    haptics.tick();
                    if (picking) setDecisions((d) => assign(d, picking, c.id));
                    setPicking(null);
                  }}
                  style={[styles.pickRow, { borderColor: colors.line }]}
                >
                  <Ionicons
                    name={mine ? 'checkmark-circle' : 'cart-outline'}
                    size={20}
                    color={mine ? colors.accent : c.takenBy ? colors.muted : colors.accent}
                  />
                  <View style={styles.pickBody}>
                    <Text style={[type.body, { color: colors.ink }]} numberOfLines={1}>
                      {c.name}
                    </Text>
                    {heldBy != null && (
                      <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
                        {t('receipt.heldBy', { line: heldBy })}
                      </Text>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </SheetScrollView>
        </GlassView>
      </Sheet>
    </View>
  );
}

/**
 * A failed check, in the reader's own words and their own currency.
 *
 * ---------------------------------------------------------------------------
 * Why this is not the server's job
 * ---------------------------------------------------------------------------
 *
 * It was, and it showed. The reconciler wrote the sentence and the sheet
 * printed it, so a shopper holding a receipt that says €48,02 was told
 *
 *     ITEMS ADD UP TO 4827 BUT THE RECEIPT SAYS 5020
 *     THE LINES TOTAL 4718 BUT 4802 WAS PAID
 *
 * — cents as bare integers, and English, on a phone that might be running in
 * any of the seven languages this app ships. Neither is fixable on a server:
 * the decimal separator, the symbol and its position come from the reader's
 * locale, and so does the language. Both live here.
 *
 * The count case says the two numbers it accepts. That is deliberate: it looks
 * like hedging and it is the honest thing to print, because the chains genuinely
 * disagree about whether four cartons of milk are four articles or one, and a
 * message naming a single expected figure would be wrong for half of them.
 */

/**
 * A fact about the receipt you tap to CHANGE ELSEWHERE.
 *
 * The shop and the date are not typed — one is a picker and the other a
 * calendar — but they are corrections in exactly the same sense as the price
 * beside them, so they wear the same dashed outline. An affordance that meant
 * "typing here changes this" for two chips and nothing for the two next to them
 * would be an affordance nobody could learn.
 *
 * The label above the value is what makes a row of four legible. Four dashed
 * pills reading `Colruyt` `30 Aug` `€47.60` `-€2.10` are guessable; the same
 * four with a shop that has a date for a name are not, and this row is the one
 * place on the screen where the values are all different KINDS of thing.
 */
function TapChip({
  label,
  value,
  heading,
  empty,
  invalid,
  onPress,
  accessibilityLabel,
  colors,
}: {
  label: string;
  value: string;
  /** The shop's name, printed large at the head of the paper. */
  heading?: boolean;
  empty?: boolean;
  /** Required and missing: the outline and the value turn the alarm colour. */
  invalid?: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  colors: { ink: string; muted: string; line: string; accent: string; crit: string };
}) {
  return (
    <Pressable
      onPress={() => {
        haptics.tick();
        onPress();
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. ${accessibilityLabel}`}
      style={[
        styles.editChip,
        styles.headChip,
        { borderColor: invalid ? colors.crit : empty ? colors.line : colors.accent },
      ]}
    >
      <Text
        style={[
          heading ? styles.shop : styles.chipText,
          { color: invalid ? colors.crit : empty ? colors.muted : colors.ink },
        ]}
        numberOfLines={heading ? 2 : 1}
      >
        {value}
      </Text>
    </Pressable>
  );
}

/** One printed figure of the receipt's own, its name on the left. */
function FieldChip({
  label,
  value,
  main,
  ...rest
}: {
  label: string;
  value: string;
  /** What was paid: the one figure the rest are checked against. */
  main?: boolean;
  open: boolean;
  text: string;
  onChangeText: (text: string) => void;
  onOpen: () => void;
  onDone: () => void;
  accessibilityLabel: string;
  colors: { ink: string; muted: string; line: string; accent: string };
}) {
  return (
    <View style={styles.field}>
      <Text style={[main ? type.h2 : type.sub, styles.shrink, main ? styles.name : styles.faint]}>{label}</Text>
      <EditChip {...rest} large={main} keyboardType="decimal-pad">
        {value}
      </EditChip>
    </View>
  );
}

/** What a chip on an open line is, said above it. */
function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.labelled}>
      <Text style={[type.label, styles.faint]} numberOfLines={1}>
        {label}
      </Text>
      {children}
    </View>
  );
}

/**
 * The paper coming out of the till: once, when there is a receipt to show.
 *
 * One transform on the whole list rather than an entrance per line, so a
 * receipt of sixty costs what a receipt of six does.
 */
function Feed({ children }: { children: ReactNode }) {
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const y = useSharedValue(still ? 0 : -height);
  useEffect(() => {
    y.value = withTiming(0, { duration: DURATION.travel, easing: EASE.enter });
    return () => cancelAnimation(y);
  }, [y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <View style={styles.slot}>
      <Animated.View style={[styles.safe, style]}>{children}</Animated.View>
    </View>
  );
}

/**
 * A number you can tap and type over.
 *
 * ---------------------------------------------------------------------------
 * The dashed outline is the whole feature
 * ---------------------------------------------------------------------------
 *
 * Every figure on this screen was already editable and nothing said so: the
 * price was rendered as text in the same weight and colour as the name beside
 * it, and people do not tap text. The outline is the only thing that changed
 * about the affordance — the tap target, the parsing and the commit were all
 * already there.
 *
 * Dashed rather than solid because solid reads as a field that is already
 * yours, and most of these are the till's reading, correct as printed. A dashed
 * edge says "you may" rather than "you must".
 *
 * ---------------------------------------------------------------------------
 * One size in every state
 * ---------------------------------------------------------------------------
 *
 * Closed, open and empty are the same box. The chips sit in a row of three and
 * a row of three that reflows when one of them gains a cursor is a row that
 * moves under the finger arriving at it. So the border width does not change
 * between states either — only its colour and its dash.
 */
function EditChip({
  children,
  large,
  open,
  empty,
  text,
  onChangeText,
  onOpen,
  onDone,
  keyboardType,
  accessibilityLabel,
  colors,
}: {
  children: string;
  large?: boolean;
  open: boolean;
  empty?: boolean;
  text: string;
  onChangeText: (text: string) => void;
  onOpen: () => void;
  onDone: () => void;
  keyboardType?: 'decimal-pad' | 'number-pad';
  accessibilityLabel: string;
  colors: { ink: string; muted: string; line: string; accent: string };
}) {
  if (open) {
    return (
      <View style={[styles.editChip, styles.editChipOpen, { borderColor: colors.accent }]}>
        <TextInput
          value={text}
          onChangeText={onChangeText}
          onBlur={onDone}
          onSubmitEditing={onDone}
          keyboardType={keyboardType}
          returnKeyType="done"
          autoFocus
          selectTextOnFocus
          style={[styles.chipInput, large && styles.chipLarge, { color: colors.ink }]}
        />
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => {
        haptics.tick();
        onOpen();
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[styles.editChip, { borderColor: empty ? colors.line : colors.accent }]}
    >
      <Text
        style={[styles.chipText, large && styles.chipLarge, { color: empty ? colors.muted : colors.ink }]}
        numberOfLines={1}
      >
        {children}
      </Text>
    </Pressable>
  );
}

function phrase(
  p: ReceiptProblem,
  t: (key: string, options?: Record<string, unknown>) => string,
  money: (cents: number) => string,
  lines: readonly ScannedLine[],
): string {
  switch (p.code) {
    case 'line':
      return t('receipt.problemLine', { count: p.lines });
    case 'goods':
      return t('receipt.problemGoods', { got: money(p.got), printed: money(p.printed) });
    case 'paid':
      return t('receipt.problemPaid', { got: money(p.got), printed: money(p.printed) });
    case 'count':
      return t('receipt.problemCount', {
        units: p.units,
        lines: p.asLines,
        printed: p.printed,
      });
    case 'saved':
      return t('receipt.problemSaved', { got: money(p.got), printed: money(p.printed) });
    case 'prices':
      return t('receipt.pricesUnsure', {
        names: p.rows
          .flatMap((row) => lines[row] ?? [])
          .map((l) => displayName({ name: l.raw, expanded: l.expanded, translated: l.translated }))
          .join(', '),
      });
    default:
      // A newer server may know a problem this version of the app has no words for.
      return '';
  }
}

function Header({ title, subtitle }: { title: string; subtitle: string | null }) {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const t = useLocale().t;
  return (
    <View style={styles.header}>
      <Pressable
        onPress={() => goBack()}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={t('common.back')}
      >
        <Ionicons name="chevron-back" size={26} color={colors.ink} />
      </Pressable>
      <View style={styles.grow}>
        <Text style={[type.h2, { color: colors.ink }]}>{title}</Text>
        {subtitle ? (
          <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dateSheet: { overflow: 'hidden' },
  dateBody: { padding: spacing.lg, gap: spacing.md },
  root: { flex: 1 },
  safe: { flex: 1 },
  grow: { flex: 1, minWidth: 0 },
  empty: { padding: spacing.xl, textAlign: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  slot: { flex: 1, overflow: 'hidden' },
  list: { paddingHorizontal: spacing.md },
  head: { gap: spacing.md },
  note: { borderRadius: radii.md, padding: spacing.md, gap: spacing.xs },
  /*
   * The paper is as long as the shop, so it is not one box: every piece below
   * brings its own white, and overlaps the last by half a point so that no line
   * of the page shows between two of them.
   */
  paperHead: {
    backgroundColor: PAPER,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
  },
  totals: { gap: spacing.sm },
  headChip: { alignSelf: 'center', maxWidth: '100%', borderRadius: 24 },
  shop: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 28, lineHeight: 34, paddingHorizontal: spacing.sm, textAlign: 'center' },
  field: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 28 },
  // Level with the figures in the chips above it, which stand inside an outline.
  figure: { color: PRINT, fontWeight: '700', fontVariant: ['tabular-nums'], paddingRight: 10 },
  foreignFix: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  // Stamped on by hand, so not quite straight.
  stamp: {
    alignSelf: 'center',
    borderWidth: 2,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 3,
    marginTop: spacing.xs,
    transform: [{ rotate: '-3deg' }],
  },
  stampText: { fontFamily: DISPLAY_FONT, fontWeight: 'normal', fontSize: 18, lineHeight: 24 },
  sectionHead: { backgroundColor: PAPER, paddingHorizontal: spacing.lg, marginTop: -0.5 },
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  row: { backgroundColor: PAPER, paddingHorizontal: spacing.sm, paddingVertical: 1, marginTop: -0.5 },
  rowFirst: { paddingTop: spacing.xs },
  line: { borderRadius: radii.sm, paddingHorizontal: spacing.sm },
  // A highlighter: the paper's own colour, seen through yellow.
  marked: { backgroundColor: '#FFEDB3' },
  lineTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, minHeight: 48 },
  name: { color: PRINT },
  faint: { color: FAINT },
  // Ink on the highlighter, darker than the printing beside it.
  doubt: { color: PRINT, fontWeight: '700' },
  // Crossed out, not removed: a row that vanishes when you leave it out takes
  // the way back with it.
  excluded: { opacity: 0.5 },
  struck: { textDecorationLine: 'line-through' },
  landed: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  details: { gap: spacing.sm, paddingBottom: spacing.md },
  brand: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    // Shrinks before it overflows: a brand long enough to need the whole row is
    // a brand worth truncating.
    flexShrink: 1,
    maxWidth: 200,
  },
  shrink: { flexShrink: 1, minWidth: 0 },
  /*
   * `flexShrink: 0` is the load-bearing half: without it Yoga is free to squeeze
   * this to nothing when the name asks for more room, which is how a name ended
   * up painted across a price. Wide enough for €1 234,56 in the longest of the
   * seven locales' formats.
   */
  amountCol: { width: 88, flexShrink: 0, alignItems: 'flex-end', gap: 2 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, rowGap: spacing.sm },
  labelled: { gap: 3, alignItems: 'flex-start' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    minHeight: 36,
  },
  /*
   * One box in every state: closed, open and empty. The chips sit in a row, and
   * a row that reflows when one of them gains a cursor is a row that moves out
   * from under the finger arriving at it. So the padding and the border WIDTH
   * are constant here; only colour and dash change.
   */
  editChip: {
    minWidth: 44,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Open: the dashes resolve to a solid ring. Same width, same padding.
  editChipOpen: { borderStyle: 'solid' },
  chipText: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  chipInput: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    minWidth: 40,
    padding: 0,
  },
  chipLarge: { fontSize: 20, lineHeight: 26 },
  missing: { gap: spacing.sm, paddingTop: spacing.lg, paddingHorizontal: spacing.sm },
  missingRows: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    maxWidth: '100%',
  },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  footerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  importBtn: {
    borderRadius: radii.pill,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  importOff: { opacity: 0.4 },
  // flexShrink is the static half of the inline maxHeight — it is what lets the
  // cap actually squeeze the card rather than the card overflowing it.
  picker: { flexShrink: 1, overflow: 'hidden' },
  pickHead: { gap: 2, padding: spacing.lg, paddingBottom: spacing.sm },
  pickScroll: { flexGrow: 0, flexShrink: 1 },
  pickList: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // Takes the width so the "already on ..." line wraps to one truncated line
  // under the name rather than pushing the name out of the row.
  pickBody: { flex: 1 },
});
