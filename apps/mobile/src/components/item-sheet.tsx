import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { UNITS } from '@korb/shared';

import { Frosted } from '@/components/frosted';
import { ListPickerSheet } from '@/components/list-picker-sheet';
import { Pressable } from '@/components/pressable';
import { SheetPullArea, SheetScrollView, useSheetPull } from '@/components/sheet-pull';
import { SupermarketBadge } from '@/components/supermarket-badge';
import { canonicalStore, supermarketLabel } from '@/lib/supermarkets';
import { TextPromptModal } from '@/components/text-prompt-modal';
import { currencySymbolFor } from '@/i18n';
import { categoryLabel, CATEGORY_ORDER } from '@/lib/categorize';
import { haptics } from '@/lib/haptics';
import { SPRING, useLastPresent } from '@/lib/motion';
import { rememberItemDetails } from '@/lib/item-memory';
import { decimalMarkFor } from '@/i18n/regions';
import {
  amountLabel,
  historyFor,
  parseQuantity,
  totalFor,
  unitPrice,
  unitPriceParts,
} from '@/lib/purchase-log';
import { orderedStoreOptions, recordStoreUse, useStorePrefs } from '@/lib/store-prefs';
import { useItemLeaving } from '@/lib/use-item-leaving';
import { useGroceries, useItem } from '@/store/groceries';
import { useLocale } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

// The real units only. "none" was a segment of its own and earned nothing: an
// item with no quantity shows no amount whatever the unit says, so the empty
// number field beside this already means "not measured". A unit suggested on add
// (lib/item-unit.ts) is only ever a prefill — this strip is the override, and
// whatever is chosen here is remembered per item and wins on every later add.
const UNIT_OPTIONS: string[] = [...UNITS];



interface ItemSheetProps {
  listId: string;
  itemId: string | null;
  onClose: () => void;
}

/**
 * Bottom sheet shown right after an item is added ("Added to <category>") and
 * again when tapping an item to edit it. Everything below the category is
 * optional — quantity, price and the supermarket to buy it from.
 */
export function ItemSheet({ listId, itemId, onClose }: ItemSheetProps) {
  const { colors, scheme } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const insets = useSafeAreaInsets();
  const { t, currency, money, region, unitName } = useLocale();
  const { updateItem, renameItem } = useGroceries();
  const leaving = useItemLeaving();
  const liveItem = useItem(listId, itemId ?? undefined);
  const storePrefs = useStorePrefs();

  // Rendered through the exit, so the sheet doesn't blank the moment itemId
  // goes null on close. See useLastPresent.
  const itemObj = useLastPresent(liveItem);

  const [name, setName] = useState('');
  const [qtyText, setQtyText] = useState('');
  const [priceText, setPriceText] = useState('');
  const [customStore, setCustomStore] = useState(false);
  const [moving, setMoving] = useState(false);
  /** What to say once the sheet is gone. Said sooner, it is said behind it. */
  const farewell = useRef<(() => void) | null>(null);
  const closed = () => {
    onClose();
    farewell.current?.();
    farewell.current = null;
  };

  // We drive enter/exit ourselves (Modal animationType="none"): sheetY is the
  // sheet's offset from its resting place — screen height when hidden, 0 when
  // open. The full-screen backdrop fades in lockstep, so dragging never
  // reveals an undimmed strip and closing is one continuous motion.
  const { height: screenH } = useWindowDimensions();
  const sheetY = useSharedValue(screenH);

  // Seed local fields and play the enter animation when an item opens.
  useEffect(() => {
    if (!liveItem) return;
    setName(liveItem.name);
    // With the mark this region reads: "1.082" typed back in Germany is a thousand.
    const mark = decimalMarkFor(region);
    setQtyText(liveItem.quantity != null ? String(liveItem.quantity).replace('.', mark) : '');
    /*
     * The field shows the PER-PACK price, so what is stored (the total) has to
     * be divided back out by the count to seed it. Round to cents on the way in
     * or 999c across 3 packs redisplays as 3.3299999999999996.
     */
    const packs = liveItem.packs > 0 ? liveItem.packs : 1;
    setPriceText(
      liveItem.priceCents != null
        ? (Math.round(liveItem.priceCents / packs) / 100).toFixed(2).replace('.', mark)
        : '',
    );
    cancelAnimation(sheetY);
    // Entrance has no gesture behind it, but a spring still reads better than a
    // curve here because the sheet is heavy — it arrives and settles rather
    // than gliding to a stop. Clamped, so it never overshoots past its edge.
    sheetY.value = withSpring(0, SPRING.sheet);
  }, [itemId]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Commit a rename — once, when the field is done, and only if it can succeed.
   *
   * This used to write on every keystroke (`onChangeText` → `patch({ name })`),
   * which is wrong twice over. It sends one UPDATE per character, and worse, it
   * has no moment at which the name is finished and can be checked: renaming
   * "Oilve OLI" to "Olive Oil" on a list that already has an "Olive Oil" is a
   * write the unique index (migration 0018) refuses, so it came back 409, the
   * store resynced, and the rename simply undid itself with a Sentry issue as
   * the only trace. The user's report was exactly that: no warning, no
   * duplicate message, an error notification.
   *
   * So the name settles on blur and on close, and the store's `renameItem`
   * decides — it holds the check, so no caller can forget it. A refusal puts
   * the field back to the real name and says which item is in the way, because
   * "nothing happened" is the failure mode this is here to end.
   */
  const commitName = () => {
    if (!liveItem) return;
    const next = name.trim();
    // Blank is not a delete — restore rather than clearing the item's name.
    if (!next) {
      setName(liveItem.name);
      return;
    }
    if (next === liveItem.name) return;
    const result = renameItem(listId, liveItem.id, next);
    if (result.ok) return;
    setName(liveItem.name);
    Alert.alert(
      t('listDetail.dupTitle'),
      result.conflict.checked
        ? t('itemSheet.renameDupCart', { name: result.conflict.name })
        : t('itemSheet.renameDup', { name: result.conflict.name }),
    );
  };

  // On close, remember the UNIT this item is measured in, so the next add of the
  // same name starts with kilos rather than nothing. One capture point covers
  // every close path — the X, the backdrop, and pull-to-dismiss.
  //
  // Only the unit. The quantity, the price, the pack count and the store are
  // facts about one shopping trip, not about the item, and prefilling them put
  // numbers on a new row that nobody had entered.
  const rememberUsuals = () => {
    if (!itemObj) return;
    rememberItemDetails(itemObj.name, { unit: itemObj.unit });
  };

  /**
   * Animate the sheet off-screen, then tell the parent to unmount.
   *
   * `velocity` is the speed the finger was travelling when it let go, so a hard
   * flick throws the sheet off screen fast and a lazy drag past the threshold
   * eases it out. Defaulted to 0 for the close paths with no gesture (the X
   * button, the backdrop tap).
   */
  const requestClose = (velocity = 0) => {
    // Before rememberUsuals, so a rename that lands is the name remembered
    // against — and so closing the sheet counts as finishing the field, for the
    // user who types a new name and drags the sheet away without blurring it.
    commitName();
    rememberUsuals();
    cancelAnimation(sheetY);
    sheetY.value = withSpring(
      screenH,
      { ...SPRING.sheet, velocity },
      (finished) => {
        if (finished) runOnJS(closed)();
      },
    );
  };

  // Through requestClose like the X and the backdrop, so a pull remembers the
  // unit and finishes the name too.
  const pull = useSheetPull({ y: sheetY, open: itemId != null, onClose: requestClose });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sheetY.value }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(sheetY.value, [0, screenH * 0.7], [1, 0], Extrapolation.CLAMP),
  }));

  const visible = itemId != null;
  if (!itemObj) {
    // Never opened yet — nothing to render.
    return null;
  }

  const patch = (p: Parameters<typeof updateItem>[2]) => {
    if (liveItem) updateItem(listId, liveItem.id, p);
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={() => requestClose()}>
      {/* A Modal is its own native window, and gesture-handler only sees
          touches that pass through one of ITS roots. The one in _layout.tsx is
          in the app's window, not this one, so the pull-to-dismiss below had
          never run in its life — the handle was decoration. See sheet.tsx for
          the full account. */}
      <GestureHandlerRootView style={styles.fill}>
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.fill}
      >
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable
            style={styles.fillPlain}
            onPress={() => requestClose()}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
          />
        </Animated.View>
        <SheetPullArea pull={pull}>
        <Animated.View collapsable={false} style={[styles.sheet, sheetStyle]}>
          <Frosted
            over="content"
            intensity={scheme === 'dark' ? 40 : 60}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={[styles.grab, { backgroundColor: colors.line }]} />
          <View style={[styles.header, styles.headerZone]}>
            {/* One title now. The sheet used to double as an
                "Added to Dairy" confirmation because adding opened it
                automatically; it no longer does, so every opening is an
                edit and the header can say so plainly. */}
            <Text style={[type.h2, { color: colors.ink, flex: 1 }]}>
              {t('itemSheet.editItem')}
            </Text>
            <Pressable
              onPress={() => requestClose()}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
            >
              <Ionicons name="close" size={24} color={colors.muted} />
            </Pressable>
          </View>
          <SheetScrollView
            {...scrollIndicator}
            style={styles.scrollArea}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scroll}
          >
            {/* Name */}
            <Field label={t('itemSheet.itemLabel')}>
              <TextInput
                value={name}
                onChangeText={setName}
                // The name is committed when the field is finished, not per
                // keystroke — see commitName. `submitBehavior` (which supersedes
                // blurOnSubmit) so the Done key really ends editing rather than
                // leaving the field focused with an uncommitted name in it.
                onBlur={commitName}
                onSubmitEditing={commitName}
                returnKeyType="done"
                submitBehavior="blurAndSubmit"
                style={[styles.input, inputColors(colors)]}
              />
            </Field>

            {/* Category */}
            <Field label={t('itemSheet.categoryLabel')}>
              <View style={styles.chips}>
                {CATEGORY_ORDER.map((cat) => {
                  const active = itemObj.category === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => {
                        if (itemObj.category !== cat) haptics.snap(); // moved between categories
                        patch({ category: cat });
                      }}
                      style={[
                        styles.chip,
                        { borderColor: active ? colors.accent : colors.line },
                        active && { backgroundColor: colors.accentSoft },
                      ]}
                    >
                      <Text
                        style={[styles.chipText, { color: active ? colors.accent : colors.muted }]}
                      >
                        {categoryLabel(cat, t)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Field>

            {/* Quantity: how much is in one pack. */}
            <Field label={t('itemSheet.quantityLabel')}>
              <View style={styles.amountRow}>
                <TextInput
                  value={qtyText}
                  onChangeText={(t) => {
                    setQtyText(t);
                    patch({ quantity: parseQuantity(t, decimalMarkFor(region)) });
                  }}
                  placeholder="—"
                  placeholderTextColor={colors.muted}
                  keyboardType="decimal-pad"
                  style={[styles.input, styles.qtyInput, inputColors(colors)]}
                />
                {/* A connected strip rather than loose chips: it reads as
                    "exactly one of these" and costs a single row. */}
                <View style={[styles.segment, { borderColor: colors.line }]}>
                  {UNIT_OPTIONS.map((u, i) => {
                    const active = itemObj.unit === u;
                    return (
                      <Pressable
                        key={u}
                        onPress={() => patch({ unit: u })}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={unitName(u)}
                        style={[
                          styles.segmentCell,
                          i > 0 && { borderLeftWidth: 1, borderLeftColor: colors.line },
                          active && { backgroundColor: colors.accentSoft },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.segmentText,
                            { color: active ? colors.accent : colors.muted },
                          ]}
                        >
                          {unitName(u)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </Field>

            {/* Price: the sum, written out as a sum.
                unit price × packs = total, left to right, with the total as the
                only thing that is not an input. That direction is the whole
                rule — the two boxes are causes and the total is their effect,
                so it can never disagree with them.

                It used to run the other way. The stored value is the TOTAL, the
                field showed total ÷ packs, and the line under it read
                "3 × €0.33 = €1.00" — which is not true, and was on screen. The
                total shown here is computed from what is IN the field, so the
                arithmetic on the row is always the arithmetic it displays. */}
            <Field label={t('itemSheet.priceLabel')}>
              <View style={styles.priceMathRow}>
                <View style={[styles.input, styles.priceRow, styles.priceCell, inputColors(colors)]}>
                  <Text style={[type.body, { color: colors.muted }]}>
                    {currencySymbolFor(currency)}
                  </Text>
                  <TextInput
                    value={priceText}
                    onChangeText={(t) => {
                      setPriceText(t);
                      // The same expression the two steppers use. It was
                      // spelled out longhand here and abbreviated there, which
                      // is how one of three copies comes to disagree.
                      patch({
                        priceCents: totalFor(t, itemObj.packs, decimalMarkFor(region)),
                      });
                    }}
                    placeholder={`0${decimalMarkFor(region)}00`}
                    placeholderTextColor={colors.muted}
                    keyboardType="decimal-pad"
                    style={[styles.priceInput, { color: colors.ink }]}
                  />
                </View>

                <Text style={[styles.mathOp, { color: colors.muted }]}>×</Text>

                <View style={[styles.stepper, { borderColor: colors.line }]}>
                  <Pressable
                    onPress={() => {
                      haptics.tick();
                      const next = Math.max(1, itemObj.packs - 1);
                      // Recomputed from the FIELD, not from the stored total:
                      // changing the count must not change the unit price.
                      patch({ packs: next, priceCents: totalFor(priceText, next, decimalMarkFor(region)) });
                    }}
                    disabled={itemObj.packs <= 1}
                    accessibilityRole="button"
                    accessibilityLabel={t('itemSheet.packsFewer')}
                    style={[styles.stepBtn, itemObj.packs <= 1 && styles.stepOff]}
                  >
                    <Ionicons name="remove" size={16} color={colors.ink} />
                  </Pressable>
                  <Text style={[type.body, styles.stepValue, { color: colors.ink }]}>
                    {itemObj.packs}
                  </Text>
                  <Pressable
                    onPress={() => {
                      haptics.tick();
                      const next = Math.min(999, itemObj.packs + 1);
                      patch({ packs: next, priceCents: totalFor(priceText, next, decimalMarkFor(region)) });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('itemSheet.packsMore')}
                    style={styles.stepBtn}
                  >
                    <Ionicons name="add" size={16} color={colors.ink} />
                  </Pressable>
                </View>

                <Text style={[styles.mathOp, { color: colors.muted }]}>=</Text>

                {/* Derived, and deliberately not a field. Nothing here takes
                    focus or a keyboard, because a total you can type is a total
                    that can contradict the numbers beside it. */}
                <View style={[styles.totalCell, { borderColor: colors.line }]}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                    style={[type.body, styles.totalText, { color: colors.ink }]}
                  >
                    {money(totalFor(priceText, itemObj.packs, decimalMarkFor(region)) ?? 0)}
                  </Text>
                </View>
              </View>
            </Field>

            {/* Organic / local (optional).
                A claim only the shopper can make: Korb cannot tell whether the
                milk in the trolley was organic, so it never guesses. It sits
                after the price because that is the order the packet is read in
                — what it is, how much, how much it cost, then what kind. */}
            <Pressable
              onPress={() => {
                haptics.tick();
                patch({ bio: !itemObj.bio });
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: itemObj.bio }}
              style={[
                styles.bioRow,
                {
                  borderColor: itemObj.bio ? colors.accent : colors.line,
                  backgroundColor: itemObj.bio ? colors.accentSoft : 'transparent',
                },
              ]}
            >
              <Ionicons
                name={itemObj.bio ? 'leaf' : 'leaf-outline'}
                size={20}
                color={itemObj.bio ? colors.accent : colors.muted}
              />
              <View style={styles.bioGrow}>
                <Text style={[type.body, { color: colors.ink }]}>{t('eco.bioLabel')}</Text>
                <Text style={[type.sub, { color: colors.muted }]}>{t('eco.bioHint')}</Text>
              </View>
              <Ionicons
                name={itemObj.bio ? 'checkmark-circle' : 'ellipse-outline'}
                size={22}
                color={itemObj.bio ? colors.accent : colors.line}
              />
            </Pressable>

            {/* What the receipt said, when one was scanned. Read-only: it is
                evidence about a trip that already happened, not a field. */}
            <LastBought name={itemObj.name} />

            {/* Supermarket (optional) */}
            <Field label={t('itemSheet.buyAtLabel')}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.storeRow}
                keyboardShouldPersistTaps="handled"
              >
                <StoreOption
                  active={itemObj.store == null}
                  onPress={() => patch({ store: null })}
                  colors={colors}
                >
                  <Ionicons name="remove-circle-outline" size={22} color={colors.muted} />
                  <Text style={[styles.storeLabel, { color: colors.muted }]}>
                    {t('itemSheet.storeNone')}
                  </Text>
                </StoreOption>

                {orderedStoreOptions(storePrefs, region, itemObj.store).map((entry) => (
                  <StoreOption
                    key={entry.id}
                    active={itemObj.store === entry.id}
                    onPress={() => {
                      patch({ store: entry.id });
                      recordStoreUse(entry.id);
                    }}
                    colors={colors}
                  >
                    <SupermarketBadge store={entry.id} />
                    <Text style={[styles.storeLabel, { color: colors.ink }]} numberOfLines={1}>
                      {entry.kind === 'chain' ? entry.chain.name : entry.id}
                    </Text>
                  </StoreOption>
                ))}

                <StoreOption active={false} onPress={() => setCustomStore(true)} colors={colors}>
                  <View style={[styles.customBadge, { borderColor: colors.accent }]}>
                    <Ionicons name="add" size={16} color={colors.accent} />
                  </View>
                  <Text style={[styles.storeLabel, { color: colors.accent }]} numberOfLines={1}>
                    {t('itemSheet.storeOther')}
                  </Text>
                </StoreOption>
              </ScrollView>
            </Field>

            {/* For the milk that was put on the wrong list. It used to take
                deleting it here and typing it again there. */}
            <Pressable
              onPress={() => {
                // Finish the name first: the item that moves is the one named.
                commitName();
                setMoving(true);
              }}
              accessibilityRole="button"
              style={styles.move}
            >
              <Ionicons name="arrow-redo-outline" size={19} color={colors.accent} />
              <Text style={[type.body, { color: colors.accent }]}>{t('itemSheet.move')}</Text>
            </Pressable>
          </SheetScrollView>

          {/* Pinned footer — always reachable, above the keyboard */}
          <View
            style={[
              styles.footer,
              { borderTopColor: colors.line, paddingBottom: Math.max(insets.bottom, spacing.md) },
            ]}
          >
            {/* Deleting used to be a swipe on the row and nothing else, which
                nobody is told about and not everybody can do. The item is gone
                before the sheet has finished leaving, so what is behind it is
                already the list without it; the sheet itself draws from
                useLastPresent and so does not blank on the way out. */}
            <Pressable
              onPress={() => {
                if (!itemObj) return;
                haptics.tick();
                requestClose();
                farewell.current = leaving.remove(listId, itemObj);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('listDetail.removeItem')}
              style={[styles.remove, { borderColor: colors.line }]}
            >
              <Ionicons name="trash-outline" size={21} color={colors.crit} />
            </Pressable>
            <Pressable
              onPress={() => requestClose()}
              accessibilityRole="button"
              style={[styles.done, { backgroundColor: colors.accent }]}
            >
              <Text style={[type.body, { color: colors.accentInk }]}>{t('common.done')}</Text>
            </Pressable>
          </View>
        </Animated.View>
        </SheetPullArea>
      </KeyboardAvoidingView>
      </GestureHandlerRootView>

      <TextPromptModal
        visible={customStore}
        title={t('itemSheet.customStoreTitle')}
        placeholder={t('itemSheet.customStorePlaceholder')}
        confirmLabel={t('itemSheet.customStoreConfirm')}
        onCancel={() => setCustomStore(false)}
        onSubmit={(value) => {
          patch({ store: canonicalStore(value) });
          recordStoreUse(value);
          setCustomStore(false);
        }}
      />

      <ListPickerSheet
        visible={moving}
        title={t('itemSheet.moveTo', { item: itemObj.name })}
        except={listId}
        items={[{ display: itemObj.name, category: itemObj.category }]}
        onCancel={() => setMoving(false)}
        onPick={(id, listName) => {
          setMoving(false);
          haptics.tick();
          requestClose();
          farewell.current = leaving.move(listId, itemObj, { id, name: listName });
        }}
      />
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[type.label, { color: colors.muted }]}>{label}</Text>
      {children}
    </View>
  );
}

function StoreOption({
  active,
  onPress,
  colors,
  children,
}: {
  active: boolean;
  onPress: () => void;
  colors: ReturnType<typeof useTheme>['colors'];
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.storeOption,
        { borderColor: active ? colors.accent : colors.line },
        active && { backgroundColor: colors.accentSoft },
      ]}
    >
      {children}
    </Pressable>
  );
}

const inputColors = (colors: ReturnType<typeof useTheme>['colors']) => ({
  color: colors.ink,
  backgroundColor: colors.bg,
  borderColor: colors.line,
});

/**
 * The last time this was actually bought, as the receipt recorded it.
 *
 * ---------------------------------------------------------------------------
 * Why any of this needs showing
 * ---------------------------------------------------------------------------
 *
 * A matched purchase is filed under the shopper's own word — "Coffee" — which
 * is what keeps one item's history in one thread. The receipt knew rather more:
 * the brand, the product's full description, the pack size, what was paid. All
 * of it went into the purchase log, and the item sheet went on showing an empty
 * quantity and €0.00, so the honest summary was that scanning a receipt changed
 * nothing you could see.
 *
 * The editable fields above now carry the receipt's numbers too. This is the
 * part that CANNOT be a field: brand and description are facts about one trip
 * to one shop. Written into the name they would fragment the item's history;
 * written onto the row they would go stale the next time a different coffee is
 * bought. So they are shown from the log, where they are true, and shown as a
 * record rather than as something to fill in.
 *
 * Renders nothing at all when there is no priced history — which is most items,
 * most of the time, and a heading over an empty space is worse than silence.
 */
function LastBought({ name }: { name: string }) {
  const { colors } = useTheme();
  const { t, money, language } = useLocale();
  const { purchases } = usePantryIntel();

  const last = historyFor(purchases, name).find((p) => p.priceCents != null);
  if (!last) return null;

  /*
   * Per PACK, which is what "each" means — the total divided by how many were
   * bought. This read unitPrice, which is per unit of MEASURE: for 2 × 500 g at
   * €4.99 that is 0.499 cents per gram, so the line rendered "€0.00 each".
   * Right for a litre by luck, wrong for everything sold by weight.
   */
  const each =
    last.priceCents != null && last.packs > 1 ? last.priceCents / last.packs : null;
  // And the shelf-edge figure, scaled so grams read as kilos. See
  // unitPriceParts — the same helper the purchase history leads with.
  const per = unitPriceParts(last);
  const when = new Date(last.at).toLocaleDateString(language, {
    day: 'numeric',
    month: 'short',
  });

  return (
    <View style={[styles.lastBought, { borderColor: colors.line }]}>
      <View style={styles.lastHead}>
        <Ionicons name="receipt-outline" size={14} color={colors.muted} />
        <Text style={[type.label, { color: colors.muted }]}>
          {t('itemSheet.lastBought', { when })}
          {last.store ? ` · ${supermarketLabel(last.store) ?? last.store}` : ''}
        </Text>
      </View>

      {/* Brand and description, each only when the receipt named one. Most
          hand-logged purchases have neither. */}
      {(last.brand || last.description) && (
        <Text style={[type.body, { color: colors.ink }]}>
          {last.brand ? <Text style={styles.lastBrand}>{last.brand}</Text> : null}
          {last.brand && last.description ? ' · ' : ''}
          {last.description ?? ''}
        </Text>
      )}

      <Text style={[type.sub, { color: colors.muted }]}>
        {amountLabel(last) != null ? `${amountLabel(last)} · ` : ''}
        {money(last.priceCents ?? 0)}
        {/* Both only when they are different numbers from the total —
            otherwise it reads as the same price printed twice. */}
        {each != null ? ` · ${money(Math.round(each))} ${t('itemSheet.each')}` : ''}
        {per != null
          ? ` · ${money(per.cents)}${per.unit === 'pcs' ? ` ${t('itemSheet.each')}` : ` / ${per.unit}`}`
          : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  lastBought: {
    gap: 2,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  lastHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  lastBrand: { fontWeight: '600' },
  bioGrow: { flex: 1, minWidth: 0 },
  bioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  fill: { flex: 1, justifyContent: 'flex-end' },
  fillPlain: { flex: 1 },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(12,18,10,0.45)',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: spacing.sm,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  grab: { width: 44, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: spacing.sm },
  scrollArea: { flexShrink: 1 },
  scroll: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.lg },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headerZone: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  field: { gap: spacing.sm },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderWidth: 1.5,
    borderRadius: radii.pill,
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
  },
  chipText: { fontSize: 13, fontWeight: '700' },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  // Fixed and narrow: it holds "250" or "1.5". Left to grow it would take the
  // width the six unit segments need.
  qtyInput: { width: 64, textAlign: 'center', paddingHorizontal: spacing.sm },
  // One connected strip. The cells divide what is left after the number field,
  // so all six are equal whatever they say.
  segment: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    flexDirection: 'row',
    height: 44,
    borderWidth: 1,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  segmentCell: {
    flexBasis: 0,
    flexGrow: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: { fontSize: 13, fontWeight: '700' },
  /*
   * The sum row, and every part of it shrinks.
   *
   * The last version put a fixed-width stepper next to a growing price field and
   * a total, which added up to more than the sheet on a 360pt phone — the price
   * box ran off the right edge. Nothing here has a hard width now: the two boxes
   * share what is left after the operators and the stepper, and the stepper
   * itself is built from the narrowest controls that still take a finger.
   */
  priceMathRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  priceCell: { flexBasis: 0, flexGrow: 1.2, flexShrink: 1, minWidth: 0 },
  mathOp: { fontSize: 15, fontWeight: '700' },
  totalCell: {
    flexBasis: 0,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    height: 44,
    borderWidth: 1,
    // Dashed, so it reads as an output rather than something to tap. A solid box
    // identical to the two inputs beside it is an invitation to type in it.
    borderStyle: 'dashed',
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  totalText: { fontWeight: '700' },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderWidth: 1,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  stepBtn: { width: 30, height: 44, alignItems: 'center', justifyContent: 'center' },
  // Dimmed rather than removed at one pack: a control that vanishes shifts the
  // ones beside it, and the row would jump every time the count crossed 1.
  stepOff: { opacity: 0.3 },
  stepValue: { minWidth: 18, textAlign: 'center' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  priceInput: { flex: 1, fontSize: 16, paddingVertical: spacing.md },
  storeRow: { gap: spacing.sm, paddingRight: spacing.lg },
  storeOption: {
    width: 78,
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 1.5,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  storeLabel: { fontSize: 11, fontWeight: '600' },
  customBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  move: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  remove: {
    width: 52,
    height: 52,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  done: {
    flex: 1,
    height: 52,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
