export default {
  title: 'The weekly shop, from plan to pantry',
  person: 'Alex has used Korb for months and does the big shop.',
  promise: 'This week’s list, ready before you run out',
  async run({ phone, alex, server }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    await p.step('Lets Korb build this week’s list', async () => {
      await p.tap(/^Build this week/);
      await p.expect(/Eggs|Bananas/, 'what runs low should be suggested');
      await p.tap(/^Add \d+ item/);
      await p.tap(/^Weekly shop/);
      await p.expect(() => server.t.list_items.some((i) => i.item_key === 'eggs'), 'the suggestions should be on a list now');
    });
    await p.step('Says it in one sentence', async () => {
      if (!(await p.sees('Quick add', { wait: 2500 }))) await p.tap(/^Weekly shop/);
      await p.tap('Quick add');
      await p.type(null, 'we’re out of butter, 2 avocados and 500g rice');
      await p.tap('Add with AI');
      await p.expect(/avocado/i, 'the sentence should become separate things', { wait: 8000 });
      await p.tap(/^Add \d|^Add to/);
      await p.expect(() => server.t.list_items.some((i) => /avocado/i.test(i.name) && Number(i.quantity) === 2), 'two avocados should be saved as two');
    });
    await p.step('Corrects a price', async () => {
      await p.tap(/^€ 2,29/);
      await p.type('2,29', '1,99', { clear: true });
      await p.tap('Done');
      await p.expect('€ 1,99', 'the new price should show on the list');
    });
    await p.step('Wants three packs of milk', async () => {
      await p.tap(/^Milk/);
      await p.tap('One more');
      await p.tap('One more');
      await p.tap('Done');
      await p.expect(() => server.t.list_items.find((x) => x.list_id === home.weekly.id && x.item_key === 'milk').packs === 3, 'three packs should be saved');
    });
    await p.step('Goes shopping and ticks everything off', async () => {
      await p.tap('Start shopping');
      await p.expect(/3 ?[×x]|[×x] ?3/, 'in the shop it should say three packs of milk, or Alex comes home with one');
      for (let i = 0; i < 40; i++) {
        const l = await p.look();
        const open = server.t.list_items.filter((x) => x.list_id === home.weekly.id && !x.checked).map((x) => x.name.toLowerCase());
        const next = l.tap.find((t) => t.kind === 'checkbox' && open.some((o) => t.label.toLowerCase().startsWith(o)));
        if (!next) {
          if (!(await p.scroll(300))) break;
          continue;
        }
        await p.at(next.x, next.y);
        await p.pg.waitForTimeout(250);
      }
      await p.expect(() => !server.t.list_items.some((x) => x.list_id === home.weekly.id && !x.checked), 'every tick should be saved');
    });
    await p.step('Finishes', async () => {
      if (await p.find('Finish shopping')) await p.tap('Finish shopping');
      else if (await p.find(/done|finish/i)) await p.tap(/done|finish/i);
      await p.settle();
    });
    await p.step('The pantry knows about it', async () => {
      for (let i = 0; i < 3 && !(await p.find('Pantry', { kind: 'tab' })); i++) await p.back();
      await p.tap('Pantry');
      await p.tap(/^In stock/);
      await p.expect('Milk', 'milk was just bought, so it should be in stock', { scroll: true });
    });
  },
};
