/** The app's own words in one language, for pages and pictures that must say what the app says. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const LOCALES = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n', 'locales');

export function appWords(language) {
  const js = ts.transpileModule(readFileSync(join(LOCALES, `${language}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, () => ({}));
  return (path) => {
    const v = path.split('.').reduce((o, k) => o?.[k], mod.exports.default);
    if (typeof v !== 'string') throw new Error(`${language} has no words for ${path}`);
    return v;
  };
}
