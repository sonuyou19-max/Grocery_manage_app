import { recipe } from '../homes.mjs';

/** Taps around without a plan, the way a child with a phone does. The seed makes a walk repeatable: KORB_SEED=7 */
export default {
  title: 'Tapping around without a plan',
  person: 'Somebody who has never seen Korb and touches everything.',
  promise: 'No crash, no dead end, no blank screen',
  async run({ phone, alex, server }) {
    const home = alex();
    recipe(server, home.home);
    recipe(server, home.home, { name: 'Pasta without steps', steps: null });
    const p = await phone('alex', { holds: home.me });
    let x = Number(process.env.KORB_SEED ?? 7) * 7919;
    const dice = (n) => ((x = (x * 48271) % 2147483647), x % n);
    const tapped = new Map();
    const leave = /sign out|delete account|preview/i;
    const until = Date.now() + 42e3;
    let taps = 0;
    for (let leg = 1; leg <= 6 && Date.now() < until; leg++) {
      await p.step(`Walk ${leg}`, async () => {
        for (let i = 0; i < 9 && Date.now() < until; i++) {
          const l = await p.look();
          if (l.words.length < 2 && !l.tap.length) throw new Error('the screen is blank');
          const open = l.tap.filter((t) => !t.off && !leave.test(t.label));
          if (!open.length) throw new Error(`nothing can be tapped here: ${l.words.slice(0, 12).join(' / ')}`);
          // Rather something new than the same thing again.
          open.sort((a, b) => (tapped.get(a.label) ?? 0) - (tapped.get(b.label) ?? 0));
          const t = open[dice(Math.min(5, open.length))];
          tapped.set(t.label, (tapped.get(t.label) ?? 0) + 1);
          p.now = `Walk ${leg}: tapping “${t.label.slice(0, 50)}”`;
          await p.pg.mouse.click(t.x, t.y);
          if (t.kind === 'field') await p.pg.keyboard.type(['3', 'Tea', '12,50'][dice(3)]);
          taps++;
          await p.settle(1300, 200);
        }
      });
    }
    p.steps.at(-1).fact = `${taps} taps, ${tapped.size} different things`;
  },
};
