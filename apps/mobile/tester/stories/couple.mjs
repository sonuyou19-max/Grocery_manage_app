import { CODE } from '../server.mjs';

export default {
  title: 'Two phones, one list',
  person: 'Robin moves in with Alex. Both shop from the same list at the same time.',
  promise: 'One list, everyone in sync, in real time',
  async run({ phone, alex, server }) {
    const home = alex();
    const a = await phone('alex', { holds: home.me });
    const r = await phone('robin', { holds: 'guest' });
    await a.step('Alex looks up the invite code', async () => {
      await a.tap('Settings');
      await a.tap(/^Home/);
      await a.expect('KORB42', 'the invite code should be easy to find');
    });
    await r.step('Robin signs in', async () => {
      await r.tap('Settings');
      await r.tap('Sign in');
      await r.type('you@example.com', 'robin@example.com', { enter: true });
      await r.type(null, CODE);
      await r.tap('Verify & sign in');
      await r.type('e.g. Sara', 'Robin', { enter: true });
    });
    await r.step('Robin asks to join with the code', async () => {
      await r.tap('Settings');
      await r.tap(/^Add a household/);
      await r.tap(/^Join$/);
      await r.type(/code/i, 'korb42');
      await r.tap('Ask to join');
      await r.expect(() => server.t.household_join_requests.length === 1, 'the request should reach the server');
      await r.expect(/will see your request/, 'Robin should be told that somebody has to say yes');
      await r.tap('Done');
      if (await r.find('Lists', { kind: 'tab' })) await r.tap('Lists');
      await r.expect('Waiting to be let in', 'the lists page should say that Robin is still waiting');
    });
    await a.step('Alex sees the request and says yes', async () => {
      await a.away();
      if (!(await a.sees('Robin', { wait: 4000 }))) {
        a.note('hard to find', 'the household page does not show that somebody is asking to join; only the Lists page does');
        for (let i = 0; i < 3 && !(await a.find('Lists', { kind: 'tab' })); i++) await a.back();
        await a.tap('Lists');
      }
      await a.expect('Robin', 'Alex should see who is asking', { wait: 8000 });
      await a.tap(/^Let .*in$/i);
      await a.expect(() => server.t.household_members.filter((m) => m.household_id === home.home.id).length === 2, 'Robin should now belong to the household');
    });
    await r.step('Robin finds the shared lists', async () => {
      await r.away();
      if (!(await r.find('Lists', { kind: 'tab' }))) await r.back();
      if (await r.find('Lists', { kind: 'tab' })) await r.tap('Lists');
      await r.expect('You’re in', 'Robin should be told that Alex said yes');
      await r.expect('Weekly shop', 'and see the shared list without looking for it', { wait: 9000 });
      await r.shot();
    });
    await r.step('Robin looks into the own home and comes back', async () => {
      await r.tap(/^Home/);
      await r.tap('Robin’s home');
      await r.expect('No lists yet', 'choosing the own home should lead there, and stay there');
      await r.expectGone('You’re in');
      await r.pg.waitForTimeout(1500);
      await r.expect('No lists yet');
      await r.tap(/^Robin’s home/);
      await r.tap(/^Home/);
      await r.tap(/^Weekly shop/);
      await r.expect('Tomatoes');
    });
    await a.step('Alex opens the same list', async () => {
      for (let i = 0; i < 3 && !(await a.find('Lists', { kind: 'tab' })); i++) await a.back();
      await a.tap('Lists');
      await a.tap(/^Weekly shop/);
    });
    await r.step('Robin adds yoghurt', async () => {
      await r.tap('Add item');
      await r.type(null, 'Yoghurt', { enter: true });
      await r.tap('Cancel');
    });
    await a.step('Alex sees it without doing anything', async () => {
      const from = Date.now();
      const ok = await a.expect(/yog/i, 'what Robin adds should show up on Alex’s phone by itself', { wait: 6000 });
      if (ok) a.steps.at(-1).fact = `arrived in ${((Date.now() - from) / 1000).toFixed(1)} s`;
    });
    await r.step('Robin starts shopping and takes the milk', async () => {
      await r.tap('Start shopping');
      await r.tap(/^Milk/);
      await r.tap('Finish shopping');
    });
    await a.step('Alex sees that the milk is taken', async () => {
      await a.expect('5 to buy', 'a tick on one phone should show on the other', { wait: 6000 });
    });
    await a.step('Both add the same thing in the same moment', async () => {
      await a.tap('Add item');
      await r.tap('Add item');
      // The server refuses the second one, as it should. What counts is what the two people see.
      a.expectRefusal = r.expectRefusal = true;
      await Promise.all([a.type(null, 'Butter', { enter: true }), r.type(null, 'Butter', { enter: true })]);
      await a.pg.waitForTimeout(2500);
      const n = server.t.list_items.filter((i) => i.item_key === 'butter').length;
      await a.expect(() => n === 1, `butter should be on the list once, it is there ${n} times`);
      for (const p of [a, r]) {
        if (await p.find('OK')) await p.tap('OK');
        const seen = (await p.look()).words.filter((w) => w === 'Butter').length;
        await p.expect(() => seen === 1, `${p.name}’s phone shows butter ${seen} times`);
      }
    });
  },
};
