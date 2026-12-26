import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInRight, FadeInLeft, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AisleSign } from '@/components/aisle-sign';
import { Basket, HERO_GLYPH } from '@/components/basket';
import { GlassJar } from '@/components/glass-jar';
import { ItemEmoji } from '@/components/item-emoji';
import { Pressable } from '@/components/pressable';
import { PressScale } from '@/components/press-scale';
import { PriceTag } from '@/components/price-tag';
import { Screen } from '@/components/screen';
import { TickBox } from '@/components/tick-box';
import { BASKETS } from '@/lib/list-tint';
import { FAINT, PRINT } from '@/lib/receipt-paper';
import { radii, spacing, type, useTheme } from '@/theme';

import { amountFor, GRATIN, RECIPES, SOUP, STEPS, type Ingredient, type Recipe } from './data';
import { BigButton, Dial, LEAF, Marked, Meta, Page, PaperCard, Pins, RoundButton, RULE, SmallCard, TabBar } from './parts';

type Say = (text: string) => void;
export type Go = (screen: string, extra?: { recipe?: string; step?: number }) => void;
const TILTS = [-1.4, 1.1, -0.6, 1.3, -1, 0.8];
const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (s: number) => `${Math.floor(s / 60)}:${pad(s % 60)}`;

/** The Lists tab, with the recipe cards on top. */
export function Lists({ go, say }: { go: Go; say: Say }) {
  const { colors, scheme } = useTheme();
  const { width } = useWindowDimensions();
  const [tint, blue] = BASKETS[scheme];
  const pile = [['Bread', 'bakery'], ['Bananas', 'fruit_veg'], ['Milk', 'dairy_eggs'], ['Coffee', 'drinks'], ['Eggs', 'dairy_eggs'], ['Apples', 'fruit_veg'], ['Butter', 'dairy_eggs']] as const;
  const content = width - spacing.lg * 2;
  return (
    <View style={s.fill}>
      <Screen
        eyebrow="Good evening"
        title="Alex"
        subtitle={<Meta icon="home-outline" color={colors.muted}>Our home</Meta>}
        headerAction={
          <View style={[s.wallet, { backgroundColor: colors.accentSoft, borderColor: colors.line }]}>
            <Ionicons name="card-outline" size={22} color={colors.accent} />
          </View>
        }
      >
        <View style={s.head}>
          <Text style={[type.h2, s.fill, { color: colors.ink }]}>My recipes</Text>
          <Pressable onPress={() => go('all')} accessibilityRole="button" hitSlop={8} style={s.link}>
            <Text style={[type.body, { color: colors.accent }]}>See all</Text>
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.strip} contentContainerStyle={s.stripIn}>
          {RECIPES.slice(0, 4).map((r, i) => (
            <SmallCard key={r.id} recipe={r} width={156} tilt={TILTS[i]} onPress={() => go('recipe', { recipe: r.id })} />
          ))}
        </ScrollView>
        <View style={s.head}>
          <Text style={[type.h2, s.fill, { color: colors.ink }]}>Your lists</Text>
          <Text style={[type.body, { color: colors.accent }]}>Edit</Text>
        </View>
        <Pressable onPress={() => say('This list stays as it is today')} accessibilityRole="button" dim={false}>
          <Basket items={pile.map(([name, category]) => ({ key: name, name, category }))} tint={tint} width={content} size={HERO_GLYPH}>
            <View style={s.basketFront}>
              <View style={s.row}>
                <View style={s.fill}>
                  <Text style={[type.h1, s.white]}>Weekly shop</Text>
                  <Text style={[type.sub, s.white, s.medium]}>7 to buy</Text>
                </View>
                <View style={s.tag}><PriceTag cents={1840} size={25} /></View>
              </View>
              <View style={s.start}>
                <Ionicons name="basket" size={20} color={tint.front} />
                <Text style={[type.body, { color: tint.front }]}>Start shopping</Text>
              </View>
            </View>
          </Basket>
        </Pressable>
        <Pressable onPress={() => go('list')} accessibilityRole="button" dim={false} style={{ marginTop: spacing.sm }}>
          <Basket items={[SOUP[0], SOUP[1]].map((it) => ({ key: it.key, name: it.name, category: it.category }))} tint={blue} width={(content - spacing.md) / 2} size={25}>
            <View style={s.basketSmall}>
              <Text style={[type.h2, s.white]}>Chicken noodle soup</Text>
              <Text style={[type.sub, s.white, s.medium]}>All bought</Text>
            </View>
          </Basket>
        </Pressable>
      </Screen>
      <TabBar />
    </View>
  );
}

/** Every saved recipe. */
export function All({ go, back, say }: { go: Go; back: () => void; say: Say }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [homeOnly, setHomeOnly] = useState(false);
  const shown = RECIPES.filter((r) => !homeOnly || r.missing === 0);
  const w = (width - spacing.lg * 2 - spacing.md) / 2;
  return (
    <Page onBack={back} action={<RoundButton icon="search" label="Search" onPress={() => say('Search comes with the real one')} color={colors.accent} />}
      footer={<BigButton icon="clipboard-outline" onPress={() => say('Opens today’s recipe import')} color={colors.accent} ink={colors.accentInk}>Add a recipe</BigButton>}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + 110 }}>
        <Text style={[type.display, { color: colors.ink }]}>My recipes</Text>
        <View style={[s.wrapRow, { marginTop: spacing.md, marginBottom: spacing.lg }]}>
          {[`All ${RECIPES.length}`, 'All at home'].map((label, i) => {
            const on = homeOnly === (i === 1);
            return (
              <Pressable key={label} onPress={() => setHomeOnly(i === 1)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[s.chip, { backgroundColor: on ? colors.ink : colors.surface }]}>
                {i === 1 && <Ionicons name="checkmark-circle" size={17} color={on ? colors.bg : colors.accent} />}
                <Text style={[type.sub, { fontWeight: '600', color: on ? colors.bg : colors.ink }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={s.grid}>
          {shown.map((r, i) => (
            <SmallCard key={r.id} recipe={r} width={w} big tilt={TILTS[i] * 0.6} onPress={() => go('recipe', { recipe: r.id })} />
          ))}
        </View>
      </ScrollView>
    </Page>
  );
}

function Plates({ n }: { n: number }) {
  return (
    <View style={s.plates}>
      {Array.from({ length: Math.min(n, 6) }, (_, i) => (
        <View key={i} style={s.plate}><View style={s.plateIn} /></View>
      ))}
    </View>
  );
}

/** The card itself: how many eat, what is missing, what to do. */
export function Card({ recipe, go, back, say, scrolled }: { recipe: Recipe; go: Go; back: () => void; say: Say; scrolled: boolean }) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const [servings, setServings] = useState(recipe.servings);
  const [listed, setListed] = useState(false);
  const linkOnly = recipe.steps === 0;
  const things: Ingredient[] = linkOnly ? GRATIN : SOUP;
  const missing = things.filter((it) => !it.home);
  const home = things.filter((it) => it.home);
  const amount = (it: Ingredient) => amountFor(it, recipe.servings, servings);
  const edge = BASKETS[scheme][recipe.tint].rim;
  return (
    <Page
      onBack={back}
      action={<RoundButton icon="ellipsis-horizontal" label="More" onPress={() => say('Rename or delete')} color={colors.ink} />}
      footer={
        linkOnly ? (
          <BigButton icon="open-outline" onPress={() => say(`Opens ${recipe.site}`)} color={colors.accent} ink={colors.accentInk}>Open the recipe</BigButton>
        ) : (
          <BigButton icon="flame" onPress={() => go('cook', { step: 0 })} color={colors.accent} ink={colors.accentInk}>Start cooking</BigButton>
        )
      }
    >
      <ScrollView
        ref={(node) => { if (scrolled) setTimeout(() => node?.scrollTo({ y: 548, animated: false }), 60); }}
        contentContainerStyle={{ paddingHorizontal: spacing.md, paddingBottom: insets.bottom + 100 }}
      >
        <View style={{ paddingTop: 34 }}>
          <PaperCard edge={edge} inner={s.card}>
            <Text style={[type.display, s.title]}>{recipe.name}</Text>
            <View style={[s.wrapRow, { columnGap: spacing.lg }]}>
              <Meta icon="time-outline" size={15}>{recipe.minutes} min</Meta>
              {!linkOnly && <Meta icon="list-outline" size={15}>{recipe.steps} steps</Meta>}
              {recipe.site && <Meta icon="link-outline" size={15}>{recipe.site}</Meta>}
            </View>

            <View style={s.servings}>
              <Pressable onPress={() => setServings((n) => Math.max(1, n - 1))} accessibilityRole="button" accessibilityLabel="Fewer servings" style={s.step}>
                <Ionicons name="remove" size={22} color={LEAF} />
              </Pressable>
              <View style={s.middle}>
                <Plates n={servings} />
                <Text style={[type.body, { color: PRINT }]}>{servings} {servings === 1 ? 'serving' : 'servings'}</Text>
              </View>
              <Pressable onPress={() => setServings((n) => Math.min(12, n + 1))} accessibilityRole="button" accessibilityLabel="More servings" style={s.step}>
                <Ionicons name="add" size={22} color={LEAF} />
              </Pressable>
            </View>

            <View style={s.note}>
              <Text style={[type.h3, { color: '#1B1A0E' }]}>{listed ? 'On your list' : 'Still to buy'}</Text>
              {missing.map((it) => (
                <View key={it.key} style={s.noteRow}>
                  <ItemEmoji name={it.name} category={it.category} size={25} />
                  <Text style={[type.body, s.fill, { color: '#1B1A0E' }]}>{it.name}</Text>
                  <Text style={[type.sub, { color: '#1B1A0E' }]}>{amount(it)}</Text>
                </View>
              ))}
              <PressScale onPress={() => { setListed(true); say('Added to Weekly shop'); }} accessibilityRole="button" style={[s.noteBtn, listed && { backgroundColor: 'transparent' }]}>
                <Ionicons name={listed ? 'checkmark' : 'add'} size={19} color={listed ? '#1B1A0E' : '#FFC93C'} />
                <Text style={[type.body, { color: listed ? '#1B1A0E' : '#FFFFFF' }]}>{listed ? 'Added to Weekly shop' : missing.length === 1 ? 'Put it on a list' : `Put both on a list`}</Text>
              </PressScale>
            </View>

            <Text style={[type.h2, s.section]}>{home.length} of {things.length} at home</Text>
            {home.map((it, i) => (
              <View key={it.key} style={[s.line, i === 0 && { borderTopWidth: 0 }]}>
                <ItemEmoji name={it.name} category={it.category} size={24} />
                <Text style={[type.body, s.fill, s.medium, { color: PRINT }]}>{it.name}</Text>
                <Text style={[type.sub, { color: FAINT }]}>{amount(it)}</Text>
                <Ionicons name="checkmark-circle" size={20} color={LEAF} />
              </View>
            ))}
          </PaperCard>
          <Pins slugs={recipe.pins} size={64} style={{ right: spacing.lg }} />
        </View>

        <PaperCard edge={edge} style={{ marginTop: spacing.lg }} inner={s.card}>
          {linkOnly ? (
            <>
              <Text style={[type.h2, s.section, { marginTop: spacing.lg }]}>The steps are on the website</Text>
              <Text style={[s.para, { marginBottom: spacing.lg }]}>Korb could not read them safely, so it does not guess. The ingredients are saved here, and the recipe opens on {recipe.site}.</Text>
            </>
          ) : (
            <>
              <Text style={[type.h2, s.section, { marginTop: spacing.lg }]}>{STEPS.length} steps</Text>
              {STEPS.map((step, i) => (
                <Pressable key={step.text} onPress={() => go('cook', { step: i })} accessibilityRole="button" style={[s.stepRow, i === 0 && { borderTopWidth: 0 }]}>
                  <Text style={s.number}>{i + 1}</Text>
                  <View style={[s.fill, { gap: 6 }]}>
                    <Text style={s.para}>{step.text.replaceAll('*', '')}</Text>
                    {step.timer && (
                      <View style={s.timerPill}>
                        <Ionicons name="timer-outline" size={16} color="#1B1A0E" />
                        <Text style={s.timerText}>{step.timer.minutes} min</Text>
                      </View>
                    )}
                  </View>
                </Pressable>
              ))}
              {recipe.site && (
                <View style={s.source}>
                  <Text style={[type.sub, { color: FAINT }]}>AI shortened these steps from {recipe.site}.</Text>
                  <Meta icon="open-outline" color={LEAF} size={15}>See original</Meta>
                </View>
              )}
            </>
          )}
        </PaperCard>
      </ScrollView>
    </Page>
  );
}

export interface Timer { step: number; left: number; total: number; label: string }

/** One step at a time, big enough to read from the other side of the kitchen. */
export function Cook({ step, setStep, timers, start, stop, go, back }: {
  step: number; setStep: (n: number) => void; timers: Timer[]; start: (step: number) => void; stop: (step: number) => void; go: Go; back: () => void;
}) {
  const { scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [forward, setForward] = useState(true);
  const tint = BASKETS[scheme][0];
  const now = STEPS[step];
  const mine = timers.find((t) => t.step === step);
  const others = timers.filter((t) => t.step !== step);
  const last = step === STEPS.length - 1;
  const move = (n: number) => { setForward(n > step); setStep(n); };
  const dial = Math.min(now.uses ? 190 : 224, height * 0.27);
  return (
    <View style={[s.fill, { backgroundColor: tint.front, paddingTop: insets.top + spacing.xs, paddingBottom: insets.bottom + spacing.md }]}>
      <View style={[s.row, { alignItems: 'center', paddingHorizontal: spacing.sm }]}>
        <RoundButton icon="close" label="Stop cooking" onPress={back} color="#FFFFFF" />
        <Text style={[type.h3, s.white, s.fill, { textAlign: 'center' }]} numberOfLines={1}>Chicken noodle soup</Text>
        <View style={s.awake} accessibilityLabel="Screen stays on">
          <Ionicons name="sunny" size={22} color="#FFC93C" />
        </View>
      </View>
      <View style={s.bars}>
        {STEPS.map((_, i) => (
          <View key={i} style={[s.barBit, { backgroundColor: i < step ? '#FFFFFF' : i === step ? '#FFC93C' : 'rgba(255,255,255,0.28)' }]} />
        ))}
      </View>

      <View style={s.deck}>
        {!last && <View style={[s.under, { transform: [{ rotate: '2.6deg' }], backgroundColor: '#D3DDCB' }]} />}
        <View style={[s.under, { transform: [{ rotate: '-1.7deg' }], backgroundColor: '#E8EEE2' }]} />
        <Animated.View key={step} entering={(forward ? FadeInRight : FadeInLeft).duration(220)} style={s.fill}>
          <PaperCard edge={tint.rim} style={s.fill}>
            <ScrollView contentContainerStyle={s.stepCard} showsVerticalScrollIndicator={false}>
              <Text style={[type.h2, { color: LEAF }]}>Step {step + 1} of {STEPS.length}</Text>
              <Marked style={[s.stepText, height < 700 && s.stepShort]}>{now.text}</Marked>
              {now.uses && (
                <View style={now.timer ? s.uses : s.usesTall}>
                  {now.uses.map((key) => {
                    const it = SOUP.find((x) => x.key === key)!;
                    return (
                      <View key={key} style={now.timer ? s.use : [s.useTall, height < 700 && s.useShort]}>
                        <ItemEmoji name={it.name} category={it.category} size={34} />
                        <Text style={[now.timer ? type.sub : s.useName, { color: PRINT }]} numberOfLines={1}>{it.name}</Text>
                        <Text style={[now.timer ? type.body : type.h3, { color: PRINT }]}>{amountFor(it, 2, 2)}</Text>
                      </View>
                    );
                  })}
                </View>
              )}
              {now.timer && (
                <View style={s.dialBox}>
                  <Pressable onPress={() => (mine ? stop(step) : start(step))} accessibilityRole="button" accessibilityLabel={mine ? 'Stop the timer' : 'Start the timer'}>
                    <Dial size={dial} part={mine ? mine.left / mine.total : 1}>
                      <Text style={[type.display, { color: PRINT, fontSize: dial * 0.25, lineHeight: dial * 0.27, fontVariant: ['tabular-nums'] }]}>{clock(mine ? mine.left : now.timer.minutes * 60)}</Text>
                      <View style={s.dialBtn}>
                        <Ionicons name={mine ? 'stop' : 'play'} size={15} color="#FFFFFF" />
                        <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>{mine ? 'Stop' : 'Start'}</Text>
                      </View>
                    </Dial>
                  </Pressable>
                </View>
              )}
            </ScrollView>
          </PaperCard>
        </Animated.View>
      </View>

      {others.map((t) => (
        <Pressable key={t.step} onPress={() => move(t.step)} accessibilityRole="button" style={s.running}>
          <Ionicons name="timer" size={20} color="#1B1A0E" />
          <Text style={[type.body, s.fill, { color: '#1B1A0E' }]}>{t.label}</Text>
          <Text style={[type.h3, { color: '#1B1A0E', fontVariant: ['tabular-nums'] }]}>{clock(t.left)}</Text>
        </Pressable>
      ))}

      <View style={s.nav}>
        <RoundButton icon="chevron-back" label="Step back" onPress={() => (step ? move(step - 1) : back())} color="#FFFFFF" background="rgba(255,255,255,0.18)" />
        <BigButton icon={last ? 'checkmark' : undefined} onPress={() => (last ? go('used') : move(step + 1))} color="#FFFFFF" ink={tint.front} style={s.fill}>{last ? 'Done, let’s eat' : 'Next step'}</BigButton>
      </View>
    </View>
  );
}

function Jar({ it, w, empty, onPress }: { it: Ingredient; w: number; empty: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const drain = useSharedValue(empty ? 1 : 0);
  useEffect(() => { drain.value = withTiming(empty ? 1 : 0, { duration: 520 }); }, [drain, empty]);
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: empty }} accessibilityLabel={`${it.name}, used up`} style={{ width: w, alignItems: 'center' }}>
      <GlassJar category={it.category} w={w * 0.82} h={w * 0.86} lid={11} from={0.82} to={0.06} drain={drain}>
        <View style={{ opacity: empty ? 0.32 : 1 }}><ItemEmoji name={it.name} category={it.category} size={w * 0.36} /></View>
      </GlassJar>
      <Text style={[type.sub, { color: colors.ink, fontWeight: '600', marginTop: 6 }]} numberOfLines={1}>{it.name}</Text>
      <Text style={[type.sub, { color: empty ? colors.warn : colors.muted, fontWeight: empty ? '700' : '400' }]}>{empty ? 'Used up' : 'Some left'}</Text>
    </Pressable>
  );
}

/** What the meal did to the pantry. */
export function Used({ go, back, say }: { go: Go; back: () => void; say: Say }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [empty, setEmpty] = useState(() => new Set(SOUP.filter((it) => it.empties).map((it) => it.key)));
  const [buy, setBuy] = useState(true);
  const w = (width - spacing.lg * 2 - spacing.sm * 2) / 3;
  const flip = (key: string) => setEmpty((was) => { const next = new Set(was); if (!next.delete(key)) next.add(key); return next; });
  return (
    <Page onBack={back} footer={<BigButton onPress={() => { go('lists'); say('Pantry is up to date'); }} color={colors.accent} ink={colors.accentInk}>Save</BigButton>}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + 116 }}>
        <Text style={[type.display, { color: colors.ink }]}>Enjoy your soup!</Text>
        <Text style={[type.bodyRegular, { color: colors.muted, marginTop: 4, marginBottom: spacing.lg }]}>Tap a jar if it is empty now.</Text>
        <View style={[s.wrapRow, { columnGap: spacing.sm, rowGap: spacing.lg }]}>
          {SOUP.map((it) => <Jar key={it.key} it={it} w={w} empty={empty.has(it.key)} onPress={() => flip(it.key)} />)}
        </View>
        {empty.size > 0 && (
          <Pressable onPress={() => setBuy((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: buy }} style={[s.buyRow, { backgroundColor: colors.surface }]}>
            <TickBox on={buy} size={28} />
            <Text style={[type.body, s.fill, { color: colors.ink }]}>Add {empty.size === 1 ? 'it' : `all ${empty.size}`} to Weekly shop</Text>
          </Pressable>
        )}
      </ScrollView>
    </Page>
  );
}

/** A list that came from a recipe, once everything is bought. */
export function RecipeList({ go, back }: { go: Go; back: () => void }) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const tint = BASKETS[scheme][1];
  const rows = [SOUP[0], SOUP[1]];
  return (
    <View style={[s.fill, { backgroundColor: colors.bg }]}>
      <View style={[s.hero, { backgroundColor: tint.front, paddingTop: insets.top + spacing.xs }]}>
        <View style={[s.row, { alignItems: 'center', marginLeft: -spacing.sm }]}>
          <RoundButton icon="chevron-back" label="Back" onPress={back} color="#FFFFFF" />
          <View style={s.fill} />
          <View style={[s.scan, { backgroundColor: tint.slot }]}>
            <Ionicons name="camera" size={18} color="#FFFFFF" />
            <Text style={[type.sub, s.white, { fontWeight: '600' }]}>Scan receipt</Text>
          </View>
        </View>
        <Text style={[type.display, s.white]}>Chicken noodle soup</Text>
        <Text style={[type.body, s.white, s.medium]}>All bought</Text>
        <BigButton icon="flame" onPress={() => go('cook', { step: 0 })} color="#FFFFFF" ink={tint.front} style={{ marginTop: spacing.sm }}>Cook this</BigButton>
      </View>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.xl }}>
        <PressScale onPress={() => go('recipe', { recipe: 'soup' })} accessibilityRole="button" style={{ paddingTop: 22 }}>
          <PaperCard edge={tint.rim} inner={s.slip}>
            <Text style={[type.h3, { color: PRINT }]}>From your recipe</Text>
            <Text style={[type.sub, { color: FAINT }]}>2 servings, 8 steps, 45 min</Text>
          </PaperCard>
          <Pins slugs={RECIPES[0].pins} size={50} style={{ right: spacing.md }} />
        </PressScale>
        {rows.map((it) => (
          <View key={it.key} style={{ gap: spacing.sm }}>
            <AisleSign category={it.category} done />
            <View style={[s.row, { alignItems: 'center' }]}>
              <TickBox on size={30} />
              <ItemEmoji name={it.name} category={it.category} size={22} tile dim />
              <Text style={[type.body, s.fill, { color: colors.muted, textDecorationLine: 'line-through' }]}>{it.name}</Text>
              <Text style={[type.sub, { color: colors.muted }]}>{amountFor(it, 2, 2)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export function Toast({ text }: { text: string }) {
  const insets = useSafeAreaInsets();
  return (
    <Animated.View entering={FadeIn} style={[s.toast, { bottom: insets.bottom + 96 }]} pointerEvents="none">
      <Ionicons name="checkmark-circle" size={20} color="#8CC63F" />
      <Text style={[type.body, s.white]}>{text}</Text>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  middle: { alignItems: 'center', gap: 4 },
  white: { color: '#FFFFFF' },
  medium: { fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  wallet: { width: 44, height: 44, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  head: { flexDirection: 'row', alignItems: 'center' },
  link: { minHeight: 44, justifyContent: 'center' },
  strip: { marginHorizontal: -spacing.lg, marginTop: -spacing.md, flexGrow: 0 },
  stripIn: { paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: spacing.lg, paddingTop: 4 },
  basketFront: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.lg, gap: spacing.lg },
  basketSmall: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.lg },
  tag: { flexShrink: 0 },
  start: { minHeight: 50, borderRadius: radii.pill, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  chip: { minHeight: 40, borderRadius: radii.pill, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, rowGap: spacing.md },
  card: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  title: { color: PRINT, marginTop: 38, marginBottom: spacing.sm },
  servings: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.lg },
  step: { width: 48, height: 48, borderRadius: radii.md, borderWidth: 1, borderColor: RULE, alignItems: 'center', justifyContent: 'center' },
  plates: { flexDirection: 'row', gap: 3 },
  plate: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.4, borderColor: FAINT, alignItems: 'center', justifyContent: 'center' },
  plateIn: { width: 8, height: 8, borderRadius: 4, borderWidth: 1, borderColor: FAINT },
  note: { backgroundColor: '#FFD763', borderRadius: 6, padding: spacing.md, paddingHorizontal: spacing.lg, gap: 2, marginTop: spacing.xl, transform: [{ rotate: '-1deg' }], boxShadow: '0 4px 9px rgba(58,42,0,0.16)' },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 42 },
  noteBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 46, borderRadius: radii.pill, backgroundColor: '#1B1A0E', marginTop: spacing.sm },
  section: { color: PRINT, marginTop: spacing.xl, marginBottom: spacing.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, borderTopWidth: 1, borderTopColor: RULE },
  stepRow: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: RULE },
  number: { ...type.h2, color: LEAF, width: 22, textAlign: 'center' },
  para: { fontSize: 17, lineHeight: 24, color: PRINT },
  timerPill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#FFD763', borderRadius: radii.pill, paddingHorizontal: 10, minHeight: 28 },
  timerText: { fontSize: 14, fontWeight: '700', color: '#1B1A0E' },
  source: { borderTopWidth: 1, borderTopColor: RULE, paddingTop: spacing.md, gap: spacing.sm },
  awake: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  bars: { flexDirection: 'row', gap: 5, paddingHorizontal: spacing.lg, marginTop: spacing.xs },
  barBit: { flex: 1, height: 6, borderRadius: 3 },
  deck: { flex: 1, marginHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.xl },
  under: { ...StyleSheet.absoluteFill, borderRadius: radii.md },
  stepCard: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.lg, gap: spacing.md },
  stepText: { fontSize: 28, lineHeight: 38, fontWeight: '600', color: PRINT, letterSpacing: -0.3 },
  stepShort: { fontSize: 23, lineHeight: 30 },
  uses: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: RULE },
  use: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  usesTall: { marginTop: 'auto' },
  useTall: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, minHeight: 62, borderTopWidth: 1, borderTopColor: RULE },
  useShort: { minHeight: 50 },
  useName: { flex: 1, minWidth: 0, fontSize: 19, fontWeight: '500' },
  dialBox: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  dialBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#1B1A0E', borderRadius: radii.pill, paddingHorizontal: 12, minHeight: 30, marginTop: 4 },
  running: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, borderRadius: radii.pill, backgroundColor: '#FFC93C', paddingHorizontal: spacing.lg, marginHorizontal: spacing.lg, marginBottom: spacing.md },
  nav: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg },
  buyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radii.lg, padding: spacing.md, paddingHorizontal: spacing.lg, marginTop: spacing.lg },
  hero: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, gap: 2 },
  scan: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, borderRadius: radii.pill, paddingHorizontal: spacing.md },
  slip: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md },
  toast: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: '#1B1F17', borderRadius: radii.pill, paddingHorizontal: spacing.lg, minHeight: 48 },
});
