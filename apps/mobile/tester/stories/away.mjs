export default {
  title: 'Puts the phone away while a recipe is read',
  person: 'Alex pastes a recipe and does something else: answers a message, closes Korb, rides the lift.',
  promise: 'Keep your recipes',
  async run({ phone, alex, server }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    const add = async (link) => {
      await p.tap('Create something new');
      await p.tap('Import a recipe');
      await p.type(/paste|link/i, link);
      await p.tap('Find the ingredients', { quick: true });
    };
    const row = (link) => server.t.recipes.find((r) => r.source_url === link);
    const only = (link) => server.t.recipes.filter((r) => r.source_url === link).length === 1;
    const ONE = 'https://food.example/tomato-pasta';
    const TWO = 'https://food.example/sunday-pasta';
    const THREE = 'https://food.example/monday-pasta';

    await p.step('Pastes a link and minimises Korb', async () => {
      await add(ONE);
      await p.expect('No need to wait', 'it should say that nobody has to wait here');
      await p.away(5000);
      await p.expect('Tomato pasta', 'the recipe should be there after coming back', { wait: 8000 });
      await p.expect(() => row(ONE)?.steps?.length === 4, 'with its steps', { wait: 8000 });
      if (!only(ONE)) throw new Error('it is there twice');
    });
    await p.step('Leaves the page while the next one is read', async () => {
      await p.start();
      await add(TWO);
      await p.back();
      await p.expect('is in My recipes now', 'a note should say that it has arrived', { wait: 8000 });
      await p.tap('Open the recipe');
      await p.expect('Tomato pasta');
      await p.expect(() => row(TWO)?.steps?.length === 4 && only(TWO), 'once, with its steps', { wait: 8000 });
    });
    await p.step('Closes Korb altogether in the middle of the third', async () => {
      await p.start();
      await add(THREE);
      await p.pg.waitForTimeout(500);
      await p.start();
      await p.expect(() => row(THREE)?.steps?.length === 4 && only(THREE), 'it should come in when Korb is opened again', { wait: 12000 });
      const asked = server.log.filter((l) => /recipe-import/.test(l.path) && l.status === 200).length;
      if (asked < 3) throw new Error('the tester is wrong: three recipes were read');
    });
    await p.step('Leaves, and this one cannot be read', async () => {
      p.expectRefusal = true;
      await add('https://nowhere.example/slow-cake');
      await p.back();
      await p.tap('See all', { scroll: true });
      await p.expect('Reading the recipe from nowhere.example', 'My recipes should show that one is on its way', { wait: 3000 });
      await p.expect('Couldn’t reach that page', 'and then why it did not come', { wait: 12000 });
    });
    await p.step('Tries it again, and then lets it go', async () => {
      await p.tap('Try again', { quick: true });
      await p.expect('Reading the recipe from nowhere.example');
      await p.expect('Couldn’t reach that page', undefined, { wait: 12000 });
      await p.tap('Close');
      await p.expectGone('nowhere.example', 'the card should be gone');
      p.expectRefusal = false;
    });
    await p.step('Starts one in the lift, without signal', async () => {
      await p.start();
      // Asked for something it never got, the server says so.
      p.expectRefusal = true;
      await add('https://food.example/lift-pasta');
      p.signal(false);
      await p.back();
      await p.pg.waitForTimeout(3000);
      p.signal(true);
      await p.away();
      await p.expect(() => only('https://food.example/lift-pasta'), 'it should come in once there is signal', { wait: 20000 });
    });
  },
};
