export default {
  title: 'No signal in the shop',
  person: 'Alex is in the basement of the supermarket, without a bar of reception.',
  promise: 'Nothing you do is lost',
  async run({ phone, alex, server }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    const row = (name) => server.t.list_items.find((i) => i.item_key === name && i.list_id === home.weekly.id);
    await p.step('Opens the list, then loses the signal', async () => {
      await p.tap(/^Weekly shop/);
      p.signal(false);
    });
    await p.step('Ticks milk and bread anyway', async () => {
      await p.tap('Start shopping');
      await p.tap(/^Milk/);
      await p.tap(/^Bread/);
      await p.expect('2 of 5');
      await p.tap('Finish shopping');
      if (row('milk').checked) throw new Error('the tester is wrong: the server cannot know yet');
    });
    await p.step('Adds something without signal', async () => {
      await p.tap('Add item');
      await p.type(null, 'Batteries', { enter: true });
      await p.tap('Cancel');
      await p.expect('Batteries');
    });
    await p.step('Deletes the tomatoes, wants them back, and moves the coffee', async () => {
      await p.swipe(/^Tomatoes/, 'left');
      if (await p.find('Delete')) await p.tap('Delete');
      await p.tap('Undo');
      await p.expect('Tomatoes');
      await p.tap(/^Coffee/, { kind: 'button' });
      await p.tap('Move to another list', { scroll: true });
      await p.tap(/^Sunday brunch/);
      await p.expectGone(/^Coffee$/m, 'the coffee should have left this list');
      if (server.t.list_items.some((i) => i.list_id === home.brunch.id && i.item_key === 'coffee')) throw new Error('the tester is wrong: the server cannot know yet');
    });
    await p.step('Closes and opens Korb, still without signal', async () => {
      await p.start();
      await p.expect('Weekly shop', 'the lists should open without a connection');
      await p.tap(/^Weekly shop/);
      await p.expect('Batteries', 'what was added without signal should still be there', { scroll: true });
      await p.expect('Tomatoes', 'and what was taken back', { scroll: true });
      await p.expectGone(/^Coffee$/m, 'and the coffee should still be on the other list');
    });
    await p.step('Walks out and has signal again', async () => {
      p.signal(true);
      await p.away();
      await p.expect(() => row('milk').checked && row('bread').checked, 'both ticks should have been sent', { wait: 20000 });
      await p.expect(() => !!row('batteries'), 'the batteries should have been sent');
      await p.expect(() => server.t.list_items.filter((i) => i.item_key === 'batteries').length === 1, 'and only once');
      const lists = (name) => server.t.list_items.filter((i) => i.item_key === name).map((i) => i.list_id).join();
      await p.expect(() => lists('coffee') === home.brunch.id, 'the coffee should be on the other list, once');
      await p.expect(() => lists('tomatoes') === home.weekly.id, 'the tomatoes should be back, once');
    });
  },
};
