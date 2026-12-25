import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams } from 'expo-router';
import { useGoBack } from '@/lib/navigate';
import { memo, useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { AisleSign } from '@/components/aisle-sign';
import { Handle, Pile, pileCapacity, pileHeight, RIM_H, Slots } from '@/components/basket';
import { ClaimChip, ShoppersBadge } from '@/components/claim-chip';
import { ItemEmoji } from '@/components/item-emoji';
import { MeshBackground } from '@/components/mesh-background';
import { Pressable } from '@/components/pressable';
import { Safe } from '@/components/safe';
import { SupermarketBadge } from '@/components/supermarket-badge';
import { TickBox } from '@/components/tick-box';
import { SyncNote } from '@/components/sync-note';
import { CATEGORY_ORDER } from '@/lib/categorize';
import { haptics } from '@/lib/haptics';
import { basketTint } from '@/lib/list-tint';
import { DURATION, SPRING } from '@/lib/motion';
import { cutGroups, sameRow, useEvent, useGrowing } from '@/lib/row';
import { supermarketLabel } from '@/lib/supermarkets';
import { useAuth } from '@/store/auth';
import { useGroceries, useList, type Item } from '@/store/groceries';
import { useHousehold } from '@/store/household';
import { useLocale, useT } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/** Glyph size in the basket at the bottom. */
const PILE = 27;

/**
 * Shopping Mode: a focused, in-store view of one list. Big tap targets, items
 * grouped in aisle order, and the screen kept awake so it doesn't sleep
 * mid-shop. Checking an item here logs the purchase, exactly like ticking it off
 * the list — so the pantry keeps learning either way.
 *
 * ---------------------------------------------------------------------------
 * The basket at the bottom IS the progress bar
 * ---------------------------------------------------------------------------
 *
 * Tick the milk and a milk drops into it. That is the whole feedback this screen
 * needs — it says the tap took, which thing it took, and how the shop is going —
 * and it says it at the bottom of the phone, where the thumb already is, rather
 * than as a 6pt line at the top of a screen being read at arm's length.
 *
 * The count is written on the front of it for anyone who wants the number, and
 * for anyone who cannot see the picture.
 */
export default function ShoppingModeScreen() {
  const goBack = useGoBack();
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, scheme } = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const scrollIndicator = useScrollIndicator();
  const t = useT();
  const list = useList(id);
  const { toggleItem, setClaim, shoppersOnline } = useGroceries();
  const { user } = useAuth();
  const { members } = useHousehold();

  // A claim carries a user id; the household roster is where its name lives.
  const nameFor = (userId: string): string =>
    members.find((m) => m.user_id === userId)?.display_name?.trim() || t('claim.someone');

  const shopperNames = useMemo(
    () => shoppersOnline.map((id) => nameFor(id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shoppersOnline, members, t],
  );
  const { logPurchase, unlogRecent } = usePantryIntel();

  const grouped = useMemo(() => {
    if (!list) return [];
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      items: list.items.filter((it) => it.category === cat),
    })).filter((g) => g.items.length > 0);
  }, [list]);
  // The first screenful straight away, the rest a moment later. See lib/row.
  const built = useGrowing(list?.items.length ?? 0);
  const visible = useMemo(() => cutGroups(grouped, built), [grouped, built]);

  /*
   * The order things went into the basket, so the latest one lands at the end of
   * the pile rather than wherever its aisle puts it. Only this screen's own
   * ticks have an order; anything already in, or ticked by somebody else, is
   * simply already there.
   */
  const [order, setOrder] = useState<string[]>([]);

  const total = list?.items.length ?? 0;
  const checked = list?.items.filter((it) => it.checked).length ?? 0;
  const allDone = total > 0 && checked === total;

  // One jump from the whole basket when the last thing goes in. Not when the
  // screen opens on a list that was finished yesterday.
  const hop = useSharedValue(0);
  useEffect(() => {
    if (!allDone || reduced || order.length === 0) return;
    hop.value = withSequence(
      withTiming(2.4, { duration: DURATION.exit }),
      withSpring(0, SPRING.drop),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDone]);

  // One function each for every row, so a tick redraws the row that was ticked.
  // Above the return because they are hooks; only a row ever calls them, so by
  // then there is a list. See lib/row.
  const onRowToggle = useEvent((it: Item) => onToggle(it));
  const onRowClaim = useEvent((it: Item) => {
    haptics.tick();
    if (list) setClaim(list.id, it.id, it.claimedBy == null);
  });

  if (!list) {
    return (
      <View style={styles.root}>
        <MeshBackground />
        <Safe style={styles.fill}>
          <Text style={[type.body, { color: colors.ink, padding: spacing.xl }]}>
            {t('listDetail.gone')}
          </Text>
          <Pressable onPress={() => goBack()} accessibilityRole="button" style={styles.exitBtn}>
            <Text style={[type.body, { color: colors.accent }]}>{t('common.close')}</Text>
          </Pressable>
        </Safe>
      </View>
    );
  }

  const tint = basketTint(list.id, scheme);
  const inBasket = list.items.filter((it) => it.checked);
  const pile = [
    ...inBasket.filter((it) => !order.includes(it.id)),
    ...order.flatMap((key) => inBasket.find((it) => it.id === key) ?? []),
  ]
    .slice(-pileCapacity(width, PILE))
    .map((it) => ({ key: it.id, name: it.name, category: it.category }));

  const onToggle = (item: Item) => {
    // Checking = putting it in the cart → a purchase (feeds the pantry). The
    // burn-rate engine's same-day guard makes an accidental re-tick harmless.
    if (!item.checked) {
      // Same detail as the list screen, so a shop done in Shopping Mode lands
      // in the spend history rather than logging a purchase with no price.
      logPurchase(item.name, item.category, {
        priceCents: item.priceCents,
        store: item.store ?? list.store ?? null,
        quantity: item.quantity,
        packs: item.packs,
        unit: item.unit,
        bio: item.bio,
      });
      haptics.success();
    } else {
      // Unticking removes the transaction only if it is younger than the
      // mistake window; an older one is a real past purchase and stands. Same
      // rule as the list screen — this screen has no check-off debounce, so
      // the record always exists by the time we get here.
      unlogRecent(item.name);
      haptics.tick();
    }
    setOrder((prev) => {
      const rest = prev.filter((key) => key !== item.id);
      return item.checked ? rest : [...rest, item.id];
    });
    toggleItem(list.id, item.id);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Safe style={styles.fill} edges={['top']}>
        <View style={styles.header}>
          <View style={styles.grow}>
            <Text
              style={[type.h1, { color: colors.ink }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              accessibilityRole="header"
            >
              {list.name}
            </Text>
            {list.store && (
              <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
                {supermarketLabel(list.store) ?? list.store}
              </Text>
            )}
            {/* Renders nothing when you're shopping alone. */}
            <ShoppersBadge names={shopperNames} />
            <SyncNote />
          </View>
          <Pressable
            onPress={() => goBack()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            style={styles.close}
          >
            <Ionicons name="close" size={28} color={colors.ink} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.list} {...scrollIndicator}>
          {visible.map((group) => (
            <View key={group.category}>
              <AisleSign
                category={group.category}
                done={group.items.every((it) => it.checked)}
              />
              {group.items.map((it, i) => (
                <ShopRow
                  key={it.id}
                  item={it}
                  divided={i > 0}
                  claimable={shoppersOnline.length > 0 || it.claimedBy != null}
                  claimedByName={it.claimedBy ? nameFor(it.claimedBy) : null}
                  mine={it.claimedBy != null && it.claimedBy === user?.id}
                  onToggle={onRowToggle}
                  onClaim={onRowClaim}
                />
              ))}
            </View>
          ))}

          {allDone && (
            <View style={styles.done}>
              <Text style={[type.h1, { color: colors.ink, textAlign: 'center' }]}>
                {t('shop.allDoneTitle')}
              </Text>
              <Text style={[type.bodyRegular, { color: colors.muted, textAlign: 'center' }]}>
                {t('shop.allDoneBody')}
              </Text>
            </View>
          )}
        </ScrollView>

        {/* The basket, resting on the bottom edge of the phone. */}
        <View style={{ height: pileHeight(PILE) }}>
          {/* So a row slides out of sight behind it instead of being cut. */}
          <LinearGradient
            pointerEvents="none"
            colors={[colors.bg + '00', colors.bg]}
            style={styles.fade}
          />
          <Handle width={width} height={pileHeight(PILE)} color={tint.rim} />
          <Pile items={pile} width={width} size={PILE} hop={hop} />
        </View>
        <View style={[styles.rim, { backgroundColor: tint.rim }]} />
        <Safe style={[styles.basket, { backgroundColor: tint.front }]} edges={['bottom']}>
          <Slots width={width - 20} color={tint.slot} />
          <View style={styles.basketRow}>
            <Text
              style={[type.h3, styles.grow, styles.onTint]}
              numberOfLines={2}
              accessibilityLiveRegion="polite"
            >
              {t('shop.inBasket', { checked, total })}
            </Text>
            <Pressable
              onPress={() => goBack()}
              accessibilityRole="button"
              style={styles.exitBtn}
            >
              <Text style={[type.body, { color: tint.front }]} numberOfLines={1}>
                {allDone ? t('common.done') : t('shop.finish')}
              </Text>
            </Pressable>
          </View>
        </Safe>
      </Safe>
    </View>
  );
}

/** One thing to put in the basket. */
const ShopRow = memo(function ShopRow({
  item: it,
  divided,
  claimable,
  claimedByName,
  mine,
  onToggle,
  onClaim,
}: {
  item: Item;
  /** A hairline above it, on every row but the first of an aisle. */
  divided: boolean;
  /** Someone else is shopping, or somebody already has this one. */
  claimable: boolean;
  claimedByName: string | null;
  mine: boolean;
  onToggle: (item: Item) => void;
  onClaim: (item: Item) => void;
}) {
  const { colors } = useTheme();
  const amount = useLocale().amount(it.quantity, it.unit, it.packs);
  return (
    <View
      style={divided && [styles.divided, { borderTopColor: colors.line }]}
    >
      {/* Ticked rows stay exactly where they are. Collapsing them
          would slide the next item under a thumb already on its
          way down. */}
      <Pressable
        onPress={() => onToggle(it)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: it.checked }}
        accessibilityLabel={[it.name, amount, it.store].filter(Boolean).join(', ')}
        style={styles.row}
      >
        <TickBox on={it.checked} />
        {/*
          Tiled, like the list this screen IS.

          Tapping "start shopping" should not change what an item
          looks like — it is the same list, the same rows, read at
          arm's length instead of at a desk. Bigger than the list
          screen's 18 for exactly that reason, and the tile scales
          with it.
        */}
        <ItemEmoji
          name={it.name}
          category={it.category}
          size={22}
          tile
          dim={it.checked}
        />
        <View style={styles.grow}>
          <Text
            style={[
              styles.name,
              { color: it.checked ? colors.muted : colors.ink },
              it.checked && styles.struck,
            ]}
            numberOfLines={2}
          >
            {it.name}
          </Text>
          {(amount != null || it.store != null) && (
            <View style={styles.meta}>
              {it.store != null && <SupermarketBadge store={it.store} size={16} />}
              {amount != null && (
                <Text style={[type.sub, { color: colors.muted }]}>{amount}</Text>
              )}
            </View>
          )}
        </View>
      </Pressable>
      {/* Claiming matters most here — this is the screen you're
          holding while walking the aisles. Beside the row rather
          than inside it, because a button within a checkbox is one
          a screen reader never gets to. */}
      {claimable && !it.checked && (
        <View style={styles.claimRow}>
          <ClaimChip claimedByName={claimedByName} mine={mine} onPress={() => onClaim(it)} />
        </View>
      )}
    </View>
  );
}, sameRow);

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1, backgroundColor: 'transparent' },
  grow: { flex: 1, minWidth: 0 },
  onTint: { color: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  close: { width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xl, paddingBottom: spacing.xl },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 64,
  },
  // In line with the name, past the tick and the tile.
  claimRow: { marginLeft: 34 + 40 + spacing.md * 2, marginBottom: spacing.md },
  name: { fontSize: 20, lineHeight: 25, fontWeight: '600' },
  struck: { textDecorationLine: 'line-through' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 1 },
  done: { alignItems: 'center', gap: spacing.xs, paddingTop: spacing.md },
  fade: { position: 'absolute', left: 0, right: 0, bottom: '100%', height: 28 },
  rim: { height: RIM_H, borderRadius: RIM_H / 2, marginHorizontal: 4, zIndex: 1 },
  basket: {
    marginTop: -RIM_H / 2,
    paddingTop: RIM_H / 2,
    paddingBottom: spacing.md,
    marginHorizontal: 10,
  },
  basketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  exitBtn: {
    minHeight: 50,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.pill,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
