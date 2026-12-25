/** Turns the results into one page to read: what went well, what did not, pictures and films. */
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** In the order in which somebody should care. */
export const KINDS = {
  crash: ['The app broke', 'bad'],
  stuck: ['A person would be stuck here', 'bad'],
  missing: ['Something expected did not happen', 'bad'],
  refused: ['The server said no', 'bad'],
  error: ['The app complained in its own log', 'warn'],
  'odd text': ['Text that looks like a mistake', 'warn'],
  'hard to find': ['Hard to find', 'warn'],
  'in the way': ['In the way', 'warn'],
  'nice to have': ['Nice to have', 'soft'],
  'no name': ['A button without a name, for people who use a screen reader', 'soft'],
};
const order = Object.keys(KINDS);
const rank = (k) => (order.indexOf(k) < 0 ? 99 : order.indexOf(k));
export const serious = (f) => KINDS[f.kind]?.[1] === 'bad' || !KINDS[f.kind];
const mark = { ok: 'As it should', look: 'Works, with remarks', bad: 'Needs a look' };
const state = (r) => (r.findings.some(serious) ? 'bad' : r.findings.some((f) => KINDS[f.kind][1] === 'warn') ? 'look' : 'ok');

export function report(results, { language, seconds }) {
  const by = { ok: 0, look: 0, bad: 0 };
  for (const r of results) by[state(r)]++;
  const same = new Map();
  for (const r of results) for (const f of r.findings) {
    const k = `${f.kind}|${f.text}`;
    if (!same.has(k)) same.set(k, { ...f, where: [] });
    same.get(k).where.push(`${r.title}: ${f.step}`);
  }
  const all = [...same.values()].sort((a, b) => rank(a.kind) - rank(b.kind));

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Korb, tried out by invented people</title>
<style>
:root{--paper:#f5f5ec;--ink:#17231b;--soft:#5b665d;--line:#d9dccd;--card:#fff;--ok:#2d7540;--look:#9a6700;--bad:#b3261e}
@media(prefers-color-scheme:dark){:root{--paper:#131a15;--ink:#eef2ea;--soft:#a3afa5;--line:#2f3a32;--card:#1b241e;--ok:#7fcf94;--look:#e8b84a;--bad:#ff9a90}}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1080px;margin:0 auto;padding:36px 20px 80px}h1{font-size:34px;line-height:1.15;margin:0 0 8px;text-wrap:balance}h2{font-size:22px;margin:44px 0 12px}h3{font-size:19px;margin:0}
p{margin:4px 0;max-width:70ch}.soft{color:var(--soft)}.sum{display:flex;gap:16px 28px;flex-wrap:wrap;margin:22px 0 0}.sum b{font-size:30px;display:block;line-height:1.1;font-variant-numeric:tabular-nums}
.ok{color:var(--ok)}.look{color:var(--look)}.bad{color:var(--bad)}
ul.f{list-style:none;margin:0;padding:0}ul.f li{border-top:1px solid var(--line);padding:12px 0;overflow-wrap:anywhere}ul.f b{display:block}ul.f span{color:var(--soft);font-size:14px;overflow-wrap:anywhere}
details.s{overflow:hidden;background:var(--card);border:1px solid var(--line);border-radius:14px;margin:12px 0}details.s>summary{cursor:pointer;padding:16px 18px;list-style:none;display:flex;gap:14px;align-items:baseline;flex-wrap:wrap}
summary::-webkit-details-marker{display:none}summary .t{flex:1 1 320px}summary:focus-visible{outline:3px solid var(--ok);outline-offset:2px;border-radius:14px}.in{padding:0 18px 18px}
.films{display:flex;gap:16px;overflow-x:auto;padding:4px 0 14px}.films figure{margin:0;flex:none}video{width:230px;border-radius:16px;border:1px solid var(--line);display:block;background:#000}
.steps{display:flex;gap:14px;overflow-x:auto;padding:4px 0 10px}.steps figure{margin:0;width:170px;flex:none}.steps img{width:170px;border-radius:12px;border:1px solid var(--line);display:block}figcaption{font-size:13.5px;line-height:1.35;margin-top:7px}
</style></head><body><main>
<h1>Korb, tried out by invented people</h1>
<p class="soft">${new Date().toISOString().slice(0, 10)}, app language ${esc(language)}, ${results.length} stories in ${Math.round(seconds)} seconds. Everyone and everything here is made up; no real lists were touched. The AI answers are stand-ins.</p>
<div class="sum"><div><b class="ok">${by.ok}</b>as it should</div><div><b class="look">${by.look}</b>works, with remarks</div><div><b class="bad">${by.bad}</b>needs a look</div></div>
<h2>What stood out</h2>
${all.length ? `<ul class="f">${all.map((f) => `<li><b class="${KINDS[f.kind]?.[1] === 'bad' ? 'bad' : KINDS[f.kind]?.[1] === 'warn' ? 'look' : ''}">${esc(KINDS[f.kind]?.[0] ?? f.kind)}</b>${esc(f.text)}<br><span>${esc([...new Set(f.where)].slice(0, 3).join('; '))}</span></li>`).join('')}</ul>` : '<p>Nothing.</p>'}
<h2>The stories</h2>
${results.map((r) => `<details class="s"${state(r) === 'bad' ? ' open' : ''}><summary><span class="t"><h3>${esc(r.title)}</h3><span class="soft">${esc(r.person)}</span></span><b class="${state(r)}">${mark[state(r)]}</b></summary><div class="in">
<p class="soft">Checks the promise “${esc(r.promise)}”. ${r.steps.length} steps.</p>
<div class="films">${r.films.map((f) => `<figure><video controls preload="none" playsinline src="${esc(f.file)}"${r.steps.find((s) => s.phone === f.who)?.shot ? ` poster="${esc(r.name)}/${esc(r.steps.find((s) => s.phone === f.who).shot)}"` : ''}></video><figcaption>Film: ${esc(f.who)}’s phone</figcaption></figure>`).join('')}</div>
<div class="steps">${r.steps.map((s) => `<figure>${s.shot ? `<img loading="lazy" src="${esc(r.name)}/${esc(s.shot)}" alt="Screen after: ${esc(s.title)}">` : ''}<figcaption><span class="${s.ok ? 'ok' : 'bad'}">${s.ok ? '✓' : '✕'}</span> ${esc(s.title)}${s.fact ? `<br><span class="soft">${esc(s.fact)}</span>` : ''}${s.error ? `<br><span class="bad">${esc(s.error.slice(0, 160))}</span>` : ''}</figcaption></figure>`).join('')}</div>
</div></details>`).join('\n')}
</main></body></html>`;
}
