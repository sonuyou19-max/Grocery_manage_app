import * as Font from 'expo-font';

import { DISPLAY_FONT } from '@/theme/tokens';

/**
 * How long launch will hold for the display face before giving up on it.
 *
 * In a real build the font is a file on the device and lands in a few
 * milliseconds. In Expo Go it is fetched from the laptop, which is the case this
 * number is for.
 */
const FONT_WAIT_MS = 1000;

let settled: Promise<void> | null = null;

/**
 * Load the display face. Resolves when it is ready, when it has failed, or after
 * FONT_WAIT_MS — whichever is first. It never rejects and it cannot hang.
 *
 * ---------------------------------------------------------------------------
 * Why launch waits for this at all, given what the boot screen says about waits
 * ---------------------------------------------------------------------------
 *
 * The boot screen may only wait on things that cannot fail to finish (see
 * components/boot-gate, and the two launches that hung to earn that rule). A
 * font download on its own does not qualify. A font download raced against a
 * timer does: the timer is the thing being waited for, and the font can only
 * ever make it shorter.
 *
 * Not waiting was tried on paper and is worse than it sounds. Text that has
 * already been laid out in the fallback face does not change when the real one
 * arrives; it stays that way until something else redraws it. So losing the race
 * by ten milliseconds would leave the first screen in the wrong type for as long
 * as you looked at it.
 *
 * Called at module scope from the root layout, so the read starts before the
 * first render rather than after it. Calling it again returns the same promise.
 */
export function loadFonts(): Promise<void> {
  settled ??= Promise.race([
    Font.loadAsync({
      [DISPLAY_FONT]: require('../../assets/fonts/SofiaSansCondensed_900Black.ttf'),
    }).catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, FONT_WAIT_MS)),
  ]);
  return settled;
}
