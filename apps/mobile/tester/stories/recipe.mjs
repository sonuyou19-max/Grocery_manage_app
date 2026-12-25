export default {
  title: 'From a recipe to a shopping list',
  person: 'Alex found a recipe online and wants the ingredients.',
  promise: 'Turn a recipe into a list',
  async run({ phone, alex, server }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    const open = async () => {
      await p.tap('Create something new');
      await p.tap('Import a recipe');
    };
    await p.step('Pastes a link that leads nowhere', async () => {
      p.expectRefusal = true;
      await open();
      await p.type(/paste|link/i, 'https://nowhere.example/recipe');
      await p.tap(/^(get|import|read|find|pull)/i);
      await p.expect(/open|reach|paste|copy/i, 'a dead link should be explained, with a way out', { wait: 8000 });
      p.expectRefusal = false;
    });
    await p.step('Pastes a good link', async () => {
      await p.type(/nowhere|paste|link/i, 'https://food.example/tomato-pasta', { clear: true });
      await p.tap(/^(get|import|read|find|pull)/i);
      await p.expect('Tomato pasta', undefined, { wait: 12000 });
      await p.expect('Garlic', undefined, { scroll: true });
    });
    await p.step('Cooks for four instead of two', async () => {
      await p.tap(/more servings|increase|\+|plus/i).catch(() => p.tap(/serving/i));
      await p.tap(/more servings|increase|\+|plus/i).catch(() => {});
      await p.expect(/500 g/, 'the amounts should follow the number of people', { scroll: true });
    });
    await p.step('Leaves out the garlic and saves the rest', async () => {
      await p.tap(/^Garlic/);
      await p.tap(/^(Add|Create|Save|Make)/);
      await p.settle();
      if (await p.find(/^(Weekly shop|New list)/)) await p.tap(/^New list|^Weekly shop/);
      await p.expect(() => server.t.list_items.some((x) => /parmesan/.test(x.item_key)), 'the ingredients should be on a list');
      await p.expect(() => !server.t.list_items.some((x) => x.item_key === 'garlic'), 'the garlic was left out');
    });
  },
};
