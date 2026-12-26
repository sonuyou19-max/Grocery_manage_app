/**
 * "My recipes", drawn before it is built: Korb's own components with invented
 * recipes. Nothing in the app imports this folder, so nothing here can ship.
 * `node tester/mockups/recipes/run.mjs` takes the pictures.
 */
import { Ionicons } from '@expo/vector-icons';
import { registerRootComponent } from 'expo';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaFrameContext, SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { loadFonts } from '@/lib/fonts';
import { LocaleProvider } from '@/store/locale';
import { useTheme } from '@/theme';

import { RECIPES, STEPS } from './data';
import { All, Card, Cook, Lists, RecipeList, Toast, Used, type Go, type Timer } from './screens';

const ask = new URLSearchParams(window.location.search || window.location.hash.slice(1));
const bar = ask.has('bar');
const insets = { top: bar ? 50 : 10, bottom: bar ? 26 : 8, left: 0, right: 0 };
const firstTimer = Number(ask.get('left'));

function StatusBar({ light }: { light: boolean }) {
  const { colors } = useTheme();
  const ink = light ? '#FFFFFF' : colors.ink;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 14, left: 34, right: 26, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text style={{ flex: 1, color: ink, fontSize: 16, fontWeight: '700' }}>18:20</Text>
      <Ionicons name="cellular" size={16} color={ink} />
      <Ionicons name="wifi" size={17} color={ink} />
      <Ionicons name="battery-full" size={23} color={ink} />
    </View>
  );
}

function Mockup() {
  const [stack, setStack] = useState([ask.get('screen') ?? 'lists']);
  const [recipe, setRecipe] = useState(ask.get('recipe') ?? 'soup');
  const [step, setStep] = useState(Number(ask.get('step') ?? 0));
  const [toast, setToast] = useState<string | null>(null);
  const [timers, setTimers] = useState<Timer[]>(() => {
    const at = Number(ask.get('timer') ?? -1);
    const t = STEPS[at]?.timer;
    return t ? [{ step: at, left: firstTimer || t.minutes * 60, total: t.minutes * 60, label: t.label }] : [];
  });
  const screen = stack[stack.length - 1];

  useEffect(() => {
    if (!timers.length || firstTimer) return;
    const id = setInterval(() => setTimers((all) => all.map((t) => ({ ...t, left: Math.max(0, t.left - 1) }))), 1000);
    return () => clearInterval(id);
  }, [timers.length]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(id);
  }, [toast]);

  const go: Go = (to, extra) => {
    if (extra?.recipe && !['soup', 'gratin'].includes(extra.recipe)) return setToast('Only the soup and the gratin are filled in');
    if (extra?.recipe) setRecipe(extra.recipe);
    if (extra?.step !== undefined) setStep(extra.step);
    if (to === 'lists') { setTimers([]); setStack(['lists']); } else setStack((was) => [...was, to]);
  };
  const back = () => setStack((was) => (was.length > 1 ? was.slice(0, -1) : ['lists']));
  const shown = RECIPES.find((r) => r.id === recipe) ?? RECIPES[0];

  return (
    <View style={{ flex: 1 }}>
      {screen === 'lists' && <Lists go={go} say={setToast} />}
      {screen === 'all' && <All go={go} back={back} say={setToast} />}
      {screen === 'recipe' && <Card recipe={shown} go={go} back={back} say={setToast} scrolled={ask.has('scrolled')} />}
      {screen === 'cook' && (
        <Cook
          step={step}
          setStep={setStep}
          timers={timers}
          start={(n) => { const t = STEPS[n].timer!; setTimers((all) => [...all, { step: n, left: t.minutes * 60, total: t.minutes * 60, label: t.label }]); }}
          stop={(n) => setTimers((all) => all.filter((t) => t.step !== n))}
          go={go}
          back={back}
        />
      )}
      {screen === 'used' && <Used go={go} back={back} say={setToast} />}
      {screen === 'list' && <RecipeList go={go} back={back} />}
      {toast && <Toast text={toast} />}
      {bar && <StatusBar light={screen === 'cook' || screen === 'list'} />}
    </View>
  );
}

function Root() {
  const [ready, setReady] = useState(false);
  useEffect(() => { loadFonts().then(() => setReady(true)); }, []);
  const frame = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
  return (
    <SafeAreaFrameContext.Provider value={frame}>
      <SafeAreaInsetsContext.Provider value={insets}>
        <LocaleProvider>{ready ? <Mockup /> : null}</LocaleProvider>
      </SafeAreaInsetsContext.Provider>
    </SafeAreaFrameContext.Provider>
  );
}

registerRootComponent(Root);
