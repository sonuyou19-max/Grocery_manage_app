import { item, list } from '../homes.mjs';

/** The yes arrives while the app is closed, for somebody who has lists of their own. */
export default {
  title: 'Let in while Korb was closed',
  person: 'Robin has lists already, asked Alex to join, and closed the app.',
  promise: 'One list, everyone in sync, in real time',
  async run({ phone, alex, server }) {
    const home = alex();
    const me = server.person('robin@example.com');
    const now = () => new Date().toISOString();
    const own = { id: 'bbbbbbbb-0000-4000-8000-000000000001', name: 'Robin’s home', created_at: now(), invite_code: 'ROBIN1' };
    server.t.households.push(own);
    server.t.household_members.push({ household_id: own.id, user_id: me.id, role: 'owner', display_name: 'Robin', joined_at: now() });
    item(server, list(server, own, 'Balcony', 0), 'Potting soil', 'other');
    const ask = (id, household) => {
      const r = { id, household_id: household.id, household_name: household.name, user_id: me.id, display_name: 'Robin', status: 'pending', created_at: now(), seen_at: null };
      server.t.household_join_requests.push(r);
      return r;
    };
    const asked = ask('cccccccc-0000-4000-8000-000000000001', home.home);
    const refused = ask('cccccccc-0000-4000-8000-000000000002', { id: 'bbbbbbbb-0000-4000-8000-000000000002', name: 'Next door' });
    const r = await phone('robin', { holds: me });

    await r.step('Robin sees that two answers are still open', async () => {
      await r.expect('Balcony');
      await r.expect('Waiting to be let in', 'the lists page should say that Robin is still waiting');
      await r.expect('Next door');
    });
    await r.step('Alex says yes, the neighbours say no, Robin opens Korb later', async () => {
      asked.status = 'approved';
      refused.status = 'declined';
      server.t.household_members.push({ household_id: home.home.id, user_id: me.id, role: 'member', display_name: 'Robin', joined_at: now() });
      await r.start();
      await r.expect('You’re in', 'Robin should be told that somebody said yes');
      await r.expect('Balcony', 'and keep looking at the lists Robin had open');
      await r.expectGone('Waiting to be let in');
      await r.expectGone('Next door', 'a no is not a yes');
    });
    await r.step('Robin opens the shared home', async () => {
      await r.tap('Open');
      await r.expect('Weekly shop', 'one tap should be enough to get to the shared list');
      await r.expectGone('You’re in');
    });
    await r.step('Robin comes back the next day', async () => {
      await r.start();
      await r.expect('Weekly shop', 'Korb should open where Robin left it');
      await r.expectGone('You’re in', 'and not announce it again');
    });
  },
};
