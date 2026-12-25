import { CODE } from '../server.mjs';

export default {
  title: 'Signing in later, and keeping what was there',
  person: 'Mia has a list on her phone and now wants to save it.',
  promise: 'Cloud backup; sign in to sync and share',
  async run({ phone, server }) {
    const p = await phone('mia', { holds: 'guest' });
    await p.step('Makes a list as a guest', async () => {
      await p.tap('Create something new');
      await p.tap('Blank list');
      await p.type(null, 'Weekend', { enter: true });
      await p.sees('Add item');
      await p.tap('Add item');
      await p.type(null, 'Milk', { enter: true });
      await p.type(null, 'Eggs', { enter: true });
      await p.tap('Cancel');
      await p.back();
    });
    await p.step('Asks for a sign-in code', async () => {
      await p.tap('Settings');
      await p.tap('Sign in');
      await p.type('you@example.com', 'mia', { enter: true });
      await p.expect(/valid|email/i, 'half an email address should be refused with words');
      await p.type(/mia|@/, 'mia@example.com', { clear: true, enter: true });
      await p.expect('Enter your code');
    });
    await p.step('Types a wrong code', async () => {
      p.expectRefusal = true;
      await p.type(null, '000000');
      await p.tap('Verify & sign in');
      await p.expect(/did.t work|wrong|expired|incorrect/i, 'a wrong code should be explained');
      if (await p.sees(/token/i, { wait: 300 })) p.note('odd text', 'a wrong code is answered with the server’s own English sentence (“Token has expired or is invalid”), in every language');
      p.expectRefusal = false;
    });
    await p.step('Types the right code and her name', async () => {
      await p.type('Enter your code', CODE, { clear: true });
      await p.tap('Verify & sign in');
      await p.expect(/name/i);
      await p.type('e.g. Sara', 'Mia', { enter: true });
    });
    await p.step('Lands in a home of her own', async () => {
      await p.expect('Mia’s home', 'a first household should be there without having to set one up');
      await p.expect(() => server.t.households.length === 1, 'and it should exist on the server');
    });
    await p.step('Finds her list in the account', async () => {
      await p.expect(() => server.t.shopping_lists.some((l) => l.name === 'Weekend'), 'the guest list should have moved into the account');
      await p.expect(() => server.t.list_items.filter((i) => /milk|eggs/i.test(i.name)).length === 2, 'both things on it should have moved too, once each');
      await p.start();
      await p.expect('Weekend', 'the list should still be there after signing in');
    });
  },
};
