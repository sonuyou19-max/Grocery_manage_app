import { router } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { PressScale } from '@/components/press-scale';
import { PaperCard, Pins } from '@/components/recipe-parts';
import { basketTint } from '@/lib/list-tint';
import { FAINT, PRINT } from '@/lib/receipt-paper';
import { pinsOf, type Recipe } from '@/lib/recipe-book';
import { useT } from '@/store/locale';
import { spacing, type, useTheme } from '@/theme';

/** On a list that was made from a recipe: the way back to it. */
export function RecipeSlip({ recipe, servings }: { recipe: Recipe; servings: number | null }) {
  const { scheme } = useTheme();
  const t = useT();
  const eat = servings ?? recipe.servings;
  const facts = [
    eat != null && t('recipe.servings', { count: eat }),
    recipe.steps && t('recipes.steps', { count: recipe.steps.length }),
    recipe.minutes != null && t('recipes.minutes', { count: recipe.minutes }),
  ].filter(Boolean);
  return (
    <PressScale
      onPress={() => router.push({ pathname: '/recipes/[id]', params: { id: recipe.id } })}
      accessibilityRole="button"
      style={styles.slip}
    >
      <PaperCard edge={basketTint(recipe.id, scheme).rim} inner={styles.inner}>
        <Text style={[type.h3, styles.title]}>{t('recipes.fromRecipe')}</Text>
        {facts.length > 0 && <Text style={[type.sub, styles.facts]}>{facts.join(', ')}</Text>}
      </PaperCard>
      <Pins slugs={pinsOf(recipe)} size={50} style={styles.pins} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  slip: { marginTop: spacing.lg, paddingTop: 22 },
  inner: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md },
  // Clear of the three pictures over the corner.
  title: { color: PRINT, paddingRight: 130 },
  facts: { color: FAINT },
  pins: { right: spacing.md },
});
