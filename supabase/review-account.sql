-- ---------------------------------------------------------------------------
-- Invented groceries for the store reviewers' account.
--
-- First create the account in the Supabase dashboard (docs/store/REVIEW.md),
-- then run this once in the SQL editor. It fills that one account and touches
-- nobody else's data. Run again, it starts that account over: useful before a
-- new review, because "running low" and "this month" go by today's date.
-- ---------------------------------------------------------------------------

do $$
declare
  reviewer uuid;
  home uuid;
  weekly uuid;
  brunch uuid;
begin
  select id into reviewer from auth.users where lower(email) = 'review@korb.app';
  if reviewer is null then
    raise exception 'There is no account review@korb.app yet. Create it first.';
  end if;

  -- Only households this account is alone in. Somebody else's is left alone.
  delete from households h
   where exists (select 1 from household_members m where m.household_id = h.id and m.user_id = reviewer)
     and not exists (select 1 from household_members m where m.household_id = h.id and m.user_id <> reviewer);

  insert into households (name, created_at) values ('Home', now() - interval '150 days') returning id into home;
  insert into household_members (household_id, user_id, role, display_name) values (home, reviewer, 'owner', 'Alex');

  insert into shopping_lists (household_id, name, store, position) values (home, 'Weekly shop', 'rewe', 0) returning id into weekly;
  insert into shopping_lists (household_id, name, position) values (home, 'Sunday brunch', 1) returning id into brunch;

  insert into list_items (list_id, name, category, quantity, unit, price_cents) values
    (weekly, 'Tomatoes', 'fruit_veg', 500, 'g', 229),
    (weekly, 'Milk', 'dairy_eggs', 2, 'L', 238),
    (weekly, 'Bread', 'bakery', null, null, 349),
    (weekly, 'Coffee', 'drinks', null, null, 599),
    (weekly, 'Dish soap', 'household', null, null, null),
    (brunch, 'Salmon', 'meat_fish', null, null, 899),
    (brunch, 'Orange juice', 'drinks', null, null, 219);

  create temp table habits (name text, category item_category, cents int, every numeric, ago numeric) on commit drop;
  insert into habits values
    ('Milk', 'dairy_eggs', 119, 5, 6), ('Eggs', 'dairy_eggs', 299, 8, 9), ('Bananas', 'fruit_veg', 169, 6, 5.5),
    ('Tomatoes', 'fruit_veg', 229, 7, 3), ('Bread', 'bakery', 349, 5, 6), ('Butter', 'dairy_eggs', 219, 12, 7),
    ('Coffee', 'drinks', 599, 18, 16), ('Olive oil', 'pantry', 899, 40, 20), ('Spaghetti', 'pantry', 129, 16, 11),
    ('Chicken breast', 'meat_fish', 749, 9, 4), ('Apples', 'fruit_veg', 249, 9, 3), ('Toilet paper', 'household', 425, 30, 12);

  insert into price_entries (household_id, item_name, store, price_cents, currency, recorded_at, quantity, category)
  select home, h.name, shop, round(h.cents * factor)::int, 'EUR',
         now() - (h.ago + k * h.every) * interval '1 day', 1, h.category
    from habits h
    cross join lateral generate_series(0, floor((140 - h.ago) / h.every)::int) k
    cross join lateral (select (array['rewe', 'aldi', 'lidl', 'edeka'])[(k + length(h.name)) % 4 + 1] as shop) s
    cross join lateral (select case shop when 'aldi' then 0.86 when 'edeka' then 1.12 else 1 end as factor) f;

  insert into pantry_items (household_id, name, item_key, display_name, category, stock_level,
                            avg_purchase_interval_days, last_purchased_at, sample_count, keep_stocked, home_list_id)
  select home, lower(h.name), lower(h.name), h.name, h.category, 1, h.every, now() - h.ago * interval '1 day', 6, h.name = 'Milk', weekly
    from habits h
  on conflict do nothing;
end $$;

-- What the reviewer will find:
select h.name as household,
       (select count(*) from shopping_lists l where l.household_id = h.id) as lists,
       (select count(*) from pantry_items p where p.household_id = h.id) as pantry,
       (select count(*) from price_entries e where e.household_id = h.id) as purchases
  from households h
  join household_members m on m.household_id = h.id
  join auth.users u on u.id = m.user_id
 where lower(u.email) = 'review@korb.app';
