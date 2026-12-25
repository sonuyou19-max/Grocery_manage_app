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
    await p.step('Looks at the basket and the staples', async () => {
      await p.scroll(-9999);
      await p.tap('Food');
      await p.settle();
      const { words } = await p.look();
      const shares = words.filter((w, i) => /^\d+$/.test(w) && words[i + 1] === '%').map(Number);
      const all = shares.reduce((a, b) => a + b, 0);
      await p.expect(() => shares.length > 2 && Math.abs(all - 100) <= 1, `the shares of the basket add up to ${all} percent`);
      await p.tap(/^View all \d+ staples/);
      await p.expect('Bananas');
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
  },
};
