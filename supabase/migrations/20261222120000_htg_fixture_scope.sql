-- Fixture scope (D56): seeded founders (@seed.htg.test from dev mode, @review.htg.test
-- for App Review) and the review accounts are real rows, but only admins and fixture
-- accounts may see them. Everyone else never sees a fixture group above them (History,
-- TLDR, ladder, peeks, eavesdrop, Peek Pool all go through app.bands_above), is never
-- placed with fixtures, and cross-group theme insights ignore fixture answers.

-- 1. Who is a fixture ---------------------------------------------------------

create or replace function app.is_fixture_user(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select exists (
    select 1 from auth.users u
    where u.id = p_user
      and (u.email like '%.htg.test' or u.email ~ '^review(-[a-z]+)?@htg\.chat$')
  );
$$;

-- Admins (dev mode) and fixture accounts see fixture groups like any other group.
create or replace function app.sees_fixtures(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce((select is_admin from public.profiles where id = p_user), false)
    or app.is_fixture_user(p_user);
$$;

create or replace function app.is_fixture_group(p_group uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select exists (
    select 1 from public.memberships m
    where m.group_id = p_group and m.left_at is null and app.is_fixture_user(m.user_id)
  );
$$;

-- Real founders never join a group with fixtures; fixtures never join a group with
-- real (non-admin) founders; admins go anywhere.
create or replace function app.placement_ok(p_user uuid, p_group uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select case
    when coalesce((select is_admin from public.profiles where id = p_user), false) then true
    when app.is_fixture_user(p_user) then not exists (
      select 1 from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.group_id = p_group and m.left_at is null
        and not p.is_admin and not app.is_fixture_user(m.user_id)
    )
    else not app.is_fixture_group(p_group)
  end;
$$;

-- 2. Visibility: one choke point ----------------------------------------------
-- Every caller treats null / <= 0 as "not above you", so a hidden fixture group
-- fails closed everywhere.

create or replace function app.bands_above(p_user uuid, p_group uuid)
returns integer
language sql
stable
security definer
set search_path = public, app
as $$
  select app.band_rank(g.band_id) - app.band_rank(app.user_band(p_user))
  from public.groups g
  where g.id = p_group
    and (
      app.sees_fixtures(p_user)
      or app.is_member(p_user, g.id)
      or not app.is_fixture_group(g.id)
    );
$$;

delete from public.eavesdrops e
where app.is_fixture_group(e.group_id) and not app.sees_fixtures(e.user_id)
  and not app.is_member(e.user_id, e.group_id);

-- 3. Placement ----------------------------------------------------------------

drop function if exists app.find_target(text, text, text);
create or replace function app.find_target(p_user uuid, p_band text, p_category text, p_timezone text)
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
    and app.placement_ok(p_user, g.id)
  order by g.cohort
  limit 1;
  if v_group is not null then
    return v_group;
  end if;

  select g.id into v_group
  from public.groups g
  where g.band_id = p_band and g.kind = v_kind and g.status = 'pending'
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

create or replace function app.holding_group(p_user uuid, p_band text, p_category text)
returns uuid
language sql
stable
security definer
set search_path = public, app
as $$
  select g.id
  from public.groups g
  join public.bands b on b.id = g.band_id
  where g.status = 'active'
    and b.sort <= (select sort from public.bands where id = p_band)
    and (g.kind <> 'category' or g.category = p_category)
    and exists (
      select 1 from public.memberships m join public.profiles p on p.id = m.user_id
      where m.group_id = g.id and m.left_at is null and p.banned_at is null and m.user_id <> p_user
    )
    and not exists (
      select 1 from public.memberships m
      where m.group_id = g.id and m.user_id = p_user and m.left_reason = 'removed'
    )
    and app.placement_ok(p_user, g.id)
  order by
    b.sort desc,
    (g.kind = 'category') desc,
    (g.kind = 'mixed') desc,
    exists (select 1 from public.memberships m where m.group_id = g.id and m.user_id = p_user and m.left_at is null) desc,
    ((select count(*) from public.memberships m where m.group_id = g.id and m.left_at is null)
      < app.setting_int('cohort_max_members')) desc,
    g.cohort
  limit 1;
$$;

create or replace function app.place_user(p_user uuid, p_band text, p_category text, p_timezone text)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_target uuid;
  v_hold uuid;
begin
  v_target := app.find_target(p_user, p_band, p_category, p_timezone);

  if (select status from public.groups where id = v_target) = 'active' then
    delete from app.group_waitlist where user_id = p_user;
    return v_target;
  end if;

  if app.skips_waitlist(p_user) then
    delete from app.group_waitlist where user_id = p_user;
    perform app.open_group(v_target, p_user);
    return v_target;
  end if;

  insert into app.group_waitlist (user_id, group_id) values (p_user, v_target)
  on conflict (user_id) do update
    set group_id = excluded.group_id,
        created_at = case when app.group_waitlist.group_id = excluded.group_id
                          then app.group_waitlist.created_at else now() end;

  if app.waitlist_count(v_target) >= app.group_open_min() then
    perform app.open_group(v_target, p_user);
    return v_target;
  end if;

  v_hold := app.holding_group(p_user, p_band, p_category);
  if v_hold is null then
    perform app.open_group(v_target, p_user);
    return v_target;
  end if;
  return v_hold;
end;
$$;

-- 4. TLDR: theme insights and HOT only count real answers ------------------------

create or replace function public.admin_tldr_insight_inputs()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  with base as (
    select m.id, m.group_id, m.author_id, m.body, mt.theme, mt.subtopic,
      app.is_fixture_user(m.author_id) as fixture
    from public.messages m
    join public.message_themes mt on mt.message_id = m.id
    where m.kind = 'answer'
      and m.deleted_at is null and m.hidden_at is null
      and m.created_at >= now() - interval '7 days'
  ),
  real_answers as (
    select * from base where not fixture
  )
  select jsonb_build_object(
    'period_start', (now() at time zone 'utc')::date - 6,
    'period_end', (now() at time zone 'utc')::date,
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'group_id', g.group_id, 'label', app.group_label(g.group_id), 'theme', g.theme,
        'messages', (
          select jsonb_agg(jsonb_build_object('id', b.id, 'body', left(b.body, 600)))
          from (select * from base b2 where b2.group_id = g.group_id and b2.theme = g.theme limit 30) b
        )
      ))
      from (select group_id, theme from base group by group_id, theme having count(*) >= 3) g
    ), '[]'::jsonb),
    'themes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'theme', t.theme, 'label', th.label, 'answers', t.answers, 'groups', t.groups,
        'subtopics', (
          select jsonb_agg(s.subtopic order by s.n desc)
          from (select r.subtopic, count(*) as n from real_answers r where r.theme = t.theme and r.subtopic is not null group by r.subtopic order by n desc limit 12) s
        )
      ))
      from (select theme, count(*) as answers, count(distinct group_id) as groups from real_answers group by theme having count(*) >= 3) t
      join public.themes th on th.slug = t.theme
    ), '[]'::jsonb)
  );
$$;

create or replace function public.admin_tldr_hot()
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_start date := (now() at time zone 'utc')::date - 6;
begin
  insert into public.theme_stats (theme, period_start, period_end, answer_count, group_count, hot)
  select th.slug, v_start, v_start + 6, cur.answers, cur.groups,
    cur.groups >= 2 and cur.answers >= 3 and cur.answers > prev.answers * 1.5
  from public.themes th
  cross join lateral (
    select count(distinct m.id)::integer as answers, count(distinct m.group_id)::integer as groups
    from public.message_themes mt join public.messages m on m.id = mt.message_id
    where mt.theme = th.slug and m.kind = 'answer' and m.deleted_at is null and m.hidden_at is null
      and m.created_at >= now() - interval '7 days'
      and not app.is_fixture_user(m.author_id)
  ) cur
  cross join lateral (
    select count(distinct m.id)::integer as answers
    from public.message_themes mt join public.messages m on m.id = mt.message_id
    where mt.theme = th.slug and m.kind = 'answer' and m.deleted_at is null and m.hidden_at is null
      and m.created_at >= now() - interval '14 days' and m.created_at < now() - interval '7 days'
      and not app.is_fixture_user(m.author_id)
  ) prev
  on conflict (theme, period_start) do update
    set period_end = excluded.period_end, answer_count = excluded.answer_count,
        group_count = excluded.group_count, hot = excluded.hot;

  return (
    select coalesce(jsonb_agg(theme), '[]'::jsonb) from public.theme_stats where period_start = v_start and hot
  );
end;
$$;

-- Every theme insight and HOT stat so far was written from fixture answers.
delete from public.tldr_items where kind = 'theme_insight';
delete from public.theme_stats;

revoke all on function
  app.is_fixture_user(uuid), app.sees_fixtures(uuid), app.is_fixture_group(uuid),
  app.placement_ok(uuid, uuid), app.find_target(uuid, text, text, text)
from public, anon, authenticated;
