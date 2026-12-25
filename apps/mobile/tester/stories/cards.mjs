export default {
  title: 'Store cards at the till',
  person: 'Alex wants the Rewe and dm cards on the phone.',
  promise: 'Your loyalty cards cost nothing',
  async run({ phone, alex }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    await p.step('Adds the Rewe card by its number', async () => {
      await p.tap('Store cards');
      await p.tap('Add card');
      await p.tap('Rewe');
      await p.tap(/^Type the number/);
      await p.type(null, '2912345678906');
      await p.tap('Continue');
      if (await p.find(/^(save|add|done)/i)) await p.tap(/^(save|add|done)/i);
      await p.expect(/Rewe/);
    });
    await p.step('Shows it at the till', async () => {
      if (!(await p.sees(/2 912345/, { wait: 1500 }))) await p.tap(/Rewe/);
      await p.expect(/2 912345 678906/, 'the number should be readable under the code');
    });
    await p.step('Still has it after closing Korb', async () => {
      await p.start();
      await p.tap('Store cards');
      await p.expect(/Rewe/, 'the card should be kept');
    });
  },
};
