/** Starts the app for the tester, or uses the one already running. */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PORT, warmUp } from './phone.mjs';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, 'out');

const answers = () => fetch(`http://localhost:${PORT}/status`).then((r) => r.ok, () => false);

/** Returns a function that stops it again, if this call is what started it. */
export async function startApp() {
  mkdirSync(OUT, { recursive: true });
  let stop = () => {};
  if (!(await answers())) {
    const app = resolve(HERE, '..');
    const cli = [app, resolve(app, '../..')].map((d) => join(d, 'node_modules/expo/bin/cli')).find(existsSync);
    const log = openSync(join(OUT, 'app.log'), 'w');
    const child = spawn(process.execPath, [cli, 'start', '--web', '--port', String(PORT)], {
      cwd: app, stdio: ['ignore', log, log], env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', BROWSER: 'none' },
    });
    stop = () => child.kill();
    for (let i = 0; i < 120 && !(await answers()); i++) await new Promise((r) => setTimeout(r, 500));
  }
  const size = await warmUp();
  if (size < 1e6) throw new Error('the app did not build; see tester/out/app.log');
  return stop;
}
