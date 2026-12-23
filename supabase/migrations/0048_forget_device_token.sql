-- ---------------------------------------------------------------------------
-- A phone that signed out is not notified.
--
-- register_device_token (0044) recorded this phone's push address and nothing
-- ever took it off again. After signing out, or handing the phone on, it kept
-- receiving "Alex wants to join Home" for an account it no longer shows.
--
-- The app cannot simply delete the row: a DELETE that names a column needs a
-- SELECT policy, and this table has none on purpose (see 0043). So it is a
-- function, like the way in, and it only ever touches the caller's own row.
-- ---------------------------------------------------------------------------
create or replace function forget_device_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from device_tokens where token = p_token and user_id = auth.uid();
$$;

revoke all on function forget_device_token(text) from public, anon;
grant execute on function forget_device_token(text) to authenticated;

comment on function forget_device_token is
  'Take this device''s Expo push token off the calling user, at sign-out.';

-- And the case where sign-out had no signal: the address belongs to whoever
-- registers it now, so nobody else's row may still point at this phone.
-- Otherwise identical to 0044.
create or replace function register_device_token(
  p_token text,
  p_platform text,
  p_language text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Signed out is not an error worth raising: the client fires this after a
  -- household is created or joined, and a session that has just expired should
  -- lose a notification rather than surface a failure.
  if auth.uid() is null then
    return;
  end if;

  -- A token is the address of a device and an empty one is not an address.
  if p_token is null or length(trim(p_token)) = 0 then
    return;
  end if;

  delete from device_tokens where token = p_token and user_id <> auth.uid();

  insert into device_tokens (user_id, token, platform, language, updated_at)
  values (auth.uid(), p_token, p_platform, p_language, now())
  on conflict (user_id, token) do update
    set platform = excluded.platform,
        language = excluded.language,
        updated_at = now();
end;
$$;

revoke all on function register_device_token(text, text, text) from public, anon;
grant execute on function register_device_token(text, text, text) to authenticated;
