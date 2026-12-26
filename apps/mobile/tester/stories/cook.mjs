export default {
  title: 'Shops for a recipe and cooks it',
  person: 'Alex keeps a recipe from a website, buys what is missing and cooks it tonight.',
  promise: 'Cook a saved recipe step by step',
  async run({ phone, alex, server }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    const saved = () => server.t.recipes[0];
    const stat = (key) => server.t.pantry_items.find((x) => x.item_key === key);

    await p.step('Saves a recipe without buying anything yet', async () => {
      await p.tap('Create something new');
      await p.tap('Import a recipe');
      await p.type(/paste|link/i, 'https://my-kitchen.example/tomato-pasta?utm_source=mail');
      await p.tap(/^Find/i);
      await p.expect('Garlic', undefined, { wait: 12000, scroll: true });
      await p.tap('Close');
      await p.expect('Saved in My recipes', 'closing the sheet should not lose the recipe');
      await p.expect(() => saved()?.source_url === 'https://my-kitchen.example/tomato-pasta', 'the recipe should be kept under its clean link');
      await p.expect(() => saved()?.steps?.length === 4, 'the steps should arrive by themselves');
    });
    await p.step('Finds it at the top of the lists', async () => {
      await p.tap('Back');
      await p.expect('My recipes');
      await p.expect('3 to buy', 'the card should say how much is missing');
    });
    await p.step('Looks at what is missing', async () => {
      await p.tap(/^Tomato pasta/);
      await p.expect('Still to buy');
      await p.expect('2 of 5 at home', undefined, { scroll: true });
    });
    await p.step('Reads the steps, and where they come from', async () => {
      await p.expect(/AI shortened these steps from my-kitchen\.example/, undefined, { scroll: true });
      await p.expect('See original');
      await p.scroll(-4000);
    });
    await p.step('Cooks for four and has parmesan after all', async () => {
      await p.tap('More servings');
      await p.tap('More servings');
      await p.expect('500 g', 'the amounts should follow the number of people');
      await p.tap(/^Parmesan cheese/);
      await p.expect('Put 2 on a list');
    });
    await p.step('Puts the rest on a new list', async () => {
      await p.tap('Put 2 on a list');
      await p.tap(/New list/);
      await p.tap(/^Create$/);
      await p.expect(/^On Tomato pasta/, 'the note should say where they are now');
      const list = () => server.t.shopping_lists.find((l) => l.name === 'Tomato pasta');
      await p.expect(() => list()?.recipe_id === saved().id && list().recipe_servings === 4, 'the list should know its recipe');
    });
    await p.step('Buys both', async () => {
      await p.tap('Back');
      await p.tap(/^Tomato pasta.*2 to buy/s, { n: 0 });
      await p.expect('From your recipe');
      await p.tap('Start shopping');
      await p.tap(/^Spaghetti/, { kind: 'checkbox' });
      await p.tap(/^Garlic/, { kind: 'checkbox' });
      await p.settle();
      await p.tap(/^Done$/);
      await p.expect('Cook this', 'with everything bought, cooking comes next', { wait: 8000 });
    });
    await p.step('Starts cooking', async () => {
      await p.tap('Cook this');
      await p.expect('Step 1 of 4');
      await p.expect('500 g', 'the amount for four, beside the step');
    });
    await p.step('Lets the pasta boil and goes on', async () => {
      await p.tap(/^Start the timer, 10:00/);
      await p.expect(/^9:5/);
      await p.tap('Next step');
      await p.expect('Step 2 of 4');
      await p.expect(/1\. Boil the spaghetti/, 'the running timer should stay in sight');
    });
    await p.step('Closes the app in the middle and comes back', async () => {
      // As if ten minutes had passed meanwhile.
      await p.pg.evaluate(() => {
        const all = JSON.parse(localStorage.getItem('korb.cooking.v1'));
        for (const c of Object.values(all)) for (const t of c.timers) t.endsAt = Date.now() + 9000;
        localStorage.setItem('korb.cooking.v1', JSON.stringify(all));
      });
      await p.start();
      await p.expect('Step 2', 'the card should say it is on the stove');
      await p.tap(/^Tomato pasta.*Step 2/s);
      await p.tap('Go on at step 2');
      await p.expect('Step 2 of 4');
    });
    await p.step('Hears the timer', async () => {
      await p.expect('Time’s up', 'a timer that has ended should say so', { wait: 12000 });
      await p.tap(/Time’s up/);
      await p.expect('Step 1 of 4', 'tapping it should lead to its step');
    });
    await p.step('Goes on to the last step', async () => {
      for (const n of [2, 3, 4]) {
        await p.tap('Next step');
        await p.expect(`Step ${n} of 4`);
      }
    });
    await p.step('Is done and says what is used up', async () => {
      await p.tap(/^Done/);
      await p.expect('Enjoy your meal!');
      await p.tap(/^Olive oil/);
      await p.expect(/to Weekly shop/, undefined, { scroll: true });
    });
    await p.step('Saves it', async () => {
      await p.tap('Save');
      await p.expect('Your lists', 'dinner is over, so back to the start');
      await p.expect(() => stat('olive oil')?.emptied_at, 'the pantry should know the oil is gone');
      await p.expect(
        () => server.t.list_items.some((x) => x.list_id === home.weekly.id && x.item_key === 'olive oil'),
        'the oil should be on the weekly list',
      );
    });
  },
};
