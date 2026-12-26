/**
 * A phone somebody is holding: the real app in a phone-sized window, talking to
 * the pretend server. It only knows what a person knows. It sees what is on the
 * screen, taps where a finger would land, and gets stuck where a person would.
 *
 * What it is not: an iPhone. Camera, notifications, haptics, the share sheet and
 * the feel of a finger need a real one.
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const PORT = Number(process.env.KORB_PORT ?? 8090);
const ENTRY = `http://localhost:${PORT}/node_modules/expo-router/entry.bundle?platform=web&dev=true&hot=false&lazy=true&transform.engine=hermes&transform.routerRoot=src%2Fapp&transform.reactCompiler=true`;
const PAGE = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{height:100%}body{overflow:hidden;margin:0}#root{display:flex;height:100%;flex:1}*{scrollbar-width:none;-webkit-user-select:none;user-select:none}input,textarea{-webkit-user-select:text;user-select:text}input[readonly]{field-sizing:content}</style></head><body><div id="root"></div><script src="${ENTRY}"></script></body></html>`;
export const warmUp = () => fetch(ENTRY).then((r) => r.text()).then((t) => t.length);

/** Playwright is not a dependency of the app: use the machine's own copy. */
export function playwright() {
  const here = createRequire(import.meta.url);
  try {
    return here('playwright');
  } catch {
    return here(join(execSync('npm root -g').toString().trim(), 'playwright'));
  }
}

/** The browser's own chatter, which no phone would ever print. */
const NOISE = /Download the React DevTools|net::ERR|Failed to load resource|useNativeDriver|shadow\*|pointerEvents is deprecated|\[expo-notifications\]|not fully supported on web|expo-av|Animated:|Require cycle|BackHandler is not supported on web|Invalid DOM property/i;

const ESC = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pattern = (what) => (what instanceof RegExp ? { src: what.source, flags: what.flags.replace('g', '') } : { src: ESC(what), flags: 'i', text: String(what).toLowerCase() });

export class Phone {
  static async open(browser, server, { name = 'phone', out, language = 'en', region = 'DE', scheme = 'light', width = 390, height = 844, scale = 2, film = true, watch = null, holds = null } = {}) {
    const p = new Phone();
    Object.assign(p, { name, out, server, steps: [], findings: [], offline: false, lines: new Set(), n: 0, watch, started: Date.now(), locale: language });
    if (out) mkdirSync(out, { recursive: true });
    p.ctx = await browser.newContext({
      viewport: { width, height }, deviceScaleFactor: scale, colorScheme: scheme, hasTouch: true,
      locale: { en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', nl: 'nl-NL', pl: 'pl-PL' }[language],
      timezoneId: 'Europe/Berlin', permissions: ['clipboard-read', 'clipboard-write'],
      ...(film && out ? { recordVideo: { dir: out, size: { width, height } } } : {}),
    });
    p.ctx.setDefaultTimeout(8000);
    await p.ctx.addInitScript(quiet, NOISE.source);
    await p.ctx.addInitScript(inside);
    // What the phone already holds. Only the first time: later starts keep what the app saved.
    if (holds) {
      await p.ctx.addInitScript((h) => {
        if (localStorage.getItem('tester.held')) return;
        localStorage.setItem('tester.held', '1');
        for (const k in h) localStorage.setItem(k, h[k]);
      }, holds);
    }
    const pg = (p.pg = await p.ctx.newPage());
    pg.on('pageerror', (e) => {
      p.note('crash', e.message.slice(0, 400));
      (p.stacks ??= []).push(e.stack);
    });
    pg.on('console', (m) => {
      // A refusal the story asked for is also written to the app's own log.
      if (p.expectRefusal && /write failed/.test(m.text())) return;
      if (m.type() === 'error' && !NOISE.test(m.text())) p.note('error', m.text().slice(0, 400));
    });
    await pg.route('**/*', (r) => p.traffic(r));
    await pg.routeWebSocket(/.*/, (ws) => {
      if (!/supabase/.test(ws.url())) return;
      if (p.offline) return ws.close();
      const line = server.connect((m) => ws.send(m));
      p.lines.add(ws);
      ws.onMessage((m) => line.message(m));
      ws.onClose(() => {
        line.close();
        p.lines.delete(ws);
      });
      ws.hangUp = () => {
        line.close();
        p.lines.delete(ws);
        ws.close();
      };
    });
    await p.start();
    return p;
  }

  async traffic(r) {
    const q = r.request();
    const u = new URL(q.url());
    if (u.host === `localhost:${PORT}`) {
      return q.resourceType() === 'document' ? r.fulfill({ contentType: 'text/html', body: PAGE }) : r.continue();
    }
    if (u.protocol === 'data:' || u.protocol === 'blob:') return r.continue();
    if (!u.host.endsWith('supabase.co')) return r.abort();
    if (this.offline) return r.abort('internetdisconnected');
    let body = q.postData();
    try {
      body = body ? JSON.parse(body) : null;
    } catch {}
    const a = await this.server.handle({ method: q.method(), url: q.url(), headers: q.headers(), body });
    if (this.offline) return r.abort('internetdisconnected').catch(() => {});
    if (a.status >= 400 && !this.expectRefusal) {
      this.note('refused', `${q.method()} ${u.pathname}${u.search.slice(0, 120)} → ${a.status} ${a.body.slice(0, 160)}`);
    }
    return r.fulfill(a).catch(() => {});
  }

  /** Open the app, or close it and open it again. Everything saved stays. */
  async start() {
    for (const ws of [...this.lines]) ws.hangUp();
    await this.pg.goto(`http://localhost:${PORT}/`, { waitUntil: 'load', timeout: 90000 });
    await this.pg.waitForFunction(() => window.korbReady?.(), null, { timeout: 60000 });
    await this.settle(4000);
  }

  signal(on) {
    this.offline = !on;
    if (!on) for (const ws of [...this.lines]) ws.hangUp();
  }

  /** Leave the app and come back to it, as the home button does. */
  async away(ms = 600) {
    await this.pg.evaluate(() => window.korbAway(true));
    await this.pg.waitForTimeout(ms);
    await this.pg.evaluate(() => window.korbAway(false));
    await this.settle();
  }

  /** Wait until the screen has stopped changing. */
  async settle(max = 2500, still = 350) {
    const until = Date.now() + max;
    let last = '';
    let since = Date.now();
    while (Date.now() < until) {
      const now = await this.pg.evaluate(() => window.korbPrint()).catch(() => '');
      if (now !== last) [last, since] = [now, Date.now()];
      else if (Date.now() - since >= still) break;
      await this.pg.waitForTimeout(70);
    }
    await this.pg.evaluate(() => window.korbCursor()).catch(() => {});
  }

  /** What a person sees right now: the words, and the things that can be tapped. */
  look() {
    return this.pg.evaluate(() => window.korbLook());
  }

  async words() {
    return (await this.look()).words.join('\n');
  }

  async find(what, { n = 0, kind = null } = {}) {
    return this.pg.evaluate(([w, n, kind]) => window.korbFind(w, n, kind), [pattern(what), n, kind]);
  }

  /** Look for something, scrolling down for it the way a person would. */
  async reach(what, { n = 0, kind = null, wait = 6000, scroll = true } = {}) {
    const until = Date.now() + wait;
    let hit = await this.find(what, { n, kind });
    while (!hit && Date.now() < until) {
      await this.pg.waitForTimeout(150);
      hit = await this.find(what, { n, kind });
      if (!hit && scroll && Date.now() > until - wait * 0.6) {
        const moved = await this.scroll(320);
        if (!moved) {
          await this.scroll(-4000);
          scroll = false;
        }
        hit = await this.find(what, { n, kind });
      }
    }
    if (!hit) throw new Error(`I cannot find “${what instanceof RegExp ? what.source : what}”. I see: ${(await this.look()).words.slice(0, 30).join(' / ')}`);
    return hit;
  }

  async tap(what, o = {}) {
    const hit = await this.reach(what, o);
    if (hit.off) throw new Error(`“${hit.label}” is switched off, so tapping it does nothing`);
    await this.pg.mouse.move(hit.x, hit.y);
    await this.pg.mouse.down();
    if (o.hold) await this.pg.waitForTimeout(o.hold);
    else await this.pg.waitForTimeout(45);
    await this.pg.mouse.up();
    if (o.twice) {
      // As far apart as a real double tap.
      await this.pg.waitForTimeout(180);
      await this.pg.mouse.click(hit.x, hit.y);
    }
    if (!o.quick) await this.settle(o.settle);
    return hit;
  }

  async at(x, y) {
    await this.pg.mouse.click(x, y);
    await this.settle();
  }

  /** Tap a field and type into it. */
  async type(field, text, { enter = false, clear = false } = {}) {
    if (field) await this.tap(field, { kind: 'field', quick: true });
    // Without a cursor the words would go nowhere, and a person would notice.
    const ready = () => this.pg.evaluate(() => (window.korbCursor(), /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')));
    const until = Date.now() + 3000;
    while (!(await ready())) {
      if (Date.now() > until) throw new Error(`I want to type “${text}”, but the cursor is in no field`);
      await this.pg.waitForTimeout(80);
    }
    if (clear) {
      await this.pg.keyboard.press('Control+A');
      await this.pg.keyboard.press('Delete');
    }
    await this.pg.keyboard.type(text, { delay: 18 });
    if (enter) await this.pg.keyboard.press('Enter');
    await this.settle();
  }

  scroll(by) {
    return this.pg.evaluate((by) => window.korbScroll(by), by).then(async (moved) => {
      await this.pg.waitForTimeout(120);
      return moved;
    });
  }

  /** Drag a finger from one place to another. */
  async drag(x1, y1, x2, y2, steps = 14) {
    await this.pg.mouse.move(x1, y1);
    await this.pg.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await this.pg.mouse.move(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps);
      await this.pg.waitForTimeout(12);
    }
    await this.pg.evaluate(() => window.korbNoClick());
    await this.pg.mouse.up();
    await this.settle();
  }

  async swipe(what, dir) {
    const h = await this.reach(what);
    const far = dir === 'left' ? -190 : 190;
    const x = dir === 'left' ? 300 : 90;
    await this.drag(x, h.y, x + far, h.y);
  }

  /** Pull the open sheet down until it goes. */
  async pullDown() {
    await this.drag(195, 560, 195, 830);
    await this.settle();
  }

  /** Tap something that opens the photo or file picker, and choose a file. */
  async photo(what, file, o = {}) {
    const [picker] = await Promise.all([this.pg.waitForEvent('filechooser', { timeout: 10000 }), this.tap(what, { quick: true, ...o })]);
    await picker.setFiles(file);
    await this.settle();
  }

  /** The back gesture or arrow. */
  back() {
    return this.tap(/^(go back|back|close|zurück|schließen)$/i, { scroll: false });
  }

  async sees(what, { wait = 5000, scroll = false } = {}) {
    const until = Date.now() + wait;
    const w = pattern(what);
    for (;;) {
      if (await this.pg.evaluate((w) => window.korbSees(w), w)) return true;
      if (Date.now() > until) break;
      if (scroll) await this.scroll(300);
      await this.pg.waitForTimeout(120);
    }
    return false;
  }

  /** Wait for something the screen does not show, like a row on the server. */
  async until(test, wait = 6000) {
    const end = Date.now() + wait;
    while (!test()) {
      if (Date.now() > end) return false;
      await this.pg.waitForTimeout(100);
    }
    return true;
  }

  /**
   * Something a person would be right to expect: words on the screen, or a
   * question to the server. A miss is written down, and the story goes on.
   */
  async expect(what, why, o) {
    const ok = typeof what === 'function' ? await this.until(what, o?.wait) : await this.sees(what, o);
    if (!ok) this.note('missing', why ?? `I expected to see “${what instanceof RegExp ? what.source : what}”`);
    return ok;
  }

  async expectGone(what, why, { wait = 4000 } = {}) {
    const until = Date.now() + wait;
    const w = pattern(what);
    while (await this.pg.evaluate((w) => window.korbSees(w), w)) {
      if (Date.now() > until) {
        this.note('missing', why ?? `“${what instanceof RegExp ? what.source : what}” should be gone`);
        return false;
      }
      await this.pg.waitForTimeout(120);
    }
    return true;
  }

  note(kind, text) {
    if (this.findings.some((f) => f.kind === kind && f.text === text)) return;
    this.findings.push({ kind, text, step: this.now ?? 'opening the app', phone: this.name });
  }

  /** One thing the person does, with a picture of how it ended. */
  async step(title, run) {
    this.now = title;
    const from = Date.now();
    const s = { title, phone: this.name, at: (from - this.started) / 1000 };
    this.steps.push(s);
    try {
      await run?.();
      s.ok = true;
    } catch (e) {
      s.ok = false;
      s.error = String(e.message ?? e).split('\n')[0].slice(0, 700);
      this.note('stuck', s.error);
    }
    s.seconds = (Date.now() - from) / 1000;
    for (const t of await this.pg.evaluate(() => window.korbOddWords()).catch(() => [])) this.note('odd text', t);
    for (const t of await this.pg.evaluate(() => window.korbNameless()).catch(() => [])) this.note('no name', t);
    s.shot = await this.shot().catch(() => null);
    this.watch?.(s);
    if (!s.ok) throw Object.assign(new Error(s.error), { told: true });
  }

  async shot(name = `${this.name}-${String(++this.n).padStart(2, '0')}`) {
    if (!this.out) return null;
    const file = `${name}.jpg`;
    await this.pg.screenshot({ path: join(this.out, file), type: 'jpeg', quality: 72 });
    return file;
  }

  async close() {
    for (const ws of [...this.lines]) ws.hangUp();
    const film = this.pg.video();
    await this.ctx.close();
    this.film = film ? await film.path().catch(() => null) : null;
  }
}

/* -------------------------------------------------------------------------- */
/* Runs inside the page                                                       */
/* -------------------------------------------------------------------------- */

/** Keep the browser's own complaints out of the app's error box, which would cover the buttons. */
function quiet(noise) {
  const re = new RegExp(noise, 'i');
  for (const kind of ['error', 'warn']) {
    let real = console[kind];
    Object.defineProperty(console, kind, {
      configurable: true,
      // The one in place right now, not "whatever is there later": others wrap this and put themselves in.
      get: () => {
        const now = real;
        return (...a) => (a.some((x) => re.test(String(x?.message ?? x))) ? undefined : now(...a));
      },
      set: (f) => (real = f),
    });
  }
}

function inside() {
  const TAP = '[role=button],[role=link],[role=switch],[role=tab],[role=checkbox],[role=radio],[role=menuitem],[role=adjustable],button,a,input,textarea,[tabindex="0"]';
  const box = (e) => e.getBoundingClientRect();
  const onScreen = (r) => r.width > 1 && r.height > 1 && r.bottom > 2 && r.top < innerHeight - 2 && r.right > 2 && r.left < innerWidth - 2;

  /** Faded away, or hidden by an ancestor. */
  const shown = (e) => {
    let o = 1;
    let away = false;
    for (let x = e; x && x !== document.documentElement; x = x.parentElement) {
      const s = getComputedStyle(x);
      // A tab that is not the current one lies, complete, behind it.
      away ||= x.getAttribute('aria-hidden') === 'true';
      if (away && +s.zIndex < 0) return false;
      if (s.display === 'none' || s.visibility === 'hidden') return false;
      if (x.getAttribute('aria-hidden') === 'true' && x.dataset.korb !== '1' && !x.closest('[data-korb]')) {
        if (s.pointerEvents === 'none' && +s.opacity < 0.05) return false;
      }
      o *= +s.opacity;
      if (o < 0.12) return false;
    }
    return true;
  };

  /** Is a finger at this point really on the element, not on something above it? */
  const reachable = (e, x, y) => {
    const top = document.elementFromPoint(x, y);
    return !!top && (e.contains(top) || top.contains(e));
  };

  /** The visible part of an element, cut to the scrollers around it. */
  const visibleBox = (e) => {
    let { left, top, right, bottom } = box(e);
    for (let x = e.parentElement; x; x = x.parentElement) {
      const s = getComputedStyle(x);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const b = box(x);
        [left, top, right, bottom] = [Math.max(left, b.left), Math.max(top, b.top), Math.min(right, b.right), Math.min(bottom, b.bottom)];
      }
    }
    return { left: Math.max(0, left), top: Math.max(0, top), right: Math.min(innerWidth, right), bottom: Math.min(innerHeight, bottom) };
  };

  const label = (e) =>
    (e.getAttribute('aria-label') || (/^(INPUT|TEXTAREA)$/.test(e.tagName) ? e.value || e.placeholder : e.innerText) || '').replace(/[\s\u00A0\u202F]+/g, ' ').replace(/[\uE000-\uF8FF]/g, '').trim();

  const tappable = () => {
    const out = [];
    for (const e of document.querySelectorAll(TAP)) {
      const r = visibleBox(e);
      const w = r.right - r.left;
      const h = r.bottom - r.top;
      const field = /^(INPUT|TEXTAREA)$/.test(e.tagName);
      // An invisible field laid over something nicer to look at still takes the tap.
      if (w < 6 || h < 6 || !(field ? shown(e.parentElement) : shown(e))) continue;
      if (field && e.type === 'file') continue;
      // Another control sits on the middle of many rows: try a few places.
      const spots = [[0.5, 0.5], [0.3, 0.5], [0.15, 0.5], [0.7, 0.5], [0.5, 0.2], [0.5, 0.85], [0.08, 0.2], [0.92, 0.5]];
      const own = spots.map(([a, b]) => [r.left + w * a, r.top + h * b]).find(([x, y]) => {
        const top = document.elementFromPoint(x, y);
        return top && e.contains(top) && top.closest(TAP) === e;
      });
      const spot = own ?? spots.map(([a, b]) => [r.left + w * a, r.top + h * b]).find(([x, y]) => reachable(e, x, y));
      if (!spot) continue;
      const names = [label(e), field ? e.placeholder : '', (e.innerText || '').replace(/[\s\u00A0\u202F]+/g, ' ').trim()].filter(Boolean);
      out.push({
        label: names[0] ?? '', names, x: spot[0], y: spot[1], w, h, kind: field ? 'field' : e.getAttribute('role') || 'button',
        off: e.getAttribute('aria-disabled') === 'true' || e.disabled === true,
        on: e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-selected') === 'true',
      });
    }
    return out;
  };

  const words = () => {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walk.nextNode()) {
      const n = walk.currentNode;
      const t = n.data.replace(/[\uE000-\uF8FF\u{F0000}-\u{FFFFF}]/gu, '').replace(/[\s\u00A0\u202F]+/g, ' ').trim();
      const e = n.parentElement;
      if (!t || !e || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(e.tagName)) continue;
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (!onScreen(r) || !shown(e)) continue;
      const v = visibleBox(e);
      if (v.right - v.left < 3 || v.bottom - v.top < 3) continue;
      const x = Math.min(Math.max((Math.max(r.left, v.left) + Math.min(r.right, v.right)) / 2, 1), innerWidth - 1);
      const y = Math.min(Math.max((Math.max(r.top, v.top) + Math.min(r.bottom, v.bottom)) / 2, 1), innerHeight - 1);
      const top = document.elementFromPoint(x, y);
      if (top && !e.contains(top) && !top.contains(e)) {
        // Words that let a finger through do not answer: only count them as covered by a different layer.
        let through = false;
        for (let a = e; a; a = a.parentElement) {
          if (getComputedStyle(a).pointerEvents !== 'none') continue;
          const b = box(a);
          // A whole page that takes no touches is the one behind this one.
          through = b.height < innerHeight * 0.75;
          if (!through) break;
        }
        const layer = (z) => z.closest('[aria-modal=true],[role=dialog],[role=alertdialog]');
        if (!through || layer(top) !== layer(e)) continue;
      }
      out.push({ t, y: r.top, x: r.left });
    }
    for (const f of document.querySelectorAll('input,textarea')) {
      const r = visibleBox(f);
      if (r.right - r.left > 6 && r.bottom - r.top > 6 && shown(f) && f.type !== 'file') out.push({ t: f.value || `[${f.placeholder}]`, y: r.top, x: r.left });
    }
    return out.sort((a, b) => (Math.abs(a.y - b.y) < 6 ? a.x - b.x : a.y - b.y)).map((w) => w.t);
  };

  const re = (w) => new RegExp(w.src, w.flags);

  Object.assign(window, {
    korbLook: () => ({ words: words(), tap: tappable().filter((t) => t.label).map((t) => ({ label: t.label.slice(0, 90), kind: t.kind, off: t.off, on: t.on, x: Math.round(t.x), y: Math.round(t.y) })) }),
    korbSees: (w) => {
      const all = words();
      return all.some((t) => re(w).test(t)) || re(w).test(all.join(' '));
    },
    korbFind: (w, n, kind) => {
      const all = tappable().filter((t) => !kind || t.kind === kind);
      const hits = all.filter((t) => t.names.some((x) => re(w).test(x)));
      if (w.text) {
        const rank = (t) => Math.min(...t.names.map((x) => (x.toLowerCase() === w.text ? 0 : x.toLowerCase().startsWith(w.text) ? 1 : 2)));
        hits.sort((a, b) => rank(a) - rank(b));
      }
      return hits[n] ?? null;
    },
    /** Scroll the biggest scroller under the middle of the screen. Says whether it moved. */
    korbScroll: (by) => {
      for (const y of [0.55, 0.75, 0.35]) {
        for (let e = document.elementFromPoint(innerWidth / 2, innerHeight * y); e; e = e.parentElement) {
          if (e.scrollHeight - e.clientHeight > 8 && /auto|scroll/.test(getComputedStyle(e).overflowY)) {
            const was = e.scrollTop;
            e.scrollTop += by;
            if (Math.abs(e.scrollTop - was) > 2) return true;
          }
        }
      }
      return false;
    },
    /** Cheap picture of the screen, to notice when it stops changing. */
    korbPrint: () => {
      let s = '';
      for (const e of document.querySelectorAll(`${TAP},[style*="transform"],[style*="opacity"]`)) {
        const r = box(e);
        if (onScreen(r)) s += `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.height)};`;
      }
      return `${s}|${document.body.innerText.length}`;
    },
    /** Words that only a mistake can put on a screen. */
    korbOddWords: () => words().filter((t) => /\b(undefined|NaN|Infinity|\[object)\b|\{\{|\}\}/.test(t) || (/^[a-z][a-zA-Z]+(\.[a-z][a-zA-Z0-9]+){1,3}$/.test(t) && !/\.example$/.test(t))).slice(0, 4),
    /** Buttons a screen reader can only call "button". */
    korbNameless: () => {
      const page = words()[0] ?? '';
      return tappable().filter((t) => !t.label && t.kind !== 'field').map((t) => `a button without a name on “${page}”, at ${Math.round(t.x)},${Math.round(t.y)}`);
    },
    /** A field that asks for the cursor gets it on a phone. A browser skips one that is still sliding in. */
    korbCursor: () => {
      for (const f of document.querySelectorAll('input,textarea')) {
        const props = f[Object.keys(f).find((k) => k.startsWith('__reactProps$'))];
        if (props?.autoFocus && !f.dataset.asked && onScreen(box(f)) && shown(f.parentElement)) {
          if (document.activeElement !== f) f.focus();
          if (document.activeElement === f) f.dataset.asked = '1';
        }
      }
    },
    /** A phone presses nothing after a drag; a browser would. */
    korbNoClick: () => {
      const stop = (e) => {
        e.stopPropagation();
        e.preventDefault();
      };
      addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', stop, { capture: true }), 60);
    },
    korbAway: (gone) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (gone ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => gone });
      document.dispatchEvent(new Event('visibilitychange'));
    },
    korbReady: () => {
      const root = document.querySelector('#root');
      if (!window.__r || !root || root.innerText.trim().length < 4) return false;
      // A browser has no system question box, so the app's questions would go
      // unasked. Show them the way a phone does.
      for (const m of window.__r.getModules().values()) {
        if (/react-native-web\/dist\/(exports|cjs\/exports)\/Alert\/index/.test(m.verboseName || '')) {
          const A = (m.isInitialized ? m.publicModule.exports : window.__r(m.verboseName)).default;
          if (A) A.alert = window.korbAsk;
        }
      }
      return true;
    },
    korbGo: (path) => {
      for (const m of window.__r.getModules().values()) {
        if (/expo-router\/build\/imperative-api/.test(m.verboseName || '')) return m.publicModule.exports.router.push(path);
      }
    },
    korbAsk: (title, message, buttons, options) => {
      const wrap = document.createElement('div');
      wrap.setAttribute('role', 'alertdialog');
      wrap.setAttribute('aria-modal', 'true');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:99990;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font-family:-apple-system,system-ui,sans-serif';
      const card = document.createElement('div');
      card.style.cssText = 'width:270px;background:#f2f2f2;border-radius:14px;text-align:center;overflow:hidden;color:#000';
      card.innerHTML = '<div style="padding:19px 16px 16px"><div style="font-weight:600;font-size:17px"></div><div style="font-size:13px;margin-top:4px;line-height:17px"></div></div>';
      card.firstChild.children[0].textContent = title ?? '';
      card.firstChild.children[1].textContent = message ?? '';
      const list = buttons?.length ? buttons : [{ text: 'OK' }];
      const row = document.createElement('div');
      row.style.cssText = `display:flex;flex-direction:${list.length > 2 ? 'column' : 'row'};border-top:.5px solid #bbb`;
      for (const b of list) {
        const k = document.createElement('div');
        k.setAttribute('role', 'button');
        k.tabIndex = 0;
        k.textContent = b.text ?? 'OK';
        k.style.cssText = `flex:1;padding:12px 6px;font-size:17px;cursor:pointer;border:0 solid #bbb;border-left-width:.5px;border-top-width:${list.length > 2 ? '.5px' : 0};color:${b.style === 'destructive' ? '#d70015' : '#0066cc'};font-weight:${b.style === 'cancel' ? 600 : 400}`;
        k.onclick = () => {
          wrap.remove();
          b.onPress?.();
        };
        row.append(k);
      }
      card.append(row);
      wrap.append(card);
      if (options?.cancelable) wrap.onclick = (e) => e.target === wrap && (wrap.remove(), options.onDismiss?.());
      document.body.append(wrap);
    },
  });

  // Keeping the screen on is a phone's job; a hidden browser refuses and throws.
  try {
    navigator.wakeLock.request = async () => Object.assign(new EventTarget(), { released: false, release: async () => {} });
  } catch {}

  // Show the finger, so a film can be followed.
  const dot = document.createElement('div');
  dot.style.cssText = 'position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(20,20,20,.28);border:2px solid rgba(255,255,255,.85);z-index:99999;pointer-events:none;opacity:0;transition:opacity .35s';
  addEventListener('DOMContentLoaded', () => document.body.append(dot));
  const place = (e) => {
    dot.style.left = `${e.clientX}px`;
    dot.style.top = `${e.clientY}px`;
  };
  addEventListener('pointerdown', (e) => (place(e), (dot.style.transition = 'none'), (dot.style.opacity = 1)), true);
  addEventListener('pointermove', (e) => e.buttons && place(e), true);
  addEventListener('pointerup', () => ((dot.style.transition = 'opacity .5s'), (dot.style.opacity = 0)), true);
}
