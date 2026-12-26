import type { ItemCategory } from "@korb/shared";
import { useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BasketIcon, NewBasketIcon } from "@/components/basket-icon";
import { ItemEmoji } from "@/components/item-emoji";
import { Pressable } from "@/components/pressable";
import { Sheet } from "@/components/sheet";
import { SheetScrollView } from "@/components/sheet-pull";
import { GlassView } from "@/components/glass";
import { TextPromptModal } from "@/components/text-prompt-modal";
import { listStatus, pileOf } from "@/lib/list-status";
import { useGroceries, type FromRecipe } from "@/store/groceries";
import { useT } from "@/store/locale";
import { radii, spacing, type, useScrollIndicator, useTheme } from "@/theme";

interface ListPickerSheetProps {
  visible: boolean;
  /** Heading, e.g. "Add Milk to". Defaults to the localized "Add to list". */
  title?: string;
  /** The list it is on now, when it is being moved: not somewhere to move it. */
  except?: string;
  /** What is being put somewhere, drawn beside the heading. */
  items?: readonly { display: string; category: ItemCategory }[];
  /** They are for this recipe, so a new list is offered under its name. */
  recipe?: FromRecipe & { name: string };
  onCancel: () => void;
  /**
   * The chosen (or freshly-created) list.
   *
   * The name comes with the id because a caller cannot look it up: a list
   * created here exists in the store immediately, but not in the `lists` array
   * any consumer is holding until React re-renders. Handing both over closes
   * that window rather than asking every caller to know about it.
   */
  onPick: (listId: string, listName: string) => void;
}

/**
 * Reusable "which list?" picker. Reads lists straight from the groceries store
 * (so it always reflects local or household lists), lets you pick one or create
 * a new one inline, and hands the chosen list id back. Used by the pantry
 * "Add to list" swipe and the weekly-list builder.
 *
 * Each list is its own basket, in the colour it has on Home, and the card sits
 * at the bottom of the screen where a thumb is. It was a box in the middle with
 * the same grey icon beside every name, which left reading as the only way to
 * tell them apart.
 */
export function ListPickerSheet({
  visible,
  title,
  except,
  items = [],
  recipe,
  onCancel,
  onPick,
}: ListPickerSheetProps) {
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const scrollIndicator = useScrollIndicator();
  const { height } = useWindowDimensions();
  const { lists, addList } = useGroceries();
  const [creating, setCreating] = useState(false);
  const heading = title ?? t("pantry.addToList");

  return (
    <>
      {/* Hidden (not stacked) while the create prompt is up, to avoid two
          transparent modals fighting on Android. */}
      <Sheet
        visible={visible && !creating}
        onClose={onCancel}
        scrim
        gutter={spacing.md}
        bottomClearance={Math.max(insets.bottom, spacing.md)}
      >
        <GlassView over="content" radius={28} style={styles.card}>
          <View style={styles.head}>
            {items.slice(0, 3).map((it) => (
              <ItemEmoji key={it.display} name={it.display} category={it.category} size={24} tile />
            ))}
            <Text
              style={[type.h2, styles.grow, { color: colors.ink }]}
              numberOfLines={3}
              accessibilityRole="header"
            >
              {heading}
            </Text>
          </View>

          <SheetScrollView
            {...scrollIndicator}
            style={[styles.scroll, { maxHeight: Math.round(height * 0.5) }]}
          >
            {lists.filter((l) => l.id !== except).map((l) => (
              <Pressable
                key={l.id}
                style={styles.row}
                onPress={() => onPick(l.id, l.name)}
                accessibilityRole="button"
              >
                <BasketIcon listId={l.id} items={pileOf(l)} />
                <View style={styles.grow}>
                  <Text style={[type.body, { color: colors.ink }]} numberOfLines={1}>
                    {l.name}
                  </Text>
                  <Text style={[type.sub, { color: colors.muted }]} numberOfLines={1}>
                    {listStatus(l, t)}
                  </Text>
                </View>
              </Pressable>
            ))}
          </SheetScrollView>

          {/* Under the scroll rather than in it, so it is there however many
              lists a household has. */}
          <Pressable
            style={styles.row}
            onPress={() => setCreating(true)}
            accessibilityRole="button"
          >
            <NewBasketIcon />
            <Text style={[type.body, styles.grow, { color: colors.accent }]}>
              {t("lists.newListInline")}
            </Text>
          </Pressable>
        </GlassView>
      </Sheet>

      <TextPromptModal
        visible={creating}
        title={t("lists.newList")}
        placeholder={t("lists.newListPlaceholder")}
        confirmLabel={t("lists.create")}
        initialValue={recipe?.name}
        onCancel={() => setCreating(false)}
        onSubmit={(name) => {
          const id = addList(name, undefined, recipe);
          setCreating(false);
          onPick(id, name);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: { paddingTop: spacing.lg, paddingBottom: spacing.sm, flexShrink: 1 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  grow: { flex: 1, minWidth: 0 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 68,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
  },
});
