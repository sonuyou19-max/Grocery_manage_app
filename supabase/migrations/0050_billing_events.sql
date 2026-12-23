-- Subscription events in the order they happened.
--
-- The webhook wrote whatever arrived last. RevenueCat delivers at least once,
-- retries for days and does not promise an order, so an old "expired" that got
-- through after the renewal took a paying customer's access away until the next
-- renewal, a month or a year later.

alter table subscriptions
  -- When the event this row was written from happened, by RevenueCat's clock.
  add column if not exists event_at timestamptz;

-- One event about one person. False when it was older than what is known.
create or replace function apply_subscription_event(
  p_user uuid,
  p_until timestamptz,
  p_store text,
  p_event_id text,
  p_at timestamptz,
  p_extend_only boolean default false
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows int;
begin
  if p_extend_only then
    -- A test purchase or a payment being retried. Neither may shorten anything,
    -- and neither says anything about the order of the real events.
    insert into subscriptions as s (user_id, current_period_end, store, external_id, updated_at)
    values (p_user, p_until, p_store, p_event_id, now())
    on conflict (user_id) do update
      set current_period_end = excluded.current_period_end,
          external_id = excluded.external_id,
          updated_at = now()
      where s.current_period_end < excluded.current_period_end
        and (s.event_at is null or s.event_at <= p_at);
  else
    insert into subscriptions as s (user_id, current_period_end, store, external_id, event_at, updated_at)
    values (p_user, p_until, p_store, p_event_id, p_at, now())
    on conflict (user_id) do update
      set current_period_end = excluded.current_period_end,
          store = excluded.store,
          external_id = excluded.external_id,
          event_at = excluded.event_at,
          updated_at = now()
      where s.event_at is null or s.event_at <= excluded.event_at;
  end if;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

-- "Restore purchases" on a second account: the subscription moves. The event
-- carries no expiry, so it is taken from the row it moves from.
create or replace function move_subscription(
  p_from uuid[],
  p_to uuid,
  p_event_id text,
  p_at timestamptz
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row subscriptions%rowtype;
begin
  select * into v_row
  from subscriptions
  where user_id = any(p_from) and (event_at is null or event_at <= p_at)
  order by current_period_end desc
  limit 1
  for update;
  if not found then return false; end if;

  update subscriptions
  set current_period_end = least(current_period_end, p_at),
      external_id = p_event_id, event_at = p_at, updated_at = now()
  where user_id = any(p_from) and (event_at is null or event_at <= p_at);

  return apply_subscription_event(p_to, v_row.current_period_end, v_row.store, p_event_id, p_at);
end;
$$;

revoke execute on function apply_subscription_event(uuid, timestamptz, text, text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function apply_subscription_event(uuid, timestamptz, text, text, timestamptz, boolean) to service_role;
revoke execute on function move_subscription(uuid[], uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function move_subscription(uuid[], uuid, text, timestamptz) to service_role;
