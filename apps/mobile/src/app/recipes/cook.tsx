import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInLeft, FadeInRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/empty-state';
import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import {
  BigButton,
  Dial,
  LEAF,
  NOTE,
  NOTE_INK,
  PaperCard,
  RecipePage,
  RoundButton,
  RULE,
  YOLK,
} from '@/components/recipe-parts';
import { categorizeSync } from '@/lib/categorize';
import { haptics } from '@/lib/haptics';
import { basketTint } from '@/lib/list-tint';
import { DURATION } from '@/lib/motion';
import { useGoBack } from '@/lib/navigate';
import { FAINT, PRINT } from '@/lib/receipt-paper';
import { recipeCategory } from '@/lib/recipe';
import { bitsOf, cookAmount, factorFor, usesOf, type Recipe, type RecipeStep } from '@/lib/recipe-book';
import {
  clockText,
  goToStep,
  startCooking,
  startTimer,
  stopTimer,
  useClock,
  useCooking,
  useKitchen,
  type Cooking,
} from '@/store/cooking';
import { useLocale } from '@/store/locale';
import { useRecipe, useRecipes } from '@/store/recipes';
import { radii, spacing, type, useTheme } from '@/theme';

const SUN = '#FFC93C';

export default function CookScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const { t } = useLocale();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useRecipe(id);
  const { known } = useRecipes();
  const cooking = useCooking(id);
  const steps = recipe?.steps ?? null;

  // Opened without the button: a screen brought back after the app was closed.
  useEffect(() => {
    if (recipe && steps && !cooking) startCooking(recipe.id, recipe.servings);
  }, [recipe, steps, cooking]);

  if (recipe && steps && cooking) {
    return <Steps key={recipe.id} recipe={recipe} steps={steps} cooking={cooking} />;
  }
  return (
    <RecipePage onBack={goBack}>
      {recipe ? (
        steps ? null : (
          <EmptyState title={t('recipes.noStepsTitle')} body="" />
        )
      ) : known ? (
        <EmptyState title={t('recipes.gone')} body="" />
      ) : (
        <ActivityIndicator color={colors.accent} />
      )}
    </RecipePage>
  );
}

/** "Simmer the soup for…", so that a timer says what it is for. */
const shortOf = (text: string): string => {
  if (text.length <= 28) return text;
  const cut = text.slice(0, 28);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 14)).replace(/[\s,.;:]+$/, '')}…`;
};

/** One step at a time, big enough to read from the other side of the kitchen. */
function Steps({ recipe, steps, cooking }: { recipe: Recipe; steps: RecipeStep[]; cooking: Cooking }) {
  const goBack = useGoBack();
  const focused = useIsFocused();
  const { scheme } = useTheme();
  const { t, amount } = useLocale();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const kitchen = useKitchen();
  const [forward, setForward] = useState(true);
  /** Which of the step's times is on the dial, when somebody chose one. */
  const [picked, setPicked] = useState<{ step: number; n: number } | null>(null);
  // Flour on both hands, and the screen goes dark in the middle of a step.
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });

  const everything = Object.values(kitchen).flatMap((c) => c.timers.map((timer) => ({ recipeId: c.recipeId, timer })));
  const now = useClock(focused && everything.length > 0);

  const step = Math.min(cooking.step, steps.length - 1);
  const here = steps[step];
  const last = step === steps.length - 1;
  const factor = factorFor(recipe, cooking.servings);
  const uses = usesOf(recipe, step);
  const tint = basketTint(recipe.id, scheme);
  const short = height < 700;

  const mine = cooking.timers.filter((x) => x.step === step);
  const n = picked?.step === step ? picked.n : (mine[0]?.n ?? 0);
  const dialled = here.timers[n] ?? null;
  const running = mine.find((x) => x.n === n);
  const left = running ? Math.max(0, (running.endsAt - now) / 1000) : (dialled?.seconds ?? 0);
  const rung = running != null && running.endsAt <= now;
  const elsewhere = everything
    .filter((x) => x.recipeId !== recipe.id || x.timer.step !== step)
    .sort((a, b) => a.timer.endsAt - b.timer.endsAt);

  const move = (to: number) => {
    haptics.tick();
    setForward(to > step);
    goToStep(recipe.id, to);
  };
  const press = () => {
    if (!dialled) return;
    haptics.snap();
    if (running) return stopTimer(recipe.id, step, n);
    startTimer(
      recipe.id,
      { step, n, seconds: dialled.seconds },
      { title: t('recipes.timeUp'), body: `${recipe.name}: ${shortOf(here.text)}` },
    );
  };
  const goTo = (to: { recipeId: string; timer: Cooking['timers'][number] }) => {
    // Going there is hearing it.
    if (to.timer.endsAt <= Date.now()) stopTimer(to.recipeId, to.timer.step, to.timer.n);
    if (to.recipeId === recipe.id) return move(to.timer.step);
    haptics.tick();
    goToStep(to.recipeId, to.timer.step);
    router.replace({ pathname: '/recipes/cook', params: { id: to.recipeId } });
  };
  const finish = () => {
    haptics.success();
    router.replace({ pathname: '/recipes/used', params: { id: recipe.id } });
  };

  const dial = Math.min(uses.length > 0 ? 190 : 224, height * 0.27);
  const words = (seconds: number) =>
    seconds % 60 ? clockText(seconds) : t('recipes.minutes', { count: seconds / 60 });

  return (
    <View
      style={[
        styles.fill,
        { backgroundColor: tint.front, paddingTop: insets.top + spacing.xs, paddingBottom: insets.bottom + spacing.md },
      ]}
    >
      {focused && <StatusBar style="light" />}
      <View style={styles.bar}>
        <RoundButton icon="close" label={t('common.close')} onPress={goBack} color="#FFFFFF" />
        <Text style={[type.h3, styles.white, styles.name]} numberOfLines={1} accessibilityRole="header">
          {recipe.name}
        </Text>
        <View style={styles.awake} accessible accessibilityRole="image" accessibilityLabel={t('recipes.awake')}>
          <Ionicons name="sunny" size={22} color={SUN} />
        </View>
      </View>
      <View style={styles.bars}>
        {steps.map((_, i) => (
          <View
            key={i}
            style={[
              styles.barBit,
              { backgroundColor: i < step ? '#FFFFFF' : i === step ? SUN : 'rgba(255,255,255,0.28)' },
            ]}
          />
        ))}
      </View>

      <View style={styles.deck}>
        {!last && <View style={[styles.under, styles.lowest]} />}
        <View style={[styles.under, styles.lower]} />
        <Animated.View key={step} entering={(forward ? FadeInRight : FadeInLeft).duration(DURATION.enter)} style={styles.fill}>
          <PaperCard edge={tint.rim} style={styles.fill} inner={styles.fill}>
            <ScrollView contentContainerStyle={styles.stepCard} showsVerticalScrollIndicator={false}>
              <Text style={[type.h2, styles.leaf]}>{t('recipes.stepOf', { step: step + 1, total: steps.length })}</Text>
              <Text style={[styles.stepText, short && styles.stepShort]}>
                {bitsOf(here).map((bit, i) =>
                  bit.mark ? (
                    <Text key={i} style={styles.marker}>
                      {bit.text}
                    </Text>
                  ) : (
                    bit.text
                  ),
                )}
              </Text>
              {here.amounts && factor !== 1 && (
                <Text style={[type.sub, styles.faint]}>
                  {t('recipes.amountsFor', { servings: t('recipe.servings', { count: recipe.servings ?? 1 }) })}
                </Text>
              )}

              {uses.length > 0 && (
                <View style={dialled ? styles.uses : styles.usesTall}>
                  {uses.map(({ item, whole }, i) => {
                    const much = whole ? cookAmount(item, factor, amount) : null;
                    return (
                      <View key={i} style={dialled ? styles.use : [styles.useTall, short && styles.useShort]}>
                        <ItemEmoji
                          name={item.name}
                          category={recipeCategory(item, categorizeSync)}
                          size={dialled ? 28 : 34}
                        />
                        <Text style={[dialled ? type.sub : styles.useName, styles.print, styles.shrink]}>
                          {item.name}
                        </Text>
                        {much && <Text style={[dialled ? type.body : type.h3, styles.print]}>{much}</Text>}
                      </View>
                    );
                  })}
                </View>
              )}

              {dialled && (
                <View style={styles.dialBox}>
                  {here.timers.length > 1 && (
                    <View style={styles.times}>
                      {here.timers.map((timer, i) => {
                        const on = mine.find((x) => x.n === i);
                        return (
                          <Pressable
                            key={i}
                            onPress={() => {
                              haptics.tick();
                              setPicked({ step, n: i });
                            }}
                            accessibilityRole="button"
                            accessibilityState={{ selected: i === n }}
                            style={[styles.time, i === n && styles.timeOn]}
                          >
                            <Text style={styles.timeText}>
                              {on ? clockText((on.endsAt - now) / 1000) : words(timer.seconds)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                  <Pressable
                    onPress={press}
                    accessibilityRole="button"
                    accessibilityLabel={
                      rung
                        ? `${t('recipes.timeUp')}, ${t('recipes.ok')}`
                        : t(running ? 'recipes.timerStopName' : 'recipes.timerStartName', {
                            time: clockText(left),
                          })
                    }
                  >
                    <Dial size={dial} part={running ? left / running.seconds : 1}>
                      <Text
                        style={[
                          type.display,
                          styles.clock,
                          // "1:05:00" needs the room of seven, "5:00" of four.
                          { fontSize: dial * (left >= 3600 ? 0.19 : 0.25), lineHeight: dial * 0.27 },
                        ]}
                        maxFontSizeMultiplier={1}
                      >
                        {clockText(left)}
                      </Text>
                      <View style={styles.dialBtn}>
                        <Ionicons
                          name={rung ? 'checkmark' : running ? 'stop' : 'play'}
                          size={15}
                          color="#FFFFFF"
                        />
                        <Text style={styles.dialText} maxFontSizeMultiplier={1.2}>
                          {t(rung ? 'recipes.ok' : running ? 'recipes.timerStop' : 'recipes.timerStart')}
                        </Text>
                      </View>
                    </Dial>
                  </Pressable>
                </View>
              )}
            </ScrollView>
          </PaperCard>
        </Animated.View>
      </View>

      {elsewhere.length > 0 && (
        // Two of them at most push the step up; a third is a pull away.
        <ScrollView style={styles.others} contentContainerStyle={styles.othersIn} showsVerticalScrollIndicator={false}>
          {elsewhere.map((x) => (
            <Other
              key={`${x.recipeId}-${x.timer.step}-${x.timer.n}`}
              recipeId={x.recipeId}
              here={x.recipeId === recipe.id}
              step={x.timer.step}
              left={(x.timer.endsAt - now) / 1000}
              onPress={() => goTo(x)}
            />
          ))}
        </ScrollView>
      )}

      <View style={styles.nav}>
        {step > 0 && (
          <RoundButton
            icon="chevron-back"
            label={t('recipes.before')}
            onPress={() => move(step - 1)}
            color="#FFFFFF"
            background="rgba(255,255,255,0.18)"
          />
        )}
        <BigButton
          icon={last ? 'checkmark' : undefined}
          onPress={() => (last ? finish() : move(step + 1))}
          color="#FFFFFF"
          ink={tint.front}
          style={styles.fill}
        >
          {last ? t('recipes.done') : t('recipes.next')}
        </BigButton>
      </View>
    </View>
  );
}

/** A timer that belongs to another step, or to the other pan. */
function Other({
  recipeId,
  here,
  step,
  left,
  onPress,
}: {
  recipeId: string;
  here: boolean;
  step: number;
  left: number;
  onPress: () => void;
}) {
  const { t } = useLocale();
  const recipe = useRecipe(recipeId);
  const text = recipe?.steps?.[step]?.text ?? '';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.running}>
      <Ionicons name={left > 0 ? 'timer' : 'notifications'} size={20} color={NOTE_INK} />
      <Text style={[type.body, styles.grow, styles.noteInk]} numberOfLines={1}>
        {here ? `${step + 1}. ${shortOf(text)}` : (recipe?.name ?? '')}
      </Text>
      <Text style={[type.h3, styles.noteInk, styles.digits]}>{left > 0 ? clockText(left) : t('recipes.timeUp')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  white: { color: '#FFFFFF' },
  print: { color: PRINT },
  faint: { color: FAINT },
  leaf: { color: LEAF },
  noteInk: { color: NOTE_INK },
  digits: { fontVariant: ['tabular-nums'] },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.sm },
  name: { flex: 1, minWidth: 0, textAlign: 'center' },
  awake: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  bars: { flexDirection: 'row', gap: 5, paddingHorizontal: spacing.lg, marginTop: spacing.xs },
  barBit: { flex: 1, height: 6, borderRadius: 3 },
  deck: { flex: 1, marginHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.xl },
  // The steps to come, showing at the corners like the rest of a pile of cards.
  under: { ...StyleSheet.absoluteFill, borderRadius: radii.md },
  lowest: { transform: [{ rotate: '2.6deg' }], backgroundColor: '#D3DDCB' },
  lower: { transform: [{ rotate: '-1.7deg' }], backgroundColor: '#E8EEE2' },
  stepCard: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.lg, gap: spacing.md },
  stepText: { fontSize: 28, lineHeight: 38, fontWeight: '600', color: PRINT, letterSpacing: -0.3 },
  stepShort: { fontSize: 23, lineHeight: 30 },
  marker: { backgroundColor: 'rgba(255,201,60,0.55)', fontWeight: '700' },
  uses: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: spacing.lg,
    rowGap: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: RULE,
  },
  use: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  usesTall: { marginTop: 'auto' },
  useTall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: 62,
    borderTopWidth: 1,
    borderTopColor: RULE,
  },
  useShort: { minHeight: 50 },
  useName: { flex: 1, fontSize: 19, fontWeight: '500' },
  dialBox: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  times: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
  time: {
    minHeight: 44,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: RULE,
  },
  timeOn: { backgroundColor: NOTE, borderColor: NOTE },
  timeText: { fontSize: 15, fontWeight: '700', color: NOTE_INK, fontVariant: ['tabular-nums'] },
  clock: { color: PRINT, fontVariant: ['tabular-nums'] },
  dialBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: NOTE_INK,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    minHeight: 30,
    marginTop: 4,
  },
  dialText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  others: { flexGrow: 0, maxHeight: 112, marginBottom: spacing.md },
  othersIn: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  running: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    borderRadius: radii.pill,
    backgroundColor: YOLK,
    paddingHorizontal: spacing.lg,
  },
  nav: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg },
});
