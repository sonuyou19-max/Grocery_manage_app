import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { Basket } from "@/components/basket";
import { InviteButton } from "@/components/invite-button";
import { EditList } from "@/components/edit-list";
import { EmptyState } from "@/components/empty-state";
import { ItemEmoji } from "@/components/item-emoji";
import { ListBasket } from "@/components/list-basket";
import { ListPickerSheet } from "@/components/list-picker-sheet";
import { Screen } from "@/components/screen";
import { useToast } from "@/components/toast";
import { TextPromptModal } from "@/components/text-prompt-modal";
import { HouseholdSwitcher } from "@/components/household-switcher";
import { MemberAvatars, type AvatarMember } from "@/components/member-avatars";
import { usePlusGate } from "@/lib/plus-gate";
import { PlusBadge } from "@/components/plus-badge";
import { HouseholdNudge } from "@/components/household-nudge";
import { JoinRequests } from "@/components/join-requests";
import { PendingJoins } from "@/components/pending-joins";
import { TrialNudge } from "@/components/trial-nudge";
import { WeeklyListSheet } from "@/components/weekly-list-sheet";
import { dedupeByName } from "@/lib/item-dup";
import { recallItemList } from "@/lib/item-home-list";
import { BASKETS } from "@/lib/list-tint";
import { onboardingSeen } from "@/lib/onboarding";
import { normalizeKey } from "@/lib/pantry-intel";
import {
  buildWeeklySuggestions,
  type WeeklySuggestion,
} from "@/lib/weekly-list";
import { useAuth } from "@/store/auth";
import { useGroceries, type List } from "@/store/groceries";
import { useHousehold } from "@/store/household";
import { useT } from "@/store/locale";
import {
  usePantryIntel,
  usePantryStatus,
  useVibeDeck,
} from "@/store/pantry-intel";
import { radii, spacing, type, useTheme } from "@/theme";

/** Time-of-day greeting key based on the device's local clock. */
function greetingKey(date = new Date()): "morning" | "afternoon" | "evening" {
  const h = date.getHours();
  if (h < 12) return "morning";
  if (h < 18) return "afternoon";
  return "evening";
}

/** Deterministic 1..3 that advances once per day, for the rotating "all set" copy. */
const vibeEmptyVariant = () => (Math.floor(Date.now() / 86_400_000) % 3) + 1;

/**
 * Set once the tour route has been pushed this launch. Deliberately outside the
 * component so a remount cannot clear it — see the comment at its only use.
 */
let tourRouted = false;

export default function ListsScreen() {
  const { colors, scheme } = useTheme();
  const t = useT();
  const { lists, addOrReviveItem, deleteList, renameList, reorderLists } =
    useGroceries();
  const { household, members, myName } = useHousehold();
  const { showToast } = useToast();
  const { user } = useAuth();
  // Shared with Insights and the Pantry — see lib/plus-gate.ts.
  const { locked } = usePlusGate();
  const { stats } = usePantryIntel();
  const { count: vibeCount } = useVibeDeck();
  const vibeVariant = vibeEmptyVariant();
  /*
   * An empty deck has three different meanings and they must not share a
   * sentence. The card used to say "nothing running low yet" for all of them,
   * which was flatly false in the middle case: 15 items running low, every one
   * already on a list, and the Pantry tab one tap away saying exactly that.
   *
   *   learning   nothing tracked at all - no history to predict from yet
   *   listed     things ARE low, but all of them are already on a list
   *   idle       genuinely nothing low
   *
   * The counts come from usePantryStatus, which is the Pantry's own rule, so
   * the number quoted here is the number that screen shows.
   */
  const { tracked, low: lowCount } = usePantryStatus();
  const emptyState = tracked === 0 ? 'learning' : lowCount > 0 ? 'listed' : 'idle';
  const [editing, setEditing] = useState(false);
  /** The list whose name is being edited, or null. Holds the list rather than
   *  the id so the prompt can pre-fill without a second lookup. */
  const [renaming, setRenaming] = useState<List | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  // Items the builder handed off, awaiting a destination-list choice.
  const [pendingItems, setPendingItems] = useState<WeeklySuggestion[]>([]);

  // Predicted-low items not already waiting on a list — the weekly-list
  // suggestions. Only UNCHECKED items count as queued: a ticked item is one you
  // already bought (check-off is also how it enters the pantry), so treating it
  // as queued would quietly drop it from every weekly list from then on.
  const excludeKeys = useMemo(
    () =>
      new Set(
        lists
          .flatMap((l) => l.items)
          .filter((it) => !it.checked)
          .map((it) => normalizeKey(it.name)),
      ),
    [lists],
  );
  const suggestions = useMemo(
    () => buildWeeklySuggestions(stats, excludeKeys, Date.now()),
    [stats, excludeKeys],
  );

  // On first launch, show the feature tour (once per install). The flag is
  // hydrated at app start, so this fires on the first render that knows the
  // answer rather than after a storage round-trip — which is what made the tour
  // arrive a beat after the dashboard had already painted.
  //
  // The "have we already routed" latch is MODULE-level, not a ref, because the
  // tour is presented as a fullScreenModal and Android detaches the screen
  // underneath it. Dismissing the tour remounts this component, which reset a
  // component-scoped ref and fired the push a second time — the tour appeared,
  // you skipped it, and it appeared again. A latch outside the component
  // survives that remount, so the route can only ever be pushed once per launch.
  const seen = onboardingSeen();
  useEffect(() => {
    if (tourRouted || seen === null) return;
    tourRouted = true;
    if (!seen) router.push("/onboarding");
  }, [seen]);

  // Who can see these lists. Said once, beside the household's name, because it
  // is a fact about the household: every card used to repeat the same faces,
  // which told you nothing about any of them. If lists ever carry their own
  // membership (docs/PER_LIST_ACCESS_DESIGN.md) they earn a place on the card.
  const listMembers = useMemo<AvatarMember[]>(
    () => members.map((m) => ({ id: m.user_id, displayName: m.display_name })),
    [members],
  );

  // Your name, not your name *in this household* — the two are the same value,
  // so the greeting stays put when you switch.
  // The greeting is two lines on purpose: the time of day above, the person
  // below. As one string it wrapped wherever the width ran out — "Good /
  // afternoon, / Sonu" — and no amount of width fixes that, because a longer
  // name or a longer language reintroduces it. Two nodes put the break where a
  // reader expects it, at every width.
  const firstName = myName ? myName.split(/\s+/)[0] : null;
  const base = t(`greeting.${greetingKey()}`);

  /*
   * Builder handed off the ticked items. Most of them do not need a question.
   *
   * item-home-list already remembers where each item was last added, and the
   * pantry swipe and Vibe Check both use it — the weekly builder was the only
   * add-path that ignored it and asked from scratch every time, which is what
   * made a routine weekly shop end in a modal about lists.
   *
   * So each item goes to its own remembered list, and only items never seen
   * before reach the picker. On an established account that is usually nothing
   * at all, and the picker never opens.
   *
   * No setBuilderOpen(false) here: the sheet closes itself and only calls this
   * once its native window is really gone, which is what stops the picker
   * mounting behind it. See BuildFooter in weekly-list-sheet.tsx.
   */
  const onBuild = (selected: WeeklySuggestion[]) => {
    // Deduped for the same reason as the other batch adds: the loop runs inside
    // one render, so it cannot see its own inserts.
    const items = dedupeByName(selected, (it) => it.display);
    const homed = new Map<string, WeeklySuggestion[]>();
    const unknown: WeeklySuggestion[] = [];

    for (const s of items) {
      const homeId = recallItemList(s.display);
      // Verify against the live lists: a remembered id can outlive its list.
      const home = homeId ? lists.find((l) => l.id === homeId) : undefined;
      if (!home) {
        unknown.push(s);
        continue;
      }
      const bucket = homed.get(home.id);
      if (bucket) bucket.push(s);
      else homed.set(home.id, [s]);
    }

    let placed = 0;
    for (const [listId, group] of homed) {
      for (const s of group) {
        addOrReviveItem(listId, {
          name: s.display,
          category: s.category,
          quantity: s.quantity,
          unit: s.unit,
        });
      }
      placed += group.length;
    }

    if (placed > 0) {
      const only = homed.size === 1 ? lists.find((l) => l.id === [...homed.keys()][0]) : null;
      showToast(
        only
          ? t("toast.addedCountTo", { count: placed, list: only.name })
          : t("toast.sortedIntoLists", { count: placed }),
      );
    }

    // Only the ones Korb has never placed before get a question.
    setPendingItems(unknown);
  };

  const addWeeklyToList = (listId: string) => {
    const items = pendingItems;
    setPendingItems([]);
    if (items.length === 0) return;
    /*
     * addOrReviveItem, not a raw insert — the list picked here is an EXISTING
     * list, so a suggestion the user already has on it is a second open row
     * with the same key, which migration 0018's unique index refuses. The
     * insert is optimistic, so that arrived as the item appearing and then
     * vanishing about a second later. This inserts, revives a ticked row, or
     * does nothing, and fills the usual store from per-item memory (#3) itself.
     *
     * Deduped for the same reason as the other batch adds: the loop runs inside
     * one render, so it cannot see its own inserts.
     */
    for (const s of dedupeByName(items, (it) => it.display)) {
      addOrReviveItem(listId, {
        name: s.display,
        category: s.category,
        quantity: s.quantity,
        unit: s.unit,
      });
    }
    router.push({ pathname: "/list/[id]", params: { id: listId } });
  };

  const empty = lists.length === 0;

  // Deleting the last list while in edit mode left `editing` stuck true —
  // the "Done" button only renders in the non-empty branch below, and the Fab
  // is hidden while editing, so there was no way back to the Fab at all.
  // Exiting edit mode as soon as the list becomes empty closes that dead end.
  useEffect(() => {
    if (empty && editing) setEditing(false);
  }, [empty, editing]);

  /*
   * What the pantry has to say, in at most two lines.
   *
   * This was two outlined cards ABOVE the lists, each as loud as a list and
   * between them pushing the first one halfway down the screen. It is one quiet
   * panel under the first basket now: the thing you came for, then the thing
   * Korb noticed.
   *
   * ---------------------------------------------------------------------------
   * Who sees it
   * ---------------------------------------------------------------------------
   *
   * Signed out there is no pantry to report on, and a cheerful "nothing running
   * low" about one that does not exist would be a lie.
   *
   * Plus gates BOTH rows by HIDING, not prompting — a deliberate reversal of
   * the read the vibe card used to get. The reasoning was that the subtitle
   * already says how many items are low, so removing it would read as a lost
   * feature. In practice that legible subtitle IS pantry prediction, the very
   * thing behind the paywall, delivered free. A locked shell reads worse than
   * absence for something this specific. See lib/plus-gate.ts for where the
   * "hide vs prompt" call is made for every other Plus surface.
   */
  const showVibe = Boolean(user) && !locked;
  const showBuild = !locked && suggestions.length > 0;
  const pantryRows =
    !editing && (showVibe || showBuild) ? (
      <View style={[styles.panel, { backgroundColor: colors.surface }]}>
        {showVibe &&
          (vibeCount > 0 ? (
            <Pressable
              onPress={() => router.push("/vibe-check")}
              accessibilityRole="button"
              style={styles.panelRow}
            >
              <Ionicons name="cafe" size={22} color={colors.accent} />
              <View style={styles.grow}>
                <Text style={[type.body, { color: colors.ink }]}>
                  {t("lists.vibeTitle")}
                </Text>
                <Text style={[type.sub, { color: colors.muted }]}>
                  {t("lists.vibeReview", { count: vibeCount })}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </Pressable>
          ) : (
            <View style={styles.panelRow}>
              <Ionicons name="checkmark-circle" size={22} color={colors.accent} />
              <View style={styles.grow}>
                <Text style={[type.body, { color: colors.ink }]}>
                  {emptyState === "idle"
                    ? t(`lists.vibeEmpty${vibeVariant}Title`)
                    : t(`lists.vibe${emptyState === "listed" ? "Listed" : "Learning"}Title`)}
                </Text>
                {/* The paragraph under it only while Korb is still learning,
                    which is the one state somebody new needs explained. "All
                    good" does not need a second sentence every single day. */}
                {emptyState === "learning" && (
                  <Text style={[type.sub, { color: colors.muted }]}>
                    {t("lists.vibeLearningBody")}
                  </Text>
                )}
              </View>
            </View>
          ))}

        {showVibe && showBuild && (
          <View style={[styles.rule, { backgroundColor: colors.line }]} />
        )}

        {/* Built from the identical pantry prediction the row above reports on,
            so the two agree in whether they show at all. The pictures are the
            items it would add: a number in a badge says how many, and these say
            whether it is worth opening. */}
        {showBuild && (
          <Pressable
            onPress={() => setBuilderOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`${t("lists.buildWeekly")}, ${suggestions.length}`}
            style={styles.panelRow}
          >
            <Ionicons name="sparkles" size={22} color={colors.accent} />
            <Text style={[type.body, styles.grow, { color: colors.ink }]}>
              {t("lists.buildWeekly")}
            </Text>
            <View style={styles.peek}>
              {suggestions.slice(0, 3).map((s) => (
                <ItemEmoji key={s.key} name={s.display} category={s.category} size={18} />
              ))}
            </View>
            {suggestions.length > 3 && (
              <Text style={[type.sub, { color: colors.muted }]}>
                +{suggestions.length - 3}
              </Text>
            )}
            <Ionicons name="chevron-forward" size={20} color={colors.muted} />
          </Pressable>
        )}
      </View>
    ) : null;

  // Two baskets to a shelf — unless the text is set large, when half a phone is
  // not enough for a list's name and each gets the full width.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const content = windowWidth - spacing.lg * 2;
  const tile = fontScale > 1.25 ? content : (content - spacing.md) / 2;

  return (
    <>
      <Screen
        eyebrow={firstName ? base : undefined}
        title={firstName ?? base}
        subtitle={
          <View style={styles.statusRow}>
            <HouseholdSwitcher fallback={t("greeting.subtitle")} />
            <MemberAvatars members={listMembers} size={24} />
            <PlusBadge />
          </View>
        }
        headerAction={
          <View style={styles.headerActions}>
            {/* Invite sits to the LEFT so the wallet keeps the corner it has
                always had — moving a control people already reach for costs
                more than it gains. */}
            <InviteButton />
            <WalletButton />
          </View>
        }
      >
        {/* Above the trial nudge deliberately: "your shopping is not being
            backed up" outranks "your free month is ending", and both render
            nothing at all in the ordinary case. See the components. */}
        <HouseholdNudge />
        {/* Somebody is waiting on an answer, or you are waiting on one. Both go
            at the top of the first screen for the same reason the nudge does:
            they are about a person, and a queue nobody visits is worse than no
            approval step at all. */}
        <JoinRequests />
        <PendingJoins />

        {/* Renders nothing at all unless a free month is genuinely days from
            ending on an account that could act on it. See the component. */}
        <TrialNudge />

        {empty ? (
          <>
            {/* An empty basket, rather than an icon of one. It is the same
                object the first list will turn into, so the screen before
                there is anything on it already shows what goes here. */}
            <View style={styles.emptyBasket}>
              <Basket
                items={[]}
                tint={BASKETS[scheme][0]}
                width={Math.min(content, 220)}
                size={34}
              >
                <View style={styles.emptyFront} />
              </Basket>
            </View>
            <EmptyState title={t("lists.emptyTitle")} body={t("lists.emptyBody")} />
          </>
        ) : (
          <>
            <View style={styles.listsHead}>
              <Text
                style={[type.h2, styles.grow, { color: colors.ink }]}
                accessibilityRole="header"
              >
                {t("lists.yourLists")}
              </Text>
              {/* A button that says so. Reordering, renaming and deleting used
                  to be behind a long press with a grey "hold to edit" beside
                  the heading — a gesture nobody finds and, for anyone using a
                  switch or a screen reader, one nobody can make. Holding a
                  basket still works. */}
              <Pressable
                onPress={() => setEditing((v) => !v)}
                hitSlop={8}
                accessibilityRole="button"
                style={styles.editBtn}
              >
                <Text style={[type.body, { color: colors.accent }]}>
                  {editing ? t("common.done") : t("lists.edit")}
                </Text>
              </Pressable>
            </View>

            {editing ? (
              <EditList
                lists={lists}
                onDelete={deleteList}
                onReorder={reorderLists}
                onRename={setRenaming}
              />
            ) : (
              <>
                <ListBasket
                  list={lists[0]}
                  width={content}
                  hero
                  order={0}
                  onLongPress={() => setEditing(true)}
                />
                {pantryRows}
                <View style={styles.shelf}>
                  {lists.slice(1).map((l, i) => (
                    <ListBasket
                      key={l.id}
                      list={l}
                      width={tile}
                      order={i + 2}
                      onLongPress={() => setEditing(true)}
                    />
                  ))}
                </View>
              </>
            )}
          </>
        )}
        {empty && pantryRows}
      </Screen>

      {/* The green "+ New list" Fab used to live here. Creating a list now
          starts from the centre button in the tab bar, which is one place for
          one job on every screen rather than a different affordance per tab —
          and it takes the bottom-right corner back for the content. */}
      <WeeklyListSheet
        visible={builderOpen}
        suggestions={suggestions}
        onClose={() => setBuilderOpen(false)}
        onBuild={onBuild}
      />
      {/* Rename, opened by tapping a list's name in edit mode. Kept out here
          with the other sheets rather than inside EditList so the row stays a
          row: a Modal mounted inside an absolutely-positioned, animating,
          drag-reordering item is a fight nobody needs to have. */}
      <TextPromptModal
        visible={renaming !== null}
        title={t("lists.renameTitle")}
        placeholder={t("lists.renamePlaceholder")}
        confirmLabel={t("common.save")}
        initialValue={renaming?.name ?? ""}
        onCancel={() => setRenaming(null)}
        onSubmit={(name) => {
          if (renaming) renameList(renaming.id, name);
          setRenaming(null);
        }}
      />
      <ListPickerSheet
        visible={pendingItems.length > 0}
        title={t("lists.addTheseTo")}
        onCancel={() => setPendingItems([])}
        onPick={addWeeklyToList}
      />
    </>
  );
}

/**
 * Opens the loyalty-card wallet. Lives in the dashboard header because a
 * store card is needed on the way *into* the shop, before any list is open.
 */
function WalletButton() {
  const { colors } = useTheme();
  const t = useT();
  return (
    <Pressable
      onPress={() => router.push("/cards")}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={t("cards.title")}
      style={[
        styles.wallet,
        { backgroundColor: colors.accentSoft, borderColor: colors.line },
      ]}
    >
      <Ionicons name="card-outline" size={22} color={colors.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headerActions: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  wallet: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    // Nudge down so it optically centres against the tall display title.
    marginTop: spacing.xs,
  },
  listsHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  editBtn: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.xs },
  shelf: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  // Household name and Plus badge share the line under the name. Wrapping is
  // allowed because a long household name plus a long translated badge can
  // exceed the width, and dropping to a second line beats squashing either.
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  panel: { borderRadius: radii.lg, paddingHorizontal: spacing.lg },
  panelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 60,
    paddingVertical: spacing.sm,
  },
  rule: { height: StyleSheet.hairlineWidth, marginLeft: 22 + spacing.md },
  peek: { flexDirection: "row" },
  emptyBasket: { alignItems: "center", marginTop: spacing.xl },
  emptyFront: { height: 56 },
});
