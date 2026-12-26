import { useIsFocused } from 'expo-router';
import { startTransition, useContext, useEffect, useState, type PropsWithChildren } from 'react';

import { GroceriesCtx } from '@/store/groceries';
import { PantryIntelCtx } from '@/store/pantry-intel';
import { RecipesCtx } from '@/store/recipes';

/**
 * A screen nobody is looking at does not redraw while you tap.
 *
 * ---------------------------------------------------------------------------
 * What it is for
 * ---------------------------------------------------------------------------
 *
 * Every tab stays mounted once it has been opened, and so does the screen under
 * the one you are on. They all read the same stores. So ticking one item in
 * the shop redrew the shop, the list under it, the baskets on Home, every
 * Pantry row and all of Insights' charts, in ONE uninterruptible pass, before
 * the tick itself could appear. Measured with the processor slowed to a phone's
 * pace, that was over half a second.
 *
 * While its screen is out of sight, this hands the tree under it the values it
 * already has. Nothing under it changes, so nothing under it draws.
 *
 * ---------------------------------------------------------------------------
 * And why it catches up before you come back
 * ---------------------------------------------------------------------------
 *
 * Holding until the screen is shown again would be simpler, and you would see
 * it: swipe back from a list and Home slides in with the old count on it. So
 * once things have been quiet for a moment the held values move on by
 * themselves, as a transition — work React drops the instant you touch
 * something.
 */
const QUIET_MS = 700;

function useHeld<T>(live: T, focused: boolean): T {
  const [held, setHeld] = useState(live);

  // While it is on screen the two are the same thing, so whatever was showing
  // when it left is what it keeps. Set during render on purpose: an effect would
  // record it a frame late and miss a change made on the way out.
  if (focused && held !== live) setHeld(live);

  useEffect(() => {
    if (focused || held === live) return;
    const timer = setTimeout(() => startTransition(() => setHeld(live)), QUIET_MS);
    return () => clearTimeout(timer);
  }, [focused, held, live]);

  return focused ? live : held;
}

export function HoldStill({ children }: PropsWithChildren) {
  const focused = useIsFocused();
  const groceries = useHeld(useContext(GroceriesCtx), focused);
  const pantry = useHeld(useContext(PantryIntelCtx), focused);
  const recipes = useHeld(useContext(RecipesCtx), focused);
  return (
    <GroceriesCtx.Provider value={groceries}>
      <RecipesCtx.Provider value={recipes}>
        <PantryIntelCtx.Provider value={pantry}>{children}</PantryIntelCtx.Provider>
      </RecipesCtx.Provider>
    </GroceriesCtx.Provider>
  );
}
