-- ---------------------------------------------------------------------------
-- One daily AI budget for everybody without an account.
--
-- Somebody signed out is counted by internet address, and the address arrives
-- in a header the caller can write. A new made-up one with every request was a
-- new allowance with every request; only the ceiling for everybody together
-- stood in the way, and reaching that switches AI off for paying members too.
--
-- So adjust_ai_budget (0022) also answers what all guests have spent today, and
-- the edge function holds that to its own limit. It does not matter which
-- address a request claims: they all add to the same sum.
--
-- Also here: a refund that arrives after midnight. The row it belongs to is
-- yesterday's, today's does not exist yet, and INSERT did not clamp the way the
-- UPDATE does, so the day could open below zero and hand out free budget.
--
-- The result has one more column, and CREATE OR REPLACE cannot change that.
-- Everything runs in one transaction, so there is no moment without it, and the
-- functions already deployed ignore a column they do not know.
-- ---------------------------------------------------------------------------
drop function if exists adjust_ai_budget(text, text, bigint, bigint, bigint, integer);

create function adjust_ai_budget(
  p_bucket text,
  p_fn text,
  p_delta_micros bigint,
  p_delta_input bigint default 0,
  p_delta_output bigint default 0,
  p_delta_calls integer default 0
)
returns table (
  caller_micros bigint,
  global_micros bigint,
  fn_calls bigint,
  guest_micros bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_caller bigint;
  v_calls bigint;
  v_global bigint;
  v_guests bigint;
begin
  insert into ai_usage (bucket, fn, day, count, input_tokens, output_tokens, cost_micros)
  values (p_bucket, p_fn, v_today, greatest(p_delta_calls, 0),
          greatest(p_delta_input, 0), greatest(p_delta_output, 0), greatest(p_delta_micros, 0))
  on conflict (bucket, fn, day) do update set
    count = greatest(ai_usage.count + p_delta_calls, 0),
    input_tokens = ai_usage.input_tokens + p_delta_input,
    output_tokens = ai_usage.output_tokens + p_delta_output,
    cost_micros = greatest(ai_usage.cost_micros + p_delta_micros, 0)
  returning ai_usage.count into v_calls;

  insert into ai_usage_global (day, cost_micros, calls)
  values (v_today, greatest(p_delta_micros, 0), greatest(p_delta_calls, 0))
  on conflict (day) do update set
    cost_micros = greatest(ai_usage_global.cost_micros + p_delta_micros, 0),
    calls = greatest(ai_usage_global.calls + p_delta_calls, 0)
  returning ai_usage_global.cost_micros into v_global;

  -- The per-caller SPEND cap counts every function together, so one caller
  -- cannot spread an abusive day across three endpoints and stay under three
  -- separate limits. The CALL cap stays per-function, which is why only the
  -- money is summed here.
  select
    coalesce(sum(u.cost_micros) filter (where u.bucket = p_bucket), 0),
    coalesce(sum(u.cost_micros) filter (where u.bucket like 'ip:%'), 0)
  into v_caller, v_guests
  from ai_usage u
  where u.day = v_today;

  return query select v_caller, v_global, v_calls, v_guests;
end;
$$;

revoke execute on function
  adjust_ai_budget(text, text, bigint, bigint, bigint, integer)
  from public, anon, authenticated;
grant execute on function
  adjust_ai_budget(text, text, bigint, bigint, bigint, integer)
  to service_role;

-- The sum above reads one day. The primary key starts with the bucket.
create index if not exists ai_usage_day_idx on ai_usage (day);
