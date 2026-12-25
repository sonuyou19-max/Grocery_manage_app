import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useGoBack } from '@/lib/navigate';
import { useEffect, useState } from "react";
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Pressable } from "@/components/pressable";
import { Safe } from "@/components/safe";

import { Sheet } from "@/components/sheet";
import { CardsSignInGate } from "@/components/cards-sign-in-gate";
import { EmptyState } from "@/components/empty-state";
import { FormatToggle } from "@/components/format-toggle";
import { Fab } from "@/components/fab";
import { GlassView } from "@/components/glass";
import { MeshBackground } from "@/components/mesh-background";
import { formatCardValue, formatOf } from "@/lib/barcode";
import { haptics } from "@/lib/haptics";
import { DURATION, SPRING } from "@/lib/motion";
import { useLoyaltyCards, type LoyaltyCard } from "@/lib/loyalty-cards";
import { shopColors, supermarketLabel } from "@/lib/supermarkets";
import { CARD_ASPECT, CardStock, SampleCards, TillCard, TillNote } from "@/components/store-card";
import { useAuth } from "@/store/auth";
import { useT } from "@/store/locale";
import { DISPLAY_FONT, palette, radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

/**
 * The card wallet — every loyalty card, stacked.
 *
 * Cards overlap so only each one's top strip shows, and the stack **rolls** as
 * you scroll: a card that reaches the top edge pins there and compresses into a
 * tight pile instead of scrolling away, so the chain you're looking for is
 * always reachable and you never lose your place in a long wallet. Scrolling
 * back down releases them again.
 *
 * Tapping a card opens it full-size, because the only moment that matters for
 * this feature is holding a phone up to a scanner at the till.
 *
 * These cards are device-local and private to the signed-in user — see
 * lib/loyalty-cards.ts for why, and how that's enforced.
 */

/**
 * Vertical gap between resting cards.
 *
 * Sized to the header strip and nothing more: brand tile, store name, the line
 * under it. Any taller and a five-card wallet needs scrolling to see cards that
 * would otherwise all fit on screen; any shorter and the name starts colliding
 * with the card above it in the languages with the longest chain names.
 */
const STEP = 66;
/** Gap between cards once pinned at the top — a tight, overlapping pile. */
const PIN_STEP = 10;
/** How long after saving a card still counts as the one just saved. */
const JUST_SAVED_MS = 4000;

export default function CardsScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const t = useT();
  const { user, initializing } = useAuth();
  // undefined while the session is still being restored, so someone who *is*
  // signed in never gets flashed the sign-in prompt on the way in.
  const { cards, loading, needsSignIn, removeCard, setCardFormat } =
    useLoyaltyCards(initializing ? undefined : (user?.id ?? null));
  const { width, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [openId, setOpenId] = useState<string | null>(null);

  const cardWidth = width - spacing.lg * 2;
  const cardHeight = Math.round(cardWidth / CARD_ASPECT);

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  // Room for every card at its resting position, plus the last card's body.
  const stackHeight =
    cards.length > 0 ? (cards.length - 1) * STEP + cardHeight : 0;

  const open = cards.find((c) => c.id === openId) ?? null;

  const confirmRemove = (card: LoyaltyCard) => {
    Alert.alert(
      t("cards.removeTitle"),
      t("cards.removeBody", {
        store: supermarketLabel(card.store) ?? card.store,
      }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("cards.remove"),
          style: "destructive",
          onPress: () => {
            setOpenId(null);
            removeCard(card.id);
          },
        },
      ],
    );
  };

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.safe} edges={["top"]}>
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel={t("common.back")}>
            <Ionicons name="chevron-back" size={26} color={colors.ink} />
          </Pressable>
          <View style={styles.grow}>
            <Text style={[type.h2, { color: colors.ink }]}>
              {t("cards.title")}
            </Text>
            <Text style={[type.sub, { color: colors.muted }]} numberOfLines={2}>
              {cards.length > 0
                ? t("cards.countAndPrivacy", { count: cards.length })
                : t("cards.subtitle")}
            </Text>
          </View>
        </View>

        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          {...scrollIndicator}
          contentContainerStyle={[
            styles.scrollContent,
            // The stack is absolutely positioned, so the scroll view needs an
            // explicit height to have anything to scroll.
            cards.length > 0 && { height: stackHeight + spacing.xxl * 3 },
          ]}
        >
          {(needsSignIn || (cards.length === 0 && !loading)) && (
            <View style={styles.none}>
              <SampleCards width={cardWidth} />
              {needsSignIn ? (
                <CardsSignInGate />
              ) : (
                <EmptyState title={t("cards.emptyTitle")} body={t("cards.emptyBody")} />
              )}
            </View>
          )}

          <View>
          {cards.map((card, index) => (
            <StackedCard
              key={card.id}
              card={card}
              index={index}
              scrollY={scrollY}
              width={cardWidth}
              height={cardHeight}
              onPress={() => {
                haptics.tick();
                setOpenId(card.id);
              }}
            />
          ))}
          </View>
        </Animated.ScrollView>
      </Safe>

      {/* Hidden until there's an account to attach a card to — the gate above
          is the way forward, not a Fab that would only bounce off it. Pushed
          route, so there's no tab bar to clear. */}
      {!needsSignIn && (
        <Fab
          label={t("cards.addCard")}
          onPress={() => router.push("/cards/add")}
          aboveTabBar={false}
        />
      )}

      {/* Full-size card, for holding up to a scanner. */}
      {/* Taps on the card itself do not dismiss — a hand resting on the phone
          at the till must not close it. Sheet's own inner wrapper handles that. */}
      <Sheet
        visible={open !== null}
        onClose={() => setOpenId(null)}
        align="center"
        scrim
      >
        {/* over="content": this is the card held up to a scanner at the till.
            A translucent surface puts the wallet list behind it straight through
            the barcode, which is not a styling problem — it is a barcode that
            may not read. */}
        {open && (
          /* Scrolls where it has to: a large code and large text on a small
             phone are taller than the phone. */
          <ScrollView
            style={{ width: cardWidth, maxHeight: windowHeight - insets.top - insets.bottom - spacing.lg }}
            contentContainerStyle={styles.open}
            showsVerticalScrollIndicator={false}
            alwaysBounceVertical={false}
          >
            <TillCard store={open.store} symbology={open.symbology} value={open.value} width={cardWidth}>
              <TillNote text={t("cards.showAtTill")} />
              {/* A QR built from a number somebody typed rather than scanned.
                  It is well-formed and it may still hold the wrong payload —
                  see LoyaltyCard.scanned. Said here as well as at setup because
                  this is the screen held up to the scanner, and the moment it is
                  refused is the moment the reason matters. */}
              {open.symbology === "qr" && open.scanned !== true && (
                <TillNote text={t("cards.typedQrBadge")} color={palette.light.warn} />
              )}
            </TillCard>

            <GlassView over="content" radius={radii.lg} style={styles.openMore}>
              {/* Fixable at the till, which is the point. Whether a chain reads
                  1D or 2D isn't in the number, so the first sign of a wrong
                  guess is usually a scanner refusing the card — and standing at
                  a checkout is the worst possible moment to have to re-add it. */}
              <FormatToggle
                label={t("cards.wontScanLabel")}
                value={formatOf(open.symbology)}
                onChange={(format) => {
                  haptics.tick();
                  setCardFormat(open.id, format);
                }}
              />

              <View style={styles.openActions}>
                {/* Not in red: it asks before it does anything. */}
                <Pressable
                  onPress={() => confirmRemove(open)}
                  hitSlop={8}
                  accessibilityRole="button"
                  style={styles.openAction}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.muted} />
                  <Text style={[type.sub, { color: colors.muted }]}>{t("cards.remove")}</Text>
                </Pressable>
                <Pressable
                  onPress={() => setOpenId(null)}
                  hitSlop={8}
                  accessibilityRole="button"
                  style={styles.openAction}
                >
                  <Text style={[type.body, { color: colors.accent }]}>{t("common.done")}</Text>
                </Pressable>
              </View>
            </GlassView>
          </ScrollView>
        )}
      </Sheet>
    </View>
  );
}

/**
 * One card in the rolling stack.
 *
 * Resting position is `index * STEP`. As the list scrolls up, the card travels
 * with it until it would pass its pinned slot near the top, at which point it
 * stops — so cards accumulate into a compressed pile rather than disappearing.
 */
function StackedCard({
  card,
  index,
  scrollY,
  width,
  height,
  onPress,
}: {
  card: LoyaltyCard;
  index: number;
  scrollY: ReturnType<typeof useSharedValue<number>>;
  width: number;
  height: number;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const label = supermarketLabel(card.store) ?? card.store;
  const { fg: ink } = shopColors(card.store);

  /* A card saved a moment ago falls into the wallet, once the page it was made on
     has moved out of the way. Every other one is simply there. */
  const still = useReducedMotion();
  const [fresh] = useState(() => Date.now() - card.createdAt < JUST_SAVED_MS);
  const above = useSharedValue(fresh && !still ? 1 : 0);
  useEffect(() => {
    if (above.value !== 0) above.value = withDelay(DURATION.travel, withSpring(0, SPRING.drop));
  }, [above]);

  const animated = useAnimatedStyle(() => {
    const rest = index * STEP;
    const pinned = index * PIN_STEP;
    const travelled = rest - scrollY.value;
    // The roll: clamp at the pinned slot instead of letting the card leave.
    const y = Math.max(travelled, pinned);
    // Shrink very slightly on the way into the pile, which reads as depth and
    // keeps the pinned cards from looking like a flat ladder.
    const scale = interpolate(
      travelled,
      [pinned, pinned + STEP],
      [0.96, 1],
      Extrapolation.CLAMP,
    );
    return {
      transform: [
        { translateY: y - above.value * (rest + height * 1.3) },
        { scale },
        { rotate: `${above.value * -7}deg` },
      ],
    };
  });

  return (
    <Animated.View
      style={[styles.stacked, { width, height, zIndex: index }, animated]}
    >
      <Pressable onPress={onPress} style={styles.fill}>
        <CardStock store={card.store} size={height * 0.95} style={styles.face}>
          {/* Everything above the fold — this strip is all you see of a card
              that isn't the bottom one, so it carries the whole identity. */}
          <View style={styles.faceHead}>
            <View style={styles.grow}>
              <Text style={[styles.faceName, { color: ink }]} numberOfLines={1}>
                {label}
              </Text>
              <Text
                style={[type.sub, { color: ink, opacity: 0.75 }]}
                numberOfLines={1}
              >
                {t(
                  formatOf(card.symbology) === "qr"
                    ? "cards.faceQr"
                    : "cards.faceBarcode",
                )}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={ink}
              style={styles.faceChevron}
            />
          </View>

          {/* Below the fold, so only the fully-revealed card shows its number. */}
          <Text style={[styles.faceValue, { color: ink }]} numberOfLines={1}>
            {formatCardValue(card.symbology, card.value)}
          </Text>

          {/* Ticket notch. Two half-circles bitten out of the side edges in the
              page colour — the detail that makes a rectangle read as a card
              rather than a coloured box. Sits at the fold line so it lands on
              the visible strip of every card in the stack, not just the last. */}
          <View
            style={[
              styles.notch,
              styles.notchLeft,
              { backgroundColor: colors.bg },
            ]}
          />
          <View
            style={[
              styles.notch,
              styles.notchRight,
              { backgroundColor: colors.bg },
            ]}
          />
        </CardStock>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1, backgroundColor: "transparent" },
  grow: { flex: 1, minWidth: 0 },
  fill: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  scrollContent: { paddingHorizontal: spacing.lg, flexGrow: 1 },
  // Positioned inside a plain wrapper that has no padding of its own, so left: 0
  // is the page inset everywhere. Straight inside the scroll view it was the
  // inset on a phone and the screen edge in a browser, because the two count an
  // absolute child from different sides of the padding.
  stacked: { position: "absolute", left: 0, top: 0 },
  face: {
    flex: 1,
    borderRadius: radii.lg,
    padding: spacing.lg,
    justifyContent: "space-between",
    // A real shadow is what separates one card from the next in the pile.
    shadowColor: "#000000",
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -2 },
    elevation: 6,
  },
  faceHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  faceName: { fontFamily: DISPLAY_FONT, fontWeight: "normal", fontSize: 21, lineHeight: 25 },
  // Nudged down so it optically centres against the two-line block beside it.
  faceChevron: { opacity: 0.6 },
  // Monospaced-ish spacing so a long card number reads in groups rather than as
  // one run of digits.
  faceValue: {
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: 1.4,
    opacity: 0.9,
  },
  // Half of each circle hangs outside the card and is clipped away by the
  // face's overflow:hidden, leaving a clean bite in the edge.
  notch: {
    position: "absolute",
    width: 18,
    height: 18,
    borderRadius: 9,
    top: STEP - 9,
  },
  notchLeft: { left: -9 },
  notchRight: { right: -9 },

  none: { gap: spacing.lg, paddingTop: spacing.sm },
  open: { gap: spacing.md },
  openMore: { padding: spacing.lg, gap: spacing.sm },
  openActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    alignSelf: "stretch",
    paddingTop: spacing.xs,
  },
  openAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
});
