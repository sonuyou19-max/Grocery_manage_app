/**
 * Stand-ins for the AI helpers. They answer in the real shape and after a
 * believable wait, so a story can follow what the app does with an answer. They
 * say nothing about how GOOD the real AI is: `pnpm check:recipe-set` and the
 * receipt tests are for that.
 */
const SHOP = [
  [/milk|milch|cheese|yogh?urt|butter|egg|cream|feta/, 'dairy_eggs', 'protein'],
  [/bread|bagel|roll|croissant|brot/, 'bakery', 'grain'],
  [/chicken|beef|fish|salmon|ham/, 'meat_fish', 'protein'],
  [/apple|banana|tomato|avocado|onion|garlic|potato|spinach|lemon|carrot|pepper|cucumber/, 'fruit_veg', 'fruit_veg'],
  [/coffee|tea|juice|water|wine|beer/, 'drinks', null],
  [/soap|paper|detergent|bags|batter/, 'household', 'nonfood'],
  [/shampoo|tooth|soap/, 'personal_care', 'nonfood'],
  [/ice cream|frozen/, 'frozen', null],
  [/pasta|rice|flour|oil|oats|spaghetti|sugar|salt/, 'pantry', 'grain'],
];
/** A picture only where it is the thing itself: a wrong one makes the app match the wrong things. */
const FACE = { milk: '🥛', banana: '🍌', tomato: '🍅', egg: '🥚', coffee: '☕', bread: '🍞', garlic: '🧄', avocado: '🥑', cheese: '🧀', butter: '🧈', rice: '🍚' };
const about = (name) => {
  const n = name.toLowerCase();
  const hit = SHOP.find(([re]) => re.test(n));
  return { category: hit?.[1] ?? 'other', emoji: Object.entries(FACE).find(([k]) => n.includes(k))?.[1] ?? null, group: hit?.[2] ?? null };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (body) => ({ status: 200, body });

/** "we're out of milk, 2 avocados and 500g pasta" */
function sentence(text) {
  return text
    .replace(/^(we('|’)?re out of|we need|i need|please get|buy)\s+/i, '')
    .split(/,|\band\b|\n/i)
    .map((s) => s.trim().replace(/[.!]$/, ''))
    .filter(Boolean)
    .map((s) => {
      const m = /^(?:(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)?\s+)?(.+)$/i.exec(s);
      const unit = m[2] ? { kg: 'kg', g: 'g', ml: 'ml', l: 'L' }[m[2].toLowerCase()] : null;
      const name = m[3][0].toUpperCase() + m[3].slice(1);
      return { name, ...about(name), quantity: m[1] ? Number(m[1].replace(',', '.')) : null, unit };
    });
}

export const line = (raw, product, cents, x = {}) => ({
  raw, kind: 'item', product, expanded: product, translated: null, brand: null, section: null, multiplier: null,
  multiplierDp: null, unit: null, packSize: null, packUnit: null, unitPriceCents: null, unitPriceDp: null,
  totalCents: cents, confidence: 'high', ...about(product), group: undefined, ...x,
});

/** Printed once: the same paper says the same time however often it is scanned. */
const PRINTED = new Date(Date.now() - 36e5);

/** One ordinary weekly receipt. `at` lets two scans be two different shops. */
export function receipt({ store = 'rewe', at = PRINTED, lines } = {}) {
  const rows = lines ?? [
    line('WEIHENST. H-MILCH 3,5%', 'Milk', 238, { multiplier: 2, unitPriceCents: 119, unitPriceDp: 2, multiplierDp: 0 }),
    line('BANANEN', 'Bananas', 169),
    line('BIO EIER 10ER', 'Eggs', 299),
    line('KAFFEE GEMAHLEN', 'Coffee', 599),
  ];
  const sum = rows.reduce((n, r) => n + r.totalCents, 0);
  return {
    store, purchasedAt: at.toISOString().slice(0, 16), decimalComma: true, currency: 'EUR', language: 'de',
    fingerprint: `${store}-${sum}-${at.toISOString().slice(0, 16)}`, model: 'stand-in', reconciled: true, paidRead: true,
    problems: [], badLines: [], goodsCents: sum, depositCents: 0, discountCents: 0, paidCents: sum, articleCount: rows.length, lines: rows,
  };
}

/** A step as the helper sends it: `time` is where the timer hangs, and how long. */
const cook = (text, uses, time, seconds) => ({
  text, uses, timers: time ? [{ at: text.indexOf(time), len: time.length, seconds }] : [],
});
export const STEPS = [
  cook('Boil the spaghetti in salted water for 10 minutes.', [0], '10 minutes', 600),
  cook('Fry the garlic in the olive oil for 1 minute.', [2, 3], '1 minute', 60),
  cook('Add the tomatoes and let the sauce simmer for 15 minutes.', [1], '15 minutes', 900),
  cook('Toss the spaghetti with the sauce and the parmesan.', [4]),
];

export const RECIPE = {
  name: 'Tomato pasta', servings: 2, minutes: 25, source: 'structured',
  items: [
    ['Spaghetti', 250, 'g'], ['Tomatoes', 400, 'g'], ['Garlic', 2, 'pcs'], ['Olive oil', 30, 'ml'], ['Parmesan cheese', 50, 'g'],
  ].map(([name, quantity, unit]) => ({ name, quantity, unit, ...about(name) })),
};

/**
 * Like the real one it reads on when the phone has hung up, and is asked again
 * by the key the phone chose. The ingredients first, then a website's steps.
 */
const readings = new Map();
const STEPS_LATER = 2200;
async function readRecipe({ key, look, url = '', text = '', ingredients }) {
  if (look && !readings.has(key)) return { status: 404, body: { error: 'nothing under this key' } };
  if (!readings.has(key)) readings.set(key, { from: Date.now(), url, text, only: !!ingredients });
  const it = readings.get(key);
  const takes = /slow/.test(it.url) ? 7000 : 1800;
  if (!look) await wait(takes);
  const since = Date.now() - it.from;
  if (since < takes) return { status: 202, body: { status: 'running' } };
  if (/unreachable|nowhere/.test(it.url)) return { status: 422, body: { error: 'unreachable' } };
  if (/norecipe/.test(it.url + it.text)) return { status: 422, body: { error: 'no_recipe' } };
  const steps = /nosteps/.test(it.url) ? null : STEPS;
  if (it.only) return ok({ steps });
  return ok(it.url && steps && since < takes + STEPS_LATER ? { ...RECIPE, more: true } : { ...RECIPE, steps });
}

export async function answer(name, body) {
  switch (name) {
    case 'categorize':
      await wait(500);
      return ok({ ...about(String(body.name ?? '')), unit: null, carbon: 'low' });
    case 'quick-add-parse': {
      await wait(1200);
      const items = sentence(String(body.text ?? ''));
      return ok({ items, language: 'en' });
    }
    case 'receipt-scan':
      await wait(2500);
      return ok(receipt());
    case 'receipt-match':
      await wait(600);
      return ok({ matches: [] });
    case 'recipe-import':
      return readRecipe(body);
    case 'recipe-steps':
      await wait(2200);
      return ok({ steps: STEPS });
    case 'suggest-swaps':
      await wait(1000);
      return ok({
        ok: true, cached: false,
        tiers: ['Oat milk', 'Soy milk', 'Tofu'].map((n) => ({ name: n, emoji: '🌱', category: 'dairy_eggs', group: 'protein' })),
      });
    case 'weekly-recap':
      await wait(1500);
      return ok({ recap: 'A calm week: one shop and nothing ran out. Milk is what you buy most often.' });
    case 'notify-join':
      return ok({ ok: true });
    default:
      return { status: 404, body: { error: `no helper ${name}` } };
  }
}
