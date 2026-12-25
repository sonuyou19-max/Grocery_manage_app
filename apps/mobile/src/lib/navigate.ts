import { router, useNavigation } from 'expo-router';
import { useCallback } from 'react';

/**
 * Leave the current screen — without stranding anyone on it.
 *
 * ---------------------------------------------------------------------------
 * The bug
 * ---------------------------------------------------------------------------
 *
 * Create an account, type your name, tap Done — and nothing happens. The screen
 * stays. In development the reason is on the console:
 *
 *     The action 'GO_BACK' was not handled by any navigator.
 *     Is there any screen to go back to?
 *
 * and in production that warning is silenced, so what ships is a Done button
 * that does nothing to somebody thirty seconds into their first use of the app.
 *
 * There was nothing to go back to. A first launch went onboarding → REPLACE →
 * get-started → REPLACE → sign-in, and each replace swaps the screen rather
 * than stacking on it, so sign-in was the only entry in the history. The same
 * `back()` works perfectly when sign-in is opened from Settings, which is how
 * it was written and tested.
 *
 * ---------------------------------------------------------------------------
 * Why one function rather than a guard at each call site
 * ---------------------------------------------------------------------------
 *
 * The check already existed. `get-started` and `onboarding` both wrote
 * `if (router.canGoBack()) router.back(); else router.replace('/')` — and
 * get-started was the file that navigated TO sign-in, with a comment explaining
 * that the replace is deliberate so "sign-in's own back() lands on the
 * dashboard". Two files knew about the hazard, and the screen they hand off to
 * did not.
 *
 * Whether a screen has anything behind it is not a property of that screen. It
 * depends on how it was reached, and every one of these can be reached both
 * ways — pushed from a tab, or restored into as the first route after a cold
 * start. So the answer cannot live at the call sites; it lives here, and
 * check-navigate asserts nothing calls `router.back()` directly.
 *
 * ---------------------------------------------------------------------------
 * Why asking `canGoBack()` was not enough
 * ---------------------------------------------------------------------------
 *
 * `router.back()` does not go back. It puts the wish in a queue that is worked
 * off after the next render, and until then `canGoBack()` still says yes. So a
 * back button tapped twice in a hurry asked twice, was told yes twice, and
 *
 *   - from Home > Cards the second one had nowhere to go: the same red
 *     GO_BACK message as above, with the check in place;
 *   - from Home > Cards > Add a card it did have somewhere to go, and the
 *     person landed two screens back.
 *
 * The same goes for a screen that leaves by itself when an answer arrives. If
 * it was closed by hand in the meantime, its `back()` closed whatever screen
 * the person had gone to instead.
 *
 * So going back belongs to a screen, and this is a hook: a screen leaves once,
 * and only while it is the one in front.
 */

/** Longer than any double tap, short enough that no button can stay dead. */
const ONCE_PER_MS = 1000;
let last: { screen: object | null; at: number } = { screen: null, at: 0 };

export function useGoBack(): () => void {
  const screen = useNavigation();
  return useCallback(() => {
    // Closed already, or underneath another one: not this screen's turn.
    if (!screen.isFocused()) return;
    const now = Date.now();
    if (last.screen === screen && now - last.at < ONCE_PER_MS) return;
    last = { screen, at: now };

    if (router.canGoBack()) {
      router.back();
      return;
    }
    /*
     * The lists tab, not a re-render of this screen. `replace` rather than
     * `push`, so the screen being left does not stay in the history to be
     * swiped back into — a sign-up screen you can return to after signing up is
     * its own small confusion.
     */
    router.replace('/');
  }, [screen]);
}
