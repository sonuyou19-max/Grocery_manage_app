export default {
  title: 'Scanning the receipt',
  person: 'Alex is home and photographs the receipt.',
  promise: 'Korb remembers what everything cost',
  async run({ phone, alex, server, receiptPhoto }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    const before = server.t.price_entries.length;
    await p.step('Picks a photo of the receipt', async () => {
      await p.tap(/^Weekly shop/);
      await p.tap('Scan receipt');
      await p.expect(/Where is the receipt/i);
      await p.photo('Choose a photo', receiptPhoto);
    });
    await p.step('Waits while it is read', async () => {
      await p.tap(/^Scan$/);
      await p.expect(/Bananas/, 'the things on the receipt should show up', { wait: 15000 });
      await p.expect(/13,05/, 'the total should be the one on the paper', { scroll: true });
    });
    await p.step('Swipes back by accident', async () => {
      await p.back();
      await p.expect('Leave without importing?', 'a scan nobody has saved should not vanish without a word');
      await p.shot();
      await p.tap('Stay here');
      await p.expect(/Bananas/, 'everything should still be there');
    });
    await p.step('Looks at how prices are written', async () => {
      await p.pg.waitForTimeout(900); // the paper is still sliding in
      await p.tap(/^Milk/, { scroll: true });
      await p.tap(/Edit price per pack/, { scroll: true });
      await p.pg.waitForTimeout(300);
      const said = await p.pg.evaluate(() => document.activeElement?.value ?? null);
      await p.expect(() => said === '1,19', `the paper says 1,19 and the field says ${said}`);
      await p.type(null, '11,90', { clear: true, enter: true });
    });
    await p.step('Saves it, with the typing mistake in it', async () => {
      await p.tap('Import');
      await p.expect(() => server.t.receipts.length === 1, 'the receipt should be saved');
      await p.expect(() => server.t.price_entries.length > before, 'its prices should be saved');
      await p.expect(() => server.t.list_items.find((i) => i.item_key === 'milk').checked, 'milk was on the receipt, so it should be ticked on the list');
    });
    await p.step('Finds it again under receipts', async () => {
      await p.pg.evaluate(() => window.korbGo('/receipts'));
      await p.settle();
      await p.expect(/Rewe/i, 'the saved receipt should be in the list of receipts');
      await p.expect(/13,05/);
    });
    await p.step('Puts the price of the milk right', async () => {
      const milk = () => server.t.list_items.find((i) => i.item_key === 'milk');
      const open = () => server.t.list_items.filter((i) => !i.checked).map((i) => `${i.name} ${i.price_cents}`).join();
      const others = open();
      await p.expect(() => milk().price_cents === 2380, 'the mistake went onto the list with everything else');
      await p.tap(/^Rewe/);
      await p.expect(/Bananas/, undefined, { wait: 8000 });
      await p.back();
      await p.expect(/13,05/, 'nothing was changed, so nothing should be asked');
      await p.expectGone(/without saving/, undefined, { wait: 300 });
      await p.tap(/^Rewe/);
      await p.pg.waitForTimeout(900);
      await p.tap(/^Milk/, { scroll: true });
      await p.tap(/Edit price per pack/, { scroll: true });
      await p.type(null, '1,19', { clear: true, enter: true });
      await p.back();
      await p.expect('Leave without saving?', 'now there is something to lose');
      await p.tap('Stay here');
      await p.tap('Save changes');
      await p.expect(() => milk().price_cents === 238, 'the list should have the right price too');
      await p.expect(() => milk().checked && open() === others, 'and nothing else on the lists should have changed');
      const n = server.t.price_entries.filter((x) => x.item_key === 'milk' && x.receipt_id).length;
      await p.expect(() => n === 1, `one receipt, one milk, Korb has ${n}`);
    });
    await p.step('Scans the same receipt a second time by mistake', async () => {
      const n = server.t.price_entries.length;
      p.expectRefusal = true;
      await p.start();
      await p.tap(/^Weekly shop/);
      await p.tap('Scan receipt');
      await p.photo('Choose a photo', receiptPhoto);
      await p.tap(/^Scan$/);
      await p.expect('Bananas', undefined, { wait: 15000 });
      if (await p.find('Import')) await p.tap('Import');
      await p.pg.waitForTimeout(1500);
      await p.expect(() => server.t.receipts.length === 1, 'the same receipt must not be saved twice');
      await p.expect(() => server.t.price_entries.length === n, 'and its prices must not count twice');
      if (!(await p.find('Start shopping'))) await p.back();
      await p.expect('Start shopping', 'it is saved already, so leaving should not ask');
      p.expectRefusal = false;
    });
  },
};
