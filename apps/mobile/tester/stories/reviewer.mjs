export default {
  title: 'A store reviewer gets in',
  person: 'A reviewer has an email address and a code from the review notes, and no mailbox.',
  promise: 'The way in that the review notes describe',
  async run({ phone, alex, server }) {
    const home = alex();
    // The account the notes are about, filled like supabase/review-account.sql.
    home.me.email = 'review@korb.app';
    // Made up. The real one is only in the dashboard and in the store forms.
    home.me.password = '1234567890';
    const p = await phone('reviewer', { holds: 'guest' });
    await p.step('Types the address from the notes', async () => {
      await p.tap('Settings', { kind: 'tab' });
      await p.tap('Sign in');
      await p.type('you@example.com', 'Review@korb.app', { enter: true });
      await p.expect('Enter your code');
      await p.expect(() => !server.log.some((e) => /auth\/v1\/otp/.test(e.path)), 'no email should be sent');
    });
    await p.step('Mistypes the code', async () => {
      p.expectRefusal = true;
      await p.type(null, '1111111111');
      await p.tap('Verify & sign in');
      await p.expect(/That code didn.t work/);
      p.expectRefusal = false;
    });
    await p.step('Types it right and finds the example lists', async () => {
      await p.type('Enter your code', '1234567890', { clear: true });
      await p.tap('Verify & sign in');
      await p.expect(/alex|review@korb/i, 'Settings should show who is signed in', { wait: 8000 });
      await p.tap('Lists', { kind: 'tab' });
      await p.expect(/^Weekly shop/, undefined, { wait: 8000 });
    });
  },
};
