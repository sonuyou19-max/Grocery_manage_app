const field = (p) => p.pg.evaluate(() => document.activeElement?.value ?? null);

/** Everything a person takes back: a delete, a wrong list, a question they do not want to answer yet. */
export default {
  title: 'Second thoughts',
  person: 'Alex deletes the wrong thing, puts things on the wrong list, and is not sure.',
  promise: 'Beautiful, fast, and calm',
  async run({ phone, alex, server }) {
    const home = alex();
    // Korb does not know which list butter belongs on, so it has to ask.
    const butter = server.t.pantry_items.find((i) => i.item_key === 'butter');
    Object.assign(butter, { home_list_id: null, last_purchased_at: new Date(Date.now() - 13 * 864e5).toISOString() });
    const on = (list, name) => server.t.list_items.filter((i) => i.list_id === list.id && i.item_key === name);
    const p = await phone('alex', { holds: home.me });

    await p.step('Swipes the coffee away and wants it back', async () => {
      const was = { ...on(home.weekly, 'coffee')[0] };
      await p.tap(/^Weekly shop/);
      await p.swipe(/^Coffee/, 'left');
      if (await p.find('Delete')) await p.tap('Delete');
      await p.expect(() => on(home.weekly, 'coffee').length === 0, 'the coffee should be gone');
      await p.expect('Coffee removed', 'and Korb should say so');
      await p.shot();
      await p.tap('Undo');
      await p.expect(() => on(home.weekly, 'coffee').length === 1, 'one tap should bring it back');
      const now = on(home.weekly, 'coffee')[0] ?? {};
      await p.expect(() => now.price_cents === was.price_cents && now.category === was.category, 'with its price and its aisle');
    });
    await p.step('Deletes the bread from its own page and wants it back', async () => {
      await p.tap(/^Bread/, { kind: 'button' });
      await p.tap('Remove from list');
      await p.expect('Bread removed', 'the way back should show once the page is gone');
      await p.expect(() => on(home.weekly, 'bread').length === 0);
      await p.tap('Undo');
      await p.expect(() => on(home.weekly, 'bread').length === 1, 'the bread should be back');
    });
    await p.step('Moves the milk to the other list', async () => {
      await p.tap(/^Milk/, { kind: 'button' });
      await p.tap('Move to another list', { scroll: true });
      await p.expect('Move Milk to');
      await p.expectGone(/^Weekly shop, /, 'the list it is on is not somewhere to move it');
      await p.shot();
      await p.tap(/^Sunday brunch/);
      await p.expect('Moved to Sunday brunch: Milk');
      await p.expect(() => on(home.brunch, 'milk').length === 1 && on(home.weekly, 'milk').length === 0, 'the milk should be on one list, the other one');
      const m = on(home.brunch, 'milk')[0] ?? {};
      await p.expect(() => m.quantity === 2 && m.unit === 'L' && m.price_cents === 238, 'with its amount and its price');
      await p.tap('Undo');
      await p.expect(() => on(home.weekly, 'milk').length === 1 && on(home.brunch, 'milk').length === 0, 'and back again');
    });
    await p.step('Moves something the other list has already', async () => {
      await p.tap('Add item');
      await p.type(null, 'Salmon', { enter: true });
      await p.tap('Cancel');
      await p.tap(/^Salmon/, { kind: 'button' });
      await p.tap('Move to another list', { scroll: true });
      await p.tap(/^Sunday brunch/);
      await p.expect('Already on Sunday brunch: Salmon');
      await p.expect(() => on(home.weekly, 'salmon').length === 1 && on(home.brunch, 'salmon').length === 1, 'nothing should be moved or lost');
    });
    await p.step('Moves the bread to a list that does not exist yet', async () => {
      await p.tap(/^Bread/, { kind: 'button' });
      await p.tap('Move to another list', { scroll: true });
      await p.tap(/^New list/);
      await p.type(null, 'Bakery run', { enter: true });
      const made = () => server.t.shopping_lists.find((l) => l.name === 'Bakery run');
      await p.expect(() => made() && on(made(), 'bread').length === 1 && on(home.weekly, 'bread').length === 0, 'the new list should be there, with the bread on it');
      await p.expect('Weekly shop', 'and Alex should still be on the list they were on');
      await p.shot();
    });
    await p.step('Looks at the name of the shop', async () => {
      await p.tap('Start shopping');
      await p.expect(/^Rewe$/m, 'the shop has a name, not “rewe”');
      await p.expectGone(/^rewe$/m, undefined, { wait: 300 });
      await p.tap('Close');
    });
    await p.step('Goes through the pantry one by one and does not know which list', async () => {
      await p.pg.evaluate(() => window.korbGo('/vibe-check'));
      await p.settle();
      for (let i = 0; i < 8 && !(await p.sees('Butter', { wait: 700 })); i++) await p.tap(/^Still good/);
      await p.expect('Butter');
      await p.tap(/^Add to list/);
      await p.expect(/Add Butter to/, 'Korb should ask which list');
      await p.pg.keyboard.press('Escape');
      await p.settle();
      if (await p.find(/^Close$/)) await p.at(195, 60);
      await p.expect('Butter', 'the card should come back: it has not been answered');
      await p.expect(() => !server.t.list_items.some((i) => i.item_key === 'butter'), 'and nothing should be on a list');
      await p.tap(/^Add to list/);
      await p.tap(/^Sunday brunch/);
      await p.expect(() => on(home.brunch, 'butter').length === 1, 'the second time it should go where it was sent');
    });
    await p.step('Corrects the name of the home', async () => {
      await p.start();
      await p.tap('Settings');
      await p.tap(/^Home/);
      await p.tap(/rename/i);
      await p.pg.waitForTimeout(400);
      const name = await field(p);
      await p.expect(() => name === 'Home', `the field should start with the name it has, it says “${name}”`);
      await p.type(null, ' and garden', { enter: true });
      await p.expect(() => server.t.households[0].name === 'Home and garden', 'the new name should be saved');
    });
  },
};
