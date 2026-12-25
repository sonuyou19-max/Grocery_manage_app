const euro = (s) => Math.round(parseFloat(s.replace(/[^\d,]/g, '').replace(',', '.')) * 100);

/** Reads a page from top to bottom, a little at a time, and keeps the lines in order. */
async function readAll(p) {
  const all = [];
  for (let i = 0; i < 9; i++) {
    const { words } = await p.look();
    // Where the last screenful overlaps this one, carry on after it.
    let k = Math.min(words.length, all.length);
    while (k && all.slice(-k).join('|') !== words.slice(0, k).join('|')) k--;
    all.push(...words.slice(k));
    if (!(await p.scroll(300))) break;
  }
  return all;
}

/** Name → cents, for the rows after a heading and before the next one. */
function rows(lines, names) {
  const out = new Map();
  lines.forEach((w, i) => {
    if (names.includes(w) && /^€/.test(lines[i + 1] ?? '')) out.set(w, euro(lines[i + 1]));
  });
  return out;
}
const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);

export default {
  title: 'Where the money went',
  person: 'Alex does not trust apps that do sums, and adds everything up again.',
  promise: 'Your basket balance, your staples, and a year of spending history',
  async run({ phone, alex }) {
    const p = await phone('alex', { holds: alex().me });
    await p.step('Adds up the kinds of food and the shops', async () => {
      await p.tap('Insights');
      await p.expect('Total logged', undefined, { scroll: true });
      const lines = await readAll(p);
      const total = euro(lines[lines.indexOf('Total logged') + (/^€/.test(lines[lines.indexOf('Total logged') + 1]) ? 1 : -1)]);
      const kinds = rows(lines, ['Fruit & Veg', 'Meat & Fish', 'Dairy & Eggs', 'Bakery', 'Pantry', 'Drinks', 'Household', 'Frozen', 'Snacks', 'Other']);
      const shops = rows(lines, ['Rewe', 'Aldi', 'Lidl', 'Edeka', 'dm', 'Penny', 'Kaufland']);
      await p.expect(() => sum(kinds) === total, `the kinds of food add up to ${sum(kinds) / 100}, the total says ${total / 100}`);
      await p.expect(() => sum(shops) === total, `the shops add up to ${sum(shops) / 100}, the total says ${total / 100}`);
    });
    await p.step('Reads where it would be cheaper', async () => {
      // The last coffee came from Aldi, the cheapest of the four. The last milk did not.
      await p.scroll(-9999);
      await p.expect('Cheaper elsewhere', undefined, { scroll: true, wait: 12000 });
      await p.scroll(300);
      await p.tap(/^View all \d+ savings/, { scroll: true });
      await p.pg.waitForTimeout(500);
      const { words } = await p.look();
      const said = words.join(' ');
      const now = [...said.matchAll(/€ ?([\d,]+) at \w+ you last paid € ?([\d,]+)/g)].map((m) => [euro(m[1]), euro(m[2])]);
      await p.expect(() => now.length > 1 && now.every(([there, paid]) => there < paid), `every hint should be cheaper than what was paid last: ${JSON.stringify(now)}`);
      await p.expect(/Milk/, 'milk was last bought at the dearer shop');
      await p.shot();
      const sheet = words.slice(words.lastIndexOf('Cheaper elsewhere'));
      await p.expect(() => !sheet.includes('Coffee'), 'coffee is bought at the cheap shop already, that is not news');
      await p.tap(/^Milk/, { n: 0 });
      await p.expect(/usual price|all purchases/i, 'tapping one should open its prices');
      await p.pullDown();
    });
    await p.step('Looks at the basket and the staples', async () => {
      await p.scroll(-9999);
      await p.tap('Food');
      await p.settle();
      const { words } = await p.look();
      const shares = words.filter((w, i) => /^\d+$/.test(w) && words[i + 1] === '%').map(Number);
      const all = shares.reduce((a, b) => a + b, 0);
      await p.expect(() => shares.length > 2 && Math.abs(all - 100) <= 1, `the shares of the basket add up to ${all} percent`);
      await p.tap('Last 30 days');
      await p.tap('Last 12 months');
      await p.tap(/^View all \d+ staples/, { scroll: true });
      await p.expect('Bananas');
      await p.expect(/Last 12 months · \d+ in total/, 'the full list should say which months it is about');
      await p.shot();
      await p.pullDown();
    });
    await p.step('Looks at the climate side', async () => {
      await p.scroll(-9999);
      await p.tap('Climate');
      await p.settle();
      const { words } = await p.look();
      const shares = words.filter((w, i) => /^\d+$/.test(w) && words[i + 1] === '%').map(Number);
      const all = shares.reduce((a, b) => a + b, 0);
      await p.expect(() => shares.length === 3 && Math.abs(all - 100) <= 1, `low, medium and high add up to ${all} percent`);
      await p.expect(/out of 100/);
    });
    await p.step('Asks the climate mix about a whole year', async () => {
      const count = async () => Number((await p.words()).match(/(\d+) purchases/)?.[1]);
      const short = await count();
      await p.tap('Last 30 days');
      await p.tap('Last 12 months');
      const year = await count();
      await p.expect(() => year > short, `a year should hold more than the ${short} purchases of a month, the card says ${year}`);
      await p.tap('See your heavy hitters', { scroll: true });
      await p.expect('Last 12 months', 'the page behind the card should be about the same year');
      const there = await count();
      await p.expect(() => there === year, `the card counts ${year} purchases, its page ${there}`);
      await p.shot();
      await p.tap('Last 12 months');
      await p.tap('Last 3 months');
      const quarter = await count();
      await p.back();
      await p.scroll(-9999);
      await p.expect('Last 3 months', 'and what is chosen there should be on the card afterwards');
      const back = await count();
      await p.expect(() => back === quarter && back < year, `the page counted ${quarter} purchases, the card now says ${back}`);
    });
  },
};
