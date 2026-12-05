-- htg.chat (D51): starting a DM with a founder needs Pro or Ultimate and a shared
-- group you're a member of. Members can still reply to requests sent to them and
-- keep existing threads; the Jaryd DM stays open to every plan (plan §11).

create or replace function public.open_dm(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  t uuid;
  official boolean;
begin
  if not app.can_dm(me, p_user) then
    raise exception 'cannot_dm' using errcode = '42501';
  end if;

  t := app.dm_thread_between(me, p_user);
  if t is not null then
    update public.dm_participants set hidden = false where thread_id = t and user_id = me;
    return t;
  end if;

  select bool_or(is_official) into official from public.profiles where id in (me, p_user);
  if not coalesce(official, false) then
    if not app.shares_group(me, p_user) then
      raise exception 'cannot_dm' using errcode = '42501';
    end if;
    if app.user_plan(me) not in ('pro', 'ultimate') then
      raise exception 'dm_needs_pro' using errcode = '42501';
    end if;
  end if;

  insert into public.dm_threads (user_a, user_b, is_official, status, created_by)
  values (least(me, p_user), greatest(me, p_user), coalesce(official, false), case when official then 'active' else 'request' end, me)
  returning id into t;
  insert into public.dm_participants (thread_id, user_id, accepted_at)
  values (t, me, now()), (t, p_user, case when official then now() end);
  return t;
end;
$$;
