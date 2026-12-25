export default {
  title: 'Ticks at the car, scans at home',
  person: 'Alex pays first, ticks the list off afterwards and scans the receipt in the evening.',
  promise: 'Korb remembers what everything cost',
  async run({ phone, alex, server, receiptPhoto }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    const today = () => server.t.price_entries.filter((x) => x.item_key === 'coffee' && Date.now() - Date.parse(x.recorded_at) < 864e5).length;
    await p.step('Ticks off the coffee after paying', async () => {
      await p.tap(/^Weekly shop/);
      await p.tap('Start shopping');
      await p.tap(/^Coffee/, { kind: 'checkbox' });
      await p.expect(() => today() === 1, 'the tick should be saved as one purchase');
      await p.tap('Finish shopping');
      await p.settle();
    });
    await p.step('Reads the receipt', async () => {
      if (!(await p.find('Scan receipt'))) await p.tap(/^Weekly shop/);
      await p.tap('Scan receipt');
      await p.photo('Choose a photo', receiptPhoto);
      await p.tap(/^Scan$/);
      await p.expect(/Bananas/, 'the things on the receipt should show up', { wait: 15000 });
      await p.expect('Adds up', 'four lines and the total agree');
    });
    await p.step('Gets one price wrong, then leaves out another line', async () => {
      await p.settle();
      await p.pg.waitForTimeout(900); // the paper is still sliding in
      await p.tap(/^Bananas/);
      await p.expect('Per pack', 'tapping a line should open it');
      await p.tap(/Edit price per pack/);
      await p.type(null, '0,69', { clear: true, enter: true });
      await p.expect(/1,00 off/, 'Korb should notice the missing euro');
      await p.tap(/^Bananas/);
      await p.tap(/^Eggs/, { scroll: true });
      await p.tap('Leave out', { scroll: true });
      await p.settle();
      await p.scroll(-9999);
      await p.expectGone('Adds up', 'a euro is still missing, so the receipt must not be stamped “Adds up”');
      await p.expect(/12,05.*13,05/, 'and Korb should still say what does not fit');
    });
    await p.step('Saves it', async () => {
      await p.tap('Import');
      await p.expect(() => server.t.receipts.length === 1, 'the receipt should be saved');
      await p.pg.waitForTimeout(800);
      const n = today();
      await p.expect(() => n === 1, `the coffee was bought once today, Korb counts it ${n} times`);
    });
    await p.step('Hours later, taps the coffee off and on again', async () => {
      const row = server.t.price_entries.find((x) => x.item_key === 'coffee' && x.receipt_id);
      row.recorded_at = new Date(Date.now() - 4 * 36e5).toISOString();
      await p.away();
      await p.pg.waitForTimeout(1500);
      await p.tap('Start shopping');
      await p.tap(/^Coffee/, { kind: 'checkbox' });
      await p.settle();
      await p.tap(/^Coffee/, { kind: 'checkbox' });
      await p.pg.waitForTimeout(1200);
      const n = today();
      await p.expect(() => n === 1, `it is still one coffee, Korb counts ${n}`);
      await p.expect(() => row.receipt_id != null, 'and it still belongs to the receipt');
    });
    await p.step('Does the same with coffee never bought before', async () => {
      // Asked again each time: a delete gives the table a new list.
      const coffee = () => server.t.price_entries.filter((x) => x.item_key === 'coffee');
      const { id } = coffee().find((x) => x.receipt_id);
      server.t.price_entries = server.t.price_entries.filter((x) => x.item_key !== 'coffee' || x.id === id);
      await p.away();
      await p.pg.waitForTimeout(1500);
      await p.tap(/^Coffee/, { kind: 'checkbox' });
      await p.pg.waitForTimeout(1000);
      await p.expect(() => coffee().some((x) => x.id === id), 'unticking must not delete what the receipt proves');
      await p.tap(/^Coffee/, { kind: 'checkbox' });
      await p.pg.waitForTimeout(1200);
      const now = coffee();
      await p.expect(() => now.length === 1 && now[0].id === id, `it is still the receipt’s one coffee, Korb has ${now.length}`);
    });
  },
};
