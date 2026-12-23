-- ---------------------------------------------------------------------------
-- Forget what we said we would forget.
--
-- Two promises in the privacy policy were not kept by anything:
--
--   1. "When you delete your account we remove it and the data tied to it."
--      scan_jobs and ai_usage name their caller as text ('user:<uuid>'), not as
--      a foreign key, so no cascade ever reached them. The last receipt a person
--      scanned outlived their account.
--
--   2. "Older ones are deleted automatically." Purchases older than a year were
--      only hidden by the app. Finished scans were swept when the NEXT person
--      scanned, which in a quiet month is nobody. Usage rows, which carry the
--      internet address of anyone not signed in, were never removed at all.
--
-- The rest of this schema avoids schedulers on purpose (see 0043): an expiry
-- that is read off a row's age needs none. That does not work here. Being
-- hidden is not being deleted, and the promise is about the second one, so
-- something has to run even on a day when nobody opens the app.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Account deletion reaches the two tables that no foreign key does.
--    Otherwise identical to 0009.
-- ---------------------------------------------------------------------------
create or replace function delete_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  h record;
  remaining int;
  owners int;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  -- Leave every household cleanly before removing the account.
  for h in select household_id from household_members where user_id = uid loop
    delete from household_members
      where household_id = h.household_id and user_id = uid;

    select count(*) into remaining
      from household_members where household_id = h.household_id;

    if remaining = 0 then
      delete from households where id = h.household_id;
    else
      select count(*) into owners
        from household_members where household_id = h.household_id and role = 'owner';
      if owners = 0 then
        update household_members
          set role = 'owner'
          where household_id = h.household_id
            and user_id = (
              select user_id from household_members
              where household_id = h.household_id
              order by joined_at asc
              limit 1
            );
      end if;
    end if;
  end loop;

  -- Keyed by text, so nothing cascades to them. Spelled the way callerBucket()
  -- in functions/_shared/rate-limit.ts spells it.
  delete from scan_jobs where caller = 'user:' || uid;
  delete from ai_usage where bucket = 'user:' || uid;

  -- Remove the auth account itself (cascades any rows still referencing it;
  -- list_items.added_by is ON DELETE SET NULL).
  delete from auth.users where id = uid;
end;
$$;

revoke execute on function delete_account() from public, anon;
grant execute on function delete_account() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The daily clean-up. The periods are the ones in the privacy policy;
--    apps/mobile/scripts/check-legal.mjs fails if either side changes alone.
-- ---------------------------------------------------------------------------
create or replace function forget_old_data()
returns void
language sql
security definer
set search_path = public
as $$
  delete from scan_jobs where created_at < now() - interval '1 day';

  -- Who used the AI features. ai_usage_global keeps each day's totals, which
  -- name nobody, so the cost history survives; ai_spend_daily.callers reads 0
  -- for days older than this.
  delete from ai_usage where day < (now() at time zone 'utc')::date - 7;

  delete from price_entries where recorded_at < now() - interval '1 year';
$$;

-- Supabase grants new functions to the client roles by default.
revoke execute on function forget_old_data() from public, anon, authenticated;
grant execute on function forget_old_data() to service_role;

comment on function forget_old_data is
  'Deletes what the privacy policy says is not kept. Run daily by pg_cron.';

-- A plain local Postgres has no pg_cron. There this only warns, so that the
-- rest of the file can still be tested.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- Scheduling the same name again replaces the job.
    perform cron.schedule('forget-old-data', '17 3 * * *', 'select public.forget_old_data()');
  else
    raise warning 'pg_cron is missing: forget_old_data() is not scheduled';
  end if;
end;
$$;
