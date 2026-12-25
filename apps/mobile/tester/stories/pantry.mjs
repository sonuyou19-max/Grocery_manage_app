export default {
  title: 'Looking after the pantry',
  person: 'Alex checks what is at home.',
  promise: 'Restock reminders that learn your pace',
  async run({ phone, alex, server }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    const row = (k) => server.t.pantry_items.find((i) => i.item_key === k);
    await p.step('Opens the pantry', async () => {
      await p.tap('Pantry');
      await p.expect('Running low');
      await p.expect('Eggs');
    });
    await p.step('Puts bananas on the list with one tap', async () => {
      await p.tap(/^Add to list, Bananas/);
      if (await p.find(/^Weekly shop/)) await p.tap(/^Weekly shop/);
      await p.expect(() => server.t.list_items.some((i) => i.item_key === 'bananas'), 'bananas should be on a list');
    });
    await p.step('Says eggs are bought every 14 days', async () => {
      await p.tap(/^Eggs/);
      await p.tap('Every 14 days');
      await p.expect(() => row('eggs').cadence_days === 14, 'the choice should be saved');
    });
    await p.step('Looks at what eggs cost over time', async () => {
      await p.tap(/^Purchase history/);
      await p.expect(/usual price|all purchases/i);
      await p.pullDown();
    });
    await p.step('Stops buying butter', async () => {
      if (await p.find('Done')) await p.tap('Done');
      await p.tap(/^In stock/);
      await p.tap(/^Butter/);
      await p.tap('Stopped buying');
      await p.expect(() => row('butter').archived_at, 'butter should be put aside');
      await p.expect(/Stopped/, 'there should be a place to find it again');
    });
    await p.step('Changes their mind about butter', async () => {
      await p.tap(/^Stopped/);
      await p.tap(/Start buying Butter again|^Butter/);
      if (row('butter').archived_at && (await p.find('Buying again'))) await p.tap('Buying again');
      await p.expect(() => !row('butter').archived_at, 'butter should be back');
    });
    await p.step('Tracks something new', async () => {
      if (await p.find('Done')) await p.tap('Done');
      await p.tap('Track item');
      await p.type(null, 'Honey', { enter: true });
      await p.tap('Save purchase');
      await p.expect(() => row('honey'), 'honey should be in the pantry');
    });
    await p.step('Searches for it', async () => {
      if (await p.find('Done')) await p.tap('Done');
      await p.tap('Search your pantry');
      await p.type(null, 'hon');
      await p.expect('Honey');
      await p.expectGone(/^Coffee/, 'the search should hide what does not match');
    });
  },
};
