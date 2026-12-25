const LONG = 'The very special organic free range eggs from the farm behind the station that Grandma likes';

export default {
  title: 'Someone in a hurry who taps the wrong things',
  person: 'Alex taps twice, types nonsense and changes their mind.',
  promise: 'Beautiful, fast, and calm',
  async run({ phone, alex, server }) {
    const home = alex();
    const p = await phone('alex', { holds: home.me });
    const here = () => server.t.list_items.filter((i) => i.list_id === home.weekly.id);
    await p.step('Taps a list twice', async () => {
      await p.tap(/^Weekly shop/, { twice: true });
      await p.back();
      await p.expect('Your lists', 'one “back” should be enough after a double tap');
      if (!(await p.find('Lists', { kind: 'tab' }))) await p.back();
    });
    await p.step('Adds nothing, spaces, and a very long name', async () => {
      await p.tap(/^Weekly shop/);
      const n = here().length;
      await p.tap('Add item');
      await p.pg.keyboard.press('Enter');
      await p.type(null, '    ', { enter: true });
      await p.expect(() => here().length === n, 'nothing should be added from an empty field');
      await p.type(null, LONG, { clear: true, enter: true });
      await p.type(null, '🥑🥑 <b>Avocado</b> & "limes"', { enter: true });
      await p.tap('Cancel');
      await p.expect(() => here().length === n + 2, 'the odd names should be saved as typed');
      await p.expect(/Grandma|special organic/, 'the long name should be readable', { scroll: true });
    });
    await p.step('Swipes something away', async () => {
      await p.scroll(-4000);
      await p.swipe(/^Bread/, 'left');
      if (await p.find('Delete')) await p.tap('Delete');
      await p.expect(() => !here().some((i) => i.item_key === 'bread'), 'bread should be gone');
      if (!(await p.find('Undo'))) p.note('nice to have', 'after deleting something from a list there is no “Undo”');
    });
    await p.step('Ticks and unticks quickly', async () => {
      await p.tap('Start shopping');
      for (let i = 0; i < 5; i++) await p.tap(/^Milk/, { quick: true });
      await p.settle();
      await p.pg.waitForTimeout(1500);
      await p.expect('1 of', 'five taps are an odd number, so milk should be ticked');
      await p.expect(() => here().find((i) => i.item_key === 'milk').checked, 'the server should agree with the screen');
      await p.tap('Close');
    });
    await p.step('Types a price that makes no sense', async () => {
      await p.tap(/^€ 5,99/);
      await p.pg.keyboard.press('Control+A');
      await p.pg.keyboard.type('abc99999999');
      await p.tap('Done');
      const c = here().find((i) => i.item_key === 'coffee').price_cents;
      await p.expect(() => c === null || (Number.isInteger(c) && c < 1e8), `the price became ${c}`);
    });
    await p.step('Deletes a whole list', async () => {
      for (let i = 0; i < 3 && !(await p.find('Edit')); i++) await p.back();
      await p.tap('Edit');
      await p.tap(/delete.*brunch|remove.*brunch/i);
      await p.expect(/delete/i, 'deleting a list should ask first');
      await p.tap(/^(delete)/i);
      await p.expectGone('Sunday brunch');
      await p.expect(() => !server.t.shopping_lists.some((l) => l.name === 'Sunday brunch'), 'the list should be gone from the server');
    });
  },
};
