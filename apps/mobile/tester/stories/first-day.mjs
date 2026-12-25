export default {
  title: 'The first day, without an account',
  person: 'Mia just installed Korb and does not want to give an email.',
  promise: 'Use it solo with no account',
  async run({ phone }) {
    const p = await phone('mia');
    await p.step('Says where she shops', () => p.tap('Continue'));
    await p.step('Puts bananas and milk in the basket', async () => {
      await p.tap('Bananas');
      await p.tap('Milk');
      await p.tap('Continue');
    });
    await p.step('Reads the rest and says “maybe later” to an account', async () => {
      for (let i = 0; i < 3; i++) await p.tap('Continue');
      await p.tap('Maybe later');
      await p.expect('Weekly shop', 'the basket from the introduction should have become a list');
    });
    await p.step('Opens the list and types two more things', async () => {
      await p.tap(/^Weekly shop, 2 to buy/, { quick: true });
      await p.tap('Add item', { quick: true });
      if (await p.sees('Got it', { wait: 1800 })) {
        await p.shot();
        p.note('missing', 'on the very first list a tip about deleting covers the screen just as she wants to add something');
        await p.tap('Got it');
      }
      if (!(await p.find('Add an item', { kind: 'field' }))) await p.tap('Add item');
      await p.type(null, 'Cheese', { enter: true });
      await p.type(null, 'Toilet paper', { enter: true });
      await p.expect('4 to buy');
    });
    await p.step('Shops: ticks two things and finishes', async () => {
      await p.tap('Cancel');
      await p.tap('Start shopping');
      await p.tap('Bananas');
      await p.tap('Cheese');
      await p.expect('2 of 4');
      await p.tap('Finish shopping');
      await p.expect('2 to buy');
    });
    await p.step('Closes Korb, opens it the next morning', async () => {
      await p.start();
      await p.expect('Weekly shop', 'the list should still be there after closing the app');
      await p.expect('2 to buy', 'the list should still know what was bought');
      await p.expectGone('What do you need?', 'the introduction should not come back');
    });
    await p.step('Learns how to take something off the list', async () => {
      await p.tap(/^Weekly shop/);
      await p.expect('Got it', 'by now there is something to delete, so the tip may come');
      await p.tap('Got it');
      await p.expectGone('Got it');
      await p.back();
    });
    await p.step('Looks into the pantry', async () => {
      await p.tap('Pantry');
      await p.expect('Example', 'without an account the pantry shows an example, and should say so');
      await p.expect(/email|account/i, 'and how to get a real one');
    });
    await p.step('Starts a second list', async () => {
      await p.tap('Create something new');
      await p.tap('Blank list');
      await p.type(null, 'Birthday', { enter: true });
      await p.expect('Birthday');
    });
  },
};
