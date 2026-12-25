export default {
  title: 'When the free month of Plus is over',
  person: 'Alex did not subscribe. The everyday things have to keep working.',
  promise: 'Your lists, backup, sharing, cards and predictions cost nothing',
  async run({ phone, alex, server }) {
    const home = alex({ trial: 'over' });
    const p = await phone('alex', { holds: home.me });
    await p.step('Uses the list as always', async () => {
      await p.tap(/^Weekly shop/);
      await p.tap('Add item');
      await p.type(null, 'Salt', { enter: true });
      await p.tap('Cancel');
      await p.expect(() => server.t.list_items.some((i) => i.item_key === 'salt'), 'adding to a list is free');
      await p.back();
    });
    await p.step('Uses the pantry as always', async () => {
      await p.tap('Pantry');
      await p.expect('Running low', 'predictions are free');
    });
    await p.step('Sees what Plus would add in Insights', async () => {
      await p.tap('Insights');
      await p.expect(/Plus/, 'it should say what belongs to Plus');
      await p.scroll(500);
    });
    await p.step('Opens the Plus page and leaves it again', async () => {
      await p.scroll(-3000);
      await p.tap(/Korb Plus|Plus/);
      await p.expect(/month|year|free/i, 'the page should say what it costs or that it cannot be bought yet');
      // The cross in the corner: it has no name to find it by, see “no name”.
      if (await p.find(/^(close|back)$/i)) await p.back();
      else await p.at(361, 22);
      await p.expect('Insights', 'leaving the page should lead back');
    });
    await p.step('Tries to add a second household', async () => {
      p.expectRefusal = true;
      await p.tap('Settings');
      await p.tap(/^Add a household/);
      await p.settle();
      await p.expect(/Plus|household/i);
      p.expectRefusal = false;
    });
  },
};
