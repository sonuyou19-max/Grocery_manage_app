import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/empty-state';
import { Pressable } from '@/components/pressable';
import { BigButton, RecipePage, RoundButton, SmallCard, type Icon } from '@/components/recipe-parts';
import { SearchReveal } from '@/components/search-reveal';
import { WaitingRecipe } from '@/components/waiting-recipe';
import { useGoBack } from '@/lib/navigate';
import { usePlusRoute } from '@/lib/plus-route';
import { findRecipes } from '@/lib/recipe-book';
import { useRecipeState } from '@/lib/use-recipe-state';
import { HoldStill } from '@/store/hold-still';
import { useT } from '@/store/locale';
import { useRecipes } from '@/store/recipes';
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

const TILTS = [-0.8, 0.7, -0.4, 0.8, -0.6, 0.5];

export default function RecipesScreen() {
  return (
    <HoldStill>
      <Recipes />
    </HoldStill>
  );
}

/** Every recipe somebody kept, the newest first. */
function Recipes() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const scrollIndicator = useScrollIndicator();
  const { width, fontScale } = useWindowDimensions();
  const { recipes, known, waiting, readRecipe, forgetReading } = useRecipes();
  const { openOrRedirect } = usePlusRoute();
  const stateOf = useRecipeState();
  const [homeOnly, setHomeOnly] = useState(false);
  /** Null while nobody is searching. */
  const [query, setQuery] = useState<string | null>(null);

  const shown = useMemo(
    () => findRecipes(recipes, query ?? '').filter((r) => !homeOnly || stateOf(r).ready),
    [recipes, query, homeOnly, stateOf],
  );
  // Set large, a name needs the whole width.
  const columns = fontScale > 1.25 ? 1 : 2;
  const card = (width - spacing.lg * 2 - spacing.md * (columns - 1)) / columns;

  const chip = (home: boolean, label: string, icon?: Icon) => {
    const on = homeOnly === home;
    return (
      <Pressable
        onPress={() => setHomeOnly(home)}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        style={[styles.chip, { backgroundColor: on ? colors.ink : colors.surface }]}
      >
        {icon && <Ionicons name={icon} size={17} color={on ? colors.bg : colors.accent} />}
        <Text style={[type.sub, styles.chipText, { color: on ? colors.bg : colors.ink }]}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <RecipePage
      onBack={goBack}
      bar={
        <>
          <View style={styles.fill} />
          {recipes.length > 1 && query === null && (
            <RoundButton
              icon="search"
              label={t('recipes.search')}
              onPress={() => {
                // Among all of them: nobody looks for "pasta that is at home".
                setHomeOnly(false);
                setQuery('');
              }}
              color={colors.accent}
            />
          )}
        </>
      }
      footer={
        <BigButton
          icon="clipboard-outline"
          onPress={() => openOrRedirect(() => router.push('/recipe'))}
          color={colors.accent}
          ink={colors.accentInk}
        >
          {t('recipes.add')}
        </BigButton>
      }
    >
      <FlatList
        // The number of columns cannot change on a list that is already drawn.
        key={columns}
        {...scrollIndicator}
        data={shown}
        keyExtractor={(r) => r.id}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? styles.row : undefined}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 116 }]}
        ListHeaderComponent={
          <View style={styles.head}>
            <Text style={[type.display, { color: colors.ink }]} accessibilityRole="header">
              {t('recipes.title')}
            </Text>
            {query !== null ? (
              <SearchReveal
                value={query}
                placeholder={t('recipes.search')}
                onChangeText={setQuery}
                onClose={() => setQuery(null)}
              />
            ) : recipes.length > 0 ? (
              <View style={styles.chips}>
                {chip(false, t('recipes.all', { count: recipes.length }))}
                {chip(true, t('recipes.allHome'), 'checkmark-circle')}
              </View>
            ) : null}
            {query === null &&
              waiting.map((job) => (
                <WaitingRecipe
                  key={job.key}
                  job={job}
                  // Started and left alone at once: it comes in by itself.
                  onAgain={() => readRecipe(job.input, () => {})()}
                  onForget={() => forgetReading(job.key)}
                />
              ))}
          </View>
        }
        ListEmptyComponent={
          recipes.length > 0 ? (
            <Text style={[type.bodyRegular, { color: colors.muted }]}>
              {query?.trim() ? t('recipes.noneFound', { query: query.trim() }) : t('recipes.noneHome')}
            </Text>
          ) : waiting.length > 0 ? undefined : known ? (
            <EmptyState title={t('recipes.emptyTitle')} body={t('recipes.emptyBody')} />
          ) : (
            <ActivityIndicator color={colors.accent} />
          )
        }
        renderItem={({ item, index }) => (
          <SmallCard
            recipe={item}
            state={stateOf(item)}
            width={card}
            big
            tilt={TILTS[index % TILTS.length]}
            onPress={() => router.push({ pathname: '/recipes/[id]', params: { id: item.id } })}
          />
        )}
      />
    </RecipePage>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  row: { gap: spacing.md },
  head: { gap: spacing.md, paddingBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: 44,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipText: { fontWeight: '600' },
});
