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
      if (await p.find(/^(read|scan|use|continue|done)/i)) await p.tap(/^(read|scan|use|continue|done)/i);
      await p.expect(/Bananas/, 'the things on the receipt should show up', { wait: 15000 });
      await p.expect(/13,05/, 'the total should be the one on the paper', { scroll: true });
    });
    await p.step('Saves it', async () => {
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
    await p.step('Scans the same receipt a second time by mistake', async () => {
      const n = server.t.price_entries.length;
      p.expectRefusal = true;
      await p.start();
      await p.tap(/^Weekly shop/);
      await p.tap('Scan receipt');
      await p.photo('Choose a photo', receiptPhoto);
      await p.sees('Bananas', { wait: 15000 });
      if (await p.find('Import')) await p.tap('Import');
      await p.pg.waitForTimeout(1500);
      await p.expect(() => server.t.receipts.length === 1, 'the same receipt must not be saved twice');
      await p.expect(() => server.t.price_entries.length === n, 'and its prices must not count twice');
      p.expectRefusal = false;
    });
  },
};
