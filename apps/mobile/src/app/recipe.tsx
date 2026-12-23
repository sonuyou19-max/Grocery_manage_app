import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { goBack } from '@/lib/navigate';
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { Pressable } from "@/components/pressable";
import { Safe } from "@/components/safe";

import { MeshBackground } from "@/components/mesh-background";
import { RecipeReviewSheet } from "@/components/recipe-review-sheet";
import { useToast } from "@/components/toast";
import { categorizeSync } from "@/lib/categorize";
import { haptics } from "@/lib/haptics";
import { dedupeByName } from "@/lib/item-dup";
import { importRecipe, type ImportOutcome } from "@/lib/recipe-import";
import { usePlusRoute } from "@/lib/plus-route";
import { looksLikeUrl, type ParsedRecipe, type ReviewRow } from "@/lib/recipe";
import { useGroceries } from "@/store/groceries";
import { useT } from "@/store/locale";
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
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const t = useT();
  const { addList, addParsedItem, addOrReviveItem, lists } = useGroceries();
  /** Set when opened from inside a list: append there rather than create. */
  const { to } = useLocalSearchParams<{ to?: string }>();
  const target = to ? lists.find((l) => l.id === to) : undefined;
  const { showToast } = useToast();
  const { redirectIfBlocked } = usePlusRoute();

  const [input, setInput] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<ImportOutcome["status"] | null>(null);
  const [recipe, setRecipe] = useState<ParsedRecipe | null>(null);
  const [clip, setClip] = useState<string | null>(null);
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
   * The clipboard chip is most of this screen's value.
   *
   * People arrive having just copied a link from a browser or a chat. Without
   * this the flow is: open Korb, tap +, tap import, long-press the field, tap
   * paste. With it, it is one tap. Read once on mount and never again — polling
   * the clipboard is the kind of thing that makes an OS show a warning toast.
   */
  useEffect(() => {
    void (async () => {
      try {
        const text = await Clipboard.getStringAsync();
        if (text && looksLikeUrl(text)) setClip(text.trim());
      } catch {
        // No clipboard access is not an error worth telling anyone about.
      }
    })();
  }, []);

  const run = async (raw: string) => {
    const value = raw.trim();
    if (!value || phase !== "idle") return;
    haptics.tick();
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
      setRecipe(outcome.recipe);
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
  const onConfirm = (name: string, rows: ReviewRow[]) => {
    const id = target?.id ?? addList(name);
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
        category: categorizeSync(r.name),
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
   * not an error: this function simply has nothing to do then.
   */
  const onReviewDismissed = () => {
    if (!leaving) return;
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
            >
              <Ionicons name="close" size={26} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            {...scrollIndicator}
            style={styles.fill}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={[type.h1, { color: colors.ink }]}>
              {t("recipe.title")}
            </Text>
            <Text style={[type.sub, { color: colors.muted }]}>
              {t("recipe.subtitle")}
            </Text>

            {clip && !busy && (
              <Pressable
                onPress={() => {
                  setInput(clip);
                  void run(clip);
                }}
                style={[
                  styles.clip,
                  {
                    borderColor: colors.accent,
                    backgroundColor: colors.accentSoft,
                  },
                ]}
              >
                <Ionicons
                  name="clipboard-outline"
                  size={18}
                  color={colors.accent}
                />
                <View style={styles.grow}>
                  <Text style={[type.sub, { color: colors.accent }]}>
                    {t("recipe.pasteClip")}
                  </Text>
                  <Text
                    style={[type.sub, { color: colors.muted }]}
                    numberOfLines={1}
                  >
                    {clip.replace(/^https?:\/\//, "")}
                  </Text>
                </View>
              </Pressable>
            )}

            <TextInput
              value={input}
              onChangeText={setInput}
              editable={!busy}
              multiline
              // Bounded, so a long paste scrolls INSIDE the box instead of
              // growing it. Without this the input became thousands of pixels
              // tall and pushed the action button somewhere you had to hunt for.
              scrollEnabled
              placeholder={t("recipe.placeholder")}
              placeholderTextColor={colors.muted}
              style={[
                styles.input,
                {
                  color: colors.ink,
                  borderColor: colors.line,
                  backgroundColor: colors.surface,
                },
              ]}
              autoCapitalize="none"
              autoCorrect={false}
            />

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

            {/* The copyright position, where a user can see it. */}
            <Text style={[type.sub, styles.centred, { color: colors.muted }]}>
              {t("recipe.ingredientsOnly")}
            </Text>
          </View>
        </KeyboardAvoidingView>
      </Safe>

      <RecipeReviewSheet
        recipe={recipe}
        mode={target ? "append" : "create"}
        onClose={() => setRecipe(null)}
        onConfirm={onConfirm}
        onDismissed={onReviewDismissed}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1, backgroundColor: "transparent" },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    alignItems: "flex-end",
  },
  fill: { flex: 1 },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.md },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  grow: { flex: 1, minWidth: 0 },
  centred: { textAlign: "center" },
  clip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  input: {
    minHeight: 130,
    /**
     * The cap that stops a paste from eating the screen.
     *
     * A multiline TextInput sizes to its content, so a recipe pasted as text
     * made the box thousands of pixels tall — the page then scrolled for a
     * long time before reaching the button, and the keyboard hid the rest.
     * Bounded, the box scrolls its own text and the layout stops depending on
     * how much somebody pasted.
     *
     * 200 rather than a fraction of the screen: it has to leave room for the
     * header, the title and the pinned action ON TOP OF the keyboard, and on a
     * short phone a percentage that looks generous with the keyboard down is
     * too tall the moment it opens.
     */
    maxHeight: 200,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    fontSize: 16,
    textAlignVertical: "top",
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
