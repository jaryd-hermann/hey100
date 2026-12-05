-- htg.chat (D54): a Pro/Ultimate founder can start a DM with someone in a shared group,
-- or with any founder whose verified band is the same as or below their own. Founders
-- in bands above you still can't message you first unless you share a group.

create or replace function app.dm_reach(p_from uuid, p_to uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select app.shares_group(p_from, p_to)
    or coalesce(app.band_rank(app.user_band(p_from)) >= app.band_rank(app.user_band(p_to)), false);
$$;

revoke all on function app.dm_reach(uuid, uuid) from public, anon, authenticated;

create or replace function app.can_dm(p_from uuid, p_to uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select p_from is not null
    and p_to is not null
    and p_from <> p_to
    and not app.is_blocked_pair(p_from, p_to)
    and not exists (select 1 from public.profiles where id in (p_from, p_to) and banned_at is not null)
    and (
      exists (select 1 from public.profiles where id in (p_from, p_to) and is_official)
      or (
        app.user_plan(p_from) <> 'none'
        and (app.dm_reach(p_from, p_to) or app.dm_thread_between(p_from, p_to) is not null)
      )
    );
$$;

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
    if not app.dm_reach(me, p_user) then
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
