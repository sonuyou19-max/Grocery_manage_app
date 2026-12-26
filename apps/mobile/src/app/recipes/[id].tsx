import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAskAi } from '@/components/ai-question';
import { EmptyState } from '@/components/empty-state';
import { GlassView } from '@/components/glass';
import { ItemEmoji } from '@/components/item-emoji';
import { ListPickerSheet } from '@/components/list-picker-sheet';
import { Pressable } from '@/components/pressable';
import { PressScale } from '@/components/press-scale';
import {
  BigButton,
  LEAF,
  Meta,
  NOTE,
  NOTE_INK,
  PaperCard,
  Pins,
  RecipePage,
  RoundButton,
  RULE,
  YOLK,
  type Icon,
} from '@/components/recipe-parts';
import { Sheet, SheetHandle, useSheetDismiss } from '@/components/sheet';
import { TextPromptModal } from '@/components/text-prompt-modal';
import { useToast } from '@/components/toast';
import { categorizeSync } from '@/lib/categorize';
import { haptics } from '@/lib/haptics';
import { dedupeByName, findEquivalent } from '@/lib/item-dup';
import { basketTint } from '@/lib/list-tint';
import { useGoBack } from '@/lib/navigate';
import { oneWord } from '@/lib/one-word';
import { usePlusRoute } from '@/lib/plus-route';
import { FAINT, PRINT } from '@/lib/receipt-paper';
import { recipeCategory, scaleQuantity, type ReviewRow } from '@/lib/recipe';
import { atHome, cookAmounts, factorFor, linesOf, pinsOf, siteOf, timeWords, type Recipe } from '@/lib/recipe-book';
import { clockText, endCooking, startCooking, useCooking } from '@/store/cooking';
import { useGroceries, type List } from '@/store/groceries';
import { HoldStill } from '@/store/hold-still';
import { useLocale } from '@/store/locale';
import { usePantryIntel } from '@/store/pantry-intel';
import { useRecipe, useRecipes } from '@/store/recipes';
import { radii, spacing, type, useScrollIndicator, useTheme } from '@/theme';

export default function RecipeScreen() {
  return (
    <HoldStill>
      <Found />
    </HoldStill>
  );
}

function Found() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const { t } = useLocale();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useRecipe(id);
  const { known } = useRecipes();
  if (recipe) return <Card key={recipe.id} recipe={recipe} />;
  return (
    <RecipePage onBack={goBack}>
      {known ? <EmptyState title={t('recipes.gone')} body="" /> : <ActivityIndicator color={colors.accent} />}
    </RecipePage>
  );
}

const MOST = 99;
const aisleOf = (row: ReviewRow) => recipeCategory(row, categorizeSync);
/** The list that has it waiting to be bought. */
const listWith = (lists: readonly List[], name: string): List | undefined =>
  lists.find((l) => findEquivalent(l.items.filter((it) => !it.checked), name));

/** One recipe: how many eat, what is missing, what to do. */
function Card({ recipe }: { recipe: Recipe }) {
  const goBack = useGoBack();
  const { colors, scheme } = useTheme();
  const { t, amount } = useLocale();
  const insets = useSafeAreaInsets();
  const scrollIndicator = useScrollIndicator();
  const { showToast } = useToast();
  const { ask, question } = useAskAi();
  const { openOrRedirect } = usePlusRoute();
  const { lists, addList, addOrReviveItem } = useGroceries();
  const { stats } = usePantryIntel();
  const { reading, readSteps, renameRecipe, deleteRecipe, restoreRecipe } = useRecipes();
  const cooking = useCooking(recipe.id);

  const [servings, setServings] = useState(cooking?.servings ?? recipe.servings);
  /** Rows taken off the note: it is there after all. */
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);

  const factor = factorFor(recipe, servings);
  const { buy, home } = useMemo(() => atHome(recipe, stats, Date.now()), [recipe, stats]);
  const listed = buy.flatMap((row) => {
    const list = listWith(lists, row.name);
    return list ? [{ row, list }] : [];
  });
  const open = buy.filter((row) => !listed.some((l) => l.row === row));
  const chosen = open.filter((row) => !off.has(row.key));
  const onOne = listed.length > 0 && listed.every((l) => l.list.id === listed[0].list.id) ? listed[0].list : null;

  const site = siteOf(recipe.sourceUrl);
  const steps = recipe.steps;
  const busy = reading.has(recipe.id);
  const edge = basketTint(recipe.id, scheme).rim;

  const stoveAmount = (row: ReviewRow) => cookAmounts(linesOf(recipe, row.key), factor, amount);
  // A teaspoon is nothing to buy by. It does say whether the jar at home will do.
  const shelfAmount = (row: ReviewRow) =>
    row.quantity == null ? stoveAmount(row) : amount(scaleQuantity(row.quantity, row.unit, factor), row.unit);

  const put = (listId: string, listName: string) => {
    haptics.success();
    // One render, so it cannot see its own inserts. See lib/item-dup.
    const rows = dedupeByName(chosen, (row) => row.name);
    for (const row of rows) {
      addOrReviveItem(listId, {
        name: row.name,
        category: aisleOf(row),
        quantity: row.quantity == null ? null : scaleQuantity(row.quantity, row.unit, factor),
        unit: row.unit,
      });
    }
    showToast(t('recipe.added', { count: rows.length, list: listName }));
  };
  const putSomewhere = () => {
    if (lists.length > 1) return setPicking(true);
    if (lists.length === 1) return put(lists[0].id, lists[0].name);
    put(addList(recipe.name, undefined, { recipeId: recipe.id, servings }), recipe.name);
  };

  const cook = (step?: number) => {
    haptics.tick();
    startCooking(recipe.id, servings, step);
    router.push({ pathname: '/recipes/cook', params: { id: recipe.id } });
  };
  const openSite = () => {
    if (recipe.sourceUrl) void Linking.openURL(recipe.sourceUrl).catch(() => {});
  };
  const again = () =>
    openOrRedirect(() =>
      ask(() => {
        void readSteps(recipe.id).then((how) => {
          if (how === 'none') showToast(t('recipes.againNone'));
          else if (how === 'busy') showToast(t('recipe.error.busy'));
          else if (how === 'unreachable') showToast(t('recipes.againClosed'));
        });
      }),
    );
  const remove = () => {
    deleteRecipe(recipe.id);
    endCooking(recipe.id);
    showToast(t('recipes.deleted', { name: recipe.name }), {
      label: t('common.undo'),
      onPress: () => restoreRecipe(recipe),
    });
    goBack();
  };

  const footer = steps ? (
    <BigButton icon="flame" onPress={() => cook()} color={colors.accent} ink={colors.accentInk}>
      {cooking ? t('recipes.resume', { step: cooking.step + 1 }) : t('recipes.start')}
    </BigButton>
  ) : site ? (
    <BigButton icon="open-outline" onPress={openSite} color={colors.accent} ink={colors.accentInk}>
      {t('recipes.open')}
    </BigButton>
  ) : null;

  return (
    <RecipePage
      onBack={goBack}
      bar={
        <>
          <View style={styles.fill} />
          <RoundButton
            icon="ellipsis-horizontal"
            label={t('recipes.more')}
            onPress={() => setMenu(true)}
            color={colors.ink}
          />
        </>
      }
      footer={footer}
      paper
    >
      <ScrollView
        {...scrollIndicator}
        style={styles.fill}
        contentContainerStyle={[styles.page, { paddingBottom: footer ? 0 : insets.bottom + spacing.xl }]}
      >
        <View style={styles.pinned}>
          <PaperCard edge={edge} inner={styles.card}>
            <Text style={[type.display, styles.title]} accessibilityRole="header" {...oneWord(recipe.name)}>
              {recipe.name}
            </Text>
            <View style={styles.metas}>
              {recipe.minutes != null && (
                <Meta icon="time-outline" size={15}>
                  {timeWords(recipe.minutes, t)}
                </Meta>
              )}
              {steps && (
                <Meta icon="list-outline" size={15}>
                  {t('recipes.steps', { count: steps.length })}
                </Meta>
              )}
              {site && (
                <Meta icon="link-outline" size={15}>
                  {site}
                </Meta>
              )}
            </View>

            {/* Nothing to scale from when the recipe never said for how many. */}
            {servings != null && (
              <View style={styles.servings}>
                <Stepper icon="remove" label={t('recipe.fewer')} off={servings <= 1} onPress={() => setServings(servings - 1)} />
                <View style={styles.eaters}>
                  <Plates n={servings} />
                  <Text style={[type.body, styles.print]}>{t('recipe.servings', { count: servings })}</Text>
                </View>
                <Stepper icon="add" label={t('recipe.more')} off={servings >= MOST} onPress={() => setServings(servings + 1)} />
              </View>
            )}

            {buy.length > 0 && (
              <View style={styles.note}>
                {open.length > 0 && (
                  <>
                    <Text style={[type.h3, styles.noteInk]} accessibilityRole="header">
                      {t('recipes.toBuy')}
                    </Text>
                    {open.map((row) => {
                      const on = !off.has(row.key);
                      return (
                        <Pressable
                          key={row.key}
                          onPress={() => {
                            haptics.tick();
                            setOff((was) => {
                              const next = new Set(was);
                              if (!next.delete(row.key)) next.add(row.key);
                              return next;
                            });
                          }}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: on }}
                          accessibilityLabel={t('recipes.skip', { name: row.name })}
                          style={styles.noteRow}
                        >
                          <NoteLine row={row} amount={shelfAmount(row)} dim={!on} />
                          <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={NOTE_INK} />
                        </Pressable>
                      );
                    })}
                    {(chosen.length > 0 || listed.length === 0) && (
                      <PressScale
                        onPress={putSomewhere}
                        disabled={chosen.length === 0}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: chosen.length === 0 }}
                        style={[styles.noteBtn, chosen.length === 0 && styles.noteBtnOff]}
                      >
                        <Ionicons name="add" size={19} color={YOLK} />
                        <Text style={[type.body, styles.noteBtnText]}>
                          {chosen.length === 0 ? t('recipe.nothingChosen') : t('recipes.put', { count: chosen.length })}
                        </Text>
                      </PressScale>
                    )}
                  </>
                )}
                {listed.length > 0 && (
                  <>
                    <Text
                      style={[type.h3, styles.noteInk, open.length > 0 && styles.noteSecond]}
                      accessibilityRole="header"
                    >
                      {onOne ? t('recipes.on', { list: onOne.name }) : t('recipes.onLists')}
                    </Text>
                    {listed.map(({ row }) => (
                      <View key={row.key} style={styles.noteRow}>
                        <NoteLine row={row} amount={shelfAmount(row)} />
                        <Ionicons name="checkmark" size={20} color={NOTE_INK} />
                      </View>
                    ))}
                  </>
                )}
              </View>
            )}

            {home.length > 0 && (
              <>
                <Text style={[type.h2, styles.section]} accessibilityRole="header">
                  {t('recipes.atHome', { count: home.length, total: home.length + buy.length })}
                </Text>
                {home.map((row, i) => {
                  const much = stoveAmount(row);
                  return (
                    <View key={row.key} style={[styles.line, i === 0 && styles.first]}>
                      <ItemEmoji name={row.name} category={aisleOf(row)} size={24} />
                      <Text style={[type.body, styles.grow, styles.medium, styles.print]}>{row.name}</Text>
                      {much && <Text style={[type.sub, styles.faint]}>{much}</Text>}
                      <Ionicons name="checkmark-circle" size={20} color={LEAF} />
                    </View>
                  );
                })}
              </>
            )}
          </PaperCard>
          <Pins slugs={pinsOf(recipe)} size={64} style={styles.pins} />
        </View>

        <PaperCard edge={edge} inner={styles.card}>
          {steps ? (
            <>
              <Text style={[type.h2, styles.section, styles.top]} accessibilityRole="header">
                {t('recipes.steps', { count: steps.length })}
              </Text>
              {factor !== 1 && steps.some((s) => s.amounts) && (
                <Text style={[type.sub, styles.faint, styles.after]}>
                  {t('recipes.amountsFor', { servings: t('recipe.servings', { count: recipe.servings ?? 1 }) })}
                </Text>
              )}
              {steps.map((step, i) => (
                <Pressable
                  key={i}
                  onPress={() => cook(i)}
                  accessibilityRole="button"
                  style={[styles.stepRow, i === 0 && styles.first]}
                >
                  <Text style={styles.number}>{i + 1}</Text>
                  <View style={styles.stepText}>
                    <Text style={styles.para}>{step.text}</Text>
                    {step.timers.length > 0 && (
                      <View style={styles.pills}>
                        {step.timers.map((timer, n) => (
                          <View key={n} style={styles.pill}>
                            <Ionicons name="timer-outline" size={16} color={NOTE_INK} />
                            <Text style={styles.pillText}>
                              {timer.seconds % 60
                                ? clockText(timer.seconds)
                                : timeWords(timer.seconds / 60, t)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                </Pressable>
              ))}
              {site && (
                <View style={styles.source}>
                  {!recipe.ownWords && (
                    <Text style={[type.sub, styles.faint]}>{t('recipes.aiShort', { site })}</Text>
                  )}
                  <Pressable
                    onPress={openSite}
                    accessibilityRole="link"
                    accessibilityLabel={t('recipes.original')}
                    style={styles.link}
                  >
                    <Meta icon="open-outline" color={LEAF} size={15}>
                      {t('recipes.original')}
                    </Meta>
                  </Pressable>
                </View>
              )}
            </>
          ) : busy ? (
            <View style={styles.reading}>
              <ActivityIndicator color={LEAF} />
              <Text style={[styles.para, styles.grow]}>{t('recipes.reading', { site: site ?? '' })}</Text>
            </View>
          ) : site ? (
            <>
              <Text style={[type.h2, styles.section, styles.top]} accessibilityRole="header">
                {t('recipes.noStepsTitle')}
              </Text>
              <Text style={styles.para}>{t('recipes.noStepsBody', { site })}</Text>
              <Pressable
                onPress={again}
                accessibilityRole="button"
                accessibilityLabel={t('recipes.again')}
                style={styles.link}
              >
                <Meta icon="refresh" color={LEAF} size={15}>
                  {t('recipes.again')}
                </Meta>
              </Pressable>
            </>
          ) : (
            <Text style={[styles.para, styles.top]}>{t('recipes.noStepsText')}</Text>
          )}
        </PaperCard>
      </ScrollView>

      <Sheet visible={menu} onClose={() => setMenu(false)} scrim gutter={0} motion="slide">
        <Menu onRename={() => setRenaming(true)} onDelete={remove} />
      </Sheet>
      <TextPromptModal
        visible={renaming}
        title={t('recipes.renameTitle')}
        placeholder={t('recipes.namePlaceholder')}
        confirmLabel={t('common.save')}
        initialValue={recipe.name}
        onCancel={() => setRenaming(false)}
        onSubmit={(name) => {
          renameRecipe(recipe.id, name);
          setRenaming(false);
        }}
      />
      <ListPickerSheet
        visible={picking}
        title={t('lists.addTheseTo')}
        items={chosen.map((row) => ({ display: row.name, category: aisleOf(row) }))}
        recipe={{ name: recipe.name, recipeId: recipe.id, servings }}
        onCancel={() => setPicking(false)}
        onPick={(listId, listName) => {
          setPicking(false);
          put(listId, listName);
        }}
      />
      {question}
    </RecipePage>
  );
}

function NoteLine({ row, amount, dim = false }: { row: ReviewRow; amount: string | null; dim?: boolean }) {
  return (
    <View style={[styles.noteLine, dim && styles.dim]}>
      <ItemEmoji name={row.name} category={aisleOf(row)} size={25} />
      <Text style={[type.body, styles.grow, styles.noteInk]}>{row.name}</Text>
      {amount && <Text style={[type.sub, styles.noteInk]}>{amount}</Text>}
    </View>
  );
}

function Stepper({ icon, label, off, onPress }: { icon: Icon; label: string; off: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        haptics.tick();
        onPress();
      }}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      style={[styles.stepper, off && styles.dim]}
    >
      <Ionicons name={icon} size={22} color={LEAF} />
    </Pressable>
  );
}

/** A place laid for everybody, up to the six a card has room for. */
function Plates({ n }: { n: number }) {
  return (
    <View style={styles.plates}>
      {Array.from({ length: Math.min(n, 6) }, (_, i) => (
        <View key={i} style={styles.plate}>
          <View style={styles.plateIn} />
        </View>
      ))}
    </View>
  );
}

/** Inside the Sheet, so that what comes next waits until it has gone. */
function Menu({ onRename, onDelete }: { onRename: () => void; onDelete: () => void }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const dismiss = useSheetDismiss();
  const insets = useSafeAreaInsets();
  const row = (icon: Icon, label: string, then: () => void) => (
    <Pressable onPress={() => dismiss(then)} accessibilityRole="button" style={styles.menuRow}>
      <Ionicons name={icon} size={22} color={colors.accent} />
      <Text style={[type.body, styles.grow, { color: colors.ink }]}>{label}</Text>
    </Pressable>
  );
  return (
    <GlassView
      over="content"
      radius={radii.lg}
      style={[styles.menu, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}
    >
      <SheetHandle />
      {row('pencil-outline', t('recipes.rename'), onRename)}
      {row('trash-outline', t('recipes.delete'), onDelete)}
    </GlassView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1, minWidth: 0 },
  medium: { fontWeight: '500' },
  print: { color: PRINT },
  faint: { color: FAINT },
  dim: { opacity: 0.45 },
  page: { gap: spacing.lg },
  pinned: { paddingTop: 34 },
  pins: { right: spacing.lg },
  card: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  title: { color: PRINT, marginTop: 38, marginBottom: spacing.sm },
  metas: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, columnGap: spacing.lg },
  servings: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.lg },
  stepper: {
    width: 48,
    height: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: RULE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eaters: { alignItems: 'center', gap: 4 },
  plates: { flexDirection: 'row', gap: 3 },
  plate: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: FAINT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plateIn: { width: 8, height: 8, borderRadius: 4, borderWidth: 1, borderColor: FAINT },
  note: {
    backgroundColor: NOTE,
    borderRadius: 6,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    gap: 2,
    marginTop: spacing.xl,
    transform: [{ rotate: '-1deg' }],
    boxShadow: '0 4px 9px rgba(58,42,0,0.16)',
  },
  noteInk: { color: NOTE_INK },
  noteSecond: { marginTop: spacing.md },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  noteLine: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  noteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    borderRadius: radii.pill,
    backgroundColor: NOTE_INK,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  noteBtnOff: { opacity: 0.5 },
  noteBtnText: { color: '#FFFFFF', flexShrink: 1 },
  section: { color: PRINT, marginTop: spacing.xl, marginBottom: spacing.xs },
  top: { marginTop: spacing.lg },
  after: { marginBottom: spacing.sm },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
    borderTopWidth: 1,
    borderTopColor: RULE,
  },
  first: { borderTopWidth: 0 },
  stepRow: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: RULE,
  },
  number: { ...type.h2, color: LEAF, minWidth: 22, textAlign: 'center' },
  stepText: { flex: 1, minWidth: 0, gap: 6 },
  para: { fontSize: 17, lineHeight: 24, color: PRINT },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: NOTE,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    minHeight: 28,
  },
  pillText: { fontSize: 14, fontWeight: '700', color: NOTE_INK },
  source: { borderTopWidth: 1, borderTopColor: RULE, paddingTop: spacing.md },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  reading: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: spacing.lg },
  menu: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
});
