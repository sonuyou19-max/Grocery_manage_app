#!/usr/bin/env node
/**
 * Every bottom sheet closes when it is pulled down, wherever the finger is.
 *
 * "To close this screen I pull down but it doesn't close. There are few more
 * such screens. I need to click on top most bar and then pull to close."
 *
 * The pull lived on the grab bar, copied by hand into three files, and five
 * sheets had none. It is on the whole card now (components/sheet-pull.tsx), and
 * a list inside shares the finger with it. What that needs, and what this holds:
 *
 *  1. a list in a bottom sheet is a <SheetScrollView>, or it swallows the pull;
 *  2. a sheet with a Modal of its own puts its card in a <SheetPullArea>;
 *  3. the pull itself: which of the two moves, when it closes, when it must not.
 *
 * Run with `pnpm --filter mobile check:sheet-pull`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
let failures = 0;
const assert = (what, ok, lines = []) => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) for (const line of lines) console.log(`     ${line}`);
};

const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else if (entry.endsWith('.tsx')) files.push(full);
  }
})(SRC);

/* ------------------------------------ 1 and 2. every sheet is connected --- */

const LISTS = new Set(['ScrollView', 'Animated.ScrollView', 'FlatList', 'SectionList', 'KeyboardAwareScrollView']);
const deaf = [];
const loose = [];
const painted = [];
let sheets = 0;

for (const file of files) {
  const name = relative(SRC, file).replace(/\\/g, '/');
  const text = readFileSync(file, 'utf8');
  if (name === 'components/sheet-pull.tsx') continue;
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const at = (node) => `${name}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const attr = (open, key) => open.attributes.properties.find((p) => p.name?.getText() === key);
  const tag = (node) =>
    ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;

  // Does the file draw a bottom sheet, and not only dialogs in the middle?
  let bottom = false;
  let ownModal = null;
  let area = false;
  const lists = [];
  (function visit(node) {
    const open = tag(node);
    if (open) {
      const what = open.tagName.getText();
      if (what === 'Sheet' && attr(open, 'align')?.initializer?.getText() !== '"center"' && attr(open, 'align')?.initializer?.getText() !== "'center'") {
        bottom = true;
        sheets += 1;
      }
      if (what === 'Modal' && attr(open, 'transparent') && name !== 'components/sheet.tsx') {
        ownModal = open;
        sheets += 1;
      }
      if (what === 'SheetPullArea') area = true;
      if (LISTS.has(what) && !attr(open, 'horizontal')) lists.push(open);
      if (what === 'View' && /styles\.grab\b/.test(attr(open, 'style')?.getText() ?? '')) painted.push({ open, file: name });
    }
    ts.forEachChild(node, visit);
  })(tree);

  // A page keeps its own lists; only what is inside the sheet counts there.
  const inSheet = (node) => {
    for (let up = node.parent; up; up = up.parent) {
      if (ts.isJsxElement(up) && /^(Sheet|Modal|SheetPullArea)$/.test(up.openingElement.tagName.getText())) return true;
    }
    return false;
  };
  const page = name.startsWith('app/');
  if (bottom || ownModal) deaf.push(...lists.filter((l) => !page || inSheet(l)).map(at));
  if (ownModal && !area) loose.push(at(ownModal));
  for (const p of painted.filter((x) => x.file === name)) if (!area) loose.push(at(p.open));
}

assert('the scan finds the bottom sheets', sheets >= 12, [`${sheets} found`]);
assert('a list in a bottom sheet lets the pull through', deaf.length === 0, [
  ...deaf,
  'This list keeps every downward drag for itself, so the sheet can only be',
  'closed by its bar. Use <SheetScrollView> from components/sheet-pull.',
]);
assert('a sheet with its own Modal can be pulled too', loose.length === 0, [
  ...loose,
  'Use <Sheet>, or put the card in a <SheetPullArea> with useSheetPull().',
]);

/* --------------------------------------------------- 3. the pull itself --- */

const js = ts.transpileModule(readFileSync(join(SRC, 'components/sheet-pull.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

/** The real file, with a finger and a list that can be moved by hand. */
function sheet({ open = true, fold = false } = {}) {
  const chain = () => {
    const on = {};
    const g = new Proxy({ on }, { get: (o, k) => (k === 'on' ? on : (arg) => ((on[k] = arg), g)) });
    return g;
  };
  const effects = [];
  const values = [];
  const stubs = {
    react: {
      createContext: () => ({}),
      useContext: () => null,
      useEffect: (f) => effects.push(f),
      useMemo: (f) => f(),
    },
    'react/jsx-runtime': { jsx: () => null },
    'react-native-gesture-handler': { Gesture: { Pan: chain, Native: chain } },
    'react-native-reanimated': {
      __esModule: true,
      default: {},
      cancelAnimation: () => {},
      Easing: { out: () => null, quad: null },
      runOnJS: (f) => f,
      useSharedValue: (value) => (values.push({ value }), values.at(-1)),
      withTiming: (to) => to,
    },
    '@/lib/motion': { DURATION: {}, SPRING: {}, springTo: (to) => to, rubberBand: (v) => v / 2 },
    '@/lib/row': { useEvent: (f) => f },
  };
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (from) => stubs[from]);
  const y = { value: 0 };
  let closed = 0;
  const pull = mod.exports.useSheetPull({ y, open, fold, onClose: () => (closed += 1) });
  for (const f of effects) f();
  const { on } = pull.pan;
  return {
    y,
    pull,
    pan: on,
    closes: () => closed,
    /** Down by each of `path` in turn, then let go. */
    drag(path, { list = false, scrolled = 0, speed = 0, finished = true } = {}) {
      if (list) pull.list.on.onTouchesDown();
      pull.scrolled.value = scrolled;
      on.onStart({ translationY: 0 });
      const seen = path.map((translationY) => (on.onUpdate({ translationY }), y.value));
      on.onEnd({ translationY: path.at(-1), velocityY: speed }, finished);
      on.onFinalize({});
      if (list) pull.list.on.onTouchesUp();
      return seen;
    },
  };
}

const is = (what, got, want) =>
  assert(what, JSON.stringify(got) === JSON.stringify(want), [`expected ${JSON.stringify(want)}`, `actual   ${JSON.stringify(got)}`]);

let s = sheet();
is('the sheet follows the finger', s.drag([40, 160], { list: true }), [40, 160]);
is('...and closes, from the middle of its list', s.closes(), 1);
s.drag([200]);
is('a second pull does not catch it on the way out', s.closes(), 1);

s = sheet();
s.drag([90], { list: true });
is('a small pull springs back', [s.closes(), s.y.value], [0, 0]);
s.drag([30], { list: true, speed: 1200 });
is('a quick flick closes', s.closes(), 1);

s = sheet();
is('a scrolled list scrolls, and the sheet stays', s.drag([100, 400], { list: true, scrolled: 300, speed: 2000 }), [0, 0]);
is('...and is not closed', s.closes(), 0);
s.drag([200], { list: true, scrolled: 0 });
is('...until it is pulled again from the top', s.closes(), 1);

s = sheet();
s.drag([200], { scrolled: 300 });
is('the header closes it however far the list is scrolled', s.closes(), 1);

s = sheet();
is('back up past the start, the list has the finger', s.drag([50, -80], { list: true }), [50, 0]);
is('...and nothing closes', s.closes(), 0);

s = sheet();
s.drag([300], { finished: false });
is('a pull that is interrupted springs back', [s.closes(), s.y.value], [0, 0]);

s = sheet();
s.y.value = 300;
is('a nudge while the sheet is still arriving does not close it', [s.drag([20]), s.closes(), s.y.value], [[320], 0, 0]);

s = sheet({ fold: true });
s.drag([150]);
is('a folding sheet is carried on while it fades', [s.closes(), s.y.value > 150], [1, true]);

s = sheet({ open: false });
is('a sheet that is closing already is left alone', [s.drag([200]), s.closes()], [[0], 0]);

s = sheet();
is('a tap or a sideways swipe is not a pull', [s.pan.activeOffsetY >= 6, s.pan.failOffsetX?.length], [true, 2]);

if (failures) {
  console.log(`\n${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('\nALL PASS');
