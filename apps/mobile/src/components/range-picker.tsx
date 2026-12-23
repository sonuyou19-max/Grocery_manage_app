import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { GlassView } from "@/components/glass";
import { Pressable } from "@/components/pressable";
import { Sheet, useSheetDismiss } from "@/components/sheet";
import { haptics } from "@/lib/haptics";
import { usePlusGate } from "@/lib/plus-gate";
import { useEntitlement } from "@/store/entitlement";
import { useT } from "@/store/locale";
import { radii, spacing, type, useTheme } from "@/theme";

/**
 * The window a card is reporting on, and the control that changes it.
 *
 * ---------------------------------------------------------------------------
 * Per card, not per screen
 * ---------------------------------------------------------------------------
 *
 * One filter at the top of the tab would be simpler to build and worse to use.
 * The questions these cards answer have different natural spans: "what did I
 * spend" is a month, "where do I shop" is a quarter before it says anything,
 * and "what are my staples" wants everything Korb has. A single control forces
 * one answer on all three, and the reader cannot tell which card it was wrong
 * for.
 *
 * The cost is that three cards can disagree about the period, which is why each
 * one prints its own range in its own header rather than relying on a control
 * somewhere above.
 */
export const RANGES = ["week", "month", "quarter", "year", "all"] as const;
export type Range = (typeof RANGES)[number];

/** Days in each window. `all` has no cutoff — see `rangeCutoff`. */
const RANGE_DAYS: Record<Exclude<Range, "all">, number> = {
  week: 7,
  month: 30,
  quarter: 91,
  year: 365,
};

/**
 * The oldest timestamp a range includes, or null for "everything".
 *
 * Rolling windows rather than calendar ones: "last 30 days" means exactly that,
 * not the 1st onwards. Calendar months would make the card useful on the 28th
 * and nearly empty on the 2nd, and a spending figure that collapses every time
 * the month turns over invites exactly one conclusion — that the app lost the
 * data.
 *
 * The labels used to say "This month", which described the behaviour nobody
 * built. They now say "Last 30 days", because a control that names a calendar
 * month and returns a rolling one is lying about a number the reader is
 * actively trying to reason about.
 */
export function rangeCutoff(range: Range, now: number): number | null {
  if (range === "all") return null;
  return now - RANGE_DAYS[range] * 86_400_000;
}

/**
 * Does this range reach further back than a free account is allowed to see?
 *
 * Derived from the server's own window rather than from a list of "these three
 * are paid". `historyCutoff` is the oldest purchase this account may see, set by
 * `my_entitlement()` in Postgres — so the split between free and paid ranges
 * moves the moment that SQL function does, and cannot drift from the sentence
 * the Insights tab prints above the chart.
 *
 * Derivation has one floor under it: FREE_FLOOR_DAYS. The free tier is sold as
 * including recent spending, and 30 days is the default view every Insights
 * card opens on — so no server value may put that view behind the paywall.
 *
 * That floor is not hypothetical. The window shipped at 520 weeks (migration
 * 0025, gate wired but not biting), and 0028 turns it on. 0028 was drafted at
 * four weeks and later changed to five precisely because 28 days is two days
 * short of the default card — and a database that ran the four-week draft put a
 * PLUS badge on "Last 30 days" for a free user, which is the tier's own
 * headline feature sitting behind its own paywall.
 *
 * Deriving from the server was still right; the mistake was deriving without a
 * bound. The server decides how much history it will SERVE, and it can be
 * tuned freely. What it may not do is decide that something the app advertises
 * as free is paid. If the product ever stops promising 30 free days, change
 * FREE_FLOOR_DAYS — deliberately, here, where the promise is written down.
 *
 * Null cutoff — signed out, or the first answer has not arrived — gates nothing.
 * A guess in this direction shows a paywall to someone who has not been told
 * they need one.
 */

/**
 * The shortest window that may ever be free, in days. Tied to the default range
 * rather than written as `30`, so the two cannot drift apart.
 */
export const FREE_FLOOR_DAYS = RANGE_DAYS.month;

export function beyondFreeWindow(
  range: Range,
  now: number,
  historyCutoff: number | null,
): boolean {
  if (historyCutoff == null) return false;
  const cutoff = rangeCutoff(range, now);
  // "All time" has no cutoff, so it is always beyond a bounded window.
  if (cutoff == null) return true;
  // Whichever reaches further back: what the server allows, or the floor the
  // app promises. A server window wider than the floor is used as-is, so this
  // changes nothing on a correctly configured database.
  const effective = Math.min(historyCutoff, now - FREE_FLOOR_DAYS * 86_400_000);
  return cutoff < effective;
}

/** Keep only what falls inside the window. */
export function withinRange<T extends { at: number }>(
  items: T[],
  range: Range,
  now: number,
): T[] {
  const cutoff = rangeCutoff(range, now);
  return cutoff == null ? items : items.filter((it) => it.at >= cutoff);
}

/**
 * The inline "This month ⌄" control that sits in a card's header.
 *
 * Renders as text plus a chevron rather than as a button, because it is a label
 * that happens to be tappable — a bordered control here would compete with the
 * card's own title for the eye at the top of every card on the tab.
 */
export function RangePicker({
  value,
  onChange,
}: {
  value: Range;
  onChange: (r: Range) => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  const { locked, requirePlus } = usePlusGate();
  const { historyCutoff } = useEntitlement();

  const now = Date.now();
  const isPaid = (r: Range) =>
    locked && beyondFreeWindow(r, now, historyCutoff);

  return (
    <>
      <Pressable
        onPress={() => {
          haptics.tick();
          setOpen(true);
        }}
        hitSlop={8}
        style={styles.trigger}
        accessibilityRole="button"
        accessibilityLabel={t(`range.${value}`)}
      >
        <Text style={[type.sub, { color: colors.muted }]}>
          {t(`range.${value}`)}
        </Text>
        <Ionicons name="chevron-down" size={13} color={colors.muted} />
      </Pressable>

      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        align="center"
        scrim
        gutter={spacing.xl}
      >
        <RangeMenu
          value={value}
          onChange={onChange}
          isPaid={isPaid}
          requirePlus={requirePlus}
        />
      </Sheet>
    </>
  );
}

/**
 * The menu itself, a separate component so it can sit INSIDE the <Sheet> and
 * therefore call useSheetDismiss().
 *
 * That is the whole reason for the split. Opening the paywall means navigating
 * out of a Modal, which on Android must wait until the Modal's window is really
 * gone — and only something rendered inside the Sheet can see when that is. The
 * old code kept its own `useDeferUntilClosed(open)`, which was correct while
 * `open` was also the Modal's visibility; with a shared Sheet the window
 * outlives `open` by a whole exit animation, so keying on it would have fired
 * the paywall too early. Reusing the primitive means reusing its notion of
 * closed.
 */
function RangeMenu({
  value,
  onChange,
  isPaid,
  requirePlus,
}: {
  value: Range;
  onChange: (r: Range) => void;
  isPaid: (r: Range) => boolean;
  requirePlus: () => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const dismiss = useSheetDismiss();

  const pick = (r: Range) => {
    if (r === value) {
      dismiss();
      return;
    }
    // A paid range is offered, not hidden. Somebody has to be able to see that
    // a year of history exists before they can decide they want it — and the
    // row already carries the badge, so the paywall is not a surprise.
    if (isPaid(r)) {
      dismiss(requirePlus);
      return;
    }
    haptics.snap();
    onChange(r);
    dismiss();
  };

  return (
    <GlassView over="content" radius={radii.lg} style={styles.menu}>
      {RANGES.map((r) => {
        const active = r === value;
        const paid = isPaid(r);
        return (
          <Pressable key={r} style={styles.option} onPress={() => pick(r)}>
            <Ionicons
              name={active ? "radio-button-on" : "radio-button-off"}
              size={20}
              color={active ? colors.accent : colors.muted}
            />
            <Text
              style={[
                type.body,
                styles.grow,
                {
                  color: active
                    ? colors.accent
                    : paid
                      ? colors.muted
                      : colors.ink,
                },
              ]}
            >
              {t(`range.${r}`)}
            </Text>
            {paid && (
              <View style={[styles.badge, { borderColor: colors.plusInk }]}>
                <Text style={[type.label, { color: colors.plusInk }]}>
                  {t("plus.badge")}
                </Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </GlassView>
  );
}

const styles = StyleSheet.create({
  trigger: { flexDirection: "row", alignItems: "center", gap: 2 },
  grow: { flex: 1 },
  // Outlined, not filled — the same treatment the Unlock Plus badge uses, so a
  // paid thing looks the same everywhere it is offered.
  badge: {
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
  },
  menu: { padding: spacing.md, gap: spacing.xs },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
  },
});
