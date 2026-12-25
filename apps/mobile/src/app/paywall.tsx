import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useGoBack } from '@/lib/navigate';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Basket, type BasketItem } from '@/components/basket';
import { MeshBackground } from '@/components/mesh-background';
import { PlusFeatures } from '@/components/plus-features';
import { Pressable } from '@/components/pressable';
import { Safe } from '@/components/safe';
import { ScreenNoticeView, useScreenNotice } from '@/components/screen-notice';
import {
  billingAvailable,
  getPlusOffers,
  purchasePlus,
  restorePlus,
  type PlusOffer,
  type PlusOffers,
} from '@/lib/billing';
import { shelfFor } from '@/lib/first-run';
import { haptics } from '@/lib/haptics';
import { BASKETS } from '@/lib/list-tint';
import { useEntitlement } from '@/store/entitlement';
import { useLocale } from '@/store/locale';
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * Plus is sold through Google Play only, so far. An iPhone used to be told Korb
 * "couldn't reach Google Play" and to try again, which could never work: it is
 * not a fault there, it is simply not for sale yet, and the page says so.
 */
const SOLD_HERE = Platform.OS !== 'ios';

type Phase = 'loading' | 'ready' | 'unavailable' | 'working';

/**
 * The one place Korb asks for money.
 *
 * ---------------------------------------------------------------------------
 * Every price on this screen comes from Google Play
 * ---------------------------------------------------------------------------
 *
 * Not from a constant, not from a translation. `priceString` is formatted by
 * the store for the user's own country and locale — "€2,99", "2,99 €",
 * "9,99 zł" — and the annual saving is computed from the two figures the store
 * returned rather than written down as "44%".
 *
 * That is why the unavailable state below shows an apology instead of prices.
 * A paywall that falls back to hard-coded numbers when the store is
 * unreachable will eventually quote somebody a price we do not charge, in a
 * country nobody thought about, and take their money at a different one. An
 * error and a retry is a much smaller failure.
 *
 * ---------------------------------------------------------------------------
 * Buying does not unlock anything. The server does.
 * ---------------------------------------------------------------------------
 *
 * `purchasePlus` resolving means Play took the money — not that Korb knows.
 * The grant happens when RevenueCat's webhook writes `subscriptions`, and the
 * user is standing in front of us while that is in flight. So a successful
 * purchase polls `my_entitlement()` for a few seconds (`waitForEntitlement`)
 * rather than flipping a local flag.
 *
 * If the poll times out we STILL close and thank them. The alternative — an
 * error after a completed payment — is the worst screen in any app. Their
 * access arrives on the next foreground refresh, which is at most seconds
 * away, and their money is not in limbo either way.
 */
export default function PaywallScreen() {
  const goBack = useGoBack();
  const { colors, scheme } = useTheme();
  const { width } = useWindowDimensions();
  const scrollIndicator = useScrollIndicator();
  const { t, region } = useLocale();
  // A modal presentation: the root toast renders behind this screen and is
  // never seen while it is up. See components/screen-notice.
  const notice = useScreenNotice();
  const { entitled, trialEndsAt, refresh } = useEntitlement();

  // Nothing to wait for where there is no store: the page opens as it stays.
  const [phase, setPhase] = useState<Phase>(() => (billingAvailable() ? 'loading' : 'unavailable'));
  const [offers, setOffers] = useState<PlusOffers | null>(null);
  const [selected, setSelected] = useState<'annual' | 'monthly'>('annual');

  const load = useCallback(async () => {
    setPhase('loading');
    if (!billingAvailable()) {
      setPhase('unavailable');
      return;
    }
    const found = await getPlusOffers();
    setOffers(found);
    setPhase(found ? 'ready' : 'unavailable');
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Said thank you and left: whoever is still waiting has nothing to add. */
  const thanked = useRef(false);

  /**
   * Poll the server until it agrees the purchase happened.
   *
   * Bounded, and the bound is deliberately short: this runs while somebody
   * watches a spinner immediately after paying. Six tries at one second is
   * long enough for a webhook that is working and short enough that a webhook
   * that is not does not feel like a hang.
   */
  const waitForEntitlement = useCallback(async () => {
    for (let i = 0; i < 6 && !thanked.current; i++) {
      await refresh();
      // `entitled` from the closure is a render old, so the loop cannot read
      // it. Re-reading is the provider's job; the loop just gives it time and
      // lets the screen unmount when the value lands (see the effect below).
      await new Promise((r) => setTimeout(r, 1000));
    }
  }, [refresh]);

  // The moment the server says yes, this screen has nothing left to ask for.
  useEffect(() => {
    if (entitled && phase === 'working' && !thanked.current) {
      thanked.current = true;
      haptics.success();
      notice.show(t('paywall.thanks'));
      goBack();
    }
  }, [entitled, phase, notice, t, goBack]);

  const buy = async (offer: PlusOffer) => {
    haptics.tick();
    setPhase('working');
    const outcome = await purchasePlus(offer);
    if (outcome.status === 'cancelled') {
      // Backing out is not a failure and gets no apology, no toast, no report.
      setPhase('ready');
      return;
    }
    if (outcome.status === 'failed') {
      setPhase('ready');
      notice.show(t('paywall.failed'));
      return;
    }
    await waitForEntitlement();
    if (thanked.current) return;
    // Still here means the webhook has not landed yet. Thank them anyway and
    // get out of the way — see the header comment.
    notice.show(t('paywall.thanks'));
    goBack();
  };

  const restore = async () => {
    haptics.tick();
    setPhase('working');
    const had = await restorePlus();
    if (had) {
      await waitForEntitlement();
      if (thanked.current) return;
      notice.show(t('paywall.restored'));
      goBack();
      return;
    }
    setPhase('ready');
    notice.show(t('paywall.nothingToRestore'));
  };

  // The country's own groceries, in a basket of the colour Plus has everywhere.
  const goods = useMemo<BasketItem[]>(
    () =>
      shelfFor(region)
        .slice(0, 9)
        .map((g) => ({ key: g.slug, name: t(`firstRun.goods.${g.slug}`), category: g.category })),
    [region, t],
  );

  const busy = phase === 'working';
  const trialDaysLeft =
    trialEndsAt && trialEndsAt > Date.now()
      ? Math.ceil((trialEndsAt - Date.now()) / 86_400_000)
      : null;

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} disabled={busy} accessibilityRole="button" accessibilityLabel={t('common.close')}>
            <Ionicons name="close" size={26} color={colors.ink} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body} {...scrollIndicator}>
          <Basket items={goods} tint={BASKETS[scheme][2]} width={Math.min(width - spacing.lg * 2, 400)} size={42} style={styles.basket}>
            <View style={styles.front}>
              <Text style={[type.display, styles.onBasket]} accessibilityRole="header">
                {t('paywall.title')}
              </Text>
              <Text style={[type.sub, styles.onBasket]}>{t('paywall.subtitle')}</Text>
            </View>
          </Basket>

          {/* Said before the prices, not after. Somebody still inside their free
              month should know that before they are asked to pay, even though
              it costs a conversion — being told afterwards is what makes people
              feel tricked. */}
          {trialDaysLeft != null && (
            <View style={[styles.trial, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="gift-outline" size={18} color={colors.accent} />
              <Text style={[type.sub, styles.grow, { color: colors.ink }]}>
                {t('paywall.trialLeft', { count: trialDaysLeft })}
              </Text>
            </View>
          )}

          {/* Before the list of what it does: somebody who cannot buy it here
              should not have to read to the bottom to be told. */}
          {phase === 'unavailable' && (
            <View style={[styles.note, { backgroundColor: colors.surface }]}>
              <Text style={[type.body, { color: colors.ink }]}>
                {t(SOLD_HERE ? 'paywall.unavailableTitle' : 'paywall.notHereTitle')}
              </Text>
              <Text style={[type.sub, { color: colors.muted }]}>
                {t(SOLD_HERE ? 'paywall.unavailableBody' : 'paywall.notHereBody')}
              </Text>
              {SOLD_HERE && (
                <Pressable onPress={() => void load()} hitSlop={8} accessibilityRole="button">
                  <Text style={[type.body, { color: colors.accent }]}>{t('paywall.retry')}</Text>
                </Pressable>
              )}
            </View>
          )}

          {/* The one description of Plus in the app. The Insights tab used to
              carry a second, differently-worded one; a shorter list at the
              moment of payment reads as a bait-and-switch even when every line
              of it is true. See lib/plus-pillars.ts. */}
          <PlusFeatures />

          <Text style={[type.sub, { color: colors.muted }]}>
            {t('paywall.nothingLost')}
          </Text>

          {/* Required by Google Play, and the honest answer to "I already paid
              for this on my old phone". */}
          {offers && (phase === 'ready' || busy) && (
            <Pressable onPress={() => void restore()} disabled={busy} hitSlop={8} accessibilityRole="button">
              <Text style={[type.body, styles.centred, { color: colors.accent }]}>{t('paywall.restore')}</Text>
            </Pressable>
          )}

          <View style={styles.legalRow}>
            <Pressable onPress={() => router.push({ pathname: '/legal', params: { doc: 'terms' } })}>
              <Text style={[type.sub, { color: colors.accent }]}>{t('settings.terms')}</Text>
            </Pressable>
            <Text style={[type.sub, { color: colors.muted }]}>·</Text>
            <Pressable
              onPress={() => router.push({ pathname: '/legal', params: { doc: 'privacy' } })}
            >
              <Text style={[type.sub, { color: colors.accent }]}>{t('settings.privacy')}</Text>
            </Pressable>
          </View>
        </ScrollView>

        {/* Always in reach, with the price on the tag and what happens next year
            under the button, not a page below it. */}
        {phase === 'loading' && (
          <View style={[styles.footer, { borderColor: colors.line }]}>
            <ActivityIndicator color={colors.accent} style={styles.spin} />
          </View>
        )}
        {offers && (phase === 'ready' || busy) && (
          <View style={[styles.footer, { borderColor: colors.line }]}>
            <View style={styles.tags} accessibilityRole="radiogroup">
              {offers.annual && (
                <PlanTag
                  label={t('paywall.annual')}
                  price={offers.annual.priceString}
                  sub={
                    offers.annual.pricePerMonthString
                      ? t('paywall.perMonth', { price: offers.annual.pricePerMonthString })
                      : null
                  }
                  badge={
                    offers.annualSavingPercent != null
                      ? t('paywall.save', { percent: offers.annualSavingPercent })
                      : null
                  }
                  selected={selected === 'annual'}
                  onPress={() => setSelected('annual')}
                  disabled={busy}
                />
              )}
              {offers.monthly && (
                <PlanTag
                  label={t('paywall.monthly')}
                  price={offers.monthly.priceString}
                  sub={null}
                  badge={null}
                  selected={selected === 'monthly'}
                  onPress={() => setSelected('monthly')}
                  disabled={busy}
                />
              )}
            </View>

            <Pressable
              onPress={() => {
                const offer = selected === 'annual' ? offers.annual : offers.monthly;
                if (offer) void buy(offer);
              }}
              disabled={busy}
              accessibilityRole="button"
              style={[styles.cta, { backgroundColor: colors.accent, opacity: busy ? 0.6 : 1 }]}
            >
              {busy ? (
                <ActivityIndicator color={colors.accentInk} />
              ) : (
                <Text style={[type.body, { color: colors.accentInk }]}>{t('paywall.subscribe')}</Text>
              )}
            </Pressable>
            <Text style={[type.sub, styles.centred, { color: colors.muted }]}>{t('paywall.renewNote')}</Text>
          </View>
        )}
      </Safe>

      {/* Inside the screen, because this route is a modal presentation and the
          app's toast renders behind it. See components/screen-notice. */}
      <ScreenNoticeView notice={notice} />
    </View>
  );
}

/** What it costs, on the same yellow tag every price in the app hangs from. */
function PlanTag({
  label,
  price,
  sub,
  badge,
  selected,
  onPress,
  disabled,
}: {
  label: string;
  price: string;
  sub: string | null;
  badge: string | null;
  selected: boolean;
  onPress: () => void;
  disabled: boolean;
}) {
  const { colors, scheme } = useTheme();
  const ink = selected ? colors.yolkInk : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={[label, price, sub, badge].filter(Boolean).join(', ')}
      style={[
        styles.tag,
        { backgroundColor: selected ? colors.yolk : colors.surface, borderColor: selected ? colors.yolk : colors.line },
      ]}
    >
      <View style={styles.tagHead}>
        <View style={[styles.hole, { backgroundColor: ink }]} />
        <Text style={[type.sub, styles.grow, { color: ink }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Text style={[type.h2, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {price}
      </Text>
      {sub && <Text style={[type.sub, { color: ink }]}>{sub}</Text>}
      {badge && (
        <View style={[styles.badge, { backgroundColor: BASKETS[scheme][2].front }]}>
          <Text style={[type.label, styles.onBasket]}>{badge}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1, backgroundColor: 'transparent' },
  grow: { flex: 1, minWidth: 0 },
  centred: { textAlign: 'center' },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, alignItems: 'flex-end' },
  // Headroom for the back row, which stands above the basket's own box.
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  basket: { alignSelf: 'center' },
  front: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.lg, gap: 2 },
  onBasket: { color: '#FFFFFF', textAlign: 'center' },
  trial: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
  },
  spin: { marginVertical: spacing.lg },
  note: { gap: spacing.xs, padding: spacing.lg, borderRadius: radii.md },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tags: { flexDirection: 'row', gap: spacing.md, paddingTop: spacing.sm },
  tag: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: 9,
    borderTopLeftRadius: 20,
    borderBottomLeftRadius: 20,
  },
  tagHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  hole: { width: 8, height: 8, borderRadius: 4, opacity: 0.55 },
  badge: { position: 'absolute', right: 8, top: -11, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radii.pill },
  cta: {
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    alignItems: 'center',
  },
  legalRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
