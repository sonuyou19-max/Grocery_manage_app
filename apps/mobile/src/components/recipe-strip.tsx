import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { SmallCard } from '@/components/recipe-parts';
import { useRecipeState } from '@/lib/use-recipe-state';
import { useT } from '@/store/locale';
import { useRecipes } from '@/store/recipes';
import { spacing, type, useTheme } from '@/theme';

/** The latest few. The rest are one tap away, on their own page. */
const SHOWN = 6;
const TILTS = [-1.4, 1.1, -0.6, 1.3, -1, 0.8];

/** My recipes on the Lists tab. Nothing at all until there is one. */
export function RecipeStrip() {
  const { colors } = useTheme();
  const t = useT();
  const { recipes } = useRecipes();
  const stateOf = useRecipeState();
  if (recipes.length === 0) return null;
  return (
    <View>
      <View style={styles.head}>
        <Text style={[type.h2, styles.grow, { color: colors.ink }]} accessibilityRole="header">
          {t('recipes.title')}
        </Text>
        <Pressable
          onPress={() => router.push('/recipes')}
          accessibilityRole="button"
          accessibilityLabel={`${t('recipes.seeAll')}, ${t('recipes.title')}`}
          hitSlop={8}
          style={styles.link}
        >
          <Text style={[type.body, { color: colors.accent }]}>{t('recipes.seeAll')}</Text>
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.strip}
        contentContainerStyle={styles.cards}
      >
        {recipes.slice(0, SHOWN).map((r, i) => (
          <SmallCard
            key={r.id}
            recipe={r}
            state={stateOf(r)}
            width={156}
            tilt={TILTS[i]}
            onPress={() => router.push({ pathname: '/recipes/[id]', params: { id: r.id } })}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  strip: { marginHorizontal: -spacing.lg, flexGrow: 0 },
  // Room at the foot for the shadow and the tilt.
  cards: { paddingHorizontal: spacing.lg, gap: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.lg },
});
