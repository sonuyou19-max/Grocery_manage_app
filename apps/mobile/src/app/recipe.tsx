import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useGoBack } from '@/lib/navigate';
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { Pressable } from "@/components/pressable";
import { Safe } from "@/components/safe";

import { useAskAi } from "@/components/ai-question";
import { Basket, EMPTY_GLYPH } from "@/components/basket";
import { MeshBackground } from "@/components/mesh-background";
import { RecipeCard } from "@/components/recipe-card";
import { RecipeReviewSheet } from "@/components/recipe-review-sheet";
import { useToast } from "@/components/toast";
import { categorizeSync } from "@/lib/categorize";
import { haptics } from "@/lib/haptics";
import { dedupeByName } from "@/lib/item-dup";
import { BASKETS, basketTint } from "@/lib/list-tint";
import { cleanLink, type Recipe } from "@/lib/recipe-book";
import { importRecipe, type ImportOutcome } from "@/lib/recipe-import";
import { usePlusRoute } from "@/lib/plus-route";
import { cleanRecipeName, looksLikeUrl, recipeCategory, type ParsedRecipe, type ReviewRow } from "@/lib/recipe";
import { useGroceries } from "@/store/groceries";
import { useT } from "@/store/locale";
import { useRecipes } from "@/store/recipes";
import { radii, spacing, type, useScrollIndicator, useTheme } from "@/theme";

type Phase = "idle" | "fetching" | "reading";

/**
 * Import a recipe: one field, one button, and a great deal of care about what
 * happens when it does not work.
 *
 * ---------------------------------------------------------------------------
 * A route, not a modal
 * ---------------------------------------------------------------------------
 *
 * This can take five seconds and it can fail, and a modal that fails is a trap:
 * an error with nowhere to go but "cancel". A pushed screen can hold the
 * failure, keep what the user pasted, and offer the next thing to try.
 *
 * ---------------------------------------------------------------------------
 * One field, not a URL/Text switch
 * ---------------------------------------------------------------------------
 *
 * A segmented control would make the user classify their own paste, which is
 * the computer's job — anything that parses as a URL is a link and everything
 * else is a recipe. See `looksLikeUrl`.
 */
export default function RecipeImportScreen() {
  const goBack = useGoBack();
  const { colors, scheme } = useTheme();
  const { width } = useWindowDimensions();
  const scrollIndicator = useScrollIndicator();
  const t = useT();
  const { addList, addParsedItem, addOrReviveItem, lists } = useGroceries();
  const { saveRecipe, renameRecipe } = useRecipes();
  /** Set when opened from inside a list: append there rather than create. */
  const { to } = useLocalSearchParams<{ to?: string }>();
  const target = to ? lists.find((l) => l.id === to) : undefined;
  const { showToast } = useToast();
  const { ask, question } = useAskAi();
  const { redirectIfBlocked } = usePlusRoute();

  const [input, setInput] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<ImportOutcome["status"] | null>(null);
  const [recipe, setRecipe] = useState<ParsedRecipe | null>(null);
  /** The same one as it stands in My recipes. */
  const kept = useRef<Recipe | null>(null);
  const [clip, setClip] = useState(false);
  /** Where to go once the review sheet has actually gone. See `onConfirm`. */
  const [leaving, setLeaving] = useState<{
    id: string;
    append: boolean;
  } | null>(null);

  /**
   * The gate, checked here as well as at the two buttons that open this screen.
   *
   * Those buttons already redirect via `usePlusRoute` when blocked, so this
   * only fires for a route reached another way — a deep link, a notification,
   * a restored navigation state after the trial expired mid-session, or a
   * visitor who was never signed in at all. Every other Plus feature is a card
   * inside a gated tab; this is the only one with its own URL, so it is the
   * only one that needs the check twice. `redirectIfBlocked` picks sign-in vs
   * paywall itself — see lib/plus-route.ts for why those are two different
   * questions with two different destinations.
   */
  useEffect(() => {
    redirectIfBlocked();
  }, [redirectIfBlocked]);

  /**
   * The paste button is most of this screen's value.
   *
   * People arrive having just copied a link from a browser or a chat. Without
   * this the flow is: open Korb, tap +, tap import, long-press the field, tap
   * paste. With it, it is one tap.
   *
   * Only WHETHER there is something is asked on arrival, never what. Reading it
   * is the thing iOS stops to ask permission for and Android announces, and both
   * used to happen to everybody who opened this page, before they had done
   * anything. Now it is read when the button says it will be.
   */
  useEffect(() => {
    void (async () => {
      try {
        setClip((await Clipboard.hasStringAsync()) || (Platform.OS === "ios" && (await Clipboard.hasUrlAsync())));
      } catch {
        // No clipboard access is not an error worth telling anyone about.
      }
    })();
  }, []);

  const paste = async () => {
    haptics.tick();
    let text = "";
    try {
      text = (await Clipboard.getStringAsync()).trim();
      if (!text && Platform.OS === "ios") text = (await Clipboard.getUrlAsync()) ?? "";
    } catch {
      // Refused. The field is right there to paste into by hand.
    }
    setClip(false);
    if (!text) return;
    setInput(text);
    // A link needs nothing more said about it. A page of text might not be the
    // recipe, so it is shown first.
    if (looksLikeUrl(text)) run(text);
  };

  const run = (raw: string) => {
    const value = raw.trim();
    if (!value || phase !== "idle") return;
    haptics.tick();
    ask(() => void read(value));
  };

  const read = async (value: string) => {
    setError(null);
    const isUrl = looksLikeUrl(value);
    setPhase(isUrl ? "fetching" : "reading");

    // A URL has two real stages and one spinner sitting there for six seconds
    // reads as a hang, so the label moves once the fetch is plausibly done.
    const advance = isUrl ? setTimeout(() => setPhase("reading"), 1800) : null;
    const outcome = await importRecipe(
      isUrl ? { url: value } : { text: value },
    );
    if (advance) clearTimeout(advance);
    setPhase("idle");

    if (outcome.status === "ok") {
      haptics.success();
      /*
       * Kept now and not when the list is made: closing the sheet means "nothing
       * to buy", not "forget this". The steps of a website are read meanwhile.
       */
      kept.current = saveRecipe(
        {
          name: cleanRecipeName(outcome.recipe.name) || t("recipe.untitled"),
          servings: outcome.recipe.servings,
          minutes: outcome.recipe.minutes ?? null,
          sourceUrl: isUrl ? cleanLink(value) : null,
          items: outcome.recipe.items,
          steps: outcome.steps,
          ownWords: !isUrl,
        },
        outcome.method,
      );
      // Under the name it already has, if it has been here before.
      setRecipe({ ...outcome.recipe, name: kept.current.name });
    } else {
      setError(outcome.status);
    }
  };

  /**
   * Write the chosen rows. The sheet has already done the choosing.
   *
   * Appending uses addOrReviveItem rather than addParsedItem, so importing a
   * second curry into a list that already has onions on it un-ticks the onions
   * instead of adding a second row — the same rule every other add path in the
   * app follows.
   *
   * -------------------------------------------------------------------------
   * Why this does not navigate here
   * -------------------------------------------------------------------------
   *
   * It used to, and it landed on a blank white screen — three times running,
   * the third of which survived an earlier fix aimed at this exact function.
   * That fix waited for `InteractionManager.runAfterInteractions` before
   * moving, on the theory that it would wait out the sheet's dismissal. It
   * doesn't: RN's built-in `<Modal>` animation is native-driven and registers
   * no interaction handle at all, so the callback could fire on the very next
   * frame — before the native window had actually gone. The real fix lives in
   * RecipeReviewSheet now: it drives its own JS-timed exit animation and only
   * reports `onDismissed` a frame after the Modal's `visible` prop has
   * genuinely gone false. `onReviewDismissed` below is what that callback
   * runs, and it is the only thing in this file allowed to navigate out of a
   * closed sheet.
   *
   * For the ?to= case there was a second, independent fault: navigating to a
   * route already in the stack. Coming from a list, the stack is
   * [tabs, list/X, recipe]; replacing the top with list/X gives two entries
   * with the same key, and the duplicate renders nothing. That's why append
   * goes `back()` rather than `replace()` — see `onReviewDismissed`.
   */
  const onConfirm = (name: string, rows: ReviewRow[], servings: number | null) => {
    const from = kept.current;
    if (from && !target && name !== from.name) renameRecipe(from.id, name);
    const id = target?.id ?? addList(name, undefined, from ? { recipeId: from.id, servings } : undefined);
    /*
     * Deduped first, because a recipe can list one ingredient twice — olive oil
     * for the dressing and olive oil for the pan — and this loop runs inside a
     * single render, so addOrReviveItem cannot see the first of them when it
     * judges the second. Two inserts of one key is a 23505 on the second, whose
     * optimistic row then disappears a second later.
     */
    for (const r of dedupeByName(rows, (row) => row.name)) {
      const parsed = {
        name: r.name,
        category: recipeCategory(r, categorizeSync),
        quantity: r.quantity,
        unit: r.unit,
      };
      if (target) addOrReviveItem(id, parsed);
      else addParsedItem(id, parsed);
    }
    showToast(
      t("recipe.added", { count: rows.length, list: target?.name ?? name }),
    );
    // Remembered for onReviewDismissed, which fires once the sheet is truly
    // gone — not on this commit, and not on a guess about how long that takes.
    setLeaving({ id, append: target != null });
    setRecipe(null);
  };

  /**
   * Runs once RecipeReviewSheet reports it has actually closed — see its own
   * header comment for what "actually" means and why the old mechanism here
   * was not enough. Fires on EVERY close, including a plain cancel, which is
   * why `leaving` being null (nothing was confirmed) is the ordinary case and
   * not an error: nothing goes on a list, and all there is to say is where the
   * recipe went.
   */
  const onReviewDismissed = () => {
    if (!leaving) {
      const id = kept.current?.id;
      if (id) {
        showToast(t("recipes.kept"), {
          label: t("recipes.open"),
          onPress: () => router.push({ pathname: "/recipes/[id]", params: { id } }),
        });
      }
      return;
    }
    const { id, append } = leaving;
    setLeaving(null);
    if (append) {
      // Back to the list that opened this. It re-reads the store on render,
      // so the imported rows are simply there.
      goBack();
    } else {
      // replace, not push: backing out of a list built from an import should
      // reach the app, not the import screen it came from.
      router.replace({ pathname: "/list/[id]", params: { id } });
    }
  };

  const busy = phase !== "idle";
  // The basket of the list it goes into, or a green one for a list to come.
  const tint = target ? basketTint(target.id, scheme) : BASKETS[scheme][0];

  return (
    <View style={styles.root}>
      <MeshBackground />
      <Safe style={styles.safe} edges={["top", "bottom"]}>
        {/* The whole screen lifts, so the pinned action below clears the
            keyboard. keyboard-controller rather than RN's own: it reads native
            insets instead of guessing, which is what the rest of the app uses. */}
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <View style={styles.header}>
            <Pressable
              onPress={() => goBack()}
              hitSlop={12}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
            >
              <Ionicons name="chevron-back" size={26} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            {...scrollIndicator}
            style={styles.fill}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={[type.h1, { color: colors.ink }]} accessibilityRole="header">
              {t("recipe.title")}
            </Text>

            <RecipeCard value={input} onChange={setInput} placeholder={t("recipe.placeholder")} reading={busy}>
              {clip && !input && !busy && (
                <Pressable onPress={() => void paste()} accessibilityRole="button" style={[styles.paste, { backgroundColor: colors.yolk }]}>
                  <Ionicons name="clipboard-outline" size={18} color={colors.yolkInk} />
                  <Text style={[type.body, { color: colors.yolkInk }]}>{t("recipe.pasteClip")}</Text>
                </Pressable>
              )}
            </RecipeCard>

            {error && (
              /* Every failure names the manual path and keeps what was pasted.
               Scraping the open web fails often and normally; a dead end here
               is why somebody never tries the feature twice. */
              <View
                style={[
                  styles.error,
                  {
                    borderColor: colors.warn,
                    backgroundColor: colors.warnSoft,
                  },
                ]}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color={colors.warn}
                />
                <Text style={[type.sub, styles.grow, { color: colors.ink }]}>
                  {t(`recipe.error.${error}`)}
                </Text>
              </View>
            )}

            {/* What the ingredients will land in, and on its front where the rest
                of the recipe goes. */}
            <View style={styles.basket}>
              <Basket items={[]} tint={tint} width={Math.min(width * 0.8, 340)} size={EMPTY_GLYPH}>
                <Text style={styles.front}>{t("recipe.whereItGoes")}</Text>
              </Basket>
            </View>
          </ScrollView>

          {/* Outside the ScrollView on purpose.
            It used to be the last child of it, below an input that grew with
            its content — so pasting a long recipe pushed the only way forward
            far off-screen, and the keyboard covered whatever was left. Pinned
            here it is always exactly one tap away, whatever was pasted. */}
          <View style={styles.footer}>
            <Pressable
              onPress={() => void run(input)}
              disabled={busy || !input.trim()}
              style={[
                styles.cta,
                {
                  backgroundColor: colors.accent,
                  opacity: busy || !input.trim() ? 0.5 : 1,
                },
              ]}
            >
              {busy ? (
                <View style={styles.busyRow}>
                  <ActivityIndicator color={colors.accentInk} />
                  <Text style={[type.body, { color: colors.accentInk }]}>
                    {t(
                      phase === "fetching"
                        ? "recipe.fetching"
                        : "recipe.reading",
                    )}
                  </Text>
                </View>
              ) : (
                <Text style={[type.body, { color: colors.accentInk }]}>
                  {t("recipe.go")}
                </Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Safe>

      <RecipeReviewSheet
        recipe={recipe}
        into={target?.name ?? null}
        tint={tint}
        onClose={() => setRecipe(null)}
        onConfirm={onConfirm}
        onDismissed={onReviewDismissed}
      />
      {question}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1, backgroundColor: "transparent" },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    alignItems: "flex-start",
  },
  fill: { flex: 1 },
  body: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.md, paddingBottom: spacing.md },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  grow: { flex: 1, minWidth: 0 },
  paste: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
  },
  // Down by the button, which is what fills it.
  basket: { alignItems: "center", marginTop: "auto", paddingTop: spacing.xs },
  front: {
    color: "#FFFFFF",
    textAlign: "center",
    fontSize: 14,
    lineHeight: 19,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  error: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  cta: {
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    alignItems: "center",
  },
  busyRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
