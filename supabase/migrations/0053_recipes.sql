-- ---------------------------------------------------------------------------
-- My recipes: what somebody imported stays, to shop for again and to cook from.
--
-- Until now an import left a shopping list behind and forgot the recipe. The
-- table holds what the person chose to keep: the ingredients as Korb read them,
-- the link, and the steps.
--
-- The steps are either the person's own pasted words, or a shortened version
-- written by recipe-steps and checked against the page. What the page itself
-- says is never stored, and `own_words` says which of the two it is, so the
-- screen can name the source and link to it.
--
-- Nothing here is published or shared beyond the household.
-- ---------------------------------------------------------------------------

create table if not exists recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  -- Who saved it. Their account can go; the household keeps the recipe, as it
  -- keeps the lists they wrote.
  added_by uuid default auth.uid() references auth.users(id) on delete set null,

  name text not null check (char_length(name) between 1 and 120),
  servings smallint check (servings between 1 and 99),
  minutes integer check (minutes between 1 and 1440),
  -- Opened from the app with a tap, so nothing but a web address.
  source_url text check (char_length(source_url) <= 2000 and source_url ~* '^https?://'),

  -- [{name, quantity, unit, shelf?}], for the servings above.
  items jsonb not null check (jsonb_typeof(items) = 'array' and octet_length(items::text) <= 20000),
  -- [{text, uses, timers, amounts?}], or null when they could not be read.
  steps jsonb check (steps is null or (jsonb_typeof(steps) = 'array' and octet_length(steps::text) <= 60000)),
  own_words boolean not null default false,

  created_at timestamptz not null default now()
);

alter table recipes enable row level security;

drop policy if exists "members manage recipes" on recipes;
create policy "members manage recipes"
  on recipes for all
  using (is_household_member(household_id))
  with check (is_household_member(household_id));

-- Every read is "this household's recipes, newest first".
create index if not exists idx_recipes_household on recipes (household_id, created_at desc);

grant select, insert, update, delete on public.recipes to authenticated;
grant all on public.recipes to service_role;
revoke all on public.recipes from anon;

-- A recipe somebody adds appears on the other phones, like a list does.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'recipes'
  ) then
    alter publication supabase_realtime add table recipes;
  end if;
end $$;

-- A list made from a recipe knows which, for "Cook this" once everything is
-- bought, and for how many people it was. Deleting the recipe leaves the list.
alter table shopping_lists
  add column if not exists recipe_id uuid references recipes(id) on delete set null,
  add column if not exists recipe_servings smallint check (recipe_servings between 1 and 99);

-- What `on delete set null` has to look through.
create index if not exists idx_shopping_lists_recipe on shopping_lists (recipe_id) where recipe_id is not null;

-- ...and only a recipe of its own household: the same kindness as 0051 does for
-- the pantry, for a phone that is in two of them.
create or replace function list_recipe()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.recipe_id is not null and not exists (
    select 1 from recipes r where r.id = new.recipe_id and r.household_id = new.household_id
  ) then
    new.recipe_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function list_recipe() from public, anon, authenticated;

drop trigger if exists list_recipe on shopping_lists;
create trigger list_recipe
  before insert or update of recipe_id, household_id on shopping_lists
  for each row execute function list_recipe();

-- Who saved it is whoever is signed in, whatever the phone says. And at most
-- this many: nobody cooks a thousand dishes, a script would.
create or replace function recipe_saved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    -- Emptied when that account is deleted; never made anybody else's.
    if new.added_by is not null then new.added_by := old.added_by; end if;
    new.created_at := old.created_at;
    return new;
  end if;
  new.added_by := auth.uid();
  if (select count(*) from recipes where household_id = new.household_id) >= 1000 then
    raise exception 'too_many_recipes' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke execute on function recipe_saved() from public, anon, authenticated;

drop trigger if exists recipe_saved on recipes;
create trigger recipe_saved
  before insert or update on recipes
  for each row execute function recipe_saved();

-- "Used up", said after cooking. The pantry reckons from the last purchase, and
-- by that reckoning what was bought and cooked on the same day is all still
-- there. This outranks it until the thing is bought again.
alter table pantry_items add column if not exists emptied_at timestamptz;
