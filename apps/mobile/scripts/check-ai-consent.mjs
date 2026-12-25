/**
 * Nothing goes to an AI before a yes.
 *
 * Seven features send what people typed or photographed to another company. The
 * App Store wants permission for that by name (guideline 5.1.2), and the
 * privacy policy now promises it. One feature added in a hurry would break the
 * promise without anybody seeing it, so the lock is on the one door they all
 * use, and this checks that the door is locked and that they all use it.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const FUNCTIONS = join(HERE, '..', '..', '..', 'supabase', 'functions');
const read = (...p) => readFileSync(join(...p), 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const check = (name, ok, detail = '') => {
  if (ok) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`);
};

/* ----------------------------------------------------------- the answer */

const phone = new Map();
globalThis.__phone = {
  getItem: async (k) => phone.get(k) ?? null,
  setItem: async (k, v) => void phone.set(k, v),
  removeItem: async (k) => void phone.delete(k),
};
const js = ts
  .transpileModule(read(SRC, 'lib', 'ai-consent.ts'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  })
  .outputText.replace(/^import\s[\s\S]*?from\s*'[^']+';$/gm, '');
const ai = await import(
  'data:text/javascript;base64,' +
    Buffer.from(`const AsyncStorage = globalThis.__phone; const useSyncExternalStore = () => null;\n${js}`).toString('base64')
);
let told = 0;
ai.onAiYes(() => (told += 1));
check('nobody has said yes to begin with', ai.mayUseAi() === false);
ai.answerAi(false);
check('a no is a no', ai.mayUseAi() === false && told === 0);
ai.answerAi(true);
ai.answerAi(true);
check('a yes is a yes, and news only once', ai.mayUseAi() === true && told === 1);
ai.forgetAiConsent();
check('signing out forgets it', ai.mayUseAi() === false && phone.size === 0);
phone.set('korb.aiConsent.v1', 'yes');
await ai.hydrateAiConsent();
check('it is remembered at the next start, which is not a new yes', ai.mayUseAi() === true && told === 1);
phone.set('korb.aiConsent.v1', 'maybe');
ai.forgetAiConsent();
phone.set('korb.aiConsent.v1', 'maybe');
await ai.hydrateAiConsent();
check('anything else on the phone is not a yes', ai.mayUseAi() === false);

/* ------------------------------------------------------------- the door */

check('the one way to an AI is locked before anything else happens',
  /export async function aiFunctionHeaders\(\)[^{]*\{\n  if \(!mayUseAi\(\)\) throw /.test(read(SRC, 'lib', 'supabase.ts')));

const files = readdirSync(SRC, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f));
const usesAi = readdirSync(FUNCTIONS).filter((f) => {
  const main = join(FUNCTIONS, f, 'index.ts');
  return !f.startsWith('_') && existsSync(main) && /anthropic/i.test(read(main));
});
check('the server functions that use an AI were found', usesAi.length >= 7, usesAi.join(', '));
for (const name of usesAi) {
  const callers = files.filter((f) => new RegExp(`functions/v1/${name}\\b|invoke\\(['"]${name}['"]`).test(read(SRC, f)));
  const open = callers.filter((f) => {
    const text = read(SRC, f);
    const at = text.indexOf(`functions/v1/${name}`);
    return at < 0 || !/headers: await aiFunctionHeaders\(\)/.test(text.slice(at, at + 260));
  });
  check(`${name} is only reached through it`, callers.length > 0 && open.length === 0, open.join(', '));
}

/* ------------------------------------------------------------ the asking */

for (const f of ['app/recipe.tsx', 'app/climate.tsx', 'app/receipt/capture.tsx', 'components/weekly-recap-card.tsx']) {
  const text = read(SRC, f);
  check(`${f} asks, and draws the question`, /\bask\(/.test(text) && /\{question\}/.test(text));
}
check('quick add asks inside its own window', /phase === "ask" \?[\s\S]{0,400}<AiQuestion /.test(read(SRC, 'components', 'quick-add-sheet.tsx')));
check('Settings can change the answer', /onPress=\{askAi\.show\}/.test(read(SRC, 'app', '(tabs)', 'settings.tsx')));
const en = read(SRC, 'i18n', 'locales', 'en.ts');
check('the question names who gets it', /    who: '[^\n]*Anthropic/.test(en));

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
