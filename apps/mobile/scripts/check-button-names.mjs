/**
 * A button that is only a picture has a name.
 *
 * VoiceOver reads a button by the words inside it. A cross, a pencil or an
 * arrow has none, and without an `accessibilityLabel` it is announced as
 * "button": the person hears that something can be pressed and not what it does.
 * There were seventeen of them, on thirteen screens and sheets, beside many that
 * did have a name. Remembering is not enough, so this reads every screen and
 * looks for a pressable with neither words nor a name.
 *
 * Run with `pnpm --filter mobile check:button-names`.
 */
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const ts = createRequire(join(ROOT, 'package.json'))('typescript');

const PRESSABLE = /^(Pressable|PressScale|TouchableOpacity)$/;
/** A name, no name on purpose, or whatever the caller passes in. */
const SAYS = ['accessibilityLabel', 'accessibilityElementsHidden', 'accessible', 'children'];

const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : [];
  });

/** Where the nameless ones are, in one file's text. */
function nameless(text) {
  const file = ts.createSourceFile('x.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  // `const row = (<>…</>)`, drawn inside the button as {row}.
  const parts = new Map();
  const collect = (n) => {
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name)) parts.set(n.name.text, n.initializer.getText(file));
    ts.forEachChild(n, collect);
  };
  collect(file);
  const wordy = (inner) =>
    [...inner.matchAll(/<([A-Z][\w.]*)/g)].some((m) => /Text$/.test(m[1])) || /\{children\}/.test(inner);

  const found = [];
  const visit = (n) => {
    const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null;
    if (open && PRESSABLE.test(open.tagName.getText(file))) {
      const named = open.attributes.properties.some(
        (a) => ts.isJsxSpreadAttribute(a) || SAYS.includes(a.name.getText(file)),
      );
      const inner = ts.isJsxElement(n) ? n.children.map((c) => c.getText(file)).join('') : '';
      const handed = [...inner.matchAll(/\{(\w+)\}/g)].some((m) => wordy(parts.get(m[1]) ?? ''));
      if (!named && !wordy(inner) && !handed) {
        found.push(file.getLineAndCharacterOfPosition(open.getStart(file)).line + 1);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

let failures = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) console.log(`       expected ${JSON.stringify(expected)}\n       actual   ${JSON.stringify(actual)}`);
};

console.log('what counts as nameless');
check('a cross on its own', nameless('const a = <Pressable onPress={x}><Ionicons name="close" /></Pressable>;'), [1]);
check('a cross with a name', nameless('const a = <Pressable accessibilityLabel={t("common.close")}><Ionicons /></Pressable>;'), []);
check('a button with words in it', nameless('const a = <Pressable><Text>Done</Text></Pressable>;'), []);
check('words kept in a variable', nameless('const row = <Text>Milk</Text>;\nconst a = <Pressable>{row}</Pressable>;'), []);
check('a picture kept in a variable', nameless('const row = <Ionicons />;\nconst a = <Pressable>{row}</Pressable>;'), [2]);
check('an empty one behind a sheet', nameless('const a = <Pressable onPress={onClose} />;'), [1]);

console.log('\nthe app');
const files = walk(SRC);
check('there are screens to read', files.length > 80, true);
check(
  'every button without words has a name',
  files.flatMap((f) => nameless(readFileSync(f, 'utf8')).map((l) => `${relative(ROOT, f).split(sep).join('/')}:${l}`)),
  [],
);

if (failures) {
  console.log(`\n${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('\nALL PASS');
