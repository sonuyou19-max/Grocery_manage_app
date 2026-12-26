/**
 * Ready-made people, for stories that do not start on day one. Everybody and
 * everything here is invented.
 */
import { RECIPE, STEPS } from './ai.mjs';

const DAY = 864e5;
const iso = (daysAgo = 0) => new Date(Date.now() - daysAgo * DAY).toISOString();
const key = (n) => n.trim().toLowerCase();

/** [name, category, cents, bought every … days, last bought … days ago] */
const HABITS = [
  ['Milk', 'dairy_eggs', 119, 5, 6], ['Eggs', 'dairy_eggs', 299, 8, 9], ['Bananas', 'fruit_veg', 169, 6, 5.5],
  ['Tomatoes', 'fruit_veg', 229, 7, 3], ['Bread', 'bakery', 349, 5, 6], ['Butter', 'dairy_eggs', 219, 12, 7],
  ['Coffee', 'drinks', 599, 18, 16], ['Olive oil', 'pantry', 899, 40, 20], ['Spaghetti', 'pantry', 129, 16, 11],
  ['Chicken breast', 'meat_fish', 749, 9, 4], ['Apples', 'fruit_veg', 249, 9, 3], ['Toilet paper', 'household', 425, 30, 12],
];
const SHOPS = ['rewe', 'aldi', 'lidl', 'edeka', 'rewe'];

const store = (server, table, row) => server.t[table].push(row) && row;
let n = 0;
const id = () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`;

export function item(server, list, name, category, extra = {}) {
  return store(server, 'list_items', {
    id: id(), list_id: list.id, name, category, quantity: null, unit: null, price_cents: null, currency: 'EUR', note: null, checked: false,
    position: 0, added_by: null, created_at: iso(1), store: null, claimed_by: null, claimed_at: null, item_key: key(name), bio: false,
    checked_at: null, packs: 1, ...extra,
  });
}

export function list(server, home, name, position = 0, shop = null) {
  return store(server, 'shopping_lists', { id: id(), household_id: home.id, name, store: shop, archived: false, created_at: iso(40), position, recipe_id: null, recipe_servings: null });
}

/** Kept from an import. The ingredients and steps are the ones the stand-in AI sends. */
export function recipe(server, home, over = {}) {
  return store(server, 'recipes', {
    id: id(), household_id: home.id, added_by: null, name: RECIPE.name, servings: RECIPE.servings, minutes: RECIPE.minutes,
    source_url: 'https://my-kitchen.example/tomato-pasta', items: RECIPE.items.map(({ name, quantity, unit }) => ({ name, quantity, unit })),
    steps: STEPS, own_words: false, created_at: iso(2), ...over,
  });
}

/** Alex, who has used Korb for months: two lists, a pantry, prices from four shops. */
export function alex(server, { trial = 'plus', say = (s) => s, shops = SHOPS } = {}) {
  const me = server.person('alex@example.com');
  me.created_at = iso(200);
  if (trial === 'over') me.trialEnds = Date.now() - 5 * DAY;
  else me.plus = true;
  const home = store(server, 'households', { id: id(), name: say('Home'), created_at: iso(200), invite_code: 'KORB42' });
  store(server, 'household_members', { household_id: home.id, user_id: me.id, role: 'owner', display_name: 'Alex', joined_at: iso(200) });

  const weekly = list(server, home, say('Weekly shop'), 0, shops === SHOPS ? 'rewe' : null);
  item(server, weekly, say('Tomatoes'), 'fruit_veg', { quantity: 500, unit: 'g', price_cents: 229 });
  item(server, weekly, say('Milk'), 'dairy_eggs', { quantity: 2, unit: 'L', price_cents: 238 });
  item(server, weekly, say('Bread'), 'bakery', { price_cents: 349 });
  item(server, weekly, say('Coffee'), 'drinks', { price_cents: 599 });
  item(server, weekly, say('Dish soap'), 'household');
  const brunch = list(server, home, say('Sunday brunch'), 1);
  item(server, brunch, say('Salmon'), 'meat_fish', { price_cents: 899 });
  item(server, brunch, say('Orange juice'), 'drinks', { price_cents: 219 });

  for (const [english, category, cents, every, ago] of HABITS) {
    const name = say(english);
    store(server, 'pantry_items', {
      id: id(), household_id: home.id, name: key(name), category, stock_level: 1, avg_purchase_interval_days: every, last_purchased_at: iso(ago),
      predicted_out_at: null, created_at: iso(150), item_key: key(name), display_name: name, sample_count: 6, snooze_until: null,
      keep_stocked: english === 'Milk', cadence_days: null, archived_at: null, emptied_at: null, home_list_id: weekly.id,
    });
    for (let d = ago, k = 0; d < 140; d += every, k++) {
      const shop = shops[(k + english.length) % 5];
      store(server, 'price_entries', {
        id: id(), household_id: home.id, item_name: name, store: shop, currency: 'EUR', recorded_at: iso(d), item_key: key(name), quantity: 1,
        price_cents: Math.round(cents * (shop === shops[1] ? 0.86 : shop === shops[3] ? 1.12 : 1)), unit: null, category, bio: false, packs: 1,
        brand: null, receipt_id: null, description: null,
      });
    }
  }
  return { me, home, weekly, brunch };
}

/** What a phone holds once its owner is signed in and past the introduction. */
export function signedIn(server, who, { language = 'en', region = 'DE', ai = 'yes' } = {}) {
  return {
    'korb.onboarded.v1': '1', 'korb.getStarted.v1': '1', ...(ai ? { 'korb.aiConsent.v1': ai } : {}),
    'korb.locale.v1': JSON.stringify({ region, language }),
    'korb.coachMarks.v1': JSON.stringify({ skipAll: true, all: true, pantrySwipe: true, pantryDetails: true, listSwipeDelete: true }),
    ...(who ? { 'sb-vtgmvamwspqnrmdliqhh-auth-token': JSON.stringify(server.session(who)) } : {}),
  };
}
