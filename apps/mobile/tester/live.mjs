/**
 * One or two phones you steer by hand, one action at a time.
 *
 *   node tester/live.mjs start new            a phone fresh from the shop
 *   node tester/live.mjs start alex           somebody who has used Korb for months
 *   node tester/live.mjs start couple         Alex, and Robin with a new phone
 *   node tester/live.mjs look                 what is on the screen, plus a picture
 *   node tester/live.mjs tap "Add item"       then look again
 *   node tester/live.mjs type "Milk" --enter  into the field that has the cursor
 *   … run it without arguments for all of them
 *   node tester/live.mjs stop
 */
import { spawn } from 'node:child_process';
import { createServer, request } from 'node:http';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { OUT, startApp } from './app.mjs';
import { alex, signedIn } from './homes.mjs';
import { Phone, playwright } from './phone.mjs';
import { Server } from './server.mjs';

// KORB_LIVE gives a second one its own place, so two can run side by side.
const DIR = join(OUT, process.env.KORB_LIVE ?? 'live');
const WHERE = join(DIR, 'port');
const HELP = `start new|alex|expired|couple [--lang de]   open the phone(s)
look                         what is on the screen, and a picture of it
tap "words" [--n 1] [--hold] tap something by its words (n: the second match, …)
at X Y                       tap a point
type "words" [--enter] [--clear]   type where the cursor is
field "field words" "words" [--enter] [--clear]
swipe "words" left|right     swipe a row
drag X1 Y1 X2 Y2             drag a finger
pull                         pull the open sheet down
scroll 400 | -400            scroll the page
back                         go back
signal off|on                lose or regain the connection
away                         leave the app and come back
restart                      close the app and open it again
photo "words" FILE           tap something that asks for a photo and pick FILE
server                       what the pretend server holds
found                        everything odd noticed so far
stop                         put the phone(s) down; films are kept
Add --who robin to use the second phone.`;

const [, , cmd, ...rest] = process.argv;
const flags = {};
const args = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[i + 1] && !rest[i + 1].startsWith('--') && !['enter', 'clear', 'hold'].includes(rest[i].slice(2)) ? rest[++i] : true;
  else args.push(rest[i]);
}

if (cmd === 'serve') await serve(args[0], flags);
else if (cmd === 'start') await start();
else if (!cmd || cmd === 'help') console.log(HELP);
else console.log(await ask({ cmd, args, flags }));

async function start() {
  if (existsSync(WHERE)) await ask({ cmd: 'stop', args: [], flags: {} }).catch(() => {});
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  const log = openSync(join(DIR, 'log.txt'), 'w');
  spawn(process.execPath, [process.argv[1], 'serve', args[0] ?? 'new', ...(flags.lang ? ['--lang', flags.lang] : [])], { detached: true, stdio: ['ignore', log, log] }).unref();
  for (let i = 0; i < 200 && !existsSync(WHERE); i++) await new Promise((r) => setTimeout(r, 500));
  if (!existsSync(WHERE)) throw new Error(readFileSync(join(DIR, 'log.txt'), 'utf8').slice(-800));
  console.log(await ask({ cmd: 'look', args: [], flags: {} }));
}

function ask(what) {
  return new Promise((ok, no) => {
    if (!existsSync(WHERE)) return no(new Error('no phone is open: node tester/live.mjs start new'));
    const r = request({ port: Number(readFileSync(WHERE, 'utf8')), method: 'POST' }, (res) => {
      let s = '';
      res.on('data', (d) => (s += d)).on('end', () => ok(s));
    });
    r.on('error', no).end(JSON.stringify(what));
  });
}

async function serve(who, { lang = 'en' }) {
  const stopApp = await startApp();
  const browser = await playwright().chromium.launch();
  const server = new Server();
  const phones = {};
  const out = DIR;
  if (who === 'new') phones.me = await Phone.open(browser, server, { name: 'me', out, language: lang });
  else {
    const a = alex(server, { trial: who === 'expired' ? 'over' : 'plus' });
    phones.me = await Phone.open(browser, server, { name: 'alex', out, language: lang, holds: signedIn(server, a.me, { language: lang }) });
    if (who === 'couple') phones.robin = await Phone.open(browser, server, { name: 'robin', out, language: lang, holds: signedIn(server, null, { language: lang }) });
  }

  let quiet;
  const bye = async () => {
    for (const p of Object.values(phones)) await p.close().catch(() => {});
    await browser.close().catch(() => {});
    rmSync(WHERE, { force: true });
    stopApp();
    process.exit(0);
  };
  // Nobody steers it any more: do not stay open for ever.
  const alive = () => (clearTimeout(quiet), (quiet = setTimeout(bye, 20 * 60e3)));

  const act = async ({ cmd, args, flags }) => {
    const p = phones[flags.who && flags.who !== 'alex' ? flags.who : 'me'];
    if (!p) return `there is no phone called ${flags.who}`;
    const before = p.findings.length;
    const n = Number(flags.n ?? 0);
    p.now = `${cmd} ${args.join(' ')}`;
    const say = {
      look: () => {},
      tap: () => p.tap(args[0], { n, hold: flags.hold ? 700 : 0 }),
      at: () => p.at(+args[0], +args[1]),
      type: () => p.type(null, args[0], flags),
      field: () => p.type(args[0], args[1], flags),
      swipe: () => p.swipe(args[0], args[1]),
      drag: () => p.drag(...args.map(Number)),
      pull: () => p.pullDown(),
      scroll: () => p.scroll(+args[0]).then(() => p.settle()),
      back: () => p.back(),
      signal: () => p.signal(args[0] !== 'off'),
      away: () => p.away(),
      restart: () => p.start(),
      photo: () => p.photo(args[0], args[1]),
    }[cmd];
    if (cmd === 'found') return p.findings.map((f) => `${f.kind} (while: ${f.step}): ${f.text}`).join('\n') || 'nothing odd so far';
    if (cmd === 'server') return Object.entries(server.t).map(([t, r]) => `${t}: ${r.length}${args[0] === t ? `\n${JSON.stringify(r, null, 1)}` : ''}`).join('\n');
    if (!say) return HELP;
    try {
      await say();
    } catch (e) {
      return `could not do that: ${String(e.message).split('\n')[0]}`;
    }
    const l = await p.look();
    for (const t of await p.pg.evaluate(() => window.korbOddWords())) p.note('odd text', t);
    const shot = await p.shot();
    const odd = p.findings.slice(before).map((f) => `\nNOTICED ${f.kind}: ${f.text}`).join('');
    return `I SEE\n${l.words.join('\n')}\n\nI CAN TAP\n${l.tap.map((t) => `${t.label || '(no name)'}${t.kind === 'button' ? '' : ` [${t.kind}]`}${t.on ? ' (on)' : ''}${t.off ? ' (switched off)' : ''}  @${t.x},${t.y}`).join('\n')}\n\nPICTURE ${join(DIR, shot)}${odd}`;
  };

  const web = createServer((q, r) => {
    let s = '';
    q.on('data', (d) => (s += d)).on('end', async () => {
      alive();
      const what = JSON.parse(s);
      if (what.cmd === 'stop') {
        r.end('phones put down');
        return bye();
      }
      r.end(await act(what).catch((e) => `went wrong: ${e.message}`));
    });
  }).listen(0, '127.0.0.1', () => {
    writeFileSync(WHERE, String(web.address().port));
    alive();
  });
}
