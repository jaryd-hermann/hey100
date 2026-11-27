-- htg.chat: the Jaryd DM on every plan, including accounts made before the
-- welcome trigger. Null for the official account itself.
create or replace function public.open_jaryd_dm()
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  t uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  t := app.ensure_official_thread(auth.uid());
  if t is not null then
    update public.dm_participants set hidden = false where thread_id = t and user_id = auth.uid();
  end if;
  return t;
end;
$$;

revoke execute on function public.open_jaryd_dm() from public, anon;
grant execute on function public.open_jaryd_dm() to authenticated;
