-- htg.chat dev mode (D28 / D49): a mock pending group for admins, so the
-- "unlocked but not open yet" flow can be checked on a device. The group is
-- flagged dev_mock: placement never targets it and the sweep never opens it,
-- so no real founder can land on its waitlist.

alter table public.groups add column if not exists dev_mock boolean not null default false;

create or replace function app.find_target(p_band text, p_category text, p_timezone text)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_kind text;
  v_group uuid;
  v_cap integer := app.setting_int('cohort_max_members');
begin
  perform pg_advisory_xact_lock(hashtext('place_me:' || p_band));
  v_kind := app.target_kind(p_band, p_category);

  select g.id into v_group
  from public.groups g
  where g.band_id = p_band and g.kind = v_kind and g.status = 'active'
    and (v_kind <> 'category' or g.category = p_category)
    and (select count(*) from public.memberships m where m.group_id = g.id and m.left_at is null) < v_cap
  order by g.cohort
  limit 1;
  if v_group is not null then
    return v_group;
  end if;

  select g.id into v_group
  from public.groups g
  where g.band_id = p_band and g.kind = v_kind and g.status = 'pending' and not g.dev_mock
    and (v_kind <> 'category' or g.category = p_category)
  order by g.cohort
  limit 1;
  if v_group is not null then
    return v_group;
  end if;

  insert into public.groups (band_id, category, kind, cohort, timezone, status, opened_at)
  select
    p_band,
    case when v_kind = 'category' then p_category end,
    v_kind,
    coalesce(max(g.cohort), 0) + 1,
    coalesce(p_timezone, 'America/New_York'),
    'pending',
    null
  from public.groups g
  where g.band_id = p_band and g.kind = v_kind and g.status in ('active', 'pending')
    and (v_kind <> 'category' or g.category = p_category)
  returning id into v_group;
  return v_group;
end;
$$;

create or replace function app.open_ready_groups()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  g uuid;
  n integer := 0;
begin
  for g in select id from public.groups where status = 'pending' and not dev_mock order by created_at loop
    if app.waitlist_count(g) >= app.group_open_min() then
      perform app.open_group(g, null);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

revoke all on function app.find_target(text, text, text), app.open_ready_groups() from public, anon, authenticated;

-- Show / hide the mock pending group for the calling admin. On: a pending group
-- in the admin's own band and slot, with them waiting for it. Off: removes it
-- (and the waitlist row with it). A real wait is never replaced.
create or replace function public.dev_mock_pending_group(p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := app.require_admin();
  prim public.groups;
  v_band text;
  v_category text;
  v_kind text;
  v_group uuid;
begin
  delete from public.groups g
  where g.dev_mock and exists (select 1 from app.group_waitlist w where w.group_id = g.id and w.user_id = me);
  if not p_on then
    return null;
  end if;

  if exists (
    select 1 from app.group_waitlist w join public.groups g on g.id = w.group_id
    where w.user_id = me and not g.dev_mock
  ) then
    raise exception 'already_waiting' using errcode = 'P0001';
  end if;

  select g.* into prim
  from public.memberships m join public.groups g on g.id = m.group_id
  where m.user_id = me and m.is_primary and m.left_at is null
  limit 1;
  v_band := coalesce(
    prim.band_id,
    (select band_id from public.revenue_connections where user_id = me and status = 'verified' and band_id is not null limit 1),
    (select id from public.bands order by sort limit 1)
  );
  v_category := coalesce(prim.category, (select category from public.products where user_id = me));
  v_kind := case when v_category is null then 'band_all' else coalesce(prim.kind, 'category') end;
  if v_kind <> 'category' then
    v_category := null;
  end if;

  insert into public.groups (band_id, category, kind, cohort, timezone, status, opened_at, dev_mock)
  select v_band, v_category, v_kind, coalesce(max(g.cohort), 0) + 1,
    coalesce((select timezone from public.profiles where id = me), 'America/New_York'), 'pending', null, true
  from public.groups g
  where g.band_id = v_band and g.kind = v_kind and (v_kind <> 'category' or g.category = v_category)
  returning id into v_group;

  insert into app.group_waitlist (user_id, group_id) values (me, v_group)
  on conflict (user_id) do update set group_id = excluded.group_id, created_at = now();

  return app.pending_for(me);
end;
$$;
revoke execute on function public.dev_mock_pending_group(boolean) from public, anon;
grant execute on function public.dev_mock_pending_group(boolean) to authenticated;
