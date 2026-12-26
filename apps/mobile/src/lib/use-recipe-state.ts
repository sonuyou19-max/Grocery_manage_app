import { useCallback, useMemo } from 'react';

import type { CardState } from '@/components/recipe-parts';
import { atHome, type Recipe } from '@/lib/recipe-book';
import { useKitchen } from '@/store/cooking';
import { useT } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';

/** The line at the foot of a recipe's small card: on the stove, all at home, or how much is not. */
export function useRecipeState(): (recipe: Recipe) => CardState {
  const { stats } = usePantryIntel();
  const cooking = useKitchen();
  const t = useT();
  // One moment for all of them, taken again whenever the pantry changes.
  const now = useMemo(() => (stats ? Date.now() : 0), [stats]);
  return useCallback(
    (recipe) => {
      const on = cooking[recipe.id];
      if (on) return { icon: 'flame', text: t('recipes.step', { step: on.step + 1 }), ready: false };
      const missing = atHome(recipe, stats, now).buy.length;
      return missing === 0
        ? { icon: 'checkmark-circle', text: t('recipes.allHome'), ready: true }
        : { icon: 'basket-outline', text: t('lists.leftToBuy', { count: missing }), ready: false };
    },
    [cooking, stats, now, t],
  );
}
