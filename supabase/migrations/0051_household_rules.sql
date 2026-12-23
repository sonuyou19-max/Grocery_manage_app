-- Five things the app never does and the server would have let somebody do, and
-- one it should have been doing.
--
-- None of them gave anybody a look at another household. They let a member put
-- words in another member's mouth, or an owner bring in somebody who had not
-- asked. Nothing here changes what the app itself does.

-- ---------------------------------------------------------------------------
-- 1. Nobody is put into a household they did not ask to join.
--
-- An owner could insert any account id as a member, and that person would find
-- a stranger's lists in their app. Members come from create_household and from
-- an approved request (0042), which are functions and need no policy.
-- ---------------------------------------------------------------------------
drop policy if exists "owners add members" on household_members;
revoke insert, update, delete on household_members from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. An owner renames the household, and that is all.
--
-- The same policy let them write invite_code: "1234", say, or a word somebody
-- else would guess at. Codes come from gen_invite_code().
-- ---------------------------------------------------------------------------
revoke insert, update, delete on households from anon, authenticated;
grant update (name) on households to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Who added an item, and who said they would get it.
--
-- Corrected rather than refused: these arrive from a queue that may have waited
-- out a flight, and an error there would hold up every change behind it.
--
-- Letting go is open to everyone (a claim someone forgot must not be stuck), and
-- so is clearing added_by, which is what deleting an account does.
-- ---------------------------------------------------------------------------
create or replace function list_item_people()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Not a person: a migration, a function of ours, a restore.
  if auth.uid() is null then return new; end if;

  if tg_op = 'INSERT' then
    if new.added_by is not null then new.added_by := auth.uid(); end if;
    if new.claimed_by is not null then new.claimed_by := auth.uid(); end if;
    return new;
  end if;

  if new.added_by is not null then new.added_by := old.added_by; end if;
  if new.claimed_by is not null and new.claimed_by is distinct from old.claimed_by then
    new.claimed_by := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists list_item_people on list_items;
create trigger list_item_people
  before insert or update on list_items
  for each row execute function list_item_people();

-- ---------------------------------------------------------------------------
-- 4. A pantry item goes back to a list of its own household.
--
-- Also a kindness: a phone in two households could remember the wrong one, and
-- "add to list" would then have written into a list the others cannot see.
-- ---------------------------------------------------------------------------
create or replace function pantry_home_list()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.home_list_id is not null and not exists (
    select 1 from shopping_lists l
    where l.id = new.home_list_id and l.household_id = new.household_id
  ) then
    new.home_list_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists pantry_home_list on pantry_items;
create trigger pantry_home_list
  before insert or update on pantry_items
  for each row execute function pantry_home_list();

-- ---------------------------------------------------------------------------
-- 5. Somebody joined, left or was renamed: tell the others.
--
-- Every phone already listens for changes to its household, and nothing about
-- the members ever reached it: a new housemate appeared when the app was next
-- opened. Touching the household is what they listen for. Publishing the
-- members table itself would send the ids of whoever leaves to every phone
-- there is, because deletions are not checked against the rules above.
-- ---------------------------------------------------------------------------
create or replace function household_members_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update households set name = name
  where id = coalesce(new.household_id, old.household_id);
  return null;
end;
$$;

drop trigger if exists household_members_changed on household_members;
create trigger household_members_changed
  after insert or update or delete on household_members
  for each row execute function household_members_changed();

revoke execute on function list_item_people() from public, anon, authenticated;
revoke execute on function pantry_home_list() from public, anon, authenticated;
revoke execute on function household_members_changed() from public, anon, authenticated;
