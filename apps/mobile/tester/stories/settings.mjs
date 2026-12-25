import { CODE } from '../server.mjs';

export default {
  title: 'Settings: language, own data, leaving',
  person: 'Alex switches to German, takes the data along and finally deletes the account.',
  promise: 'You can delete your account and everything in it any time',
  async run({ phone, alex, server }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    await p.step('Switches to German', async () => {
      await p.tap('Settings');
      await p.tap(/^Region & language/);
      await p.tap('Deutsch', { scroll: false }).catch(() => p.tap('Deutsch'));
      if (await p.find(/^(done|continue|save|fertig|weiter)$/i)) await p.tap(/^(done|continue|save|fertig|weiter)$/i);
      await p.expect('Einstellungen', 'the whole app should speak German');
      await p.expectGone(/\bHouseholds\b/, 'no English should be left on this page');
    });
    await p.step('Looks around in German', async () => {
      for (const t of ['Vorrat', 'Insights', 'Listen']) if (await p.find(t, { kind: 'tab' })) await p.tap(t, { kind: 'tab' });
      await p.expect(/Einkauf|Guten/);
    });
    await p.step('Goes back to English', async () => {
      await p.tap('Einstellungen');
      await p.tap(/^Region/);
      await p.tap('English');
      if (await p.find(/^(done|continue|save|fertig|weiter)$/i)) await p.tap(/^(done|continue|save|fertig|weiter)$/i);
      await p.expect('Settings');
    });
    await p.step('Changes the shown name', async () => {
      await p.tap(/^Your name/);
      await p.type(null, 'Alexandra', { clear: true, enter: true });
      await p.expect('Alexandra');
      await p.expect(() => server.t.household_members[0].display_name === 'Alexandra', 'the new name should be saved');
    });
    await p.step('Signs out', async () => {
      await p.tap('Sign out');
      await p.expect(/Your lists are saved to your account/, 'signing out should say what happens to the lists');
      await p.tap('Sign out');
      await p.settle();
      await p.tap('Lists');
      await p.expectGone('Sunday brunch', 'nothing of the account should stay on the phone');
    });
    await p.step('Signs in again and has everything back', async () => {
      await p.tap('Settings');
      await p.tap('Sign in');
      await p.type('you@example.com', 'alex@example.com', { enter: true });
      await p.type(null, CODE);
      await p.tap('Verify & sign in');
      await p.settle(4000);
      for (let i = 0; i < 3 && !(await p.find('Lists', { kind: 'tab' })); i++) await p.back();
      await p.tap('Lists');
      await p.expect('Sunday brunch', 'the lists should come back', { wait: 9000 });
    });
    await p.step('Deletes the account', async () => {
      await p.tap('Settings');
      await p.tap(/^Delete account/);
      await p.tap(/^(delete|continue)/i);
      await p.expect(/sure/i, 'it should ask a second time');
      await p.tap(/^(delete|yes)/i);
      await p.expect(() => !server.people.length, 'the account should be gone from the server');
      await p.expect(() => !server.t.price_entries.length && !server.t.shopping_lists.length, 'and everything in it');
    });
  },
};
