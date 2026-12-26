import { CODE } from '../server.mjs';

export default {
  title: 'One cookbook for the household',
  person: 'Sam starts a cookbook alone. Alex and Robin share a kitchen, and Robin writes down what tastes good.',
  promise: 'Recipes are kept, and shared at home',
  async run({ phone, alex, server }) {
    const home = alex();
    const robin = server.person('robin@example.com');
    server.t.household_members.push({ household_id: home.home.id, user_id: robin.id, role: 'member', display_name: 'Robin', joined_at: new Date().toISOString() });
    const [a, r, s] = await Promise.all([phone('alex', { holds: home.me }), phone('robin', { holds: robin }), phone('sam', { holds: 'guest' })]);
    const kept = (who) => server.t.recipes.filter((x) => (who ? x.added_by === who.id : true));
    const paste = async (p, what) => {
      await p.tap('Create something new');
      await p.tap('Import a recipe');
      await p.type(/paste|link/i, what);
      await p.tap(/^Find/i);
      await p.expect('Garlic', undefined, { wait: 12000, scroll: true });
      await p.tap('Close');
      await p.tap('Back');
    };

    await r.step('Robin pastes a recipe from a message', async () => {
      await paste(r, 'Tomato pasta for two: 250 g spaghetti, 400 g tomatoes, 2 garlic. Boil the spaghetti in salted water for 10 minutes.');
      await r.expect(() => server.t.recipes[0]?.own_words === true, 'pasted steps are Robin’s own words');
      await r.tap(/^Tomato pasta/);
      await r.expect('4 steps', undefined, { scroll: true });
      if (await r.sees(/AI shortened/, { wait: 600 })) r.note('missing', 'nothing was shortened here, so it should not say so');
    });
    await a.step('Alex sees it without doing anything', async () => {
      await a.expect('My recipes', 'a recipe Robin adds should appear on Alex’s phone', { wait: 8000 });
      await a.tap(/^Tomato pasta/);
    });
    await a.step('Alex gives it a better name, without signal', async () => {
      a.signal(false);
      await a.tap('More');
      await a.tap('Rename');
      await a.type(null, 'Pasta like in Rome', { clear: true });
      await a.tap('Save');
      await a.expect('Pasta like in Rome');
      if (server.t.recipes[0].name !== 'Tomato pasta') throw new Error('the tester is wrong: the server cannot know yet');
      a.signal(true);
      await a.away();
      await a.expect(() => server.t.recipes[0].name === 'Pasta like in Rome', 'the new name should arrive once there is signal', { wait: 15000 });
    });
    await r.step('Robin sees the new name', async () => {
      await r.expect('Pasta like in Rome', undefined, { wait: 8000 });
    });
    await a.step('Alex deletes it by mistake and takes that back', async () => {
      await a.tap('More');
      await a.tap('Delete recipe');
      await a.expect(() => kept().length === 0, 'it should be gone');
      await a.tap('Undo');
      await a.expect(() => kept().length === 1 && kept()[0].name === 'Pasta like in Rome', 'and come back as it was', { wait: 9000 });
      await a.expect(/^Pasta like in Rome/);
    });
    await s.step('Sam wants a recipe and is asked to sign in', async () => {
      await s.tap('Create something new');
      await s.tap('Import a recipe');
      await s.type('you@example.com', 'sam@example.com', { enter: true });
      await s.type(null, CODE);
      await s.tap('Verify & sign in');
      await s.type('e.g. Sara', 'Sam', { enter: true });
    });
    await s.step('Sam keeps one from a website', async () => {
      if (await s.find('Lists', { kind: 'tab' })) await s.tap('Lists');
      if (await s.expectGone('My recipes', 'nobody else’s recipes belong here')) await paste(s, 'https://my-kitchen.example/tomato-pasta');
      await s.expect(() => kept().some((x) => x.name === 'Tomato pasta' && x.household_id !== home.home.id && x.steps?.length === 4), 'in Sam’s own household, with its steps', { wait: 9000 });
    });
    await s.step('Sam opens it in a kitchen without signal', async () => {
      s.signal(false);
      await s.start();
      await s.tap(/^Tomato pasta/);
      await s.tap('Start cooking');
      await s.expect('Step 1 of 4', 'a saved recipe should open without a connection');
    });
  },
};
