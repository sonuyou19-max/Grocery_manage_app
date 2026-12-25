export default {
  title: 'Korb asks before it uses an AI',
  person: 'Alex is careful with data and has never been asked.',
  promise: 'Nothing goes to an AI before a yes',
  async run({ phone, alex, server }) {
    const home = alex();
    const list = server.t.list_items.find((x) => x.list_id === home.weekly.id);
    server.t.list_items.push({ ...list, id: crypto.randomUUID(), name: 'Zorbelflakes', item_key: 'zorbelflakes', category: 'other', checked: false, price_cents: null });
    const p = await phone('alex', { holds: home.me, ai: null });
    const sent = () => server.log.filter((e) => /functions\/v1\/(?!notify)/.test(e.path ?? e.url ?? '')).length;
    await p.step('Looks around, and nothing is sent', async () => {
      await p.tap('Insights', { kind: 'tab' });
      await p.expect('Sum up my week', 'the weekly text is offered, not written', { scroll: true });
      await p.tap('Lists', { kind: 'tab' });
      await p.expect(() => sent() === 0, 'nothing may go to an AI yet');
    });
    await p.step('Says no when quick add asks', async () => {
      await p.tap(/^Weekly shop/);
      await p.tap('Quick add');
      await p.type(null, '2 avocados and 500g rice');
      await p.tap('Add with AI');
      await p.expect('May Korb ask an AI for help?');
      await p.expect(/Anthropic/, 'it should say who gets it', { scroll: true });
      await p.tap('No, without AI');
      await p.expect('Add with AI', 'the words should still be there to use another way');
      await p.expect(() => sent() === 0, 'a no means nothing is sent');
      await p.back();
    });
    await p.step('Sees it is off in Settings, and switches it on', async () => {
      for (let i = 0; i < 3 && !(await p.find('Settings', { kind: 'tab' })); i++) await p.back();
      await p.tap('Settings', { kind: 'tab' });
      await p.expect(/Off\. Nothing is sent/, undefined, { scroll: true });
      await p.tap(/^AI help/);
      await p.tap('Yes, use AI');
      await p.expect(/On, for receipts/, 'the row should say it is on');
    });
    await p.step('What was written down before gets its aisle', async () => {
      await p.expect(() => server.log.some((e) => /categorize/.test(e.path ?? e.url ?? '')), 'the unknown item should be sorted now', { wait: 6000 });
    });
    await p.step('Imports a recipe without being asked again', async () => {
      await p.tap('Lists', { kind: 'tab' });
      await p.tap('Create something new');
      await p.tap('Import a recipe');
      await p.type(/paste|link/i, 'https://food.example/tomato-pasta');
      await p.tap(/^(get|import|read|find|pull)/i);
      await p.expect('Tomato pasta', undefined, { wait: 12000 });
    });
  },
};
